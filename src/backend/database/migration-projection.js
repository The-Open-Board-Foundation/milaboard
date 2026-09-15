import { BOARD_ITEM_TYPE_SET } from '../../shared/domain/itemTypes.js';

/*
 * Convert one legacy account into the canonical migration shape.
 * This module does not write v2 rows. With allocate=true it only persists the
 * required ID map entries.
 */

const randomId = () => crypto.randomUUID();

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const ITEM_TYPES = BOARD_ITEM_TYPE_SET;

const readData = (value, id) => {
  let parsed;
  try { parsed = object(value) ? value : JSON.parse(value); }
  catch { throw new Error(`Malformed JSON in legacy board data for item ${id}.`); }
  if (!object(parsed)) throw new Error(`Legacy board data for item ${id} is not an object.`);
  return parsed;
};

const rowsFor = (db, userId) => db.query(`
  SELECT id, parent_board_id, type, x, y, data, position, updated_at
  FROM board_items WHERE user_id = ?
  ORDER BY parent_board_id, position, id
`).all(userId);

const mapRows = (db, userId) => db.query(`
  SELECT legacy_kind, legacy_id, new_id
  FROM board_id_map WHERE user_id = ?
`).all(userId);

const putMap = (db, userId, kind, legacyId, allocate) => {
  const found = db.query(`
    SELECT new_id FROM board_id_map
    WHERE user_id = ? AND legacy_kind = ? AND legacy_id = ?
  `).get(userId, kind, legacyId);
  if (found) {
    const conflicts = db.query(`
      SELECT user_id, legacy_kind, legacy_id FROM board_id_map
      WHERE new_id = ? AND NOT (user_id = ? AND legacy_id = ?)
    `).all(found.new_id, userId, legacyId);
    if (conflicts.length) throw new Error(`Global ID mapping conflict for ${legacyId}.`);
    return found.new_id;
  }
  if (!allocate) throw new Error(`Missing ${kind} ID mapping for ${legacyId}.`);

  let next = legacyId;
  if (db.query('SELECT 1 FROM board_id_map WHERE new_id = ? LIMIT 1').get(next)) next = randomId();
  while (db.query('SELECT 1 FROM board_id_map WHERE new_id = ? LIMIT 1').get(next)) next = randomId();
  db.query(`
    INSERT INTO board_id_map (user_id, legacy_kind, legacy_id, new_id)
    VALUES (?, ?, ?, ?)
  `).run(userId, kind, legacyId, next);
  return next;
};

const addUnique = (set, id, label) => {
  if (set.has(id)) throw new Error(`Duplicate ${label} ID ${id}.`);
  set.add(id);
};

const walkCards = (data, visit) => {
  if (!data || data.cards === undefined) return;
  if (!Array.isArray(data.cards)) throw new Error('Column data.cards must be an array.');
  data.cards.forEach(visit);
};

const rewriteCard = (value, boardMap, itemMap) => {
  if (!object(value)) return value;
  const result = { ...value };
  if (typeof result.id === 'string' && itemMap.has(result.id)) result.id = itemMap.get(result.id);
  if (typeof result.cardId === 'string' && itemMap.has(result.cardId)) result.cardId = itemMap.get(result.cardId);
  if (result.type === 'board' && result.id && boardMap.has(value.id)) result.id = boardMap.get(value.id);
  if (result.type === 'shortcut' && typeof result.targetBoardId === 'string' && boardMap.has(result.targetBoardId)) result.targetBoardId = boardMap.get(result.targetBoardId);
  if (result.type === 'arrow') {
    for (const key of ['startId', 'endId']) if (typeof result[key] === 'string' && itemMap.has(result[key])) result[key] = itemMap.get(result[key]);
  }
  if (object(result.data)) result.data = rewriteTypedData(result.data, result.type, boardMap, itemMap);
  return result;
};

const rewriteTypedData = (value, type, boardMap, itemMap) => {
  if (!object(value)) return value;
  const result = { ...value };
  if (type === 'shortcut' && typeof result.targetBoardId === 'string' && boardMap.has(result.targetBoardId)) result.targetBoardId = boardMap.get(result.targetBoardId);
  if (type === 'arrow') for (const key of ['startId', 'endId']) if (typeof result[key] === 'string' && itemMap.has(result[key])) result[key] = itemMap.get(result[key]);
  if (type === 'column' && Array.isArray(result.cards)) result.cards = result.cards.map((card) => rewriteCard(card, boardMap, itemMap));
  return result;
};

