import { randomUUID } from 'node:crypto';
import { db } from '../database/connection.js';
import { getBoardAccess, getSharedBoardPayload } from './access.service.js';
import { getBoardPayload } from './board.service.js';
import { rewriteItem } from '../database/migration-projection.js';
import { validateBoardItems } from '../validation.js';
import { validateOperationGraph } from './operation-graph.js';
import { publishBoardChanges } from './realtime.js';

const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const invert = map => new Map([...map].map(([a, b]) => [b, a]));
const content = item => ({ id: item.id, type: item.type, x: item.x, y: item.y, data: item.data });
const integer = value => Number.isSafeInteger(value) && value >= 0;
const cards = item => item.type === 'column' && Array.isArray(item.data?.cards) ? item.data.cards : [];
const translate = (item, boards, items) => {
  const row = rewriteItem(item, boards, items);
  return { ...row, data: JSON.parse(row.data) };
};
const translatedChanges = (row, changes, boards, items) => {
  const translated = translate({ ...row, ...changes }, boards, items);
  return Object.fromEntries(['type', 'x', 'y', 'data'].filter(key => Object.prototype.hasOwnProperty.call(changes, key)).map(key => [key, translated[key]]));
};

function requireEditor(actor, stableId) {
  const access = getBoardAccess(actor, stableId);
  if (!access || !['owner', 'editor'].includes(access.role)) fail('You cannot change this board.', 403);
  return access;
}

function resolveRoot(actor, requested, shared = false) {
  if (shared) return requested;
  const home = db.query('SELECT home_board_id FROM users WHERE id = ?').get(actor)?.home_board_id;
  const alias = requested === home ? 'home' : requested;
  const mapped = db.query("SELECT new_id FROM board_id_map WHERE user_id = ? AND legacy_kind = 'board' AND legacy_id = ?").get(actor, alias);
  return mapped?.new_id || requested;
}

function loadContext(actor, root, owner, shared = false) {
  const rows = db.query('SELECT * FROM board_id_map WHERE user_id = ?').all(owner);
  const boardMap = new Map(rows.filter(row => row.legacy_kind === 'board').map(row => [row.legacy_id, row.new_id]));
  const itemMap = new Map(rows.filter(row => row.legacy_kind === 'item').map(row => [row.legacy_id, row.new_id]));
  const backBoards = invert(boardMap);
  const backItems = invert(itemMap);
  const boards = new Map(db.query('SELECT * FROM boards_v2 WHERE owner_user_id = ?').all(owner).map(row => {
    const id = backBoards.get(row.id);
    if (!id) fail('Board identity is missing. Contact the board owner.');
    return [id, { ...row, stableId: row.id, id, parentBoardId: backBoards.get(row.parent_board_id) || null }];
  }));
  const items = new Map([...boards.keys()].map(id => [id, []]));
  for (const row of db.query(`SELECT i.* FROM board_items_v2 i JOIN boards_v2 b ON b.id = i.board_id
    WHERE b.owner_user_id = ? ORDER BY i.position, i.id`).all(owner)) {
    const item = translate(row, backBoards, backItems);
    items.get(item.board_id).push(item);
  }
  return { actor, root, owner, shared, boardMap, itemMap, backBoards, backItems, boards, items,
    before: structuredClone(items), beforeBoards: structuredClone(boards), touched: new Set(), restore: false };
}

function boardAlias(ctx, requested) {
  // Owner operations use the same aliases as the owner GET namespace.
  if (ctx.actor === ctx.owner && !ctx.shared && ctx.boards.has(requested)) return requested;
  const alias = ctx.backBoards.get(requested);
  if (!alias) fail('Board was not found.', 404);
  return alias;
}

function itemAlias(ctx, requested) {
  return ctx.actor === ctx.owner && !ctx.shared ? requested : ctx.backItems.get(requested) || requested;
}

function touch(ctx, alias, body) {
  const board = ctx.boards.get(alias);
  if (!board) fail('Board was not found.', 404);
  const access = requireEditor(ctx.actor, board.stableId);
  if (access.ownerId !== ctx.owner) fail('Moves between different owners are not supported.');
  const expected = board.stableId === ctx.root ? body.baseRevision
    : body.boardRevisions?.[board.stableId] ?? body.boardRevisions?.[alias];
  if (!integer(expected)) fail('An expected revision is required for every board.', 400);
  if (board.revision !== expected) fail('The board has changed. Download your work, then reload the saved boards.');
  ctx.touched.add(alias);
  return board;
}

