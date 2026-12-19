import { PuzzlePieceIcon } from '@heroicons/vue/24/outline';

import type { MenuPlugin, MenuContext, FileItem, PluginAction } from '../contracts';

interface MenuInput {
  kind: MenuContext['kind'];
  target: FileItem | null;
  selection: readonly FileItem[];
  directory: string;
  isShare: boolean;
  resolvePath(item: FileItem): string;
  t: MenuContext['t'];
}

const modules = import.meta.glob<MenuPlugin>('./*.plugin.ts', { eager: true, import: 'default' });
const bundled = Object.keys(modules)
  .sort()
  .map((name) => modules[name]);
const validId = (id: unknown) => typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id);

export function menuPluginSections(
  { kind, target, selection, directory, isShare, resolvePath, t }: MenuInput,
  plugins: readonly MenuPlugin[] = bundled
) {
  const snapshot = (item: FileItem) =>
    Object.freeze({
      name: item.name,
      kind: item.kind,
      path: isShare ? '' : resolvePath(item),
    });
  if (kind !== 'background' && !target) return [];
  const shared = { directory: isShare ? '' : directory, isShare, t };
  const context: MenuContext =
    kind === 'background'
      ? Object.freeze({ ...shared, kind, target: null, items: Object.freeze([] as const) })
      : Object.freeze({
          ...shared,
          kind,
          target: snapshot(target!),
          items: Object.freeze(selection.map(snapshot)),
        });

  const seen = new Set<string>();
  const sections: PluginAction[][] = [];
  for (const plugin of plugins) {
    if (!validId(plugin?.id) || seen.has(plugin.id) || typeof plugin.actions !== 'function')
      continue;
    seen.add(plugin.id);
    try {
      const commands = plugin.actions(context);
      if (!Array.isArray(commands)) continue;
      const entries = new Map<string, PluginAction>();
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
