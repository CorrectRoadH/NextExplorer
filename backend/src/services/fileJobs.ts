type Task = {
  type: 'plugin' | 'restore' | 'purge' | 'extract';
  name: string;
  count: number;
  resources: string[];
  execute(
    user: unknown,
    signal: AbortSignal,
    report: (progress: Record<string, unknown>) => void
  ): Promise<Record<string, unknown>>;
};
const { randomUUID } = require('node:crypto');
const { getDb } = require('./db.ts');
const users = require('./users.ts');
const {
  ConflictError,
  NotFoundError,
  ForbiddenError,
  ValidationError,
} = require('../errors/AppError.ts');
const { sanitizeClientMessage } = require('../middleware/errorHandler.ts');
const operations = require('./fileJobOperations.ts');
const logger = require('../utils/logger.ts');

const queues = new WeakMap();
const ttl = 24 * 60 * 60 * 1000;
const columns =
  'id, type, state, name, count, progress, created, updated, error, code, result IS NOT NULL AS hasResult';
const publicJob = (row) => ({
  ...row,
  hasResult: Boolean(row.hasResult),
  progress: JSON.parse(row.progress),
  ...(row.result ? { result: JSON.parse(row.result) } : {}),
});

function locks(plan) {
  const paths = new Set<string>(plan.resources ?? plan.items.map((i) => i.source.file));
  if (plan.target) paths.add(plan.target.file);
  const ancestors = new Set<string>();
  for (const file of paths) for (const parent of operations.parents(file)) ancestors.add(parent);
  return { paths, ancestors };
}
function overlaps(a, b) {
  for (const p of a.paths) if (b.paths.has(p) || b.ancestors.has(p)) return true;
  for (const p of b.paths) if (a.ancestors.has(p)) return true;
  return false;
}

