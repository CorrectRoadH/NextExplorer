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

const { getQueue } = require('../services/fileJobs.ts');
const { identity, verify } = require('../services/fileJobOperations.ts');

async function selection(plugin, paths, user, sizes: number[] = []) {
  const files: string[] = [];
  for (const name of paths) {
    if (
      typeof name !== 'string' ||
      name.includes('\\') ||
      name.split('/').some((part) => !part || part === '..' || part === '.') ||
      name.startsWith('share/')
    )
      throw new ValidationError('Expected a logical path.');
    const { accessInfo, resolved } = await resolvePathWithAccess({ user }, name);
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
    sizes.push(stat.size);
  }
  return files;
}

async function enqueuePlugin(plugin, paths, files, input, user) {
  const saved = await Promise.all(files.map((file) => identity(file)));
  return (await getQueue()).submitTask(user, {
    type: 'plugin',
    name: plugin.label.slice(0, 160),
    count: files.length,
    resources: files,
    async execute(fresh, signal, report) {
      if (!fresh.roles?.includes('admin')) throw new ForbiddenError();
      if (plugins.get(plugin.id) !== plugin) throw new ForbiddenError('Plugin changed.');
      const sizes: number[] = [];
      const current = await selection(plugin, paths, fresh, sizes);
      await Promise.all(current.map(async (file, i) => verify(saved[i], await identity(file))));
      if (
        plugin.matches &&
        !(await plugin.matches({ paths: current, sizes: Object.freeze(sizes), signal }))
      )
        throw new ValidationError('Unsupported plugin target.');
      signal.throwIfAborted();
      if (plugins.get(plugin.id) !== plugin) throw new ForbiddenError('Plugin changed.');
      const result = await plugin.run({
        paths: current,
        sizes: Object.freeze(sizes),
        userId: String(fresh.id),
        input,
        signal,
        report: ({ completedItems, currentName, percent }) => {
          if (
            Number.isInteger(completedItems) &&
            Number.isFinite(percent) &&
            typeof currentName === 'string'
          )
            report({
              completedItems: Math.max(0, Math.min(current.length, completedItems)),
              currentName: currentName.slice(0, 255),
              percent: Math.max(0, Math.min(100, percent)),
            });
        },
      });
      if (typeof result.text !== 'string' || result.password || result.choices)
        throw new Error('Expected a task result');
      return {
        text: result.text.slice(0, 16384),
        outcome: ['partial', 'failed'].includes(result.outcome) ? result.outcome : 'done',
      };
    },
  });
}

let active = 0;
router.post('/:id/settings', ensureAdmin, requireSession, async (req, res) => {
  if (!req.is('application/json') || req.get('X-Requested-With') !== 'XMLHttpRequest')
    throw new ForbiddenError('Invalid plugin request.');
  const plugin = plugins.get(req.params.id);
  if (!plugin?.settings) throw new NotFoundError('Unknown plugin settings.');
  if (!req.body || typeof req.body.action !== 'string' || JSON.stringify(req.body).length > 16384)
    throw new ValidationError('Invalid settings request.');
  if (active >= 4) return res.sendStatus(429);
  const controller = new AbortController();
  const abort = () => controller.abort();
  res.once('close', abort);
  active++;
  try {
    const result = await plugin.settings({
      userId: String(req.user.id),
      configDir: directories.config,
      signal: controller.signal,
      body: req.body,
    });
    if (!controller.signal.aborted) res.json(result);
  } catch {
    if (!controller.signal.aborted) res.status(502).json({ error: 'Plugin settings unavailable.' });
  } finally {
    res.off('close', abort);
    active--;
  }
});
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
    const sizes: number[] = [];
    const files = await selection(plugin, paths, req.user, sizes);
    if (controller.signal.aborted) return;
    const matched =
      !plugin.matches ||
      (await plugin.matches({
        paths: files,
        sizes: Object.freeze([...sizes]),
        signal: controller.signal,
      }));
    if (plugins.get(plugin.id) !== plugin) throw new ForbiddenError('Plugin changed.');
    if (controller.signal.aborted) return;
    if (probe) return res.json({ matched });
    if (!matched) throw new ValidationError('Unsupported plugin target.');
    if (!browse && plugin.background?.(input, sizes) === true) {
      const job = await enqueuePlugin(plugin, paths, files, input, req.user);
      return res.status(202).json({ job });
    }
    try {
      const result = await plugin.run({
        paths: files,
        sizes: Object.freeze(sizes),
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
