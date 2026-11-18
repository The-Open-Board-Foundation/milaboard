const parseObject = (value: any) => {
  try {
    const parsed = JSON.parse(value);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const matchesFileCard = (item: any, itemId: any, attachmentId: any) => (
  item?.id === itemId && item?.type === 'file'
  && item.data !== null && typeof item.data === 'object' && !Array.isArray(item.data)
  && item.data.attachmentId === attachmentId
);

// Resolve only a live file card. The attachment reference is an index, so its
// row is checked against the current top-level item or column payload.
export const resolveFileElementLocation = ({ db, actorId, itemId, getAccess }: any) => {
  const refs = db.query(`SELECT r.board_id, r.item_id, r.container_id, r.attachment_id,
      a.owner_user_id AS attachment_owner_id, b.owner_user_id AS board_owner_id
    FROM attachment_refs r
    JOIN attachments a ON a.id = r.attachment_id
    JOIN boards_v2 b ON b.id = r.board_id
    WHERE r.item_id = ?`).all(itemId);
  if (refs.length !== 1) return null;

  const ref = refs[0];
  if (ref.attachment_owner_id !== ref.board_owner_id) return null;
  const access = getAccess(actorId, ref.board_id);
  if (!access || access.boardId !== ref.board_id || access.ownerId !== ref.board_owner_id
      || !['owner', 'editor', 'viewer'].includes(access.role)) return null;

  if (ref.container_id === null) {
    const row = db.query(`SELECT type, section, data FROM board_items_v2
      WHERE board_id = ? AND id = ?`).get(ref.board_id, itemId);
    if (!row || row.type !== 'file') return null;
    const data = parseObject(row.data);
    if (!matchesFileCard({ id: itemId, type: row.type, data }, itemId, ref.attachment_id)) return null;
    if (!['canvas', 'unsorted'].includes(row.section)) return null;
    return {
      itemId,
      boardId: ref.board_id,
      containerId: null,
      section: row.section,
      namespace: ref.board_owner_id === actorId ? 'owner' : 'shared'
    };
  }

  const parent = db.query(`SELECT type, section, data FROM board_items_v2
    WHERE board_id = ? AND id = ?`).get(ref.board_id, ref.container_id);
  if (!parent || parent.type !== 'column' || !['canvas', 'unsorted'].includes(parent.section)) return null;
  const parentData = parseObject(parent.data);
  if (!Array.isArray(parentData?.cards)) return null;
  const matches = parentData.cards.filter((card: any) => matchesFileCard(card, itemId, ref.attachment_id));
  if (matches.length !== 1) return null;

  return {
    itemId,
    boardId: ref.board_id,
    containerId: ref.container_id,
    section: parent.section,
    namespace: ref.board_owner_id === actorId ? 'owner' : 'shared'
  };
};
