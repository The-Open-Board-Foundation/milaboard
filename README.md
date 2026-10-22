# Milaboard
A self-hosted board app with a Bun backend and React frontend.

New empty child boards can start from one of nine built-in text and layout
templates. The chooser has quick and grouped options, with an option to keep
or omit example content. The Moodboard template uses text prompts only.

Boards support a presentation mode with fullscreen fallback, focused item
views, comment hiding, and an optional edit lock. Normal board permissions
remain in effect.

A glorious demonstration of Milaboards abilities:
![pic2](assets/pic2.png)

## Local Development

Install dependencies:

```sh
bun install
```

Run the backend and frontend in separate terminals:

```sh
bun run dev:backend
bun run dev:frontend
```

Copy `.env.example` to `.env` to configure the backend locally. Registration
is disabled by default; set `MILABOARD_ALLOW_REGISTRATION=true` only during a
controlled first-account setup.

The Vite frontend runs on `http://localhost:5173` and proxies `/api` calls to
the Bun backend on `http://localhost:4000` by default. Set `PORT` to change the
backend port. Set `MILABOARD_FRONTEND_PORT` to change the Vite port. Both tools
use the shared defaults in `src/shared/config/ports.js`; Vite updates its API
and WebSocket proxy from these values.

The frontend uses Tailwind CSS 4.3.3 with its Vite plugin. The stylesheet
scans `index.html` and files under `src` for utility classes. Add any new source
folder to the `@source` rules in `src/frontend/styles.css`. The styles support
Safari 16.4+, Chrome 111+, and Firefox 128+. Tailwind handles CSS imports and
vendor prefixes; the project does not use direct PostCSS or autoprefixer
dependencies.

## Self-Hosting

Build the frontend and serve it with the Bun backend:

```sh
bun run build
NODE_ENV=production \
MILABOARD_HOST=127.0.0.1 \
MILABOARD_PUBLIC_ORIGIN=https://milaboard.example.com \
MILABOARD_DATABASE_PATH=/var/lib/milaboard/data/milaboard.sqlite \
MILABOARD_FILE_STORAGE_PATH=/var/lib/milaboard/data/files \
bun run start
```

Set `PORT` in the service environment when a different HTTP port is required.
Keep the database path explicit when you change the port.

For production, put the backend behind an HTTPS reverse proxy. Keep the
SQLite file and its `-wal` and `-shm` sidecars outside the web server's public
directory. Do not expose the Vite development server. The production service
must run as an unprivileged account and bind only to the private interface
used by the reverse proxy. Set these values in the service environment:

```text
NODE_ENV=production
PORT=4000
MILABOARD_HOST=127.0.0.1
MILABOARD_PUBLIC_ORIGIN=https://milaboard.example.com
MILABOARD_DATABASE_PATH=/var/lib/milaboard/data/milaboard.sqlite
MILABOARD_FILE_STORAGE_PATH=/var/lib/milaboard/data/files
MAX_FILE_BYTES=26214400
FILE_QUOTA_BYTES=1073741824
```

Create the parent data directory before starting the service. It must be
owned and writable by the application OS user, with directory mode `0700` or
`0750`. Keep SQLite files in that private directory with mode `0600`; protect
them from web-server access. The loopback example assumes the reverse proxy
runs on the same host. The reverse proxy must forward the original host name,
which must match `MILABOARD_PUBLIC_ORIGIN`. For a separate proxy, bind to a
private interface and allow the proxy address through the firewall.

Registration is disabled unless `MILABOARD_ALLOW_REGISTRATION=true` is set.
A new, empty database is initialized with schema version 18 in one transaction.
Each board stores its canvas and Unsorted items in the same item collection.
Unsorted is a per-board item section, not a separate global board kind. An item
without an explicit section belongs to the canvas. Sharing uses the same
canonical board IDs as owner routes. You can invite an email before the
recipient has an account. The recipient must register or sign in with that
same email, then open the invitation link.
For a first local account, use the same database path as the planned
production service, unset `NODE_ENV` and `MILABOARD_PUBLIC_ORIGIN`, start a
loopback-only instance with that variable, register one account, stop it, and
restart production with the variable unset. Use a local browser or an SSH
tunnel for remote access. Do not enable registration on a public service.

