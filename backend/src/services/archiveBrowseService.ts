const { spawn } = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const { archives } = require('../config/index.ts');
const { AppError } = require('../errors/AppError.ts');
const { isArchivePasswordError, TAR_WRAPPER_EXTENSIONS } = require('./archiveService.ts');
const {
  cachedInnerArchive,
  cachedSolidTree,
  existingSolidTree,
} = require('./archiveCacheService.ts');

const SEVEN_ZIP_BIN = process.env.SEVEN_ZIP_PATH || '7z';

/**
 * Looking inside an archive without unpacking it.
 *
 * Answering "what is in this backup?" cost a full extraction: forty gigabytes
 * written to disk to read one filename. 7-Zip already knows — `7z l -slt`
 * prints a record per entry, and the same command already runs before every
 * extraction to refuse an archive that would expand past its limit, where
 * everything but the sum of the sizes is thrown away.
 *
 * Two things shape everything here. An archive is somebody else's file, so
 * every name in it is hostile input: it is never used to build a path on disk,
 * and what it is allowed to mean is decided here rather than by the shell or
 * the filesystem. And the listing is the whole archive, always: there is no
 * such thing as listing one folder of a zip, so the level being looked at is
 * cut out of the full listing rather than asked for.
 */

/** How long a listing may take before it is somebody waiting for nothing. */
const LIST_TIMEOUT_MS = 30_000;

// Cap work separately from retained memory. A single directory can represent
// hundreds of thousands of entries without retaining their individual records.
const MAX_LIST_BYTES = 256 * 1024 * 1024;
const MAX_RECORD_BYTES = 1024 * 1024;
const MAX_DIRECTORY_ITEMS = 100000;
type ArchiveEntry = {
  path: string;
  isDirectory: boolean;
  size: number | null;
  modified: string | null;
  encrypted: boolean;
};
type Listing = {
  entries: ArchiveEntry[];
  outside: number;
  solid: boolean;
  totalBytes: number;
  total: number;
};
type Visitor = (entry: ArchiveEntry) => void;

/** 7-Zip separates its own header from the entries with exactly ten dashes. */
const ENTRY_SEPARATOR = /^----------\r?$/m;

/**
 * One `Key = Value` record per entry, as 7-Zip prints them.
 *
 * Split on the *first* ` = `, because a filename may hold one too. A line with
 * no separator at all is the rest of a value that had a newline in it — a name
 * can carry one — and belongs to the key above rather than being dropped,
 * which would leave a truncated name that reads like a different file.
 */
const parseRecords = (stdout) => {
  const separated = String(stdout).split(ENTRY_SEPARATOR);
  if (separated.length < 2) return [];

  return parseFields(separated.slice(1).join('\n'));
};
const parseFields = (text: string) => {
  const records = [];
  let current = null;
  let lastKey = null;

  for (const rawLine of text.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    if (line.trim() === '') {
      if (current) records.push(current);
      current = null;
      lastKey = null;
      continue;
    }
    const at = line.indexOf(' = ');
    if (at === -1) {
      if (current && lastKey) current[lastKey] += `\n${line}`;
      continue;
    }
    if (!current) current = {};
    lastKey = line.slice(0, at);
    current[lastKey] = line.slice(at + 3);
  }
  if (current) records.push(current);

  return records;
};

/**
 * Where an entry sits inside the archive, or nothing when it points outside.
 *
 * A crafted archive holds `../../etc/passwd`, or `/etc/passwd`, or a Windows
 * path with backslashes. None of these is a place inside the archive, and an
 * entry that claims one is left out of the listing and counted instead: what
 * cannot be shown as somewhere is not shown as somewhere.
 */
const entryPathOf = (rawPath) => {
  if (typeof rawPath !== 'string' || rawPath === '') return null;

  const segments = rawPath.replace(/\\/g, '/').split('/');
  const kept = [];
  for (const segment of segments) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') return null;
    kept.push(segment);
  }
  // A drive letter is not a folder name: `C:/Windows` says the same thing as
  // an absolute path, in the other family of systems.
  if (kept.length === 0 || /^[A-Za-z]:$/.test(kept[0])) return null;
  return kept.join('/');
};

