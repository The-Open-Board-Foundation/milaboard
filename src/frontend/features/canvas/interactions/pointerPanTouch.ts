import { createDragEdgeScroll } from './dragEdgeScroll';
import { useCallback, useEffect, useLayoutEffect } from 'react';
import { isCanvasNavigationTargetExcluded } from '../navigationGuards';
import { isImageResizeUnlockModifierDown } from '../../../../cards/link/linkResize';
import { movedCanvasTouch } from '../canvasTouchGestures';
import { hasCurrentInteractionScope, type PointerContext } from './pointerContext';

export function useTouchCandidate({
  touchScrollCooldownUntilRef, touchCandidateRef, dragStateRef, rafRef, pendingMoveRef,
  cancelLiveDrawingStroke, boardRef, finishInteraction, setCursorMode, onDragEnd, handlePointerCancelRef,
  latest, handlePointerMoveRef
}: Pick<PointerContext,
  'touchScrollCooldownUntilRef' | 'touchCandidateRef' | 'dragStateRef' | 'rafRef' | 'pendingMoveRef' |
  'cancelLiveDrawingStroke' | 'boardRef' | 'finishInteraction' | 'setCursorMode' | 'onDragEnd' |
  'handlePointerCancelRef' | 'latest' | 'handlePointerMoveRef'
>) {
  useEffect(() => {
    const markTouchScroll = (event: any) => {
      if (event.target?.hasAttribute?.('data-ignore-touch-scroll')) return;
      touchScrollCooldownUntilRef.current = performance.now() + 100;
    };
    window.addEventListener('scroll', markTouchScroll, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', markTouchScroll, true);
  }, [touchScrollCooldownUntilRef]);

  const clearTouchCandidate = useCallback((pointerId?: any) => {
    const candidate: any = touchCandidateRef.current;
    if (!candidate || (pointerId !== undefined && candidate.pointerId !== pointerId)) return null;
    touchCandidateRef.current = null;
    clearTimeout(candidate.timer);
    window.removeEventListener('touchmove', candidate.onTouchMove, true);
    window.removeEventListener('touchstart', candidate.onTouchStart, true);
    window.removeEventListener('touchcancel', candidate.onTouchCancel, true);
    candidate.target?.removeEventListener('touchmove', candidate.onTouchMove, true);
    candidate.target?.removeEventListener('touchcancel', candidate.onTouchCancel, true);
    window.removeEventListener('scroll', candidate.onScroll, true);
    return candidate;
  }, [touchCandidateRef]);

  const cancelCurrentDrawingPath = useCallback(() => {
    const activeDrag = dragStateRef.current;
    if (activeDrag?.type !== 'drawing') return false;
    clearTouchCandidate(activeDrag.pointerId);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    pendingMoveRef.current = null;
    cancelLiveDrawingStroke();
    if (activeDrag.pointerId !== undefined) {
      try {
        if (boardRef.current?.hasPointerCapture(activeDrag.pointerId)) boardRef.current.releasePointerCapture(activeDrag.pointerId);
      } catch { /* Pointer capture may already be released. */ }
    }
    dragStateRef.current = null;
    finishInteraction(activeDrag);
    setCursorMode('auto');
    onDragEnd?.();
    return true;
  }, [boardRef, cancelLiveDrawingStroke, clearTouchCandidate, dragStateRef, finishInteraction, onDragEnd, pendingMoveRef, rafRef, setCursorMode]);

  const scheduleTouchCandidate = useCallback((event: any, delayMs: any, activate: any) => {
    if (performance.now() < touchScrollCooldownUntilRef.current) return;
    if (touchCandidateRef.current) {
      const existing: any = touchCandidateRef.current;
      const wasActive = existing.activated;
      clearTouchCandidate(existing.pointerId);
      if (wasActive) handlePointerCancelRef.current?.({ pointerId: existing.pointerId });
      return;
    }
    const target = event.target instanceof Node
      ? event.target
      : event.target?.parentNode || null;
    const handledTouchEvents = new WeakSet();
    const candidate: any = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      touchIdentifier: undefined,
      target,
      startX: event.clientX,
      startY: event.clientY,
      deadlineAt: performance.now() + delayMs,
      boardIdentity: latest.current.boardIdentity,
      boardKey: latest.current.boardKey,
      actorKey: latest.current.actorKey,
      activated: false,
      acceptedTouchMove: false,
      timer: 0,
      activate,
      onTouchMove: null,
      onTouchStart: null,
      onTouchCancel: null
    };
    candidate.activateWhenReady = () => {
      if (touchCandidateRef.current !== candidate) return false;
      if (candidate.activated) return true;
      clearTimeout(candidate.timer);
      candidate.timer = 0;
      const state = latest.current.stateRef?.current;
      const inScope = candidate.boardIdentity === latest.current.boardIdentity
        && candidate.boardKey === latest.current.boardKey
        && candidate.actorKey === latest.current.actorKey
        && latest.current.canInteract
        && (!state || (state.boardKey === candidate.boardKey
          && state.loadedBoardKey === candidate.boardKey
          && state.actorIdentity === candidate.actorKey
          && state.boardLoaded && !state.isReadOnly));
      if (!inScope) {
        clearTouchCandidate(candidate.pointerId);
        return false;
      }
      candidate.activated = true;
      candidate.activate();
      if (dragStateRef.current?.pointerId !== candidate.pointerId) {
        candidate.activated = false;
        clearTouchCandidate(candidate.pointerId);
        return false;
      }
      return true;
    };
    const cancelForMultitouch = () => {
      const wasActive = candidate.activated;
      clearTouchCandidate(candidate.pointerId);
      if (wasActive) handlePointerCancelRef.current?.({ pointerId: candidate.pointerId });
    };
    const shouldHandleTouchEvent = (touchEvent: any) => {
      if (touchCandidateRef.current !== candidate || handledTouchEvents.has(touchEvent)) return false;
      handledTouchEvents.add(touchEvent);
      return true;
    };
    candidate.onTouchMove = (touchEvent: any) => {
      if (!shouldHandleTouchEvent(touchEvent)) return;
      if (touchEvent.touches.length !== 1) {
        cancelForMultitouch();
        return;
      }
      const touch = touchEvent.touches[0];
      if (candidate.touchIdentifier !== undefined && touch.identifier !== candidate.touchIdentifier) {
        cancelForMultitouch();
        return;
      }
      if (!candidate.activated) {
        if (movedCanvasTouch(candidate.startX, candidate.startY, touch.clientX, touch.clientY)) {
          if (performance.now() < candidate.deadlineAt) {
            clearTouchCandidate(candidate.pointerId);
            return;
          }
          if (!candidate.activateWhenReady()) return;
        }
        if (!candidate.activated) return;
      }
      touchEvent.preventDefault();
      candidate.acceptedTouchMove = true;
      handlePointerMoveRef.current?.({
        pointerId: candidate.pointerId,
        pointerType: 'touch',
        clientX: touch.clientX,
        clientY: touch.clientY,
        altKey: false,
        shiftKey: Boolean(touchEvent.shiftKey)
      });
    };
    candidate.onTouchCancel = (touchEvent: any) => {
      if (!shouldHandleTouchEvent(touchEvent)) return;
      const wasActive = candidate.activated;
      clearTouchCandidate(candidate.pointerId);
      if (wasActive) handlePointerCancelRef.current?.({ pointerId: candidate.pointerId });
    };
    candidate.onTouchStart = (touchEvent: any) => {
      if (touchCandidateRef.current !== candidate) return;
      if (touchEvent.touches.length !== 1) {
        cancelForMultitouch();
        return;
      }
      candidate.touchIdentifier = touchEvent.touches[0].identifier;
    };
    candidate.onScroll = (event: any) => {
      if (touchCandidateRef.current !== candidate) return;
      if (event.target?.hasAttribute?.('data-ignore-touch-scroll')) return;
      const wasActive = candidate.activated;
      clearTouchCandidate(candidate.pointerId);
      if (wasActive) handlePointerCancelRef.current?.({ pointerId: candidate.pointerId });
    };
    touchCandidateRef.current = candidate;
    window.addEventListener('touchmove', candidate.onTouchMove, { capture: true, passive: false });
    window.addEventListener('touchstart', candidate.onTouchStart, true);
    window.addEventListener('touchcancel', candidate.onTouchCancel, true);
    target?.addEventListener('touchmove', candidate.onTouchMove, { capture: true, passive: false });
    target?.addEventListener('touchcancel', candidate.onTouchCancel, true);
    window.addEventListener('scroll', candidate.onScroll, { capture: true, passive: true });
    candidate.timer = window.setTimeout(candidate.activateWhenReady, delayMs);
  }, [clearTouchCandidate, dragStateRef, handlePointerCancelRef, handlePointerMoveRef, latest, touchCandidateRef, touchScrollCooldownUntilRef]);

  return { clearTouchCandidate, cancelCurrentDrawingPath, scheduleTouchCandidate };
}

