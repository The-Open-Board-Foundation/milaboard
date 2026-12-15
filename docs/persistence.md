# Persistence

Milaboard stores these records in SQLite: accounts, sessions, boards, sharing
records, operation results, attachment metadata, board notification state and
preferences, task reminders, mention notifications, editor links, Quick Notes,
profile photos, synced-note groups, public-link password sessions, public-link
download settings and the published feedback setting for each board.

The current build uses schema 35, search projection 16 and board-operation
protocol 47. The schema is defined in `src/backend/database/schema.ts`.

Some features need no schema change, because they use the existing board item
JSON. The server validates them in the board-operation protocol:

- Comment messages and board items can hold up to 20 emoji groups and 200
 actor-to-emoji entries. The server takes the actor from the session.
- Lines can attach to cards in canvas columns. They store fixed local anchors.
 Ratio anchors scale with the card size. Offset anchors keep a fixed distance
 from the top or left edge of the card. Older clients must not rewrite these lines.
- To-do items store the `deleteTasksDismissed` flag. Tasks can store
 `showAssignments` and `showDueDate`.
- Notes store the state of the duplicate sync prompt.
- Notes and Links can use catalog labels. The search projection rebuilds on
 startup to support label filters.

## Database setup and limits

Startup creates the schema for an empty database in one transaction. On every
later start it checks the schema version and the required tables. The server
rejects an older or incomplete database. It does not upgrade a database at
startup.

To upgrade an older database, stop the service and run `scripts/upgrade-db.ts`.
See [upgrading.md](upgrading.md). Keep the old code with a verified backup of
the database and the uploads. This build needs schema 35 and protocol 47. Do not
restore old data after the new service accepts writes.

Use a new empty `MILABOARD_DATABASE_PATH` for a new installation. Databases
older than schema 7 have no supported upgrade path.

To reset disposable data, stop every Milaboard process, check the exact
database path, and remove the database and its `-wal` and `-shm` files. A new
path is safer. Never reset data that you need.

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

## Durable operation requests

The operation coordinator persists an exact request flight before it sends a
template apply or a To-do task deletion. A task deletion uses a validated
`todo-task-delete` marker, including when it has no attached comment threads.
The recovery reader checks that the marker matches the captured top-level item
or nested card, that the request removes existing task IDs, and that each
attached-thread deletion targets that same board item and a removed task. It
continues to accept older recovery flights without this marker.

Template-apply recovery records include the captured source board and its
revision. Validation binds the captured items to the saved source baseline and
checks the recorded source revision and owner. A later unsaved change to the
source `desired` state does not invalidate the pending request. Access changes
such as read-only, Trash, or a viewer role also do not discard it. The retry
path checks current access and access generations before it sends the request.

The durable storage gate also covers board background changes, item reactions,
task assignment and cut operations, Note sync, and six clone operations:
`boards.clone`, `comments.clone`, `labels.clone`, `mentions.clone`,
`tasks.cloneAssignments`, and `tasks.pasteCutAssignments`. It also covers
comment operations, table paste, label creation and assignment, board template
changes, and Note or Column conversion.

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
`src/frontend/hooks/useOperationCoordinator.ts`. Browser recovery uses the
current version-4 envelope under a new session-storage key. The reader detects
version-2 and version-3 keys, but does not validate, import, or replay those
formats. If either legacy key has data, the app blocks editing and shows a
recovery notice for one legacy key at a time. The user can download that key's
raw value or discard only that key. The other legacy key, if present, and the
version-4 value remain unchanged for later handling. If a storage key cannot be
read, the app hides discard actions and does not remove recovery keys. A storage
read or removal error keeps the app read-only.

Legacy recovery is export-only. If legacy and version-4 data are both present,
the app does not write to the version-4 key while a legacy recovery block is
active. Discarding a legacy key reloads the app, so any other legacy key is
handled before version 4. The legacy notice offers its own download; it does not
export version-4 data at the same time. Invalid current version-4 data remains
available for download and blocks board edits. The coordinator mirrors
unresolved version-4 recovery envelopes to an IndexedDB archive under the
current actor and a random runtime ID, while it keeps the session-storage copy
for the active tab. The archive contains the exact serialized envelope,
including any flight and mutation ID. It is not loaded automatically into
board state or replayed. Two tabs have separate runtime IDs; another account
cannot list the record. A same-runtime archive is removed after the coordinator
records a clean state. Deletion checks the exact archive record, so cleanup
cannot remove a newer generation. Other runtime records and invalid archives
are kept. If IndexedDB cannot save the mirror, the archive error is shown; the
session copy remains in place.

