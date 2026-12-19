const router = require('express').Router();
const { getQueue } = require('../../services/fileJobs.ts');
const { ForbiddenError } = require('../../errors/AppError.ts');
const asyncHandler = require('../../utils/asyncHandler.ts');
const { clientAddress } = require('../../utils/clientAddress.ts');

router.use('/files/jobs', (req, res, next) => {
  if (!req.user?.id || req.user.id === 'anonymous' || req.guestSession || req.apiToken)
    throw new ForbiddenError('Sign in to use file jobs.');
  if (
    req.method === 'POST' &&
    (!req.is('application/json') || req.get('X-Requested-With') !== 'XMLHttpRequest')
  )
    throw new ForbiddenError();
  res.set('Cache-Control', 'no-store');
  next();
});
router.post(
  '/files/jobs',
  asyncHandler(async (req, res) => {
    const queue = await getQueue();
    const { archiveTask, trashTask } = require('../../services/selectionTasks.ts');
    const type = req.body?.type;
    const ip = clientAddress(req);
    const task =
      type === 'extractEntries'
        ? await archiveTask(req.body, req.user)
        : ['restore', 'purge', 'emptyTrash'].includes(type)
          ? await trashTask(req.body, req.user, ip)
          : null;
    const job = task
      ? await queue.submitTask(req.user, task)
      : await queue.submit(req.user, req.body, ip);
    res.status(202).json(job);
  })
);
const visible = (user, job) => job.type !== 'plugin' || user.roles?.includes('admin');
router.get(
  '/files/jobs',
  asyncHandler(async (req, res) =>
    res.json((await getQueue()).list(req.user.id).filter((job) => visible(req.user, job)))
  )
);
router.get(
  '/files/jobs/:id',
  asyncHandler(async (req, res) => {
    const job = (await getQueue()).record(req.user.id, req.params.id);
    if (!visible(req.user, job)) throw new ForbiddenError();
    res.json(job);
  })
);
router.post(
  '/files/jobs/:id/cancel',
  asyncHandler(async (req, res) => {
    const queue = await getQueue();
    if (!visible(req.user, queue.record(req.user.id, req.params.id))) throw new ForbiddenError();
    res.json(queue.cancel(req.user.id, req.params.id));
  })
);
module.exports = router;
