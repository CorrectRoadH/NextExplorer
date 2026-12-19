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
    Array.from(plugins.values(), ({ id, label, kind, multiple, extensions, matches }) => ({
      id,
      label,
      kind,
      multiple,
      extensions,
      conditional: matches ? true : undefined,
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
  const { paths, input = '', probe, browse } = req.body;
  if (
    (probe !== undefined && typeof probe !== 'boolean') ||
    (browse !== undefined &&
      (!browse ||
        !['list', 'preview'].includes(browse.operation) ||
        typeof browse.snapshot !== 'string' ||
        !/^[a-f0-9]{64}$/.test(browse.snapshot) ||
        typeof browse.path !== 'string' ||
        browse.path.length > 4096 ||
        !browse.path.startsWith('/') ||
        browse.path.includes('\0') ||
        (browse.path !== '/' &&
          browse.path
            .slice(1)
            .split('/')
            .some((part) => !part || part === '.' || part === '..')))) ||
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
  const controller = new AbortController();
  const abort = () => controller.abort();
  res.once('close', abort);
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
      const matched = !plugin.matches || (await plugin.matches({ paths: files }));
      if (controller.signal.aborted) return;
      if (probe) return res.json({ matched });
      if (!matched) return res.status(400).json({ error: 'Unsupported plugin target.' });
      const result = await plugin.run({
        paths: files,
        input,
        userId: String(req.user.id),
        signal: controller.signal,
        browse,
      });
      if (!controller.signal.aborted) res.json(result);
    } catch {
      if (!controller.signal.aborted) res.status(502).json({ error: 'Plugin execution failed.' });
    }
  } finally {
    res.off('close', abort);
    active--;
  }
});
module.exports = router;