This build requires schema version 18 and rejects older or incomplete databases
at startup. It does not migrate databases automatically. For an existing
schema 17 database, stop the service, back it up, and follow
[`label-catalog-upgrade.md`](docs/label-catalog-upgrade.md).
For a schema 16 database, first run
[`upgrade-color-search-documents.js`](scripts/upgrade-color-search-documents.js),
then follow the label-catalog procedure. For older databases, use the
sequential stopped-service procedures in
[column-container-upgrade.md](docs/column-container-upgrade.md), then
[board-notifications-upgrade.md](docs/board-notifications-upgrade.md),
[quick-notes-upgrade.md](docs/quick-notes-upgrade.md), then
[profile-photos-upgrade.md](docs/profile-photos-upgrade.md). For schema 8, use
the last three procedures. For schema 9, use the last two. For schema 10, use
only the profile-photo procedure. Continue with the remaining scripts in
version order: synced notes, document types, public links, board-notification
preferences, public-link passwords, color-search documents, then label catalog.
The startup error lists the exact scripts required for each older version. For
a new installation, set
`MILABOARD_DATABASE_PATH` to a new, empty path.

This build uses board-operation protocol 7 and search projection 7. Column
conversion keeps the container ID and moves its cards to Unsorted. Undo keeps
an empty container record so its revision and sharing records remain valid.
The last verified public release still uses schema 7 and protocol 6. The
column conversion update has not been deployed.
A fully saved older-protocol cache with no pending flight or local changes is
retired on load, and its old undo history is reset. Other old or invalid
recovery data stays blocked and exportable.

To reset a disposable database, stop every Milaboard process first. Confirm the
exact path before deleting anything. Delete the database and its matching
`-wal` and `-shm` files only when they contain disposable data. A new path is
safer than reusing an existing path. Never use this reset step on a database
that contains data you need.

File attachments use a private directory outside `dist`. The default directory
is `files` beside the database. Set `MILABOARD_FILE_STORAGE_PATH` to override
it. The directory must be writable only by the service account. `MAX_FILE_BYTES`
defaults to 25 MiB; `FILE_QUOTA_BYTES` defaults to 1 GiB per account. A quota
must be at least as large as the maximum file size. Keep the full file directory
with the database when you back up or restore the service. Board JSON export
does not contain attachment bytes.
Stop the service and back up the database, its WAL sidecars, and the full file
directory as one set. Use the verified procedure in [persistence.md](docs/persistence.md)
for backup and restore.

```sh
# Use only for a database that contains disposable data.
DB=/tmp/milaboard-disposable.sqlite
rm -f -- "$DB" "$DB-wal" "$DB-shm"
```

Account locks are applied by an operator after an incident. They are not
detected automatically. Run the offline reset command as the service user from
a protected terminal. The command reads the new password without echoing it,
requires a TTY, enforces 12 to 128 characters, and removes that account's lock
and sessions. From the project directory, run the command as the same OS user
that runs the backend so SQLite WAL files keep the correct ownership:

```sh
bun scripts/reset-password.js \
  --db /var/lib/milaboard/data/milaboard.sqlite \
  --email account@example.com
```

Do not pass passwords on the command line or store them in service files.

If a database or source file was exposed, stop the server, preserve logs, and
rotate any credentials that may have been stored in the database or environment.
Remove the exposed files from public hosting and review proxy and access logs.

Health checks are available at `/api/health`.

The schema 7 to 8 procedure is the only supported database upgrade in this
release. Other older database formats have no supported import path. Keep a
separate backup if you need to retain that data. Do not run migration scripts
from older project versions against this build.
