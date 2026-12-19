import type { MenuPlugin } from '../contracts';
import { describe, expect, it, vi } from 'vitest';
import { menuPluginSections } from './index';

const target = { name: 'one.epub', kind: 'epub', path: 'Books', hidden: 'private' };
const input = {
  target,
  selection: [target],
  directory: 'Books',
  kind: 'file' as const,
  isShare: false,
  resolvePath: (item) => `${item.path}/${item.name}`,
  t: (key) => key,
};

describe('context menu plugins', () => {
  it('keeps a frozen snapshot of the clicked item and selection', () => {
    const actions = vi.fn<(...args: any[]) => any>(() => []);
    menuPluginSections(input, [{ id: 'example', actions }]);
    const context = actions.mock.calls[0][0];
    expect(context.target).toEqual({ name: 'one.epub', kind: 'epub', path: 'Books/one.epub' });
    expect(context.items).toEqual([context.target]);
    expect(() => {
      context.items[0].name = 'changed';
    }).toThrow();
    expect(() => context.items.pop()).toThrow();
  });

  it('passes no paths or share tokens to a plugin on a share', () => {
    const actions = vi.fn<(...args: any[]) => any>(() => []);
    menuPluginSections({ ...input, directory: 'share/secret', isShare: true }, [
      { id: 'test', actions },
    ]);
    const context = actions.mock.calls[0][0];
    expect([context.directory, context.target.path, context.items[0].path]).toEqual(['', '', '']);
  });

  it('skips broken plugins and malformed or duplicate commands', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const command = { id: 'test', label: 'Test', run: vi.fn(), disabled: true };
    const good = { id: 'example', actions: () => [null, {}, command, command] };
    try {
      const sections = menuPluginSections(input, [
        null,
        {
          id: 'broken',
          actions() {
            throw new Error('broken');
          },
        },
        good as unknown as MenuPlugin,
        good as unknown as MenuPlugin,
        { id: 'other', actions: () => [command] },
      ]);
      expect(sections.flat().map((item) => item.id)).toEqual([
        'plugin:example:test',
        'plugin:other:test',
      ]);
      expect(sections[0][0].disabled).toBe(true);
      expect(log).toHaveBeenCalledOnce();
    } finally {
      log.mockRestore();
    }
  });
});