function originalItem(ctx, alias, id, expected) {
  const item = ctx.before.get(alias)?.find(row => row.id === id);
  if (!item) fail('The item was deleted or moved. Reload the saved boards.');
  if (!integer(expected)) fail('An expected item revision is required.', 400);
  if (item.revision !== expected) fail('The item has changed. Reload the saved boards.');
  return item;
}

function patchItem(item, changes) {
  if (!object(changes) || Object.keys(changes).some(key => !['type', 'x', 'y', 'data'].includes(key))) {
    fail('Invalid item changes.', 400);
  }
  return { ...item, ...structuredClone(changes) };
}

function indexGraph(items) {
  const result = new Map();
  for (const [boardId, rows] of items) for (const row of rows) {
    result.set(row.id, { item: row, boardId, containerId: null, revision: row.revision });
    for (const card of cards(row)) {
      if (!object(card) || typeof card.id !== 'string' || !object(card.data)) fail('Invalid column card.', 400);
      result.set(card.id, { item: card, boardId, containerId: row.id, revision: row.revision });
    }
  }
  return result;
}

// Shared reads redact targets outside the actor's access. Preserve that
// server-side value when an editor changes another field on the shortcut.
function preserveShortcutTarget(previous, next) {
  if (previous?.type === 'shortcut' && next?.type === 'shortcut'
      && typeof previous.data?.targetBoardId === 'string'
      && !next.data?.targetBoardId) {
    next.data = { ...next.data, targetBoardId: previous.data.targetBoardId };
  }
  if (previous?.type === 'column' && next?.type === 'column') {
    const oldCards = new Map(cards(previous).map(card => [card.id, card]));
    next.data = { ...next.data, cards: cards(next).map(card => preserveShortcutTarget(oldCards.get(card.id), card)) };
  }
  return next;
}

function insertAt(rows, item, position) {
  if (position !== undefined && (!integer(position) || position > 5000)) fail('Invalid item position.', 400);
  rows.splice(Math.min(position ?? rows.length, rows.length), 0, item);
}

