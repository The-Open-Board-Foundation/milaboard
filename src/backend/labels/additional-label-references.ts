import { LABELABLE_ITEM_TYPES } from '../../shared/domain/itemLabels';

// The existing index covers link, note, and document labels.
const indexedTypes = new Set<string>(['link', 'note', 'document']);
const additionalTypes = JSON.stringify(LABELABLE_ITEM_TYPES.filter(type => !indexedTypes.has(type)));

/** Query saved label references for card types outside the existing index. */
export function listAdditionalLabelReferences(
  db: { query: (sql: string) => { all: (...params: string[]) => unknown[] } },
  labelId: string,
  boardIds?: string[]
) {
  if (boardIds?.length === 0) return [];
  const scope = boardIds ? 'AND item.board_id IN (SELECT value FROM json_each(?))' : '';
  const params = boardIds ? [additionalTypes, labelId, JSON.stringify(boardIds)] : [additionalTypes, labelId];
  return db.query(`
    SELECT item.board_id, item.id AS item_id
    FROM board_items_v2 item
    JOIN json_each(CASE WHEN json_valid(item.data) THEN item.data ELSE '{}' END, '$.labels') label
    WHERE item.type IN (SELECT value FROM json_each(?))
      AND json_type(CASE WHEN json_valid(item.data) THEN item.data ELSE '{}' END, '$.labels') = 'array'
      AND label.type = 'text' AND label.value = ? ${scope}
    UNION
    SELECT item.board_id, json_extract(card.value, '$.id') AS item_id
    FROM board_items_v2 item
    JOIN json_each(CASE WHEN json_valid(item.data) THEN item.data ELSE '{}' END, '$.cards') card
    JOIN json_each(CASE WHEN card.type = 'object' THEN card.value ELSE '{}' END, '$.data.labels') label
    WHERE item.type = 'column' AND card.type = 'object'
      AND json_type(CASE WHEN card.type = 'object' THEN card.value ELSE '{}' END, '$.id') = 'text'
      AND json_extract(CASE WHEN card.type = 'object' THEN card.value ELSE '{}' END, '$.type')
        IN (SELECT value FROM json_each(?))
      AND json_type(CASE WHEN card.type = 'object' THEN card.value ELSE '{}' END, '$.data.labels') = 'array'
      AND label.type = 'text' AND label.value = ? ${scope}
  `).all(...params, ...params) as { board_id: string; item_id: string }[];
}
