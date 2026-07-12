import { db } from '../database/connection.js';

const selectItems = db.query('SELECT id, type, x, y, data FROM board_items WHERE parent_board_id = ? AND user_id = ? ORDER BY position ASC');
const findOwner = db.query('SELECT user_id FROM board_items WHERE id = ? LIMIT 1');
const deleteBoardItems = db.query('DELETE FROM board_items WHERE parent_board_id = ? AND user_id = ?');
const insertItem = db.query(`
  INSERT OR REPLACE INTO board_items (id, user_id, parent_board_id, type, x, y, data, position, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
`);

export const listBoardItems = (boardId, userId) => selectItems.all(boardId, userId).map((row) => ({
  id: row.id,
  type: row.type,
  x: row.x,
  y: row.y,
  data: JSON.parse(row.data)
}));

export const getBoardNode = (boardId, userId) => db
  .query('SELECT id, parent_board_id, data FROM board_items WHERE id = ? AND type = ? AND user_id = ? LIMIT 1')
  .get(boardId, 'board', userId);

export const getAncestorRows = (boardId, userId) => db.query(`
  WITH RECURSIVE chain(id, parent_board_id, data, depth) AS (
    SELECT id, parent_board_id, data, 0 FROM board_items WHERE id = ? AND type = 'board' AND user_id = ?
    UNION ALL
    SELECT b.id, b.parent_board_id, b.data, c.depth + 1
    FROM board_items b JOIN chain c ON b.id = c.parent_board_id
    WHERE b.type = 'board' AND b.user_id = ? AND c.depth < 32
  )
  SELECT id, data FROM chain ORDER BY depth DESC
`).all(boardId, userId, userId);

export const countChildren = (boardIds, userId) => {
  const uniqueIds = [...new Set(boardIds)].filter(Boolean);
  if (!uniqueIds.length) return {};
  const placeholders = uniqueIds.map(() => '?').join(',');
  const rows = db.query(`SELECT parent_board_id, COUNT(*) AS count FROM board_items WHERE type != 'arrow' AND user_id = ? AND parent_board_id IN (${placeholders}) GROUP BY parent_board_id`).all(userId, ...uniqueIds);
  return Object.fromEntries(rows.map((row) => [row.parent_board_id, row.count]));
};

export const replaceBoardItems = db.transaction((boardId, userId, items) => {
  for (const item of items) {
    const existing = findOwner.get(item.id);
    if (existing && existing.user_id !== userId) {
      throw Object.assign(new Error('An item id conflicts with another account.'), { status: 409 });
    }
  }
  deleteBoardItems.run(boardId, userId);
  items.forEach((item, index) => insertItem.run(
    item.id, userId, boardId, item.type, Number(item.x || 0), Number(item.y || 0), JSON.stringify(item.data || {}), index
  ));
});
