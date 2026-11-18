import { useCallback } from 'react';
import { findBoardReference } from '../../lib/boardReferences';

/** Commit the active editor and persist a new destination before opening or sharing it. */
export function usePrepareBoardNavigation({ stateRef, operationCoordinator, prepareEditorNavigationTicket, isEditorNavigationCurrent, onBlocked }: any) {
  return useCallback(async (boardId: any) => {
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return null;
    const containsBoard = (items: any) => findBoardReference(items, boardId)?.type === 'board';
    const current = stateRef.current;
    if (!current) return null;
    const sourceBoardKey = current.boardKey;
    const sourceActor = current.actorIdentity;
    const isCurrent = () => stateRef.current?.boardKey === sourceBoardKey
      && stateRef.current?.actorIdentity === sourceActor && isEditorNavigationCurrent(ticket);

    if (containsBoard(current.allItems) && !containsBoard(current.confirmedAllItems)) {
      if (current.editingItemId === boardId && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (!isCurrent()) return null;
      }
      try {
        await operationCoordinator.flush();
      } catch {
        if (isCurrent()) onBlocked('The new board could not be saved. Your changes are kept on this board.');
        return null;
      }
      if (!isCurrent()) return null;
      const saved = operationCoordinator.getBoard(sourceBoardKey);
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending || !containsBoard(saved?.payload?.items)) {
        onBlocked(operationCoordinator.error || 'The new board is not saved yet. Your changes are kept on this board.');
        return null;
      }
    }
    return isCurrent() ? stateRef.current : null;
  }, [isEditorNavigationCurrent, onBlocked, operationCoordinator, prepareEditorNavigationTicket, stateRef]);
}