The mirror write is asynchronous. A crash can occur before its transaction
commits, and another tab may read the archive list before the latest write is
visible. This is not a cross-tab lock or a server backup. Recovery still
depends on browser storage, which the browser can evict.

When session-storage persistence has failed, the coordinator waits up to 500 ms
for the latest queued archive write before it sends a board operation. A
completed archive write lets the request proceed. For operations that do not
require durable browser storage, an IndexedDB error or timeout also lets the
request proceed, so a working server can still save the change. Operations
that require durable browser storage remain blocked after an archive error or
timeout.
The archive may contain a flight that has already reached the server. The UI
offers a manual download and says that the file is not restored automatically.
If IndexedDB is unavailable or its write does not commit before a page closes,
the live Download action remains the only recovery copy.

The archive panel can inspect a selected valid archive as plain text. It reads
the saved `desired` snapshots and uses the shared item text extractor for known
text fields, such as Note and Document text, to-do tasks, table cells, comments,
Link URLs and captions, Color captions and values, and visible arrow labels. It
also shows item label IDs and file names when they are present in the snapshot.
It does not include linked label names or attachment metadata stored outside
the item snapshot. React renders the text as text; it does not render saved
HTML or activate links. The preview has archive-wide limits of 50 boards,
100,000 characters, and 5,000 items. It shows a notice when a limit hides
boards or text. Archives larger than the board request limit cannot be
inspected in the panel. Media bytes and other non-text content are not shown.
The panel supports explicit recovery of selected Note changes. For an existing
top-level Note, it requires the archived baseline and desired Note to differ
only in body content and `modifiedAt`, with one exception for derived height
when both snapshots use auto-height and their widths match. It excludes synced
Notes, nested Notes, and other changes to that Note.

The panel can also restore one new top-level Note from a snapshot. The Note
must be complete and valid, and must have no labels, attached comments, sync
metadata, sync-duplicate prompt, or clone-source data. Other unrelated archive
changes do not block this Note. A matching Note already present on the server
is a no-op. A different item with the same ID is a conflict. If the ID is
absent from the board but reserved elsewhere or by a deleted item, the server
rejects the create and the coordinator keeps the local draft in conflict.
Restore does not generate a replacement ID.

The panel can also restore one existing top-level To-do task text at a time. It
requires the archived baseline and desired To-do to keep the same item shell,
task count, task order, task IDs, assignments, completion state, indentation,
due dates, and other item data. It restores only the selected task's rich text.
The current task text must still match the archived baseline. Text already
saved on the server is a no-op; any other current text is a conflict. Changed
archived text that contains mentions is excluded to avoid sending mention
notifications during restore. Relevant clone, cut, cross-board, and opaque
flight intents that target the To-do are excluded. An ordinary `item.patch`
flight for the To-do is allowed because the restore creates a new save from
current board state and does not send the archived request.

The panel can also restore the body of one existing top-level Document. It
requires the archived baseline and desired Document to match in position,
section, title, caption, display settings, comments, and all other data except
body content and `modifiedAt`. The current body must still match the archived
baseline. A body already saved on the server is a no-op; other current body
text is a conflict. Synced Documents, pending sync prompts, and changed body
content with mentions are excluded. The panel allows a matching target-local
`item.patch` flight for Document data. It never sends that archived request.

All restore types check the current account, active board, edit access, Trash
state, and current server content. The authenticated board read must match the
coordinator revision; a mismatch stops the check without changing item state.
The coordinator must have no pending local work. Existing Note restore copies
only the rich body into the fresh current item. New Note restore appends the
complete archived Note to the fresh current item list. To-do restore changes
only the selected task's `content` field and preserves current task metadata.
Document restore changes only `content` and `modifiedAt` on the fresh current
Document. All use a new normal save and preserve other current items.

The restore never sends the archived flight, mutation ID, revisions, history,
or access metadata. It uses the normal coordinator save path with a new
mutation. Before applying, it fetches the board again. If the server revision
does not match the coordinator revision, the restore stops without changing
items. If both match but the revision is newer than the preview, the panel
refreshes the comparison and requires another review. A write that races after
that read is protected by the server's board and item revision checks; the
coordinator keeps a rejected edit as a conflict. The archive is not
deleted after restore. Inspection text may already be on the server, and a
board may now be inaccessible. Use the downloaded archive for a complete copy.

