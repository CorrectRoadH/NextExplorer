import { PuzzlePieceIcon } from '@heroicons/vue/24/outline';

const modules = import.meta.glob('./*.plugin.js', { eager: true, import: 'default' });
const bundled = Object.keys(modules)
  .sort()
  .map((name) => modules[name]);
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id);

export function menuPluginSections(
  { kind, target, selection, directory, isShare, resolvePath, t },
  plugins = bundled
) {
  const snapshot = (item) =>
    Object.freeze({
      name: item.name,
      kind: item.kind,
      path: isShare ? '' : resolvePath(item),
    });
  const context = Object.freeze({
    kind,
    target: target ? snapshot(target) : null,
    items: Object.freeze(kind === 'background' ? [] : selection.map(snapshot)),
    directory: isShare ? '' : directory,
    isShare,
    t,
  });

  const seen = new Set();
  const sections = [];
  for (const plugin of plugins) {
    if (!validId(plugin?.id) || seen.has(plugin.id) || typeof plugin.actions !== 'function')
      continue;
    seen.add(plugin.id);
    try {
      const commands = plugin.actions(context);
      if (!Array.isArray(commands)) continue;
      const entries = new Map();
      for (const command of commands) {
        if (
          !validId(command?.id) ||
          entries.has(command.id) ||
          typeof command.label !== 'string' ||
          !command.label.trim() ||
          typeof command.run !== 'function'
        )
          continue;
        entries.set(command.id, {
          id: `plugin:${plugin.id}:${command.id}`,
          label: command.label,
          icon: command.icon ?? PuzzlePieceIcon,
          disabled: Boolean(command.disabled),
          run: command.run,
        });
      }
      if (entries.size) sections.push([...entries.values()]);
    } catch (error) {
      console.error(`Cannot build menu for plugin "${plugin.id}"`, error);
    }
  }
  return sections;
}