function applyOperations(ctx, body) {
  const rootAlias = ctx.backBoards.get(ctx.root);
  touch(ctx, rootAlias, body);
  for (const op of body.operations) {
    if (!object(op) || typeof op.type !== 'string') fail('Invalid operation.', 400);
    const alias = op.boardId === undefined ? rootAlias : boardAlias(ctx, op.boardId);
    const board = touch(ctx, alias, body);
    const rows = ctx.items.get(alias);
    const id = itemAlias(ctx, op.itemId);
    const index = rows.findIndex(row => row.id === id);
    if (op.type === 'item.create') {
      if (!object(op.item) || typeof op.item.id !== 'string' || (op.itemId && op.itemId !== op.item.id)) fail('A complete item is required.', 400);
      const incoming = ctx.actor === ctx.owner && !ctx.shared ? structuredClone(op.item) : translate(op.item, ctx.backBoards, ctx.backItems);
      if (rows.some(row => row.id === incoming.id)) fail('Item ID is already in use.');
      insertAt(rows, content(incoming), op.position);
    } else if (op.type === 'item.patch' || op.type === 'nested-card.patch') {
      originalItem(ctx, alias, id, op.expectedItemRevision);
      if (index < 0) fail('Item is missing from this batch.');
      if (op.type === 'item.patch') {
        patchItem(rows[index], op.changes);
        const changes = ctx.shared ? translatedChanges(rows[index], op.changes, ctx.backBoards, ctx.backItems) : op.changes;
        const next = preserveShortcutTarget(rows[index], patchItem(rows[index], changes));
        rows[index] = next;
      } else {
        if (rows[index].type !== 'column') fail('The item is not a column.', 400);
        const cardId = itemAlias(ctx, op.cardId);
        const nested = cards(rows[index]);
        const cardIndex = nested.findIndex(card => card.id === cardId);
        if (cardIndex < 0) fail('The card was deleted.');
        patchItem(nested[cardIndex], op.changes);
        const changes = ctx.shared ? translatedChanges(nested[cardIndex], op.changes, ctx.backBoards, ctx.backItems) : op.changes;
        nested[cardIndex] = preserveShortcutTarget(nested[cardIndex], patchItem(nested[cardIndex], changes));
      }
    } else if (op.type === 'item.delete') {
      originalItem(ctx, alias, id, op.expectedItemRevision);
      if (index < 0) fail('Item is missing from this batch.');
      rows.splice(index, 1);
    } else if (op.type === 'item.move') {
      originalItem(ctx, alias, id, op.expectedItemRevision);
      if (index < 0) fail('Item is missing from this batch.');
      const destination = boardAlias(ctx, op.toBoardId);
      const targetBoard = touch(ctx, destination, body);
      if (targetBoard.revision !== op.expectedDestinationRevision) fail('The destination board has changed.');
      const moved = rows.splice(index, 1)[0];
      if (op.changes) patchItem(moved, op.changes);
      const changes = op.changes && ctx.shared ? translatedChanges(moved, op.changes, ctx.backBoards, ctx.backItems) : op.changes;
      const next = changes ? preserveShortcutTarget(moved, patchItem(moved, changes)) : moved;
      insertAt(ctx.items.get(destination), next, op.position);
    } else if (op.type === 'item.reorder') {
      if (op.expectedBoardRevision !== board.revision || !Array.isArray(op.itemIds)) fail('The board order has changed.');
      const ids = op.itemIds.map(value => itemAlias(ctx, value));
      if (ids.length !== rows.length || new Set(ids).size !== rows.length || ids.some(value => !rows.some(row => row.id === value))) {
        fail('The order must contain every item exactly once.', 400);
      }
      const byId = new Map(rows.map(row => [row.id, row]));
      ctx.items.set(alias, ids.map(value => byId.get(value)));
    } else if (op.type === 'board.metadata') {
      if (op.expectedBoardRevision !== board.revision || typeof op.title !== 'string' || !op.title.trim() || op.title.length > 500) {
        fail('Invalid board title or revision.', 400);
      }
      board.title = op.title;
      const placement = indexGraph(ctx.items).get(alias);
      if (placement) {
        touch(ctx, placement.boardId, body);
        placement.item.data = { ...placement.item.data, label: op.title };
      }
    } else fail(`Unsupported operation: ${op.type}`, 400);
  }
}

function applyUndo(ctx, body) {
  if (body.operations.length !== 1) fail('Undo must be a separate batch.', 400);
  const op = body.operations[0];
  if (op.targetBoardId !== ctx.root || typeof op.targetMutationId !== 'string') fail('Invalid undo target.', 400);
  const stored = db.query('SELECT inverse_json FROM mutation_dedup WHERE actor_user_id = ? AND board_id = ? AND mutation_id = ?')
    .get(ctx.actor, ctx.root, op.targetMutationId);
  if (!stored?.inverse_json) fail('This undo record has expired. Reload the saved boards.', 410);
  const inverse = JSON.parse(stored.inverse_json);
  // The exact board revision guards every field, including deleted/embedded
  // cards and metadata. Even a later change that restores the same value
  // invalidates this inverse. Clients cannot supply replacement snapshots.
  for (const [alias, expected] of Object.entries(inverse.revisions)) {
    const board = touch(ctx, alias, body);
    if (board.revision !== expected) fail('Undo conflicts with a later board change.');
  }
  for (const [alias, items] of Object.entries(inverse.items)) ctx.items.set(alias, structuredClone(items));
  for (const [alias, title] of Object.entries(inverse.titles)) ctx.boards.get(alias).title = title;
  ctx.restore = true;
}