export function usePointerModifiers({
  dragStateRef, pendingMoveRef, handlePointerMoveRef, setResizeModifierRevision, latest, spacePressedRef,
  boardRef
}: Pick<PointerContext,
  'dragStateRef' | 'pendingMoveRef' | 'handlePointerMoveRef' | 'setResizeModifierRevision' | 'latest' |
  'spacePressedRef' | 'boardRef'
>) {
  useEffect(() => {
    const updateDragModifiers = (event: any) => {
      const activeDrag = dragStateRef.current;
      if (activeDrag?.type === 'linking' || activeDrag?.type === 'anchor_arrow' || activeDrag?.type === 'drag') {
        const isDown = event.shiftKey;
        if (activeDrag.shiftKey === isDown) return;
        activeDrag.shiftKey = isDown;
        const pointer = pendingMoveRef.current || activeDrag.lastPointer;
        if (pointer) handlePointerMoveRef.current?.({
          ...pointer,
          pointerId: activeDrag.pointerId,
          shiftKey: isDown
        });
        return;
      }
      if (!activeDrag?.linkImageMediaModel) return;
      const modifierDown = isImageResizeUnlockModifierDown(event);
      if (activeDrag.imageResizeModifierDown === modifierDown) return;
      activeDrag.imageResizeModifierDown = modifierDown;
      setResizeModifierRevision(revision => revision + 1);
      const pointer = activeDrag.latestResizePointer;
      if (!pointer) return;
      handlePointerMoveRef.current?.({
        ...pointer,
        pointerId: activeDrag.pointerId,
        ctrlKey: Boolean(event.ctrlKey),
        metaKey: Boolean(event.metaKey)
      });
    };
    const handleKeyDown = (event: any) => {
      updateDragModifiers(event);
      if (event.code !== 'Space' || event.repeat || event.defaultPrevented || !latest.current.canNavigate
          || latest.current.drawingMode || latest.current.contextMenuVisible || dragStateRef.current
          || isCanvasNavigationTargetExcluded(event.target)) return;
      spacePressedRef.current = true;
      const board = boardRef.current;
      if (board?.matches(':hover') || (event.target instanceof Node && board?.contains(event.target))) event.preventDefault();
    };
    const handleKeyUp = (event: any) => {
      updateDragModifiers(event);
      if (event.code === 'Space') spacePressedRef.current = false;
    };
    const handleWindowBlur = () => {
      spacePressedRef.current = false;
      if (dragStateRef.current?.linkImageMediaModel) dragStateRef.current.imageResizeModifierDown = false;
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [boardRef, dragStateRef, handlePointerMoveRef, latest, pendingMoveRef, setResizeModifierRevision, spacePressedRef]);
}

export function useSpacePan({
  spacePressedRef, latest, dragStateRef, spacePanPointerIdsRef, beginInteraction, setCursorMode, boardRef,
  suppressSpaceDoubleClickUntilRef
}: Pick<PointerContext,
  'spacePressedRef' | 'latest' | 'dragStateRef' | 'spacePanPointerIdsRef' | 'beginInteraction' |
  'setCursorMode' | 'boardRef' | 'suppressSpaceDoubleClickUntilRef'
>) {
  const handleSpacePanPointerDown = useCallback((e: any) => {
    if (e.button !== 0 || !spacePressedRef.current || !latest.current.canNavigate
        || latest.current.drawingMode || latest.current.contextMenuVisible || dragStateRef.current
        || isCanvasNavigationTargetExcluded(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    spacePanPointerIdsRef.current.add(e.pointerId);
    beginInteraction('pan', { startX: e.clientX, startY: e.clientY, pointerId: e.pointerId, spacePan: true });
    setCursorMode('grabbing');
    try {
      boardRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Window tracking keeps the pan active if capture is unavailable.
    }
  }, [beginInteraction, boardRef, dragStateRef, latest, setCursorMode, spacePanPointerIdsRef, spacePressedRef]);

  const suppressSpacePanClick = useCallback((event: any) => {
    const nativeEvent = event.nativeEvent || event;
    const pointerId = nativeEvent.pointerId;
    if (pointerId !== undefined && spacePanPointerIdsRef.current.has(pointerId)) {
      spacePanPointerIdsRef.current.delete(pointerId);
      if (nativeEvent.detail > 1) suppressSpaceDoubleClickUntilRef.current = Date.now() + 100;
      event.preventDefault();
      event.stopPropagation();
    } else if (nativeEvent.detail <= 1) {
      suppressSpaceDoubleClickUntilRef.current = 0;
    }
  }, [spacePanPointerIdsRef, suppressSpaceDoubleClickUntilRef]);

  const suppressSpacePanDoubleClick = useCallback((event: any) => {
    if (Date.now() > suppressSpaceDoubleClickUntilRef.current) return;
    suppressSpaceDoubleClickUntilRef.current = 0;
    event.preventDefault();
    event.stopPropagation();
  }, [suppressSpaceDoubleClickUntilRef]);

  return { handleSpacePanPointerDown, suppressSpacePanClick, suppressSpacePanDoubleClick };
}

export function movePan({
  move, activeDrag, setTransform, dragStateRef
}: Pick<PointerContext,
  'move' | 'activeDrag' | 'setTransform' | 'dragStateRef'
>) {
  const dx = move.clientX - activeDrag.startX;
  const dy = move.clientY - activeDrag.startY;
  setTransform((prev: any) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }), 'preserve', { pan: true });
  dragStateRef.current.startX = move.clientX;
  dragStateRef.current.startY = move.clientY;
}

export function useDragEdgeScroll({
  canInteract, panByDragEdge, boardRef, dragStateRef, boardIdentity, latest, processPointerMoveRef,
  dragEdgeScrollRef
}: Pick<PointerContext,
  'canInteract' | 'panByDragEdge' | 'boardRef' | 'dragStateRef' | 'boardIdentity' | 'latest' |
  'processPointerMoveRef' | 'dragEdgeScrollRef'
>) {
  useLayoutEffect(() => {
    if (!canInteract || !panByDragEdge) return;
    const edgeScroll = createDragEdgeScroll({
      getCanvas: () => boardRef.current,
      getUnsorted: () => dragStateRef.current?.type === 'drag' ? document.getElementById('unsorted-dropzone') : null,
      isActive: () => {
        const drag = dragStateRef.current;
        return (drag?.type === 'drag' || drag?.type === 'marquee') && drag.boardIdentity === boardIdentity
          && hasCurrentInteractionScope(latest.current, drag);
      },
      panBy: panByDragEdge,
      onScroll: point => processPointerMoveRef.current?.({ ...point, shiftKey: dragStateRef.current?.shiftKey })
    });
    dragEdgeScrollRef.current = edgeScroll;
    return () => {
      edgeScroll.stop();
      dragEdgeScrollRef.current = null;
    };
  }, [boardIdentity, boardRef, canInteract, dragEdgeScrollRef, dragStateRef, latest, panByDragEdge, processPointerMoveRef]);
}

export function useUnsortedReplay({
  dragStateRef, isUnsortedOpen, processPointerMoveRef
}: Pick<PointerContext,
  'dragStateRef' | 'isUnsortedOpen' | 'processPointerMoveRef'
>) {
  useLayoutEffect(() => {
    const drag = dragStateRef.current;
    if (isUnsortedOpen && drag?.type === 'drag' && drag.lastOverUnsorted) {
      processPointerMoveRef.current?.({ clientX: drag.pointerClientX, clientY: drag.pointerClientY, shiftKey: drag.shiftKey });
    }
  }, [dragStateRef, isUnsortedOpen, processPointerMoveRef]);

  useEffect(() => {
    const refreshPreviewAfterScroll = () => {
      const activeDrag = dragStateRef.current;
      const root = document.getElementById('unsorted-dropzone');
      if (activeDrag?.type !== 'drag' || !root) return;
      const rect = root.getBoundingClientRect();
      const { pointerClientX: clientX, pointerClientY: clientY } = activeDrag;
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return;
      processPointerMoveRef.current?.({ clientX, clientY, shiftKey: activeDrag.shiftKey });
    };
    window.addEventListener('scroll', refreshPreviewAfterScroll, true);
    return () => window.removeEventListener('scroll', refreshPreviewAfterScroll, true);
  }, [dragStateRef, processPointerMoveRef]);
}
