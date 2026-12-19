const path = require('node:path');
const { local, identity, verify } = require('./fileJobOperations.ts');
const { prepareSelection, extractSelection } = require('./archiveSelection.ts');
const trash = require('./trash/index.ts');
const activityLog = require('./activityLog.ts');
const { ValidationError, NotFoundError } = require('../errors/AppError.ts');

async function archiveTask(body, user) {
  local(body.path);
  if (body.destination !== undefined) local(body.destination);
  const plan = await prepareSelection({ user }, body);
  const source = await identity(plan.archive.absolutePath);
  const target = await identity(plan.destinationAbsolutePath, true);
  return {
    type: 'extract',
    name: path.basename(source.file),
    count: plan.asked.length,
    resources: [source.file, target.file],
    async execute(fresh, signal, report) {
      const current = await prepareSelection({ user: fresh }, body);
      verify(source, await identity(current.archive.absolutePath));
      verify(target, await identity(current.destinationAbsolutePath, true));
      signal.throwIfAborted();
      let result;
      await extractSelection(current, signal, () => (event) => {
        if (event.type === 'error')
          throw Object.assign(new Error(event.message), { code: event.code, isOperational: true });
        if (event.type === 'done') result = event;
        else report(event);
      });
      if (!result) throw Error('Extraction failed');
      return result;
    },
  };
}

async function trashTask(body, user, ip) {
  const { id, paths, destination, shares, forgetUnavailable } = body;
  const empty = body.type === 'emptyTrash';
  const purge = empty || body.type === 'purge';
  const visible = new Map(
    (await trash.listItems({ user })).items.map((item) => [item.id, item.name] as const)
  );
  const entries = !purge && id !== undefined;
  const ids = empty ? [...visible.keys()] : trash.validateIds(entries ? [id] : body.ids);
  if (ids.some((key) => !visible.has(key)))
    throw new NotFoundError('This item is not in your trash.');
  const count = entries ? trash.validateEntryPaths(paths).length : ids.length;
  if (count > 20000) throw new ValidationError('Too many items.');
  if (!purge) trash.validateSharesChoice(shares);
  const selected = entries ? { id, paths, destination, shares } : { ids, destination, shares };
  const chosen = !purge && destination !== undefined;
  const resources = ids.map((key) => 'trash:' + key);
  let target;
  if (chosen) {
    local(destination);
    target = await identity(
      (await trash.prepareRestoreTo(selected, { user })).target.absolutePath,
      true
    );
    resources.push(target.file);
  }
  return {
    type: purge ? 'purge' : 'restore',
    name: destination && chosen ? destination : visible.get(ids[0]) || 'Trash',
    count,
    resources,
    async execute(fresh, signal, report) {
      const context = { user: fresh, signal, report };
      let result;
      if (chosen) {
        const plan = await trash.prepareRestoreTo(selected, context);
        verify(target, await identity(plan.target.absolutePath, true));
        signal.throwIfAborted();
        result = await trash.executeRestoreTo(plan, { signal, onEvent: report });
      } else if (empty) result = await trash.emptyTrash(context, new Set(ids));
      else if (purge)
        result = await trash.purgeItems(ids, context, {
          forgetUnavailable: forgetUnavailable === true,
        });
      else if (entries) result = await trash.restoreEntries(id, paths, context, { shares });
      else result = await trash.restoreItems(ids, context, { shares });
      if (!signal.aborted) report({ completedItems: count });
      await activityLog.record({
        action: purge ? 'file.purge' : 'file.restore',
        user: fresh,
        target: chosen ? destination : result.items?.[0]?.name || null,
        detail: { items: result.items?.length ?? result.purged },
        req: { user: fresh, ip },
      });
      const partial = empty
        ? result.purged !== count
        : result.items.some((i) => !['restored', 'purged', 'forgotten'].includes(i.status));
      return { ...result, outcome: partial ? 'partial' : 'done' };
    },
  };
}
module.exports = { archiveTask, trashTask };
