# Architecture

Milaboard uses a Bun HTTP and WebSocket server, a React client, and SQLite.
Pure shared rules live under `src/shared/domain`. They do not import React,
browser APIs, Bun, HTTP, or SQLite.

## Code boundaries

- `src/backend/server.js` connects HTTP routes to backend services.
- `src/backend/auth/session.service.js` owns session hashing, creation, lookup,
 expiry, and the active-session predicate used by HTTP and realtime.
- Backend services apply account, board, trash, sharing, and operation rules.
 Repositories own database queries.
- `src/frontend/App.jsx` owns the public authentication shell and routes.
- `AuthenticatedWorkspace` loads board state, workspace providers, and hooks
 after sign-in. Its actor key is the stable `homeBoardId`.
- `src/frontend/hooks/useOperationCoordinator.js` owns board saves, revisions,
 retry, undo, and browser recovery state.
- `src/shared/domain` contains item, settings, validation, and board rules.
- `src/shared/config/ports.js` contains the development port defaults used by
 Bun and Vite.

## Authentication shell and workspace loading

The public shell loads authentication pages first. After sign-in, it loads
`AuthenticatedWorkspace` lazily. `LoginPage` retains owner, shared-board,
file, settings, and invite destinations through the routes helper. Lazy page
import failures use a shared explicit reload fallback. This keeps workspace
and note-editor code out of the signed-out page. Public bundle measurements do
not describe the total signed-in bundle.

Rich notes use one shared ProseMirror JSON model. `src/shared/domain/noteContent.js`
owns note creation, plaintext extraction, strict node and mark validation, safe
links, and the named color palettes. New writes store `data.content` only.
`data.text` is accepted at import and write boundaries and is converted to a
document; readers can still display older plaintext records. The schema limits
node types, attributes, depth, node count, and encoded size. No HTML or arbitrary
CSS is stored in note documents. The editor extensions, toolbar, and read-only
renderer live under `src/frontend/features/notes`.

