import { db } from '../database/connection.js';

// Return the strongest grant on a board or one of its parents. Board IDs are
// the stable v2 IDs. Legacy IDs remain owner-only until cutover.
export const getBoardAccess = (userId, boardId) => {
  const board = db.query('SELECT * FROM boards_v2 WHERE id = ?').get(boardId);
  if (!board) return null;
  if (board.kind !== 'board' && board.owner_user_id !== userId) return null;
  if (board.owner_user_id === userId) return { boardId: board.id, ownerId: board.owner_user_id, role: 'owner' };
  let current = board;
  let role = null;
  const rank = { viewer: 1, editor: 2, owner: 3 };
  const visited = new Set();
  while (current && current.kind === 'board') {
    if (visited.has(current.id) || current.owner_user_id !== board.owner_user_id) return null;
    visited.add(current.id);
    const grant = db.query("SELECT role FROM board_members WHERE board_id = ? AND user_id = ? AND revoked_at IS NULL").get(current.id, userId);
    if (grant && (!role || rank[grant.role] > rank[role])) role = grant.role;
    current = current.parent_board_id ? db.query('SELECT * FROM boards_v2 WHERE id = ?').get(current.parent_board_id) : null;
  }
  return role ? { boardId: board.id, ownerId: board.owner_user_id, role } : null;
};

export const resolveBoardForUser = (userId, requestedId) => {
  const map = db.query('SELECT new_id FROM board_id_map WHERE user_id = ? AND legacy_kind = \'board\' AND legacy_id = ?').get(userId, requestedId);
  return (map && getBoardAccess(userId, map.new_id)) || getBoardAccess(userId, requestedId);
};

export const listSharedBoards = (userId) => db.query(`
  SELECT DISTINCT b.id, b.title, m.role
  FROM boards_v2 b JOIN board_members m ON m.board_id = b.id
  WHERE m.user_id = ? AND m.revoked_at IS NULL
  ORDER BY b.updated_at DESC, b.id
`).all(userId);

const parse = (value) => { try { return JSON.parse(value); } catch { return {}; } };
const accessibleTarget = (userId, targetId) => {
  if (!targetId) return false;
  return Boolean(getBoardAccess(userId, targetId));
};
const sanitizeItem = (userId, item) => {
  const clean = { ...item, data: { ...(item.data || {}) } };
  if (clean.type === 'shortcut' && !accessibleTarget(userId, clean.data.targetBoardId)) delete clean.data.targetBoardId;
  if (clean.type === 'column') clean.data.cards = (clean.data.cards || []).map((card) => {
    const next = { ...card, data: { ...(card.data || {}) } };
    if (next.type === 'shortcut' && !accessibleTarget(userId, next.data.targetBoardId)) delete next.data.targetBoardId;
    return next;
  });
  return clean;
};

// Shared reads use stable v2 IDs and expose only the current board's metadata.
// This prevents a direct child grant from revealing private ancestor titles.
export const getSharedBoardPayload = db.transaction((userId, access) => {
  const board = db.query('SELECT id, title, revision FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(access.boardId, access.ownerId);
  if (!board) return null;
  const items = db.query('SELECT id, type, x, y, data, revision FROM board_items_v2 WHERE board_id = ? ORDER BY position').all(access.boardId)
    .map((row) => sanitizeItem(userId, { ...row, data: parse(row.data) }));
  const childIds = items.flatMap((item) => item.type === 'board' ? [item.id] : item.type === 'column' ? (item.data.cards || []).filter((c) => c.type === 'board').map((c) => c.id) : []);
  const childCounts = {};
  for (const id of childIds) if (getBoardAccess(userId, id)) childCounts[id] = db.query("SELECT COUNT(*) AS count FROM board_items_v2 WHERE board_id = ? AND type != 'arrow'").get(id)?.count || 0;
  const operationEpoch = db.query('SELECT value FROM operation_epoch WHERE id=1').get()?.value || null;
  return { boardId: access.boardId, revision: board.revision, operationEpoch, breadcrumbs: [{ id: access.boardId, title: board.title, color: null, icon: 'pen' }], childCounts, items, accessRole: access.role, sharedBoardId: access.boardId, ownerUserId: access.ownerId };
});

export const isShareable = (board) => board && board.kind === 'board';