`protocolVersion` is a top-level field in this same v4 recovery envelope. The
client reads `/api/config` once before its first write and sends
the exact shared protocol header on each owner or shared operation post. The
server returns `426` for a missing or different header before it reads the
request JSON or applies a write. The protocol gate is on.

On a mismatch, the coordinator keeps the in-flight body for recovery and blocks
blind retry. Reload keeps the recovery data. A protocol-33 recovery envelope is
accepted by protocol 34 after current validation. Other mismatched or
missing protocol versions remain available for raw export; they are not
converted and cannot be retried. After reload, exact-flight retry is available
only when the recovery version matches the confirmed server version or passes
this explicit predecessor rule. Unknown recovery requires explicit discard
before a fresh load. The client does not convert it automatically. Bump the
protocol version when operation, item-data, or recovery interpretation is
incompatible. Internal service calls are trusted and are outside the HTTP gate.

On startup, the client clears only persisted undo and redo history when the v4
recovery envelope is clean and saved. It must have no in-flight request, no
board whose baseline differs from its desired items, a `saved` status, an empty
error, and no conflict or protocol block. The client writes the same envelope
back with empty `past` and `future` arrays. It preserves boards and all other
recovery fields. Dirty work, exact-flight requests, conflicts, protocol blocks,
invalid recovery data, and unreadable storage keep their history and recovery
data. This local reset does not delete server-side history or change saved
boards. The check runs once per actor during one document lifetime. An
authentication or session remount in the same page does not run it again. A
full page reload starts a new document lifetime.

To-do tasks persist as `{id, content, completed, depth}` with optional `due`.
`due` is either `{date: "YYYY-MM-DD"}` for a calendar day or
`{at: "YYYY-MM-DDTHH:mm:ss.sssZ"}` for one absolute instant. Validation checks
real calendar dates and exact canonical UTC timestamps. Date-only values do
not shift with timezone. Timed values display in the viewer's local timezone.
Creation rejects local times in daylight-saving gaps and uses the earlier
instant for a repeated fall-back time. Labels and status are derived; the
database stores no second timestamp or label. Moves and clones preserve the
due value. Imports use the shared task normalizer. Due dates are not indexed as
task text. Tasks can store an optional `assigneeIds` array of up to 20 distinct
user IDs. The server changes assignments only through `task.assign` and checks
that every assignee has active access to the board. Clones clear assignments;
cross-board moves remove assignees without destination access. Public board
payloads omit the field. This uses existing task JSON and does not need a
database migration. The board owner receives reminders in the inbox.
The server updates pending reminders when a save changes reminder content
or when a board becomes inactive or active again. This includes tasks in
columns, cards moved between boards, and boards restored from trash.

`content` is a single-paragraph rich-text document with supported marks and
hard breaks. The server converts plain `text` authoring input to `content` once
and rejects a task that contains both fields. Task IDs must be unique within
the list, and indent depth cannot jump by more than one level. The editor and
static task display share the model in `src/shared/domain/todoContent.ts`.
Search projection version 6 indexes text from this document. Recovery keeps
the exact operation body. It does not convert older plaintext task records;
invalid recovery data is rejected. There is no automatic database migration
for task content.

Settings export and import operate on one board. They do not include attachment
bytes, account records, other boards, sessions, invitations, members, or pending
operations.
Board backups do not copy child-board contents. Use database backup for the
whole service.

## Recovery of an unsent comment

The manual recovery archive panel can turn one archived `comment.post`
operation into a local reply draft. It accepts the operation only when the
archive has one comment post, the current account and board match, and the
thread still matches the captured thread state. It does not replay the saved
operation or send a message. The reply draft keeps the archived message ID and
an archive source marker. The archive stays available.

The panel leaves an existing reply draft unchanged. The user must open the
thread and continue the new draft, then use the normal Send control. A fresh
message-ID collision is checked before Send. If another accepted message uses
the ID after that check, the server rejects the duplicate and the draft stays
available. No duplicate message is sent under a new ID.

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

## Back up and restore a non-Compose server

This procedure is for installations that do not use Docker Compose. For a
Compose installation, use the [container backup and restore procedure](container-deployment.md).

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
The defaults and parser are in `src/shared/config/ports.ts`. Vite uses a strict
port and proxies API and WebSocket traffic to the backend.
