const { ValidationError } = require('../errors/AppError.ts');
const env = require('../config/env.ts');
const { createHash } = require('node:crypto');

const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
function normalizeRepo(raw: string) {
  if (
    typeof raw !== 'string' ||
    raw.length > 500 ||
    !/^https:\/\/[a-z0-9.-]+(:\d+)?\/[\w.-]+\/[\w.-]+\/?$/i.test(raw)
  )
    throw new ValidationError('Use an HTTPS repository URL ending in owner/repository.');
  if (!URL.canParse(raw)) throw new ValidationError('Invalid repository URL.');
  const url = new URL(raw);
  const repo = url.pathname.replace(/\/$/, '').replace(/\.git$/i, '');
  if (
    !/^\/[\w-][\w.-]*\/[\w-][\w.-]*$/.test(repo) ||
    (url.origin !== 'https://github.com' &&
      !env.PLUGIN_GITEA_ORIGINS.split(',')
        .map((x) => x.trim())
        .includes(url.origin))
  )
    throw new ValidationError('Only GitHub and approved Gitea origins are supported.');
  return url.origin + repo;
}

function repository(raw: string, token = '') {
  const url = new URL(normalizeRepo(raw));
  const github = url.origin === 'https://github.com';
  const api =
    (github ? 'https://api.github.com' : url.origin + '/api/v1') + '/repos' + url.pathname;
  if (typeof token !== 'string' || token.length > 1024 || /[^\x21-\x7e]/.test(token))
    throw new ValidationError('Invalid access token.');
  async function read(endpoint: string) {
    try {
      const response = await fetch(api + endpoint, {
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: {
          Accept: 'application/json',
          ...(token ? { Authorization: (github ? 'Bearer ' : 'token ') + token } : {}),
        },
      });
      if (!response.ok) {
        await response.body?.cancel();
        const limited =
          response.status === 429 ||
          (response.status === 403 &&
            (response.headers.get('x-ratelimit-remaining') === '0' ||
              response.headers.has('retry-after')));
        if (limited) throw new ValidationError('Repository rate limit reached. Try again later.');
        const access = [401, 403, 404].includes(response.status);
        throw new ValidationError(
          'Repository returned HTTP ' +
            response.status +
            '. Check the URL, main branch and file access.',
          null,
          access ? 'PLUGIN_SOURCE_ACCESS' : null
        );
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 1024 * 1024) throw new ValidationError('Repository response is too large.');
        chunks.push(chunk);
      }
      return JSON.parse(Buffer.concat(chunks).toString());
    } catch (error) {
      if (error instanceof ValidationError) throw error;
      throw new ValidationError(
        'Could not read repository. Check connectivity and repository access.'
      );
    }
  }
  async function file(commit: string, name: string) {
    if (!/^[0-9a-f]{40}$/.test(commit) || !/^([a-z0-9_-]+\.plugin\.ts|plugins\.json)$/.test(name))
      throw new ValidationError('Invalid repository path.');
    const data = await read('/contents/' + name + '?ref=' + commit);
    if (data?.type !== 'file' || data.encoding !== 'base64' || typeof data.content !== 'string')
      throw new ValidationError('Expected a regular file.');
    const bytes = Buffer.from(data.content, 'base64');
    if (bytes.length > 256 * 1024)
      throw new ValidationError('Plugin files are limited to 256 KiB.');
    return bytes;
  }
  async function catalog() {
    const branch = await read('/branches/main');
    const commit = github ? branch.commit?.sha : branch.commit?.id;
    const bytes = await file(commit, 'plugins.json');
    try {
      const { plugins } = JSON.parse(bytes.toString());
      if (!Array.isArray(plugins) || plugins.length > 100) throw Error();
      const seen = new Set();
      const entries = plugins.map(({ id, label, description = '', sha256 }) => {
        if (
          typeof id !== 'string' ||
          !/^[a-z0-9_-]{1,64}$/.test(id) ||
          seen.has(id) ||
          typeof label !== 'string' ||
          !label.trim() ||
          label.length > 100 ||
          typeof description !== 'string' ||
          description.length > 500 ||
          typeof sha256 !== 'string' ||
          !/^[a-f0-9]{64}$/.test(sha256)
        )
          throw Error();
        seen.add(id);
        return { id, label, description, sha256 };
      });
      return { url: normalizeRepo(raw), commit, plugins: entries };
    } catch {
      throw new ValidationError('Invalid plugins.json catalog.');
    }
  }
  return { catalog, file };
}
module.exports = { repository, normalizeRepo, digest };