/** 7-Zip says so twice, in different formats: take either. */
const isDirectoryRecord = (record) =>
  record.Folder === '+' || /^D/.test(String(record.Attributes || ''));

const sizeOf = (record) => {
  const size = Number.parseInt(record.Size, 10);
  return Number.isFinite(size) && size >= 0 ? size : null;
};

/** 7-Zip prints local time as `2026-09-16 11:22:33`, or nothing at all. */
const modifiedOf = (record) => {
  const written = String(record.Modified || '').trim();
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(written) ? written.slice(0, 19) : null;
};

/** Everything the archive says about itself, entry by entry. */
const describeEntries = (stdout) => describeRecords(parseRecords(stdout));
const describeRecords = (records) => {
  const entries = [];
  let outside = 0;

  for (const record of records) {
    if (!('Path' in record)) continue;
    const entryPath = entryPathOf(record.Path);
    if (entryPath === null) {
      outside += 1;
      continue;
    }
    entries.push({
      path: entryPath,
      isDirectory: isDirectoryRecord(record),
      size: sizeOf(record),
      modified: modifiedOf(record),
      encrypted: record.Encrypted === '+',
    });
  }

  return { entries, outside };
};

/**
 * One level of the archive, as a listing of folders and files.
 *
 * Most archives carry no record for their folders — a zip of `docs/a.txt` may
 * hold that one entry and nothing else — so the folders at a level are the
 * ones its entries imply. A real record for a folder is preferred when there
 * is one, because it carries a date; a folder nothing names keeps the shape
 * and says nothing it does not know.
 */
const collectLevel = (inside) => {
  const prefix = inside ? `${inside}/` : '';
  const folders = new Map();
  const files = [];
  let retained = 0;
  let exists = inside === '';

  const add = (entry) => {
    if (inside && entry.path === inside) {
      exists = true;
      return;
    }
    if (!entry.path.startsWith(prefix)) return;

    const rest = entry.path.slice(prefix.length);
    const slash = rest.indexOf('/');

    if (slash === -1) {
      retained += entry.path.length;
      if (entry.isDirectory) {
        folders.set(rest, { ...entry, name: rest });
      } else {
        files.push({ ...entry, name: rest });
      }
      return;
    }

    exists = true;
    const name = rest.slice(0, slash);
    if (!folders.has(name)) {
      retained += prefix.length + name.length;
      folders.set(name, {
        name,
        path: `${prefix}${name}`,
        isDirectory: true,
        size: null,
        modified: null,
        encrypted: false,
      });
    }
  };

  return {
    add(entry) {
      add(entry);
      if (folders.size + files.length > MAX_DIRECTORY_ITEMS || retained > 16 * 1024 * 1024)
        throw listingError(
          'This folder contains too many entries to display.',
          'ARCHIVE_TOO_MANY_ENTRIES',
          413
        );
    },
    finish() {
      if (folders.size > 0 || files.length > 0) exists = true;

      const byName = (left, right) => left.name.localeCompare(right.name);
      return {
        exists,
        entries: [...[...folders.values()].sort(byName), ...files.sort(byName)],
      };
    },
  };
};
const levelOf = (entries, inside) => {
  const level = collectLevel(inside);
  for (const entry of entries) level.add(entry);
  return level.finish();
};

/**
 * A refusal the caller can act on: an archive that is encrypted is a different
 * answer from one that is damaged, and a panel says something different for
 * each. The sentence travels with a code so it can be said in the reader's own
 * language rather than in this one.
 */
const listingError = (message, code, statusCode = 400) => new AppError(message, statusCode, code);

