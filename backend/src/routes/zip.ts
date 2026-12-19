const router = require('express').Router();
const asyncHandler = require('../utils/asyncHandler.ts');
const { startNdjsonStream } = require('../utils/ndjsonStream.ts');
const operations = require('../services/archiveOperations.ts');

for (const name of ['compress', 'extract']) {
  router.post(
    name === 'extract' ? '/files/zip/extract' : '/files/zip/compress',
    asyncHandler(async (req, res) => {
      const controller = new AbortController();
      const abort = () => controller.abort();
      req.once('aborted', abort);
      res.once('close', abort);
      try {
        await operations[name](
          req.body,
          { user: req.user, guestSession: req.guestSession },
          controller.signal,
          () => startNdjsonStream(res)
        );
        res.end();
      } finally {
        req.off('aborted', abort);
        res.off('close', abort);
      }
    })
  );
}
module.exports = router;
