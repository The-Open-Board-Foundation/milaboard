export const listActiveOwnerTrash = (db: any, ownerUserId: any) => db.query(`
  SELECT t.* FROM item_tombstones t
  JOIN boards_v2 b ON b.id = t.board_id
  WHERE b.owner_user_id = ? AND t.trash_state = 'active'
  ORDER BY t.board_id, t.item_id
`).all(ownerUserId);

export const listOwnerTrashRecordsForItems = (db: any, ownerUserId: any, itemIds: any) => {
  const rows: any[] = [];
  for (let start = 0; start < itemIds.length; start += 400) {
    const batch = itemIds.slice(start, start + 400);
    if (!batch.length) continue;
    const placeholders = batch.map(() => '?').join(',');
    rows.push(...db.query(`
  SELECT t.* FROM item_tombstones t
  JOIN boards_v2 b ON b.id = t.board_id
  WHERE b.owner_user_id = ? AND t.item_id IN (${placeholders})
`).all(ownerUserId, ...batch));
  }
  return rows;
};

export const listActiveTrashRoots = (db: any, boardId: any, {
  limit = 50,
  beforeDeletedAt = null,
  beforeItemId = null,
  actorUserId = null,
  deletedBy = null,
}: any = {}) => {
  const pageSize = Number.isInteger(limit) ? Math.max(1, Math.min(limit, 101)) : 50;
  const hasCursor = typeof beforeDeletedAt === 'string' && typeof beforeItemId === 'string';
  const filter = deletedBy === 'others' ? 'AND (deleted_by IS NULL OR deleted_by <> ?)' : deletedBy === 'me' ? 'AND deleted_by = ?' : '';
  const filterArgs = deletedBy === 'others' || deletedBy === 'me' ? [actorUserId] : [];
  return db.query(`
  SELECT * FROM item_tombstones
  WHERE board_id = ? AND trash_state = 'active'
    AND (deletion_root_id IS NULL OR deletion_root_id = item_id)
    ${filter}
    ${hasCursor ? "AND (deleted_at < ? OR (deleted_at = ? AND item_id < ?))" : ''}
  ORDER BY deleted_at DESC, item_id DESC
  LIMIT ?
`).all(boardId, ...filterArgs, ...(hasCursor ? [beforeDeletedAt, beforeDeletedAt, beforeItemId] : []), pageSize);
};

export const countActiveTrashRoots = (db: any, boardId: any, actorUserId: any = null, deletedBy: any = null) => {
  const filter = deletedBy === 'others' ? 'AND (deleted_by IS NULL OR deleted_by <> ?)' : deletedBy === 'me' ? 'AND deleted_by = ?' : '';
  const args = deletedBy === 'others' || deletedBy === 'me' ? [boardId, actorUserId] : [boardId];
  return db.query(`
  SELECT COUNT(*) AS count FROM item_tombstones
  WHERE board_id = ? AND trash_state = 'active'
    AND (deletion_root_id IS NULL OR deletion_root_id = item_id)
    ${filter}
`).get(...args).count;
};

export const getActiveTrashRoot = (db: any, boardId: any, itemId: any) => db.query(`
  SELECT * FROM item_tombstones
  WHERE board_id = ? AND item_id = ? AND trash_state = 'active'
    AND (deletion_root_id IS NULL OR deletion_root_id = item_id)
  LIMIT 1
`).get(boardId, itemId) || null;


export const listPersonalTrashCandidates = (db: any, userId: any, { limit = 500, cursor = null }: any = {}) => {
  const pageSize = Math.max(1, Math.min(Number(limit) || 500, 501));
  return db.query(`SELECT board_id, item_id, deleted_at, deleted_by FROM item_tombstones
    WHERE trash_state = 'active' AND deleted_by = ?
      AND (deletion_root_id IS NULL OR deletion_root_id = item_id)
      ${cursor ? 'AND (deleted_at, board_id, item_id) < (?, ?, ?)' : ''}
    ORDER BY deleted_at DESC, board_id DESC, item_id DESC LIMIT ?`).all(...(cursor
      ? [userId, cursor.deletedAt, cursor.boardId, cursor.itemId, pageSize]
      : [userId, pageSize]));
};

export const loadTrashPayloads = (db: any, rows: any) => {
  const found = new Map<any, any>();
  for (let start = 0; start < rows.length; start += 300) {
    const batch = rows.slice(start, start + 300);
    const result = db.query(`SELECT * FROM item_tombstones WHERE trash_state = 'active'
      AND (board_id, item_id) IN (${batch.map(() => '(?, ?)').join(',')})`)
      .all(...batch.flatMap(({ board_id, item_id }: any) => [board_id, item_id]));
    for (const row of result) found.set(JSON.stringify([row.board_id, row.item_id]), row);
  }
  return rows.map(({ board_id, item_id }: any) => found.get(JSON.stringify([board_id, item_id]))).filter(Boolean);
};