// Decode UTF-8 across pipe chunks, keeping only incomplete lines and one
// record. Do not return a partial directory on timeout, overflow or CLI error.
const readArchiveListing = (archiveAbsolutePath, visit?: Visitor) =>
  new Promise<Listing>((resolve, reject) => {
    const child = spawn(SEVEN_ZIP_BIN, ['l', '-slt', '-y', '-p', '--', archiveAbsolutePath], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let failure,
      stderr = '',
      carry = '',
      record = '',
      header = true,
      solid = false;
    let bytes = 0,
      total = 0,
      outside = 0,
      totalBytes = 0;
    const entries: ArchiveEntry[] = [];
    let retained = 0;
    function stop(error) {
      if (failure) return;
      failure = error;
      child.kill('SIGKILL');
    }
    const timer = setTimeout(
      () => stop(listingError('Listing this archive timed out.', 'ARCHIVE_LIST_TIMEOUT', 503)),
      LIST_TIMEOUT_MS
    );
    timer.unref?.();
    function line(value: string) {
      if (header) {
        if (value === '----------') header = false;
        if (value === 'Solid = +') solid = true;
        return;
      }
      if (value.trim()) {
        record += value + '\n';
        if (record.length > MAX_RECORD_BYTES) throw tooLarge();
        return;
      }
      if (!record) return;
      const parsed = describeRecords(parseFields(record));
      record = '';
      outside += parsed.outside;
      for (const entry of parsed.entries) {
        total++;
        totalBytes += entry.size || 0;
        if (visit) visit(entry);
        else {
          if (total > archives.maxEntries)
            throw listingError(
              'This archive holds more than ' +
                archives.maxEntries +
                ' entries and was not opened.',
              'ARCHIVE_TOO_MANY_ENTRIES',
              413
            );
          retained += entry.path.length;
          if (retained > 16 * 1024 * 1024) throw tooLarge();
          entries.push(entry);
        }
      }
    }
    function tooLarge() {
      return listingError(
        'The archive listing is too large to display.',
        'ARCHIVE_LIST_TOO_LARGE',
        413
      );
    }
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-4096);
    });
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      if (failure) return;
      try {
        bytes += Buffer.byteLength(chunk);
        if (bytes > MAX_LIST_BYTES) throw tooLarge();
        const lines = (carry + chunk).split('\n');
        carry = lines.pop();
        if (carry.length > MAX_RECORD_BYTES) throw tooLarge();
        for (const raw of lines) line(raw.replace(/\r$/, ''));
      } catch (error) {
        stop(error);
      }
    });
    const unreadable = () =>
      listingError('This archive could not be read.', 'ARCHIVE_UNREADABLE', 422);
    child.stdout.on('error', () => stop(unreadable()));
    child.stderr.on('error', () => stop(unreadable()));
    child.once('error', (error) => {
      failure =
        error.code === 'ENOENT'
          ? listingError('Archives cannot be read on this server.', 'ARCHIVE_TOOL_MISSING', 503)
          : unreadable();
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (failure) return reject(failure);
      if (code !== 0) {
        if (isArchivePasswordError(new Error(stderr)))
          return reject(
            listingError(
              'This archive is protected by a password and cannot be browsed.',
              'ARCHIVE_ENCRYPTED',
              409
            )
          );
        return reject(unreadable());
      }
      try {
        line(carry.replace(/\r$/, ''));
        line('');
        resolve({ entries, outside, solid, totalBytes, total });
      } catch (error) {
        reject(error);
      }
    });
  });

/**
 * Where to read this archive from, and what it holds.
 *
 * A compound archive — gzip, bzip2, xz or zstd wrapped around a tar — is two
 * archives, and 7-Zip peels one layer per run: listing `backup.tar.gz` answers
 * with a single entry called `backup.tar`. True, and no use at all to somebody
 * looking for a file inside it.
 *
 * The layer below is read from a decompressed copy of the inner archive, made
 * once and kept in the cache directory. Three things have to hold together for
 * that: the outer extension is one of the wrappers, there is exactly one entry,
 * and that entry is a tar. A gzipped text file is one entry too, and it is not
 * an archive to go inside — it is a file to hand over, which is what the
 * listing already offers.
 */
