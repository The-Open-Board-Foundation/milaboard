import { useDragItemsGesture } from '../features/canvas/interactions/dragItemsGesture';
import { useColumnCardGesture } from '../features/canvas/interactions/columnCardGesture';
import { renderMarquee } from '../features/canvas/interactions/marqueeGesture';
import { useArrowGesture } from '../features/canvas/interactions/arrowGesture';
import { useResizeGesture } from '../features/canvas/interactions/resizeGesture';
import { createDragEdgeScroll } from '../features/canvas/interactions/dragEdgeScroll';
import { clearLineAttachmentHover } from '../../cards/arrow/lineAttachment';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { clearPendingDirectDragMotion } from '../features/canvas/useDragVisualMotion';
import { flushSync } from 'react-dom';
import { pointerEventSnapshot, type InteractionBounds } from '../features/canvas/interactions/geometry';
import { restoreCancelledInteraction } from '../features/canvas/interactions/boardState';
import { isPointerOverElement as pointerOverElement } from '../features/canvas/interactions/dropZones';
import { updateLiveStroke } from '../lib/strokes';
import { hasActiveCommentEditor } from '../../cards/comment/commentReplyDraftScopes';
import { useEditorDraftRecovery } from '../features/notes/editorDraftRecovery';
import { getSelectionTargets, type SelectionTarget } from '../features/boards/nestedSelection';
import { CANVAS_TOUCH_HOLD_MS } from '../features/canvas/canvasTouchGestures';
import { SAVE_GESTURES, getDragVisualInput, hasCurrentInteractionScope, canBeginInteraction, buildRollbackInteraction, getVisualDragOrigin, captureInteractionSnapshot } from '../features/canvas/interactions/pointerContext';
import { useTodoDropTarget, pickUpNestedCard, hoverDropTargets } from '../features/canvas/interactions/pointerContainerDrag';
import { commitCardDrop } from '../features/canvas/interactions/pointerContainerDrop';
import { useLinkResizeMeasurement, prepareResize, resizeDraggedItem, finishNoteHeightResize, commitWidthResize } from '../features/canvas/interactions/pointerResize';
import { type BoundsCache, usePointerGeometry } from '../features/canvas/interactions/pointerGeometry';
import { useTouchCandidate, usePointerModifiers, useSpacePan, movePan, useDragEdgeScroll, useUnsortedReplay } from '../features/canvas/interactions/pointerPanTouch';
import { useCanvasPointerDown, moveMarquee, finishMarquee } from '../features/canvas/interactions/pointerMarquee';
import { pickUpMixedGroup, activateItemDrag, moveDraggedItems, finishPendingDragPickup, useBoardTransfer } from '../features/canvas/interactions/pointerCardDrag';
import { moveArrow, finishArrow } from '../features/canvas/interactions/pointerArrowDrag';
import { usePointerFrame } from '../features/canvas/interactions/pointerFrame';
import { usePointerCancellation, useWindowTracking } from '../features/canvas/interactions/pointerLifecycle';

// Owns the drag state machine and every pointer handler for the board canvas.
//
// Two properties matter for performance:
// - All handlers are identity-stable: they read live values through `latest`
//   instead of closing over state, so memoized children never re-render just
//   because a handler reference changed.
// - Move events only mutate refs (drawing) or are coalesced to one state
//   update per animation frame, instead of one per pointer event (which can
//   arrive at 120Hz+).

