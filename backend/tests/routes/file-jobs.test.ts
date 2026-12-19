import { it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { hasSevenZip } from '../helpers/media-tools.ts';
import fs from 'node:fs/promises';
import path from 'node:path';
const { setupTestEnv, createTestApp } = require('../helpers/env-test-utils.ts');
let env, db, router, root;
beforeAll(async () => {
  env = await setupTestEnv({ tag: 'file-jobs-' });
  root = path.join(env.volumeDir, 'Media');
  await fs.mkdir(root);
  db = await env.requireFresh('src/services/db').getDb();
  db.prepare(
    `INSERT INTO users(id,email,username,roles,created_at,updated_at) VALUES('admin','admin@example.org','admin','["admin"]',datetime('now'),datetime('now'))`
  ).run();
  router = env.requireFresh('src/routes/files/jobs');
});
afterAll(async () => env.cleanup());
function api(id = 'admin') {
  return request(
    createTestApp({
      router,
      mountPath: '/api',
      user: { id, roles: ['admin'] },
      errorHandler: env.requireFresh('src/middleware/errorHandler').errorHandler,
    })
  );
}
const submit = (body) =>
  api().post('/api/files/jobs').set('X-Requested-With', 'XMLHttpRequest').send(body);
const item = (name) => ({ path: 'Media', name, permanent: true });
async function wait(id) {
  for (let i = 0; i < 150; i++) {
    const { body } = await api()
      .get('/api/files/jobs/' + id)
      .expect(200);
    if (!['queued', 'running'].includes(body.state)) return body;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw Error('Timeout');
}
it('deletes after submission without a progress connection and isolates owners', async () => {
  await fs.writeFile(path.join(root, 'one'), 'one');
  const { body } = await submit({ type: 'delete', items: [item('one')] }).expect(202);
  await api('other')
    .get('/api/files/jobs/' + body.id)
    .expect(404);
  await api('anonymous').get('/api/files/jobs').expect(403);
  expect(await wait(body.id)).toMatchObject({
    state: 'done',
    result: { items: [{ status: 'deleted' }] },
  });
  await expect(fs.stat(path.join(root, 'one'))).rejects.toHaveProperty('code', 'ENOENT');
});
it('refuses overlapping paths and ignores HTTP disconnects for all five operations', async () => {
  await fs.mkdir(path.join(root, 'dst'));
  await fs.writeFile(path.join(root, 'book.txt'), 'example');
  await submit({ type: 'delete', items: [item('dst'), item('dst')] }).expect(409);
  for (const type of ['copy', 'move', 'compress', 'extract']) {
    const payload =
      type === 'extract'
        ? { type, path: 'Media/books.zip' }
        : {
            type,
            items: [item('book.txt')],
            destination: type === 'compress' ? 'Media' : 'Media/dst',
            name: 'books.zip',
          };
    if (type === 'compress') await fs.writeFile(path.join(root, 'book.txt'), 'example');
    const { body } = await submit(payload).expect(202);
    expect(await wait(body.id)).toMatchObject({ state: 'done' });
  }
  expect(await fs.readFile(path.join(root, 'books/book.txt'), 'utf8')).toBe('example');
});
it.skipIf(!(await hasSevenZip()))('extracts selected entries using the task queue', async () => {
  await fs.mkdir(path.join(root, 'picked'));
  const { body } = await submit({
    type: 'extractEntries',
    path: 'Media/books.zip',
    entries: ['book.txt'],
    destination: 'Media/picked',
  }).expect(202);
  expect((await wait(body.id)).state).toBe('done');
  expect(await fs.readFile(path.join(root, 'picked/book.txt'), 'utf8')).toBe('example');
});
it('checks identity before resuming a queued deletion and never repeats running work', async () => {
  const { prepare } = env.requireFresh('src/services/fileJobOperations');
  const { createQueue } = env.requireFresh('src/services/fileJobs');
  const plan = await prepare(
    { type: 'delete', items: [item('book.txt')] },
    { id: 'admin', roles: ['admin'] }
  );
  await fs.rename(path.join(root, 'book.txt'), path.join(root, 'old.txt'));
  await fs.writeFile(path.join(root, 'book.txt'), 'replacement');
  for (const state of ['running', 'queued'])
    db.prepare(
      "INSERT INTO file_jobs(id,owner,type,state,progress,plan,updated) VALUES(?,'admin','delete',?,'{}',?,?)"
    ).run(state, state, JSON.stringify({ ...plan, submitted: Date.now() }), Date.now());
  const q = createQueue(db);
  expect(q.record('admin', 'running').state).toBe('interrupted');
  expect((await wait('queued')).state).toBe('failed');
  expect(await fs.readFile(path.join(root, 'book.txt'), 'utf8')).toBe('replacement');
});

it('runs independent jobs up to the limit, rejects conflicts and cancels queued and active jobs', async () => {
  const { createQueue } = env.requireFresh('src/services/fileJobs');
  const started = [];
  const runner = {
    prepare: async ({ name }) => ({
      items: [{ name, source: { file: '/volume/' + name } }],
      type: 'delete',
    }),
    execute: async (plan, _user, signal) =>
      new Promise((_resolve, reject) => {
        started.push(plan.items[0].name);
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }),
  };
  const queue = createQueue(db, runner);
  const owner = { id: 'admin' };
  const jobs = await Promise.all(
    ['a', 'b', 'c', 'd'].map((name) => queue.submit(owner, { name }, null))
  );
  await new Promise((resolve) => setImmediate(resolve));
  expect(started).toEqual(['a', 'b', 'c']);
  await expect(queue.submit(owner, { name: 'a/sub' }, null)).rejects.toMatchObject({
    statusCode: 409,
  });
  expect(queue.cancel(owner.id, jobs[3].id).state).toBe('cancelled');
  for (const job of jobs.slice(0, 3)) queue.cancel(owner.id, job.id);
  await new Promise((resolve) => setImmediate(resolve));
  expect(started).toHaveLength(3);
  expect(jobs.every((job) => queue.record(owner.id, job.id).state === 'cancelled')).toBe(true);
});

it('restores selected trash items and fixes the scope of empty trash at submission', async () => {
  const remove = async (name) => {
    await fs.writeFile(path.join(root, name), 'test');
    const { body } = await submit({
      type: 'delete',
      items: [{ path: 'Media', name }],
      requireTrash: true,
    }).expect(202);
    const job = await wait(body.id);
    expect(job.result.items[0].status).toBe('trashed');
    return job.result.items[0].trashItemId;
  };
  const id = await remove('restore-me');
  const restore = await submit({ type: 'restore', ids: [id] }).expect(202);
  expect((await wait(restore.body.id)).state).toBe('done');
  expect(await fs.readFile(path.join(root, 'restore-me'), 'utf8')).toBe('test');
  await remove('old');
  const user = { id: 'admin', roles: ['admin'] };
  const task = await env
    .requireFresh('src/services/selectionTasks')
    .trashTask({ type: 'emptyTrash' }, user, null);
  const later = await remove('later');
  const result = await task.execute(user, new AbortController().signal, () => {});
  expect(result.purged).toBe(1);
  const purge = await submit({ type: 'purge', ids: [later] }).expect(202);
  expect((await wait(purge.body.id)).state).toBe('done');
});

it('marks process-only work interrupted on restart without replay', () => {
  db.prepare(
    "INSERT INTO file_jobs(id,owner,type,state,progress,plan,updated) VALUES('external','admin','plugin','queued','{}',?,?)"
  ).run(JSON.stringify({ transient: true }), Date.now());
  const queue = env.requireFresh('src/services/fileJobs').createQueue(db);
  expect(queue.record('admin', 'external').state).toBe('interrupted');
});
