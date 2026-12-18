import type { useBoardReferenceToolbarDrop } from '../features/boards/useBoardReferenceToolbarDrop';
import { useToolbarDragEdgeScroll } from '../tools/useToolbarDragEdgeScroll';
import { useRef, useEffect, useCallback } from 'react';
import { getBoardReferenceId } from '../lib/boardReferences';
import { resolveToolbarType, isSupportedUnsortedToolbarDrop } from '../tools/registry';
import { findWorkspaceItem } from './workspaceDrop';

interface WorkspaceToolbarHoverOptions {
  toolbarDragState: any;
  boardLoaded: boolean;
  loadedBoardKey: any;
  coordinatorBoardKey: string;
  workspaceActorIdentity: any;
  toolbarAuthUserId: any;
  isReadOnly: boolean;
  boardRef: React.RefObject<any>;
  panByDragEdge: (dx: number, dy: number) => boolean;
  toolbarDwellCancelRef: React.RefObject<any>;
  boardDropHoverRef: React.RefObject<any>;
  setDropTargetBoardItemId: React.Dispatch<React.SetStateAction<null>>;
  stateRef: React.RefObject<any>;
  setDropTargetColumnId: (id: string | null, index?: number | null) => void;
  boardReferenceToolbarDrop: ReturnType<typeof useBoardReferenceToolbarDrop>;
  toolbarDwellScheduleRef: React.RefObject<any>;
  toolbarDragStateRef: React.RefObject<any>;
  clearToolbarDrag: () => void;
}

