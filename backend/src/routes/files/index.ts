const express = require('express');
const fileRoutes = require('./file.ts');
const folderRoutes = require('./folder.ts');
const renameRoutes = require('./rename.ts');
const transferRoutes = require('./transfer.ts');
const deleteRoutes = require('./delete.ts');
const downloadRoutes = require('./download.ts');
const previewRoutes = require('./preview.ts');
const mediaRoutes = require('./media.ts');

const router = express.Router();

router.use(require('./jobs.ts'));
router.use(fileRoutes);
router.use(folderRoutes);
router.use(renameRoutes);
router.use(transferRoutes);
router.use(deleteRoutes);
router.use(downloadRoutes);
router.use(previewRoutes);
router.use(mediaRoutes);

module.exports = router;
