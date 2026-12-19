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
    const job = await (await getQueue()).submit(req.user, req.body, clientAddress(req));
    res.status(202).json(job);
  })
);
router.get(
  '/files/jobs',
  asyncHandler(async (req, res) => res.json((await getQueue()).list(req.user.id)))
);
router.get(
  '/files/jobs/:id',
  asyncHandler(async (req, res) => res.json((await getQueue()).record(req.user.id, req.params.id)))
);
router.post(
  '/files/jobs/:id/cancel',
  asyncHandler(async (req, res) => res.json((await getQueue()).cancel(req.user.id, req.params.id)))
);
module.exports = router;
