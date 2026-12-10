const parseObject = (value: any) => {
  try {
    const parsed = JSON.parse(value);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const validSection = (section: any) => section === 'canvas' || section === 'unsorted';

/** Resolve the authorized placement of a board's original board card. */
function findBoardReferencePlacements(db: any, target: any, targetBoardId: any) {
  const direct = db.query(`SELECT type, section FROM board_items_v2
    WHERE board_id = ? AND id = ?`).get(target.parentBoardId, targetBoardId);
  const matches = direct?.type === 'board' && validSection(direct.section || 'canvas')
    ? [{ containerId: null as any, section: direct.section || 'canvas' }]
    : [];

  const columns = db.query(`SELECT id, section, data FROM board_items_v2
    WHERE board_id = ? AND type = 'column'`).all(target.parentBoardId);
  for (const column of columns) {
    const data = parseObject(column.data);
    if (!Array.isArray(data?.cards)) continue;
    if (data.cards.some((card: any) => card?.id === targetBoardId && card?.type === 'board')) {
      const section = column.section || 'canvas';
      if (validSection(section)) matches.push({ containerId: column.id, section });
    }
  }
  return matches;
}

export const resolveBoardReferenceLocation = ({ db, actorId, targetBoardId, getAccess }: any) => {
  const target = db.query(`SELECT id, kind, parent_board_id AS parentBoardId
    FROM boards_v2 WHERE id = ?`).get(targetBoardId);
  if (!target || target.kind !== 'board' || !target.parentBoardId) return null;

  const targetAccess = getAccess(actorId, targetBoardId);
  if (!targetAccess || targetAccess.boardId !== targetBoardId || targetAccess.trashed) return null;

  const parentAccess = getAccess(actorId, target.parentBoardId);
  if (!parentAccess || parentAccess.boardId !== target.parentBoardId
      || parentAccess.ownerId !== targetAccess.ownerId || parentAccess.trashed
      || !['owner', 'editor', 'viewer'].includes(parentAccess.role)) return null;

  const matches = findBoardReferencePlacements(db, target, targetBoardId);
  if (matches.length !== 1) return null;

  return {
    targetBoardId,
    parentBoardId: target.parentBoardId,
    containerId: matches[0].containerId,
    section: matches[0].section,
    namespace: parentAccess.role === 'owner' ? 'owner' : 'shared'
  };
};
