# Context menu plugins

A menu plugin adds commands to the file browser. Put a trusted TypeScript module in
`frontend/src/plugins/menu/*.plugin.ts` and rebuild the frontend. Vite bundles these
modules with the application. They run with the same browser privileges as the rest
of the frontend. Only include code you would accept in the application itself.

## Example

Save this as `copyUppercase.plugin.ts` to add a command for a single file.

```ts
import type { MenuPlugin } from '../contracts';

export default {
  id: 'copy-uppercase',
  actions({ kind, items }) {
    if (kind !== 'file' || items.length !== 1) return [];
    return [
      {
        id: 'copy',
        label: 'Copy uppercase name',
        run: () => navigator.clipboard.writeText(items[0].name.toUpperCase()),
      },
    ];
  },
} satisfies MenuPlugin;
```

Run `npm run dev -w frontend` with the backend available. Right-click a file,
choose **Copy uppercase name**, and paste into a text editor. Right-clicking a
folder or the background should hide this command. Clipboard access requires
HTTPS or localhost. Remove the module and rebuild to remove the command.

## Contract

- IDs use letters, digits, underscores and hyphens. Each module exports one object with a unique string `id` and a synchronous
  `actions(context)` function. Keep it free of side effects. The menu may
  reevaluate it while open. Return an empty array to hide the plugin.
- The context contains `kind` (`file`, `directory`, or `background`), `target`
  (the clicked entry or `null`), `items` (the selection, empty on background),
  `directory` (current logical path), `isShare`, and the translation function `t`.
  Entries are read-only snapshots with `name`, `kind`, and full logical `path`.
  Paths are empty inside shares to keep share tokens out of copied text.
- Commands require a unique string `id` within the plugin, a text `label`, and a
  `run()` callback. Optional fields are a Vue icon component `icon` and a boolean
  `disabled`. The menu closes before invoking the callback, which can return a promise.
- Plugins appear after built-in commands in filename order. The first valid ID wins.
  Invalid commands are skipped. An exception while building one plugin's entries
  leaves the other sections available.
- The host supplies no filesystem handles or credentials. Use the existing API
  for file operations. The server must enforce access checks on every request.

See [the bundled clipboard commands](https://github.com/CorrectRoadH/NextExplorer/blob/main/frontend/src/plugins/menu/clipboard.plugin.ts)
for selection and background examples. File previews use the separate
[preview manager](https://github.com/CorrectRoadH/NextExplorer/blob/main/frontend/src/plugins/preview/manager.ts).
