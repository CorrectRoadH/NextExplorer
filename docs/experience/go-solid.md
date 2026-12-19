# Go and SolidJS edition

The first independently runnable slice lives in `native/`. Keep existing packages and their
production configuration intact until compatibility testing covers the old authorization model.
Build Solid with Vite and embed its static output in the Go binary. No SPA dev server, SSR,
JavaScript runtime or CDN is required at runtime.

## Ownership and boundaries

The Go process binds loopback and requires an explicitly selected local directory and a separate
administrator credential. It does not inherit the old application's ACLs, identity, cookies,
shares or plugin code. Use a dedicated test directory. No automatic network exposure or cutover.
Use opaque random sessions with server-side expiry and revocation, same-origin JSON requests
and a host-only HTTP-only cookie. Do not store credentials in browser storage, logs or URLs.
Separate the database directory from the exported root. Confine local operations with os.Root.

One provider registry drives the locations, settings, capabilities and file browser. Local
and SMB providers list and read. The only write is an explicit SMB import into an existing
local directory, creating a new file without replacement. Never feed a remote path to a local
operation. Reject malformed segments, special files and oversize reads. Keep SMB credentials
in the active page only and cancel work on exit. Use rclone without a shell or saved remote.
Only compiled providers run in process. Existing TypeScript plugins remain on the legacy host.
The old marketplace remains the authority for those installs. Never execute downloaded code
in the new browser or pretend it is compatible with Go.

## Database

Use database/sql with sqlite3 (default) or pgx selected by DATABASE_DRIVER and DATABASE_URL.
The new edition owns separate nx_ tables for accounts, sessions and per-user plugin JSON.
Bind identity to the authenticated user and registered provider. Bound record count and size
in the store. No database handles in plugin callbacks. Store connection metadata only.
This replaces the proposed schema 24 change for this edition. Leave legacy app.db untouched.
Migrate offline into empty tables with a backup, transaction and read-back comparison.
Skip ephemeral sessions. Existing app.db cannot be treated as a native database.
A later legacy importer must preserve ACLs, OIDC, MFA, shares and file versions together.
Never migrate unattended or switch production while these remain incompatible.

## Build and run locally

Use Go 1.27.4 with cgo and a C compiler, Node 26 and npm. Install rclone for SMB.
Run the following in Bash from the repository root. Choose a new, private directory for the
database. Everything under the selected files directory is visible to the native administrator.

```bash
cd native
make build
install -d -m 700 "$HOME/.local/share/nx-native/files"
export NX_ROOT="$HOME/.local/share/nx-native/files"
export DATABASE_DRIVER=sqlite
export DATABASE_URL="$HOME/.local/share/nx-native/native.sqlite"
export NX_ADMIN=admin
read -rs -p 'First login password (12–72 bytes) ' NX_PASSWORD
export NX_PASSWORD
./bin/nextexplorer
unset NX_PASSWORD
```

Open http://127.0.0.1:8317. Set `NX_PORT` to change the port or `RCLONE_BIN` for a
custom rclone executable. The initial account is created only on an empty database. On later
starts omit NX_ADMIN and NX_PASSWORD. For PostgreSQL set DATABASE_DRIVER to
`postgresql` and DATABASE_URL to a PostgreSQL connection URL supplied by your secret
manager. Use a separate database with schema creation privileges. Sessions last eight hours.

## Transfer to PostgreSQL

Stop both processes first. With the PostgreSQL environment configured, run the following
from `native/`. The backup path must be new. Keep the backup private as it includes
password hashes and session records. The transfer reads from the consistent backup and
excludes sessions. A failure rolls back copied rows. An empty destination schema may remain.
Keep the source for rollback. Switching back will not include later PostgreSQL writes.

```bash
./bin/nextexplorer migrate "$HOME/.local/share/nx-native/native.sqlite" "$HOME/.local/share/nx-native/before-postgres.sqlite"
./bin/nextexplorer
```

## Limits and verification

Run `make test` for a fresh frontend build and Go tests. Set `NX_TEST_PG` to a test PostgreSQL
URL with permission to create a disposable schema to exercise migration. The optional SMB
test uses the isolated loopback fixture specified in `native_test.go`. Never point that fixture
at a real account. The application needs rclone for SMB operations only.

The native implementation supports one saved SMB connection per account. Store keys are
1–64 ASCII letters, digits, underscores, periods or hyphens. Each plugin gets 64 JSON
records per user at 16 KiB each. Settings and enablement survive a restart. No general-purpose
SQL or remote code loader is available to plugins.

Reads and imports are limited to 32 MiB. Text and raster previews are limited to 4 MiB.
Listings accept up to 10,000 entries and SMB metadata up to 4 MiB. A local import uses a
temporary file and a hard link to publish without overwriting. Destinations must support
hard links. Use a dedicated directory without sensitive mounts, devices or hard links.
This edition does not support OIDC, MFA, public shares, remote writes, history, trash,
search indexes, media transcoding or third-party marketplace installation.
