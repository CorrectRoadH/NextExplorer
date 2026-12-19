# Trusted plugin sources

## Settings → Plugins

Only signed-in administrators can open the marketplace. The default [GitHub catalog](https://github.com/CorrectRoadH/NextExplorer-plugins) ships with the application. **SHA-256** is preinstalled. Open **Marketplace** to search the catalog and install another action, such as **Total file size**. Use **Installed** to enable, disable, update or uninstall downloads. Removing an override restores the bundled or mounted copy.

::: warning Server code
Every installed plugin has the privileges of the NextExplorer process. Enable changes only if all administrators can be trusted with that access. Check the repository and the exact source revision shown in the installation dialog. A checksum verifies downloaded bytes, not the author's trustworthiness.
:::

The marketplace is read-only by default. To allow changes, set the following environment variables and restart once. Only include Gitea servers you trust. GitHub works without adding an origin.

```yaml
environment:
  PLUGIN_MARKET_ENABLED: 'true'
  PLUGIN_GITEA_ORIGINS: https://git.example.org
```

1. Choose **Add source** and enter an HTTPS repository URL such as `https://git.example.org/team/actions`. Adding, refreshing and installing first try anonymous access. If access fails (401, 403 or a potentially private 404), check the URL and branch. For private repositories, use **Source access** to retry that operation with a one-time read token. Tokens are never stored. The server refuses redirects.
2. Open **Sources** and choose **Refresh** to read a new catalog from the main branch. Refreshing never runs repository code.
3. Filter by source or search by name. Choose **Install** or **Update**, expand **Revision details** to review the pinned commit and SHA-256, then confirm. Changes take effect for new requests immediately. Actions already running may finish.
4. Uninstall the source's downloads before removing a custom source. Restore the original version of any overridden bundled actions first.

Catalog state and verified downloads live in `CONFIG_DIR/plugin-market`. Keep that directory outside file browsing volumes. Use one writer per configuration directory. Turning off marketplace management bypasses downloaded actions and uses the bundled and mounted defaults.

## Publish a source

Commit a root-level `plugins.json` on main alongside standalone CommonJS TypeScript modules. For example, a plugin named `checksum` uses `checksum.plugin.ts`. Generate the digest with `sha256sum checksum.plugin.ts` after any change. See the [example catalog](https://github.com/CorrectRoadH/NextExplorer-plugins/blob/main/plugins.json). Each entry needs a unique lowercase ID, label and SHA-256. A description is optional. The limit is 100 entries per source and 256 KiB per file. The operator provides any required CLI tools.

At startup, mounted directories load top-level regular `*.plugin.ts` files in sorted order. Duplicate IDs or broken mounted modules fail startup. A CommonJS module exports id, label, kind (file or directory), optional extensions and multiple, and run. The admin menu reads only descriptors from GET /api/plugins. POST /api/plugins/:id receives logical paths and optional input. Require a real admin session, JSON and a custom header. Recheck download rights on every step, exclude shares and symlink paths, and supply resolved paths and user ID to run. Plugins return plain text, a single password/choice prompt or structured snapshot pages. The browser keeps answers only for the current action. No shell, HTML or generic command endpoint. Private implementations and configuration stay outside public builds.

## Mount local sources

Clone your trusted source, check out the reviewed commit, then mount it in Compose. Each directory is a separate source. Set `PLUGIN_MOUNT_REPOSITORY` to associate the first directory with its GitHub or approved Gitea repository for updates.

```yaml
environment:
  PLUGIN_SOURCES: /plugins/team:/plugins/tools
volumes:
  - ./team:/plugins/team:ro
  - ./tools:/plugins/tools:ro
```

The bundled checksum action is copied from GitHub commit `a8b82eadb87f2358f8f43e3dfd34f43358737683`. To update, compare the reviewed checkout with `backend/src/plugins/default`, copy the selected files and record the new revision here.

See [the module contract](https://github.com/CorrectRoadH/NextExplorer/blob/main/backend/src/plugins/registry.ts). The server passes up to 20 absolute paths, a user ID and a string input (empty initially). Return `{ text }` to finish, `{ text, password: true }` for masked input or `{ text, choices: [{ label, value }] }` for a selection. Validate answers on every call. Closing a dialog discards the answer and does not cancel work already submitted.

## Read-only snapshot browser

A directory plugin may provide an async matches({paths}) predicate. GET /api/plugins advertises conditional actions. POST /api/plugins/:id with probe=true checks the same session, selection and filesystem permissions as execution, then returns only matched. Hide the action until a positive result for the current selection. Recheck on every execution before requesting credentials.

For a structured browser, the first password response returns snapshots (id, time, hostname, paths). The Vue dialog keeps the password only in component memory until close, unmount or an idle timeout of five minutes. Each navigation POST sends the original paths, input and browse (snapshot ID, absolute virtual path, operation list or preview). The server stores no password or browsing session. Navigation returns direct child entries (name, type and size) or bounded text or raster image data. Escape text, exclude active content, links and special nodes. No host path, CLI arguments, executable HTML, restore or write operations are exposed. Snapshot filtering uses the browser's local calendar dates, inclusive. Existing text, choice and password actions remain compatible.

## Choosing an extension point

| Where code runs | Example               | How to add one                                                                                                                                                                                                 |
| --------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser         | EPUB and MOBI readers | Export a PreviewPlugin from `frontend/src/plugins/preview/*.plugin.ts`. Match a file extension and lazy-load its Vue component. Menu actions use `plugins/menu/*.plugin.ts`.                                   |
| Server          | SHA-256               | Publish a reviewed `.plugin.ts` action with a pinned checksum. Return plain text or request a choice in the dialog.                                                                                            |
| Both            | Snapshot browser      | Return structured snapshot data. A bundled ResultPlugin in `frontend/src/plugins/results/*.plugin.ts` maps that response to Vue props. Add new data fields to both contracts and the API description together. |

Browser modules ship with the application build. Catalog updates only install server actions. A server action cannot send a component name, URL or script to load as the view.

Click an EPUB or MOBI file to read it locally. The reader requires download permission and accepts unprotected files up to 64 MiB. Use the chapter selector or arrows and the text size controls. Chapter numbers stand in for missing titles. The reader simplifies formatting, skips remote media and ignores scripts. Closing the preview terminates its worker.

### Long-running actions

Define a synchronous `background(input, sizes)` predicate. Sizes are in bytes in selection order. Return true only for a confirmed, non-interactive operation. The bundled checksum action queues files of 16 MiB or more. Other calls can complete in the dialog.

Inside `run`, pass the supplied `signal` to streams or child processes. Call `report?.({ currentName, completedItems, percent })` with progress. Return `{ text, outcome }` with outcome `done`, `partial` or `failed`. Only the first 16,384 characters of text are retained. Keep credentials, private command output and passwords out of progress and results. See [Background tasks](./file-jobs) for retention and interruption behavior.

### Remote SMB configuration

The installed, enabled SMB action exposes a bundled settings panel. A signed-in administrator can save or forget one server profile per account, test the connection and browse shared directories. Use a trusted server and HTTPS. The profile holds host, port, share, username and optional domain. The password stays out of saved settings, URLs, command arguments and background jobs. Re-enter it when reopening the panel. Closing, leaving the page or five minutes of inactivity drops the password and aborts pending work.

The market reports a settings capability on active actions only. POST /api/plugins/:id/settings requires the same administrator session, JSON and XMLHttpRequest header as a menu action. The host supplies the account ID, config directory and cancellation signal. The SMB plugin accepts load, save, forget and list operations. Listing uses rclone's SMB backend with a bounded response and timeout. The host does not mount anything or grant filesystem privileges. Remote access is independent of the file manager's local shares. Disabling or removing the plugin blocks further calls. Use Forget to erase the saved profile before removing the plugin.

### Plugin navigation and lifecycle

One plugin ID can contribute several features. Keep the existing registries for preview matching,
menu selection and result rendering. Each handles a different input and lifecycle. For example,
SMB can inspect a selected host directory and also open a remote share without a selection.
Reader uses a selection and Restic returns a browser result. Neither needs an empty settings page.

For administrator pages, register a bundled settings component by ID in
`frontend/src/plugins/settings`. The same registration supplies the marketplace link, settings
category and optional Locations shortcut. Only active, configurable installations qualify.
The host owns routing, session checks and removal on disable, uninstall or account change.
Downloaded server code cannot supply a browser module or a navigation URL. Server plugins still
run with the application's privileges. The registry does not sandbox them.

An SMB shortcut opens the read-only browser. A saved profile restores its label across reloads.
A successful unsaved connection can display a temporary label while the page is open.
Keep the password in the page instance only. Leaving ends the connection.
Do not pass remote directory names to local file APIs. A future full drive integration would
need separate decisions for remote identity, session lifetime, permission checks, streaming,
and which file actions a provider can support.

Check for updates refreshes source metadata sequentially without credentials. Compare each
download with its own source by ID and digest. A different commit with identical bytes needs no
update. Report unavailable sources separately. Updates preserve the disabled state. Installing executable code still requires explicit
confirmation of the exact revision. Browser components ship with the host release.

### Hooks and context

| Entry | When it runs | Data and lifetime |
| --- | --- | --- |
| Browser menu `actions(context)` | Build the menu for the current selection | Frozen target and items, directory, kind, share flag and translator. Share paths are blank. Keep this synchronous and free of side effects. |
| Server `matches({paths, sizes, signal})` | Probe eligibility, check again at execution and when a queued task starts | Authorized paths and corresponding stat sizes in bytes. Directory sizes describe the directory entry only. Honor cancellation during expensive checks. |
| Server `background(input, sizes)` | Decide whether to queue the action | Return true for long jobs. The worker checks the account, file identities and plugin revision again. |
| Server `run(context)` | Execute a command or browse a result | Paths, sizes, input, user ID, cancellation signal, optional browse request or job progress callback. Treat sizes as snapshots. |
| Server `settings(context)` | Handle an explicit settings request | Account ID, config directory, validated request envelope and cancellation signal. Validate the action-specific fields in the plugin. |
| Browser result `props(result, navigate)` | Choose a view for the returned data | Return props for a supported result. Navigation stays scoped to the command. |
| Browser preview `match`, `actions`, `onOpen`, `onBeforeClose`, `onClose` | Select, display and release a viewer | Item, version, preview URL, media and editor helpers. Flush pending edits before close and release resources on close. |
| Bundled settings page | Enter or leave a plugin route | Load account settings on mount, emit a location label on change, cancel requests and clear sensitive fields on unmount. |

For new integrations, prefer a selection-scoped toolbar action over a global selection listener.
A future file inspector could request metadata for one authorized item and abort on selection change.
A future job result action could offer Retry or Open output after checking access again.
These are candidates for new hooks. No global filesystem event feed or credential store is exposed by these interfaces.
