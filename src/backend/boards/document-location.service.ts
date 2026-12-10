const parseObject = (value: any) => {
  try {
    const parsed = JSON.parse(value);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Locate a live document placement from its canonical item identity. Nested
// placements are stored in a column payload, so use SQLite's JSON indexer and
// constrain the search to the item owner's boards.
function appendNestedDocumentPlacements(db: any, identity: any, itemId: any, group: any, placements: any[]) {
  const nested = db.query(`SELECT i.board_id, i.id AS container_id, i.section, i.data, b.owner_user_id,
      card.value AS card_json
    FROM board_items_v2 i JOIN boards_v2 b ON b.id = i.board_id,
      json_each(CASE WHEN json_valid(i.data) THEN i.data ELSE '{"cards":[]}' END, '$.cards') AS card
    WHERE i.type = 'column' AND b.owner_user_id = ?
      AND json_type(CASE WHEN json_valid(i.data) THEN i.data ELSE '{}' END, '$.cards') = 'array'
      AND card.type = 'object'
      AND json_type(CASE WHEN card.type = 'object' THEN card.value ELSE '{}' END) = 'object'
      AND json_type(CASE WHEN card.type = 'object' THEN card.value ELSE '{}' END, '$.id') = 'text'
      AND json_extract(CASE WHEN card.type = 'object' THEN card.value ELSE '{}' END, '$.id') = ?`).all(identity.owner_user_id, itemId);
  for (const row of nested) {
    const card = parseObject(row.card_json);
    if (!card) return null;
    if (group && !['note', 'document'].includes(card.type)) return null;
    const effectiveType = group?.item_type || card?.type;
    placements.push({ boardId: row.board_id, ownerId: row.owner_user_id, section: row.section,
      containerId: row.container_id, type: effectiveType, validData: isObject(card.data) });
  }
  return true;
}

function findDocumentPlacements(db: any, identity: any, itemId: any, group: any) {
  const placements: any[] = [];
  const direct = db.query(`SELECT i.board_id, i.type, i.section, i.data, b.owner_user_id
    FROM board_items_v2 i JOIN boards_v2 b ON b.id = i.board_id
    WHERE i.id = ? AND b.owner_user_id = ?`).all(itemId, identity.owner_user_id);
  for (const row of direct) {
    if (group && !['note', 'document'].includes(row.type)) return null;
    const effectiveType = group?.item_type || row.type;
    const data = parseObject(row.data);
    placements.push({ boardId: row.board_id, ownerId: row.owner_user_id, section: row.section,
      containerId: null, type: effectiveType, validData: Boolean(data) });
  }

  if (!appendNestedDocumentPlacements(db, identity, itemId, group, placements)) return null;
  return placements;
}

function canReadDocumentPlacement(actorId: any, placement: any, getAccess: any) {
  const access = getAccess(actorId, placement.boardId);
  if (!access || access.boardId !== placement.boardId || access.ownerId !== placement.ownerId
      || access.trashed || access.containerMode === 'column'
      || !['owner', 'editor', 'viewer'].includes(access.role)) return false;
  return true;
}

export const resolveDocumentElementLocation = ({ db, actorId, itemId, getAccess }: any) => {
  const identity = db.query(`SELECT owner_user_id FROM entity_ids
    WHERE id = ? AND kind = 'item' AND retired_at IS NULL`).get(itemId);
  if (!identity) return null;

  const group = db.query(`SELECT g.owner_user_id, g.item_type FROM synced_note_members m
    JOIN synced_note_groups g ON g.id = m.group_id WHERE m.note_id = ?`).get(itemId);
  if (group && (group.owner_user_id !== identity.owner_user_id || group.item_type !== 'document')) return null;

  const placements = findDocumentPlacements(db, identity, itemId, group);
  if (!placements || placements.length !== 1 || placements[0].type !== 'document' || !placements[0].validData
      || !['canvas', 'unsorted'].includes(placements[0].section)) return null;

  const placement = placements[0];
  if (!canReadDocumentPlacement(actorId, placement, getAccess)) return null;

  return {
    itemId,
    boardId: placement.boardId,
    containerId: placement.containerId,
    section: placement.section,
    namespace: placement.ownerId === actorId ? 'owner' : 'shared',
    itemType: 'document'
  };
};
