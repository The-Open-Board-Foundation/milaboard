import { rewriteItem } from '../database/migration-projection.js';

const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
const invert = (map) => new Map([...map].map(([source, target]) => [target, source]));
const parse = (row) => ({ ...row, data: JSON.parse(row.data) });
const publicItem = (row) => ({ id: row.id, type: row.type, x: row.x, y: row.y, data: row.data, revision: row.revision ?? 0 });

// The HTTP read API keeps account-scoped IDs. The storage boundary translates
// IDs while loading v2 rows.
export const createBoardRepository = (db) => {
  const control = () => db.query('SELECT * FROM migration_control WHERE id = 1').get();
  const loadMaps = (userId) => {
    const rows = db.query('SELECT * FROM board_id_map WHERE user_id = ?').all(userId);
    return {
      boards: new Map(rows.filter((row) => row.legacy_kind === 'board').map((row) => [row.legacy_id, row.new_id])),
      items: new Map(rows.filter((row) => row.legacy_kind === 'item').map((row) => [row.legacy_id, row.new_id]))
    };
  };
  const resolveBoard = (boardId, userId, maps) => {
    const id = maps.boards.get(boardId);
    return id ? db.query('SELECT * FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(id, userId) : null;
  };
  const accountRows = (userId, maps) => db.query(`
    SELECT i.* FROM board_items_v2 i JOIN boards_v2 b ON b.id = i.board_id
    WHERE b.owner_user_id = ? ORDER BY i.board_id, i.position, i.id
  `).all(userId).map((row) => parse(rewriteItem(row, invert(maps.boards), invert(maps.items))));
  const cardsIn = (row) => row.type === 'column' ? row.data.cards || [] : [];
  const boardCards = (rows) => rows.flatMap((row) => [row, ...cardsIn(row)]
    .filter((card) => card.type === 'board')
    .map((card) => ({ ...card, board_id: row.board_id })));

  const listBoardItems = (boardId, userId) => {
    if (control().storage_mode === 'legacy') {
      return db.query(`SELECT id, type, x, y, data FROM board_items
        WHERE parent_board_id = ? AND user_id = ? ORDER BY position`).all(boardId, userId).map(parse);
    }
    const maps = loadMaps(userId);
    const board = resolveBoard(boardId, userId, maps);
    if (!board) return [];
    return db.query('SELECT * FROM board_items_v2 WHERE board_id = ? ORDER BY position').all(board.id)
      .map((row) => publicItem(parse(rewriteItem(row, invert(maps.boards), invert(maps.items)))));
  };
  const getBoardNode = (boardId, userId) => {
    if (control().storage_mode === 'legacy') {
      return db.query("SELECT id, data FROM board_items WHERE id = ? AND type = 'board' AND user_id = ?").get(boardId, userId);
    }
    const maps = loadMaps(userId);
    const board = resolveBoard(boardId, userId, maps);
    if (!board) return null;
    const card = boardCards(accountRows(userId, maps)).find((item) => item.id === boardId);
    return { id: boardId, data: JSON.stringify(card?.data || { label: board.title }) };
  };
  const getAncestorRows = (boardId, userId) => {
    if (control().storage_mode === 'legacy') {
      return db.query(`WITH RECURSIVE chain(id, parent_board_id, data, depth) AS (
        SELECT id, parent_board_id, data, 0 FROM board_items WHERE id = ? AND type = 'board' AND user_id = ?
        UNION ALL SELECT b.id, b.parent_board_id, b.data, c.depth + 1
        FROM board_items b JOIN chain c ON b.id = c.parent_board_id
        WHERE b.type = 'board' AND b.user_id = ? AND c.depth < 32
      ) SELECT id, data FROM chain ORDER BY depth DESC`).all(boardId, userId, userId);
    }
    const maps = loadMaps(userId);
    const back = invert(maps.boards);
    const cards = new Map(boardCards(accountRows(userId, maps)).map((card) => [card.id, card.data]));
    const seen = new Set();
    const rows = [];
    let board = resolveBoard(boardId, userId, maps);
    while (board && board.kind === 'board') {
      if (seen.has(board.id)) fail('Board hierarchy contains a cycle.');
      seen.add(board.id);
      const id = back.get(board.id);
      rows.unshift({ id, data: JSON.stringify(cards.get(id) || { label: board.title }) });
      board = db.query('SELECT * FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(board.parent_board_id, userId);
    }
    return rows;
  };
  const countChildren = (boardIds, userId) => {
    const ids = [...new Set(boardIds)].filter(Boolean);
    if (!ids.length) return {};
    if (control().storage_mode === 'legacy') {
      const placeholders = ids.map(() => '?').join(',');
      const rows = db.query(`SELECT parent_board_id, COUNT(*) AS count FROM board_items
        WHERE user_id = ? AND type != 'arrow' AND parent_board_id IN (${placeholders}) GROUP BY parent_board_id`).all(userId, ...ids);
      return Object.fromEntries(rows.map((row) => [row.parent_board_id, row.count]));
    }
    const maps = loadMaps(userId);
    const result = {};
    for (const id of ids) {
      const board = resolveBoard(id, userId, maps);
      if (!board) continue;
      const row = db.query("SELECT COUNT(*) AS count FROM board_items_v2 WHERE board_id = ? AND type != 'arrow'").get(board.id);
      if (row.count) result[id] = row.count;
    }
    return result;
  };

  return { listBoardItems, getBoardNode, getAncestorRows, countChildren };
};
