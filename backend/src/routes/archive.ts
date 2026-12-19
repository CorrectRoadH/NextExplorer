const express = require('express');

const path = require('path');

const { startNdjsonStream } = require('../utils/ndjsonStream.ts');

const {
  browseArchive,
  findArchiveEntry,
  readArchiveEntry,
} = require('../services/archiveBrowseService.ts');
const { toExtension, resolveMimeType } = require('../utils/fileTypes.ts');
const { encodeContentDisposition } = require('./files/utils.ts');
const logger = require('../utils/logger.ts');
const asyncHandler = require('../utils/asyncHandler.ts');

const router = express.Router();

/**
 * Looking inside an archive, without unpacking it.
 *
 * The address of the archive is a real path on disk, and the position inside
 * it is a separate parameter. Not one virtual path like
 * `/Work/pack.zip/inner/file`: twenty-six files resolve a path and every one
 * of them takes what comes back for a real file — renaming, deleting,
 * uploading, thumbnails, shares, folder sizes, the search index. Teaching all
 * of them a second kind of path is where the holes would be. Here the archive
 * goes through the same resolution as any other file, and what is inside it
 * never leaves this route.
 */

const {
  resolveArchive,
  prepareSelection,
  extractSelection,
} = require('../services/archiveSelection.ts');
router.get(
  '/archive/list',
  asyncHandler(async (req, res) => {
    const archive = await resolveArchive(req);
    const inside = typeof req.query.inside === 'string' ? req.query.inside : '';

    const listing = await browseArchive(archive.absolutePath, inside);

    return res.json({
      path: archive.relativePath,
      name: path.basename(archive.relativePath),
      ...listing,
    });
  })
);

/**
 * One file out of an archive, without unpacking the rest of it.
 *
 * Always as an attachment. A file inside somebody's archive is somebody else's
 * HTML as easily as their photograph, and served inline it would run on this
 * application's origin: that is a decision about previewing, not about reading,
 * and it is not made here. The type is still declared, so a saved file arrives
 * named and typed as what it is, and `nosniff` stops the browser arguing.
 */
router.get(
  '/archive/entry',
  asyncHandler(async (req, res) => {
    const archive = await resolveArchive(req);
    const wanted = typeof req.query.entry === 'string' ? req.query.entry : '';
    // `source` is the archive the entry is actually read from, which for a
    // compound one is the decompressed copy rather than the file on the volume.
    const found = await findArchiveEntry(archive.absolutePath, wanted);
    const { entry } = found;

    const name = entry.path.slice(entry.path.lastIndexOf('/') + 1);
    res.setHeader('Content-Type', resolveMimeType(toExtension(name)));
    res.setHeader('Content-Disposition', encodeContentDisposition(name, 'attachment'));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Robots-Tag', 'noindex');
    // What the archive says the entry weighs, which is what `-so` writes. A
    // damaged archive that writes less ends the download short, which is what
    // it is, rather than looking like a file that arrived whole.
    if (Number.isFinite(entry.size)) res.setHeader('Content-Length', String(entry.size));

    // From the archive, or from the tree a solid one was extracted into.
    const reading = await readArchiveEntry(found);

    // Whoever closed the tab is not waiting for the rest of it, and 7-Zip would
    // otherwise go on decompressing into a pipe nobody reads.
    res.once('close', () => {
      if (!res.writableEnded) reading.stop();
    });

    reading.stdout.pipe(res);

    try {
      await reading.finished;
    } catch (error) {
      reading.stop();
      if (res.headersSent) {
        // The answer was already on its way: there is no status left to send,
        // and ending it short is the only honest thing available.
        logger.warn({ err: error, entry: entry.path }, 'Reading an archive entry stopped short');
        res.destroy();
        return;
      }
      throw error;
    }
  })
);

/**
 * Take some of an archive out onto the volume, without unpacking the rest.
 *
 * The other half of looking inside one: a folder of photographs in a backup is
 * found here and wanted *there*, and downloading it and putting it back is not
 * an answer on a server somebody reaches from a phone.
 *
 * What comes out goes into the folder the archive is in unless the body names
 * another one, which is the folder somebody picked in the dialog. A named
 * destination is not a shortcut around anything: it is authorized exactly like
 * the default is, so the answer to "may I write here" is the same whoever asks
 * and wherever they point.
 */
router.post(
  '/archive/extract',
  asyncHandler(async (req, res) => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const onClose = () => {
      if (!res.writableEnded) abort();
    };
    req.once('aborted', abort);
    res.once('close', onClose);

    let streaming = false;
    try {
      const plan = await prepareSelection(
        { user: req.user, guestSession: req.guestSession },
        req.body ?? {}
      );
      await extractSelection(plan, controller.signal, () => {
        streaming = true;
        return startNdjsonStream(res);
      });
    } finally {
      req.off('aborted', abort);
      res.off('close', onClose);
      if (streaming) res.end();
    }
  })
);

module.exports = router;
