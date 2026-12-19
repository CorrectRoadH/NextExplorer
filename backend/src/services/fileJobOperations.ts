const fs = require('node:fs/promises');
const path = require('node:path');
const { mapWithConcurrency } = require('../utils/mapWithConcurrency.ts');
const { combineRelativePath, ensureValidName } = require('../utils/pathUtils.ts');
const { authorizeAndResolve, ACTIONS } = require('./authorizationService.ts');
const { ValidationError, ForbiddenError, ConflictError } = require('../errors/AppError.ts');
const {
  resolveDeleteTargets,
  deleteItems,
  prepareTransfer,
  executeTransfer,
} = require('./fileTransferService.ts');
const { getTrashSettings } = require('./trash/settings.ts');
const recordDeletion = require('./recordDeletion.ts');
const archives = require('./archiveOperations.ts');
const recent = require('./recentDestinationsService.ts');

function local(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length > 4096 ||
    value.includes('\\') ||
    value.includes('\0') ||
    value.split('/').some((p) => !p || p === '.' || p === '..') ||
    value.split('/')[0] === 'share'
  )
    throw new ValidationError('Expected a local volume path.');
  return value;
}

async function identity(file: string, directory = false) {
  const stat = await fs.lstat(file, { bigint: true });
  if ((!stat.isFile() && !stat.isDirectory()) || (directory && !stat.isDirectory()) || !stat.ino)
    throw new ValidationError('Unsupported job target.');
  return {
    file: await fs.realpath(file),
    key: [stat.dev, stat.ino, stat.birthtimeNs, directory ? '' : stat.ctimeNs].join(':'),
  };
}
function verify(saved, current) {
  if (!saved || saved.file !== current.file || saved.key !== current.key)
    throw new ConflictError('The selected item changed. Review it before retrying.');
}

async function resolve(context, logical, action, directory = false) {
  const { allowed, resolved } = await authorizeAndResolve(context, logical, action);
  if (!allowed || !resolved || resolved.shareInfo) throw new ForbiddenError();
  return identity(resolved.absolutePath, directory);
}

async function prepare(body, user) {
  const { type } = body;
  if (!['delete', 'copy', 'move', 'extract', 'compress'].includes(type))
    throw new ValidationError('Unknown operation.');
  const input =
    type === 'extract'
      ? [{ name: path.posix.basename(local(body.path)), path: path.posix.dirname(body.path) }]
      : body.items;
  if (!Array.isArray(input) || !input.length || input.length > 20000)
    throw new ValidationError('Select between 1 and 20000 items.');
  const context = { user };
  const items = await mapWithConcurrency(
    input,
    async (item) => {
      if (
        typeof item?.name !== 'string' ||
        typeof item.path !== 'string' ||
        item.name.includes('/')
      )
        throw new ValidationError('Invalid selection.');
      const name = ensureValidName(item.name);
      if (name !== item.name) throw new ValidationError('Invalid item name.');
      const parent = local(item.path);
      const logical = local(combineRelativePath(parent, name));
      const source = await resolve(
        context,
        logical,
        type === 'delete' || type === 'move' ? ACTIONS.delete : ACTIONS.read
      );
      return {
        path: parent,
        name,
        ...(item.newName ? { newName: ensureValidName(item.newName) } : {}),
        logical,
        source,
        permanent: type === 'delete' && item.permanent === true,
      };
    },
    8
  );
  const names = new Set(items.map((item) => item.source.file));
  if (
    names.size !== items.length ||
    items.some(({ source }) => parents(source.file).some((p) => names.has(p)))
  )
    throw new ConflictError('Selection contains overlapping paths.');
  const destination =
    type === 'delete' ? '' : type === 'extract' ? items[0].path : local(body.destination);
  const target = destination
    ? await resolve(
        context,
        destination,
        type === 'copy' || type === 'move' ? ACTIONS.read : ACTIONS.createFile,
        true
      )
    : null;
  if (
    type === 'extract' &&
    body.destination != null &&
    !['current', 'folder'].includes(body.destination)
  )
    throw new ValidationError('Invalid archive destination.');
  const trash = type === 'delete' && (await getTrashSettings()).enabled;
  if (type === 'delete' && body.requireTrash && !trash)
    throw new ConflictError('Trash settings changed.');
  return {
    type,
    items,
    destination,
    target,
    trash,
    name: type === 'compress' && typeof body.name === 'string' ? body.name : undefined,
    current: body.destination === 'current',
    needsPassword: type === 'extract' && !!body.password,
  };
}

function parents(file: string) {
  const result = [];
  for (let dir = path.dirname(file); dir !== path.dirname(dir); dir = path.dirname(dir))
    result.push(dir);
  return result;
}

async function execute(plan, user, signal, progress, password, ip) {
  const { type, items, destination, target } = plan;
  const context = { user };
  const options = { user, signal };
  signal.throwIfAborted();
  if (type === 'delete') {
    const results = [];
    const expected = new Map(items.map((i) => [i.logical, i.source]));
    try {
      for (const permanent of [false, true]) {
        const group = items.filter((i) => i.permanent === permanent);
        if (!group.length) continue;
        signal.throwIfAborted();
        const targets = await resolveDeleteTargets(group, context);
        if (targets.some((t) => !t.exists || t.shareInfo))
          throw new ConflictError('An item is no longer available.');
        await deleteItems(group, {
          ...options,
          targets,
          permanent: permanent || !plan.trash,
          requireTrash: plan.trash && !permanent,
          concurrency: 2,
          verifyTarget: async (t) => {
            verify(expected.get(t.item.logical), await identity(t.absolutePath));
            signal.throwIfAborted();
          },
          onResult: (r) => {
            results.push(r);
            progress({
              completedItems: results.length,
              percent: Math.round((100 * results.length) / items.length),
              currentName: path.basename(r.path),
            });
          },
        });
      }
    } finally {
      await recordDeletion({ results, req: { user, ip } });
    }
    return { success: true, items: results };
  }
  await mapWithConcurrency(
    items,
    async (item) => {
      signal.throwIfAborted();
      verify(
        item.source,
        await resolve(context, item.logical, type === 'move' ? ACTIONS.delete : ACTIONS.read)
      );
    },
    8
  );
  verify(
    target,
    await resolve(
      context,
      destination,
      type === 'copy' || type === 'move' ? ACTIONS.read : ACTIONS.createFile,
      true
    )
  );
  signal.throwIfAborted();
  if (type === 'copy' || type === 'move') {
    const prep = await prepareTransfer(items, destination, type, options);
    progress({ totalBytes: prep.totalBytes });
    const sources = new Map(items.map((item) => [item.source.file, item.source]));
    const result = await executeTransfer(prep, type, progress, {
      signal,
      verifySource: async (entry) => {
        const current = await identity(entry.sourceAbsolute);
        verify(sources.get(current.file), current);
        signal.throwIfAborted();
      },
    });
    await recent.record(user.id, prep.destinationRelative);
    return { success: true, ...result };
  }
  let result;
  const body =
    type === 'extract'
      ? { path: items[0].logical, destination: plan.current ? 'current' : 'folder', password }
      : { items, destination, name: plan.name };
  await archives[type](body, context, signal, () => (event) => {
    if (event.type === 'error')
      throw Object.assign(new Error(event.message), { code: event.code, isOperational: true });
    if (event.type === 'done') result = event;
    else progress(event);
  });
  if (!result) throw Error('Archive operation failed');
  return result;
}

module.exports = { prepare, execute, parents, identity, verify, local };
