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
