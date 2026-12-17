import { useDragItemsGesture } from '../features/canvas/interactions/dragItemsGesture';
import { useColumnCardGesture } from '../features/canvas/interactions/columnCardGesture';
import { renderMarquee } from '../features/canvas/interactions/marqueeGesture';
import { useArrowGesture } from '../features/canvas/interactions/arrowGesture';
import { useResizeGesture } from '../features/canvas/interactions/resizeGesture';
import { getColumnResizeWidth } from '../features/canvas/interactions/columnResize';
import { createDragEdgeScroll, isOutsideDragViewport } from '../features/canvas/interactions/dragEdgeScroll';
import { clearLineAttachmentHover, findLineAttachmentTarget, getFixedLineAttachment, updateLineAttachmentHover } from '../features/lines/lineAttachment';
import { captureLegacyLineCurves, applyLegacyLineCurves } from '../features/lines/legacyLineCurves';
import { lineCurveFromPoint } from '../../shared/domain/lineCurve';
import { snapLineEndpoint } from '../features/lines/lineSnap';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { clearPendingDirectDragMotion, getDragMotionAnchor, notifyDirectDragMotion } from '../features/canvas/useDragVisualMotion';
import { flushSync } from 'react-dom';
import { getCardTool, toolRegistry } from '../tools/registry';
import { keepRenderableArrows } from '../lib/items';
import { createId } from '../../shared/id';
import { normalizeNoteData } from '../../shared/domain/noteContent';
import { createTodoTask, normalizeTodoDepths, normalizeTodoTasks } from '../../shared/domain/todoContent';
import { appendDrawingPoint, createDrawingStroke, getDrawingPressure } from '../../shared/domain/drawingStrokes';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections';
import { canBeColumnCard, hasItemCapability } from '../../shared/domain/itemTypes';
import { keepSectionRenderableArrows } from '../../shared/domain/boardItems';
import { buildInteractionBoundsIndex, clientToWorld, getItemSize as measureItem, getColumnDropSlot, getTodoDropSlot, insertAtColumnDropSlot, pointerEventSnapshot, type InteractionBounds } from '../features/canvas/interactions/geometry';
import { restoreCancelledInteraction } from '../features/canvas/interactions/boardState';
import { isPointerOverElement as pointerOverElement } from '../features/canvas/interactions/dropZones';
import { CARD_PICKUP_THRESHOLD } from '../features/canvas/interactions/constants';
import { isCanvasNavigationTargetExcluded } from '../features/canvas/navigationGuards';
import { updateLiveStroke } from '../lib/strokes';
import { getDefaultItemDimensions, getNoteGridUnitsFromWidth, getNoteWidthFromGridUnits, IMAGE_MIN_DIMENSION, LINK_MIN_WIDTH_GU, NOTE_DEFAULT_MIN_HEIGHT_GU, NOTE_MIN_WIDTH_GU } from '../../shared/domain/itemGeometry';
import { COLOR_SWATCH_MIN_WIDTH_GU } from '../../shared/domain/colorSwatch';
import { hasLinkMediaPoster, isRichLinkMediaVisible } from '../../shared/domain/linkMediaDisplay';
import { isValidLinkImageSize } from '../../shared/domain/linkImage';
import { measureNoteResizeContent } from '../../cards/note/noteResize';
import { getColorResizeData } from '../../cards/color/colorResize';
import { getLinkImageResizeData, getRichMediaNonMediaHeight, getRichMediaResizeData, hasSameLinkImageResizeIdentity, isImageResizeUnlockModifierDown } from '../../cards/link/linkResize';
import { getUnsortedColumnIdAt, getUnsortedDropPosition } from '../features/unsorted/dropPosition';
import { createAttachedCommentReplyDraftScope, enumerateCommentReplyDraftScopesForItem, hasActiveCommentEditor } from '../features/comments/commentReplyDraftScopes';
import { useEditorDraftRecovery } from '../features/notes/editorDraftRecovery';
import { getSelectionTargets, makeNestedSelection, type SelectionTarget } from '../features/boards/nestedSelection';
import { getMixedDragGeometry, resolveMixedCardDrag } from '../features/canvas/interactions/mixedCardDrag';
import { CANVAS_TOUCH_HOLD_MS, deferCanvasTouchTap, movedCanvasTouch } from '../features/canvas/canvasTouchGestures';
import type { DraggedColumnCard } from '../tools/toolContext';

const SAVE_GESTURES = new Set<any>(['drag', 'drag_pickup', 'card_pickup', 'resize', 'linking', 'curve_arrow', 'anchor_arrow', 'move_arrow', 'drawing']);

function getUnsortedSlots(items: any[], ids: ReadonlySet<string>) {
  return items.filter(item => itemSection(item) === SECTION_UNSORTED && item.type !== 'arrow')
    .map((item, index) => ({ item, index })).filter(({ item }) => ids.has(item.id));
}

const getDragVisualInput = (drag: any) => ({
  origins: drag.origins ??= new Map(drag.items.map((item: any) => [
    item.id, `${drag.startWorld.x - item.startX}px ${drag.startWorld.y - item.startY}px`
  ])),
  unsortedSlots: drag.unsortedSlots,
  pointerType: drag.pointerType,
  originClientX: drag.originClientX,
  originClientY: drag.originClientY,
  originCameraX: drag.originCameraX,
  originCameraY: drag.originCameraY,
  pointerClientX: drag.pointerClientX,
  pointerClientY: drag.pointerClientY
});

const hasConnectedArrows = (items: any[], ids: ReadonlySet<string>) => items.some(item =>
  item.type === 'arrow' && (
    ids.has(item.data?.startId) || ids.has(item.data?.endId)
    || ids.has(item.data?.startContainerId) || ids.has(item.data?.endContainerId)
  )
);

const hasCurrentInteractionScope = (latestState: any, interaction: any, requireEdit = true) => {
  const state = latestState.stateRef?.current;
  if (!state) return true;
  return state.boardKey === interaction.boardKey
    && state.loadedBoardKey === interaction.boardKey
    && state.actorIdentity === interaction.actorKey
    && state.boardLoaded
    && (!requireEdit || !state.isReadOnly);
};

const resolveDraggedItems = (itemById: ReadonlyMap<string, any>, activeDrag: any): any[] => (
  (activeDrag.items || [])
    .map(({ id }: any) => itemById.get(id) ?? activeDrag.itemSnapshotsById?.get(id))
    .filter(Boolean)
);

function findUnsortedDragColumn(root: HTMLElement | null, point: { clientX: number; clientY: number },
  draggedItems: any[], draggedCount: number, itemById: ReadonlyMap<string, any>) {
  if (!root || !draggedCount || draggedItems.length !== draggedCount
      || !draggedItems.every(item => canBeColumnCard(item) && !item.data?.locked)) return null;
  const id = getUnsortedColumnIdAt(root, point.clientX, point.clientY);
  const column = id ? itemById.get(id) : null;
  return column?.type === 'column' && itemSection(column) === SECTION_UNSORTED && !column.data?.locked ? column : null;
}

function canDropAtUnsortedRoot(items: any[], drag: { mixedTargets?: SelectionTarget[]; items: any[] }) {
  const canMove = (item: any) => item && !item.data?.locked
    && (itemSection(item) === SECTION_UNSORTED || hasItemCapability(item, 'unsorted'));
  if (drag.mixedTargets) return items.length === drag.items.length && items.every(canMove);
  return items.some(canMove) && items.every(item => item.type === 'arrow' || canMove(item));
}

const avoidTaskIdCollisions = (existingTasks: any, incomingTasks: any) => {
  const usedIds = new Set<any>((existingTasks || []).map((task: any) => task?.id).filter((id: any): boolean => typeof id === 'string'));
  return incomingTasks.map((task: any) => {
    if (typeof task?.id === 'string' && !usedIds.has(task.id)) {
      usedIds.add(task.id);
      return task;
    }
    let id;
    do { id = createId(); } while (usedIds.has(id));
    usedIds.add(id);
    return { ...task, id };
  });
};

// Owns the drag state machine and every pointer handler for the board canvas.
//
// Two properties matter for performance:
// - All handlers are identity-stable: they read live values through `latest`
//   instead of closing over state, so memoized children never re-render just
//   because a handler reference changed.
// - Move events only mutate refs (drawing) or are coalesced to one state
//   update per animation frame, instead of one per pointer event (which can
//   arrive at 120Hz+).
const isLinkMediaResizePending = (activeDrag: any, latestState: any) => activeDrag?.type === 'resize'
  && Boolean(activeDrag.linkRichMediaModel || activeDrag.linkImageMediaModel)
  && Boolean(activeDrag.latestResizeWorldPoint)
  && Boolean(activeDrag.latestResizeRequest)
  && hasCurrentInteractionScope(latestState, activeDrag, true);

const matchesLinkResizeIdentity = (item: any, activeDrag: any) => {
  if (!activeDrag.linkRichMediaModel) return hasSameLinkImageResizeIdentity(item, activeDrag.startImageIdentity);
  const identity = activeDrag.startMediaIdentity;
  return item.data.url === identity.url
    && item.data.media?.provider === identity.provider
    && item.data.media?.videoId === identity.videoId
    && item.data.media?.hash === identity.hash;
};

const measureLinkNonMediaHeightPx = (activeDrag: any, transform: any) => {
  const historyNode = activeDrag.richCardElement || activeDrag.imageCardElement;
  const frame = historyNode?.querySelector?.(activeDrag.imageCardElement ? '.link-image-frame' : '.link-video-frame');
  const cardRect = historyNode?.getBoundingClientRect?.();
  const frameRect = frame?.getBoundingClientRect?.();
  if (!cardRect || !frameRect) return null;
  const interfaceScaleAtStart = activeDrag.startInterfaceScale || 1;
  const zoomScale = Number.isFinite(transform?.scale) && transform.scale > 0 ? transform.scale : 1;
  return Math.max(0, (cardRect.height - frameRect.height) / zoomScale * interfaceScaleAtStart);
};

const recordLinkNonMediaMeasurement = (activeDrag: any, widthGU: number, nonMediaHeightPx: number, measurementChanged: boolean, previousMeasuredHeightPx: number) => {
  if (activeDrag.contentVisibility !== 'showAll' || widthGU < 12 || nonMediaHeightPx <= 0) return previousMeasuredHeightPx;
  const measuredHeightPx = measurementChanged ? nonMediaHeightPx : previousMeasuredHeightPx;
  if (measurementChanged) activeDrag.measuredNonMediaHeightPx = measuredHeightPx;
  const history = activeDrag.nonMediaHeightToWidthMap;
  const heightGU = nonMediaHeightPx / (10 * (activeDrag.startInterfaceScale || 1));
  const priorWidthGU = history?.get(heightGU);
  if (!priorWidthGU || widthGU < priorWidthGU) history?.set(heightGU, widthGU);
  activeDrag.maxRecordedWidthGU = Math.max(activeDrag.maxRecordedWidthGU || 0, widthGU);
  return measuredHeightPx;
};

const findRecordedLinkSize = (history: any, widthGU: number) => {
  let recordedSize = { heightGU: 0, widthGU: 0 };
  history?.forEach((recordedWidthGU: any, recordedHeightGU: any) => {
    if (recordedWidthGU <= widthGU && recordedWidthGU > recordedSize.widthGU) {
      recordedSize = { heightGU: recordedHeightGU, widthGU: recordedWidthGU };
    }
  });
  return recordedSize;
};

const resolveGrownTooSmallVisibility = (activeDrag: any, widthGU: number, outerHeightGU: number, fallback: any) => {
  const history = activeDrag.nonMediaHeightToWidthMap;
  const widthExceedsRecorded = widthGU >= (activeDrag.maxRecordedWidthGU || 0) + 3;
  const recordedSize = findRecordedLinkSize(history, widthGU);
  if (!history?.size || widthExceedsRecorded) {
    return { visibility: 'showAll', effectiveNonMediaHeightPx: 0, shouldRecompute: fallback.shouldRecompute };
  }
  if (recordedSize.heightGU <= outerHeightGU - 4) {
    const interfaceScaleAtStart = activeDrag.startInterfaceScale || 1;
    return {
      visibility: 'showAll',
      effectiveNonMediaHeightPx: recordedSize.heightGU * 10 * interfaceScaleAtStart,
      shouldRecompute: fallback.shouldRecompute
    };
  }
  return { ...fallback, shouldRecompute: false };
};

const resolveLinkResizeVisibility = (activeDrag: any, requestedSize: any, measuredHeightPx: number, shouldRecompute: boolean, sizeGrew: boolean) => {
  const { widthGU, outerHeightGU } = requestedSize;
  const visibility = activeDrag.contentVisibility || 'showAll';
  const fallback = { visibility, effectiveNonMediaHeightPx: widthGU < 12 ? 0 : measuredHeightPx, shouldRecompute };
  if (visibility === 'mediaOnly-tooSmall') {
    return sizeGrew ? resolveGrownTooSmallVisibility(activeDrag, widthGU, outerHeightGU, fallback) : { ...fallback, shouldRecompute: false };
  }
  const interfaceScaleAtStart = activeDrag.startInterfaceScale || 1;
  if (visibility === 'showAll' && widthGU >= 12 && outerHeightGU - measuredHeightPx / (10 * interfaceScaleAtStart) < 4) {
    return { visibility: 'mediaOnly-tooSmall', effectiveNonMediaHeightPx: 0, shouldRecompute: true };
  }
  return fallback;
};

const computeLinkMediaResizePatch = (activeDrag: any, currentItem: any, nonMediaHeightPx: number) => {
  const requestedSize = activeDrag.latestResizeRequest;
  const { widthGU, outerHeightGU } = requestedSize;
  const lastSize = activeDrag.lastProcessedResizeRequest || {
    widthGU: activeDrag.startWidthGU,
    outerHeightGU: activeDrag.startOuterHeightGU
  };
  const sizeGrew = widthGU > lastSize.widthGU || outerHeightGU > lastSize.outerHeightGU;
  const previousMeasuredHeightPx = activeDrag.measuredNonMediaHeightPx ?? activeDrag.startNonMediaHeightPx ?? 0;
  const measurementChanged = nonMediaHeightPx > 0 && Math.abs(nonMediaHeightPx - previousMeasuredHeightPx) >= 1;
  if (activeDrag.contentVisibility === 'mediaOnly-preference') return null;

  const measuredHeightPx = recordLinkNonMediaMeasurement(activeDrag, widthGU, nonMediaHeightPx, measurementChanged, previousMeasuredHeightPx);

  // Locked IMAGE records content measurements but never hides metadata or
  // changes the saved frame aspect.
  if (activeDrag.linkImageMediaModel && activeDrag.imageAspectLockEnabled && !activeDrag.imageResizeModifierDown) {
    activeDrag.lastProcessedResizeRequest = requestedSize;
    return null;
  }

  const { visibility, effectiveNonMediaHeightPx, shouldRecompute } = resolveLinkResizeVisibility(
    activeDrag, requestedSize, measuredHeightPx, measurementChanged || sizeGrew, sizeGrew
  );
  activeDrag.contentVisibility = visibility;
  activeDrag.lastProcessedResizeRequest = requestedSize;
  if (!shouldRecompute) return null;
  activeDrag.measuredNonMediaHeightPx = effectiveNonMediaHeightPx;
  const calculationItem = { ...currentItem, data: { ...currentItem.data, mediaOnlyDisplay: visibility } };
  const getResizeData = activeDrag.linkRichMediaModel ? getRichMediaResizeData : getLinkImageResizeData;
  const patch: any = getResizeData(
    activeDrag, calculationItem, activeDrag.latestResizeWorldPoint, activeDrag.startInterfaceScale || 1,
    effectiveNonMediaHeightPx, false
  );
  if (!patch) return null;
  patch.mediaOnlyDisplay = visibility;
  return patch;
};

