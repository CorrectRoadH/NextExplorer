const fs = require('fs/promises');
const path = require('path');

const { normalizeRelativePath } = require('../utils/pathUtils.ts');
const { resolvePathWithAccess } = require('../services/accessManager.ts');
const { ACTIONS, authorizeAndResolve } = require('../services/authorizationService.ts');
const { track: trackInFlight } = require('../services/inFlightFiles.ts');
const { removeInventoried } = require('../utils/ownedTree.ts');
const { mapWithConcurrency } = require('../utils/mapWithConcurrency.ts');
const { throttlePercent } = require('../utils/ndjsonStream.ts');
const { sanitizeClientMessage } = require('../middleware/errorHandler.ts');
const { ensureStorageAvailable } = require('../services/uploadStorageGuard.ts');
const {
  ensureArchiveWithinLimits,
  extractIntoCurrentFolder,
} = require('../services/archiveExtraction.ts');
const { extractArchiveEntries } = require('../services/archiveService.ts');
const { getSupportedArchiveExtensions } = require('../services/archiveService.ts');
const { readBrowsableArchive, entryPathOf } = require('../services/archiveBrowseService.ts');

const logger = require('../utils/logger.ts');

const { ValidationError, ForbiddenError, NotFoundError } = require('../errors/AppError.ts');

/** The archive named by the request, once the caller is allowed to read it. */
const resolveArchive = async (req, named = req.query?.path) => {
  const relativePath = normalizeRelativePath(typeof named === 'string' ? named : '');
  if (!relativePath) {
    throw new ValidationError('The path of an archive is required.');
  }

  const context = { user: req.user, guestSession: req.guestSession };
  let accessInfo;
  let resolved;
  try {
    ({ accessInfo, resolved } = await resolvePathWithAccess(context, relativePath));
  } catch (_) {
    throw new NotFoundError('Path not found.');
  }

  if (!accessInfo || !accessInfo.canAccess || !accessInfo.canRead) {
    throw new ForbiddenError(accessInfo?.denialReason || 'Path is not accessible.');
  }

  let stats;
  try {
    stats = await fs.stat(resolved.absolutePath);
  } catch (error) {
    if (error?.code === 'ENOENT') throw new NotFoundError('Path not found.');
    throw error;
  }
  if (!stats.isFile()) {
    throw new ValidationError('That is not an archive.');
  }

  // Only what this build of 7-Zip can actually read, and only what the
  // configuration offers as an archive: the same list extraction is held to,
  // so nothing is browsable that could not then be extracted.
  const extension = path.extname(resolved.relativePath).slice(1).toLowerCase();
  const supported = await getSupportedArchiveExtensions();
  if (!supported.includes(extension)) {
    throw new ValidationError('That kind of file cannot be opened as an archive.');
  }

  return { absolutePath: resolved.absolutePath, relativePath: resolved.relativePath };
};