export function usePointerInteractions({
  // Owned by the caller so other hooks (e.g. autosave) can check whether an
  // interaction is in progress.
  dragState: dragStateRef,
  setDraggedIds,
  setDraggedColumnCard,
  setDraggedTodoTask,
  setDragVisualInput,
  beginContentInteraction,
  endContentInteraction,
  canInteract = true,
  canSelectItems = true,
  canNavigate = true,
  boardRef,
  panByDragEdge,
  liveStrokeRef,
  liveLinkRef,
  livePointsRef,
  items,
  allItems,
  boardIdentity,
  stateRef,
  restoreInteractionItems,
  extendInteractionRollbackItems,
  boardKey,
  actorKey,
  getItemDimensions,
  columnLineCache,
  setItems,
  setAllItems,
  selectedItemIds,
  nestedSelection,
  setSelectedItemIds,
  setNestedSelection,
  setSelectionTargets,
  marqueeRef, setMarqueeHits,
  geometryVersion,
  transform,
  setTransform,
  drawingMode,
  setDrawingMode,
  captureDrawingHistory,
  restoreDrawingHistory,
  brushSettings,
  inkEffect = true,
  adaptStrokeColor = (color: any) => color,
  contextMenu,
  closeContextMenu,
  setEditingItemId,
  setCursorMode,
  isDraggingOverTrash,
  setIsDraggingOverTrash,
  isDraggingOverUnsorted,
  isUnsortedOpen,
  setIsDraggingOverUnsorted,
  setUnsortedItemDropPreview,
  moveItemsToUnsorted,
  revealUnsortedDrop,
  setDropTargetColumnId,
  gridSize,
  interfaceScale = 1,
  snapToGrid,
  deleteItems,
  cloneForDrag,
  commentActions,
  imageReplacementDrop,
  boardItemDrop,
  onDrawingPathStart,
  onDrawingPathUpdate,
  onDrawingPathEnd,
  onDrawingPathCancel,
  onDragEnd
}: any) {
  const editorDraftRecovery: any = useEditorDraftRecovery();
  const rafRef = useRef(0);
  const pendingMoveRef = useRef<any>(null);
  const touchCandidateRef = useRef(null);
  const touchScrollCooldownUntilRef = useRef(0);
  const handlePointerCancelRef = useRef<any>(null);
  const handleItemPointerDownRef = useRef<any>(null);
  const handleCardPointerDownRef = useRef<any>(null);
  const handlePointerMoveRef = useRef<any>(null);
  const processPointerMoveRef = useRef<any>(null);
  const dragEdgeScrollRef = useRef<ReturnType<typeof createDragEdgeScroll> | null>(null);
  const nonMediaResizeHistoryRef = useRef(new WeakMap());
  const liveDrawingStrokeRef = useRef<any>(null);
  const [drawingToolbarHidden, setDrawingToolbarHidden] = useState(false);
  const [resizeModifierRevision, setResizeModifierRevision] = useState(0);
  const drawingToolbarHiddenRef = useRef(false);
  const spacePressedRef = useRef(false);
  const spacePanPointerIdsRef = useRef(new Set<any>());
  const suppressSpaceDoubleClickUntilRef = useRef(0);
  const isSpacePressed = useCallback(() => spacePressedRef.current, []);
  // Live mirror of everything the stable handlers need to read.
  const latest = useRef<any>(null);
  const itemById = useMemo(() => new Map<any, any>(allItems.map((item: any) => [item.id, item])), [allItems]);

  const boundsCacheRef = useRef<BoundsCache | null>(null);

  const setSelectionBox = useCallback((bounds: InteractionBounds | null) => {
    renderMarquee(marqueeRef.current, bounds);
    if (!bounds) setMarqueeHits(null);
  }, [marqueeRef, setMarqueeHits]);

  const commentScopeChangeBlock = useCallback((scopes: any) => {
    if (!(scopes || []).length) return null;
    if (hasActiveCommentEditor(stateRef?.current)) return 'active-editor';
    if (!editorDraftRecovery?.actor || typeof editorDraftRecovery.hasUnresolvedCommentReplyDraft !== 'function') return 'draft';
    if ((scopes || []).some((scope: any) => !scope || editorDraftRecovery.hasUnresolvedCommentReplyDraft(scope))) return 'draft';
    return null;
  }, [editorDraftRecovery, stateRef]);

  const notifyTaskMoveBlocked = useCallback((reason: any) => {
    const message = reason === 'active-editor'
      ? 'Close the active comment editor before moving this content.'
      : reason === 'stale'
        ? 'The item or its comments changed before it could move. Try again.'
        : 'Resolve the saved comment reply draft before moving this content.';
    latest.current?.commentActions?.onCommentNotice?.(message);
  }, []);

  useLayoutEffect(() => {
    latest.current = {
      items,
      allItems,
      boardIdentity,
      stateRef,
      restoreInteractionItems,
      extendInteractionRollbackItems,
      boardKey,
      actorKey,
      canInteract,
      canSelectItems,
      canNavigate,
      getItemDimensions,
      columnLineCache,
      itemById,
      geometryVersion,
      selectedItemIds,
      nestedSelection,
      transform,
      drawingMode,
      captureDrawingHistory,
      restoreDrawingHistory,
      brushSettings,
      inkEffect: inkEffect === true,
      adaptStrokeColor,
      contextMenuVisible: contextMenu.visible,
      gridSize,
      interfaceScale,
      snapToGrid,
      isDraggingOverTrash,
      isDraggingOverUnsorted,
      moveItemsToUnsorted,
      deleteItems,
      cloneForDrag,
      commentActions, imageReplacementDrop, boardItemDrop,
      onDrawingPathStart, onDrawingPathUpdate, onDrawingPathEnd, onDrawingPathCancel
    };
  }, [items, allItems, itemById, geometryVersion, boardIdentity, stateRef, restoreInteractionItems, extendInteractionRollbackItems, boardKey, actorKey, canInteract, canSelectItems, canNavigate, getItemDimensions, columnLineCache, selectedItemIds, nestedSelection, transform, drawingMode, captureDrawingHistory, restoreDrawingHistory, brushSettings, inkEffect, adaptStrokeColor, contextMenu.visible, gridSize, interfaceScale, snapToGrid, isDraggingOverTrash, isDraggingOverUnsorted, moveItemsToUnsorted, deleteItems, cloneForDrag, commentActions, imageReplacementDrop, boardItemDrop, onDrawingPathStart, onDrawingPathUpdate, onDrawingPathEnd, onDrawingPathCancel]);

  const clearLiveDrawingStroke = useCallback(() => {
    if (drawingToolbarHiddenRef.current) {
      drawingToolbarHiddenRef.current = false;
      setDrawingToolbarHidden(false);
    }
    liveDrawingStrokeRef.current = null;
    livePointsRef.current = [];
    updateLiveStroke(liveStrokeRef.current, null);
  }, [livePointsRef, liveStrokeRef]);

  const takeDragForTransfer = useCallback((activeDrag: any) => {
    const isExtractedTodoTask = activeDrag.containerType === 'todo' || Boolean(activeDrag.sourceCardId);
    const isCreatedDuringDrag = Boolean(activeDrag.hasDuplicated || isExtractedTodoTask);
    if (!isCreatedDuringDrag) {
      setAllItems((previous: any) => restoreCancelledInteraction(previous, {
        ...activeDrag,
        itemsBefore: activeDrag.allItemsBefore ?? activeDrag.itemsBefore
      }));
      if (activeDrag.mixedTargets) {
        const byId = new Map<string, SelectionTarget>(activeDrag.mixedTargets.map((target: SelectionTarget) => [target.cardId, target]));
        return activeDrag.items.map(({ id }: any) => ({ itemId: id, containerId: byId.get(id)?.columnId ?? null }));
      }
      return activeDrag.containerType === 'column' && !activeDrag.sourceCardId && activeDrag.card?.id
        ? activeDrag.items.map((item: any) => ({ itemId: item.id, containerId: activeDrag.containerId }))
        : activeDrag.items.map((item: any) => ({ itemId: item.id, containerId: null }));
    }
    return activeDrag.items.map((item: any) => ({ itemId: item.id, containerId: null }));
  }, [setAllItems]);

  const cancelLiveDrawingStroke = useCallback(() => {
    const stroke = liveDrawingStrokeRef.current;
    if (stroke) latest.current?.onDrawingPathCancel?.(stroke);
    clearLiveDrawingStroke();
  }, [clearLiveDrawingStroke]);

  // Converts a pointer/client-space coordinate into board world space, undoing
  // the current pan/zoom transform.

  const { toWorld, getItemSize, queryBounds, findItemAt } = usePointerGeometry({
    boardRef, latest, boundsCacheRef
  });

  useLinkResizeMeasurement({
    dragStateRef, latest, items, setItems, transform, interfaceScale, resizeModifierRevision
  });

  const todoDropIndicatorRef = useRef<{ row: Element; position: 'before' | 'after' } | null>(null);
  const clearTodoDropIndicator = useCallback(() => {
    todoDropIndicatorRef.current?.row.removeAttribute('data-todo-drop-position');
    todoDropIndicatorRef.current = null;
  }, []);

  const finishInteraction = useCallback((activeDrag: any) => {
    dragEdgeScrollRef.current?.stop();
    clearLineAttachmentHover(activeDrag);
    if (activeDrag?.type === 'drag') {
      clearPendingDirectDragMotion();
      clearTodoDropIndicator();
      if (activeDrag.columnCardRow || activeDrag.mixedTargets) setDraggedColumnCard(null);
      if (activeDrag.todoTaskRow) setDraggedTodoTask(null);
    }
    if (activeDrag?.interactionToken == null) return;
    activeDrag.endContentInteraction?.(activeDrag.interactionToken);
    activeDrag.interactionToken = null;
    activeDrag.endContentInteraction = null;
  }, [clearTodoDropIndicator, setDraggedColumnCard, setDraggedTodoTask]);

  const resetDragUi = useCallback((activeDrag: any) => {
    dragStateRef.current = null;
    setSelectedItemIds([]);
    setNestedSelection?.(null);
    finishInteraction(activeDrag);
    onDragEnd?.();
    setIsDraggingOverTrash(false);
    setIsDraggingOverUnsorted(false);
    setUnsortedItemDropPreview?.(null);
    setDropTargetColumnId(null);
    setSelectionBox(null);
    setCursorMode('auto');
  }, [dragStateRef, finishInteraction, onDragEnd, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setUnsortedItemDropPreview, setDropTargetColumnId, setSelectionBox, setCursorMode, setSelectedItemIds, setNestedSelection]);

  const { clearTouchCandidate, cancelCurrentDrawingPath, scheduleTouchCandidate } = useTouchCandidate({
    touchScrollCooldownUntilRef, touchCandidateRef, dragStateRef, rafRef, pendingMoveRef,
    cancelLiveDrawingStroke, boardRef, finishInteraction, setCursorMode, onDragEnd,
    handlePointerCancelRef, latest, handlePointerMoveRef
  });

  usePointerModifiers({
    dragStateRef, pendingMoveRef, handlePointerMoveRef, setResizeModifierRevision, latest,
    spacePressedRef, boardRef
  });

  const beginInteraction = useCallback((type: any, details: Record<string, any> = {}) => {
    if (dragStateRef.current || !canBeginInteraction(type, latest.current)) return;
    // Stop queued wheel movement before capturing the pan origin.
    if (type === 'pan') setTransform((current: any) => current);
    const { columnCardRow, todoTaskRow, ...rollbackDetails } = details;
    const rollbackInteraction = buildRollbackInteraction(type, details, rollbackDetails, latest.current.allItems);
    const interactionToken = SAVE_GESTURES.has(type) ? beginContentInteraction?.(rollbackInteraction) : null;
    const hasToken = interactionToken != null;
    dragStateRef.current = {
      type,
      ...rollbackDetails,
      columnCardRow,
      todoTaskRow,
      ...getVisualDragOrigin(type, details, latest.current.transform),
      interactionToken,
      endContentInteraction: hasToken ? endContentInteraction : null,
      restoreInteractionItems: hasToken ? latest.current.restoreInteractionItems : null,
      cancelDraggedIds: (details.items || []).map((item: any) => item.id),
      ...captureInteractionSnapshot(latest.current)
    };
  }, [dragStateRef, beginContentInteraction, endContentInteraction, setTransform]);

  const { findNestedTodoAt, showTodoDropIndicator } = useTodoDropTarget({
    boardRef, todoDropIndicatorRef, clearTodoDropIndicator
  });

  const handlePointerDown = useCanvasPointerDown({
    latest, toWorld, liveDrawingStrokeRef, livePointsRef, liveStrokeRef, beginInteraction, setCursorMode,
    setSelectedItemIds, setEditingItemId, closeContextMenu, setNestedSelection, setSelectionBox,
    dragStateRef
  });

  const { handleSpacePanPointerDown, suppressSpacePanClick, suppressSpacePanDoubleClick } = useSpacePan({
    spacePressedRef, latest, dragStateRef, spacePanPointerIdsRef, beginInteraction, setCursorMode,
    boardRef, suppressSpaceDoubleClickUntilRef
  });

  const beginMixedGroup = useCallback((event: any, anchor: SelectionTarget) => {
    const selection = latest.current.nestedSelection;
    if (!selection?.targets || !latest.current.canInteract || event.button !== 0
        || !getSelectionTargets(selection).some(target => target.cardId === anchor.cardId && target.columnId === anchor.columnId)) return false;
    const start = () => {
      if (latest.current.nestedSelection !== selection) return;
      beginInteraction('card_pickup', {
        mixedTargets: selection.targets, mixedAnchor: anchor,
        startX: event.clientX, startY: event.clientY, pointerId: event.pointerId, pointerType: event.pointerType
      });
    };
    if (event.pointerType === 'touch') scheduleTouchCandidate(pointerEventSnapshot(event), CANVAS_TOUCH_HOLD_MS, start);
    else start();
    return true;
  }, [beginInteraction, scheduleTouchCandidate]);

  const { handleItemPointerDown, handleUnsortedItemPointerDown } = useDragItemsGesture({ latest, boardRef, closeContextMenu, commentActions, setNestedSelection, setSelectionTargets, setSelectedItemIds, scheduleTouchCandidate, handleItemPointerDownRef, toWorld, getItemSize, beginInteraction, beginMixedGroup });

  const handleCardPointerDown = useColumnCardGesture({ latest, closeContextMenu, beginInteraction, beginMixedGroup, scheduleTouchCandidate, handleCardPointerDownRef });
  const isTouchDragActive = useCallback((claimIfHeld = false) => {
    const candidate: any = touchCandidateRef.current;
    return Boolean(candidate?.activated
      || (claimIfHeld && candidate && performance.now() >= candidate.deadlineAt && candidate.activateWhenReady())
      || dragStateRef.current?.pointerType === 'touch');
  }, [dragStateRef]);

  useLayoutEffect(() => {
    handleItemPointerDownRef.current = handleItemPointerDown;
    handleCardPointerDownRef.current = handleCardPointerDown;
  }, [handleItemPointerDown, handleCardPointerDown]);

  const dispatchItemPointerDown = useCallback((event: any, item: any, sourceSection?: string) =>
    handleItemPointerDownRef.current?.(event, item, sourceSection), []);

  const handleResizePointerDown = useResizeGesture({
    getItemSize, toWorld, setCursorMode, beginInteraction, latest, nonMediaResizeHistoryRef
  });

  const { handleLinkPointerDown, handleArrowCurvePointerDown, handleArrowAnchorPointerDown, handleArrowMovePointerDown } = useArrowGesture({
    boardRef, getItemSize, toWorld, liveLinkRef, beginInteraction, setSelectedItemIds
  });

  // Applies the latest coalesced pointer position for the active drag.
  const processPointerMove = useCallback((move: any) => {
    const activeDrag = dragStateRef.current;
    if (!activeDrag) return;
    function shouldCancelMove() {
      if (activeDrag.boardIdentity !== latest.current.boardIdentity) {
        if (activeDrag.interactionToken != null) {
          activeDrag.restoreInteractionItems?.(activeDrag.boardKey, activeDrag.interactionToken);
        }
        dragStateRef.current = null;
        finishInteraction(activeDrag);
        onDragEnd?.();
        return true;
      }
      if (!hasCurrentInteractionScope(latest.current, activeDrag, activeDrag.type !== 'pan')) return true;
      return false;
    }

    if (shouldCancelMove()) return;

    function trackDragPointer() {
      if (activeDrag.type === 'drag_pickup' || activeDrag.type === 'card_pickup' || activeDrag.type === 'drag') {
        activeDrag.pointerClientX = move.clientX;
        activeDrag.pointerClientY = move.clientY;
        if (activeDrag.type === 'drag' && !activeDrag.directDomDrag) setDragVisualInput?.(getDragVisualInput(activeDrag));
      }
    }

    trackDragPointer();

    const { transform, gridSize, snapToGrid } = latest.current;
    const dxWorld = (move.clientX - activeDrag.startX) / transform.scale;
    const dyWorld = (move.clientY - activeDrag.startY) / transform.scale;
    const { x: worldX, y: worldY } = toWorld(move);

    const columnResizeWidth = prepareResize({
      activeDrag, move, worldX, latest, boardRef, transform, setItems, worldY
    });

    if (activeDrag.type === 'card_pickup') {
      if (activeDrag.mixedTargets) return pickUpMixedGroup({
        move, activeDrag, latest, handlePointerCancelRef, commentScopeChangeBlock, notifyTaskMoveBlocked,
        boardRef, toWorld, setAllItems, setDraggedColumnCard, setSelectedItemIds, setNestedSelection,
        dragStateRef, getItemSize, setDragVisualInput, setDraggedIds
      });

      return pickUpNestedCard({
        move, activeDrag, setNestedSelection, latest, handlePointerCancelRef, commentScopeChangeBlock,
        notifyTaskMoveBlocked, getItemSize, transform, worldX, worldY, boardRef, setAllItems, setItems,
        setDraggedTodoTask, setDraggedColumnCard, setSelectedItemIds, dragStateRef, setDragVisualInput,
        setDraggedIds
      });
    }

    if (activeDrag.type === 'drag_pickup') {
      activateItemDrag({
        move, activeDrag, latest, setSelectedItemIds, setDragVisualInput, setDraggedIds
      });
      if (activeDrag.type === 'drag_pickup') return;
    }

    if (activeDrag.type === 'marquee') {
      return moveMarquee({
        activeDrag, worldX, worldY, setSelectionBox, queryBounds, setMarqueeHits
      });
    }

    if (activeDrag.type === 'linking' || activeDrag.type === 'curve_arrow'
        || activeDrag.type === 'anchor_arrow' || activeDrag.type === 'move_arrow') {
      return moveArrow({
        activeDrag, move, boardRef, latest, dragStateRef, processPointerMoveRef, worldX, worldY,
        liveLinkRef, getItemSize, dxWorld, dyWorld, setItems
      });
    }

    if (activeDrag.type === 'drag') {
      hoverDropTargets({
        activeDrag, latest, move, setIsDraggingOverTrash, setIsDraggingOverUnsorted,
        setUnsortedItemDropPreview, findItemAt, worldX, worldY, findNestedTodoAt, boardRef,
        setDropTargetColumnId, showTodoDropIndicator
      });

      return moveDraggedItems({
        move, activeDrag, latest, getItemSize, setDragVisualInput, setDraggedIds, setSelectedItemIds,
        setAllItems, worldX, worldY, boardRef, transform, setItems
      });
    }

    if (activeDrag.type === 'resize') {
      return resizeDraggedItem({
        activeDrag, columnResizeWidth, gridSize, snapToGrid, dxWorld, dyWorld, worldX, worldY, latest,
        toWorld, move, setItems
      });
    }

    if (activeDrag.type === 'pan') {
      return movePan({
        move, activeDrag, setTransform, dragStateRef
      });
    }

  }, [boardRef, toWorld, getItemSize, queryBounds, findItemAt, findNestedTodoAt, showTodoDropIndicator, setItems, setAllItems, setSelectedItemIds, setNestedSelection, setSelectionBox, setMarqueeHits, setTransform, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setUnsortedItemDropPreview, setDropTargetColumnId, dragStateRef, liveLinkRef, onDragEnd, setDraggedIds, setDraggedColumnCard, setDraggedTodoTask, setDragVisualInput, finishInteraction, commentScopeChangeBlock, notifyTaskMoveBlocked]);

  useLayoutEffect(() => { processPointerMoveRef.current = processPointerMove; }, [processPointerMove]);

  useDragEdgeScroll({
    canInteract, panByDragEdge, boardRef, dragStateRef, boardIdentity, latest, processPointerMoveRef,
    dragEdgeScrollRef
  });

  const { handlePointerMove, flushPendingMove } = usePointerFrame({
    touchCandidateRef, clearTouchCandidate, liveDrawingStrokeRef, drawingToolbarHiddenRef,
    setDrawingToolbarHidden, toWorld, livePointsRef, latest, liveStrokeRef, dragStateRef, pendingMoveRef,
    rafRef, processPointerMove, dragEdgeScrollRef, handlePointerMoveRef
  });

  // React's hover state may not have committed yet when pointerup follows the
  // final pointermove in the same frame. Hit-test the actual drop target at
  // release time so dropping does not depend on render timing.
  const isPointerOverElement = useCallback((elementId: any, e: any) => {
    return pointerOverElement(document.getElementById(elementId), e);
  }, []);

  const handlePointerUp = useCallback((e: any) => {
    function consumeTouchRelease() {
      const touchCandidate: any = touchCandidateRef.current;
      if (touchCandidate?.pointerId === e.pointerId) {
        clearTouchCandidate(e.pointerId);
        if (!dragStateRef.current || dragStateRef.current.pointerId !== e.pointerId) return true;
      }
      return false;
    }

    if (consumeTouchRelease()) return;
    const currentDrag = dragStateRef.current;
    function isDifferentPointer() {
      return e.pointerId !== undefined && currentDrag?.pointerId !== undefined && e.pointerId !== currentDrag.pointerId;
    }

    if (isDifferentPointer()) return;
    dragEdgeScrollRef.current?.stop();

    function flushReleaseMove() {
      const isLinkMediaResize = currentDrag?.type === 'resize'
        && (currentDrag.linkRichMediaModel || currentDrag.linkImageMediaModel);
      if (isLinkMediaResize && hasCurrentInteractionScope(latest.current, currentDrag, true)) {
        const pointer = currentDrag.latestResizePointer || {
          clientX: currentDrag.startX,
          clientY: currentDrag.startY,
          altKey: false
        };
        const finalResizeMove = { ...pointer, pointerId: currentDrag.pointerId };
        currentDrag.releaseResizePointer = finalResizeMove;
        const hasMoved = Math.abs(finalResizeMove.clientX - currentDrag.startX) > 0.5
          || Math.abs(finalResizeMove.clientY - currentDrag.startY) > 0.5;
        flushSync(() => {
          flushPendingMove();
          if (hasMoved && dragStateRef.current === currentDrag
              && hasCurrentInteractionScope(latest.current, currentDrag, true)) {
            processPointerMove(finalResizeMove);
          }
        });
      } else if (currentDrag?.type === 'card_pickup' && pendingMoveRef.current) {
        // The drop needs the extracted item and its source placeholder in the DOM.
        flushSync(flushPendingMove);
      } else {
        flushPendingMove();
      }
      if (currentDrag?.columnWidthModel && dragStateRef.current === currentDrag
          && hasCurrentInteractionScope(latest.current, currentDrag, true)) {
        processPointerMove({ clientX: e.clientX, clientY: e.clientY });
      }
      if (currentDrag?.type === 'drag' && dragStateRef.current === currentDrag
          && (currentDrag.pointerClientX !== e.clientX || currentDrag.pointerClientY !== e.clientY
            || currentDrag.shiftKey !== Boolean(e.shiftKey))
          && hasCurrentInteractionScope(latest.current, currentDrag, true)) {
        processPointerMove({ clientX: e.clientX, clientY: e.clientY, shiftKey: Boolean(e.shiftKey) });
      }
      if (currentDrag && (currentDrag.type === 'linking' || currentDrag.type === 'anchor_arrow')
          && hasCurrentInteractionScope(latest.current, currentDrag, true)) {
        processPointerMove({ clientX: e.clientX, clientY: e.clientY, shiftKey: Boolean(e.shiftKey) });
      }
    }

    flushReleaseMove();
    const activeDrag = dragStateRef.current;
    if (activeDrag?.spacePan) {
      const pointerId = activeDrag.pointerId;
      setTimeout(() => spacePanPointerIdsRef.current.delete(pointerId), 0);
    }
    const { moveItemsToUnsorted, deleteItems } = latest.current;
    function cancelStaleRelease(restoreItems: boolean) {
      if (restoreItems && activeDrag.interactionToken != null) {
        activeDrag.restoreInteractionItems?.(activeDrag.boardKey, activeDrag.interactionToken);
      }
      if (activeDrag.type === 'drawing') cancelLiveDrawingStroke();
      dragStateRef.current = null;
      finishInteraction(activeDrag);
      setSelectionBox(null);
      setCursorMode('auto');
      setIsDraggingOverTrash(false);
      setIsDraggingOverUnsorted(false);
      setUnsortedItemDropPreview?.(null);
      setDropTargetColumnId(null);
      onDragEnd?.();
    }

    function shouldCancelRelease() {
      if (activeDrag && activeDrag.boardIdentity !== latest.current.boardIdentity) {
        cancelStaleRelease(true);
        return true;
      }
      if (activeDrag && !hasCurrentInteractionScope(latest.current, activeDrag, activeDrag.type !== 'pan')) {
        cancelStaleRelease(activeDrag.boardIdentity === latest.current.boardIdentity);
        return true;
      }
      return false;
    }

    if (shouldCancelRelease()) return;

    if (activeDrag?.type === 'marquee') finishMarquee({
      activeDrag, setSelectionTargets
    });

    finishNoteHeightResize({
      activeDrag, e, latest, toWorld, setItems, setEditingItemId
    });

    if (finishPendingDragPickup({
      activeDrag, setSelectionTargets, setSelectedItemIds, dragStateRef, finishInteraction, onDragEnd,
      setCursorMode, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setUnsortedItemDropPreview,
      setDropTargetColumnId, clearTodoDropIndicator
    })) return;

    commitWidthResize({
      activeDrag, e, toWorld, setItems, latest
    });

    if (commitCardDrop({
      activeDrag, latest, e, clearTodoDropIndicator, dragStateRef, setSelectedItemIds, setNestedSelection,
      finishInteraction, onDragEnd, setIsDraggingOverTrash, setIsDraggingOverUnsorted,
      setUnsortedItemDropPreview, setDropTargetColumnId, setSelectionBox, setCursorMode,
      isPointerOverElement, deleteItems, takeDragForTransfer, resetDragUi, handlePointerCancelRef,
      moveItemsToUnsorted, toWorld, findItemAt, findNestedTodoAt, commentScopeChangeBlock,
      notifyTaskMoveBlocked, boardRef, setAllItems, setItems, revealUnsortedDrop, setEditingItemId
    })) return;

    finishArrow({
      boardRef, activeDrag, toWorld, e, latest, setItems, setSelectedItemIds, liveLinkRef
    });

    function finishDrawing() {
      const finalStroke: any = liveDrawingStrokeRef.current;
      latest.current.onDrawingPathEnd?.(finalStroke);
      updateLiveStroke(liveStrokeRef.current, finalStroke && {
        ...finalStroke,
        color: latest.current.adaptStrokeColor(finalStroke.color)
      }, { last: true });
      if (finalStroke?.points.length > 0) {
        setDrawingMode((prev: any) => {
          if (!prev || prev.tool !== 'pen'
            || (prev.itemId ?? null) !== activeDrag.drawingItemId
            || (prev.columnId ?? null) !== activeDrag.drawingColumnId) return prev;
          return { ...prev, strokes: [...prev.strokes, finalStroke] };
        });
      }
      clearLiveDrawingStroke();
    }

    if (activeDrag?.type === 'drawing') finishDrawing();

    latest.current.boardItemDrop?.clear?.();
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
  }, [flushPendingMove, processPointerMove, isPointerOverElement, toWorld, findItemAt, findNestedTodoAt, clearTodoDropIndicator, setItems, setAllItems, setSelectedItemIds, setNestedSelection, setSelectionBox, setCursorMode, setEditingItemId, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setUnsortedItemDropPreview, setDropTargetColumnId, setDrawingMode, onDragEnd, setSelectionTargets, boardRef, liveLinkRef, liveStrokeRef, dragStateRef, finishInteraction, clearTouchCandidate, clearLiveDrawingStroke, cancelLiveDrawingStroke, revealUnsortedDrop, commentScopeChangeBlock, notifyTaskMoveBlocked, takeDragForTransfer, resetDragUi]);

  const handlePointerCancel = usePointerCancellation({
    latest, setAllItems, setItems, setSelectedItemIds, setNestedSelection, setDrawingMode, setTransform,
    boardRef, touchCandidateRef, clearTouchCandidate, dragStateRef, handlePointerUp, spacePressedRef,
    spacePanPointerIdsRef, rafRef, pendingMoveRef, cancelLiveDrawingStroke, clearLiveDrawingStroke,
    liveLinkRef, finishInteraction, onDragEnd, setSelectionBox, setCursorMode, setIsDraggingOverTrash,
    setIsDraggingOverUnsorted, setUnsortedItemDropPreview, setDropTargetColumnId, clearTodoDropIndicator,
    handlePointerCancelRef
  });

  const handlePointerLeave = useWindowTracking({
    dragStateRef, touchCandidateRef, boardIdentity, boardKey, actorKey, canInteract, latest,
    clearTouchCandidate, spacePressedRef, handlePointerCancel, canNavigate, handlePointerUp,
    handlePointerMove, pendingMoveRef, dragEdgeScrollRef, boardRef
  });

  useUnsortedReplay({
    dragStateRef, isUnsortedOpen, processPointerMoveRef
  });

  useEffect(() => () => {
    cancelAnimationFrame(rafRef.current);
    pendingMoveRef.current = null;
    clearTouchCandidate();
    const activeDrag = dragStateRef.current;
    if (activeDrag?.interactionToken != null) {
      activeDrag.restoreInteractionItems?.(activeDrag.boardKey, activeDrag.interactionToken);
    }
    if (dragStateRef.current?.type === 'drawing') cancelLiveDrawingStroke();
    else clearLiveDrawingStroke();
    finishInteraction(activeDrag);
    dragStateRef.current = null;
  }, [dragStateRef, finishInteraction, clearTouchCandidate, clearLiveDrawingStroke, cancelLiveDrawingStroke]);

  const finishDragForBoardTransfer = useBoardTransfer({
    dragStateRef, latest, boardRef, toWorld, getItemSize, takeDragForTransfer, rafRef, pendingMoveRef,
    clearTodoDropIndicator, resetDragUi
  });

  return {
    drawingToolbarHidden,
    toWorld,
    getItemSize,
    findItemAt,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    isTouchDragActive,
    cancelCurrentDrawingPath,
    handlePointerLeave,
    handleSpacePanPointerDown,
    isSpacePressed,
    suppressSpacePanClick,
    suppressSpacePanDoubleClick,
    handleItemPointerDown: dispatchItemPointerDown,
    handleUnsortedItemPointerDown,
    handleCardPointerDown,
    handleResizePointerDown,
    handleLinkPointerDown,
    handleArrowCurvePointerDown,
    handleArrowAnchorPointerDown,
    handleArrowMovePointerDown,
    finishDragForBoardTransfer
  };
}