To-do tasks use one shared rich-text model in
`src/shared/domain/todoContent.js`. Each task stores `{id, content, completed,
depth}`, with optional `due`, `assigneeIds`, `showAssignments`, and
`showDueDate`. Missing `showAssignments` means visible when assignees exist and
hidden when none exist. Missing `showDueDate` means visible when a due value
exists and hidden when none exists.
A due value is either `{date: "YYYY-MM-DD"}`
or `{at: "YYYY-MM-DDTHH:mm:ss.sssZ"}`. Validation checks the real calendar
date or exact UTC instant. A date-only value keeps the same calendar day in
every timezone. A timed value is one absolute instant, shown in each viewer's
local timezone. Local times that fall in a daylight-saving gap are rejected;
a repeated fall-back time uses the earlier instant. Labels and status are
derived from the due value and clock; they are not stored as a second time
source. Moves, clones, imports, and recovery keep the due value. Assignments
use `task.assign`, which checks active board access on the server. Generic
item patches cannot change assignments or visibility, clones clear assignments,
and cross-board moves retain only assignees with destination access. Toggling
visibility clears only that task's assignees in the same operation. Reminders still go to the
board owner. Due dates are not included in indexed task text. The current workspace uses schema 26 and
search projection version 15. Schema 7 databases require sequential offline
upgrades in [column-container-upgrade.md](column-container-upgrade.md), then
[the notification upgrade](board-notifications-upgrade.md) and
[the Quick Notes upgrade](quick-notes-upgrade.md), then
[the profile-photo upgrade](profile-photos-upgrade.md), then synced notes,
document types, public links, board-notification preferences, public-link
passwords, editor links, and public-link download settings. See
[Persistence](persistence.md#database-setup-and-limits) for the full sequence.
The server does not migrate them at startup. Reminder delivery to
assignees is not supported.

TODO items can also store optional `data.color` as `null` or a six-digit hex
color. Shared validation owns this rule. The sidebar picker and list controls
use a transient board-scoped callback registry; the callback is not stored in
board data. The list color appears as a narrow top bar in the static viewer.
This uses the existing item JSON and does not change the database schema.

Notes can store optional `data.backgroundColor` and `data.color`. The
background accepts a six-digit hex color, transparent, or null; the text color
accepts a six-digit hex color or null. Explicit rich-text mark colors remain
unchanged. One shared item-presentation registry and picker serve notes and
task lists. The note registry is transient, and `NoteCard` renders in canvas,
columns, and Unsorted. These fields use existing item JSON; they add no schema
or protocol change.

Bulk color uses `useBulkItemColorTarget` and the canonical item list plus the
current selection. It updates selected supported items in one functional state
update; stale board, actor, read-only, and nested-item contexts block actions.
`areItemColorsEqual` detects no-op color changes and preserves existing
item identity, so a repeated choice does not write a revision.

Canvas and Unsorted use one canonical item list and one selected-ID set.
Section adapters provide each view without creating a second item store.
Duplicate, copy, cut, delete, drag, and section transfer update the full list
through the coordinator. Arrow cleanup uses section-aware rules. Same-board
section moves and cross-board cuts are single undoable operations.

Paste Styles uses a separate `style` snapshot in the existing clipboard
packet. `src/shared/domain/itemStyle.js` validates and maps only note and
to-do colors. Note-to-note copies background and accent; note-to-to-do uses
the note background when it is a hex color, otherwise its accent. To-do-to-note
sets the background only when the source has a color. To-do-to-to-do copies
the accent, including clearing it. The action changes only selected target
style fields in one guarded update to the canonical item list. Nested cards and
Unsorted items use the same path. A no-op keeps item identity and does not
write a revision. Text, geometry, locks, and other item data stay unchanged.
Other item types and broad font, icon, or stroke styling are not supported.
Paste Styles adds no schema or operation-protocol change.

`content` is a one-paragraph ProseMirror document with supported text marks
and hard breaks. Plain `text` is accepted as authoring input and is normalized
once to `content`; writes reject both fields together. Shared validation
enforces unique task IDs and bounded indentation. `TodoCard` uses the editor,
while canvas, columns, and Unsorted use the shared static renderer. Search
reads task text from the rich document. Recovery stores the exact operation
body. It does not convert old task shapes and rejects invalid recovery data.

Composition files connect features. They should not own domain algorithms.
HTTP routes and WebSocket subscriptions use the same session service.
Sensitive requests recheck the active session so logout, credential changes,
and account deletion take effect during a request.

## Board identity and access

The current database uses one canonical board ID across owner and shared
routes. Owner and shared routes still apply different access rules. A board
card uses the ID of its child board. Nested item IDs share the owner's global
item identity space.

Home is a semantic route shortcut. The owner and `home` board kind identify
its canonical board record. Unsorted is not a board kind or a global board.
Each board item has a `section`: `canvas` or `unsorted`. Missing sections read
as `canvas`; new items receive that section. The client derives both views
from one canonical item list and applies section changes with functional
updates. Other sections remain in the same list. A section does not change
board identity or access rules. Items nested inside a column do not keep a
top-level section, and arrows cannot connect across sections.

## Board changes

The client sends revision-checked operations. The server validates the final
board graph and stores each accepted batch in one SQLite transaction.
Cross-board moves are atomic. The server stores mutation results so an exact
retry can receive the original acknowledgement. Undo and redo use the same
operation path and current revision checks.
Active cross-board cuts and moves require the owner role. Editors can still
edit items on the same board and restore trashed items to boards they can edit.

The backend also accepts an additive `mutation.undoGroup` operation. It must
be the only operation in its request and has the shape
`{type, targetBoardId, targetMutationIds}`. The target list contains 2–32
unique mutation IDs, newest first. All targets must belong to the same actor,
root board, operation namespace, and current operation epoch. Each follow-up
after the oldest origin mutation must contain only root-item position changes:
legacy `x`/`y` patches or additive `item.translate` operations. The server
checks access, revisions, and retained history for every target. It rejects a
group if the root revision chain has an intervening edit. The group request ID
cannot be reused with a different target list. Each stored result and inverse
must fit within the 32 MiB operation-record limit.

`item.translate` has the exact shape
`{type, boardId, itemId, expectedItemRevision, dx, dy}`. The delta values must
be finite and at least one must be nonzero. The target must be an unlocked
canvas item. For an arrow, both endpoints must be free and finite. Translation
moves the wrapper and both endpoints by the delta. It keeps curve offset and
other arrow data unchanged. This operation uses the normal revision and undo
path. A saved grouped position follow-up can include this operation alongside
legacy `x`/`y` patches. It cannot include other data changes. Old servers reject
the unknown operation without applying the request; no protocol or schema
bump was made.

Undo restores the oldest target's inverse against the newest target's expected
root revision. It uses the normal revision-checked operation path, so the
accepted Undo creates the normal Redo record. The origin mutation may affect
more than one board; its inverse retains those board references and checks
access, revisions, and history for each affected board. Quick Note transfers
carry account-source effects, so they are rejected as grouped targets and form
a grouping boundary. The HTTP protocol version and
database schema do not change. An older server rejects the unknown operation
without applying a partial write.

The coordinator exposes `capturePositionFollowup(rootId)` and
`savePositionFollowup(capture, positions, { isCurrent })`. It accepts
position-only follow-ups for an eligible latest ordinary edit on the same root
board. Each follow-up must contain finite `x` and `y` values for root items.
For a free arrow, callers pass wrapper `x`/`y` equal to its old wrapper origin
plus the geometry delta. The values are not the arrow endpoint target. The
coordinator emits `item.translate` for arrows and keeps ordinary item position
patches unchanged. Recovery replays each allowed operation from the saved
baseline and checks the full captured item list. It also keeps valid older
arrow `x`/`y` patch flights recoverable.
The coordinator rechecks freshness, view access, lock state, and section before
saving, and records the source association before sending the request. Undo
history keeps the oldest origin's board revisions for history-floor pruning.
Recovery validates the grouped request. Quick Note transfers and Undo/Redo
operations are grouping boundaries. `usePreventOverlap` now
uses measured top-level canvas geometry when the user enables the overlap
preference. It applies each eligible move immediately, including during an
ordinary save. If desired items still match the sent capture plus prior
automatic positions, it records a deferred position marker without changing
the sent request. A later ordinary edit freezes that marker. Subsequent
automatic moves join the newer pending edits. After the source save is
accepted, an eligible marker is materialized as a position-only follow-up
before newer edits are saved.

HTTP board-operation writes use the shared protocol version in
`src/shared/config/boardProtocol.js`. `/api/config` advertises the version.
Authenticated owner and shared operation posts must send the exact version
header; a mismatch returns `426` before the server reads the JSON body or
applies a write. Internal service calls are trusted and do not use this HTTP
gate. Bump the shared version when operation, item-data, or recovery
interpretation becomes incompatible.

The coordinator keeps a confirmed baseline and current desired state for each
loaded board. It serializes writes, retains an in-flight request for exact
retry, and keeps undo history. Browser recovery uses version 4 in
`sessionStorage`. Version-2 and version-3 recovery keys are detected but not
validated, imported, or replayed. If either key has data, editing is blocked
until the user downloads or discards that version's data. The app handles one
legacy key at a time and removes only the selected key. It preserves any other
legacy key and the version-4 key for later handling. Invalid current data
remains available for download and blocks edits. A storage quota warning does
not block valid server saves. `protocolVersion` is a top-level field in the
same v4 recovery envelope. The coordinator checks server configuration once
before its first write and sends the protocol header on each operation post. A
mismatch keeps the in-flight operation for recovery and blocks blind retry.
Reload keeps the recovery data. Protocol-33 recovery is accepted by protocol 34
after current validation. Other envelopes with a missing or different
`protocolVersion` stay available as raw export, are not converted, and cannot be
retried. After reload, exact-flight retry is available only when the recovery
version matches the confirmed server version or passes this explicit
predecessor rule. Unknown recovery requires explicit discard before a fresh
load. The client does not convert it automatically.

On startup, the coordinator clears persisted `past` and `future` only when the
recovery envelope has no flight, every board has matching baseline and desired
items, status is `saved`, the saved error is empty, and there is no conflict or
protocol block. It preserves boards and every other recovery field. Dirty or
blocked recovery keeps both history arrays. This reset changes local undo and
redo history only. It does not delete server history or modify saved boards.
The check runs once per actor during one document lifetime, so an
authentication or session remount in the same page does not run it again. A
full page reload starts a new document lifetime.

Generic editor-draft recovery checks a parsed record's actor before schema
validity. It hides any record that names another actor, even when its schema is
invalid. The panel does not offer raw download or discard for that record.
Discard checks the actor before it removes a saved value.

### Pointer interaction rollback

An active drag keeps a rollback descriptor tied to its board, actor, and
interaction token. If write access is removed or the view changes, the
coordinator restores only that interaction's provisional changes. It does not
send a write or update the newly loaded board. The rollback also removes
Alt-drag clones created during the interaction.

A full-page navigation during a held top-level card drag runs the normal
rollback path on `pagehide`.

## Column collapse

`column.data.collapsed` is an optional boolean saved with the column. Shared
validation rejects other values. Editor toggles use the normal board operation
path, so collapse state follows save, reload, undo, delete/restore, and clone.
The expanded cards remain in the saved column data while the column is
collapsed.

Viewer overrides are local presentation state, scoped by actor, route
namespace, and board ID. They are removed when that scope changes, the column
is removed, or its saved collapse value changes. Unrelated column edits do not
remove them. Search can locally reveal a matching nested card without a board
write.

The measured column bounds follow its rendered state. A collapsed column is
about 80 pixels high. These bounds feed culling, arrows, viewport fitting,
pointer hit tests, and drop targeting. A collapsed header can accept a drop
without opening the column.

## Workspace search

Search uses a derived SQLite projection. `search_documents` stores one row per
searchable top-level or nested item, including its board, container, section,
bounded label, display text, and NFKC/lowercase search text. FTS5 with the
trigram tokenizer indexes that text. Database triggers keep the FTS table in
step with projection inserts, updates, and deletes. Accepted board operations
refresh the affected board's documents in the operation transaction. Startup
rebuilds the projection when its stored projection version changes.

`src/backend/search/search.service.js` checks the caller's current board
access before it returns results. It returns board metadata and up to five
short snippets per board, not full board payloads. The frontend adds a local,
actor-scoped overlay for unsaved items on the active board. The overlay is not
sent to the server. Search reads do not update board data or revisions.

## SQLite storage

The current workspace schema version is 26. `board_items_v2.section` stores
each item's section and defaults to `canvas`. Schema 6 adds `table` to the
allowed search-document types. Schema 17 adds `color` to the derived search
documents. The current build uses schema 26, projection 15,
and protocol 34. Protocol 12 adds the optional Auto-cell text marker for localized
numeric input. Schema 8 adds container mode for reversible column conversion.
Schema 9 adds grouped per-recipient board change alerts. Schema 10 adds private
account-scoped Quick Notes. Each note stores validated rich-text content; the
first supported content type is `note`. Notes are separate from board items.
Schema 11 adds private account-scoped profile photo bytes in
`user_profile_photos`. Schema 14 adds owner-controlled public links. Schema
15 adds per-user, per-board notification preferences. Missing preference
rows mean notifications remain enabled. Schema 16 adds Argon2id hashes for
optional public-link passwords and short-lived hashed unlock sessions. Schema
26 adds a per-public-link setting for visible file download links. It defaults
to enabled for existing links and does not restrict direct file requests.
Photo writes use revision checks. The server does not
resize or transform uploaded photo bytes and does not provide a native mobile
application.
Schema 7 adds retired
IDs and a per-board history floor for permanent Trash deletion. Startup
creates a schema atomically only at an empty database path. It rejects an older
or incomplete non-empty database and does not migrate at startup. Existing
schema 7 databases use the sequential stopped-service procedure in
[`column-container-upgrade.md`](column-container-upgrade.md), followed by
[`board-notifications-upgrade.md`](board-notifications-upgrade.md) and
[`quick-notes-upgrade.md`](quick-notes-upgrade.md) and
[`profile-photos-upgrade.md`](profile-photos-upgrade.md); schema 8 uses the
latter three in order, schema 9 uses Quick Notes and profile photos, and
schema 10 uses only profile photos. The schema and startup checks
are in `src/backend/database/schema.js` and
`src/backend/database/connection.js`.

The `entity_ids` table reserves canonical board and item IDs globally across
accounts. Each ID is reserved under its owner and is not reused during that
account's lifetime. Board and item identity is separate from owner or shared
route access.

File bytes are stored under the private path in
`MILABOARD_FILE_STORAGE_PATH`, outside `dist`. The default is a `files`
directory beside the database. `src/backend/files/file-storage.js` streams and
stores bytes under opaque names. `src/backend/files/attachment.service.js`
checks upload quota, current board references, and owner access. SQLite stores
the immutable file metadata and the live board-reference projection. Board
operations update that projection in their transaction. They do not store file
bytes in item JSON. Claimed files stay stored while undo or trash can restore a
reference.

Stable file-preview paths use `/e/:itemId`, so a rename does not change the
link. On a direct load, the client calls authenticated `GET
/api/elements/:itemId` to find the board and container. The response contains
only `itemId`, `boardId`, `containerId`, `section`, and `namespace`. The
resolver uses `attachment_refs_item` to find a candidate, then verifies the
current top-level file item or nested column card and its attachment ID. It
checks current board access before it reads item JSON. It returns 404 for a
missing, stale, malformed, or inaccessible reference. It does not return the
file name, title, owner, or ancestor metadata.

Local authenticated and public file dialogs use a shared raster preview for
PNG, JPEG, GIF, and WebP attachments. The viewer fetches the authorized
attachment route, checks the server-provided MIME metadata against the file
signature, and creates an object URL with an allowlisted raster MIME type. It
aborts stale requests and revokes the URL on close or item change. It does not
embed SVG, HTML, or PDF files. Other files keep the bounded plain-text preview
path.

## Development ports

`PORT` sets the Bun backend port. `MILABOARD_FRONTEND_PORT` sets the Vite port.
Both use `src/shared/config/ports.js`. Vite proxies API and WebSocket requests
to the backend.

### Board references and navigation

`frontend/lib/boardReferences.js` resolves board and shortcut destinations.
The access-filtered `childCounts` map contains existing destinations only;
empty boards have zero counts, while missing boards have no entry. Canvas,
column, Unsorted, and menu actions use the same reference check. New board
cards can enter the navigation save check before their first server response.
Malformed non-object entries in a column's card array do not contribute to
search results or board content counts.

`usePrepareBoardNavigation` commits editors and saves a new destination before
navigation. `useBoardReferenceActions` uses that check for links and new tabs.
Copied links use the shared route, which still requires an authenticated user
with current access. It carries no invitation token. New tabs clear their
opener before asynchronous work. Viewer menus contain read actions only.
`ItemActionNotice` supplies copy feedback and a manual clipboard fallback.
# Link preview security

Generic Link metadata is retrieved through an authenticated, bounded backend
request. It validates DNS and pins the connection address to reduce SSRF risk.
See [Link preview request boundary](link-preview-security.md) for the limits
and remaining scope.