async function prepareSelection(context, body) {
  const archive = await resolveArchive(context, body.path);
  const asked = Array.isArray(body.entries) ? body.entries : [];
  if (asked.length === 0) {
    throw new ValidationError('At least one entry is required.');
  }

  // The folder the archive is in, and the right to write in it. Read on the
  // archive is not enough: what comes out of it is a new file on somebody's
  // volume, and a folder an administrator made read-only stays read-only.

  const asDestination = typeof body.destination === 'string' ? body.destination : '';
  const destinationRelativePath = normalizeRelativePath(
    asDestination.trim() ? asDestination : path.posix.dirname(archive.relativePath || '')
  );
  for (const action of [ACTIONS.createFolder, ACTIONS.createFile]) {
    const { allowed, accessInfo } = await authorizeAndResolve(
      context,
      destinationRelativePath,
      action
    );
    if (!allowed) {
      throw new ForbiddenError(accessInfo?.denialReason || 'Destination is read-only.');
    }
  }
  const { resolved: destinationResolved } = await authorizeAndResolve(
    context,
    destinationRelativePath,
    ACTIONS.createFile
  );
  const destinationAbsolutePath = destinationResolved?.absolutePath;
  if (!destinationAbsolutePath) throw new ForbiddenError('Cannot resolve destination folder.');

  // A folder that is not there, or is not a folder, is said plainly here: the
  // first thing the extraction does is create a staging directory inside it,
  // and that failure arrives halfway through a stream of progress events.
  const destinationStat = await fs.stat(destinationAbsolutePath).catch(() => null);
  if (!destinationStat?.isDirectory()) {
    throw new NotFoundError('That destination folder does not exist.');
  }

  return { archive, destinationAbsolutePath, destinationRelativePath, asked };
}
async function extractSelection(
  { archive, destinationAbsolutePath, destinationRelativePath, asked },
  signal,
  start
) {
  const { source, listing } = await readBrowsableArchive(archive.absolutePath);

  // Each name is looked up in the listing rather than taken on trust, and a
  // folder stands for everything under it: what is extracted is entries this
  // archive holds, named as it names them.
  const selected = new Map();
  for (const name of asked) {
    const wanted = entryPathOf(typeof name === 'string' ? name : '');
    if (wanted === null) {
      throw new ValidationError('That is not something inside this archive.');
    }
    const under = listing.entries.filter(
      (entry) => entry.path === wanted || entry.path.startsWith(`${wanted}/`)
    );
    if (under.length === 0) {
      throw new NotFoundError('That is not in this archive.');
    }
    for (const entry of under) selected.set(entry.path, entry);
  }

  const chosen = [...selected.values()];
  if (chosen.some((entry) => entry.encrypted)) {
    throw new ForbiddenError(
      'This file is encrypted and cannot be extracted without its password.'
    );
  }

  const totalBytes = chosen.reduce((sum, entry) => sum + (entry.size || 0), 0);
  ensureArchiveWithinLimits({ entryCount: chosen.length, totalBytes });
  await ensureStorageAvailable(destinationAbsolutePath, totalBytes, 'destination storage');

  // Written into a hidden folder of its own first, and moved out of it only
  // once whole: a name that appears on the volume meanwhile is never replaced,
  // and a failure has nothing of its own under a real name to take back.
  const stagingAbsolutePath = await fs.mkdtemp(
    path.join(destinationAbsolutePath, '.nextexplorer-extract-')
  );
  const movedPaths = [];
  const inFlight = trackInFlight(stagingAbsolutePath, 'staging-directory');

  // Everything above throws before a byte is written, so a refusal is still an
  // ordinary HTTP error. From here the answer is the same stream of events the
  // other archive operations write.
  const writeEvent = start();
  writeEvent({ type: 'start', name: path.posix.basename(chosen[0].path) });
  const onPercent = throttlePercent(writeEvent);

  try {
    await extractArchiveEntries(
      source,
      stagingAbsolutePath,
      chosen.map((entry) => entry.path),
      onPercent,
      { signal }
    );

    const items = await extractIntoCurrentFolder({
      stagingDirectory: stagingAbsolutePath,
      destinationDirectory: destinationAbsolutePath,
      relativeParentPath: destinationRelativePath,
      movedPaths,
    });
    // The staging directory is this route's own, created a moment ago under
    // the cache: it never holds anything anybody put there, so it does not
    // go through the trash.

    await fs.rm(stagingAbsolutePath, { recursive: true, force: true });
    writeEvent({
      type: 'done',
      success: true,
      item: items.length === 1 ? items[0] : null,
      items,
    });
  } catch (error) {
    logger.warn({ err: error, archive: archive.relativePath }, 'Extracting from an archive failed');

    await fs.rm(stagingAbsolutePath, { recursive: true, force: true });
    // What this placed, and only that: a file somebody saved into a placed
    // folder in the meantime stays, with the folders holding it.
    await mapWithConcurrency(movedPaths, (moved) => removeInventoried(moved.path, moved.inventory));
    writeEvent({
      type: 'error',
      message: sanitizeClientMessage(error.message || 'Extraction failed.'),
      code: error.code || 'EXTRACT_FAILED',
    });
  } finally {
    inFlight.release();
  }
}
module.exports = { resolveArchive, prepareSelection, extractSelection };
