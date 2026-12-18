import { isOutsideDragViewport } from './dragEdgeScroll';
import { useCallback, useEffect, useLayoutEffect } from 'react';
import { clearPendingDirectDragMotion } from '../useDragVisualMotion';
import { restoreCancelledInteraction } from './boardState';
import { hasCurrentInteractionScope, type PointerContext } from './pointerContext';

export function usePointerCancellation({
  latest: latestRef, setAllItems, setItems, setSelectedItemIds, setNestedSelection, setDrawingMode, setTransform,
  boardRef, touchCandidateRef, clearTouchCandidate, dragStateRef, handlePointerUp, spacePressedRef,
  spacePanPointerIdsRef, rafRef, pendingMoveRef, cancelLiveDrawingStroke, clearLiveDrawingStroke,
  liveLinkRef, finishInteraction, onDragEnd, setSelectionBox, setCursorMode, setIsDraggingOverTrash,
  setIsDraggingOverUnsorted, setUnsortedItemDropPreview, setDropTargetColumnId, clearTodoDropIndicator,
  handlePointerCancelRef
}: Pick<PointerContext,
  'latest' | 'setAllItems' | 'setItems' | 'setSelectedItemIds' | 'setNestedSelection' | 'setDrawingMode' |
  'setTransform' | 'boardRef' | 'touchCandidateRef' | 'clearTouchCandidate' | 'dragStateRef' |
  'handlePointerUp' | 'spacePressedRef' | 'spacePanPointerIdsRef' | 'rafRef' | 'pendingMoveRef' |
  'cancelLiveDrawingStroke' | 'clearLiveDrawingStroke' | 'liveLinkRef' | 'finishInteraction' | 'onDragEnd' |
  'setSelectionBox' | 'setCursorMode' | 'setIsDraggingOverTrash' | 'setIsDraggingOverUnsorted' |
  'setUnsortedItemDropPreview' | 'setDropTargetColumnId' | 'clearTodoDropIndicator' |
  'handlePointerCancelRef'
>) {
  const handlePointerCancel = useCallback((event?: any) => {
    const isCurrentWriteScope = (activeDrag: any) => activeDrag.boardIdentity === latestRef.current.boardIdentity
      && hasCurrentInteractionScope(latestRef.current, activeDrag, activeDrag.type !== 'pan');

    const rollBackLostScope = (activeDrag: any) => {
      if (activeDrag.interactionToken != null && activeDrag.restoreInteractionItems
          && (!latestRef.current.canInteract || !isCurrentWriteScope(activeDrag))) {
        activeDrag.restoreInteractionItems(activeDrag.boardKey, activeDrag.interactionToken);
      }
    };

    const restoreCancelledItems = (activeDrag: any) => {
      if (activeDrag.allItemsBefore) {
        const restore = (current: any) => {
          if (latestRef.current.boardIdentity !== activeDrag.boardIdentity) return current;
          return restoreCancelledInteraction(current, {
            ...activeDrag,
            itemsBefore: activeDrag.allItemsBefore
          });
        };
        if (isCurrentWriteScope(activeDrag) || activeDrag.interactionToken == null) setAllItems(restore);
      } else if (activeDrag.itemsBefore && isCurrentWriteScope(activeDrag)) {
        setItems((current: any) => restoreCancelledInteraction(current, activeDrag));
      }
    };

    const restoreCancelledState = (activeDrag: any) => {
      restoreCancelledItems(activeDrag);
      if (activeDrag.selectedBefore) setSelectedItemIds(activeDrag.selectedBefore);
      setNestedSelection?.(activeDrag.nestedSelectionBefore || null);
      if (activeDrag.drawingHistoryBefore) latestRef.current.restoreDrawingHistory?.(activeDrag.drawingHistoryBefore);
      else if (Object.prototype.hasOwnProperty.call(activeDrag, 'drawingBefore')) setDrawingMode(() => activeDrag.drawingBefore);
      if (activeDrag.type === 'pan') setTransform(activeDrag.transformBefore, 'preserve', { pan: true });
    };

    const releaseCancelledPointer = (activeDrag: any) => {
      if (activeDrag.pointerId === undefined) return;
      try {
        if (boardRef.current?.hasPointerCapture(activeDrag.pointerId)) boardRef.current.releasePointerCapture(activeDrag.pointerId);
      } catch { /* Pointer capture may already be released. */ }
    };

    const clearCancelledTouchCandidate = () => {
      const touchCandidate: any = touchCandidateRef.current;
      if (touchCandidate && (event?.pointerId === undefined || touchCandidate.pointerId === event.pointerId)) {
        clearTouchCandidate(touchCandidate.pointerId);
      }
    };

    const isOtherPointer = (activeDrag: any) => event?.pointerId !== undefined
      && activeDrag.pointerId !== undefined && event.pointerId !== activeDrag.pointerId;

    clearCancelledTouchCandidate();
    const activeDrag = dragStateRef.current;
    if (!activeDrag || isOtherPointer(activeDrag)) return;
    rollBackLostScope(activeDrag);
    // Native pointer cancellation ends a pen path. Scope loss and explicit
    // cancellation still roll back through the paths below.
    if (activeDrag.type === 'drawing' && event?.type === 'pointercancel') {
      handlePointerUp(event);
      return;
    }
    if (activeDrag.spacePan) {
      spacePressedRef.current = false;
      spacePanPointerIdsRef.current.delete(activeDrag.pointerId);
    }
    clearPendingDirectDragMotion();
    if (activeDrag.boardIdentity === latestRef.current.boardIdentity) restoreCancelledState(activeDrag);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    pendingMoveRef.current = null;
    releaseCancelledPointer(activeDrag);
    if (activeDrag.type === 'drawing') cancelLiveDrawingStroke();
    else clearLiveDrawingStroke();
    if (liveLinkRef.current) liveLinkRef.current.setAttribute('d', '');
    latestRef.current.boardItemDrop?.clear?.();
    dragStateRef.current = null;
    finishInteraction(activeDrag);
    onDragEnd?.();
    setSelectionBox(null);
    setCursorMode('auto');
    setIsDraggingOverTrash(false);
    setIsDraggingOverUnsorted(false);
    setUnsortedItemDropPreview?.(null);
    setDropTargetColumnId(null);
    clearTodoDropIndicator();
  }, [dragStateRef, latestRef, rafRef, pendingMoveRef, cancelLiveDrawingStroke, clearLiveDrawingStroke, liveLinkRef, finishInteraction, onDragEnd, setSelectionBox, setCursorMode, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setUnsortedItemDropPreview, setDropTargetColumnId, clearTodoDropIndicator, setAllItems, setItems, setSelectedItemIds, setNestedSelection, setDrawingMode, setTransform, boardRef, touchCandidateRef, clearTouchCandidate, handlePointerUp, spacePressedRef, spacePanPointerIdsRef]);

  useLayoutEffect(() => {
    handlePointerCancelRef.current = handlePointerCancel;
  }, [handlePointerCancel, handlePointerCancelRef]);

  return handlePointerCancel;
}

