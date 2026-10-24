# Persistence

Milaboard stores accounts, sessions, boards, sharing records, operation
results, attachment metadata, grouped board notification state, per-user board
notification preferences, Quick Notes, profile-photo bytes, synced-note
groups, and public-link password sessions in SQLite. The current workspace schema is version 19, with search
projection 10 and board-operation protocol 14. The schema
definition is in
`src/backend/database/schema.js`.

## Database setup and limits

Startup creates the schema for an empty database in one transaction. It checks
the schema version and required tables on every later start. This build rejects
an older or incomplete non-empty database. It does not migrate databases at
startup. Older databases must run each applicable upgrade in order while the
service is stopped. Schema 7 follows the stopped-service upgrades in
[`column-container-upgrade.md`](column-container-upgrade.md),
[`board-notifications-upgrade.md`](board-notifications-upgrade.md),
[`quick-notes-upgrade.md`](quick-notes-upgrade.md),
[`profile-photos-upgrade.md`](profile-photos-upgrade.md), the
[`synced-notes upgrade`](synced-notes-design.md#schema-upgrade),
[`upgrade-document-types.js`](../scripts/upgrade-document-types.js), the
[`public-links upgrade`](public-links-design.md#schema-upgrade),
[`board-notification-preferences-upgrade.md`](board-notification-preferences-upgrade.md),
[`public-link-password-upgrade.md`](public-link-password-upgrade.md),
[`upgrade-color-search-documents.js`](../scripts/upgrade-color-search-documents.js),
[`upgrade-label-catalog.js`](../scripts/upgrade-label-catalog.js), and
[`upgrade-document-search-documents.js`](../scripts/upgrade-document-search-documents.js).
Schema 16 needs the Color search, label-catalog, and Document search upgrades.
Schema 17 needs the label-catalog and Document search upgrades. Schema 18 needs
the Document search upgrade. This script changes only the derived
`search_documents` table constraint. It preserves existing rows and triggers;
the next service start rebuilds the search projection. Do not treat an old
deployment version as current without checking that database directly.
Keep the pre-upgrade code with the verified database and file backup. Rollback
must restore the matching code and data together; a code-only rollback cannot
read schema 19. Do not restore old data after the new service has accepted
writes. Current deployment details are in the codebase sweep.

Use a new empty `MILABOARD_DATABASE_PATH` for a new installation. Do not run
an older project's migration command. Databases older than schema 7 have no
supported import path to this schema.

To reset only disposable data, stop every Milaboard process, check the exact
database path, then remove that database and its matching `-wal` and `-shm`
files. A new path is safer. Never use this reset step on data that you need.

## Board IDs and writes

`entity_ids` reserves canonical board and item IDs globally across accounts.
Each ID is reserved under its owner and is not reused during that account's
lifetime. The same ID is used for a board and its board card. Nested item IDs
also use this account-wide identity space. Owner and shared routes use
separate access rules, but they refer to the same canonical IDs.

Home is a semantic route shortcut. Its board ID comes from the owner's unique
`home` board kind. Unsorted is not a board or board kind. Each board stores
canvas and Unsorted items together in `board_items_v2`; the `section` column
is `canvas` or `unsorted` and defaults to `canvas`. A missing section on a
read item also means `canvas`. The client derives canvas and Unsorted views
from the same item list, and section changes use revision-checked operations.
Changing an item's section does not move it to another board or bypass that
board's access rules. Column cards do not retain a top-level section, and
arrows cannot connect items across sections.

## File attachments

Attachment metadata and live board references are stored in SQLite. File bytes
are stored under `MILABOARD_FILE_STORAGE_PATH`, outside the public `dist`
directory. If this variable is empty, the service uses a `files` directory
beside the database. Keep this directory private and writable only by the
service account. The production unit sets it to
`/var/lib/milaboard/data/files`.

`MAX_FILE_BYTES` defaults to 25 MiB and is limited to 100 MiB. `FILE_QUOTA_BYTES`
defaults to 1 GiB per account and is limited to 100 GiB. The quota cannot be
less than the maximum file size. The upload stream enforces the actual byte
count, even when the request does not declare its size. It also has a 60-second
idle timeout and a 10-minute total timeout. The service allows at most four
active uploads per user and eight across the service.

The server generates opaque storage keys. It does not use a client file name as
a path. Downloads require a current board reference and current board access.
The response downloads files as an attachment and does not serve the declared
media type inline. Text previews are limited to 64 KiB and supported text
formats. The metadata and reference tables do not contain file bytes.

Unclaimed uploads are removed after seven days. The service clears interrupted
upload reservations and temporary files at startup. Claimed files remain stored
while board history can restore their references. Current undo and trash do
not purge claimed files. Account deletion queues filesystem cleanup and removes
the account's private file directory after the database transaction commits.
The service also retries queued cleanup and removes expired unclaimed files
hourly.

The client sends revision-checked operations. The server validates the full
resulting board graph and applies each batch in one SQLite transaction.
Cross-board moves are atomic. A stale revision fails instead of overwriting
newer saved work. Mutation IDs let the client retry an accepted request and
receive its stored result.

The client coordinates saves, conflicts, retries, and undo in
`src/frontend/hooks/useOperationCoordinator.js`. Browser recovery uses the
current version-4 envelope under a new session-storage key. The reader accepts
only that current envelope. It ignores the old version-3 key and leaves it
untouched; it does not convert older recovery formats. Invalid current data
remains available for download and blocks board edits. A failed
session-storage write warns that local recovery is not durable; valid server
saves can continue.

`protocolVersion` is a top-level field in this same v4 recovery envelope. The
client reads `/api/config` once before its first write and sends
the exact shared protocol header on each owner or shared operation post. The
server returns `426` for a missing or different header before it reads the
request JSON or applies a write. The protocol gate is deployed; selected
verification is in the codebase sweep.
On a mismatch, the coordinator keeps the in-flight body for recovery and blocks
blind retry. Reload keeps the recovery data. An envelope with no
`protocolVersion` or a different version remains available for raw export; it
is not converted and cannot be retried. After reload, exact-flight retry is
available only when the recovery version matches the confirmed server version.
Unknown recovery requires explicit discard before a fresh load. The client does
not convert it automatically. Bump the protocol version when operation,
item-data, or recovery interpretation is incompatible. Internal service calls
are trusted and are outside the HTTP gate.

To-do tasks persist as `{id, content, completed, depth}` with optional `due`.
`due` is either `{date: "YYYY-MM-DD"}` for a calendar day or
`{at: "YYYY-MM-DDTHH:mm:ss.sssZ"}` for one absolute instant. Validation checks
real calendar dates and exact canonical UTC timestamps. Date-only values do
not shift with timezone. Timed values display in the viewer's local timezone.
Creation rejects local times in daylight-saving gaps and uses the earlier
instant for a repeated fall-back time. Labels and status are derived; the
database stores no second timestamp or label. Moves and clones preserve the
due value. Imports use the shared task normalizer. Due dates are not indexed as
task text. Schema 7 and search projection version 6 are current. Schema 6
databases require the offline Trash upgrade described above. The picker
and clock display have selected browser verification; full keyboard and
canceled-picker parity remain open.
Reminders and assignees are not supported.

`content` is a single-paragraph rich-text document with supported marks and
hard breaks. The server converts plain `text` authoring input to `content` once
and rejects a task that contains both fields. Task IDs must be unique within
the list, and indent depth cannot jump by more than one level. The editor and
static task display share the model in `src/shared/domain/todoContent.js`.
Search projection version 6 indexes text from this document. Recovery keeps
the exact operation body. It does not convert older plaintext task records;
invalid recovery data is rejected. There is no automatic database migration
for task content.

Settings export and import operate on one board. They do not include attachment
bytes, account records, other boards, sessions, invitations, members, or pending
operations.
Board backups do not copy child-board contents. Use database backup for the
whole service.

## Search index

Schema 6 stores searchable text in `search_documents` and indexes normalized
text with SQLite FTS5's trigram tokenizer. The projection includes item and
container IDs, item section, type, a bounded display label, and text extracted
from supported item fields. It is derived data, not a second board-content
store. Accepted board operations update the projection in the same database
transaction as board changes. A projection-version mismatch causes startup to
rebuild it. Workspace search returns board metadata with up to five bounded
preview snippets per board. A separate endpoint pages through matches for a
selected board. Search requests read the index and do not write board state or
revisions. The current-board optimistic search overlay stays in browser memory
and is never sent to the server.

## Back up and restore the server database

SQLite uses write-ahead logging. Stop every process that can open the database
before you copy it. Copy the database and its matching `-wal` and `-shm` files
as one set. Copy the full attachment directory in the same stopped-service
backup. Keep the backup outside the public files directory. See SQLite's
[WAL file rules](https://www.sqlite.org/wal.html) and
[WAL file lifecycle](https://www.sqlite.org/walformat.html).

The examples use `systemctl` and GNU `cp`. Replace each service and path with
the values for the installation. Run them as an operator with access to both
directories. Preserve the database owner and file mode.

```sh
set -eu
DB=/var/lib/milaboard/data/milaboard.sqlite
FILES=/var/lib/milaboard/data/files
BACKUP_DIR=/var/backups/milaboard/$(date +%Y%m%d-%H%M%S)

sudo systemctl stop milaboard.service
mkdir -m 700 -p "$BACKUP_DIR"
cp -a -- "$DB" "$BACKUP_DIR/"
cp -a -- "$FILES" "$BACKUP_DIR/files"
for suffix in -wal -shm; do
 if test -e "$DB$suffix"; then cp -a -- "$DB$suffix" "$BACKUP_DIR/"; fi
done
(cd "$BACKUP_DIR" && sha256sum milaboard.sqlite* > SHA256SUMS && sha256sum -c SHA256SUMS)
(cd "$BACKUP_DIR" && find files -type f -exec sha256sum {} + > FILES.SHA256SUMS)
if test -s "$BACKUP_DIR/FILES.SHA256SUMS"; then (cd "$BACKUP_DIR" && sha256sum -c FILES.SHA256SUMS); fi
sudo systemctl start milaboard.service
```

To restore a backup, stop the service and preserve the current database set in
a separate recovery directory first. Remove old destination sidecars before
you copy the matching backup set. Restore the expected owner and mode before
you restart the service.

```sh
set -eu
DB=/var/lib/milaboard/data/milaboard.sqlite
FILES=/var/lib/milaboard/data/files
BACKUP_DIR=/var/backups/milaboard/20261009-120000
RECOVERY_DIR=/var/backups/milaboard/pre-restore-$(date +%Y%m%d-%H%M%S)
(cd "$BACKUP_DIR" && sha256sum -c SHA256SUMS)
if test -s "$BACKUP_DIR/FILES.SHA256SUMS"; then (cd "$BACKUP_DIR" && sha256sum -c FILES.SHA256SUMS); fi
sudo systemctl stop milaboard.service
mkdir -m 700 -p "$RECOVERY_DIR"
cp -a -- "$DB" "$RECOVERY_DIR/"
if test -d "$FILES"; then mv -- "$FILES" "$RECOVERY_DIR/files-current"; fi
for suffix in -wal -shm; do
 if test -e "$DB$suffix"; then cp -a -- "$DB$suffix" "$RECOVERY_DIR/"; fi
done
rm -f -- "$DB-wal" "$DB-shm"
cp -a -- "$BACKUP_DIR/milaboard.sqlite" "$DB"
cp -a -- "$BACKUP_DIR/files" "$FILES"
for suffix in -wal -shm; do
 if test -e "$BACKUP_DIR/milaboard.sqlite$suffix"; then
 cp -a -- "$BACKUP_DIR/milaboard.sqlite$suffix" "$DB$suffix"
 fi
done
sudo systemctl start milaboard.service
```

Do not mix a database file and sidecars from different backups. If a sidecar
does not exist in the backup, do not copy one from another set.

## Development configuration

`PORT` sets the Bun backend port. `MILABOARD_FRONTEND_PORT` sets the Vite port.
The defaults and parser are in `src/shared/config/ports.js`. Vite uses a strict
port and proxies API and WebSocket traffic to the backend.