const applyLinkMediaResizePatch = (data: any, patch: any, activeDrag: any) => {
  if (activeDrag.linkRichMediaModel) data.media = patch.media;
  else if (patch.updateFrameSize) data.imageFrameSize = patch.imageFrameSize;
  else if (Object.hasOwn(activeDrag, 'startImageFrameSize')) data.imageFrameSize = activeDrag.startImageFrameSize;
  else delete data.imageFrameSize;
  return data;
};

const isSameLinkMediaResizeData = (nextData: any, currentData: any) => JSON.stringify(nextData.media) === JSON.stringify(currentData.media)
  && JSON.stringify(nextData.imageFrameSize) === JSON.stringify(currentData.imageFrameSize)
  && nextData.widthGU === currentData.widthGU
  && nextData.width === currentData.width
  && nextData.mediaOnlyDisplay === currentData.mediaOnlyDisplay;

const applyLinkResizeMovePatch = (nextData: any, currentItem: any, activeDrag: any, worldPoint: any, nonMediaHeight: any) => {
  if (!matchesLinkResizeIdentity(currentItem, activeDrag)) return false;
  const getResizeData = activeDrag.linkRichMediaModel ? getRichMediaResizeData : getLinkImageResizeData;
  const patch: any = getResizeData(activeDrag, currentItem, worldPoint, activeDrag.startInterfaceScale, nonMediaHeight, false);
  if (!patch) return false;
  nextData.widthGU = patch.widthGU;
  nextData.width = patch.width;
  applyLinkMediaResizePatch(nextData, patch, activeDrag);
  nextData.mediaOnlyDisplay = patch.mediaOnlyDisplay;
  if (Object.hasOwn(currentItem.data, 'height')) nextData.height = currentItem.data.height;
  else delete nextData.height;
  return true;
};

const linkMediaResizeDataChanged = (currentData: any, nextData: any, activeDrag: any) => {
  const displayChanged = currentData.mediaOnlyDisplay !== nextData.mediaOnlyDisplay;
  if (activeDrag.linkRichMediaModel && (JSON.stringify(currentData.media) !== JSON.stringify(nextData.media) || displayChanged)) return true;
  return Boolean(activeDrag.linkImageMediaModel
    && (JSON.stringify(currentData.imageFrameSize) !== JSON.stringify(nextData.imageFrameSize) || displayChanged));
};

const noteResizeHeightChanged = (currentItem: any, nextData: any, activeDrag: any, newHeight: any) => {
  if (currentItem.type !== 'note') return false;
  if (!activeDrag.noteHeightModel) return currentItem.data.minHeight !== newHeight;
  return currentItem.data.minHeightGU !== nextData.minHeightGU || currentItem.data.maxHeightGU !== nextData.maxHeightGU;
};

const canBeginInteraction = (type: any, current: any) => {
  if (type === 'pan') return Boolean(current.canNavigate);
  if (!current.canInteract) return false;
  return !current.stateRef?.current || hasCurrentInteractionScope(current, {
    boardKey: current.boardKey,
    actorKey: current.actorKey
  });
};

const buildRollbackInteraction = (type: any, details: Record<string, any>, rollbackDetails: Record<string, any>, allItems: any) => {
  const fallbackIds = details.mixedTargets?.map((target: SelectionTarget) => target.cardId)
    ?? details.columnCardIds ?? (details.rollbackDraggedItemId ? [details.rollbackDraggedItemId] : []);
  return {
    ...rollbackDetails,
    type: type === 'drag_pickup' || type === 'card_pickup' ? 'drag' : type,
    items: details.items || fallbackIds.map((id: any) => ({ id })),
    cancelDraggedIds: details.items?.map((item: any) => item.id) || fallbackIds,
    itemsBefore: allItems
  };
};

const finiteOrZero = (value: any) => Number.isFinite(value) ? value : 0;

const getVisualDragOrigin = (type: any, details: Record<string, any>, transform: any) => {
  if (type !== 'drag_pickup' && type !== 'card_pickup') return {};
  const startTransform = transform || {};
  return {
    pointerType: details.pointerType || 'mouse',
    originClientX: details.startX,
    originClientY: details.startY,
    originCameraX: finiteOrZero(startTransform.x),
    originCameraY: finiteOrZero(startTransform.y),
    pointerClientX: details.startX,
    pointerClientY: details.startY
  };
};