export function useWorkspaceToolbarHover({
  toolbarDragState, boardLoaded, loadedBoardKey, coordinatorBoardKey, workspaceActorIdentity, toolbarAuthUserId,
  isReadOnly, boardRef, panByDragEdge, toolbarDwellCancelRef, boardDropHoverRef, setDropTargetBoardItemId,
  stateRef, setDropTargetColumnId, boardReferenceToolbarDrop, toolbarDwellScheduleRef, toolbarDragStateRef,
  clearToolbarDrag
}: WorkspaceToolbarHoverOptions) {
  function getToolbarDragScope() {
    const rawType: unknown = toolbarDragState?.type;
    const nativeToolbarDragType = typeof rawType === 'string' && boardLoaded && loadedBoardKey === coordinatorBoardKey
      && toolbarDragState?.actorIdentity === workspaceActorIdentity
      && toolbarDragState?.authUserId === toolbarAuthUserId
      && (toolbarDragState?.boardKey === coordinatorBoardKey || toolbarDragState?.authorizedTargetKey === coordinatorBoardKey)
      ? rawType
      : null;
    const activeToolbarDragType = nativeToolbarDragType && isSupportedUnsortedToolbarDrop(nativeToolbarDragType)
      ? nativeToolbarDragType : null;
    const activeToolbarDragToken = activeToolbarDragType ? toolbarDragState.token : null;
    const nativeToolbarDragToken = nativeToolbarDragType ? toolbarDragState.token : null;
    const preserveToolbarDragSource = toolbarDragState?.actorIdentity === workspaceActorIdentity
      && toolbarDragState?.authUserId === toolbarAuthUserId
      && toolbarDragState?.authorizedTargetKey === coordinatorBoardKey;
    return { activeToolbarDragType, activeToolbarDragToken, nativeToolbarDragToken, preserveToolbarDragSource };
  }

  const { activeToolbarDragType, activeToolbarDragToken, nativeToolbarDragToken, preserveToolbarDragSource } = getToolbarDragScope();
  const activeToolbarDropType = activeToolbarDragType ? toolbarDragState?.creation?.type ?? resolveToolbarType(activeToolbarDragType) : null;
  const toolbarEdgeScroll = useToolbarDragEdgeScroll(
    nativeToolbarDragToken && !isReadOnly ? `${coordinatorBoardKey}:${nativeToolbarDragToken}` : null, boardRef, panByDragEdge
  );
  const clearBoardDropHover = useCallback(() => {
    toolbarDwellCancelRef.current?.();
    boardDropHoverRef.current = { request: boardDropHoverRef.current.request + 1, itemId: null, containerId: null, targetId: null, token: null };
    setDropTargetBoardItemId(null);
  }, [boardDropHoverRef, setDropTargetBoardItemId, toolbarDwellCancelRef]);
  const updateBoardDropHover = useCallback((itemId: any, rawType: any, token: any, containerId: any = null, canvasColumnIndex: number | null = null) => {
    const source: any = stateRef.current;
    const reference = findWorkspaceItem(source?.allItems, itemId);
    const targetId = getBoardReferenceId(reference);
    if (!source || !reference || !targetId || !isSupportedUnsortedToolbarDrop(rawType)
        || source.stableBoardId === targetId) {
      clearBoardDropHover();
      const isCurrentNestedCard = containerId && source?.allItems?.some((item: any) => item?.id === containerId
        && item.type === 'column' && item.data?.cards?.some((card: any) => card?.id === itemId));
      const writableSource = source?.boardLoaded && source.loadedBoardKey === source.boardKey
        && ['owner', 'editor'].includes(source.accessRole) && !source.isReadOnly && !source.boardTrashed;
      if (canvasColumnIndex !== null && writableSource && isSupportedUnsortedToolbarDrop(rawType) && isCurrentNestedCard) {
        setDropTargetColumnId(containerId, canvasColumnIndex);
      }
      return;
    }
    if (boardDropHoverRef.current.itemId !== itemId || boardDropHoverRef.current.containerId !== containerId
        || boardDropHoverRef.current.token !== token) {
      setDropTargetBoardItemId(null);
    }
    const request = boardDropHoverRef.current.request + 1;
    boardDropHoverRef.current = { request, itemId, containerId, targetId, token };
    const acceptedPromise = boardReferenceToolbarDrop.canDrop({ itemId, boardId: targetId, rawType, containerId });
    toolbarDwellScheduleRef.current?.({ itemId, boardId: targetId, rawType, containerId, token,
      hasNavigated: toolbarDragStateRef.current?.hasNavigated === true }, acceptedPromise);
    void acceptedPromise.then(allowed => {
      const current = boardDropHoverRef.current;
      if (current.request !== request || current.itemId !== itemId || current.containerId !== containerId
          || current.targetId !== targetId || current.token !== token) return;
      setDropTargetBoardItemId(allowed ? itemId : null);
      const isCurrentNestedCard = containerId && stateRef.current?.allItems?.some((item: any) => item?.id === containerId
        && item.type === 'column' && item.data?.cards?.some((card: any) => card?.id === itemId));
      if (!allowed && canvasColumnIndex !== null && isCurrentNestedCard) {
        setDropTargetColumnId(containerId, canvasColumnIndex);
      } else {
        setDropTargetColumnId(null);
      }
    });
  }, [boardDropHoverRef, boardReferenceToolbarDrop, clearBoardDropHover, setDropTargetBoardItemId, setDropTargetColumnId, stateRef, toolbarDragStateRef, toolbarDwellScheduleRef]);
  const toolbarActorIdentity = (() => workspaceActorIdentity || '')();
  const toolbarScopeRef = useRef({ boardKey: coordinatorBoardKey, actorIdentity: toolbarActorIdentity, authUserId: toolbarAuthUserId });
  useEffect(() => {
    const previous = toolbarScopeRef.current;
    const changed = previous.boardKey !== coordinatorBoardKey || previous.actorIdentity !== toolbarActorIdentity
      || previous.authUserId !== toolbarAuthUserId;
    if (changed) {
      setDropTargetColumnId(null);
      const session: any = toolbarDragStateRef.current;
      const authorizedTransition = previous.actorIdentity === toolbarActorIdentity
        && previous.authUserId === toolbarAuthUserId
        && session?.actorIdentity === toolbarActorIdentity
        && session?.authUserId === toolbarAuthUserId
        && session?.authorizedFromBoardKey === previous.boardKey
        && session?.authorizedTargetKey === coordinatorBoardKey;
      if (!authorizedTransition) {
        clearToolbarDrag();
        clearBoardDropHover();
        boardReferenceToolbarDrop.clearPermissionCache();
      }
      toolbarScopeRef.current = { boardKey: coordinatorBoardKey, actorIdentity: toolbarActorIdentity, authUserId: toolbarAuthUserId };
    }
  }, [boardReferenceToolbarDrop, clearBoardDropHover, clearToolbarDrag, coordinatorBoardKey, setDropTargetColumnId, toolbarActorIdentity, toolbarAuthUserId, toolbarDragStateRef]);
  useEffect(() => () => {
    clearToolbarDrag();
    clearBoardDropHover();
    boardReferenceToolbarDrop.clearPermissionCache();
  }, [boardReferenceToolbarDrop, clearBoardDropHover, clearToolbarDrag]);
  useEffect(() => {
    if (!toolbarDragState?.token) return undefined;
    const clear = () => {
      clearToolbarDrag();
      clearBoardDropHover();
      boardReferenceToolbarDrop.clearPermissionCache();
    };
    let dropCleanup: ReturnType<typeof setTimeout> | undefined;
    const clearAfterDrop = () => {
      const token = toolbarDragState.token;
      clearTimeout(dropCleanup);
      // The drop handler still needs the session during event propagation.
      dropCleanup = setTimeout(() => {
        if (toolbarDragStateRef.current?.token === token) clear();
      }, 0);
    };
    const clearOnEscape = (event: any) => {
      if (event.key === 'Escape') clear();
    };
    window.addEventListener('dragend', clear, true);
    window.addEventListener('drop', clearAfterDrop, true);
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', clear);
    window.addEventListener('keydown', clearOnEscape, true);
    return () => {
      window.removeEventListener('dragend', clear, true);
      window.removeEventListener('drop', clearAfterDrop, true);
      clearTimeout(dropCleanup);
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', clear);
      window.removeEventListener('keydown', clearOnEscape, true);
    };
  }, [toolbarDragState?.token, boardReferenceToolbarDrop, clearBoardDropHover, clearToolbarDrag, toolbarDragStateRef]);

  return {
    toolbarActorIdentity, clearBoardDropHover, activeToolbarDragToken, activeToolbarDropType, updateBoardDropHover,
    nativeToolbarDragToken, toolbarEdgeScroll, activeToolbarDragType, preserveToolbarDragSource
  };
}
