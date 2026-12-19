# Trusted plugin sources

Existing Vue menu plugins stay bundled. Server actions are trusted TypeScript running with the server's privileges. The public distribution vendors a reviewed revision of [the default GitHub source](https://github.com/CorrectRoadH/NextExplorer-plugins) under backend/src/plugins/default. Operators can add multiple read-only source directories via PLUGIN_SOURCES (OS path delimiter). Check out an external repository at a reviewed full commit outside the served volumes, mount it read-only and restart. Remove the mount and setting to roll back. No repository access or credential is needed by the running application. Never use a user-writable directory.

At startup load top-level regular *.plugin.ts files in sorted order. Duplicate IDs or broken modules fail startup. A CommonJS module exports id, label, kind (file or directory), optional extensions and multiple, and run. The admin menu reads only descriptors from GET /api/plugins. POST /api/plugins/:id receives logical paths and optional input. Require a real admin session, JSON and a custom header. Recheck download rights on every step, exclude shares and symlink paths, and supply resolved paths and user ID to run. Plugins return plain text or a single password/choice prompt. The browser keeps answers only for the current action. No shell, HTML or generic command endpoint. Private implementations and configuration stay outside public builds.

## Install a source

Clone your trusted source, check out the reviewed commit, then mount it in Compose. Each directory is a separate source.

```yaml
environment:
  PLUGIN_SOURCES: /plugins/team:/plugins/tools
volumes:
  - ./team:/plugins/team:ro
  - ./tools:/plugins/tools:ro
```

The bundled checksum action is copied from GitHub commit `a8b82eadb87f2358f8f43e3dfd34f43358737683`. To update, compare the reviewed checkout with `backend/src/plugins/default`, copy the selected files and record the new revision here.

See [the module contract](https://github.com/CorrectRoadH/NextExplorer/blob/main/backend/src/plugins/registry.ts). The server passes up to 20 absolute paths, a user ID and a string input (empty initially). Return `{ text }` to finish, `{ text, password: true }` for masked input or `{ text, choices: [{ label, value }] }` for a selection. Validate answers on every call. Closing a dialog discards the answer and does not cancel work already submitted.
