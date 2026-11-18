
import { projectSyncedNoteItems } from './synced-notes.repository';

const fail = (message: any, status = 409) => { throw Object.assign(new Error(message), { status }); };
const parse = (row: any) => ({ ...row, data: JSON.parse(row.data) });
const publicItem = (row: any) => ({ id: row.id, type: row.type, x: row.x, y: row.y, section: row.section, data: row.data, revision: row.revision ?? 0 });

export const resolveOwnedBoard = (db: any, requestedId: any, ownerUserId: any) => {
  if (requestedId === 'home') {
    const kind = requestedId;
    return db.query('SELECT * FROM boards_v2 WHERE owner_user_id = ? AND kind = ?').get(ownerUserId, kind) || null;
  }
  return db.query('SELECT * FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(requestedId, ownerUserId) || null;
};

export const createBoardRepository = (db: any) => {
  const listBoardItems = (boardId: any, userId: any) => {
    const board = resolveOwnedBoard(db, boardId, userId);
    if (!board) return [];
    const items = db.query('SELECT * FROM board_items_v2 WHERE board_id = ? ORDER BY position').all(board.id)
      .map((row: any) => publicItem(parse(row)));
    return projectSyncedNoteItems(items, db);
  };

  const getBoardNode = (boardId: any, userId: any) => {
    const board = resolveOwnedBoard(db, boardId, userId);
    if (!board || board.kind !== 'board') return null;
    const parent = board.parent_board_id;
    if (!parent) return null;
    const items = db.query('SELECT id, type, data FROM board_items_v2 WHERE board_id = ?').all(parent);
    for (const row of items) {
      if (row.id === board.id) return row;
      if (row.type !== 'column') continue;
      try {
        const data = JSON.parse(row.data);
        const card = Array.isArray(data?.cards) ? data.cards.find((entry: any) => entry?.id === board.id && entry.type === 'board') : null;
        if (card) return { id: card.id, data: JSON.stringify(card.data || {}) };
      } catch { /* Malformed stored column data is not trusted for labels. */ }
    }
    return null;
  };

  const getAncestorRows = (boardId: any, userId: any) => {
    const rows: any[] = [];
    let current = resolveOwnedBoard(db, boardId, userId);
    const visited = new Set<any>();
    while (current && current.kind === 'board') {
      if (visited.has(current.id)) fail('Board hierarchy contains a cycle.');
      visited.add(current.id);
      const node = getBoardNode(current.id, userId);
      rows.unshift({ id: current.id, container_mode: current.container_mode, data: node?.data || JSON.stringify({ label: current.title }) });
      current = current.parent_board_id
        ? db.query('SELECT * FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(current.parent_board_id, userId)
        : null;
    }
    return rows;
  };

  return { listBoardItems, getBoardNode, getAncestorRows };
};
