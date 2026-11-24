const fail = (message: any, status = 409) => { throw Object.assign(new Error(message), { status }); };

// Load the complete owner graph with the canonical IDs stored in SQLite.
// Owner and shared callers receive the same board and item IDs.
export function loadOwnerBoardGraph(db: any, ownerUserId: any, boardIds?: Iterable<string>) {
  const boardRows = db.query('SELECT * FROM boards_v2 WHERE owner_user_id = ?').all(ownerUserId);
  const boards = new Map<any, any>(boardRows.map((row: any) => [row.id, {
    ...row,
    parentBoardId: row.parent_board_id || null
  }]));
  const scopedIds = boardIds ? [...new Set(boardIds)].filter(id => boards.has(id)) : null;
  const items = new Map<any, any>((scopedIds || [...boards.keys()]).map((id): [any, any[]] => [id, []]));
  if (scopedIds && !scopedIds.length) return { boards, items };
  const scope = scopedIds ? ` AND i.board_id IN (${scopedIds.map(() => '?').join(',')})` : '';
  for (const row of db.query(`SELECT i.*, length(CAST(i.data AS BLOB)) AS data_bytes FROM board_items_v2 i JOIN boards_v2 b ON b.id = i.board_id
    WHERE b.owner_user_id = ?${scope} ORDER BY i.position, i.id`).all(ownerUserId, ...(scopedIds || []))) {
    const boardItems = items.get(row.board_id);
    if (!boardItems) fail('An item refers to a board that is not available.');
    let data;
    try { data = JSON.parse(row.data); }
    catch { fail('Stored board data is invalid.'); }
    boardItems.push({ ...row, data });
  }
  return { boards, items };
}
