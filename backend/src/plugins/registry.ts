const fs = require('node:fs');
const path = require('node:path');

export type Action = {
  id: string;
  label: string;
  kind: 'file' | 'directory';
  multiple?: boolean;
  extensions?: string[];
  settings?(context: {
    userId: string;
    configDir: string;
    signal: AbortSignal;
    body: Record<string, unknown>;
  }): Promise<unknown>;
  background?(input: string, sizes: number[]): boolean;
  matches?(context: {
    paths: string[];
    sizes: readonly number[];
    signal: AbortSignal;
  }): Promise<boolean>;
  run(context: {
    paths: string[];
    sizes: readonly number[];
    userId: string;
    input: string;
    signal: AbortSignal;
    report?(progress: { completedItems: number; currentName: string; percent: number }): void;
    browse?: { operation: 'list' | 'preview'; snapshot: string; path: string };
  }): Promise<{
    outcome?: 'done' | 'partial' | 'failed';
    text?: string;
    snapshots?: { id: string; time: string; hostname: string; paths: string[] }[];
    entries?: { name: string; type: string; size?: number }[];
    preview?: { mime: string; data: string };
    password?: boolean;
    choices?: { label: string; value: string }[];
  }>;
};

function loadAction(entry: string): Action {
  if (!fs.lstatSync(entry).isFile()) throw new Error('Invalid plugin file: ' + entry);
  const plugin: Action = require(entry);
  if (
    typeof plugin?.id !== 'string' ||
    !/^[a-z0-9_-]+$/.test(plugin.id) ||
    typeof plugin.label !== 'string' ||
    !plugin.label.trim() ||
    !['file', 'directory'].includes(plugin.kind) ||
    (plugin.background !== undefined && typeof plugin.background !== 'function') ||
    (plugin.settings !== undefined && typeof plugin.settings !== 'function') ||
    (plugin.matches !== undefined && typeof plugin.matches !== 'function') ||
    typeof plugin.run !== 'function' ||
    (plugin.multiple !== undefined && typeof plugin.multiple !== 'boolean') ||
    (plugin.extensions !== undefined &&
      (!Array.isArray(plugin.extensions) ||
        !plugin.extensions.every((ext) => typeof ext === 'string' && /^\.[a-z0-9]+$/.test(ext))))
  )
    throw new Error('Invalid or duplicate plugin: ' + entry);

  return plugin;
}
function loadSources(
  sources: string[],
  onLoad?: (id: string, file: string, source: string) => void
) {
  const registry = new Map<string, Action>();
  for (const source of sources) {
    if (!path.isAbsolute(source)) throw new Error('Plugin sources must be absolute paths');
    for (const file of fs.readdirSync(source).sort()) {
      if (!file.endsWith('.plugin.ts')) continue;
      const entry = path.join(source, file);
      const plugin = loadAction(entry);
      if (registry.has(plugin.id)) throw new Error('Invalid or duplicate plugin: ' + entry);
      onLoad?.(plugin.id, entry, source);
      registry.set(plugin.id, plugin);
    }
  }
  return registry;
}

module.exports = { loadSources, loadAction };