const captureInteractionSnapshot = (current: any) => ({
  itemsBefore: current.items,
  allItemsBefore: current.allItems,
  selectedBefore: current.selectedItemIds,
  nestedSelectionBefore: current.nestedSelection,
  drawingBefore: current.drawingMode,
  transformBefore: current.transform,
  boardIdentity: current.boardIdentity,
  boardKey: current.boardKey,
  actorKey: current.actorKey
});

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
  const boundsCache = useRef<{
    items: unknown;
    version: number;
    gridSize: number;
    measure: typeof getItemDimensions;
    index: ReturnType<typeof buildInteractionBoundsIndex<any>>;
  } | null>(null);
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
  const toWorld = useCallback((e: any) => {
    return clientToWorld(e, boardRef.current.getBoundingClientRect(), latest.current.transform);
  }, [boardRef]);

  // An item's effective on-board size, falling back to the standard 5-grid-cell default.
  const getItemSize = useCallback((item: any) => measureItem(item, latest.current.gridSize, latest.current.getItemDimensions), []);

  const queryBounds = useCallback((bounds: InteractionBounds) => {
    const { items, gridSize, getItemDimensions, geometryVersion } = latest.current;
    let cache = boundsCache.current;
    if (!cache || cache.items !== items || cache.gridSize !== gridSize
        || cache.measure !== getItemDimensions || cache.version !== geometryVersion) {
      cache = {
        items, gridSize, measure: getItemDimensions, version: geometryVersion,
        index: buildInteractionBoundsIndex(items, getItemSize)
      };
      boundsCache.current = cache;
    }
    return cache.index.query(bounds);
  }, [getItemSize]);

  // Board order determines which eligible item is on top.
  const findItemAt = useCallback((worldX: number, worldY: number, predicate: (item: any) => boolean) => {
    const hits = queryBounds({ minX: worldX, minY: worldY, maxX: worldX, maxY: worldY });
    for (let index = hits.length - 1; index >= 0; index--) {
      if (predicate(hits[index])) return hits[index];
    }
    return undefined;
  }, [queryBounds]);

  useLayoutEffect(() => {
    const activeDrag = dragStateRef.current;
    if (!isLinkMediaResizePending(activeDrag, latest.current)) return;

    const currentItem = items.find((item: any) => item.id === activeDrag.itemId && item.type === 'link');
    if (!currentItem || !matchesLinkResizeIdentity(currentItem, activeDrag)) return;

    const nonMediaHeightPx = measureLinkNonMediaHeightPx(activeDrag, latest.current.transform);
    if (nonMediaHeightPx == null) return;
    const patch = computeLinkMediaResizePatch(activeDrag, currentItem, nonMediaHeightPx);
    if (!patch) return;

    const nextData = applyLinkMediaResizePatch(
      { ...currentItem.data, widthGU: patch.widthGU, width: patch.width, mediaOnlyDisplay: patch.mediaOnlyDisplay },
      patch,
      activeDrag
    );
    if (Object.hasOwn(currentItem.data, 'height')) nextData.height = currentItem.data.height;
    else delete nextData.height;
    if (isSameLinkMediaResizeData(nextData, currentItem.data)) return;

    setItems((previous: any) => previous.map((item: any) => {
      if (dragStateRef.current !== activeDrag || !hasCurrentInteractionScope(latest.current, activeDrag, true)) return item;
      if (item.id !== activeDrag.itemId || item.type !== 'link') return item;
      if (!matchesLinkResizeIdentity(item, activeDrag)) return item;
      const data = applyLinkMediaResizePatch({
        ...item.data,
        widthGU: patch.widthGU,
        width: patch.width,
        mediaOnlyDisplay: patch.mediaOnlyDisplay
      }, patch, activeDrag);
      return { ...item, data };
    }));
  }, [items, transform, interfaceScale, resizeModifierRevision, dragStateRef, setItems]);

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

  useEffect(() => {
    const markTouchScroll = (event: any) => {
      if (event.target?.hasAttribute?.('data-ignore-touch-scroll')) return;
      touchScrollCooldownUntilRef.current = performance.now() + 100;
    };
    window.addEventListener('scroll', markTouchScroll, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', markTouchScroll, true);
  }, []);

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
  }, []);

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
  }, [boardRef, cancelLiveDrawingStroke, clearTouchCandidate, dragStateRef, finishInteraction, onDragEnd, setCursorMode]);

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
  }, [clearTouchCandidate, dragStateRef]);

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
  }, [boardRef, dragStateRef]);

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

  const findNestedTodoAt = useCallback((column: any, pointer: { clientX: number; clientY: number }) => {
    const list = document.elementsFromPoint(pointer.clientX, pointer.clientY)
      .map(element => element.closest('[data-todo-drop-list]'))
      .find(element => element?.closest('[data-board-item-id]')?.getAttribute('data-board-item-id') === column.id);
    const todoId = list?.getAttribute('data-todo-drop-list');
    return todoId ? column.data.cards?.find((card: any) => card.id === todoId && card.type === 'todo' && !card.data?.locked) : null;
  }, []);

  const showTodoDropIndicator = useCallback((todoId: string | null, clientY: number) => {
    const { beforeRow, afterRow } = todoId ? getTodoDropSlot(boardRef.current, todoId, clientY) : {};
    const row = beforeRow ?? afterRow;
    const position = beforeRow ? 'before' : 'after';
    const current = todoDropIndicatorRef.current;
    if (current?.row === row && current?.position === position) return;
    clearTodoDropIndicator();
    if (row) {
      row.setAttribute('data-todo-drop-position', position);
      todoDropIndicatorRef.current = { row, position };
    }
  }, [boardRef, clearTodoDropIndicator]);

  const handlePointerDown = useCallback((e: any) => {
    if (e.button !== 0 && e.button !== 1) return;

    const { drawingMode, contextMenuVisible, selectedItemIds } = latest.current;
    const { x: worldX, y: worldY } = toWorld(e);

    if (drawingMode) {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (drawingMode.tool === 'pen') {
        const brush = latest.current.brushSettings || {};
        const stroke = createDrawingStroke({
          id: createId(),
          point: { x: worldX, y: worldY, pressure: getDrawingPressure(e) },
          color: brush.color,
          strokeSize: brush.size,
          inkEffect: latest.current.inkEffect
        });
        liveDrawingStrokeRef.current = stroke;
        livePointsRef.current = stroke?.points || [];
        latest.current.onDrawingPathStart?.(stroke);
        updateLiveStroke(liveStrokeRef.current, stroke && {
          ...stroke,
          color: latest.current.adaptStrokeColor(stroke.color)
        });
        beginInteraction('drawing', {
          pointerId: e.pointerId,
          drawingItemId: drawingMode.itemId ?? null,
          drawingColumnId: drawingMode.columnId ?? null,
          drawingHistoryBefore: latest.current.captureDrawingHistory?.()
        });
      }
      return;
    }

    if (e.button === 1) {
      if (!latest.current.canNavigate) return;
      e.preventDefault();
      beginInteraction('pan', { startX: e.clientX, startY: e.clientY, pointerId: e.pointerId });
      setCursorMode('grabbing');
      return;
    }

    const target = e.target;
    if (target instanceof Element && (!e.currentTarget.contains(target)
        || isCanvasNavigationTargetExcluded(target)
        || target.closest('[data-selectable-text], .pdf-preview-text-layer, audio, video'))) return;

    const clearSelection = () => {
      if (selectedItemIds.length > 0) setSelectedItemIds([]);
      setEditingItemId(null);
      if (contextMenuVisible) closeContextMenu();
      setNestedSelection?.(null);
    };
    if (deferCanvasTouchTap(e, clearSelection)) return;
    const additive = e.shiftKey && latest.current.canInteract && e.pointerType !== 'touch';

    // A viewer click on empty canvas only clears selection. Do not leave a
    // marquee visible when content interaction is disabled.
    if (!latest.current.canInteract || e.pointerType === 'touch') {
      clearSelection();
      setSelectionBox(null);
      return;
    }

    e.preventDefault();
    const selection = e.currentTarget.ownerDocument.getSelection();
    const isBoardNode = (node: Node | null) => {
      const element = node instanceof Element ? node : node?.parentElement;
      return Boolean(element?.closest('[data-board-surface], [data-card-surface]'));
    };
    if (selection && !selection.isCollapsed && isBoardNode(selection.anchorNode) && isBoardNode(selection.focusNode)) {
      selection.removeAllRanges();
    }

    if (dragStateRef.current) return;
    setEditingItemId(null);
    if (contextMenuVisible) closeContextMenu();
    beginInteraction('marquee', {
      startX: worldX, startY: worldY, pointerId: e.pointerId,
      additive, hits: new Set<string>()
    });
    if (dragStateRef.current) setSelectionBox({ minX: worldX, minY: worldY, maxX: worldX, maxY: worldY });
  }, [toWorld, setSelectedItemIds, setNestedSelection, setEditingItemId, closeContextMenu, setSelectionBox, setCursorMode, liveStrokeRef, livePointsRef, beginInteraction, dragStateRef]);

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
  }, [beginInteraction, boardRef, dragStateRef, setCursorMode]);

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
  }, []);

  const suppressSpacePanDoubleClick = useCallback((event: any) => {
    if (Date.now() > suppressSpaceDoubleClickUntilRef.current) return;
    suppressSpaceDoubleClickUntilRef.current = 0;
    event.preventDefault();
    event.stopPropagation();
  }, []);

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
    const columnResizeWidth = activeDrag.columnWidthModel && Math.abs(move.clientX - activeDrag.startX) > 0.5
      ? getColumnResizeWidth(activeDrag.startWidth, activeDrag.resizeStartDistance, worldX - activeDrag.resizeOriginX)
      : activeDrag.startWidth;
    function captureResizeCurves() {
      const didResize = activeDrag.columnWidthModel
        ? columnResizeWidth !== activeDrag.startWidth
        : Math.abs(move.clientX - activeDrag.startX) > 0.5 || Math.abs(move.clientY - activeDrag.startY) > 0.5;
      if (activeDrag.type === 'resize' && !activeDrag.legacyCurvesCaptured
          && didResize) {
        activeDrag.legacyCurvesCaptured = true;
        activeDrag.legacyCurvePromotions = captureLegacyLineCurves(latest.current.allItems, [activeDrag.itemId], {
          board: boardRef.current, transform, getDimensions: latest.current.getItemDimensions,
          cache: latest.current.columnLineCache, interfaceScale: latest.current.interfaceScale
        });
        if (activeDrag.legacyCurvePromotions.size) setItems((previous: any) => applyLegacyLineCurves(previous, activeDrag.legacyCurvePromotions));
      }
    }

    captureResizeCurves();
    function trackLinkMediaResize() {
      if (activeDrag.linkRichMediaModel || activeDrag.linkImageMediaModel) {
        activeDrag.latestResizeWorldPoint = { x: worldX, y: worldY };
        const currentLink = latest.current.items.find((item: any) => item.id === activeDrag.itemId && item.type === 'link');
        const requestPatch = activeDrag.linkRichMediaModel
          ? (currentLink && getRichMediaResizeData(
            activeDrag, currentLink, activeDrag.latestResizeWorldPoint, activeDrag.startInterfaceScale,
            getRichMediaNonMediaHeight(activeDrag, latest.current.transform?.scale, activeDrag.startInterfaceScale), false
          ))
          : (currentLink && hasSameLinkImageResizeIdentity(currentLink, activeDrag.startImageIdentity)
            ? getLinkImageResizeData(
              activeDrag, currentLink, activeDrag.latestResizeWorldPoint, activeDrag.startInterfaceScale,
              getRichMediaNonMediaHeight(activeDrag, latest.current.transform?.scale, activeDrag.startInterfaceScale), false
            )
            : null);
        if (requestPatch) activeDrag.latestResizeRequest = {
          widthGU: requestPatch.requestedOuterWidthGU,
          outerHeightGU: requestPatch.requestedOuterHeightGU
        };
      }
    }

    trackLinkMediaResize();

    function pickUpMixedGroup() {
      if (Math.abs(move.clientX - activeDrag.startX) + Math.abs(move.clientY - activeDrag.startY) < CARD_PICKUP_THRESHOLD) return;
      const current = latest.current;
      const entries = resolveMixedCardDrag(current.allItems, activeDrag.mixedTargets);
      if (!entries) {
        handlePointerCancelRef.current?.();
        return;
      }
      const boardScope = current.commentActions?.scopeKey;
      const scopes = entries.flatMap(({ card, target }) => target.columnId ? [
        ...(enumerateCommentReplyDraftScopesForItem(card, { boardScope, rootItemId: target.columnId, container: target.columnId }) || [null]),
        ...(enumerateCommentReplyDraftScopesForItem(card, { boardScope }) || [null])
      ] : []);
      const block = commentScopeChangeBlock(scopes);
      if (block) {
        notifyTaskMoveBlocked(block);
        handlePointerCancelRef.current?.();
        return;
      }
      const { entriesByPoint, rows } = getMixedDragGeometry(entries, boardRef.current, current.transform, current.interfaceScale);
      const { x, y } = toWorld(move);
      const draggedItems = entriesByPoint.map(({ card, point }) => ({
        ...card,
        x: x + (point.left - activeDrag.startX) / current.transform.scale,
        y: y + (point.top - activeDrag.startY) / current.transform.scale,
        section: SECTION_CANVAS
      }));
      const draggedIds = new Set(draggedItems.map(item => item.id));
      const draggedById = new Map(draggedItems.map(item => [item.id, item]));
      const nestedByHost = new Map<string, DraggedColumnCard>();
      const topIds = new Set<string>();
      for (const { host, card, target, rowIndex } of entries) {
        if (!target.columnId) {
          topIds.add(card.id);
          continue;
        }
        let column = nestedByHost.get(host.id);
        if (!column) {
          column = { columnId: host.id, slots: [] };
          nestedByHost.set(host.id, column);
        }
        const row = rows.get(card.id);
        const height = row ? parseFloat(getComputedStyle(row).height) : 0;
        if (height > 0) column.slots.push({ card, index: rowIndex, height });
      }
      const updated = setAllItems((prev: any[]) => {
        const live = resolveMixedCardDrag(prev, activeDrag.mixedTargets);
        if (!live || live.some((entry, index) => entry.card !== entries[index].card || entry.host !== entries[index].host)) return prev;
        return prev.map(item => topIds.has(item.id) ? draggedById.get(item.id)
          : nestedByHost.has(item.id)
            ? { ...item, data: { ...item.data, cards: item.data.cards.filter((card: any) => !draggedIds.has(card.id)) } }
            : item).concat(draggedItems.filter(item => !topIds.has(item.id)));
      });
      if (!updated) {
        handlePointerCancelRef.current?.();
        return;
      }
      const [first, ...otherColumns] = nestedByHost.values();
      if (first) setDraggedColumnCard({ ...first, otherColumns });
      setSelectedItemIds([]);
      setNestedSelection?.(null);
      dragStateRef.current = {
        ...activeDrag, type: 'drag', startX: move.clientX, startY: move.clientY, startWorld: { x, y },
        items: draggedItems.map(item => {
          const { w, h } = getItemSize(item);
          return { id: item.id, startX: item.x, startY: item.y, width: w, height: h, section: SECTION_CANVAS };
        }),
        itemSnapshotsById: draggedById,
        unsortedSlots: getUnsortedSlots(current.allItems, topIds),
        originalMixedCards: new Map(entries.filter(entry => entry.target.columnId).map(entry => [entry.card.id, entry.card])),
        directDomDrag: !hasConnectedArrows(current.allItems, draggedIds),
        livePositions: new Map(),
        anchorId: getDragMotionAnchor(draggedItems)?.id ?? null,
        promoted: true,
        unsortedIds: [],
        hasDuplicated: false
      };
      setDragVisualInput?.(getDragVisualInput(dragStateRef.current));
      setDraggedIds(draggedIds);
    }

    function pickUpNestedCard() {
      // Small threshold so a click (to edit) doesn't yank the card out
      if (Math.abs(move.clientX - activeDrag.startX) + Math.abs(move.clientY - activeDrag.startY) < CARD_PICKUP_THRESHOLD) return;
      const card = activeDrag.card;
      setNestedSelection?.(null);
      const isTodoTask = activeDrag.containerType === 'todo' || activeDrag.cardItem?.type === 'todo';
      const sourceContainer = latest.current.itemById.get(activeDrag.containerId);
      const columnCardIds = !isTodoTask && activeDrag.containerType === 'column'
        ? new Set<string>(activeDrag.columnCardIds ?? [card.id]) : null;
      const pickedCards: any[] = columnCardIds
        ? (sourceContainer?.data?.cards || []).filter((candidate: any) => columnCardIds.has(candidate.id))
        : [card];
      if (columnCardIds && (sourceContainer?.data?.locked || pickedCards.length !== columnCardIds.size
          || !pickedCards.some(candidate => candidate === card)
          || pickedCards.some(candidate => candidate.data?.locked || !canBeColumnCard(candidate)))) {
        handlePointerCancelRef.current?.();
        return;
      }
      function getCardPickupSource() {
        const type = isTodoTask ? 'todo' : (card.type || 'note');
        const sourceCard = activeDrag.sourceCardId && sourceContainer?.type === 'column'
          ? (sourceContainer.data.cards || []).find((c: any) => c.id === activeDrag.sourceCardId)
          : null;
        const sourceTodo = sourceCard || sourceContainer;
        const taskComments = isTodoTask && Array.isArray(sourceTodo?.data?.attachedComments)
          ? sourceTodo.data.attachedComments.filter((thread: any) => thread.taskId === card.id) : [];
        const draggedItemId = isTodoTask ? (activeDrag.rollbackDraggedItemId || createId()) : card.id;
        const taskDraftScopes = taskComments.flatMap((thread: any) => [
          createAttachedCommentReplyDraftScope({ boardScope: latest.current.commentActions?.scopeKey,
            rootItemId: activeDrag.containerId, hostItemId: sourceTodo?.id, threadId: thread.id,
            taskId: thread.taskId ?? card.id, container: activeDrag.sourceCardId ? activeDrag.containerId : null }),
          createAttachedCommentReplyDraftScope({ boardScope: latest.current.commentActions?.scopeKey,
            rootItemId: draggedItemId, hostItemId: draggedItemId, threadId: thread.id,
            taskId: thread.taskId ?? card.id })
        ]);
        const nestedCardDraftScopes = columnCardIds
          ? pickedCards.flatMap(pickedCard => [
              ...(enumerateCommentReplyDraftScopesForItem(pickedCard, { boardScope: latest.current.commentActions?.scopeKey,
                rootItemId: activeDrag.containerId, container: activeDrag.containerId }) || [null]),
              ...(enumerateCommentReplyDraftScopesForItem(pickedCard, { boardScope: latest.current.commentActions?.scopeKey }) || [null])
            ])
          : [];
        return { type, sourceCard, sourceTodo, taskComments, draggedItemId, taskDraftScopes, nestedCardDraftScopes };
      }

      const { type, sourceCard, sourceTodo, taskComments, draggedItemId, taskDraftScopes, nestedCardDraftScopes } = getCardPickupSource();
      const extractionBlockReason = isTodoTask || activeDrag.containerType === 'column'
        ? commentScopeChangeBlock([...taskDraftScopes, ...nestedCardDraftScopes]) : null;
      if (extractionBlockReason) {
        notifyTaskMoveBlocked(extractionBlockReason);
        handlePointerCancelRef.current?.();
        return;
      }
      function getPickedUpCardData(pickedCard: any, pickedType: string) {
        const noteDefaultData = toolRegistry.note.getInitialData();
        const data = isTodoTask
          ? {
              ...toolRegistry.todo.getInitialData(),
              tasks: [normalizeTodoDepths([{ ...card }])[0]],
              ...(taskComments.length ? { attachedComments: taskComments } : {}),
              width: sourceCard?.data?.width || sourceContainer?.data.width || toolRegistry.todo.getInitialData().width
            }
          : pickedType === 'note'
            ? {
                ...noteDefaultData,
                ...normalizeNoteData(pickedCard.data || {}),
                widthGU: pickedCard.data?.widthGU,
                autoHeight: pickedCard.data?.autoHeight,
                width: Number.isFinite(pickedCard.data?.width) && pickedCard.data.width > 0
                  ? pickedCard.data.width
                  : (Number.isFinite(pickedCard.data?.widthGU) && pickedCard.data.widthGU > 0
                    ? noteDefaultData.width
                    : getDefaultItemDimensions('note').width)
              }
            : (pickedCard.data || noteDefaultData);
        return data;
      }

      const data = getPickedUpCardData(card, type);
      const { w, h } = getItemSize({ type, data });
      const sourceRect = (activeDrag.todoTaskRow || activeDrag.columnCardRow)?.getBoundingClientRect();
      const grabX = sourceRect ? Math.max(0, Math.min(w, (activeDrag.startX - sourceRect.left) / transform.scale)) : w / 2;
      const grabY = sourceRect ? Math.max(0, Math.min(h, (activeDrag.startY - sourceRect.top) / transform.scale)) : h / 2;
      const x = worldX - grabX;
      const y = worldY - grabY;
      const draggedItem = { id: draggedItemId, type, x, y, section: SECTION_CANVAS, data };
      const columnRows = new Map<string, HTMLElement>();
      const sourceList = activeDrag.columnCardRow?.parentElement;
      if (sourceList && columnCardIds) {
        for (const element of sourceList.children) {
          if (element instanceof HTMLElement && element.dataset.columnCardId && columnCardIds.has(element.dataset.columnCardId)) {
            columnRows.set(element.dataset.columnCardId, element);
          }
        }
      }
      const draggedItems = pickedCards.map((pickedCard, index) => {
        if (pickedCard.id === card.id) return { item: draggedItem, width: w, height: h };
        const pickedType = pickedCard.type || 'note';
        const pickedData = getPickedUpCardData(pickedCard, pickedType);
        const { w: width, h: height } = getItemSize({ type: pickedType, data: pickedData });
        const rect = columnRows.get(pickedCard.id)?.getBoundingClientRect();
        const dx = rect && sourceRect ? (rect.left - sourceRect.left) / transform.scale : 0;
        const dy = rect && sourceRect ? (rect.top - sourceRect.top) / transform.scale : (index + 1) * (h + 8);
        return {
          item: { id: pickedCard.id, type: pickedType, x: x + dx, y: y + dy, section: SECTION_CANVAS, data: pickedData },
          width, height
        };
      });
      activeDrag.legacyCurvePromotions = captureLegacyLineCurves(latest.current.allItems, pickedCards.map(pickedCard => pickedCard.id), {
        board: boardRef.current, transform, getDimensions: latest.current.getItemDimensions,
        cache: latest.current.columnLineCache, interfaceScale: latest.current.interfaceScale
      });
      function getPickupPlaceholder() {
        const columnSlots = columnRows.size ? sourceContainer.data.cards.flatMap((candidate: any, index: number) => {
          const row = columnRows.get(candidate.id);
          const height = row ? parseFloat(getComputedStyle(row).height) : 0;
          return height > 0 ? [{ card: candidate, index, height }] : [];
        }) : [];
        const sourceTasks = activeDrag.todoTaskRow ? normalizeTodoTasks(sourceTodo?.data?.tasks) ?? [] : [];
        const taskIndex = sourceTasks.findIndex(task => task.id === card.id);
        const taskSlot = taskIndex < 0 ? null : {
          todoId: sourceTodo.id,
          containerId: activeDrag.containerId,
          task: sourceTasks[taskIndex],
          index: taskIndex,
          height: parseFloat(getComputedStyle(activeDrag.todoTaskRow).height),
          placeholderId: activeDrag.rollbackPlaceholderTask.id,
          depths: new Map(sourceTasks.map(task => [task.id, task.depth]))
        };
        return { columnSlots, taskSlot };
      }

      const { columnSlots, taskSlot } = getPickupPlaceholder();
      let extractionGuardFailure = null;
      const removeCardAndAppendItem = (prev: any) => {
        if (isTodoTask) {
          const liveContainer = prev.find((item: any) => item.id === activeDrag.containerId);
          const liveSourceTodo = activeDrag.sourceCardId && liveContainer?.type === 'column'
            ? (liveContainer.data?.cards || []).find((source: any) => source.id === activeDrag.sourceCardId)
            : liveContainer;
          const liveTaskExists = liveSourceTodo?.type === 'todo' && (liveSourceTodo.data?.tasks || []).some((task: any) => task.id === card.id);
          const liveThreads = Array.isArray(liveSourceTodo?.data?.attachedComments) ? liveSourceTodo.data.attachedComments : [];
          if (!liveTaskExists || taskComments.some((thread: any) => !liveThreads.some((current: any) => current === thread))) {
            extractionGuardFailure = 'stale';
            return prev;
          }
          const currentBlock = commentScopeChangeBlock(taskDraftScopes);
          if (currentBlock) {
            extractionGuardFailure = currentBlock;
            return prev;
          }
        } else if (columnCardIds) {
          const liveContainer = prev.find((item: any) => item.id === activeDrag.containerId && item.type === 'column');
          const liveCards = liveContainer?.data?.cards?.filter((candidate: any) => columnCardIds.has(candidate.id));
          if (liveContainer?.data?.locked || liveCards?.length !== pickedCards.length
              || liveCards.some((candidate: any, index: number) => candidate !== pickedCards[index])) {
            extractionGuardFailure = 'stale';
            return prev;
          }
          const currentBlock = commentScopeChangeBlock(nestedCardDraftScopes);
          if (currentBlock) {
            extractionGuardFailure = currentBlock;
            return prev;
          }
        }
        return keepSectionRenderableArrows(applyLegacyLineCurves(prev, activeDrag.legacyCurvePromotions)
        .map((i: any) => {
          if (i.id !== activeDrag.containerId) return i;
          if (columnCardIds) return { ...i, data: { ...i.data, cards: (i.data.cards || []).filter((c: any) => !columnCardIds.has(c.id)) } };
          if (activeDrag.sourceCardId) {
            return {
              ...i,
              data: {
                ...i.data,
                cards: (i.data.cards || []).map((source: any) => {
                  if (source.id !== activeDrag.sourceCardId) return source;
                  const remainingTasks = (source.data?.tasks || []).filter((task: any) => task.id !== card.id);
                  return {
                    ...source,
                    data: {
                      ...source.data,
                      tasks: remainingTasks.length
                        ? normalizeTodoDepths(remainingTasks)
                        : [activeDrag.rollbackPlaceholderTask || createTodoTask({ id: createId() })],
                      ...(Array.isArray(source.data?.attachedComments) ? { attachedComments: source.data.attachedComments.filter((thread: any) => thread.taskId !== card.id) } : {})
                    }
                  };
                })
              }
            };
          }
          const remainingTasks = (i.data.tasks || []).filter((task: any) => task.id !== card.id);
          return {
            ...i,
            data: {
              ...i.data,
              tasks: remainingTasks.length
                ? normalizeTodoDepths(remainingTasks)
                : [activeDrag.rollbackPlaceholderTask || createTodoTask({ id: createId() })],
              ...(Array.isArray(i.data?.attachedComments) ? { attachedComments: i.data.attachedComments.filter((thread: any) => thread.taskId !== card.id) } : {})
            }
          };
        })
        .concat(draggedItems.map(({ item }) => item)));
      };
      const updated = activeDrag.sourceSection === SECTION_UNSORTED
        ? setAllItems(removeCardAndAppendItem) : setItems(removeCardAndAppendItem);
      if (extractionGuardFailure || updated === false) {
        notifyTaskMoveBlocked(extractionGuardFailure || 'stale');
        handlePointerCancelRef.current?.();
        return;
      }
      if (taskSlot) setDraggedTodoTask(taskSlot);
      if (columnSlots.length) setDraggedColumnCard({ columnId: activeDrag.containerId, slots: columnSlots });
      setSelectedItemIds([]);
      dragStateRef.current = {
        ...activeDrag,
        type: 'drag',
        startX: move.clientX,
        startY: move.clientY,
        startWorld: { x: worldX, y: worldY },
        items: draggedItems.map(({ item, width, height }) => ({
          id: item.id, startX: item.x, startY: item.y, width, height, section: SECTION_CANVAS
        })),
        itemSnapshotsById: new Map(draggedItems.map(({ item }) => [item.id, item])),
        directDomDrag: isTodoTask || !hasConnectedArrows(latest.current.allItems, new Set(draggedItems.map(({ item }) => item.id))),
        livePositions: new Map<string, { x: number; y: number }>(),
        anchorId: getDragMotionAnchor(draggedItems.map(({ item }) => item))?.id ?? null,
        promoted: activeDrag.sourceSection === SECTION_UNSORTED,
        unsortedIds: [],
        hasDuplicated: false
      };
      setDragVisualInput?.(getDragVisualInput(dragStateRef.current));
      setDraggedIds(new Set(draggedItems.map(({ item }) => item.id)));
      return;
    }

    if (activeDrag.type === 'card_pickup') return activeDrag.mixedTargets ? pickUpMixedGroup() : pickUpNestedCard();

    function activateItemDrag() {
      if (Math.abs(move.clientX - activeDrag.startX) + Math.abs(move.clientY - activeDrag.startY) < 6) return;
      activeDrag.type = 'drag';
      if (activeDrag.unsortedIds?.length) {
        activeDrag.unsortedSlots = getUnsortedSlots(latest.current.allItems, new Set(activeDrag.unsortedIds));
      }
      activeDrag.pendingSelectId = null;
      activeDrag.trashRect = document.getElementById('sidebar-trash')?.getBoundingClientRect() || null;
      activeDrag.unsortedEl = document.getElementById('unsorted-dropzone') || null;
      const draggedIdSet = new Set<any>(activeDrag.items.map((item: any) => item.id));
      activeDrag.directDomDrag = !hasConnectedArrows(latest.current.allItems, draggedIdSet);
      activeDrag.livePositions = new Map<string, { x: number; y: number }>();
      activeDrag.anchorId = getDragMotionAnchor(activeDrag.items)?.id ?? null;
      if (activeDrag.deselectOnDrag && latest.current.selectedItemIds.length > 0) {
        setSelectedItemIds([]);
      }
      setDragVisualInput?.(getDragVisualInput(activeDrag));
      setDraggedIds(new Set<any>(activeDrag.items.map((item: any) => item.id)));
    }

    if (activeDrag.type === 'drag_pickup') {
      activateItemDrag();
      if (activeDrag.type === 'drag_pickup') return;
    }

    if (activeDrag.type === 'marquee') {
      const bounds = {
        minX: Math.min(activeDrag.startX, worldX),
        minY: Math.min(activeDrag.startY, worldY),
        maxX: Math.max(activeDrag.startX, worldX),
        maxY: Math.max(activeDrag.startY, worldY)
      };
      setSelectionBox(bounds);
      const hits = new Set(queryBounds(bounds).map(item => item.id));
      const previous: Set<string> = activeDrag.hits;
      if (hits.size !== previous.size || [...previous].some(id => !hits.has(id))) {
        activeDrag.hits = hits;
        setMarqueeHits(hits);
      }
      return;
    }

    function trackLineAttachmentHover() {
      if (activeDrag.type === 'linking' || activeDrag.type === 'anchor_arrow') {
        activeDrag.lastPointer = { clientX: move.clientX, clientY: move.clientY, shiftKey: Boolean(move.shiftKey) };
        const original = activeDrag.itemsBefore?.find((item: any) => item.id === activeDrag.itemId);
        const excluded = activeDrag.type === 'linking' ? activeDrag.startItemId
          : original?.data?.[activeDrag.anchor === 'start' ? 'endId' : 'startId'];
        const target = findLineAttachmentTarget(move, boardRef.current, latest.current.itemById, excluded);
        activeDrag.hasHoveredAttachmentTarget = Boolean(target);
        updateLineAttachmentHover(activeDrag, target, move, () => dragStateRef.current === activeDrag
          && hasCurrentInteractionScope(latest.current, activeDrag, true), () => {
            if (activeDrag.lastPointer && dragStateRef.current === activeDrag) processPointerMoveRef.current?.({ ...activeDrag.lastPointer });
          });
      }
    }

    trackLineAttachmentHover();

    function moveNewLine() {
      activeDrag.lastPointer = { clientX: move.clientX, clientY: move.clientY, shiftKey: Boolean(move.shiftKey) };
      const endpoint = move.shiftKey && activeDrag.startConnectionPoint
        ? snapLineEndpoint(activeDrag.startConnectionPoint, { x: worldX, y: worldY }, { shiftKey: true })
        : { x: worldX, y: worldY };
      const target = findLineAttachmentTarget(move, boardRef.current, latest.current.itemById, activeDrag.startItemId);
      const attached = target && !target.blocked && !target.fixedPointDisabled
        && activeDrag.lineAttachmentHover?.ready && activeDrag.lineAttachmentHover.itemId === target.item.id
        ? getFixedLineAttachment(target, boardRef.current, latest.current.transform, { x: worldX, y: worldY }, {
          shiftKey: Boolean(move.shiftKey), fixedPoint: activeDrag.startConnectionPoint,
          gridSize: 10
        }) : null;
      if (liveLinkRef.current) {
        const startItem = latest.current.itemById.get(activeDrag.startItemId);
        const size = startItem && getItemSize(startItem);
        const origin = startItem ? { x: startItem.x + size.w / 2, y: startItem.y + size.h / 2 } : activeDrag.startConnectionPoint;
        const previewPoint = attached?.point || endpoint;
        if (origin) liveLinkRef.current.setAttribute('d', `M ${origin.x},${origin.y} L ${previewPoint.x},${previewPoint.y}`);
      }
      return;
    }

    if (activeDrag.type === 'linking') {
      return moveNewLine();
    }

    if (activeDrag.type === 'curve_arrow') {
      const curve = activeDrag.curve;
      const handle = { x: curve.handle.x + dxWorld, y: curve.handle.y + dyWorld };
      const snap = Math.hypot(handle.x - curve.straightHandle.x, handle.y - curve.straightHandle.y) < 20;
      const lineCurve = snap ? null : lineCurveFromPoint(curve.start, curve.end, handle);
      setItems((prev: any) => prev.map((item: any) => {
        if (item.id !== activeDrag.itemId) return item;
        const data = { ...item.data };
        if (lineCurve) { data.lineCurve = lineCurve; delete data.cpOffset; }
        else if (snap) { data.cpOffset = { x: 0, y: 0 }; delete data.lineCurve; }
        else return item;
        return { ...item, data };
      }));
      return;
    }

    function moveLineEndpoint() {
      activeDrag.lastPointer = { clientX: move.clientX, clientY: move.clientY, shiftKey: Boolean(move.shiftKey) };
      const original = activeDrag.itemsBefore?.find((item: any) => item.id === activeDrag.itemId);
      const fixed = activeDrag.curveEndpoints?.[activeDrag.anchor === 'start' ? 'end' : 'start'];
      const oppositeAnchor = activeDrag.anchor === 'start' ? 'end' : 'start';
      const oppositeIsFree = !original?.data?.[`${oppositeAnchor}Id`];
      const offset = original?.data?.cpOffset;
      const hasCurve = Boolean(original?.data?.lineCurve || (offset && (offset.x || offset.y)));
      const autoSnap = !move.shiftKey && oppositeIsFree && !activeDrag.hasHoveredAttachmentTarget && !hasCurve;
      const endpoint = fixed
        ? snapLineEndpoint(fixed, { x: worldX, y: worldY }, { shiftKey: Boolean(move.shiftKey), autoSnap, gridSize: 10 })
        : { x: worldX, y: worldY };
      const target: any = findLineAttachmentTarget(move, boardRef.current, latest.current.itemById,
        original?.data?.[`${activeDrag.anchor === 'start' ? 'end' : 'start'}Id`]);
      const attached = target && !target.blocked && !target.fixedPointDisabled
        && activeDrag.lineAttachmentHover?.ready && activeDrag.lineAttachmentHover.itemId === target.item.id
        ? getFixedLineAttachment(target, boardRef.current, latest.current.transform, { x: worldX, y: worldY }, {
          shiftKey: Boolean(move.shiftKey), fixedPoint: fixed, gridSize: 10
        }) : null;
      setItems((prev: any) => applyLegacyLineCurves(prev, activeDrag.legacyCurvePromotions).map((item: any) => {
        if (item.id !== activeDrag.itemId) return item;
        const point = attached?.point || endpoint;
        const data = { ...item.data, [`${activeDrag.anchor}Id`]: attached ? target.item.id : null,
          [`${activeDrag.anchor}Point`]: attached ? null : point };
        if (attached) data[`${activeDrag.anchor}Anchor`] = attached.anchor;
        else delete data[`${activeDrag.anchor}Anchor`];
        return { ...item, data };
      }));
      return;
    }

    if (activeDrag.type === 'anchor_arrow') {
      return moveLineEndpoint();
    }

    if (activeDrag.type === 'move_arrow') {
      const wrapperX = activeDrag.startItemX + dxWorld;
      const wrapperY = activeDrag.startItemY + dyWorld;
      const startPoint = { ...activeDrag.startPoint, x: activeDrag.startPoint.x + dxWorld, y: activeDrag.startPoint.y + dyWorld };
      const endPoint = { ...activeDrag.endPoint, x: activeDrag.endPoint.x + dxWorld, y: activeDrag.endPoint.y + dyWorld };
      if (![wrapperX, wrapperY, startPoint.x, startPoint.y, endPoint.x, endPoint.y].every(Number.isFinite)) return;
      setItems((prev: any) => prev.map((item: any) => {
        if (item.id !== activeDrag.itemId) return item;
        return {
          ...item,
          x: wrapperX,
          y: wrapperY,
          data: {
            ...item.data,
            startPoint,
            endPoint
          }
        };
      }));
      return;
    }

    function moveDraggedItems() {
      const draggedIds = new Set<string>(activeDrag.items.map((item: any) => item.id));
      const draggedTopItems = resolveDraggedItems(latest.current.itemById, activeDrag);
      const unsortedEl = activeDrag.unsortedEl?.isConnected ? activeDrag.unsortedEl : document.getElementById('unsorted-dropzone');
      const unsortedColumn = findUnsortedDragColumn(unsortedEl, move, draggedTopItems, draggedIds.size, latest.current.itemById);
      function hoverTrash() {
        const trashRect = activeDrag.trashRect ?? document.getElementById('sidebar-trash')?.getBoundingClientRect() ?? null;
        if (trashRect) {
          const isOver = move.clientX >= trashRect.left && move.clientX <= trashRect.right &&
                         move.clientY >= trashRect.top && move.clientY <= trashRect.bottom;
          if (isOver !== activeDrag.lastOverTrash) {
            activeDrag.lastOverTrash = isOver;
            setIsDraggingOverTrash(isOver);
          }
        }
      }

      hoverTrash();

      function hoverUnsorted() {
        // The unsorted pill (closed) or panel (open), whichever is rendered
        const unsortedRect = unsortedEl?.getBoundingClientRect();
        if (unsortedEl && unsortedRect) {
          const canMoveDraggedToUnsorted = !unsortedColumn && canDropAtUnsortedRoot(draggedTopItems, activeDrag);
          const isOver = canMoveDraggedToUnsorted
            && move.clientX >= unsortedRect.left && move.clientX <= unsortedRect.right
            && move.clientY >= unsortedRect.top && move.clientY <= unsortedRect.bottom;
          if (isOver !== activeDrag.lastOverUnsorted) {
            activeDrag.lastOverUnsorted = isOver;
            setIsDraggingOverUnsorted(isOver);
          }
          const unsortedPosition = isOver
            ? getUnsortedDropPosition(unsortedEl, move.clientY, draggedIds)
            : null;
          const slots = activeDrag.unsortedSlots;
          const originalSlot = slots?.length === draggedIds.size && slots.every((slot: any, offset: number) =>
            slot.index === (unsortedPosition?.index ?? -1) + offset);
          if (isOver || activeDrag.hadUnsortedPreview) {
            activeDrag.hadUnsortedPreview = Boolean(unsortedPosition);
            setUnsortedItemDropPreview?.((current: any) => {
              if (!unsortedPosition || originalSlot) return current === null ? current : null;
              const next = unsortedPosition.empty
                ? { empty: true }
                : { empty: false, lineTop: unsortedPosition.lineTop, lineLeft: unsortedPosition.lineLeft, lineWidth: unsortedPosition.lineWidth };
              return current?.empty === next.empty && current?.lineTop === next.lineTop
                && current?.lineLeft === next.lineLeft && current?.lineWidth === next.lineWidth ? current : next;
            });
          }
        }
      }

      hoverUnsorted();

      function hoverBoardItems() {
        // Highlight the column under the pointer that would absorb the dragged cards
        const completeDraggedGroup = draggedTopItems.length === draggedIds.size;
        function hoverSpecialDropTargets() {
          const imageTargetReady = completeDraggedGroup && draggedTopItems.length === 1 && draggedTopItems[0].type === 'file'
            ? latest.current.imageReplacementDrop?.hover(activeDrag, draggedTopItems[0], move.clientX, move.clientY)
            : (latest.current.imageReplacementDrop?.clear(), false);
          const commentTargetReady = completeDraggedGroup && draggedTopItems.length === 1 && draggedTopItems[0].type === 'comment'
            ? latest.current.commentActions?.hoverStandaloneComment?.(activeDrag, draggedTopItems[0], move.clientX, move.clientY)
            : (latest.current.commentActions?.clearStandaloneCommentHover?.(), false);
          const boardTargetReady = !activeDrag.lastOverTrash && !imageTargetReady && !commentTargetReady && completeDraggedGroup
            ? Boolean(latest.current.boardItemDrop?.hover?.(activeDrag, draggedTopItems, move.clientX, move.clientY))
            : (latest.current.boardItemDrop?.clear?.(), false);
          if (boardTargetReady) {
            if (activeDrag.lastOverUnsorted) {
              activeDrag.lastOverUnsorted = false;
              setIsDraggingOverUnsorted(false);
            }
            if (activeDrag.hadUnsortedPreview) {
              activeDrag.hadUnsortedPreview = false;
              setUnsortedItemDropPreview?.(null);
            }
          }
          return { imageTargetReady, commentTargetReady, boardTargetReady };
        }

        const { imageTargetReady, commentTargetReady, boardTargetReady } = hoverSpecialDropTargets();
        function hoverColumnOrTodo() {
          const canHoverCard = () => !activeDrag.lastOverTrash && !activeDrag.lastOverUnsorted && !boardTargetReady;
          const hoverColumn = canHoverCard() && (unsortedColumn || (completeDraggedGroup && draggedTopItems.every(canBeColumnCard)
            && findItemAt(worldX, worldY, (i: any) => i.type === 'column' && !i.data?.locked && !draggedIds.has(i.id))));
          const isDraggingTodo = !activeDrag.mixedTargets && completeDraggedGroup && draggedTopItems.every((i: any) => i.type === 'todo');
          const nestedTodo = hoverColumn && !unsortedColumn && isDraggingTodo && activeDrag.todoTaskRow && findNestedTodoAt(hoverColumn, move);
          const hoverTodo = nestedTodo || (canHoverCard() && !hoverColumn && isDraggingTodo
            && findItemAt(worldX, worldY, (i: any) => i.type === 'todo' && !draggedIds.has(i.id)));
          const nextDropTargetId = commentTargetReady || imageTargetReady || boardTargetReady ? null : (nestedTodo ? null : hoverColumn?.id) || hoverTodo?.id || null;
          const columnIndex = hoverColumn && nextDropTargetId === hoverColumn.id
            ? getColumnDropSlot(unsortedColumn ? unsortedEl : boardRef.current, hoverColumn.id, move.clientY, draggedIds).index
            : null;
          setDropTargetColumnId(nextDropTargetId, columnIndex);
          if (hoverTodo?.id || activeDrag.hadTodoIndicator) {
            activeDrag.hadTodoIndicator = Boolean(hoverTodo?.id);
            showTodoDropIndicator(hoverTodo?.id || null, move.clientY);
          }
        }

        hoverColumnOrTodo();
      }

      hoverBoardItems();

      // Alt-drag duplicates the selection once, then keeps dragging the copies.
      // All dragStateRef mutation and follow-up setState happens OUTSIDE the items
      // updater so the updater stays pure (StrictMode double-invokes updaters).
      if (move.altKey && !activeDrag.hasDuplicated && !activeDrag.columnCardIds && !activeDrag.mixedTargets) {
        activeDrag.hasDuplicated = true;
        const sources = activeDrag.items
          .map((dragItemInfo: any) => ({ dragItemInfo, item: latest.current.itemById.get(dragItemInfo.id) }))
          .filter((source: any) => source.item);
        const duplicates = latest.current.cloneForDrag?.(sources.map((source: any) => source.item));
        if (!duplicates?.length) { activeDrag.hasDuplicated = false; return; }
        if (activeDrag.interactionToken != null
            && !latest.current.extendInteractionRollbackItems?.(activeDrag.boardKey, activeDrag.interactionToken, duplicates.map((item: any) => item.id))) {
          activeDrag.hasDuplicated = false;
          return;
        }
        const canvasDuplicates = duplicates.map((item: any) => ({ ...item, section: SECTION_CANVAS }));
        activeDrag.items = canvasDuplicates.map((item: any, index: any) => ({
          id: item.id,
          startX: sources[index].dragItemInfo.startX,
          startY: sources[index].dragItemInfo.startY,
          width: getItemSize(item).w,
          height: getItemSize(item).h,
          section: SECTION_CANVAS
        }));
        activeDrag.itemSnapshotsById = new Map(canvasDuplicates.map((item: any) => [item.id, item]));
        activeDrag.unsortedIds = [];
        activeDrag.origins = undefined;
        activeDrag.unsortedSlots = undefined;
        setDragVisualInput?.(getDragVisualInput(activeDrag));
        activeDrag.promoted = true;
        activeDrag.livePositions?.clear();
        activeDrag.anchorId = getDragMotionAnchor(activeDrag.items)?.id ?? null;
        setDraggedIds(new Set<any>(duplicates.map((item: any) => item.id)));
        setSelectedItemIds(duplicates.map((item: any) => item.id));
        setAllItems((prev: any) => [...prev, ...canvasDuplicates]);
      }

      function updateDraggedPositions() {
        activeDrag.lastPointer = move;
        activeDrag.shiftKey = Boolean(move.shiftKey);
        const deltaX = worldX - activeDrag.startWorld.x;
        const deltaY = worldY - activeDrag.startWorld.y;
        activeDrag.axisLock = move.shiftKey
          ? activeDrag.axisLock ?? (Math.abs(deltaX) >= Math.abs(deltaY) ? 'x' : 'y')
          : null;
        const dragX = activeDrag.axisLock === 'y' ? 0 : deltaX;
        const dragY = activeDrag.axisLock === 'x' ? 0 : deltaY;
        const promoteUnsorted = activeDrag.unsortedIds?.length > 0 && !activeDrag.promoted;
        if (promoteUnsorted) activeDrag.promoted = true;

        if (activeDrag.directDomDrag && !promoteUnsorted) {
          for (let i = 0; i < activeDrag.items.length; i += 1) {
            const dragItemInfo = activeDrag.items[i];
            activeDrag.livePositions?.set(dragItemInfo.id, {
              x: dragItemInfo.startX + dragX,
              y: dragItemInfo.startY + dragY
            });
          }
          if (activeDrag.anchorId) {
            const baseDx = activeDrag.baseOffsetX || 0;
            const baseDy = activeDrag.baseOffsetY || 0;
            notifyDirectDragMotion({
              anchorId: activeDrag.anchorId,
              deltaX: dragX - baseDx,
              deltaY: dragY - baseDy,
              movementX: move.clientX - activeDrag.startX,
              movementY: move.clientY - activeDrag.startY
            });
          }
        } else {
          if (promoteUnsorted) {
            activeDrag.baseOffsetX = dragX;
            activeDrag.baseOffsetY = dragY;
          }
          if (!activeDrag.legacyCurvePromotions && !activeDrag.mixedTargets) {
            activeDrag.legacyCurvePromotions = captureLegacyLineCurves(latest.current.allItems, activeDrag.items.map((item: any) => item.id), {
              board: boardRef.current, transform, getDimensions: latest.current.getItemDimensions,
              cache: latest.current.columnLineCache, interfaceScale: latest.current.interfaceScale
            });
          }
          const positions = new Map<string, { x: number; y: number }>(activeDrag.items.map((item: any) =>
            [item.id, { x: item.startX + dragX, y: item.startY + dragY }]));
          const promotions = activeDrag.legacyCurvePromotions;
          const updateDraggedItems = (prev: any[]) => {
            const newItems = applyLegacyLineCurves(prev, promotions).map((item: any) => {
              const position = positions.get(item.id);
              if (!position) return item;
              return { ...item, ...position, ...(promoteUnsorted ? { section: SECTION_CANVAS } : {}) };
            });
            return promoteUnsorted ? keepSectionRenderableArrows(newItems) : newItems;
          };
          if (activeDrag.promoted) setAllItems(updateDraggedItems);
          else setItems(updateDraggedItems);
        }
      }

      updateDraggedPositions();
    }

    function resizeDraggedItem() {
      function resizeItem(prev: any) {
        const currentItem = prev.find((i: any) => i.id === activeDrag.itemId);
        if (!currentItem) return prev;
        if (activeDrag.columnWidthModel) {
          if (currentItem.type !== 'column' || currentItem.data.locked) return prev;
          const savedWidth = columnResizeWidth === activeDrag.startWidth ? activeDrag.savedColumnWidth : columnResizeWidth;
          if (currentItem.data.width === savedWidth) return prev;
          const data = { ...currentItem.data };
          if (savedWidth === undefined) delete data.width;
          else data.width = savedWidth;
          return prev.map((item: any) => item === currentItem ? { ...item, data } : item);
        }

        function getResizeDimensions() {
          let newWidth = Math.max(gridSize * 3, snapToGrid(activeDrag.startWidth + dxWorld));
          let newHeight = Math.max(gridSize * 2, snapToGrid(activeDrag.startHeight + dyWorld));

          const naturalAspectRatio = currentItem.type === 'file' && currentItem.data.attachmentId === activeDrag.fileAttachmentId
            ? activeDrag.fileImageAspectRatio : currentItem.data.imageAspectRatio;
          const fileAspectRatio = currentItem.data.imageFrameAspectRatio ?? naturalAspectRatio;
          if (currentItem.type === 'file' && Number.isFinite(fileAspectRatio) && fileAspectRatio > 0) {
            const ratio = fileAspectRatio;
            const requestedWidth = Math.max(activeDrag.startWidth + dxWorld, (activeDrag.startHeight + dyWorld) * ratio);
            // Image media has a four-grid-unit minimum in both dimensions.
            newWidth = Math.max(IMAGE_MIN_DIMENSION, IMAGE_MIN_DIMENSION * ratio, snapToGrid(requestedWidth));
            newHeight = newWidth / ratio;
          } else if (currentItem.type === 'draw' && currentItem.data.scaleStrokes === true) {
            const ratio = currentItem.data.originalWidth / currentItem.data.originalHeight;
            const requestedWidth = Math.max(activeDrag.startWidth + dxWorld, (activeDrag.startHeight + dyWorld - 2) * ratio + 2);
            newWidth = Math.max(gridSize, snapToGrid(requestedWidth), 2.01);
            newHeight = (newWidth - 2) / ratio + 2;
          } else if (currentItem.type === 'draw') {
            const ratio = activeDrag.startWidth / activeDrag.startHeight;
            const mouseWidth = activeDrag.startWidth + dxWorld;
            const mouseHeight = activeDrag.startHeight + dyWorld;
            if (mouseWidth / ratio > mouseHeight) {
              newWidth = Math.max(gridSize * 2, snapToGrid(mouseWidth));
              newHeight = newWidth / ratio;
            } else {
              newHeight = Math.max(gridSize * 2, snapToGrid(mouseHeight));
              newWidth = newHeight * ratio;
            }
          }
          return { newWidth, newHeight, fileAspectRatio };
        }

        const { newWidth, newHeight, fileAspectRatio } = getResizeDimensions();

        const nextData = currentItem.type === 'color'
          ? { ...currentItem.data, width: newWidth }
          : { ...currentItem.data, width: newWidth, height: newHeight };
        const cardResizePatch = getCardTool(currentItem.type)?.computeResize?.(
          activeDrag,
          currentItem,
          { x: worldX, y: worldY },
          { zoomScale: latest.current.transform?.scale }
        );
        if (cardResizePatch) Object.assign(nextData, cardResizePatch);
        if (currentItem.type === 'file' && Number.isFinite(fileAspectRatio) && fileAspectRatio > 0) {
          nextData.imageAspectRatio = currentItem.data.imageFrameAspectRatio ? currentItem.data.imageAspectRatio : fileAspectRatio;
        }
        function applyNoteAndLinkWidth() {
          if (currentItem.type === 'note') {
            if (activeDrag.noteHeightModel) {
              const pointerWorld = toWorld(move);
              const startDistance = activeDrag.resizeStartDistanceY;
              const distance = pointerWorld.y - activeDrag.resizeOriginY;
              const rawHeightGU = Number.isFinite(startDistance) && startDistance > 0
                ? activeDrag.startHeightGU * distance / startDistance
                : (activeDrag.startHeight + dyWorld) / 10;
              const previewHeightGU = Math.max(activeDrag.minimumHeightGU, rawHeightGU);
              nextData.height = previewHeightGU * 10;
              nextData.autoHeight = false;
              nextData.minHeightGU = previewHeightGU;
              nextData.maxHeightGU = previewHeightGU;
            } else {
              nextData.minHeight = newHeight;
            }
            if (Number.isFinite(activeDrag.startWidthGU) && activeDrag.startWidthGU > 0) {
              const pointerWorld = toWorld(move);
              const startDistance = activeDrag.resizeStartDistance;
              const distance = pointerWorld.x - activeDrag.resizeOriginX;
              const widthGU = Number.isFinite(startDistance) && startDistance > 0
                ? Math.max(NOTE_MIN_WIDTH_GU, activeDrag.startWidthGU * distance / startDistance)
                : Math.max(NOTE_MIN_WIDTH_GU, getNoteGridUnitsFromWidth(activeDrag.startWidth + dxWorld, latest.current.interfaceScale));
              nextData.widthGU = Math.round(widthGU * 100) / 100;
              nextData.width = nextData.widthGU * 10 - 2;
            }
          }
          if (currentItem.type === 'link' && activeDrag.linkWidthModel) {
            const pointerWorld = toWorld(move);
            const startDistance = activeDrag.resizeStartDistance;
            const distance = pointerWorld.x - activeDrag.resizeOriginX;
            const minimumWidthGU = activeDrag.minimumWidthGU || LINK_MIN_WIDTH_GU;
            const widthGU = Number.isFinite(startDistance) && startDistance > 0
              ? Math.max(minimumWidthGU, activeDrag.startWidthGU * distance / startDistance)
              : Math.max(minimumWidthGU, getNoteGridUnitsFromWidth(activeDrag.startWidth + dxWorld, latest.current.interfaceScale));
            nextData.widthGU = Math.round(widthGU * 100) / 100;
            nextData.width = nextData.widthGU * 10 - 2;
          }
        }

        applyNoteAndLinkWidth();
        function applyLinkMediaResize() {
          if (currentItem.type !== 'link' || (!activeDrag.linkRichMediaModel && !activeDrag.linkImageMediaModel)) return true;
          return applyLinkResizeMovePatch(
            nextData,
            currentItem,
            activeDrag,
            toWorld(move),
            getRichMediaNonMediaHeight(activeDrag, latest.current.transform?.scale, activeDrag.startInterfaceScale)
          );
        }

        if (!applyLinkMediaResize()) return prev;
        if (currentItem.type === 'color' && activeDrag.colorWidthModel) {
          Object.assign(nextData, getColorResizeData(activeDrag, toWorld(move), currentItem.data));
        }
        function resizeDataChanged() {
          return currentItem.data.width !== nextData.width || currentItem.data.widthGU !== nextData.widthGU || currentItem.data.height !== nextData.height
              || linkMediaResizeDataChanged(currentItem.data, nextData, activeDrag)
              || noteResizeHeightChanged(currentItem, nextData, activeDrag, newHeight);
        }

        if (resizeDataChanged()) {
          return prev.map((item: any) => item.id === activeDrag.itemId ? { ...item, data: nextData } : item);
        }
        return prev;
      }

      setItems(resizeItem);
    }

    function moveOrResizeItem() {
      if (activeDrag.type === 'pan') {
        const dx = move.clientX - activeDrag.startX;
        const dy = move.clientY - activeDrag.startY;
        setTransform((prev: any) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }), 'preserve', { pan: true });
        dragStateRef.current.startX = move.clientX;
        dragStateRef.current.startY = move.clientY;
      } else if (activeDrag.type === 'drag') {
        moveDraggedItems();
      } else if (activeDrag.type === 'resize') {
        resizeDraggedItem();
      }
    }

    moveOrResizeItem();
  }, [boardRef, toWorld, getItemSize, queryBounds, findItemAt, findNestedTodoAt, showTodoDropIndicator, setItems, setAllItems, setSelectedItemIds, setNestedSelection, setSelectionBox, setMarqueeHits, setTransform, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setUnsortedItemDropPreview, setDropTargetColumnId, dragStateRef, liveLinkRef, onDragEnd, setDraggedIds, setDraggedColumnCard, setDraggedTodoTask, setDragVisualInput, finishInteraction, commentScopeChangeBlock, notifyTaskMoveBlocked]);

  useLayoutEffect(() => { processPointerMoveRef.current = processPointerMove; }, [processPointerMove]);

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
  }, [boardIdentity, boardRef, canInteract, dragStateRef, panByDragEdge]);

  const handlePointerMove = useCallback((e: any) => {
    // Returns true when the touch candidate consumes this move.
    const handleTouchCandidateMove = () => {
      const touchCandidate: any = touchCandidateRef.current;
      if (touchCandidate?.pointerId !== e.pointerId) return false;
      if (!touchCandidate.activated && movedCanvasTouch(touchCandidate.startX, touchCandidate.startY, e.clientX, e.clientY)) {
        if (performance.now() < touchCandidate.deadlineAt) {
          clearTouchCandidate(e.pointerId);
          return true;
        }
        touchCandidate.activateWhenReady();
      }
      return touchCandidate.activated && !touchCandidate.acceptedTouchMove;
    };

    const trackLinkMediaResizePointer = (activeDrag: any) => {
      if (activeDrag.linkRichMediaModel || activeDrag.linkImageMediaModel) {
        activeDrag.latestResizePointer = {
          clientX: e.clientX,
          clientY: e.clientY,
          altKey: Boolean(e.altKey)
        };
      }
      if (activeDrag.linkImageMediaModel) activeDrag.imageResizeModifierDown = isImageResizeUnlockModifierDown(e);
    };

    // Drawing keeps full pointer fidelity through refs and the live SVG node.
    const extendDrawingStroke = () => {
      if (liveDrawingStrokeRef.current && e.pageY > window.innerHeight - 120 && !drawingToolbarHiddenRef.current) {
        drawingToolbarHiddenRef.current = true;
        setDrawingToolbarHidden(true);
      }
      const { x: worldX, y: worldY } = toWorld(e);
      const stroke = appendDrawingPoint(liveDrawingStrokeRef.current, {
        x: worldX,
        y: worldY,
        pressure: getDrawingPressure(e)
      });
      if (stroke === liveDrawingStrokeRef.current) return;
      liveDrawingStrokeRef.current = stroke;
      livePointsRef.current = stroke.points;
      latest.current.onDrawingPathUpdate?.(stroke);
      updateLiveStroke(liveStrokeRef.current, {
        ...stroke,
        color: latest.current.adaptStrokeColor(stroke.color)
      });
    };

    if (handleTouchCandidateMove()) return;
    const activeDrag = dragStateRef.current;
    if (!activeDrag) return;
    if (e.pointerId !== undefined && activeDrag.pointerId !== undefined && e.pointerId !== activeDrag.pointerId) return;
    trackLinkMediaResizePointer(activeDrag);

    if (activeDrag.type === 'drawing') {
      extendDrawingStroke();
      return;
    }

    // Coalesce pointer movement to one update per frame.
    pendingMoveRef.current = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey, shiftKey: e.shiftKey };
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        const move = pendingMoveRef.current;
        pendingMoveRef.current = null;
        if (move && dragStateRef.current) {
          processPointerMove(move);
          const type = dragStateRef.current?.type;
          if (type === 'drag' || type === 'marquee') dragEdgeScrollRef.current?.update(move);
        }
      });
    }
  }, [toWorld, processPointerMove, liveStrokeRef, livePointsRef, dragStateRef, clearTouchCandidate]);

  useLayoutEffect(() => {
    handlePointerMoveRef.current = handlePointerMove;
  }, [handlePointerMove]);

  // Applies any still-pending move so pointer-up logic sees final positions.
  const flushPendingMove = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    const move = pendingMoveRef.current;
    pendingMoveRef.current = null;
    if (move && dragStateRef.current) processPointerMove(move);
  }, [processPointerMove, dragStateRef]);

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
    if (activeDrag?.type === 'marquee') {
      const targets = activeDrag.additive ? getSelectionTargets(activeDrag.nestedSelectionBefore) : [];
      const ids = activeDrag.additive ? [...activeDrag.selectedBefore, ...activeDrag.hits] : [...activeDrag.hits];
      setSelectionTargets([...targets, ...ids.map(cardId => ({ columnId: null, cardId }))]);
    }

    function finishNoteHeightResize() {
      if (activeDrag?.noteHeightModel) {
        const moved = Math.abs(e.clientX - activeDrag.startX) > 0.5 || Math.abs(e.clientY - activeDrag.startY) > 0.5;
        if (moved) {
          const currentItem = latest.current.itemById.get(activeDrag.itemId);
          function measureNoteAtFinalWidth() {
            const noteElement = [...document.querySelectorAll('[data-board-item-id]')]
              .find(element => element.getAttribute('data-board-item-id') === activeDrag.itemId);
            const noteCard: any = noteElement?.querySelector?.('.mila-canvas-note') || null;
            const originalInlineWidth = noteCard?.style.width;
            if (noteCard && Number.isFinite(activeDrag.startWidthGU)) {
              const pointerWorld = toWorld(e);
              const startDistance = activeDrag.resizeStartDistance;
              const distance = pointerWorld.x - activeDrag.resizeOriginX;
              const unsnappedWidthGU = Number.isFinite(startDistance) && startDistance > 0
                ? Math.max(NOTE_MIN_WIDTH_GU, activeDrag.startWidthGU * distance / startDistance)
                : activeDrag.startWidthGU;
              const widthGU = Math.max(NOTE_MIN_WIDTH_GU, Math.abs(unsnappedWidthGU - 34) < 2 ? 34 : Math.round(unsnappedWidthGU));
              noteCard.style.width = `${getNoteWidthFromGridUnits(widthGU, latest.current.interfaceScale)}px`;
            }
            const measured = measureNoteResizeContent(
              noteCard || noteElement,
              latest.current.transform?.scale,
              latest.current.interfaceScale,
              currentItem?.data?.backgroundColor === 'transparent'
            );
            if (noteCard && originalInlineWidth !== undefined) noteCard.style.width = originalInlineWidth;
            return { measured };
          }

          const { measured } = measureNoteAtFinalWidth();
          function commitNoteHeight() {
            if (currentItem?.type === 'note') {
              const contentHeight = measured?.contentHeight ?? activeDrag.startContentHeight ?? 0;
              const interfaceScaleAtStart = activeDrag.startInterfaceScale || latest.current.interfaceScale || 1;
              const nativeGrid = 10 * interfaceScaleAtStart;
              const pointerWorld = toWorld(e);
              const startDistance = activeDrag.resizeStartDistanceY;
              const distance = pointerWorld.y - activeDrag.resizeOriginY;
              const rawHeightGU = Number.isFinite(startDistance) && startDistance > 0
                ? activeDrag.startHeightGU * distance / startDistance
                : activeDrag.startHeightGU || activeDrag.startHeight / 10;
              const containerGU = Math.max(
                measured?.minimumHeightGU || activeDrag.minimumHeightGU || NOTE_DEFAULT_MIN_HEIGHT_GU,
                Math.round(rawHeightGU) - 2 / nativeGrid
              );
              const overflow = contentHeight - containerGU * nativeGrid;
              const heightFields: any = { autoHeight: overflow >= 0 && overflow <= 20, height: containerGU * 10 };
              if (overflow > 20) heightFields.maxHeightGU = containerGU;
              else if (overflow < 0) heightFields.minHeightGU = containerGU;
              const committedMax = overflow > 20;
              setItems((previous: any) => previous.map((item: any) => {
                if (item.id !== activeDrag.itemId) return item;
                const data = { ...item.data, ...heightFields };
                if (heightFields.minHeightGU === undefined) delete data.minHeightGU;
                if (heightFields.maxHeightGU === undefined) delete data.maxHeightGU;
                return { ...item, data };
              }));
              if (committedMax) setEditingItemId(null);
            }
          }

          commitNoteHeight();
        } else {
          setItems((previous: any) => restoreCancelledInteraction(previous, activeDrag));
        }
      }
    }

    finishNoteHeightResize();
    function finishPendingDragPickup() {
      if (activeDrag?.type === 'drag_pickup' || (activeDrag?.type === 'card_pickup' && activeDrag.mixedTargets)) {
        if (activeDrag.mixedAnchor) setSelectionTargets([activeDrag.mixedAnchor]);
        if (activeDrag.pendingSelectId) {
          setSelectedItemIds([activeDrag.pendingSelectId]);
        }
        dragStateRef.current = null;
        finishInteraction(activeDrag);
        onDragEnd?.();
        setCursorMode('auto');
        setIsDraggingOverTrash(false);
        setIsDraggingOverUnsorted(false);
        setUnsortedItemDropPreview?.(null);
        setDropTargetColumnId(null);
        clearTodoDropIndicator();
        return true;
      }
      return false;
    }

    if (finishPendingDragPickup()) return;

    function getMovedMediaResizePointer() {
      const releasePointer = activeDrag.releaseResizePointer || { clientX: activeDrag.startX, clientY: activeDrag.startY };
      const moved = Math.abs(releasePointer.clientX - activeDrag.startX) > 0.5
        || Math.abs(releasePointer.clientY - activeDrag.startY) > 0.5;
      return moved ? releasePointer : null;
    }

    function finishWidthResize() {
      if (activeDrag?.type !== 'resize') return;
      if (activeDrag.colorWidthModel) {
        const moved = Math.abs(e.clientX - activeDrag.startX) > 0.5 || Math.abs(e.clientY - activeDrag.startY) > 0.5;
        if (moved) {
          const worldPoint = toWorld(e);
          setItems((previous: any) => {
            const currentItem = previous.find((item: any) => item.id === activeDrag.itemId && item.type === 'color');
            if (!currentItem) return previous;
            const previewPatch = getColorResizeData(activeDrag, worldPoint, currentItem.data);
            const dataPatch = {
              ...previewPatch,
              width: Math.max(COLOR_SWATCH_MIN_WIDTH_GU, Math.round(previewPatch.width))
            };
            if (dataPatch.width === currentItem.data.width
                && dataPatch.media.width === currentItem.data.media?.width
                && dataPatch.media.height === currentItem.data.media?.height) return previous;
            return previous.map((item: any) => item.id === activeDrag.itemId
              ? { ...item, data: { ...item.data, ...dataPatch } }
              : item);
          });
        }
      } else if (activeDrag.linkRichMediaModel) {
        const releasePointer = getMovedMediaResizePointer();
        if (releasePointer) {
          setItems((previous: any) => {
            const currentItem = previous.find((item: any) => item.id === activeDrag.itemId && item.type === 'link'
              && isRichLinkMediaVisible(item.data));
            if (!currentItem) return previous;
            const identity = activeDrag.startMediaIdentity;
            if (currentItem.data.url !== identity.url
                || currentItem.data.media.provider !== identity.provider
                || currentItem.data.media.videoId !== identity.videoId
                || currentItem.data.media.hash !== identity.hash) return previous;
            const patch = getRichMediaResizeData(
              activeDrag,
              currentItem,
              toWorld(releasePointer),
              activeDrag.startInterfaceScale,
              getRichMediaNonMediaHeight(activeDrag, latest.current.transform?.scale, activeDrag.startInterfaceScale),
              true
            );
            if (!patch) return previous;
            return previous.map((item: any) => item.id === activeDrag.itemId
              ? { ...item, data: {
                ...item.data,
                widthGU: patch.widthGU,
                width: patch.width,
                media: patch.media,
                mediaOnlyDisplay: patch.mediaOnlyDisplay
              } }
              : item);
          });
        }
      } else if (activeDrag.linkImageMediaModel) {
        const releasePointer = getMovedMediaResizePointer();
        if (releasePointer) {
          setItems((previous: any) => {
            const currentItem = previous.find((item: any) => item.id === activeDrag.itemId && item.type === 'link'
              && item.data?.showMedia !== false && hasLinkMediaPoster(item.data));
            if (!hasSameLinkImageResizeIdentity(currentItem, activeDrag.startImageIdentity)) return previous;
            const frameSize = isValidLinkImageSize(currentItem.data.imageFrameSize)
              ? currentItem.data.imageFrameSize
              : currentItem.data.imageSize;
            if (!isValidLinkImageSize(frameSize)) return previous;
            const patch: any = getLinkImageResizeData(
              activeDrag,
              currentItem,
              toWorld(releasePointer),
              activeDrag.startInterfaceScale,
              getRichMediaNonMediaHeight(activeDrag, latest.current.transform?.scale, activeDrag.startInterfaceScale),
              true
            );
            if (!patch) return previous;
            return previous.map((item: any) => {
              if (item.id !== activeDrag.itemId) return item;
              const data = { ...item.data, widthGU: patch.widthGU, width: patch.width, mediaOnlyDisplay: patch.mediaOnlyDisplay };
              if (patch.updateFrameSize) data.imageFrameSize = patch.imageFrameSize;
              else if (Object.hasOwn(activeDrag, 'startImageFrameSize')) data.imageFrameSize = activeDrag.startImageFrameSize;
              else delete data.imageFrameSize;
              return { ...item, data };
            });
          });
        }
      } else if (Number.isFinite(activeDrag.startWidthGU)) {
        setItems((previous: any) => {
          const currentItem = previous.find((item: any) => item.id === activeDrag.itemId
            && (item.type === 'note' || item.type === 'link'));
          if (!Number.isFinite(currentItem?.data?.widthGU)) return previous;
          const unsnappedWidthGU = currentItem.data.widthGU;
          const isNoteWidth = currentItem.type === 'note';
          const snappedWidthGU = isNoteWidth && Math.abs(unsnappedWidthGU - 34) < 2
            ? 34
            : Math.round(unsnappedWidthGU);
          const minimumWidthGU = isNoteWidth
            ? NOTE_MIN_WIDTH_GU
            : (currentItem.data.image ? 3 : LINK_MIN_WIDTH_GU);
          const widthGU = Math.max(minimumWidthGU, snappedWidthGU);
          if (currentItem.data.widthGU === widthGU && currentItem.data.width === widthGU * 10 - 2) return previous;
          return previous.map((item: any) => item.id === activeDrag.itemId
            ? { ...item, data: { ...item.data, widthGU, width: widthGU * 10 - 2 } }
            : item);
        });
      }
    }

    finishWidthResize();
    const unsortedRoot = activeDrag?.type === 'drag' ? document.getElementById('unsorted-dropzone') : null;
    const draggedTopItems = activeDrag?.type === 'drag' ? resolveDraggedItems(latest.current.itemById, activeDrag) : [];
    const unsortedColumn = findUnsortedDragColumn(unsortedRoot, e, draggedTopItems, activeDrag?.items?.length, latest.current.itemById);
    function dropOnWorkspaceTarget() {
      function finishItemTargetDrop(clearSelection: boolean) {
        latest.current.boardItemDrop?.clear?.();
        clearTodoDropIndicator();
        dragStateRef.current = null;
        if (clearSelection) {
          setSelectedItemIds([]);
          setNestedSelection?.(null);
        }
        finishInteraction(activeDrag);
        onDragEnd?.();
        setIsDraggingOverTrash(false);
        setIsDraggingOverUnsorted(false);
        setUnsortedItemDropPreview?.(null);
        setDropTargetColumnId(null);
        setSelectionBox(null);
        setCursorMode('auto');
      }

      const droppedOnTrash = activeDrag?.type === 'drag' && isPointerOverElement('sidebar-trash', e);
      const droppedOnUnsorted = activeDrag?.type === 'drag' && !unsortedColumn && isPointerOverElement('unsorted-dropzone', e);

      if (droppedOnTrash) {
        latest.current.boardItemDrop?.clear?.();
        clearTodoDropIndicator();
        deleteItems(activeDrag.items.map((item: any) => item.id));
        setIsDraggingOverTrash(false);
        setIsDraggingOverUnsorted(false);
        setUnsortedItemDropPreview?.(null);
        setDropTargetColumnId(null);
        dragStateRef.current = null;
        finishInteraction(activeDrag);
        setSelectionBox(null);
        setCursorMode('auto');
        onDragEnd?.();
        return true;
      }

      if (activeDrag?.type === 'drag' && latest.current.commentActions?.dropStandaloneComment?.(activeDrag, e.clientX, e.clientY)) {
        finishItemTargetDrop(true);
        return true;
      }

      if (activeDrag?.type === 'drag' && latest.current.imageReplacementDrop?.drop(activeDrag, e.clientX, e.clientY)) {
        finishItemTargetDrop(false);
        return true;
      }

      // Dropping onto a board card, shortcut, or breadcrumb moves the dragged items into that board's Unsorted section.
      const boardDrop = activeDrag?.type === 'drag'
        ? latest.current.boardItemDrop?.drop?.(activeDrag, draggedTopItems, e.clientX, e.clientY)
        : null;
      if (boardDrop) {
        clearPendingDirectDragMotion();
        clearTodoDropIndicator();
        const moveRequests = takeDragForTransfer(activeDrag);
        resetDragUi(activeDrag);
        void latest.current.boardItemDrop?.move?.({ items: moveRequests, boardId: boardDrop.boardId });
        return true;
      }

      function dropOnUnsorted() {
        // Dropping onto the Unsorted pill/panel moves the dragged items there
        if (droppedOnUnsorted) {
          if (!canDropAtUnsortedRoot(draggedTopItems, activeDrag)) {
            handlePointerCancelRef.current?.();
            return true;
          }
          const ids = activeDrag.items.map((item: any) => item.id);
          const unsortedRoot = document.getElementById('unsorted-dropzone');
          const insertion = getUnsortedDropPosition(unsortedRoot, e.clientY, new Set<any>(ids));
          if (activeDrag.mixedTargets && !moveItemsToUnsorted?.(ids, insertion?.beforeId ?? null, true, Boolean(insertion))) {
            handlePointerCancelRef.current?.();
            return true;
          }
          clearTodoDropIndicator();
          dragStateRef.current = null;
          if (!activeDrag.mixedTargets) moveItemsToUnsorted?.(ids, insertion?.beforeId, false, Boolean(insertion));
          setUnsortedItemDropPreview?.(null);
          finishInteraction(activeDrag);
          onDragEnd?.();
          setIsDraggingOverUnsorted(false);
          setUnsortedItemDropPreview?.(null);
          setDropTargetColumnId(null);
          setSelectionBox(null);
          setCursorMode('auto');
          return true;
        }
      }

      if (dropOnUnsorted()) return true;
    }

    if (dropOnWorkspaceTarget()) return;

    // Dropping cards onto a column absorbs them
    function dropOnCanvas() {
      if (activeDrag?.type === 'drag') {
        const { x: worldX, y: worldY } = toWorld(e);

        const draggedIds = new Set<string>(activeDrag.items.map((i: any) => i.id));
        const canAbsorbGroup = draggedTopItems.length === draggedIds.size && draggedTopItems.length > 0
          && draggedTopItems.every(canBeColumnCard);
        const targetColumn = unsortedColumn || (canAbsorbGroup && findItemAt(worldX, worldY,
          (i: any) => i.type === 'column' && !i.data?.locked && !draggedIds.has(i.id)));

        const nestedTodo = targetColumn && !unsortedColumn && activeDrag.todoTaskRow && draggedTopItems.every((item: any) => item.type === 'todo')
          && findNestedTodoAt(targetColumn, e);
        if (targetColumn && !nestedTodo) {
          function absorbIntoColumnTarget() {
            const columnDraftScopes = draggedTopItems.flatMap((item: any) => {
              const sourceScopes = enumerateCommentReplyDraftScopesForItem(item, { boardScope: latest.current.commentActions?.scopeKey });
              const destinationScopes = enumerateCommentReplyDraftScopesForItem(item, { boardScope: latest.current.commentActions?.scopeKey,
                rootItemId: targetColumn.id, container: targetColumn.id });
              return sourceScopes === null || destinationScopes === null ? [null] : [...sourceScopes, ...destinationScopes];
            });
            const columnBlockReason = commentScopeChangeBlock(columnDraftScopes);
            if (columnBlockReason) {
              notifyTaskMoveBlocked(columnBlockReason);
              handlePointerCancelRef.current?.();
              return true;
            }
            const slot = getColumnDropSlot(unsortedColumn ? unsortedRoot : boardRef.current, targetColumn.id, e.clientY, draggedIds);
            const useAllSections = Boolean(unsortedColumn || activeDrag.promoted
              || draggedTopItems.some(item => itemSection(item) === SECTION_UNSORTED));
            let columnGuardFailure = null;
            let unchangedOrder = false;
            const absorbIntoColumn = (prev: any) => {
              const absorbable = prev.filter((item: any) => draggedIds.has(item.id));
              const destination = prev.find((item: any) => item.id === targetColumn.id && item.type === 'column');
              const liveById = new Map<any, any>(absorbable.map((item: any) => [item.id, item]));
              const orderedLiveItems = draggedTopItems.map((item: any) => liveById.get(item.id));
              if (!destination || destination.data?.locked || itemSection(destination) !== itemSection(targetColumn)
                  || absorbable.length !== draggedIds.size
                  || orderedLiveItems.some((item: any) => !item || item.data?.locked || !canBeColumnCard(item))) {
                columnGuardFailure = 'stale';
                return prev;
              }
              const currentScopes = orderedLiveItems.flatMap((item: any) => {
                const sourceScopes = enumerateCommentReplyDraftScopesForItem(item, { boardScope: latest.current.commentActions?.scopeKey });
                const destinationScopes = enumerateCommentReplyDraftScopesForItem(item, { boardScope: latest.current.commentActions?.scopeKey,
                  rootItemId: targetColumn.id, container: targetColumn.id });
                return sourceScopes === null || destinationScopes === null ? [null] : [...sourceScopes, ...destinationScopes];
              });
              if (JSON.stringify(currentScopes) !== JSON.stringify(columnDraftScopes)) {
                columnGuardFailure = 'stale';
                return prev;
              }
              const currentBlock = commentScopeChangeBlock(currentScopes);
              if (currentBlock) {
                columnGuardFailure = currentBlock;
                return prev;
              }
              const absorbedIds = new Set<any>(absorbable.map((item: any) => item.id));
              const isColumnReorder = activeDrag.columnCardRow && activeDrag.containerId === destination.id;
              const originalCards = isColumnReorder
                ? (activeDrag.allItemsBefore || activeDrag.itemsBefore)?.find((item: any) => item.id === destination.id)?.data?.cards
                : undefined;
              const originalsById = new Map<string, any>(originalCards?.map((card: any) => [card.id, card]));
              // Keep the original ids so nested boards retain their children.
              const absorbableById = new Map<any, any>(absorbable.map((item: any) => [item.id, item]));
              const newCards = activeDrag.items.map((dragItem: any) => absorbableById.get(dragItem.id)).filter(Boolean).map((item: any) => {
                const original = originalsById.get(item.id) ?? activeDrag.originalMixedCards?.get(item.id);
                if (original) return original;
                const card = { ...item };
                delete card.x;
                delete card.y;
                delete card.section;
                return card;
              });
              const cards = insertAtColumnDropSlot(destination.data.cards || [], newCards, slot);
              if (originalCards?.length === cards.length && cards.every((card, index) => card.id === originalCards[index].id)) {
                unchangedOrder = true;
                return restoreCancelledInteraction(prev, useAllSections
                  ? { ...activeDrag, itemsBefore: activeDrag.allItemsBefore } : activeDrag);
              }
              const next = prev
                .filter((item: any) => !absorbedIds.has(item.id))
                .map((item: any) => item.id === destination.id
                  ? { ...item, data: { ...item.data, cards } }
                  : item);
              return useAllSections ? keepSectionRenderableArrows(next) : keepRenderableArrows(next);
            };
            const updated = useAllSections ? setAllItems(absorbIntoColumn) : setItems(absorbIntoColumn);
            if (columnGuardFailure || updated === false) {
              notifyTaskMoveBlocked(columnGuardFailure || 'stale');
              handlePointerCancelRef.current?.();
              return true;
            }
            const groupIds = activeDrag.mixedTargets ? activeDrag.items.map((item: any) => item.id) : activeDrag.columnCardIds;
            if (unsortedColumn && !slot.prepend && !unchangedOrder) {
              revealUnsortedDrop(activeDrag.items[0].id, targetColumn.id);
            }
            if (slot.prepend) {
              setSelectedItemIds([]);
              setNestedSelection?.(null);
              setEditingItemId(null);
            } else if (groupIds) {
              const selection = makeNestedSelection(targetColumn.id, groupIds);
              const primaryId = activeDrag.nestedSelectionBefore?.cardId;
              setSelectedItemIds([]);
              setNestedSelection?.(selection && groupIds.includes(primaryId)
                ? { ...selection, cardId: primaryId } : selection);
            } else {
              setSelectedItemIds([targetColumn.id]);
            }
          }

          if (absorbIntoColumnTarget()) return true;
          return false;
        } else {
          function isOriginalTodo(targetTodo: any) {
            return nestedTodo
              ? activeDrag.containerId === targetColumn.id && activeDrag.sourceCardId === targetTodo.id
              : activeDrag.containerId === targetTodo.id && !activeDrag.sourceCardId;
          }

          function getTasksToInsert(targetTodo: any, draggedTodos: any[]) {
            const incomingTasks = draggedTodos.flatMap((item: any) => item.data.tasks || []);
            const isSourceTodo = isOriginalTodo(targetTodo);
            const destinationTasks = (targetTodo.data.tasks || []).filter((task: any) =>
              !isSourceTodo || task.id !== activeDrag.rollbackPlaceholderTask?.id);
            return { destinationTasks, tasksToInsert: avoidTaskIdCollisions(destinationTasks, incomingTasks) };
          }

          function absorbIntoTodoTarget() {
            // To-do cards absorb tasks from another to-do card. This is also how
            // a task pulled out of a list is returned to that list or moved into a
            // different one.
            const draggedTodos = !activeDrag.mixedTargets && draggedTopItems.length > 0 && draggedTopItems.every((item: any) => item.type === 'todo')
              ? draggedTopItems
              : [];
            const targetTodo = nestedTodo || (draggedTodos.length > 0 && findItemAt(
              worldX,
              worldY,
              (item: any) => item.type === 'todo' && !draggedIds.has(item.id)
            ));

            if (targetTodo) {
              const absorbedIds = new Set<any>(draggedIds);
              const { destinationTasks, tasksToInsert } = getTasksToInsert(targetTodo, draggedTodos);
              let taskOffset = 0;
              const taskIdRemaps = draggedTodos.map((item: any) => {
                const taskIds = new Map<any, any>((item.data.tasks || []).map((task: any, index: any) => [task.id, tasksToInsert[taskOffset + index]?.id || task.id]));
                taskOffset += (item.data.tasks || []).length;
                return taskIds;
              });
              const malformedSourceComments = draggedTodos.some((item: any) => Object.hasOwn(item.data || {}, 'attachedComments')
                && (!Array.isArray(item.data.attachedComments) || item.data.attachedComments.some((thread: any) => !thread
                  || thread.type !== 'comment' || typeof thread.id !== 'string' || !thread.id.trim())));
              const incomingCommentPairs = draggedTodos.flatMap((item: any, sourceIndex: any) => (item.data.attachedComments || []).map((thread: any) => ({
                sourceItem: item,
                thread,
                destinationTaskId: thread.taskId ? taskIdRemaps[sourceIndex].get(thread.taskId) || thread.taskId : null
              })));
              const incomingComments = incomingCommentPairs.map(({ thread, destinationTaskId }: any) => thread.taskId
                ? { ...thread, taskId: destinationTaskId } : thread);
              const mergeDraftScopes = incomingCommentPairs.flatMap(({ sourceItem, thread, destinationTaskId }: any) => [
                createAttachedCommentReplyDraftScope({ boardScope: latest.current.commentActions?.scopeKey,
                  rootItemId: sourceItem.id, hostItemId: sourceItem.id, threadId: thread.id, taskId: thread.taskId ?? null }),
                createAttachedCommentReplyDraftScope({ boardScope: latest.current.commentActions?.scopeKey,
                  rootItemId: nestedTodo ? targetColumn.id : targetTodo.id, hostItemId: targetTodo.id,
                  container: nestedTodo ? targetColumn.id : null, threadId: thread.id, taskId: destinationTaskId })
              ]);
              const mergeBlockReason = malformedSourceComments ? 'stale' : commentScopeChangeBlock(mergeDraftScopes);
              if (mergeBlockReason) {
                notifyTaskMoveBlocked(mergeBlockReason);
                handlePointerCancelRef.current?.();
                return true;
              }

              const { index: insertionIndex } = getTodoDropSlot(boardRef.current, targetTodo.id, e.clientY);

              let mergeGuardFailure = null;
              const absorbIntoTodo = (prev: any) => {
                const liveDragged = prev.filter((item: any) => absorbedIds.has(item.id));
                const liveTarget = nestedTodo
                  ? prev.find((item: any) => item.id === targetColumn.id && item.type === 'column')?.data.cards
                    ?.find((card: any) => card.id === targetTodo.id && card.type === 'todo')
                  : prev.find((item: any) => item.id === targetTodo.id && item.type === 'todo');
                const sameSourceTasks = liveDragged.length === draggedIds.size
                  && liveDragged.every((item: any) => {
                    const snapshot = draggedTodos.find((source: any) => source.id === item.id);
                    return item.type === 'todo' && snapshot && item.data?.tasks === snapshot.data?.tasks;
                  });
                if (!liveTarget || liveDragged.length !== draggedIds.size || !sameSourceTasks
                    || liveDragged.some((item: any) => item.type !== 'todo')
                    || liveTarget.data?.tasks !== targetTodo.data?.tasks
                    || liveTarget.data?.attachedComments !== targetTodo.data?.attachedComments
                    || incomingCommentPairs.some(({ sourceItem, thread }: any) => {
                      const liveSource = liveDragged.find((item: any) => item.id === sourceItem.id);
                      return !Array.isArray(liveSource?.data?.attachedComments)
                        || !liveSource.data.attachedComments.some((current: any) => current === thread);
                    })) {
                  mergeGuardFailure = 'stale';
                  return prev;
                }
                const currentBlock = commentScopeChangeBlock(mergeDraftScopes);
                if (currentBlock) {
                  mergeGuardFailure = currentBlock;
                  return prev;
                }
                const nextTasks = [...destinationTasks];
                nextTasks.splice(insertionIndex, 0, ...tasksToInsert);
                const updatedTodo = { ...liveTarget, data: { ...liveTarget.data, tasks: normalizeTodoDepths(nextTasks),
                  ...(incomingComments.length ? { attachedComments: [...(liveTarget.data.attachedComments || []), ...incomingComments] } : {}) } };
                const next = prev
                  .filter((item: any) => !absorbedIds.has(item.id))
                  .map((item: any) => {
                    if (!nestedTodo) return item.id === liveTarget.id ? updatedTodo : item;
                    if (item.id !== targetColumn.id) return item;
                    const cards = item.data.cards.map((card: any) => card === liveTarget ? updatedTodo : card);
                    return { ...item, data: { ...item.data, cards } };
                  });
                return activeDrag.promoted ? keepSectionRenderableArrows(next) : keepRenderableArrows(next);
              };
              if (activeDrag.promoted) setAllItems(absorbIntoTodo);
              else setItems(absorbIntoTodo);
              if (mergeGuardFailure) {
                notifyTaskMoveBlocked(mergeGuardFailure);
                handlePointerCancelRef.current?.();
                return true;
              }
              setSelectedItemIds([nestedTodo ? targetColumn.id : targetTodo.id]);
              if (nestedTodo) setNestedSelection?.({ columnId: targetColumn.id, cardId: targetTodo.id });
            }
          }

          if (absorbIntoTodoTarget()) return true;
        }

        // Items followed the pointer freely during the drag; settle them onto the grid now.
        const { snapToGrid } = latest.current;
        const groupIds: string[] | undefined = activeDrag.mixedTargets ? activeDrag.items.map((item: any) => item.id) : activeDrag.columnCardIds;
        let settledGroup = false;
        const settleDraggedItems = (prev: any) => {
          const anchor = groupIds && prev.find((item: any) => item.id === activeDrag.anchorId && itemSection(item) === SECTION_CANVAS);
          const anchorPosition = anchor && (activeDrag.livePositions?.get(anchor.id) ?? anchor);
          const groupSnap = anchorPosition && {
            x: activeDrag.axisLock === 'y' ? 0 : snapToGrid(anchorPosition.x) - anchorPosition.x,
            y: activeDrag.axisLock === 'x' ? 0 : snapToGrid(anchorPosition.y) - anchorPosition.y
          };
          const snapped = prev.map((i: any) => {
            if (!draggedIds.has(i.id) || itemSection(i) !== SECTION_CANVAS) return i;
            const live = activeDrag.livePositions?.get(i.id);
            const { x, y } = live ?? i;
            return {
              ...i,
              x: groupSnap ? x + groupSnap.x : activeDrag.axisLock === 'y' ? x : snapToGrid(x),
              y: groupSnap ? y + groupSnap.y : activeDrag.axisLock === 'x' ? y : snapToGrid(y)
            };
          });
          // Array order is stacking order: bump dragged items to the end so they
          // render on top. Arrows are left in place so connector lines don't jump
          // above cards.
          const stay = snapped.filter((i: any) => !draggedIds.has(i.id) || i.type === 'arrow');
          const raised = snapped.filter((i: any) => draggedIds.has(i.id) && i.type !== 'arrow');
          if (activeDrag.mixedTargets) {
            const order = new Map<string, number>(activeDrag.items.map(({ id }: any, index: number) => [id, index]));
            raised.sort((left: any, right: any) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0));
          }
          settledGroup = !!groupIds && groupIds.length > 1 && raised.length === groupIds.length
            && raised.every((item: any) => itemSection(item) === SECTION_CANVAS);
          return [...stay, ...raised];
        };
        const updated = activeDrag.promoted ? setAllItems(settleDraggedItems) : setItems(settleDraggedItems);
        if (updated && settledGroup) setSelectedItemIds(groupIds);
        clearPendingDirectDragMotion();
      }
    }

    if (dropOnCanvas()) return;

    function releaseArrowPointer() {
      try {
        if (boardRef.current?.hasPointerCapture(activeDrag.pointerId)) {
          boardRef.current.releasePointerCapture(activeDrag.pointerId);
        }
      } catch {
        // Ignore stale pointer ids after the browser has already released capture.
      }
    }

    function finishNewLine() {
      const { x: worldX, y: worldY } = toWorld(e);

      const target = findLineAttachmentTarget(e, boardRef.current, latest.current.itemById, activeDrag.startItemId);
      const targetItem = target && !target.blocked ? target.item : null;
      const attached = targetItem && activeDrag.lineAttachmentHover?.ready && activeDrag.lineAttachmentHover.itemId === targetItem.id
        ? getFixedLineAttachment(target, boardRef.current, latest.current.transform, { x: worldX, y: worldY }, {
          shiftKey: Boolean(e.shiftKey), fixedPoint: activeDrag.startConnectionPoint,
          gridSize: 10
        }) : null;
      const anchor = attached?.anchor;

      const arrowId = createId();
      setItems((prev: any) => [...prev, {
        id: arrowId, type: 'arrow', x: 0, y: 0,
        data: {
          startId: activeDrag.startItemId,
          endId: targetItem ? targetItem.id : null,
          endPoint: targetItem ? null : (e.shiftKey && activeDrag.startConnectionPoint
            ? snapLineEndpoint(activeDrag.startConnectionPoint, { x: worldX, y: worldY }, { shiftKey: true })
            : { x: worldX, y: worldY }),
          ...(anchor ? { endAnchor: anchor } : {}),
          cpOffset: { x: 0, y: 0 }
        }
      }]);
      setSelectedItemIds([arrowId]);
      if (liveLinkRef.current) liveLinkRef.current.setAttribute('d', '');
      releaseArrowPointer();
    }

    function finishLineEndpoint() {
      const { x: worldX, y: worldY } = toWorld(e);

      const original = activeDrag.itemsBefore?.find((item: any) => item.id === activeDrag.itemId);
      const excluded = original?.data?.[activeDrag.anchor === 'start' ? 'endId' : 'startId'];
      const target = findLineAttachmentTarget(e, boardRef.current, latest.current.itemById, excluded);
      const targetItem = target && !target.blocked ? target.item : null;
      function resolveReleasedEndpoint() {
        const oppositeAnchor = activeDrag.anchor === 'start' ? 'end' : 'start';
        const fixed = activeDrag.curveEndpoints?.[oppositeAnchor];
        const oppositeIsFree = !original?.data?.[`${oppositeAnchor}Id`];
        const offset = original?.data?.cpOffset;
        const hasCurve = Boolean(original?.data?.lineCurve || (offset && (offset.x || offset.y)));
        const endpoint = fixed ? snapLineEndpoint(fixed, { x: worldX, y: worldY }, {
          shiftKey: Boolean(e.shiftKey),
          autoSnap: !e.shiftKey && oppositeIsFree && !target && !hasCurve,
          gridSize: 10
        }) : { x: worldX, y: worldY };
        const attached = targetItem && activeDrag.lineAttachmentHover?.ready && activeDrag.lineAttachmentHover.itemId === targetItem.id
          ? getFixedLineAttachment(target, boardRef.current, latest.current.transform, { x: worldX, y: worldY }, {
            shiftKey: Boolean(e.shiftKey), fixedPoint: fixed, gridSize: 10
          }) : null;
        const anchor = attached?.anchor;
        const resolvedEndpoint = attached?.point || endpoint;
        return { anchor, resolvedEndpoint };
      }

      const { anchor, resolvedEndpoint } = resolveReleasedEndpoint();

      if (target?.blocked) {
        if (original?.data?.[`${activeDrag.anchor}Id`] === target.item.id) {
          setItems((prev: any) => prev.map((item: any) => item.id === activeDrag.itemId ? original : item));
        }
      } else if (targetItem) {
        setItems((prev: any) => prev.map((item: any) => {
          if (item.id !== activeDrag.itemId) return item;
          const data = { ...item.data, [`${activeDrag.anchor}Id`]: targetItem.id, [`${activeDrag.anchor}Point`]: null };
          if (anchor) data[`${activeDrag.anchor}Anchor`] = anchor;
          else delete data[`${activeDrag.anchor}Anchor`];
          return { ...item, data };
        }));
      } else if (!targetItem) {
        setItems((prev: any) => prev.map((item: any) => {
          if (item.id !== activeDrag.itemId) return item;
          const data = { ...item.data, [`${activeDrag.anchor}Id`]: null, [`${activeDrag.anchor}Point`]: resolvedEndpoint };
          delete data[`${activeDrag.anchor}Anchor`];
          return { ...item, data };
        }));
      }
      releaseArrowPointer();
    }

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

    function finishPointerAction() {
      if (activeDrag?.type === 'linking') finishNewLine();
      if (activeDrag?.type === 'anchor_arrow') finishLineEndpoint();
      if (activeDrag?.type === 'move_arrow') releaseArrowPointer();
      if (activeDrag?.type === 'drawing') finishDrawing();
    }

    finishPointerAction();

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

  const handlePointerCancel = useCallback((event?: any) => {
    const isCurrentWriteScope = (activeDrag: any) => activeDrag.boardIdentity === latest.current.boardIdentity
      && hasCurrentInteractionScope(latest.current, activeDrag, activeDrag.type !== 'pan');

    const rollBackLostScope = (activeDrag: any) => {
      if (activeDrag.interactionToken != null && activeDrag.restoreInteractionItems
          && (!latest.current.canInteract || !isCurrentWriteScope(activeDrag))) {
        activeDrag.restoreInteractionItems(activeDrag.boardKey, activeDrag.interactionToken);
      }
    };

    const restoreCancelledItems = (activeDrag: any) => {
      if (activeDrag.allItemsBefore) {
        const restore = (current: any) => {
          if (latest.current.boardIdentity !== activeDrag.boardIdentity) return current;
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
      if (activeDrag.drawingHistoryBefore) latest.current.restoreDrawingHistory?.(activeDrag.drawingHistoryBefore);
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
    if (activeDrag.boardIdentity === latest.current.boardIdentity) restoreCancelledState(activeDrag);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    pendingMoveRef.current = null;
    releaseCancelledPointer(activeDrag);
    if (activeDrag.type === 'drawing') cancelLiveDrawingStroke();
    else clearLiveDrawingStroke();
    if (liveLinkRef.current) liveLinkRef.current.setAttribute('d', '');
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
  }, [setItems, setAllItems, setSelectedItemIds, setNestedSelection, setDrawingMode, setTransform, liveLinkRef, boardRef, onDragEnd, setSelectionBox, setCursorMode, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setUnsortedItemDropPreview, setDropTargetColumnId, clearTodoDropIndicator, dragStateRef, finishInteraction, clearTouchCandidate, clearLiveDrawingStroke, cancelLiveDrawingStroke, handlePointerUp]);

  useLayoutEffect(() => {
    handlePointerCancelRef.current = handlePointerCancel;
  }, [handlePointerCancel]);

  // Drags that must keep tracking outside the canvas element: link/arrow drags
  // (pointer capture can miss fast drags) and item drags, which need to reach
  // overlays that paint above the canvas (sidebar trash, unsorted panel);
  // their events bubble to window, not through the canvas.
  const isWindowTracked = useCallback(() => {
    const type = dragStateRef.current?.type;
    return Boolean(touchCandidateRef.current) || type === 'pan' || type === 'linking' || type === 'curve_arrow' || type === 'anchor_arrow' || type === 'move_arrow'
      || type === 'drag' || type === 'drag_pickup' || type === 'card_pickup';
  }, [dragStateRef]);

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
  }, [boardIdentity, boardKey, actorKey, canInteract, canNavigate, dragStateRef, handlePointerCancel, clearTouchCandidate]);

  useEffect(() => {
    const handleWindowBlur = () => {
      spacePressedRef.current = false;
      handlePointerCancel();
    };
    window.addEventListener('blur', handleWindowBlur);
    return () => window.removeEventListener('blur', handleWindowBlur);
  }, [handlePointerCancel]);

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
  }, [boardRef, dragStateRef, isWindowTracked, handlePointerMove, handlePointerUp, handlePointerCancel]);

  useLayoutEffect(() => {
    const drag = dragStateRef.current;
    if (isUnsortedOpen && drag?.type === 'drag' && drag.lastOverUnsorted) {
      processPointerMoveRef.current?.({ clientX: drag.pointerClientX, clientY: drag.pointerClientY, shiftKey: drag.shiftKey });
    }
  }, [dragStateRef, isUnsortedOpen]);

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
  }, [dragStateRef]);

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

  const finishDragForBoardTransfer = useCallback((clientX: number, clientY: number, expectedDrag: unknown) => {
    const activeDrag = dragStateRef.current;
    if (activeDrag?.type !== 'drag' || activeDrag !== expectedDrag) return null;
    const draggedTopItems = resolveDraggedItems(latest.current.itemById, activeDrag);
    if (!draggedTopItems.length || draggedTopItems.some((item: any) => !item || item.type === 'arrow')) return null;

    const pointerWorld = boardRef.current ? toWorld({ clientX, clientY }) : null;
    const offsets: Record<string, { dx: number; dy: number }> = {};
    const itemSizes: Record<string, { w: number; h: number }> = {};
    for (const item of draggedTopItems) {
      const livePos = activeDrag.livePositions?.get(item.id);
      const itemX = Number.isFinite(livePos?.x) ? livePos.x : (Number.isFinite(item.x) ? item.x : 0);
      const itemY = Number.isFinite(livePos?.y) ? livePos.y : (Number.isFinite(item.y) ? item.y : 0);
      const { w, h } = getItemSize(item);
      itemSizes[item.id] = { w, h };
      offsets[item.id] = pointerWorld
        ? { dx: pointerWorld.x - itemX, dy: pointerWorld.y - itemY }
        : { dx: w / 2, dy: h / 2 };
    }
    const itemSnapshots = draggedTopItems.map((item: any) => structuredClone(item));

    const moveRequests: Array<{ itemId: string; containerId: string | null }> = takeDragForTransfer(activeDrag);

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    pendingMoveRef.current = null;
    clearPendingDirectDragMotion();
    if (activeDrag.pointerId !== undefined) {
      try {
        if (boardRef.current?.hasPointerCapture(activeDrag.pointerId)) boardRef.current.releasePointerCapture(activeDrag.pointerId);
      } catch { /* Pointer capture may already be released. */ }
    }
    latest.current.boardItemDrop?.clear?.();
    clearTodoDropIndicator();
    resetDragUi(activeDrag);

    return {
      moveRequests,
      itemIds: moveRequests.map(entry => entry.itemId),
      items: itemSnapshots,
      anchorId: activeDrag.mixedAnchor?.cardId ?? activeDrag.heldItemId
        ?? activeDrag.rollbackDraggedItemId ?? activeDrag.anchorId,
      offsets,
      itemSizes,
      pointerId: activeDrag.pointerId,
      pointerType: activeDrag.pointerType || 'mouse'
    };
  }, [boardRef, clearTodoDropIndicator, dragStateRef, getItemSize, takeDragForTransfer, resetDragUi, toWorld]);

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
