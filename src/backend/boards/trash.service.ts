import { getBoardTitle } from '../../shared/domain/containerContent';
import { MAX_BOARD_ITEMS, MAX_ITEM_DATA_BYTES } from '../../shared/domain/limits';
import { getItemDisplayText } from '../../shared/domain/itemText';
import { BOARD_ITEM_TYPE_SET } from '../../shared/domain/itemTypes';
import { hasValidItemSection } from '../../shared/domain/itemSections';
import { validateItemData } from '../../shared/domain/itemValidation';
import { getTrashAttachmentMetadata } from '../files/attachment.service';
import { db } from '../database/connection';
import { getBoardAccess, sanitizeSharedPayload } from './access.service';
import { countActiveTrashRoots, getActiveTrashRoot, listActiveTrashRoots, listPersonalTrashCandidates, loadTrashPayloads } from './trash.repository';

const PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const ID_BATCH_SIZE = 400;
const MAX_ITEM_DEPTH = 8;
const MAX_CURSOR_LENGTH = 512;
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const parseObject = (value: any) => {
  if (isObject(value)) return value;
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value);
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const toIsoDate = (value: any) => {
  if (typeof value !== 'string' || !value) return null;
  const date = new Date(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : `${value.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const encodeCursor = (deletedAt: any, itemId: any, boardId: any = null, scope: any = null, actorId: any = null) => Buffer.from(JSON.stringify({ deletedAt, itemId, ...(boardId ? { boardId } : {}), ...(scope ? { scope, actorId } : {}) }), 'utf8').toString('base64url');

const decodeCursor = (value: any) => {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (!isObject(parsed) || typeof parsed.deletedAt !== 'string' || parsed.deletedAt.length > 40
        || !toIsoDate(parsed.deletedAt)
        || typeof parsed.itemId !== 'string' || !parsed.itemId || parsed.itemId.length > 128) return null;
    return { ...parsed, deletedAt: parsed.deletedAt, itemId: parsed.itemId };
  } catch {
    return null;
  }
};

const collectArrowEndpoints = (item: any, output: any[] = [], depth = 0, seen = new Set<any>()) => {
  if (!isObject(item) || depth > MAX_ITEM_DEPTH || seen.has(item)) return output;
  seen.add(item);
  if (item.type === 'arrow' && isObject(item.data)) {
    for (const id of [item.data.startId, item.data.endId]) if (typeof id === 'string' && id) output.push(id);
  }
  if (item.type === 'column' && Array.isArray(item.data?.cards)) {
    for (const card of item.data.cards.slice(0, MAX_BOARD_ITEMS)) collectArrowEndpoints(card, output, depth + 1, seen);
  }
  return output;
};

const collectEmbeddedItemIds = (item: any, output = new Set<any>(), depth = 0, seen = new Set<any>()) => {
  if (!isObject(item) || depth > MAX_ITEM_DEPTH || seen.has(item)) return output;
  seen.add(item);
  if (item.type === 'column' && Array.isArray(item.data?.cards)) {
    for (const card of item.data.cards.slice(0, MAX_BOARD_ITEMS)) {
      if (typeof card?.id === 'string') output.add(card.id);
      collectEmbeddedItemIds(card, output, depth + 1, seen);
    }
  }
  return output;
};

const sanitizeTrashDisplayItem = (userId: any, item: any, accessCache: any, depth = 0) => {
  if (!isObject(item) || depth > MAX_ITEM_DEPTH) return item;
  const clean = sanitizeSharedPayload(userId, { items: [item] }, accessCache).items[0];
  if (item.type === 'shortcut' && typeof item.data?.targetBoardId === 'string' && !clean.data?.targetBoardId) {
    return { ...clean, data: { label: 'Unavailable board' } };
  }
  if (item.type === 'column' && Array.isArray(item.data?.cards)) {
    clean.data = {
      ...(isObject(clean.data) ? clean.data : {}),
      cards: item.data.cards.slice(0, MAX_BOARD_ITEMS).map((card: any) => sanitizeTrashDisplayItem(userId, card, accessCache, depth + 1)),
    };
  }
  return clean;
};

const hasValidTrashItemDepth = (item: any, depth = 0) => {
  if (!isObject(item) || depth > MAX_ITEM_DEPTH) return false;
  if (item.type !== 'column' || !Array.isArray(item.data?.cards)) return true;
  return item.data.cards.every((card: any) => hasValidTrashItemDepth(card, depth + 1));
};

const isValidTrashPayload = (row: any, snapshot: any) => {
  const nested = Boolean(row.container_item_id);
  const coordinatesValid = nested
    ? ((snapshot?.x === undefined || Number.isFinite(snapshot.x)) && (snapshot?.y === undefined || Number.isFinite(snapshot.y)))
    : (Number.isFinite(snapshot?.x) && Number.isFinite(snapshot?.y));
  const sectionValid = nested ? !Object.hasOwn(snapshot || {}, 'section') : hasValidItemSection(snapshot);
  try {
    return isObject(snapshot) && snapshot.id === row.item_id && BOARD_ITEM_TYPE_SET.has(snapshot.type)
      && coordinatesValid && isObject(snapshot.data)
      && Buffer.byteLength(JSON.stringify(snapshot.data), 'utf8') <= MAX_ITEM_DATA_BYTES
      && hasValidTrashItemDepth(snapshot) && sectionValid && !validateItemData(snapshot, { nested });
  } catch {
    return false;
  }
};

const unavailableTrashItem = () => ({ error: 'Item details are unavailable.', code: 'TRASH_ITEM_UNAVAILABLE', status: 404 });

export const getTrashItemPreview = db.transaction((actorUserId, boardId, itemId, { shared = false }: any = {}) => {
  const access = getBoardAccess(actorUserId, boardId);
  if (!access) return { error: 'Board was not found.', status: 404 };
  if (shared) {
    if (!['owner', 'editor'].includes(access.role)) return { error: 'Forbidden', status: 403 };
  } else if (access.role !== 'owner') return { error: 'Board was not found.', status: 404 };
  if (access.readOnly) return { error: 'Board was not found.', status: 404 };

  const row = getActiveTrashRoot(db, access.boardId, itemId);
  if (!row || typeof row.payload_json !== 'string'
      || Buffer.byteLength(row.payload_json, 'utf8') > MAX_ITEM_DATA_BYTES + 4096) return unavailableTrashItem();
  let snapshot;
  try { snapshot = JSON.parse(row.payload_json); } catch { return unavailableTrashItem(); }
  if (!isValidTrashPayload(row, snapshot)) return unavailableTrashItem();

  let item;
  try { item = sanitizeTrashDisplayItem(actorUserId, snapshot, new Map<any, any>()); }
  catch { return unavailableTrashItem(); }
  if (!isObject(item)) return unavailableTrashItem();
  let attachments;
  try { attachments = getTrashAttachmentMetadata(db, access.ownerId, access.boardId, item); }
  catch { return unavailableTrashItem(); }
  return {
    item, boardId: access.boardId, namespace: shared ? 'shared' : 'owner', attachments,
    deletedAt: toIsoDate(row.deleted_at), deletedByMe: row.deleted_by === actorUserId
  };
});

const buildDisplayItem = (row: any, snapshot: any, shared: any, sharedAccessCache: any) => {
  if (!isObject(snapshot) || typeof snapshot.id !== 'string' || typeof snapshot.type !== 'string' || !isObject(snapshot.data)) {
    return { item: null as any, summary: 'Item details unavailable', malformed: true };
  }
  try {
    const displaySource = shared
      ? sanitizeTrashDisplayItem(row.actorUserId, snapshot, sharedAccessCache)
      : snapshot;
    const displayText = getItemDisplayText(displaySource);
    const item = {
      id: displaySource.id || row.item_id,
      type: typeof displaySource.type === 'string' ? displaySource.type : 'item',
      data: {},
    };
    return { item, snapshot, summary: displayText.slice(0, 500), malformed: false };
  } catch {
    return { item: null, summary: 'Item details unavailable', malformed: true };
  }
};

const getDeletedByUsers = (ids: any) => {
  const users = new Map<any, any>();
  const values = [...ids].filter((id) => typeof id === 'string' && id);
  for (let start = 0; start < values.length; start += ID_BATCH_SIZE) {
    const batch = values.slice(start, start + ID_BATCH_SIZE);
    const placeholders = batch.map(() => '?').join(',');
    if (!placeholders) continue;
    const rows = db.query(`SELECT id, first_name AS firstName, last_name AS lastName
      FROM users WHERE id IN (${placeholders})`).all(...batch);
    for (const row of rows) {
      const name = [row.firstName, row.lastName].filter((part) => typeof part === 'string' && part.trim()).map((part) => part.trim()).join(' ');
      users.set(row.id, { id: row.id, name: name || null });
    }
  }
  return users;
};

const getLiveItems = (boardId: any, ids: any) => {
  const live = new Map<any, any>();
  const values = [...ids].filter((id) => typeof id === 'string' && id);
  for (let start = 0; start < values.length; start += ID_BATCH_SIZE) {
    const batch = values.slice(start, start + ID_BATCH_SIZE);
    const placeholders = batch.map(() => '?').join(',');
    const rows = db.query(`SELECT id, type FROM board_items_v2 WHERE board_id = ? AND id IN (${placeholders})`)
      .all(boardId, ...batch);
    for (const row of rows) live.set(row.id, row.type);
  }
  // A line may connect to a card inside a column. Those cards are stored in
  // the column payload, so look there only when a requested id was not a row.
  const missing = new Set<any>(values.filter(id => !live.has(id)));
  if (missing.size) {
    const columns = db.query("SELECT data FROM board_items_v2 WHERE board_id = ? AND type = 'column'").all(boardId);
    for (const row of columns) {
      const data = parseObject(row.data);
      for (const card of Array.isArray(data?.cards) ? data.cards : []) {
        if (!missing.has(card?.id)) continue;
        live.set(card.id, card.type);
        missing.delete(card.id);
      }
      if (!missing.size) break;
    }
  }
  return live;
};

const prepareTrashEntries = (actorUserId: any, boardId: any, access: any, rows: any, { shared = false, sharedAccessCache = new Map<any, any>(), boardTitle = null, deletedByUsers = null }: any = {}) => {
  const prepared = rows.map((row: any) => {
    const snapshot = parseObject(row.payload_json);
    const result = !snapshot || typeof snapshot.type !== 'string'
      ? { item: null, summary: 'Item details unavailable', malformed: true }
      : buildDisplayItem({ ...row, actorUserId }, snapshot, shared, sharedAccessCache);
    return { row, snapshot, ...result };
  });
  const relatedIds = new Set<any>();
  for (const { row, snapshot, malformed } of prepared) {
    if (malformed) continue;
    if (row.container_item_id) relatedIds.add(row.container_item_id);
    for (const id of collectArrowEndpoints(snapshot || {})) relatedIds.add(id);
  }
  const liveItems = getLiveItems(boardId, relatedIds);
  const users = deletedByUsers || getDeletedByUsers(prepared.map(({ row }: any) => row.deleted_by));
  const board = boardTitle === null ? db.query('SELECT title FROM boards_v2 WHERE id = ?').get(boardId) : null;
  return prepared.map(({ row, item, summary, malformed, snapshot }: any) => {
    const blockedReason = getTrashRestoreBlockedReason(row, malformed, snapshot, access, liveItems);
    const dragRestoreBlockedReason = getTrashDragBlockedReason(row, malformed, snapshot, access);
    return {
      id: row.item_id,
      boardId,
      boardTitle: getBoardTitle(boardTitle ?? board?.title),
      namespace: access.role === 'owner' ? 'owner' : 'shared',
      item: item || { id: row.item_id, type: 'item', data: {} },
      summary: summary || (malformed ? 'Item details unavailable' : `Untitled ${item?.type || 'item'}`),
      deletedAt: toIsoDate(row.deleted_at),
      deletedBy: users.get(row.deleted_by) || null,
      canRestore: !blockedReason,
      ...(blockedReason ? { restoreBlockedReason: blockedReason } : {}),
      canDragRestore: !dragRestoreBlockedReason,
      ...(dragRestoreBlockedReason ? { dragRestoreBlockedReason } : {}),
    };
  });
};

const listTrashPage = (actorUserId: any, boardId: any, { shared = false, cursor: cursorValue = null, limit: limitValue = PAGE_SIZE, deletedBy = null }: any = {}) => {
  const access = getBoardAccess(actorUserId, boardId);
  if (!access || (shared && !['owner', 'editor'].includes(access.role))) return { error: 'forbidden', status: 403 };
  if (!shared && access.role !== 'owner') return { error: 'not_found', status: 404 };

  const limit = Number.isInteger(Number(limitValue)) ? Math.min(MAX_PAGE_SIZE, Math.max(1, Number(limitValue))) : PAGE_SIZE;
  const cursor = cursorValue === null || cursorValue === '' ? null : decodeCursor(cursorValue);
  if (cursorValue && !cursor) return { error: 'Invalid trash cursor.', status: 400 };

  if (deletedBy && !['me', 'others'].includes(deletedBy)) return { error: 'Invalid deletedBy filter.', status: 400 };
  const rows = listActiveTrashRoots(db, boardId, {
    limit: limit + 1,
    beforeDeletedAt: cursor?.deletedAt,
    beforeItemId: cursor?.itemId,
    actorUserId,
    deletedBy,
  });
  const totalCount = countActiveTrashRoots(db, boardId, actorUserId, deletedBy);
  const pageRows = rows.slice(0, limit);
  const hasMore = rows.length > limit;
  const entries = prepareTrashEntries(actorUserId, boardId, access, pageRows, { shared });
  const lastRow = pageRows.at(-1);
  return {
    entries,
    nextCursor: hasMore && lastRow ? encodeCursor(lastRow.deleted_at, lastRow.item_id) : null,
    totalCount,
  };
};

export const getOwnerBoardTrash = db.transaction((actorUserId, boardId, options: Record<string, any> = {}) => {
  const access = getBoardAccess(actorUserId, boardId);
  if (!access || access.role !== 'owner') return { error: 'not_found', status: 404 };
  return listTrashPage(actorUserId, access.boardId, options);
});

export const getSharedBoardTrash = db.transaction((actorUserId, boardId, options: Record<string, any> = {}) => {
  const access = getBoardAccess(actorUserId, boardId);
  if (!access) return { error: 'not_found', status: 404 };
  if (!['owner', 'editor'].includes(access.role)) return { error: 'forbidden', status: 403 };
  return listTrashPage(actorUserId, access.boardId, { ...options, shared: true });
});

function getTrashDragBlockedReason(row: any, malformed: boolean, snapshot: any, access: any) {
  const payloadValid = !malformed && isValidTrashPayload(row, snapshot);
  return !payloadValid ? 'Item details are unavailable.'
    : access.readOnly || !['owner', 'editor'].includes(access.role) ? 'This board is read-only.'
      : snapshot.type === 'arrow' ? 'Arrows cannot be dragged from trash.' : null;
}

function getTrashRestoreBlockedReason(row: any, malformed: boolean, snapshot: any, access: any, liveItems: Map<any, any>) {
  let blockedReason = null;
  if (malformed) blockedReason = 'Item details are unavailable.';
  else if (access.readOnly) blockedReason = 'This board is read-only.';
  else if (row.container_item_id && liveItems.get(row.container_item_id) !== 'column') blockedReason = 'The original column is no longer available.';
  if (!blockedReason) {
    const endpoints = collectArrowEndpoints(snapshot || {});
    const embeddedIds = collectEmbeddedItemIds(snapshot || {});
    if (endpoints.some((id) => !liveItems.has(id) && !embeddedIds.has(id))) blockedReason = 'Restore linked items first.';
  }
  return blockedReason;
}

function preparePersonalTrashEntries(actorUserId: any, selected: any[]) {
  const payloadRows = loadTrashPayloads(db, selected.map(({ candidate }: any) => candidate));
  const byKey = new Map<any, any>(payloadRows.map((row: any) => [`${row.board_id}\0${row.item_id}`, row]));
  const groups = new Map<any, any>();
  for (const { candidate, access } of selected) {
    const row = byKey.get(`${candidate.board_id}\0${candidate.item_id}`);
    if (!row) continue;
    if (!groups.has(candidate.board_id)) groups.set(candidate.board_id, { access, rows: [] });
    groups.get(candidate.board_id).rows.push(row);
  }
  const entryByKey = new Map<any, any>();
  const deletedByUsers = getDeletedByUsers(payloadRows.map((row: any) => row.deleted_by));
  for (const [originBoardId, { access, rows }] of groups) {
    const boardTitle = db.query('SELECT title FROM boards_v2 WHERE id = ?').get(originBoardId)?.title ?? null;
    const entries = prepareTrashEntries(actorUserId, originBoardId, access, rows, {
      shared: access.role !== 'owner', sharedAccessCache: new Map<any, any>(), boardTitle, deletedByUsers,
    });
    for (const entry of entries) entryByKey.set(`${originBoardId}\0${entry.id}`, entry);
  }
  return entryByKey;
}

function selectPersonalTrashCandidates(actorUserId: any, candidates: any[], limit: number) {
  const selected: any[] = [];
  const accessCache = new Map<any, any>();
  let consumed = null;
  let checked = 0;
  for (const candidate of candidates) {
    if (checked >= 500 || selected.length >= limit) break;
    checked++;
    consumed = candidate;
    if (!accessCache.has(candidate.board_id)) accessCache.set(candidate.board_id, getBoardAccess(actorUserId, candidate.board_id));
    const access = accessCache.get(candidate.board_id);
    if (access && ['owner', 'editor'].includes(access.role)) selected.push({ candidate, access });
  }
  return { selected, consumed, checked };
}

export const getPersonalTrash = db.transaction((actorUserId, { cursor: cursorValue = null, limit: limitValue = PAGE_SIZE }: any = {}) => {
  const limit = Number.isInteger(Number(limitValue)) ? Math.min(MAX_PAGE_SIZE, Math.max(1, Number(limitValue))) : PAGE_SIZE;
  const cursor = cursorValue ? decodeCursor(cursorValue) : null;
  if (cursorValue && (!cursor || cursor.scope !== 'personal' || cursor.actorId !== actorUserId
      || typeof cursor.boardId !== 'string' || !cursor.boardId || cursor.boardId.length > 128)) return { error: 'Invalid trash cursor.', status: 400 };
  const candidates = listPersonalTrashCandidates(db, actorUserId, { limit: 501, cursor });
  const { selected, consumed, checked } = selectPersonalTrashCandidates(actorUserId, candidates, limit);
  const entryByKey = preparePersonalTrashEntries(actorUserId, selected);
  const entries = selected.map(({ candidate }: any) => entryByKey.get(`${candidate.board_id}\0${candidate.item_id}`)).filter(Boolean);
  const hasMore = candidates.length > checked;
  return { entries, nextCursor: hasMore && consumed ? encodeCursor(consumed.deleted_at, consumed.item_id, consumed.board_id, 'personal', actorUserId) : null, totalCount: null as any };
});
