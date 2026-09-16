import { rewriteItem } from '../database/migration-projection.js';
import { BOARD_ITEM_TYPE_SET } from '../../shared/domain/itemTypes.js';

const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
const invert = (map) => new Map([...map].map(([source, target]) => [target, source]));
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const parse = (row) => ({ ...row, data: JSON.parse(row.data) });
const publicItem = (row) => ({ id: row.id, type: row.type, x: row.x, y: row.y, data: row.data, revision: row.revision ?? 0 });

// The HTTP snapshot API keeps account-scoped IDs until all clients use the
// collaboration protocol. Only the storage boundary translates those IDs.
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

  const allocate = (userId, kind, legacyId, maps) => {
    const map = kind === 'board' ? maps.boards : maps.items;
    if (map.has(legacyId)) return map.get(legacyId);
    let id = kind === 'item' ? maps.boards.get(legacyId) : null;
    if (!id) {
      id = legacyId;
      while (db.query('SELECT 1 FROM board_id_map WHERE new_id = ?').get(id)) id = crypto.randomUUID();
    }
    db.query('INSERT INTO board_id_map (user_id, legacy_kind, legacy_id, new_id) VALUES (?, ?, ?, ?)').run(userId, kind, legacyId, id);
    map.set(legacyId, id);
    return id;
  };
  const replaceLegacy = (boardId, userId, items) => {
    for (const item of items) {
      const existing = db.query('SELECT user_id FROM board_items WHERE id = ?').get(item.id);
      if (existing && existing.user_id !== userId) fail('An item id conflicts with another account.');
    }
    db.query('DELETE FROM board_items WHERE parent_board_id = ? AND user_id = ?').run(boardId, userId);
    const insert = db.query(`INSERT OR REPLACE INTO board_items
      (id, user_id, parent_board_id, type, x, y, data, position, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`);
    items.forEach((item, position) => insert.run(item.id, userId, boardId, item.type, Number(item.x || 0), Number(item.y || 0), JSON.stringify(item.data || {}), position));
  };

  const replaceV2 = (boardId, userId, items) => {
    const maps = loadMaps(userId);
    const parent = resolveBoard(boardId, userId, maps);
    if (!parent) fail('Board was not found.', 404);
    const incoming = structuredClone(items).map((item, position) => ({
      ...item, board_id: boardId, position, x: Number(item.x || 0), y: Number(item.y || 0), data: item.data || {}
    }));
    const incomingIds = new Set();
    for (const row of incoming) {
      if (row.type === 'column' && row.data.cards !== undefined && !Array.isArray(row.data.cards)) fail('Column cards must be an array.');
      for (const card of [row, ...cardsIn(row)]) {
        if (!object(card) || typeof card.id !== 'string' || !card.id || !BOARD_ITEM_TYPE_SET.has(card.type) || !object(card.data)) fail('Invalid board item.');
        if (card !== row && ['column', 'arrow'].includes(card.type)) fail('Invalid column card type.');
        if (incomingIds.has(card.id)) fail('Duplicate item ID in snapshot.');
        incomingIds.add(card.id);
      }
      // The legacy table has a global top-level key. Do not accept a write
      // that cannot be represented there during the rollback window.
      const collision = db.query(`SELECT 1 FROM board_items_v2 i
        JOIN boards_v2 b ON b.id = i.board_id
        JOIN board_id_map m ON m.new_id = i.id AND m.user_id = b.owner_user_id AND m.legacy_kind = 'item'
        WHERE m.legacy_id = ? AND b.owner_user_id != ?`).get(row.id, userId);
      if (collision) fail('An item id conflicts with another account.');
    }
    const oldRows = accountRows(userId, maps);
    const affected = new Set([boardId]);
    const remaining = [];
    for (const row of oldRows) {
      if (row.board_id === boardId) continue;
      if (incomingIds.has(row.id)) { affected.add(row.board_id); continue; }
      if (row.type === 'column') {
        const cards = cardsIn(row).filter((card) => !incomingIds.has(card.id));
        if (cards.length !== cardsIn(row).length) {
          row.data = { ...row.data, cards };
          affected.add(row.board_id);
        }
      }
      remaining.push(row);
    }
    // Destination-first moves can leave source arrows until its next snapshot.
    // Remove only arrows whose endpoints moved in this same request.
    const desired = [...remaining.filter((row) => {
      if (row.type !== 'arrow') return true;
      const moved = ['startId', 'endId'].some((key) => incomingIds.has(row.data[key]));
      if (moved) affected.add(row.board_id);
      return !moved;
    }), ...incoming];
    const reverseBoards = invert(maps.boards);
    const boards = new Map(db.query('SELECT * FROM boards_v2 WHERE owner_user_id = ?').all(userId)
      .map((board) => [reverseBoards.get(board.id), { ...board, parent_board_id: null }]));
    const cards = boardCards(desired);
    for (const card of cards) {
      const existing = boards.get(card.id);
      if (existing && existing.kind !== 'board') fail('Home and Unsorted cannot be nested boards.');
      if (!existing && maps.items.has(card.id)) fail('A board ID conflicts with an item ID.');
      const id = allocate(userId, 'board', card.id, maps);
      if (maps.items.has(card.id) && maps.items.get(card.id) !== id) fail('Board and item ID mappings differ.');
      allocate(userId, 'item', card.id, maps);
      boards.set(card.id, { ...existing, id, owner_user_id: userId, kind: 'board', title: card.data.label || 'Board', parent_board_id: card.board_id });
    }
    const seenIds = new Set();
    const localIds = new Map();
    for (const row of desired) {
      if (!localIds.has(row.board_id)) localIds.set(row.board_id, new Set());
      localIds.get(row.board_id).add(row.id);
      for (const card of [row, ...cardsIn(row)]) {
        if (seenIds.has(card.id)) fail('Duplicate item ID in account.');
        seenIds.add(card.id);
        if (card.type !== 'board' && boards.has(card.id)) fail('An item ID conflicts with a board ID.');
        allocate(userId, 'item', card.id, maps);
        if (card.type === 'shortcut' && !boards.has(card.data.targetBoardId)) fail('Shortcut target board was not found.');
      }
    }
    for (const row of desired) {
      if (row.type !== 'arrow') continue;
      for (const key of ['startId', 'endId']) {
        const endpoint = row.data[key];
        if (endpoint != null && !localIds.get(row.board_id)?.has(endpoint)) fail('Arrow endpoint was not found on this board.');
      }
    }
    for (const [id, board] of boards) {
      const visited = new Set([id]);
      let next = board.parent_board_id;
      while (next) {
        if (visited.has(next)) fail('A board move would create a cycle.');
        visited.add(next);
        const ancestor = boards.get(next);
        if (!ancestor) fail('Parent board was not found.');
        next = ancestor.parent_board_id;
      }
    }
    const now = db.query('SELECT CURRENT_TIMESTAMP AS value').get().value;
    for (const board of boards.values()) {
      const parentId = board.parent_board_id ? maps.boards.get(board.parent_board_id) : null;
      if (!board.created_at) {
        db.query(`INSERT INTO boards_v2 (id, owner_user_id, parent_board_id, kind, title, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).run(board.id, userId, parentId, board.kind, board.title, now, now);
      } else {
        db.query(`UPDATE boards_v2 SET parent_board_id = ?, title = ?, revision = revision + 1, updated_at = ?
          WHERE id = ? AND (parent_board_id IS NOT ? OR title != ?)`).run(parentId, board.title, now, board.id, parentId, board.title);
      }
    }
    const insert = db.query(`INSERT INTO board_items_v2
      (id, board_id, type, x, y, data, position, revision, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const id of affected) db.query('DELETE FROM board_items_v2 WHERE board_id = ?').run(maps.boards.get(id));
    const previous = new Map(oldRows.map((row) => [row.id, row]));
    for (const row of desired) {
      if (!affected.has(row.board_id)) continue;
      const mapped = rewriteItem(row, maps.boards, maps.items);
      insert.run(mapped.id, mapped.board_id, row.type, row.x, row.y, mapped.data, row.position,
        (previous.get(row.id)?.revision || 0) + 1, userId, now);
    }
    for (const id of affected) db.query('UPDATE boards_v2 SET revision = revision + 1, updated_at = ? WHERE id = ?').run(now, maps.boards.get(id));
  };
  const transaction = db.transaction((boardId, userId, items) => {
    const current = control();
    if (current.write_gate_closed) fail('Board writes are paused during migration.', 503);
    if (current.storage_mode === 'legacy') replaceLegacy(boardId, userId, items);
    else replaceV2(boardId, userId, items);
  });
  const replaceBoardItems = (boardId, userId, items) => transaction.immediate(boardId, userId, items);
  return { listBoardItems, getBoardNode, getAncestorRows, countChildren, replaceBoardItems };
};
