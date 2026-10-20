import { DEFAULT_BOARD_ICON, getBoardTitle, getColumnTitle } from '../../shared/domain/containerContent.js';
import { db } from '../database/connection.js';
import { getBoardAttachmentMetadata } from '../files/attachment.service.js';
import { collectFileAttachmentIds, collectFileItemIds } from '../../shared/domain/attachmentReferences.js';
import { getBoardReferenceMetadata } from './content-counts.repository.js';
import { containerMode, isColumnContainer } from './container-mode.js';
import { collectBoardReferenceIds } from '../../shared/domain/boardReferences.js';
import { projectSyncedNoteItems } from './synced-notes.repository.js';

// Return the strongest grant on a board or one of its parents. All board
// references use canonical IDs.
export const getBoardAccess = (userId, boardId) => {
  const board = db.query('SELECT * FROM boards_v2 WHERE id = ?').get(boardId);
  if (!board) return null;
  if (board.kind !== 'board' && board.owner_user_id !== userId) return null;
  const isOwner = board.owner_user_id === userId;
  let current = board;
  let role = isOwner ? 'owner' : null;
  let trashed = false;
  const rank = { viewer: 1, editor: 2, owner: 3 };
  const visited = new Set();
  while (current) {
    if (visited.has(current.id) || current.owner_user_id !== board.owner_user_id) return null;
    visited.add(current.id);
    if (current.trashed_at) trashed = true;
    if (!isOwner && current.kind === 'board') {
      const grant = db.query("SELECT role FROM board_members WHERE board_id = ? AND user_id = ? AND revoked_at IS NULL").get(current.id, userId);
      if (grant && (!role || rank[grant.role] > rank[role])) role = grant.role;
    }
    current = current.parent_board_id ? db.query('SELECT * FROM boards_v2 WHERE id = ?').get(current.parent_board_id) : null;
  }
  return role ? { boardId: board.id, ownerId: board.owner_user_id, role, trashed,
    containerMode: containerMode(board), readOnly: trashed || isColumnContainer(board) } : null;
};

export const resolveBoardForUser = (userId, requestedId) => {
  const board = requestedId === 'home'
    ? db.query('SELECT id FROM boards_v2 WHERE owner_user_id = ? AND kind = ?').get(userId, requestedId)
    : db.query('SELECT id FROM boards_v2 WHERE id = ?').get(requestedId);
  return board ? getBoardAccess(userId, board.id) : null;
};

export const listSharedBoards = (userId) => db.query(`
  SELECT DISTINCT b.id, b.title, m.role
  FROM boards_v2 b JOIN board_members m ON m.board_id = b.id
  WHERE m.user_id = ? AND m.revoked_at IS NULL AND b.container_mode = 'board'
  ORDER BY b.updated_at DESC, b.id
`).all(userId).map(board => ({ ...board, title: getBoardTitle(board.title) }));

const parse = (value) => { try { return JSON.parse(value); } catch { return {}; } };
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasAccess = (userId, targetId, accessCache) => {
  if (typeof targetId !== 'string' || !targetId) return false;
  if (!accessCache.has(targetId)) accessCache.set(targetId, getBoardAccess(userId, targetId));
  return Boolean(accessCache.get(targetId));
};
const sanitizeShortcut = (userId, item, accessCache) => {
  const next = { ...item, data: isObject(item.data) ? { ...item.data } : {} };
  if (next.type === 'shortcut' && !hasAccess(userId, next.data.targetBoardId, accessCache)) delete next.data.targetBoardId;
  return next;
};
const sanitizeItem = (userId, item, accessCache) => {
  const clean = sanitizeShortcut(userId, item, accessCache);
  if (clean.type === 'column') {
    clean.data.cards = (Array.isArray(clean.data.cards) ? clean.data.cards : []).map((card) =>
      isObject(card) ? sanitizeShortcut(userId, card, accessCache) : card);
  }
  return clean;
};

// Recheck access on stored mutation responses without replacing their
// acknowledged revisions or item content. A retry can occur after a grant is
// revoked, so previously visible shortcut targets must be redacted again.
export const sanitizeSharedPayload = (userId, payload, accessCache = new Map()) => {
  const items = Array.isArray(payload?.items)
    ? payload.items.map((item) => isObject(item) ? sanitizeItem(userId, item, accessCache) : item)
    : payload?.items;
  const visibleAttachments = collectFileAttachmentIds(items);
  return {
    ...payload,
    items,
    childCounts: isObject(payload?.childCounts)
      ? Object.fromEntries(Object.entries(payload.childCounts).filter(([id]) => hasAccess(userId, id, accessCache)))
      : payload?.childCounts,
    childRevisions: isObject(payload?.childRevisions)
      ? Object.fromEntries(Object.entries(payload.childRevisions).filter(([id]) => hasAccess(userId, id, accessCache)))
      : payload?.childRevisions,
    attachments: isObject(payload?.attachments)
      ? Object.fromEntries(Object.entries(payload.attachments).filter(([id]) => visibleAttachments.has(id)))
      : payload?.attachments
  };
};

// Shared reads use canonical IDs and expose only the current board's metadata.
// This prevents a direct child grant from revealing private ancestor titles.
export const getSharedBoardPayload = db.transaction((userId, access) => {
  const board = db.query('SELECT id, title, kind, container_mode, revision, history_floor, created_at FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(access.boardId, access.ownerId);
  if (!board) return null;
  const accessCache = new Map([[access.boardId, access]]);
  const rawItems = db.query('SELECT id, type, x, y, section, data, revision FROM board_items_v2 WHERE board_id = ? ORDER BY position').all(access.boardId)
    .map((row) => ({ ...row, data: parse(row.data) }));
  const items = projectSyncedNoteItems(rawItems).map((item) => sanitizeItem(userId, item, accessCache));
  const attachments = getBoardAttachmentMetadata(db, access.boardId, collectFileItemIds(items));
  const accessibleIds = collectBoardReferenceIds(items).filter((id) => hasAccess(userId, id, accessCache));
  const references = getBoardReferenceMetadata(db, accessibleIds, access.ownerId);
  const operationEpoch = db.query('SELECT value FROM operation_epoch WHERE id=1').get()?.value || null;
  return sanitizeSharedPayload(userId, { boardId: access.boardId, createdAt: board.created_at, kind: board.kind, containerMode: containerMode(board), revision: board.revision, historyFloor: board.history_floor, operationEpoch, breadcrumbs: [{ id: access.boardId, title: isColumnContainer(board) ? getColumnTitle(board.title) : getBoardTitle(board.title), color: null, icon: DEFAULT_BOARD_ICON }], ...references, items, attachments, accessRole: access.role, sharedBoardId: access.boardId, ownerUserId: access.ownerId, trashed: Boolean(access.trashed), readOnly: Boolean(access.readOnly) }, accessCache);
});

export const isShareable = (board) => board && board.kind === 'board' && !isColumnContainer(board);
