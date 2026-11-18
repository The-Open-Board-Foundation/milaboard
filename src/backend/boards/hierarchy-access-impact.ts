// Return boards whose inherited access can change after parent links change.
// Keep this separate from content changes: descendants keep their revisions.
export const hierarchyAccessImpact = (beforeBoards, afterBoards) => {
  const roots = [];
  for (const [id, after] of afterBoards) {
    const before = beforeBoards.get(id);
    if (before && (before.parentBoardId || null) !== (after.parentBoardId || null)) roots.push(id);
  }
  if (!roots.length) return [];

  const children = new Map();
  const addGraph = (boards) => {
    for (const [id, board] of boards) {
      const parentId = board.parentBoardId || null;
      if (!parentId) continue;
      let childIds = children.get(parentId);
      if (!childIds) children.set(parentId, childIds = new Set());
      childIds.add(id);
    }
  };
  addGraph(beforeBoards);
  addGraph(afterBoards);

  const affected = new Set();
  const pending = [...roots];
  while (pending.length) {
    const id = pending.pop();
    if (affected.has(id)) continue;
    affected.add(id);
    for (const childId of children.get(id) || []) pending.push(childId);
  }
  return [...affected];
};