function validateFinal(ctx) {
  for (const rows of ctx.items.values()) {
    const invalid = validateBoardItems(rows);
    if (invalid) fail(invalid, 400);
  }
  const beforeIndex = indexGraph(ctx.before);
  const nextIndex = indexGraph(ctx.items);
  for (const [id, entry] of nextIndex) {
    const previous = beforeIndex.get(id);
    if (!previous && ctx.itemMap.has(id) && !ctx.restore) fail('A deleted item ID cannot be reused.');
    if (previous && previous.boardId !== entry.boardId) {
      if (!ctx.touched.has(previous.boardId) || !ctx.touched.has(entry.boardId)) fail('A move requires both board revisions.');
    }
    if (entry.item.type === 'board' && !ctx.boards.has(id)) {
      if (ctx.itemMap.has(id) && !ctx.restore) fail('A board ID cannot replace an item ID.');
      ctx.boards.set(id, { id, stableId: null, kind: 'board', title: entry.item.data.label || 'Board', parentBoardId: null, revision: 0 });
      ctx.items.set(id, []);
    } else if (entry.item.type !== 'board' && ctx.boards.has(id)) fail('An item cannot use a board ID.');
  }
  // Callers include arrow deletion in the batch. The inverse then restores
  // each arrow together with its endpoint items.
  const graph = validateOperationGraph({ itemsByBoard: ctx.items, boards: ctx.boards });
  // Validate shortcut targets only after the final graph is built. This lets
  // one atomic batch create a board and a shortcut to it, while still
  // rejecting a newly introduced target outside the actor's access. Redacted
  // targets from shared reads are unchanged and remain valid.
  const previousItems = indexGraph(ctx.before);
  const checkShortcut = (item, old) => {
    if (item?.type === 'shortcut') {
      const target = item.data?.targetBoardId;
      const oldTarget = old?.item?.data?.targetBoardId;
      if (typeof target !== 'string' || !target) fail('A shortcut target is required.', 400);
      const stableTarget = ctx.boardMap.get(target) || target;
      const isNewLocalBoard = ctx.boards.has(target) && !ctx.beforeBoards.has(target);
      if (target !== oldTarget && !isNewLocalBoard && !getBoardAccess(ctx.actor, stableTarget)) fail('The shortcut target is not accessible.', 403);
    }
  };
  for (const [id, entry] of nextIndex) checkShortcut(entry.item, previousItems.get(id));
  for (const [id, next] of graph.boards) {
    const previous = ctx.beforeBoards.get(id);
    if (previous && previous.parentBoardId !== next.parentBoardId && ctx.actor !== ctx.owner) {
      fail('Only the owner can move or remove a nested board.', 403);
    }
  }
  ctx.boards = graph.boards;
  return { beforeIndex, nextIndex };
}

function allocateIds(ctx, nextIndex) {
  const allocate = (kind, id, paired) => {
    const map = kind === 'board' ? ctx.boardMap : ctx.itemMap;
    if (map.has(id)) return map.get(id);
    let stable = paired || id;
    if (!paired) while (db.query('SELECT 1 FROM board_id_map WHERE new_id = ?').get(stable)) stable = randomUUID();
    db.query('INSERT INTO board_id_map(user_id,legacy_kind,legacy_id,new_id) VALUES(?,?,?,?)').run(ctx.owner, kind, id, stable);
    map.set(id, stable);
    return stable;
  };
  for (const [id, entry] of nextIndex) {
    if (entry.item.type === 'board') {
      const stable = allocate('board', id, ctx.itemMap.get(id));
      if (ctx.itemMap.has(id) && ctx.itemMap.get(id) !== stable) fail('Board and item identity differ.');
      allocate('item', id, stable);
    } else allocate('item', id, null);
  }
}

