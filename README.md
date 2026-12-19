<p align="center">
  <img src="docs/public/images/logo.png" width="96" height="96" alt="nextExplorer logo" />
</p>

<h1 align="center">NextExplorer</h1>

<p align="center">
  Browse, preview, search, and share files on your own server.
</p>

[CorrectRoadH/NextExplorer](https://github.com/CorrectRoadH/NextExplorer) is an independently maintained fork of [nxzai/NextExplorer](https://github.com/nxzai/NextExplorer). Development, pull requests, and container builds for this edition happen here.

[Documentation](https://correctroadh.github.io/NextExplorer/) · [Deployment](https://correctroadh.github.io/NextExplorer/installation/deployment.html) · [Plugin sources](https://correctroadh.github.io/NextExplorer/experience/plugin-sources.html)

## What you can do

- **Browse files** in grid, list, column, or photo view. Click once to open an item. Hover over a tile and click its checkbox to select several items.
- **Preview books and media.** With thumbnails enabled, the grid shows embedded EPUB covers and the first page of PDFs. Click an EPUB to enlarge its cover. Reading the full book requires an EPUB reader.
- **Use the context menu.** Right-click a selection to copy names or paths, one per line. Right-click empty space to copy the current folder path. Shared folders hide the plugin’s path command.
- **Search and edit.** Search filenames and file contents, edit text and code, and preview images, audio, and video.
- **Control access.** Use local accounts or OIDC, assign volumes to users, and share files with read-only or read-write access.

## Run directly on Linux

[Debian packages and NixOS flake](https://github.com/CorrectRoadH/NextExplorer/releases/latest) are available for amd64 and arm64. See the [host installation guide](docs/experience/native-packages.md) for direct startup and systemd configuration.

## Run with Docker Compose

The [public image](https://github.com/CorrectRoadH/NextExplorer/pkgs/container/nextexplorer) targets `linux/amd64` and `linux/arm64`. Docker automatically selects the matching platform. Pull it without signing in.

```sh
docker pull ghcr.io/correctroadh/nextexplorer:latest
```

Save this as `compose.yaml` in an empty directory. The example binds only to localhost and starts with an empty `Files` volume.

```yaml
services:
  nextexplorer:
    image: ghcr.io/correctroadh/nextexplorer:latest
    restart: unless-stopped
    ports:
      - '127.0.0.1:3000:3000'
    environment:
      PUBLIC_URL: http://localhost:3000
      AUTH_MODE: local
      PUID: '${PUID:-1000}'
      PGID: '${PGID:-1000}'
    volumes:
      - ./config:/config
      - ./cache:/cache
      - ./files:/mnt/Files
```

```sh
mkdir -p config cache files
PUID=$(id -u) PGID=$(id -g) docker compose up -d
```

Open [localhost:3000](http://localhost:3000) and create the first administrator account. On Linux, persist the host UID and GID in a local `.env` file if they differ from 1000.

- Each directory mounted under `/mnt/<Label>` appears as a volume. To try an existing library read-only, add a mount such as `/srv/books:/mnt/Books:ro`.
- Back up `/config` before upgrading. It contains the database, settings, and generated secret. Thumbnails and sessions default to `/cache`. Set `SESSION_DIR=/config/sessions` to keep sessions across cache cleanups.
- For remote access, set `PUBLIC_URL` to the external HTTPS origin and follow the [reverse proxy guide](docs/installation/reverse-proxy.md). Clipboard commands require HTTPS or localhost.
- Successful [image builds](.github/workflows/ghcr-publish.yml) publish `latest` and `sha-<short-commit>`. Use the SHA tag to pin a deployment. When switching from upstream, test with a copy of your configuration first.

<details>

<summary>More Compose options</summary>

```yaml
services:
  nextexplorer:
    image: ghcr.io/correctroadh/nextexplorer:latest
    container_name: nextexplorer
    restart: unless-stopped
    ports:
      - '127.0.0.1:3000:3000'
    volumes:
      - ./config:/config # contains config files, db, settings etc.
      - ./cache:/cache # contains thumbnail cache and other files which are generated automatically

      # Each /mnt/<Label> mount becomes a top-level volume in the UI
      - ./files:/mnt/Files

    environment:
      # Required basics
      NODE_ENV: production # Set to `production` for the Docker image defaults.
      PORT: '3000' # Port the Express API + frontend listen on *inside* the container.
      PUBLIC_URL: 'http://localhost:3000' # External URL (no trailing slash); drives cookies, CORS defaults, and derived callback URLs. Accessing the app via a different URL may cause CORS/cookie/OIDC issues.


      # Reverse proxy / networking (optional)
      # INTERNAL_URL: "http://192.168.1.250:3017" # Extra origin(s) the app may also be reached from (e.g. a LAN IP for fast local uploads), comma-separated. Treated as valid (no public-URL mismatch warning) and accepted by CORS; PUBLIC_URL stays the canonical URL for share links / OIDC.
      # TRUST_PROXY: "loopback,uniquelocal" # Express trust proxy config; set when running behind a reverse proxy (often auto-derived when `PUBLIC_URL` is set).
      # CORS_ORIGINS: "" # Comma-separated allowed origins; aliases: `CORS_ORIGIN`, `ALLOWED_ORIGINS` (defaults to `PUBLIC_URL` origin when set).

      # Logging & debugging (optional)
      # LOG_LEVEL: "info" # `trace|debug|info|warn|error` (defaults to `debug` when `DEBUG=true`).
      # DEBUG: "false" # When `true`, forces `LOG_LEVEL=debug` and enables more verbose diagnostics.
      # ENABLE_HTTP_LOGGING: "false" # When `true`, logs HTTP requests (recommended with centralized logs in production).

      # Paths & volumes (optional)
      # VOLUME_ROOT: "/mnt" # Root directory that houses all mounted volumes. App will display all directories inside this directory as volumes.
      # CONFIG_DIR: "/config" # Location for SQLite, `app-config.json`, extensions, and settings.
      # CACHE_DIR: "/cache" # Location for thumbnails, ripgrep indexes, and temporary data.
      # USER_ROOT: "/mnt/_users" # Root directory for per-user personal folders (defaults to `<VOLUME_ROOT>/_users` when unset). Make sure you persist this path if you use USER_DIR_ENABLED.

      # Authentication (optional)
      # AUTH_MODE: "both" # `local|oidc|both|disabled` what authentication methods you want to enable.
      # AUTH_ENABLED: "true" # Deprecated: use `AUTH_MODE=disabled` to skip login.
      # SESSION_DIR: "/config/sessions" # Defaults to /cache. Keep this directory private.
      # SESSION_SECRET: "" # Session cookie secret (alias: `AUTH_SESSION_SECRET`); set a long, random, stable value (>= 32 chars) to keep sessions valid across restarts/replicas.
      # AUTH_MAX_FAILED: "5" # Failed login attempts before temporary lockout.
      # AUTH_LOCK_MINUTES: "15" # Lockout duration (minutes) when max failures reached.
      # AUTH_ADMIN_EMAIL: "" # First-run bootstrap (local auth): when set with `AUTH_ADMIN_PASSWORD`, creates an admin user on startup and skips setup.
      # AUTH_ADMIN_PASSWORD: "" # Password for `AUTH_ADMIN_EMAIL` bootstrap; overrides/resets password on startup if the user already exists.

      # OIDC & SSO (optional)
      # OIDC_ENABLED: "false" # Enable Express OpenID Connect auth flow.
      # OIDC_ISSUER: "https://auth.example.com/application/o/next/" # IdP issuer URL (discovery).
      # OIDC_AUTHORIZATION_URL: "" # Optional discovery override.
      # OIDC_TOKEN_URL: "" # Optional discovery override.
      # OIDC_USERINFO_URL: "" # Optional discovery override.
      # OIDC_CLIENT_ID: "nextexplorer" # IdP client ID.
      # OIDC_CLIENT_SECRET: "" # IdP client secret.
      # OIDC_CALLBACK_URL: "http://localhost:3000/callback" # Explicit callback URL (defaults to `${PUBLIC_URL}/callback` when `PUBLIC_URL` is set).
      # OIDC_SCOPES: "openid profile email" # Add `groups` to propagate group claims.
      # OIDC_ADMIN_GROUPS: "" # Space/comma-separated group names that grant admin rights (matched in `groups`, `roles`, or `entitlements`).
      # OIDC_REQUIRE_EMAIL_VERIFIED: "false" # When `true`, requires IdP to verify user email before allowing user creation/auto-linking.
      # OIDC_AUTO_CREATE_USERS: "true" # When `false`, denies OIDC login unless the user already exists in the DB.

      # Feature toggles (optional)
      # SEARCH_DEEP: "false" # Enables deep content search (ripgrep used when `SEARCH_RIPGREP=true`).
      # SEARCH_RIPGREP: "true" # Prefer ripgrep for fast searches; fallback search used when unavailable.
      # SEARCH_MAX_FILESIZE: "" # Skip ripgrep for files larger than this (e.g., `5MB`).
      # SHOW_VOLUME_USAGE: "false" # Show volume usage badges in the sidebar.
      # USER_DIR_ENABLED: "false" # Enables per-user “My Files” spaces under `USER_ROOT`.
      # USER_VOLUMES: "false" # Restrict non-admin users to only volumes assigned by an admin.
      # SKIP_HOME: "false" # When `true`, `/browse/` redirects into the first volume.

      # Editor (optional)
      # EDITOR_EXTENSIONS: "" # Extra file extensions supported by the inline editor (comma-separated, added to built-in defaults).

      # OnlyOffice & thumbnails (optional)
      # ONLYOFFICE_URL: "" # Public URL for OnlyOffice Document Server (must reach your app's `PUBLIC_URL`).
      # ONLYOFFICE_SECRET: "" # JWT secret shared with OnlyOffice Document Server for `/api/onlyoffice`.
      # ONLYOFFICE_LANG: "en" # Language code for the editor UI.
      # ONLYOFFICE_FORCE_SAVE: "false" # When `true`, OnlyOffice forces users to save via the editor UI.
      # ONLYOFFICE_FILE_EXTENSIONS: "" # Extra file extensions to surface to the Document Server.
      # FFMPEG_PATH: "" # Point to a custom ffmpeg binary (defaults to bundled binary).
      # FFPROBE_PATH: "" # Point to a custom ffprobe binary (defaults to bundled binary).

      # Container user mapping (optional)
      # PUID: "1000" # Map container processes to host UID so created files have consistent ownership.
      # PGID: "1000" # Map container processes to host GID so created files have consistent ownership.
```

</details>

## Extend the context menu

Add a trusted `*.plugin.ts` module under [frontend/src/plugins/menu](frontend/src/plugins/menu/) and rebuild the frontend. A plugin can contribute commands for files, directories, multiple selected items, or empty space. Plugins run with the same browser privileges as the application.

Administrators can also run server actions. The [default GitHub source](https://github.com/CorrectRoadH/NextExplorer-plugins) includes SHA-256. Open **Settings → Plugins** to browse the [marketplace](docs/experience/plugin-sources.md). Set `PLUGIN_MARKET_ENABLED=true` only if you trust every administrator to run code on the server. Read-only mounts via `PLUGIN_SOURCES` also work offline.

See the [plugin guide and example](docs/experience/menu-plugins.md) and the [bundled clipboard plugin](frontend/src/plugins/menu/clipboard.plugin.ts).

## Development and documentation

Use the Node.js version in [.node-version](.node-version). From the repository root, run `npm ci`. Start the [backend and frontend](README-development.md) in separate terminals. Local book thumbnails require Python 3 for EPUB and Poppler’s `pdftoppm` for PDF. The published image includes both.

- [Administration](docs/admin/guide.md) · [OIDC](docs/integrations/oidc.md) · [Environment variables](docs/configuration/environment.md)
- [Runtime settings](docs/configuration/settings.md) · [Troubleshooting](docs/reference/troubleshooting.md)

Some inherited guides still show upstream images. Use the image and tags above for this edition. Target [pull requests](https://github.com/CorrectRoadH/NextExplorer/pulls) at `CorrectRoadH/NextExplorer` on `main` and include how you verified the change.

## License and credits

Released under the [GNU General Public License v3](LICENSE). Thanks to the original NextExplorer authors and contributors.
