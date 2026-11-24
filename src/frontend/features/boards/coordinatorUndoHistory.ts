import { pruneHistoryForFloors } from './recovery';

export function createCoordinatorUndoHistory(past: any, future: any, boards: any) {
  const pruneHistoryAtFloor = (payload: any) => {
    const boardId = payload?.boardId || payload?.sharedBoardId;
    const floor = payload?.historyFloor;
    if (typeof boardId !== 'string' || !Number.isSafeInteger(floor) || floor <= 0) return false;
    const pruned = pruneHistoryForFloors(past, future, { [boardId]: floor });
    if (!pruned.changed) return false;
    past.splice(0, past.length, ...pruned.past);
    future.splice(0, future.length, ...pruned.future);
    return true;
  };
  const pruneHistoryForBoardSet = (boardIds: any) => {
    if (!Array.isArray(boardIds) || boardIds.length === 0) return false;
    const targets = new Set<any>(boardIds.filter(id => typeof id === 'string' && id));
    for (const [key, board] of boards) {
      if (targets.has(key) || targets.has(board.requestId) || targets.has(board.stableId)) targets.add(board.stableId);
    }
    const keep = (entry: any) => !entry.boardIds.some((id: any) => targets.has(id));
    const nextPast = past.filter(keep);
    const nextFuture = future.filter(keep);
    if (nextPast.length === past.length && nextFuture.length === future.length) return false;
    past.splice(0, past.length, ...nextPast);
    future.splice(0, future.length, ...nextFuture);
    return true;
  };
  return { pruneHistoryAtFloor, pruneHistoryForBoardSet };
}