function persistContext(ctx, beforeIndex, nextIndex) {
  allocateIds(ctx, nextIndex);
  const changedBoards = new Set(ctx.touched);
  for (const [alias, board] of ctx.boards) {
    const old = ctx.beforeBoards.get(alias);
    const stable = ctx.boardMap.get(alias);
    const parent = board.parentBoardId ? ctx.boardMap.get(board.parentBoardId) : null;
    board.stableId = stable;
    if (!old) {
      db.query("INSERT INTO boards_v2(id,owner_user_id,parent_board_id,kind,title) VALUES(?,?,?,'board',?)")
        .run(stable, ctx.owner, parent, board.title);
      changedBoards.add(alias);
    } else if (old.parentBoardId !== board.parentBoardId || old.title !== board.title) {
      db.query('UPDATE boards_v2 SET parent_board_id=?, title=? WHERE id=?').run(parent, board.title, stable);
      changedBoards.add(alias);
    }
  }
  for (const [id, previous] of beforeIndex) {
    if (nextIndex.has(id)) continue;
    const tombstone = db.query('SELECT MAX(deleted_revision) AS revision FROM item_tombstones WHERE item_id=?').get(ctx.itemMap.get(id));
    const nextRevision = Math.max(previous.revision || 0, tombstone?.revision || 0) + 1;
    db.query(`INSERT INTO item_tombstones(board_id,item_id,deleted_revision,deleted_by,payload_json)
      VALUES(?,?,?,?,?) ON CONFLICT(board_id,item_id) DO UPDATE SET deleted_revision=excluded.deleted_revision,
      deleted_by=excluded.deleted_by,payload_json=excluded.payload_json,deleted_at=CURRENT_TIMESTAMP`)
      .run(ctx.boardMap.get(previous.boardId), ctx.itemMap.get(id), nextRevision, ctx.actor, JSON.stringify(previous.item));
  }
  // Delete touched rows only after the final account graph passes validation.
  // Removing all touched rows first permits an atomic move across containers.
  for (const alias of ctx.touched) db.query('DELETE FROM board_items_v2 WHERE board_id=?').run(ctx.boardMap.get(alias));
  const insert = db.query(`INSERT INTO board_items_v2(id,board_id,type,x,y,data,position,revision,updated_by)
    VALUES(?,?,?,?,?,?,?,?,?)`);
  for (const alias of ctx.touched) {
    ctx.items.get(alias).forEach((item, position) => {
      const previous = beforeIndex.get(item.id);
      const unchanged = previous && previous.boardId === alias && !previous.containerId && equal(content(previous.item), content(item));
      const tombstone = db.query('SELECT MAX(deleted_revision) AS revision FROM item_tombstones WHERE item_id=?').get(ctx.itemMap.get(item.id));
      item.revision = unchanged ? previous.revision : Math.max(previous?.revision || 0, tombstone?.revision || 0) + 1;
      const mapped = rewriteItem({ ...item, board_id: alias }, ctx.boardMap, ctx.itemMap);
      insert.run(mapped.id, mapped.board_id, item.type, item.x, item.y, mapped.data, position, item.revision, ctx.actor);
      if (!unchanged) {
        const fields = ['type', 'x', 'y', 'data'].filter(key => !previous || !equal(previous.item[key], item[key]));
        for (const card of cards(item)) fields.push(`data.cards.${card.id}`);
        for (const field of fields) db.query(`INSERT INTO field_versions(board_id,item_id,field_path,revision,updated_by)
          VALUES(?,?,?,?,?) ON CONFLICT(board_id,item_id,field_path) DO UPDATE SET revision=excluded.revision,updated_by=excluded.updated_by`)
          .run(mapped.board_id, mapped.id, field, item.revision, ctx.actor);
      }
    });
  }
  for (const alias of changedBoards) {
    db.query('UPDATE boards_v2 SET revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(ctx.boardMap.get(alias));
    ctx.boards.get(alias).revision = (ctx.beforeBoards.get(alias)?.revision || 0) + 1;
  }
  return changedBoards;
}

function apply(actor, requested, body, shared = false) {
  const controls = db.query('SELECT * FROM migration_control WHERE id=1').get();
  if (controls.storage_mode !== 'v2' || controls.write_gate_closed) fail('Versioned board writes are not available during migration.', 503);
  if (!object(body) || typeof body.mutationId !== 'string' || body.mutationId.length > 200
      || !integer(body.baseRevision) || !Array.isArray(body.operations) || !body.operations.length || body.operations.length > 15000) {
    fail('Invalid operation batch.', 400);
  }
  const root = resolveRoot(actor, requested, shared);
  const access = requireEditor(actor, root);
  if (access.ownerId !== actor && controls.sharing_enabled !== 1) fail('Sharing is not enabled.', 503);
  if (!shared && access.ownerId !== actor) fail('Use the shared board operation route.', 403);
  const epoch = db.query('SELECT value FROM operation_epoch WHERE id=1').get().value;
  if (!body.mutationId.startsWith(`${epoch}:`) || body.mutationId.length <= epoch.length + 1) fail('The mutation epoch has expired.', 410);
  const duplicate = db.query('SELECT result_json FROM mutation_dedup WHERE actor_user_id=? AND board_id=? AND mutation_id=?').get(actor, root, body.mutationId);
  if (duplicate) {
    const result = JSON.parse(duplicate.result_json);
    const namespace = result.operationNamespace || 'owner';
    if (namespace !== (shared ? 'shared' : 'owner')) fail('The mutation belongs to another board operation namespace.', 409);
    result.operationNamespace = namespace;
    for (const board of result.boards) requireEditor(actor, board.boardId);
    return result;
  }
  if (db.query('SELECT 1 FROM mutation_expired WHERE actor_user_id=? AND board_id=? AND mutation_id=?').get(actor, root, body.mutationId)) {
    fail('The mutation result has expired. Reload saved boards before making another change.', 410);
  }
  const ctx = loadContext(actor, root, access.ownerId, shared);
  if (body.operations[0]?.type === 'mutation.undo') applyUndo(ctx, body);
  else applyOperations(ctx, body);
  const { beforeIndex, nextIndex } = validateFinal(ctx);
  const changedBoards = persistContext(ctx, beforeIndex, nextIndex);
  const payloads = [...changedBoards].map(alias => {
    const stable = ctx.boardMap.get(alias);
    const payload = actor === ctx.owner && !ctx.shared ? getBoardPayload(alias, ctx.owner)
      : getSharedBoardPayload(actor, requireEditor(actor, stable));
    return { ...payload, boardId: stable, sharedBoardId: stable, revision: ctx.boards.get(alias).revision, operationEpoch: epoch, ownerUserId: ctx.owner, operationNamespace: shared ? 'shared' : 'owner' };
  });
  const inverse = {
    items: Object.fromEntries([...changedBoards].map(alias => [alias, ctx.before.get(alias) || []])),
    titles: Object.fromEntries([...changedBoards].map(alias => [alias, ctx.beforeBoards.get(alias)?.title || ctx.boards.get(alias).title])),
    revisions: Object.fromEntries([...changedBoards].map(alias => [alias, ctx.boards.get(alias).revision]))
  };
  const result = {
    mutationId: body.mutationId, boardId: root, revision: ctx.boards.get(ctx.backBoards.get(root)).revision,
    ownerUserId: ctx.owner,
    operationNamespace: shared ? 'shared' : 'owner',
    operations: body.operations, boards: payloads,
    inverseOperations: [{ type: 'mutation.undo', targetBoardId: root, targetMutationId: body.mutationId }]
  };
  db.query(`INSERT INTO mutation_dedup(actor_user_id,board_id,mutation_id,result_json,inverse_json,expires_at)
    VALUES(?,?,?,?,?,datetime('now','+7 days'))`).run(actor, root, body.mutationId, JSON.stringify(result), JSON.stringify(inverse));
  return result;
}

// Cleanup has its own transaction so a rejected old retry cannot roll back its
// expiry marker. Markers are retained for the lifetime of the actor and board.
function cleanupExpiredMutations() {
  db.transaction(() => {
    db.exec(`INSERT OR IGNORE INTO mutation_expired(actor_user_id,board_id,mutation_id)
      SELECT actor_user_id,board_id,mutation_id FROM mutation_dedup WHERE datetime(expires_at)<=datetime('now');
      DELETE FROM mutation_dedup WHERE datetime(expires_at)<=datetime('now');`);
  }).immediate();
}

export function applyBoardOperations(actor, boardId, body, { shared = false } = {}) {
  cleanupExpiredMutations();
  const result = db.transaction(() => apply(actor, boardId, body, shared)).immediate();
  publishBoardChanges((result.boards || []).map(board => board.sharedBoardId || board.boardId));
  return result;
}

export function ensureOperationEpoch() {
  db.exec('CREATE TABLE IF NOT EXISTS operation_epoch(id INTEGER PRIMARY KEY CHECK(id=1),value TEXT NOT NULL)');
  for (const [table, column] of [['mutation_dedup', 'inverse_json'], ['item_tombstones', 'payload_json']]) {
    if (!db.query(`PRAGMA table_info(${table})`).all().some(row => row.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
  }
  db.query('INSERT OR IGNORE INTO operation_epoch(id,value) VALUES(1,?)').run(randomUUID());
  return db.query('SELECT value FROM operation_epoch WHERE id=1').get().value;
}