export const rewriteItem = (item, boardMap, itemMap) => {
  if (!object(item)) throw new Error('Cannot rewrite a non-object item.');
  const result = { ...item };
  if (typeof result.id === 'string' && itemMap.has(result.id)) result.id = itemMap.get(result.id);
  if (typeof result.parent_board_id === 'string' && boardMap.has(result.parent_board_id)) result.parent_board_id = boardMap.get(result.parent_board_id);
  if (typeof result.board_id === 'string' && boardMap.has(result.board_id)) result.board_id = boardMap.get(result.board_id);
  const data = typeof result.data === 'string' ? readData(result.data, item.id) : result.data;
  result.data = JSON.stringify(rewriteTypedData(data, result.type, boardMap, itemMap));
  return result;
};

export const projection = (db, userId, { allocate = true } = {}) => {
  const account = db.query('SELECT home_board_id FROM users WHERE id = ?').get(userId);
  if (!account) throw new Error(`Account ${userId} no longer exists.`);
  const rows = rowsFor(db, userId);
  const legacyBoards = db.query(`
    SELECT id, kind, title, created_at FROM boards WHERE user_id = ? ORDER BY id
  `).all(userId);
  const boardById = new Map();
  const parentById = new Map();
  const titleById = new Map();
  const timesById = new Map();
  for (const board of legacyBoards) {
    if (boardById.has(board.id)) throw new Error(`Duplicate legacy board ${board.id}.`);
    boardById.set(board.id, board.kind);
    parentById.set(board.id, null);
    titleById.set(board.id, board.title);
    timesById.set(board.id, board.created_at);
  }
  // home_board_id is a URL alias in the legacy model. The legacy board row is
  // identified by kind, and is normally named `home`.
  if (![...boardById.values()].includes('home')) throw new Error('Home board is missing.');
  if ([...boardById.values()].filter((kind) => kind === 'home').length !== 1 || [...boardById.values()].filter((kind) => kind === 'unsorted').length !== 1) {
    throw new Error('Expected exactly one Home and one Unsorted board.');
  }

  const itemIds = new Set();
  const embeddedIds = new Set();
  const parsed = new Map();
  const cardsByRow = new Map();
  for (const row of rows) {
    if (!ITEM_TYPES.has(row.type)) throw new Error(`Unsupported top-level item type ${row.type}.`);
    if (itemIds.has(row.id)) throw new Error(`Duplicate top-level item ID ${row.id}.`);
    itemIds.add(row.id);
    const data = readData(row.data, row.id);
    parsed.set(row.id, data);
    const cards = [];
    if (row.type === 'column') walkCards(data, (card) => {
      if (!object(card) || typeof card.id !== 'string' || typeof card.type !== 'string') {
        throw new Error(`Malformed embedded card in item ${row.id}.`);
      }
      if (boardById.has(card.id) && card.type !== 'board') throw new Error(`Embedded item ${card.id} conflicts with a board ID.`);
      addUnique(embeddedIds, card.id, 'embedded card');
      cards.push(card);
      if (!ITEM_TYPES.has(card.type) || card.type === 'column' || card.type === 'arrow') throw new Error(`Unsupported embedded card type ${card.type}.`);
      if (!object(card.data)) throw new Error(`Embedded card ${card.id} has malformed data.`);
    });
    cardsByRow.set(row.id, cards);
  }
  for (const id of embeddedIds) if (itemIds.has(id)) throw new Error(`ID ${id} is both top-level and embedded.`);
  for (const row of rows) if (row.type !== 'board' && boardById.has(row.id)) throw new Error(`Item ID ${row.id} conflicts with a board ID.`);

  const allBoardIds = new Set(boardById.keys());
  for (const row of rows) if (row.type === 'board') {
    if (allBoardIds.has(row.id) && (boardById.get(row.id) === 'home' || boardById.get(row.id) === 'unsorted')) {
      throw new Error(`Duplicate board record ${row.id}.`);
    }
    allBoardIds.add(row.id);
    parentById.set(row.id, row.parent_board_id);
    titleById.set(row.id, parsed.get(row.id).label || 'Board');
    if (!timesById.has(row.id)) timesById.set(row.id, row.updated_at);
  }
  for (const row of rows) for (const card of cardsByRow.get(row.id)) if (card.type === 'board') {
    if (card.id === 'home' || card.id === 'unsorted') throw new Error(`Special board card ${card.id} is not allowed.`);
    if (allBoardIds.has(card.id) && !boardById.has(card.id)) throw new Error(`Duplicate board card ID ${card.id}.`);
    if (boardById.has(card.id) && boardById.get(card.id) !== 'board') throw new Error(`Special board card ${card.id} is not allowed.`);
    allBoardIds.add(card.id);
    parentById.set(card.id, row.parent_board_id);
    titleById.set(card.id, card.data?.label || card.label || 'Board');
    if (!timesById.has(card.id)) timesById.set(card.id, row.updated_at);
  }
  for (const id of allBoardIds) {
    const parent = parentById.get(id);
    if (parent !== null && parent !== undefined && !allBoardIds.has(parent)) throw new Error(`Board ${id} has orphan parent ${parent}.`);
  }
  const visiting = new Set(); const visited = new Set();
  const visit = (id) => {
    if (visiting.has(id)) throw new Error(`Board cycle at ${id}.`);
    if (visited.has(id)) return;
    visiting.add(id); const parent = parentById.get(id); if (parent) visit(parent);
    visiting.delete(id); visited.add(id);
  };
  allBoardIds.forEach(visit);

  const existing = mapRows(db, userId);
  const mappedIds = new Map();
  for (const row of existing) {
    const previous = mappedIds.get(row.new_id);
    if (previous && previous.legacyId !== row.legacy_id) {
      throw new Error(`Conflicting global ID mapping for ${row.new_id}.`);
    }
    mappedIds.set(row.new_id, { kind: row.legacy_kind, legacyId: row.legacy_id });
  }
  const boardMap = new Map(existing.filter((r) => r.legacy_kind === 'board').map((r) => [r.legacy_id, r.new_id]));
  const itemMap = new Map(existing.filter((r) => r.legacy_kind === 'item').map((r) => [r.legacy_id, r.new_id]));
  for (const id of allBoardIds) boardMap.set(id, putMap(db, userId, 'board', id, allocate));
  const knownItemIds = [...itemIds, ...embeddedIds];
  for (const id of knownItemIds) {
    const boardId = allBoardIds.has(id) ? boardMap.get(id) : null;
    if (boardId) {
      const existingItem = itemMap.get(id);
      if (existingItem && existingItem !== boardId) throw new Error(`Board ${id} has inconsistent item mapping.`);
      if (!existingItem) {
        if (!allocate) throw new Error(`Missing item ID mapping for board ${id}.`);
        db.query("INSERT INTO board_id_map (user_id, legacy_kind, legacy_id, new_id) VALUES (?, 'item', ?, ?)").run(userId, id, boardId);
      }
      itemMap.set(id, boardId);
    } else itemMap.set(id, putMap(db, userId, 'item', id, allocate));
  }
  const itemIdsByBoard = new Map();
  for (const row of rows) {
    if (!itemIdsByBoard.has(row.parent_board_id)) itemIdsByBoard.set(row.parent_board_id, new Set());
    itemIdsByBoard.get(row.parent_board_id).add(row.id);
  }
  for (const row of rows) {
    if (!allBoardIds.has(row.parent_board_id)) throw new Error(`Item ${row.id} has orphan parent ${row.parent_board_id}.`);
    const inspect = (value, type) => {
      if (!object(value)) return;
      if (type === 'shortcut') {
        if (typeof value.targetBoardId !== 'string' || !value.targetBoardId.trim() || !allBoardIds.has(value.targetBoardId)) throw new Error(`Shortcut ${row.id} targets a missing board.`);
      }
      if (type === 'arrow') {
        const localItems = itemIdsByBoard.get(row.parent_board_id) || new Set();
        for (const key of ['startId', 'endId']) if (value[key] !== null && value[key] !== undefined && (typeof value[key] !== 'string' || !localItems.has(value[key]))) throw new Error(`Arrow ${row.id} references a missing item.`);
      }
      if (type === 'column' && value.cards !== undefined) {
        if (!Array.isArray(value.cards)) throw new Error(`Column ${row.id} has malformed cards.`);
        value.cards.forEach((card) => {
          if (!object(card) || typeof card.type !== 'string') throw new Error(`Malformed embedded card in item ${row.id}.`);
          if (object(card.data)) inspect(card.data, card.type);
        });
      }
    };
    inspect(parsed.get(row.id), row.type);
  }
  const boards = [...allBoardIds].map((id) => {
    const kind = boardById.get(id) || 'board';
    const created = timesById.get(id) || null;
    return { id: boardMap.get(id), owner_user_id: userId, parent_board_id: kind === 'home' || kind === 'unsorted' ? null : (parentById.get(id) ? boardMap.get(parentById.get(id)) : null), kind, title: titleById.get(id) || 'Board', created_at: created, updated_at: created };
  });
  const items = rows.map((row) => ({ id: itemMap.get(row.id), board_id: boardMap.get(row.parent_board_id), type: row.type, x: row.x, y: row.y, data: JSON.stringify(rewriteTypedData(parsed.get(row.id), row.type, boardMap, itemMap)), position: row.position, updated_at: row.updated_at, updated_by: userId }));
  return { boards, items };
};
