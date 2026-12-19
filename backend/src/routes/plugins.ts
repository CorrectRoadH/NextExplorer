const path = require('node:path');
const fs = require('node:fs/promises');
const { ensureAdmin } = require('../middleware/ensureAdmin.ts');
const { resolvePathWithAccess } = require('../services/accessManager.ts');
const { ForbiddenError, ValidationError, NotFoundError } = require('../errors/AppError.ts');
const { createMarket } = require('../plugins/market.ts');
const { directories } = require('../config/index.ts');
const router = require('express').Router();
const market = createMarket(directories.config);
const { plugins } = market;

const requireSession = (req, res, next) => {
  if (!req.user?.id || req.user.id === 'anonymous' || req.guestSession)
    throw new ForbiddenError('Administrator session required.');
  res.set('Cache-Control', 'no-store');
  next();
};

router.get('/', ensureAdmin, requireSession, (_req, res) => {
  res.json(
    Array.from(plugins.values(), ({ id, label, kind, multiple, extensions }) => ({
      id,
      label,
      kind,
      multiple,
      extensions,
    }))
  );
});

router.get('/market', ensureAdmin, requireSession, (_req, res) => res.json(market.snapshot()));
router.post('/market/manage', ensureAdmin, requireSession, async (req, res) => {
  if (!req.is('application/json') || req.get('X-Requested-With') !== 'XMLHttpRequest')
    throw new ForbiddenError('Invalid plugin request.');
  res.json(await market.change(req.body));
});

let active = 0;
router.post('/:id', ensureAdmin, requireSession, async (req, res) => {
  if (!req.is('application/json') || req.get('X-Requested-With') !== 'XMLHttpRequest')
    throw new ForbiddenError('Invalid plugin request.');
  const plugin = plugins.get(req.params.id);
  if (!plugin) throw new NotFoundError('Unknown plugin.');
  const { paths, input = '' } = req.body;
  if (
    !Array.isArray(paths) ||
    !paths.length ||
    paths.length > (plugin.multiple ? 20 : 1) ||
    new Set(paths).size !== paths.length ||
    typeof input !== 'string' ||
    input.length > 4096
  )
    throw new ValidationError('Invalid plugin selection.');
  if (active >= 4) return res.sendStatus(429);
  active++;
  try {
    const files: string[] = [];
    for (const name of paths) {
      if (
        typeof name !== 'string' ||
        name.includes('\\') ||
        name.split('/').some((part) => !part || part === '..' || part === '.') ||
        name.startsWith('share/')
      )
        throw new ValidationError('Expected a logical path.');
      const { accessInfo, resolved } = await resolvePathWithAccess({ user: req.user }, name);
      if (
        !resolved ||
        resolved.shareInfo ||
        !accessInfo.canAccess ||
        !accessInfo.canRead ||
        !accessInfo.canDownload
      )
        throw new ForbiddenError('Download permission required.');
      const file = resolved.absolutePath;
      const stat = await fs.lstat(file);
      if (
        (await fs.realpath(file)) !== file ||
        !(plugin.kind === 'directory' ? stat.isDirectory() : stat.isFile()) ||
        (plugin.extensions && !plugin.extensions.includes(path.extname(file).toLowerCase()))
      )
        throw new ValidationError('Unsupported plugin target.');
      files.push(file);
    }
    try {
      res.json(await plugin.run({ paths: files, input, userId: String(req.user.id) }));
    } catch {
      res.status(502).json({ error: 'Plugin execution failed.' });
    }
  } finally {
    active--;
  }
});
module.exports = router;
