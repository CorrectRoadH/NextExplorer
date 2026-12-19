const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ValidationError, ForbiddenError } = require('../errors/AppError.ts');
const { loadSources, loadAction } = require('./registry.ts');
const { repository, normalizeRepo, digest } = require('./repository.ts');
const env = require('../config/env.ts');

type Entry = { id: string; label: string; description: string; sha256: string };
type Source = { url: string; commit: string; plugins: Entry[] };
type Installed = Entry & { url: string; commit: string };
type State = { sources: Source[]; downloads: Installed[]; disabled: string[] };
const official = 'https://github.com/CorrectRoadH/NextExplorer-plugins';
const bundled = path.join(__dirname, 'default');
const seed = {
  url: official,
  commit: 'bbab124a72ab7f3ef401ea5d5bbc7479ff433246',
  plugins: require('./default/plugins.json').plugins,
};

function createMarket(config: string, remote = repository) {
  const dir = path.join(config, 'plugin-market');
  const stateFile = path.join(dir, 'state.json');
  const mounts = env.PLUGIN_SOURCES.split(path.delimiter).filter(Boolean);
  const mountUrl = env.PLUGIN_MOUNT_REPOSITORY ? normalizeRepo(env.PLUGIN_MOUNT_REPOSITORY) : '';
  const local: Installed[] = [];
  const base = loadSources([bundled, ...mounts], (id, file, source) => {
    const url = source === bundled ? official : source === mounts[0] ? mountUrl : '';
    local.push({
      id,
      url,
      label: '',
      description: '',
      commit: '',
      sha256: digest(fs.readFileSync(file)),
    });
  });
  for (const item of local) item.label = base.get(item.id).label;
  const enabled = env.PLUGIN_MARKET_ENABLED;
  let state: State =
    enabled && fs.existsSync(stateFile)
      ? JSON.parse(fs.readFileSync(stateFile, 'utf8'))
      : { sources: [], downloads: [], disabled: [] };
  const defaults = [seed];
  if (mountUrl) defaults.push({ url: mountUrl, commit: '', plugins: [] });
  for (const source of defaults)
    if (!state.sources.some((s) => s.url === source.url)) state.sources.push(source);
  const plugins = new Map<string, import('./registry.ts').Action>(base);
  const broken = new Set<string>();
  function filename(hash: string) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new ValidationError('Invalid plugin digest.');
    return path.join(dir, hash + '.plugin.ts');
  }
  function replaceFile(file: string, content: string | Buffer) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = path.join(dir, randomUUID() + '.tmp');
    fs.writeFileSync(tmp, content, { mode: 0o600, flag: 'wx' });
    try {
      fs.renameSync(tmp, file);
    } finally {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    }
  }
  function activate(item: Installed) {
    const file = filename(item.sha256);
    if (digest(fs.readFileSync(file)) !== item.sha256) throw Error();
    const plugin = loadAction(file);
    if (plugin.id !== item.id) throw Error();
    return plugin;
  }
  for (const item of state.downloads) {
    if (state.disabled.includes(item.id)) continue;
    try {
      plugins.set(item.id, activate(item));
    } catch {
      plugins.delete(item.id);
      broken.add(item.id);
    }
  }
  for (const id of state.disabled) plugins.delete(id);
  function snapshot() {
    const installed = new Map(local.map((item) => [item.id, item]));
    for (const item of state.downloads) installed.set(item.id, item);
    return {
      enabled,
      sources: state.sources.map((source) => ({
        ...source,
        fixed: defaults.some((s) => s.url === source.url),
      })),
      installed: [...installed.values()].map((item) => ({
        ...item,
        active: plugins.has(item.id),
        configurable: plugins.get(item.id)?.settings ? true : undefined,
        broken: broken.has(item.id),
        downloaded: state.downloads.some((d) => d.id === item.id),
        bundled: base.has(item.id),
      })),
    };
  }
  let busy = false;
  async function change(request) {
    if (!enabled)
      throw new ForbiddenError('Enable PLUGIN_MARKET_ENABLED to manage trusted plugins.');
    if (busy) throw new ValidationError('Another plugin operation is in progress.');
    busy = true;
    try {
      const { action, id, token } = request;
      const next = structuredClone(state);
      const updated = new Map(plugins);
      let discarded: string | undefined;
      if (['add', 'refresh', 'remove'].includes(action)) {
        const url = normalizeRepo(request.url);
        const index = next.sources.findIndex((s) => s.url === url);
        if (action === 'add' ? index >= 0 || next.sources.length >= 32 : index < 0)
          throw new ValidationError('Check source URL, duplicates and source limit (32).');
        if (action === 'remove') {
          if (defaults.some((s) => s.url === url) || next.downloads.some((d) => d.url === url))
            throw new ValidationError(
              'Remove installed downloads before removing a custom source.'
            );
          next.sources.splice(index, 1);
        } else {
          const source: Source = await remote(url, token).catalog();
          const otherIds = new Set(
            [
              ...next.sources.filter((s) => s.url !== url).flatMap((s) => s.plugins),
              ...[...local, ...next.downloads].filter((i) => i.url !== url),
            ].map((p) => p.id)
          );
          if (source.plugins.some((p) => otherIds.has(p.id)))
            throw new ValidationError('Another source owns one of these plugin IDs.');
          if (index < 0) next.sources.push(source);
          else next.sources[index] = source;
        }
      } else {
        const download = next.downloads.find((i) => i.id === id);
        if (action === 'install') {
          const source = next.sources.find((s) => s.url === request.url);
          const entry = source?.plugins.find((i) => i.id === id);
          if (
            !entry ||
            source.commit !== request.commit ||
            entry.sha256 !== request.sha256 ||
            request.trusted !== true
          )
            throw new ValidationError('Review and confirm the current plugin revision.');
          const bytes = await remote(source.url, token).file(source.commit, id + '.plugin.ts');
          if (digest(bytes) !== entry.sha256)
            throw new ValidationError('Plugin checksum mismatch.');
          const file = filename(entry.sha256);
          replaceFile(file, bytes);
          delete require.cache[file];
          const item = { ...entry, url: source.url, commit: source.commit };
          try {
            updated.set(id, activate(item));
          } catch {
            throw new ValidationError('Plugin failed to load or exported the wrong ID.');
          }
          if (download && download.sha256 !== entry.sha256) discarded = download.sha256;
          next.downloads = next.downloads.filter((i) => i.id !== id).concat(item);
        } else if (action === 'uninstall' && download) {
          discarded = download.sha256;
          next.downloads = next.downloads.filter((i) => i.id !== id);
          if (base.has(id)) updated.set(id, base.get(id));
          else updated.delete(id);
        } else if ((action === 'enable' || action === 'disable') && (download || base.has(id))) {
          if (action === 'disable') updated.delete(id);
          else {
            try {
              updated.set(id, download ? activate(download) : base.get(id));
            } catch {
              throw new ValidationError('Reinstall this plugin before enabling it.');
            }
          }
        } else throw new ValidationError('Unknown plugin or action.');
        next.disabled = next.disabled.filter((i) => i !== id);
        const keepDisabled =
          state.disabled.includes(id) &&
          (action === 'install' || (action === 'uninstall' && base.has(id)));
        if (action === 'disable' || keepDisabled) {
          updated.delete(id);
          next.disabled.push(id);
        }
      }
      replaceFile(stateFile, JSON.stringify(next));
      state = next;
      plugins.clear();
      for (const [key, value] of updated) plugins.set(key, value);
      if (['install', 'uninstall', 'enable'].includes(action)) broken.delete(id);
      if (discarded && !state.downloads.some((i) => i.sha256 === discarded)) {
        const file = filename(discarded);
        delete require.cache[file];
        try {
          fs.unlinkSync(file);
        } catch {
          /* Unreferenced files are never loaded. */
        }
      }
      return snapshot();
    } finally {
      busy = false;
    }
  }
  return { plugins, snapshot, change };
}
module.exports = { createMarket };