const readBrowsableArchive = async (archiveAbsolutePath, visit?: Visitor) => {
  const wrapper = TAR_WRAPPER_EXTENSIONS.has(
    path.extname(archiveAbsolutePath).slice(1).toLowerCase()
  );
  if (!wrapper)
    return {
      source: archiveAbsolutePath,
      listing: await readArchiveListing(archiveAbsolutePath, visit),
    };
  const listing = await readArchiveListing(archiveAbsolutePath);

  const [only] = listing.entries;
  const wrapsATar = listing.entries.length === 1 && !only.isDirectory && /\.tar$/i.test(only.path);

  if (!wrapsATar) {
    if (visit) listing.entries.forEach(visit);
    return { source: archiveAbsolutePath, listing };
  }

  const source = await cachedInnerArchive(archiveAbsolutePath, only.size);
  return { source, listing: await readArchiveListing(source, visit) };
};

/**
 * What is at one level of an archive.
 *
 * @param {string} archiveAbsolutePath the archive itself, on disk
 * @param {string} [inside] the folder within it, '' for the top
 */
const browseArchive = async (archiveAbsolutePath, inside = '') => {
  // Where the caller says it is looking is held to the same rule as a name
  // read out of the archive: a position that points anywhere but inside is not
  // a position, whoever wrote it.
  const position = inside ? entryPathOf(inside) : '';
  if (position === null) {
    throw listingError('That is not a folder inside this archive.', 'ARCHIVE_BAD_POSITION', 400);
  }

  const collector = collectLevel(position);
  const {
    listing: { total, outside },
  } = await readBrowsableArchive(archiveAbsolutePath, collector.add);
  const level = collector.finish();
  if (!level.exists) {
    throw listingError('That folder is not in this archive.', 'ARCHIVE_ENTRY_NOT_FOUND', 404);
  }

  return {
    inside: position,
    entries: level.entries,
    total,
    ...(total > archives.maxEntries ? { extractionLimited: true } : {}),
    outside,
  };
};

/**
 * One entry of an archive, as the archive itself describes it.
 *
 * The name comes from whoever asked, so it is looked up in the listing rather
 * than taken on trust: what is read is an entry this archive holds, under
 * exactly the name it holds it under. That lookup is also where the size and
 * the encryption come from, which are the two things the answer needs and the
 * caller must not be allowed to assert.
 */
const findArchiveEntry = async (archiveAbsolutePath, entryPath) => {
  const wanted = entryPathOf(entryPath);
  if (wanted === null) {
    throw listingError('That is not a file inside this archive.', 'ARCHIVE_BAD_POSITION', 400);
  }

  let found;
  const { source, listing } = await readBrowsableArchive(archiveAbsolutePath, (entry) => {
    if (!found && entry.path === wanted) found = entry;
  });
  if (!found) {
    throw listingError('That file is not in this archive.', 'ARCHIVE_ENTRY_NOT_FOUND', 404);
  }
  if (found.isDirectory) {
    throw listingError('That is a folder, not a file.', 'ARCHIVE_ENTRY_IS_FOLDER', 400);
  }
  if (found.encrypted) {
    throw listingError(
      'This file is encrypted and cannot be read without its password.',
      'ARCHIVE_ENCRYPTED',
      409
    );
  }

  return { entry: found, source, listing };
};

/**
 * Reads of an archive since this process started, by the archive it was.
 *
 * What it decides: the second read of a solid archive is the one worth
 * extracting for, because that read costs a full pass whichever way it goes
 * and every read after it is then a file on disk. The first is left alone — a
 * small file near the front of a big archive costs 0.02 s to read and 1.4 s to
 * extract for, and nobody asked for the other entries.
 *
 * In memory, and bounded: a restart forgets, which costs one more slow read.
 */
const readsSoFar = new Map();
const REMEMBERED_ARCHIVES = 500;

const countRead = (key) => {
  const count = (readsSoFar.get(key) || 0) + 1;
  // Re-inserted so the map's own order is least-recently-read first.
  readsSoFar.delete(key);
  readsSoFar.set(key, count);
  if (readsSoFar.size > REMEMBERED_ARCHIVES) {
    const [oldest] = readsSoFar.keys();
    readsSoFar.delete(oldest);
  }
  return count;
};

/** For a test, and for anything that wants a process to start over. */
const forgetArchiveReads = () => readsSoFar.clear();

