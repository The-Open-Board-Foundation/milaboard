# Persistence

Milaboard stores accounts, sessions, boards, sharing records, operation
results, attachment metadata, grouped board notification state, per-user board
notification preferences, scheduled and delivered task reminders, mention
notifications, reusable editor links, Quick Notes,
profile-photo bytes, synced-note groups, public-link password sessions, per-link
file download-link settings, and per-Board published feedback settings in
SQLite. The current workspace schema is version 33, with search
projection 16 and board-operation protocol 47. Notes and Links can use catalog
labels. The search projection rebuilds on startup for Note label filters. This
change does not need a SQLite migration. Comment messages and board items
support up to 20 emoji groups and 200 actor-to-emoji entries per message or
item. The server derives each actor from the authenticated session. Reactions
use the existing board-item JSON and
do not need a database migration. Lines can reference cards in canvas columns and store fixed local anchors for their endpoints. Ratio anchors scale with the card size; offset anchors keep a fixed local distance from the card's top or left edge. Older clients must not rewrite these connections. Todo data stores the optional `deleteTasksDismissed` boolean used to persist the completed-task suggestion dismissal. Tasks can store optional `showAssignments` and `showDueDate` fields. Protocol 28 validates assignment visibility and its atomic clearing operation; protocol 29 validates due-date visibility; protocol 30 validates server-checked task assignment copying; protocol 31 validates atomic full-row task cuts; protocol 32 binds copied task assignment metadata to its source content snapshot; protocol 33 restores cut-row assignments from the actor-scoped saved inverse; protocol 34 adds revision-checked attached-thread deletion; protocol 35 validates and persists ordinary duplicate sync-prompt state in note item data. These features use existing item JSON and need no SQLite migration. The schema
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
[`upgrade-document-types.js`](../scripts/upgrade-document-types.ts), the
[`public-links upgrade`](public-links-design.md#schema-upgrade),
[`board-notification-preferences-upgrade.md`](board-notification-preferences-upgrade.md),
[`public-link-password-upgrade.md`](public-link-password-upgrade.md),
[`upgrade-color-search-documents.js`](../scripts/upgrade-color-search-documents.ts),
[`upgrade-label-catalog.js`](../scripts/upgrade-label-catalog.ts), and
[`upgrade-document-search-documents.js`](../scripts/upgrade-document-search-documents.ts), and
[`upgrade-board-backgrounds.js`](../scripts/upgrade-board-backgrounds.ts), then
[`upgrade-draw-search-documents.js`](../scripts/upgrade-draw-search-documents.ts), then
[`upgrade-line-search-documents.js`](../scripts/upgrade-line-search-documents.ts).
All schemas below 31 also need the
[`upgrade-board-templates.js`](../scripts/upgrade-board-templates.ts).
All schemas below 32 also need the
[`upgrade-board-default-color-palettes.js`](../scripts/upgrade-board-default-color-palettes.ts).
All schemas below 33 also need the
[`published feedback setting upgrade`](published-feedback-setting.md#schema-upgrade)
after the schema 32 board-palette upgrade.
All schemas below 22 also need the line search upgrade. All schemas below 23
also need the task-reminder upgrade in
[`task-reminders-upgrade.md`](task-reminders-upgrade.md). All schemas below 24
also need the mention-notification upgrade in
[`mention-notifications-upgrade.md`](mention-notifications-upgrade.md), after
the task-reminder upgrade. All schemas below 25 also need the
[`editor-link upgrade`](editor-links-design.md#schema-upgrade), after the
mention-notification upgrade. All schemas below 26 also need the
[`upgrade-public-link-downloads.js`](../scripts/upgrade-public-link-downloads.ts)
upgrade after the editor-link upgrade. Schema 24 needs both upgrades, in that
order. Schema 25 needs only the public-link-downloads upgrade.
Schema 16 needs the Color search, label-catalog, Document search, board
background, and sketch search upgrades.
Schema 17 needs the label-catalog, Document search, board background, and sketch search upgrades.
Schema 18 needs the Document search, board background, and sketch search upgrades. Schema 19
needs the board background and sketch search upgrades. Schema 20 needs the sketch search upgrade.
The Document, sketch, and line search scripts change only the derived
`search_documents` table constraint. It preserves existing rows and triggers;
the next service start rebuilds the search projection. Do not treat an old
deployment version as current without checking that database directly.
Keep the pre-upgrade code with the verified database and file backup. For a
rollback, use code and database versions that are compatible. This build
requires schema 33 and board-operation protocol 47. Do not restore old data
after the new service has accepted writes. Current deployment details are in
the codebase sweep.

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

An isolated browser check confirmed that a storage write failure blocks both
request types before send, and that a retry after storage returns uses the same
mutation ID. Isolated parser checks covered top-level and nested task deletion,
the generated empty fallback task, attached-thread scope, missing or mismatched
template source data, changed access state, and older unmarked recovery data.

On 2026-11-08, a full-app check used a temporary database, one synthetic owner,
and a top-level To-do with one completed task and no attached comments. The
browser injected a failure into writes to the coordinator's version-4
session-storage key, then used the task Delete control. The app showed the
storage warning and Retry control. No deletion request was sent, and the
server still had the completed task. After storage writes were restored, Retry
sent one operation request with the same mutation ID as the failed in-memory
flight. The request replaced the deleted final task with a fresh empty task.
The server retained that result after page reload.

A separate full-app check applied a custom template with a Note to an empty
destination while writes to the coordinator's version-4 session-storage key
failed. The app captured the complete `board.applyTemplate` flight, showed the
storage warning, and sent no apply request. After storage writes were restored,
Retry sent exactly one apply request with the same mutation ID. The destination
GET showed the copied Note at revision 2 before and after page reload. Reload
while storage remained blocked was not tested. The temporary app and database
were removed after the check.

The durable storage gate also covers board background changes, item reactions,
task assignment and cut operations, Note sync, and six clone operations:
`boards.clone`, `comments.clone`, `labels.clone`, `mentions.clone`,
`tasks.cloneAssignments`, and `tasks.pasteCutAssignments`. It also covers
comment operations, table paste, label creation and assignment, board template
changes, and Note or Column conversion.

An isolated coordinator-hook check injected a session-storage write failure
while preparing Note sync and clone requests. It observed no POST for either
request. After storage writes were restored, retry used the original mutation
ID. The mocked transport then returned HTTP 503, so this check did not verify
that the server accepted either request or saved the result. It did not test
these commands in the full app or test reload while storage remained blocked.

On 2026-11-08, a full-app Note sync check used two synthetic Notes seeded in a
temporary database. After moving the second Note away, Duplicate and the
confirmation prompt created a pending sync flight. Injected failure on writes
to the recovery key blocked the sync POST. After storage writes were restored,
Retry sent one `note.sync` request with the flight's original mutation ID. The
server accepted it. After reload, API readback showed three items; the source
and its synced duplicate shared one sync group at revision 1 and retained the
synthetic source text. This check covers Duplicate with the sync prompt. It
does not verify the separate Create Synced Copy action. It did not reload while
storage remained blocked. The storage failure was injected, not a real quota
condition.

A full-app `boards.clone` check used a synthetic Board card whose child Board
contained one synthetic Note. With recovery-key writes blocked before using
Duplicate, the app captured the complete clone flight and sent no operations
POST. It did send one `clone-manifest` POST; that endpoint returns a source
manifest and revision map and did not copy board data. API readback showed no
duplicate before retry. After storage writes were restored, Retry sent exactly
one operations POST with the same mutation ID. The server created one copied
Board card and its child Note. After page reload, API readback of the copied
child Board still showed the same Note content. An earlier attempt had the
storage fault disabled and created a separate copy in the temporary database.
The corrected check used a distinct source Board. Both temporary databases
were removed after their checks. The storage failure was injected, not a real
quota condition. Reload while storage remained blocked was not tested.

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

Before IndexedDB archive support, an isolated Chromium check on 2026-11-08 used a fresh database, one synthetic
owner, and one board with a saved baseline Note. The check blocked writes to
the v4 session-storage key before editing the Note, then returned a synthetic
503 for the `item.patch` request. The workspace showed the storage warning and
save error. The recovery Download action remained available; its JSON contained
both the baseline and updated Note text. The v4 key stayed at its earlier
saved value, with no flight or updated text. The database still contained the
baseline Note only.

A separate concurrent-edit check used an isolated database, an owner, and an
invited editor in separate Chromium contexts. Both opened the same saved Note.
The editor's delayed `item.patch` used board base revision 2 and expected item
revision 1. The owner saved first, which advanced the board to revision 3. The
delayed shared-operation request returned HTTP 409 with
`The board has changed. Download your work, then reload the saved boards.` The
server kept the owner's content. The editor showed the conflict banner and
kept its draft. Before and after reloading that same editor tab, the
actor-scoped `milaboard.operations.v4:<editor home board ID>` key contained a
version-4, protocol-35 envelope with status `conflict`. Its baseline held the
previous Note text, its desired snapshot held `EDITOR UNSAVED RECOVERY DRAFT`,
and its edit flight remained present with base revision 2 and one operation.
The Download action produced `milaboard-unsaved-work.json` (8,573 bytes) with
the same draft and flight. The conflict banner and draft remained visible after
the same-tab reload. Session storage is scoped to a browser tab; a fresh
context does not share this recovery envelope. A fresh-context reload only
checks the server-saved content, so it does not show whether the original
editor's recovery survives its own reload.

`protocolVersion` is a top-level field in this same v4 recovery envelope. The
client reads `/api/config` once before its first write and sends
the exact shared protocol header on each owner or shared operation post. The
server returns `426` for a missing or different header before it reads the
request JSON or applies a write. The protocol gate is deployed; selected
verification is in the codebase sweep.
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
database migration. Reminders still go to the board owner. Reminders to task assignees are not supported.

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

This recovery path has passed scoped lint and type checking. A local Chromium
run used an API-seeded thread and a synthetic failed-flight archive. The app
previewed and staged the reply with no operation request. The user then sent
it through the normal composer; the server returned HTTP 200, and the message
was present after reload. A second check found the exact message already on
the thread and offered no draft. In a separate run, an existing reply draft
remained unchanged when staging was attempted. An accepted original operation
after staging was not sent again after reload. Reusing its message ID with
different content produced a conflict and no draft. These runs used synthetic
archives and did not simulate a real 503 or session-storage failure. Viewer,
revoked, and trashed access were also checked on an isolated shared board. A
viewer saw that the board was not editable; no draft action or operation was
available, and the archive remained listed. After the owner revoked membership,
the shared-board API returned HTTP 404. The app showed no restore action, sent
no operation, and kept the archive listed. The owner then removed the board
from its parent. The API response marked the child board trashed and read-only;
the viewer shared-board API returned HTTP 404, and the app offered no draft
action. This trashed-board browser check did not capture archive-list text.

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
The defaults and parser are in `src/shared/config/ports.js`. Vite uses a strict
port and proxies API and WebSocket traffic to the backend.

## Cross-owner Note copy and retry evidence

The current source sets board-operation protocol 47 in
`src/shared/config/boardProtocol.js`. The coordinator writes that value and its
current flight to the v4 session recovery envelope. For a copied Note, a
pending `labelCloneSources` entry records the source board ID, item ID,
namespace, and owner ID. The copy flight keeps this source record with its
captured destination items and operation body. Recovery can therefore retry
the same mutation with the same source provenance instead of treating the
copied Note as an unrelated new item.

The 2026-11-09 isolated protocol-38 API check recorded in
[`link-labels-parity.md`](link-labels-parity.md#cross-owner-copy-scope) used a
disposable SQLite database, a Viewer, a shared source Board, and an unlabeled
Note. The initial `item.create` plus `labels.clone` request returned 200 at
revision 1. Replaying that exact request after revoking source access returned
the stored result at revision 1 and left one copied item. Reusing its mutation
ID with a changed position returned 409. A new copy request after revocation
returned 403, and reading the shared source returned 404. This establishes
API idempotent retry and denial for a new request after revocation. Browser
reload recovery is covered by the protocol-39 check below.

The server checks source access and the saved source revision inside label
copy validation, before it accepts the copy. The frontend also loads the
source again while completing the copy manifest, then checks the copied Note's
labels against that saved source. A revoke before this source read blocks
completion. A revoke after the first request commits does not duplicate the
copy when the exact request is replayed.

On 2026-11-09, an isolated Chromium run used protocol 39, disposable owner
and Viewer accounts, and a fresh SQLite database. The browser used the
`dist` build timestamped 17:12. The shared source Board held one labeled Note.
The Viewer copied it from `/shared/{boardId}` with Ctrl+C and pasted it into
Home with Ctrl+V. A route interceptor forwarded the first
Home operations POST to the server. The server returned 200, then the
interceptor aborted the browser response to model a lost response after commit.
A fresh Home GET returned 200 with one copied Note and its source label ID.

Before reload, the v4 session envelope recorded protocol 39 and an error flight.
It retained the mutation ID, exact operation body (`item.create`, `labels.clone`,
and `item.reorder`), and the source provenance under the destination Board's
`labelCloneSources` map. The provenance named the shared source Board, source
Note, `shared` namespace, and source owner ID. Reloading the same browser tab
replayed the request. The retry used the same mutation ID and identical JSON
body. The server returned 200, and recovery state changed to `saved` with no
flight. A fresh Home GET still showed exactly one copied Note with its label.
The retry occurred automatically after reload; no Retry button was clicked.

After recovery, the source grant was revoked in the disposable database. The
Viewer's shared Board GET then returned 404. This confirms source access was
removed after the retry. It does not test revocation between the first commit
and retry, a new browser copy attempt after revocation, undo/redo, or native
runtime behavior. The temporary database, file store, browser contexts, and
server processes were removed after the checks.

## Attached comment detach retry and access checks

On 2026-11-09, protocol-42 API checks used a fresh temporary SQLite database,
two disposable accounts, and a local server. The Owner created a Note with an
attached comment, added a message and a ✅ reaction, then detached the thread
to canvas coordinates `(440, 512)`. The first response body was discarded to
simulate a lost response after commit. A fresh GET showed one standalone
Comment with the same thread and message IDs, content, author data, and
reaction. Replaying the exact request with the same mutation ID returned the
stored revision 5 result. The Comment still appeared once after retry.

A detach request with a stale root item revision returned 409. A separate
child Board was shared with a disposable Editor. The Editor could read it
before revocation. After the grant was revoked, an operation request using the
Editor session returned 403. The Owner's fresh Board read showed the attached
thread still in the Note and the Board revision unchanged.

This check used direct API requests. It confirms commit retry, message and
reaction retention, stale revision rejection, and access revalidation at the
server. It does not verify browser session recovery or pointer drag behavior.
The temporary database, file store, and server process were removed after the
check.

## Unsorted attached comment detach verification

On 2026-11-09, a protocol-43 API check used a fresh temporary SQLite database,
one Owner, one Viewer, one Editor, and a local server on port 4197. The Owner
created a child Board, a Note, and three Unsorted anchor Notes through the API.
The attached comment threads and their messages were seeded directly in this
temporary database. One thread had a message with a 👍 reaction.

The Owner detached that thread to Unsorted before the second anchor. The
request returned HTTP 200 at revision 4. A fresh Board read showed the Unsorted
order `AnchorA43`, `ThreadUnsorted43`, `AnchorB43`. The Note remained on canvas
with its other threads. The standalone Comment kept the same thread ID, message
ID, content, author fields, and reaction. It had section `unsorted` and
coordinates `(0, 0)`.

Replaying the exact request with the same mutation ID returned HTTP 200 at the
same revision. Reusing that mutation ID with a different anchor returned HTTP
409. An anchor that had moved to canvas and a missing anchor each returned HTTP
409. The Viewer received HTTP 403. The Editor first had access, then the Owner
revoked that grant; the Editor's later detach request returned HTTP 403.

An API undo returned HTTP 200 and restored the thread to the Note. A new detach
request with a new mutation ID returned HTTP 200 and restored the same Unsorted
order. This checks server undo and operation replay. It does not check the
browser Undo and Redo controls. A canvas detach request with the older command
shape, no `section` and finite `x` and `y`, returned HTTP 200 and saved the
Comment on canvas at `(432, 560)` with its message and reaction.

The check used direct API requests after directly seeding the attached-thread
fixture in the disposable database. It verifies server validation,
permissions, insertion order, retry, undo, and message/reaction retention. It
does not verify pointer hit testing, hover feedback, or browser recovery. A
separate browser check verifies the open-panel append drop in
[`comment detach parity`](comment-detach-parity.md#isolated-browser-unsorted-drop-order-reload-and-canvas-regression).
The temporary database, file store, and server process were removed.

## Unsorted detach lost-response recovery

On 2026-11-09, a fresh protocol-43 Chromium fixture used a temporary database,
one Owner, one canvas Note, one Unsorted anchor, and one attached thread with a
message and 👍 reaction. The Owner opened Unsorted and dragged the pin below
the anchor. The request contained one `comment.thread.detach` operation with
the Note ID, thread ID, `section: "unsorted"`, and `beforeItemId: null`.

The route forwarded the first request to the server. The server returned HTTP
200 at revision 1 and stored the Comment after the anchor. The route then
returned a synthetic HTTP 502 to Chromium. Before reload, the operation
coordinator stored the exact request flight with status `error`. Its automatic
retry was intercepted and aborted before it reached the server.

Reloading the same tab sent the same request body with the same mutation ID.
The server returned HTTP 200 with the original revision 1 result. The recovery
envelope changed to `saved` and cleared the flight. A fresh Board read showed
one standalone Comment after the anchor, with the original thread and message
IDs, text, and 👍 reaction. The source Note had no attached thread. The saved
state remained after reload, with no duplicate Comment.

This verifies a lost response after commit, the pending recovery flight, an
exact replay triggered by reload, and no duplicate Unsorted Comment. It does
not cover source-access revocation during recovery, undo and redo, another
browser tab, or native runtime behavior. The synthetic 502 was injected after
the real server response; the follow-up automatic retry was aborted before
reaching the server. The temporary database, file storage, browser profile,
and server process were removed.
