import { assertEntityIdsNotRetiredById } from './entity-ids.repository';

const object = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (message: any, status = 410) => { throw Object.assign(new Error(message), { status }); };

const collectItemIds = (items: any, ids: any, depth = 0) => {
  if (depth > 16 || !Array.isArray(items)) return;
  for (const item of items) {
    if (!object(item)) continue;
    if (typeof item.id === 'string' && item.id) ids.add(item.id);
    if (item.type === 'column' && Array.isArray(item.data?.cards)) collectItemIds(item.data.cards, ids, depth + 1);
  }
};

export const assertHistoryRevisionAvailable = (db: any, ownerUserId: any, boardId: any, revision: any) => {
  const board = db.query('SELECT history_floor FROM boards_v2 WHERE id = ? AND owner_user_id = ?')
    .get(boardId, ownerUserId);
  if (board && board.history_floor > 0 && (!Number.isSafeInteger(revision) || revision < board.history_floor)) {
    fail('This history record predates a permanent trash purge. Reload the board.');
  }
};

const collectOperationEntityIds = (value: any, ids: any, depth = 0, seen = new Set<any>()) => {
  if (depth > 64 || value === null || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const child of value) collectOperationEntityIds(child, ids, depth + 1, seen);
    return;
  }
  for (const [key, child] of Object.entries<any>(value)) {
    // A shortcut may still refer to a removed board. Its own ID remains valid.
    if (['id', 'itemId', 'boardId', 'toBoardId', 'trashItemId'].includes(key) && typeof child === 'string') ids.add(child);
    collectOperationEntityIds(child, ids, depth + 1, seen);
  }
};

// Check every item and board ID that a saved mutation or inverse can put back
// into the owner graph, including IDs found in saved trash snapshots.
export const assertNoRetiredHistoryReferences = (db: any, ownerUserId: any, {
  boards = [], items = {}, trashRecords = {}, structures = []
}: any = {}) => {
  const ids = new Set<any>();
  for (const boardId of boards) if (typeof boardId === 'string' && boardId) ids.add(boardId);
  for (const [boardId, rows] of Object.entries<any>(items)) {
    ids.add(boardId);
    collectItemIds(rows, ids);
  }
  for (const [key, record] of Object.entries<any>(trashRecords)) {
    const [boardId, itemId] = key.split('\u0000');
    if (boardId) ids.add(boardId);
    if (itemId) ids.add(itemId);
    if (!object(record)) continue;
    if (typeof record.board_id === 'string') ids.add(record.board_id);
    if (typeof record.item_id === 'string') ids.add(record.item_id);
    try {
      const snapshot = JSON.parse(record.payload_json || 'null');
      if (snapshot) collectItemIds([snapshot], ids);
    } catch { /* The caller still rejects malformed undo data. */ }
  }
  collectOperationEntityIds(structures, ids);
  assertEntityIdsNotRetiredById(db, ownerUserId, [...ids]);
};