export function useWindowTracking({
  dragStateRef, touchCandidateRef, boardIdentity, boardKey, actorKey, canInteract, latest,
  clearTouchCandidate, spacePressedRef, handlePointerCancel, canNavigate, handlePointerUp,
  handlePointerMove, pendingMoveRef, dragEdgeScrollRef, boardRef
}: Pick<PointerContext,
  'dragStateRef' | 'touchCandidateRef' | 'boardIdentity' | 'boardKey' | 'actorKey' | 'canInteract' | 'latest' |
  'clearTouchCandidate' | 'spacePressedRef' | 'handlePointerCancel' | 'canNavigate' | 'handlePointerUp' |
  'handlePointerMove' | 'pendingMoveRef' | 'dragEdgeScrollRef' | 'boardRef'
>) {
  // Drags that must keep tracking outside the canvas element: link/arrow drags
  // (pointer capture can miss fast drags) and item drags, which need to reach
  // overlays that paint above the canvas (sidebar trash, unsorted panel);
  // their events bubble to window, not through the canvas.
  const isWindowTracked = useCallback(() => {
    const type = dragStateRef.current?.type;
    return Boolean(touchCandidateRef.current) || type === 'pan' || type === 'linking' || type === 'curve_arrow' || type === 'anchor_arrow' || type === 'move_arrow'
      || type === 'drag' || type === 'drag_pickup' || type === 'card_pickup';
  }, [dragStateRef, touchCandidateRef]);

  useEffect(() => {
    const candidate: any = touchCandidateRef.current;
    if (candidate && (candidate.boardIdentity !== boardIdentity
        || candidate.boardKey !== boardKey || candidate.actorKey !== actorKey
        || !canInteract || !hasCurrentInteractionScope(latest.current, {
          boardKey: candidate.boardKey,
          actorKey: candidate.actorKey
        }))) {
      clearTouchCandidate(candidate.pointerId);
    }
    if (dragStateRef.current && dragStateRef.current.boardIdentity !== boardIdentity) {
      spacePressedRef.current = false;
      handlePointerCancel();
    } else if (!canNavigate && dragStateRef.current?.type === 'pan') {
      handlePointerCancel();
    } else if (!canInteract && dragStateRef.current && dragStateRef.current.type !== 'pan') {
      handlePointerCancel();
    }
  }, [boardIdentity, boardKey, actorKey, canInteract, canNavigate, dragStateRef, handlePointerCancel, clearTouchCandidate, touchCandidateRef, latest, spacePressedRef]);

  useEffect(() => {
    const handleWindowBlur = () => {
      spacePressedRef.current = false;
      handlePointerCancel();
    };
    window.addEventListener('blur', handleWindowBlur);
    return () => window.removeEventListener('blur', handleWindowBlur);
  }, [handlePointerCancel, spacePressedRef]);

  // The canvas ends most interactions when the pointer leaves it, but
  // window-tracked drags survive the crossing (that's the whole point).
  const handlePointerLeave = useCallback((e: any) => {
    if (!isWindowTracked()) handlePointerUp(e);
  }, [isWindowTracked, handlePointerUp]);

  useEffect(() => {
    const handleWindowPointerMove = (e: any) => { if (isWindowTracked()) handlePointerMove(e); };
    const handleWindowPointerUp = (e: any) => { if (isWindowTracked()) handlePointerUp(e); };
    const handleWindowPointerCancel = (event: any) => handlePointerCancel(event);
    const handleWindowPointerOut = (event: PointerEvent) => {
      if (!event.relatedTarget && isOutsideDragViewport(event) && dragStateRef.current?.pointerId === event.pointerId) {
        pendingMoveRef.current = null;
        dragEdgeScrollRef.current?.stop();
      }
    };
    const handlePageHide = () => handlePointerCancel();
    const handleVisibilityChange = () => {
      if (document.hidden) handlePointerCancel();
    };
    const handleLostPointerCapture = (event: PointerEvent) => {
      if (event.target === boardRef.current && !boardRef.current?.hasPointerCapture(event.pointerId)) {
        handlePointerCancel(event);
      }
    };
    const handleDragEscape = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.key !== 'Escape'
          || (!dragStateRef.current && !touchCandidateRef.current)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      handlePointerCancel();
    };

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerCancel);
    window.addEventListener('pointerout', handleWindowPointerOut);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('lostpointercapture', handleLostPointerCapture);
    window.addEventListener('keydown', handleDragEscape, true);

    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerCancel);
      window.removeEventListener('pointerout', handleWindowPointerOut);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('lostpointercapture', handleLostPointerCapture);
      window.removeEventListener('keydown', handleDragEscape, true);
    };
  }, [boardRef, dragStateRef, isWindowTracked, handlePointerMove, handlePointerUp, handlePointerCancel, pendingMoveRef, dragEdgeScrollRef, touchCandidateRef]);

  return handlePointerLeave;
}
