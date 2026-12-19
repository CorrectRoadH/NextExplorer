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
    matches:async({paths})=>require('node:fs').existsSync(paths[0]+'/marker'),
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
