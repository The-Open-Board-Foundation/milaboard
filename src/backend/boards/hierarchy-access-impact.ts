// Return boards whose inherited access can change after parent links change.
// Keep this separate from content changes: descendants keep their revisions.
export const hierarchyAccessImpact = (beforeBoards: any, afterBoards: any) => {
  const roots: any[] = [];
  for (const [id, after] of afterBoards) {
    const before = beforeBoards.get(id);
    if (before && (before.parentBoardId || null) !== (after.parentBoardId || null)) roots.push(id);
  }
  if (!roots.length) return [];

  const children = new Map<any, any>();
  const addGraph = (boards: any) => {
    for (const [id, board] of boards) {
      const parentId = board.parentBoardId || null;
      if (!parentId) continue;
      let childIds = children.get(parentId);
      if (!childIds) children.set(parentId, childIds = new Set<any>());
      childIds.add(id);
    }
  };
  addGraph(beforeBoards);
  addGraph(afterBoards);

  const affected = new Set<any>();
  const pending = [...roots];
  while (pending.length) {
    const id = pending.pop();
    if (affected.has(id)) continue;
    affected.add(id);
    for (const childId of children.get(id) || []) pending.push(childId);
  }
  return [...affected];
};