function createQueue(db, runner = operations) {
  db.exec(`CREATE TABLE IF NOT EXISTS file_jobs(
 id TEXT PRIMARY KEY,owner TEXT NOT NULL,type TEXT NOT NULL,state TEXT NOT NULL,
 name TEXT,count INTEGER,created INTEGER,updated INTEGER,progress TEXT NOT NULL,
 plan TEXT,result TEXT,error TEXT,code TEXT);
 CREATE INDEX IF NOT EXISTS file_jobs_owner ON file_jobs(owner,updated);`);
  const pending = new Map();
  const running = new Map();
  const sweep = () =>
    db.prepare('DELETE FROM file_jobs WHERE plan IS NULL AND updated < ?').run(Date.now() - ttl);
  sweep();
  const finish = (id, state, result = null, error = null, code = null) => {
    db.prepare(
      'UPDATE file_jobs SET state=?,plan=NULL,updated=?,result=?,error=?,code=? WHERE id=?'
    ).run(state, Date.now(), result ? JSON.stringify(result) : null, error, code, id);
    pending.delete(id);
    running.delete(id);
  };
  for (const row of db
    .prepare('SELECT id,state,owner,plan FROM file_jobs WHERE plan IS NOT NULL ORDER BY rowid')
    .all()) {
    const plan = JSON.parse(row.plan);
    if (
      plan.transient ||
      row.state !== 'queued' ||
      plan.needsPassword ||
      Date.now() - plan.submitted > ttl
    ) {
      finish(row.id, 'interrupted', null, 'Interrupted. Check the files before retrying.');
    } else pending.set(row.id, { id: row.id, owner: row.owner, plan, locks: locks(plan) });
  }
  const record = (owner, id) => {
    const row = db
      .prepare('SELECT ' + columns + ',result FROM file_jobs WHERE owner=? AND id=?')
      .get(owner, id);
    if (!row) throw new NotFoundError('Job not found.');
    return publicJob(row);
  };
  async function run(job) {
    const { id, plan, owner } = job;
    const controller = new AbortController();
    running.set(id, { id, owner, plan, locks: job.locks, controller });
    pending.delete(id);
    db.prepare("UPDATE file_jobs SET state='running',updated=? WHERE id=?").run(Date.now(), id);
    const update = db.prepare('UPDATE file_jobs SET progress=?,updated=? WHERE id=?');
    let last = 0;
    const progress = {};
    function report(event) {
      for (const key of [
        'totalBytes',
        'copiedBytes',
        'completedItems',
        'currentName',
        'percent',
        'name',
      ])
        if (event[key] != null) progress[key] = event[key];
      if (Date.now() - last >= 250) {
        last = Date.now();
        update.run(JSON.stringify(progress), last, id);
      }
    }
    try {
      const user = await users.getById(owner);
      if (!user) throw new ForbiddenError();
      controller.signal.throwIfAborted();
      const result = job.execute
        ? await job.execute(user, controller.signal, report)
        : await runner.execute(plan, user, controller.signal, report, job.password, plan.ip);
      update.run(
        JSON.stringify({ ...progress, ...(!controller.signal.aborted && { percent: 100 }) }),
        Date.now(),
        id
      );
      finish(
        id,
        controller.signal.aborted
          ? 'cancelled'
          : (result.outcome ??
              (result.items?.some((i) => i.status === 'kept') ? 'partial' : 'done')),
        result
      );
    } catch (e) {
      update.run(JSON.stringify(progress), Date.now(), id);
      const cancelled = controller.signal.aborted;
      finish(
        id,
        cancelled ? 'cancelled' : 'failed',
        null,
        cancelled
          ? null
          : e.isOperational
            ? sanitizeClientMessage(e.message)
            : 'File operation failed.',
        e.code || null
      );
    } finally {
      job.password = undefined;
      queueMicrotask(pump);
    }
  }
  function pump() {
    for (const job of pending.values()) {
      if (running.size >= 3) return;
      if ([...running.values()].some((active) => overlaps(active.locks, job.locks))) continue;
      run(job).catch((err) => {
        running.delete(job.id);
        logger.error({ err }, 'Unable to persist file job');
        queueMicrotask(pump);
      });
    }
  }
  queueMicrotask(pump);
  function enqueue(owner, plan, password?: string, execute?: Task['execute']) {
    const lock = locks(plan);
    const active = [...pending.values(), ...running.values()];
    if (active.length >= 64 || active.filter((j) => j.owner === owner).length >= 16)
      throw new ConflictError('Too many pending jobs.');
    if (
      active.some(
        (j) =>
          overlaps(lock, j.locks) &&
          (plan.type === 'delete' ||
            j.plan.type === 'delete' ||
            plan.type === 'move' ||
            j.plan.type === 'move')
      )
    )
      throw new ConflictError('Another operation is using this path.');
    const id = randomUUID();
    sweep();
    db.prepare(
      "INSERT INTO file_jobs(id,owner,type,state,name,count,created,updated,progress,plan) VALUES (?,?,?,'queued',?,?,?,?,'{}',?)"
    ).run(
      id,
      owner,
      plan.type,
      plan.name || plan.items[0].name,
      plan.count ?? plan.items.length,
      plan.submitted,
      plan.submitted,
      JSON.stringify(execute ? { transient: true } : plan)
    );
    pending.set(id, {
      owner,
      id,
      plan,
      locks: lock,
      password,
      execute,
    });
    queueMicrotask(pump);
    return record(owner, id);
  }
  return {
    async submit(user, body, ip) {
      if (
        !body ||
        (body.password !== undefined &&
          (typeof body.password !== 'string' || body.password.length > 4096))
      )
        throw new ValidationError('Invalid job.');
      const owner = user.id;
      if (!(await users.getById(owner))) throw new ForbiddenError();
      const plan = { ...(await runner.prepare(body, user)), ip, submitted: Date.now() };
      return enqueue(owner, plan, plan.needsPassword ? body.password : undefined);
    },
    async submitTask(user, task: Task) {
      if (!(await users.getById(user.id))) throw new ForbiddenError();
      const { execute, ...meta } = task;
      return enqueue(user.id, { ...meta, submitted: Date.now() }, undefined, execute);
    },
    list(owner) {
      return db
        .prepare(
          'SELECT ' +
            columns +
            ' FROM file_jobs WHERE owner=? AND (plan IS NOT NULL OR updated>=?) ORDER BY (plan IS NOT NULL) DESC,updated DESC LIMIT 40'
        )
        .all(owner, Date.now() - ttl)
        .map(publicJob);
    },
    record,
    cancel(owner, id) {
      const job = record(owner, id);
      if (job.state === 'queued') finish(id, 'cancelled');
      else if (job.state === 'running') {
        db.prepare("UPDATE file_jobs SET state='cancelling' WHERE id=?").run(id);
        running.get(id)?.controller.abort();
      }
      return record(owner, id);
    },
    sweep,
  };
}
async function getQueue() {
  const db = await getDb();
  if (!queues.has(db)) queues.set(db, createQueue(db));
  return queues.get(db);
}
module.exports = { getQueue, createQueue };