/**
 * One entry out of the cached tree, in the shape a spawned read has.
 *
 * Null when it is not there under that name — 7-Zip and this listing agree in
 * every case seen, and a read that falls back to the archive is slower rather
 * than wrong.
 */
const openFromTree = async (treePath, entryPath) => {
  const file = path.resolve(treePath, entryPath);
  // The listing already refuses a name that points outside the archive. This
  // is the second lock on the same door: what is read is under the tree.
  if (file !== treePath && !file.startsWith(`${treePath}${path.sep}`)) return null;

  const stats = await fsp.stat(file).catch(() => null);
  if (!stats?.isFile()) return null;

  const stream = fs.createReadStream(file);
  const finished = new Promise((resolve, reject) => {
    stream.once('end', resolve);
    stream.once('error', reject);
  });
  return { stdout: stream, finished, stop: () => stream.destroy() };
};

/**
 * Read one entry: from the extracted tree where there is one, from the archive
 * otherwise.
 *
 * @param {object} found what `findArchiveEntry` answered
 */
const readArchiveEntry = async ({ source, entry, listing }) => {
  const existing = await existingSolidTree(source);
  const fromExisting = existing && (await openFromTree(existing, entry.path));
  if (fromExisting) return fromExisting;

  if (
    listing?.solid &&
    listing.total <= archives.maxEntries &&
    !existing &&
    countRead(source) >= 2
  ) {
    const tree = await cachedSolidTree(source, listing.totalBytes);
    const fromFresh = tree && (await openFromTree(tree, entry.path));
    if (fromFresh) return fromFresh;
  }

  return openArchiveEntry(source, entry.path);
};

/** How long one entry may take to come out before nobody is still waiting. */
const READ_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * The bytes of one entry, straight out of the archive and nowhere else.
 *
 * `-so` writes to standard output, so nothing is ever placed on disk — the
 * whole point of this, and the thing a later change would quietly lose by
 * extracting to a temporary folder first.
 *
 * `-spd` matters as much: without it 7-Zip reads the name as a pattern, so an
 * entry genuinely called `report*.txt` would come back as every report in the
 * archive, joined end to end. The name is checked against the listing before
 * it gets here, which stops it naming another archive's business, but not one
 * name standing for several of its own.
 *
 * stderr is read and kept short on purpose: left unread it fills its pipe at
 * 64 KB and the extraction stops there, holding the connection open.
 */
const openArchiveEntry = (archiveAbsolutePath, entryPath) => {
  const child = spawn(
    SEVEN_ZIP_BIN,
    ['x', '-so', '-y', '-p', '-spd', '--', archiveAbsolutePath, entryPath],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let output = '';
  child.stderr.on('data', (chunk) => {
    output = `${output}${chunk}`.slice(-2000);
  });

  const timer = setTimeout(() => child.kill('SIGKILL'), READ_TIMEOUT_MS);
  timer.unref?.();

  const finished = new Promise<void>((resolve, reject) => {
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(
        error?.code === 'ENOENT'
          ? listingError('Archives cannot be read on this server.', 'ARCHIVE_TOOL_MISSING', 503)
          : error
      );
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve();
        return;
      }
      const error = new Error(`7z exited with code ${code}: ${output.trim().slice(-500)}`);
      reject(
        isArchivePasswordError(error)
          ? listingError(
              'This file is encrypted and cannot be read without its password.',
              'ARCHIVE_ENCRYPTED',
              409
            )
          : listingError('This entry could not be read.', 'ARCHIVE_UNREADABLE', 422)
      );
    });
  });

  return {
    stdout: child.stdout,
    finished,
    stop: () => {
      clearTimeout(timer);
      child.kill('SIGKILL');
    },
  };
};

module.exports = {
  browseArchive,
  readArchiveEntry,
  forgetArchiveReads,
  openFromTree,
  readBrowsableArchive,
  findArchiveEntry,
  openArchiveEntry,
  readArchiveListing,
  describeEntries,
  parseRecords,
  entryPathOf,
  levelOf,
  SEVEN_ZIP_BIN,
};
