import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
const { setupTestEnv, createTestApp } = require('../helpers/env-test-utils.ts');
let env;
const url = 'https://git.example.org/team/actions';
beforeEach(async () => {
  env = await setupTestEnv({
    tag: 'plugin-market-',
    env: { PLUGIN_MARKET_ENABLED: 'true', PLUGIN_GITEA_ORIGINS: 'https://git.example.org' },
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await env.cleanup();
});

it('protects marketplace changes and persists disabled bundled actions', async () => {
  const router = env.requireFresh('src/routes/plugins');
  const app = (user) =>
    request(
      createTestApp({
        router,
        user,
        mountPath: '/api/plugins',
        errorHandler: env.requireFresh('src/middleware/errorHandler').errorHandler,
      })
    );
  const admin = app({ roles: ['admin'], id: 'admin' });
  await app({ roles: ['admin'], id: 'anonymous' })
    .get('/api/plugins/market')
    .expect(403);
  await app({ roles: ['user'], id: 'user' })
    .post('/api/plugins/market/manage')
    .send({ action: 'disable', id: 'checksum' })
    .expect(403);
  await admin
    .post('/api/plugins/market/manage')
    .send({ action: 'disable', id: 'checksum' })
    .expect(403);
  await admin
    .post('/api/plugins/market/manage')
    .set('X-Requested-With', 'XMLHttpRequest')
    .send({ action: 'disable', id: 'checksum' })
    .expect(200);
  expect((await admin.get('/api/plugins')).body).toEqual([]);
  const { createMarket } = env.requireFresh('src/plugins/market');
  expect(createMarket(env.configDir).plugins.has('checksum')).toBe(false);
});

it('reads Gitea metadata without running code and never follows redirects or persists credentials', async () => {
  const { createMarket } = env.requireFresh('src/plugins/market');
  const market = createMarket(env.configDir);
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ commit: { id: 'a'.repeat(40) } }))
    .mockResolvedValueOnce(
      Response.json({
        type: 'file',
        encoding: 'base64',
        content: Buffer.from(
          JSON.stringify({ plugins: [{ id: 'example', label: 'Example', sha256: 'a'.repeat(64) }] })
        ).toString('base64'),
      })
    );
  vi.stubGlobal('fetch', fetchMock);
  for (const invalid of [
    'http://git.example.org/a/b',
    'https://user:pw@github.com/a/b',
    'https://other.example.org/team/actions',
    'https://github.com/a/b?ref=main',
  ]) {
    await expect(market.change({ action: 'add', url: invalid })).rejects.toThrow();
  }
  expect(fetchMock).not.toHaveBeenCalled();
  const result = await market.change({ action: 'add', url, token: 'sample-token' });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[0][1]).toMatchObject({
    redirect: 'error',
    headers: { Authorization: 'token sample-token' },
  });
  expect(fetchMock.mock.calls[1][0]).toBe(
    'https://git.example.org/api/v1/repos/team/actions/contents/plugins.json?ref=' + 'a'.repeat(40)
  );
  expect(result.sources).toHaveLength(2);
  expect(market.plugins.has('example')).toBe(false);
  expect(JSON.stringify(result)).not.toContain('sample-token');
  expect(
    await readFile(path.join(env.configDir, 'plugin-market/state.json'), 'utf8')
  ).not.toContain('sample-token');
  await market.change({ action: 'remove', url });
  expect(market.snapshot().sources).toHaveLength(1);
});

it('pins installs, rejects tampering and ID conflicts, and supports upgrades and removal', async () => {
  const { createMarket } = env.requireFresh('src/plugins/market');
  const { digest } = env.requireFresh('src/plugins/repository');
  const code = (label: string) =>
    Buffer.from("module.exports={id:'demo',label:'" + label + "',kind:'file',run(){}}");
  let content = code('One');
  let entry = { id: 'checksum', label: 'Demo', description: 'Example', sha256: digest(content) };
  const remote = () => ({
    catalog: async () => ({ url, plugins: [entry], commit: 'b'.repeat(40) }),
    file: async () => content,
  });
  const market = createMarket(env.configDir, remote);
  await expect(market.change({ action: 'add', url })).rejects.toThrow(/owns/);
  entry = { ...entry, id: 'demo' };
  await market.change({ action: 'add', url });
  const install = {
    action: 'install',
    url,
    id: 'demo',
    commit: 'b'.repeat(40),
    sha256: entry.sha256,
    trusted: true,
  };
  await expect(market.change({ ...install, trusted: false })).rejects.toThrow();
  await market.change(install);
  expect(createMarket(env.configDir, remote).plugins.get('demo').label).toBe('One');
  await expect(market.change({ action: 'remove', url })).rejects.toThrow();
  content = code('Two');
  await expect(market.change(install)).rejects.toThrow(/checksum/);
  expect(market.plugins.get('demo').label).toBe('One');
  entry = { ...entry, sha256: digest(content) };
  await market.change({ action: 'refresh', url });
  await expect(market.change(install)).rejects.toThrow(/confirm/);
  const upgrade = { ...install, sha256: entry.sha256 };
  await market.change(upgrade);
  expect(market.plugins.get('demo').label).toBe('Two');
  await writeFile(
    path.join(env.configDir, 'plugin-market', entry.sha256 + '.plugin.ts'),
    'invalid'
  );
  const restarted = createMarket(env.configDir, remote);
  expect(restarted.plugins.has('demo')).toBe(false);
  await restarted.change(upgrade);
  await restarted.change({ action: 'disable', id: 'demo' });
  expect(restarted.plugins.has('demo')).toBe(false);
  content = code('Three');
  entry = { ...entry, sha256: digest(content) };
  await restarted.change({ action: 'refresh', url });
  await restarted.change({ ...upgrade, sha256: entry.sha256 });
  expect(restarted.plugins.has('demo')).toBe(false);
  expect(createMarket(env.configDir, remote).plugins.has('demo')).toBe(false);
  await restarted.change({ action: 'enable', id: 'demo' });
  expect(restarted.plugins.get('demo').label).toBe('Three');
  expect(restarted.plugins.has('demo')).toBe(true);
  await restarted.change({ action: 'uninstall', id: 'demo' });
  await restarted.change({ action: 'remove', url });
  expect(createMarket(env.configDir, remote).plugins.has('demo')).toBe(false);
});

it('distinguishes source access failures from rate limits and outages without sending credentials', async () => {
  const admin = request(
    createTestApp({
      router: env.requireFresh('src/routes/plugins'),
      user: { roles: ['admin'], id: 'admin' },
      mountPath: '/api/plugins',
      errorHandler: env.requireFresh('src/middleware/errorHandler').errorHandler,
    })
  );
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  for (const [status, limited] of [
    [401, false],
    [403, false],
    [404, false],
    [429, false],
    [503, false],
    [403, true],
  ] as const) {
    const headers = new Headers();
    if (limited) headers.set('x-ratelimit-remaining', '0');
    fetchMock.mockResolvedValueOnce(new Response(null, { status, headers }));
    const result = await admin
      .post('/api/plugins/market/manage')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ action: 'add', url })
      .expect(400);
    expect(result.body.error.code).toBe(
      !limited && [401, 403, 404].includes(status) ? 'PLUGIN_SOURCE_ACCESS' : undefined
    );
    expect(fetchMock.mock.lastCall[1].headers).not.toHaveProperty('Authorization');
  }
  expect(fetchMock).toHaveBeenCalledTimes(6);
});
