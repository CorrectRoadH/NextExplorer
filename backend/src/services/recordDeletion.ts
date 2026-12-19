const activityLog = require('./activityLog.ts');
/**
 * What a deletion writes down.
 *
 * Into the trash is one thing and off the disk is another, and the day
 * somebody comes looking, which of the two it was is the question. Both routes
 * record through here: the interface uses the streamed one, and a deletion
 * that only the plain one recorded would be a log with a hole exactly where
 * people look.
 *
 * Read from what each deletion did, and not from the `permanent` flag the
 * request carried. That flag is what the caller asked for, which is not what
 * happened: with the trash switched off, the interface asks for nothing in
 * particular — there is no trash to choose — and every file it deleted for
 * good was written down as having been moved to the trash that does not
 * exist. The service already answers per item, `trashed` or `deleted`, and
 * that is the only account of it that cannot be wrong.
 *
 * One line per outcome, so a selection that was partly kept and partly
 * removed says both rather than the first one twice. An item that did not go
 * anywhere — already missing, or refused by the trash and left where it is —
 * writes nothing at all, where it used to be counted among the deleted.
 */
const ACTION_FOR = { trashed: 'file.delete', deleted: 'file.purge' };

const recordDeletion = async ({ results, req }) => {
  const byAction = new Map();
  for (const result of Array.isArray(results) ? results : []) {
    const action = ACTION_FOR[result?.status];
    if (!action) continue;
    if (!byAction.has(action)) byAction.set(action, []);
    byAction.get(action).push(result.path);
  }

  for (const [action, paths] of byAction) {
    await activityLog.record({
      action,
      user: req.user,
      target: paths[0] || null,
      detail: paths.length > 1 ? { items: paths.length } : null,
      req,
    });
  }

  // The part of a deletion that nothing on screen showed. A file is one line
  // in a folder and its earlier versions are none, so a deletion that took
  // ten of them said as much as one that took none — and versions are the
  // half that cannot be restored from anywhere.
  const withHistory = (Array.isArray(results) ? results : []).filter(
    (result) => Number(result?.versionsPurged) > 0
  );
  if (withHistory.length === 0) return;
  const versions = withHistory.reduce((total, result) => total + result.versionsPurged, 0);
  const bytes = withHistory.reduce(
    (total, result) => total + (Number(result.versionBytesPurged) || 0),
    0
  );
  await activityLog.record({
    action: 'versions.purge',
    user: req.user,
    target: withHistory[0].path,
    detail: {
      versions,
      bytes,
      ...(withHistory.length > 1 ? { files: withHistory.length } : {}),
      with: 'file',
    },
    req,
  });
};

module.exports = recordDeletion;
