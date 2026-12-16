/** Color labels use the saved card rows so existing label indexes stay compatible. */
export function listColorLabelReferences(
  db: { query: (sql: string) => { all: (...params: string[]) => unknown[] } },
  labelId: string,
  boardIds?: string[]
) {
  if (boardIds?.length === 0) return [];
  const scope = boardIds ? 'AND item.board_id IN (SELECT value FROM json_each(?))' : '';
  const params = boardIds ? [labelId, JSON.stringify(boardIds)] : [labelId];
  return db.query(`
    SELECT item.board_id, item.id AS item_id
    FROM board_items_v2 item
    JOIN json_each(CASE WHEN json_valid(item.data) THEN item.data ELSE '{}' END, '$.labels') label
    WHERE item.type = 'color' AND label.value = ? ${scope}
    UNION
    SELECT item.board_id, json_extract(card.value, '$.id') AS item_id
    FROM board_items_v2 item
    JOIN json_each(CASE WHEN json_valid(item.data) THEN item.data ELSE '{}' END, '$.cards') card
    JOIN json_each(CASE WHEN card.type = 'object' THEN card.value ELSE '{}' END, '$.data.labels') label
    WHERE item.type = 'column' AND card.type = 'object'
      AND json_type(CASE WHEN card.type = 'object' THEN card.value ELSE '{}' END, '$.id') = 'text'
      AND json_extract(CASE WHEN card.type = 'object' THEN card.value ELSE '{}' END, '$.type') = 'color'
      AND label.value = ? ${scope}
  `).all(...params, ...params) as { board_id: string; item_id: string }[];
}
