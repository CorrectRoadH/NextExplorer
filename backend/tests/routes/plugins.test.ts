import { it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
const { setupTestEnv, createTestApp } = require('../helpers/env-test-utils.ts');
let env;
beforeAll(async () => {
  env = await setupTestEnv({ tag: 'plugins-' });
  await fs.mkdir(path.join(env.volumeDir, 'Books'));
  await fs.writeFile(path.join(env.volumeDir, 'Books/example'), 'abc');
});
afterAll(async () => env.cleanup());
function app(id = 'admin', roles = ['admin']) {
  return createTestApp({
    router: env.requireFresh('src/routes/plugins'),
    mountPath: '/api/plugins',
    user: { id, roles },
    errorHandler: env.requireFresh('src/middleware/errorHandler').errorHandler,
  });
}
it('limits the catalog to signed-in administrators', async () => {
  await request(app('anonymous')).get('/api/plugins').expect(403);
  await request(app('user', ['user']))
    .get('/api/plugins')
    .expect(403);
  const { body } = await request(app()).get('/api/plugins').expect(200);
  expect(body).toContainEqual({ id: 'checksum', kind: 'file', label: 'SHA-256' });
});
it('checks requests and resolves only downloadable files', async () => {
  const api = request(app());
  const post = (paths: string[]) =>
    api.post('/api/plugins/checksum').set('X-Requested-With', 'XMLHttpRequest').send({ paths });
  await api
    .post('/api/plugins/checksum')
    .send({ paths: ['Books/example'] })
    .expect(403);
  for (const name of ['Books', '../example', '/etc/passwd', 'share/token/book'])
    await post([name]).expect(400);
  const { body } = await post(['Books/example']).expect(200);
  expect(body.text).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
it('loads multiple sources, ignores JS and rejects collisions', async () => {
  const { loadSources } = env.requireFresh('src/plugins/registry');
  const dir = env.volumeDir;
  await fs.writeFile(path.join(dir, 'old.plugin.js'), 'throw Error()');
  await fs.writeFile(
    path.join(dir, 'hello.plugin.ts'),
    "module.exports={id:'hello',label:'Hello',kind:'file',run(){}}"
  );
  expect(loadSources([dir]).has('hello')).toBe(true);
  expect(() => loadSources([dir, dir])).toThrow(/duplicate/);
});

it('checks conditional targets before every execution and validates virtual paths', async () => {
  const dir = path.join(env.configDir, 'conditional');
  await fs.mkdir(dir);
  await fs.writeFile(
    path.join(dir, 'browse.plugin.ts'),
    `
    module.exports={id:'browse',kind:'directory',label:'Browse',
    matches:async({paths,signal,sizes})=>!signal.aborted && sizes.length === paths.length && require('node:fs').existsSync(paths[0]+'/marker'),
    run:async({browse,signal})=>({text:signal.aborted?'cancelled':browse.path})}`
  );
  const config = env.requireFresh('src/config/env');
  const previous = config.PLUGIN_SOURCES;
  config.PLUGIN_SOURCES = dir;
  env.requireFresh('src/plugins/market');
  try {
    const api = request(app());
    const post = (body) =>
      api
        .post('/api/plugins/browse')
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({ paths: ['Books'], ...body });
    expect((await post({ probe: true }).expect(200)).body).toEqual({ matched: false });
    const marker = path.join(env.volumeDir, 'Books/marker');
    await fs.writeFile(marker, '');
    expect((await post({ probe: true }).expect(200)).body).toEqual({ matched: true });
    const browse = { snapshot: 'a'.repeat(64), operation: 'list', path: '/' };
    for (const p of ['../x', '/../x', '//x', '/x/./z'])
      await post({ browse: { ...browse, path: p } }).expect(400);
    expect((await post({ browse }).expect(200)).body.text).toBe('/');
    await fs.unlink(marker);
    await post({ browse }).expect(400);
  } finally {
    config.PLUGIN_SOURCES = previous;
  }
});

it('queues opted-in actions, keeps input out of SQLite and returns only bounded text', async () => {
  const dir = path.join(env.configDir, 'actions');
  await fs.mkdir(dir);
  await fs.writeFile(
    path.join(dir, 'demo.plugin.ts'),
    `
 module.exports={id:'demo',kind:'file',label:'Demo',background:input=>input.startsWith('confirmed:'),
 async run({report,signal,sizes}){
   if(sizes[0] !== 3 || !Object.isFrozen(sizes)) throw Error('missing checked size');
   if(!report)return {text:'choose'};
   report({completedItems:0,currentName:'example',percent:12});
   await new Promise(resolve=>setTimeout(resolve,80));
   signal.throwIfAborted();
   return {text:'x'.repeat(20000),outcome:'partial',secret:'private'};
 }}`
  );
  const db = await env.requireFresh('src/services/db').getDb();
  db.prepare(
    `INSERT INTO users(id,email,username,roles,created_at,updated_at) VALUES('admin','admin@example.org','admin','["admin"]',datetime('now'),datetime('now'))`
  ).run();
  const config = env.requireFresh('src/config/env');
  const previous = config.PLUGIN_SOURCES;
  config.PLUGIN_SOURCES = dir;
  env.requireFresh('src/plugins/market');
  try {
    const api = request(app());
    const post = (input) =>
      api
        .post('/api/plugins/demo')
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({ paths: ['Books/example'], input });
    expect((await post('').expect(200)).body.text).toBe('choose');
    const {
      body: { job },
    } = await post('confirmed:sensitive').expect(202);
    const find = () => db.prepare('SELECT * FROM file_jobs WHERE id=?').get(job.id);
    expect(JSON.stringify(find())).not.toContain('sensitive');
    expect(JSON.parse(find().plan)).toEqual({ transient: true });
    for (let i = 0; i < 100 && find().plan; i++)
      await new Promise((resolve) => setTimeout(resolve, 15));
    expect(find().state).toBe('partial');
    expect(JSON.parse(find().result)).toEqual({ text: 'x'.repeat(16384), outcome: 'partial' });
  } finally {
    config.PLUGIN_SOURCES = previous;
  }
});

it('exposes settings only for active plugins to authenticated admins', async () => {
  const dir = path.join(env.configDir, 'settings');
  await fs.mkdir(dir);
  await fs.writeFile(
    path.join(dir, 'demo.plugin.ts'),
    `
 module.exports={id:'demo',label:'Demo',kind:'directory',run(){},
 settings({userId,body}){return {userId,action:body.action}}}
 `
  );
  const config = env.requireFresh('src/config/env');
  const previous = config.PLUGIN_SOURCES;
  config.PLUGIN_SOURCES = dir;
  env.requireFresh('src/plugins/market');
  try {
    const api = request(app());
    const route = '/api/plugins/demo/settings';
    const xhr = { 'X-Requested-With': 'XMLHttpRequest' };
    await request(app('ordinary', ['user']))
      .post(route)
      .set(xhr)
      .send({ action: 'load' })
      .expect(403);
    await api.post(route).send({ action: 'load' }).expect(403);
    await api.post(route).set(xhr).send({}).expect(400);
    await api.post('/api/plugins/checksum/settings').set(xhr).send({ action: 'load' }).expect(404);
    const { body } = await api
      .post(route)
      .set(xhr)
      .send({ action: 'load', userId: 'wrong' })
      .expect(200);
    expect(body).toEqual({ userId: 'admin', action: 'load' });
    expect((await api.get('/api/plugins/market')).body.installed).toContainEqual(
      expect.objectContaining({ id: 'demo', configurable: true })
    );
  } finally {
    config.PLUGIN_SOURCES = previous;
    env.requireFresh('src/plugins/market');
  }
});
