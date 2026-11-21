import { clearLineAttachmentHover, findLineAttachmentTarget, getFixedLineAttachment, updateLineAttachmentHover } from '../features/lines/lineAttachment';
import { captureLegacyLineCurves, applyLegacyLineCurves } from '../features/lines/legacyLineCurves';
import { lineCurveFromPoint } from '../../shared/domain/lineCurve';
import { snapLineEndpoint } from '../features/lines/lineSnap';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clearPendingDirectDragMotion, notifyDirectDragMotion } from '../features/canvas/useDragVisualMotion';
import { flushSync } from 'react-dom';
import { toolRegistry } from '../tools/registry';
import { keepRenderableArrows } from '../lib/items';
import { createId } from '../../shared/id';
import { normalizeNoteData } from '../../shared/domain/noteContent';
import { createTodoTask, normalizeTodoDepths } from '../../shared/domain/todoContent';
import { appendDrawingPoint, createDrawingStroke, getDrawingPressure } from '../../shared/domain/drawingStrokes';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections';
import { canBeColumnCard } from '../../shared/domain/itemTypes';
import { keepSectionRenderableArrows } from '../../shared/domain/boardItems';
import { clientToWorld, findTopItemAt, getItemSize as measureItem, getVerticalInsertionIndex } from '../features/canvas/interactions/geometry';
import { restoreCancelledInteraction } from '../features/canvas/interactions/boardState';
import { isPointerOverElement as pointerOverElement } from '../features/canvas/interactions/dropZones';
import { CARD_PICKUP_THRESHOLD } from '../features/canvas/interactions/constants';
import { isCanvasNavigationTargetExcluded } from '../features/canvas/navigationGuards';
import { updateLiveStroke } from '../lib/strokes';
import { getDefaultItemDimensions, getNoteGridUnitsFromWidth, getNoteWidthFromGridUnits, IMAGE_MIN_DIMENSION, LINK_MIN_WIDTH_GU, NOTE_DEFAULT_MIN_HEIGHT_GU, NOTE_MULTILINE_MIN_HEIGHT_GU, NOTE_MIN_WIDTH_GU, NOTE_RESIZE_PADDING_GU } from '../../shared/domain/itemGeometry';
import { COLOR_SWATCH_MIN_HEIGHT_GU, COLOR_SWATCH_MIN_WIDTH_GU } from '../../shared/domain/colorSwatch';
import { hasLinkMediaPoster, isRichLinkMediaVisible } from '../../shared/domain/linkMediaDisplay';
import { isValidLinkImageSize } from '../../shared/domain/linkImage';
import { getLinkFrameResizeGeometry, getLinkImageFrameResizePatch, getLinkMediaResizePatch } from '../tools/link/linkMediaResize';
import { getUnsortedDropPosition } from '../features/unsorted/dropPosition';
import { createAttachedCommentReplyDraftScope, enumerateCommentReplyDraftScopesForItem, hasActiveCommentEditor } from '../features/comments/commentReplyDraftScopes';
import { useEditorDraftRecovery } from '../features/notes/editorDraftRecovery';

const SAVE_GESTURES = new Set<any>(['drag', 'drag_pickup', 'card_pickup', 'resize', 'linking', 'curve_arrow', 'anchor_arrow', 'move_arrow', 'drawing']);

const measureNoteResizeContent = (target: any, zoomScale: any, interfaceScale: any, transparent = false) => {
  const card = target?.matches?.('.mila-canvas-note')
    ? target
    : target?.closest?.('.mila-canvas-note') || target?.querySelector?.('.mila-canvas-note');
  if (!card) return null;
  const scale = Number.isFinite(zoomScale) && zoomScale > 0 ? zoomScale : 1;
  const uiScale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const content = card.querySelector('.note-rich-editor, .note-rich-content');
  if (!content) return null;
  const contentRect = content.getBoundingClientRect();
  const contentHeight = contentRect.height / scale * uiScale;
  const nativeGrid = 10 * uiScale;
  const editorHeight = contentHeight - NOTE_RESIZE_PADDING_GU * nativeGrid;
  return {
    contentHeight,
    minimumHeightGU: editorHeight > 3.3 * nativeGrid && !transparent
      ? NOTE_MULTILINE_MIN_HEIGHT_GU
      : NOTE_DEFAULT_MIN_HEIGHT_GU
  };
};

const getColorResizeData = (activeDrag: any, worldPoint: any, currentData: any) => {
  const interfaceScale = Number.isFinite(activeDrag.startInterfaceScale) && activeDrag.startInterfaceScale > 0
    ? activeDrag.startInterfaceScale
    : 1;
  const gridSize = 10 * interfaceScale;
  const scaleX = Number.isFinite(activeDrag.resizeStartDistance) && activeDrag.resizeStartDistance > 0
    ? Math.max(0, (worldPoint.x - activeDrag.resizeOriginX) / activeDrag.resizeStartDistance)
    : 1;
  const scaleY = Number.isFinite(activeDrag.resizeStartDistanceY) && activeDrag.resizeStartDistanceY > 0
    ? Math.max(0, (worldPoint.y - activeDrag.resizeOriginY) / activeDrag.resizeStartDistanceY)
    : 1;
  const width = Math.max(COLOR_SWATCH_MIN_WIDTH_GU, Math.round(activeDrag.startWidthGU * scaleX * 100) / 100);
  const requestedMediaWidth = width * gridSize - 2;
  const requestedMediaHeight = Math.max(COLOR_SWATCH_MIN_HEIGHT_GU * gridSize,
    activeDrag.startOuterHeightGU * scaleY * gridSize - activeDrag.nonMediaHeightCSS);
  const snapMediaSize = (requested: any) => Math.max(COLOR_SWATCH_MIN_HEIGHT_GU * gridSize - 2,
    Math.round(Math.max(COLOR_SWATCH_MIN_HEIGHT_GU * gridSize, requested) / gridSize) * gridSize - 2);
  const previousMedia = currentData?.media && typeof currentData.media === 'object' ? currentData.media : { width: 170, height: 120 };
  return {
    width,
    media: {
      ...previousMedia,
      width: snapMediaSize(requestedMediaWidth),
      height: snapMediaSize(requestedMediaHeight)
    }
  };
};


const getRichMediaResizeData = (activeDrag: any, currentItem: any, worldPoint: any, interfaceScale: any, nonMediaHeightPx: any, commit = false): any => {
  const scale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const distanceX = worldPoint.x - activeDrag.resizeOriginX;
  const distanceY = worldPoint.y - activeDrag.resizeOriginY;
  const requestedWidthGU = Math.max(4, Number.isFinite(activeDrag.resizeStartDistance) && activeDrag.resizeStartDistance > 0
    ? activeDrag.startWidthGU * distanceX / activeDrag.resizeStartDistance
    : activeDrag.startWidthGU);
  const requestedHeightGU = Math.max(4, Number.isFinite(activeDrag.resizeStartDistanceY) && activeDrag.resizeStartDistanceY > 0
    ? activeDrag.startOuterHeightGU * distanceY / activeDrag.resizeStartDistanceY
    : activeDrag.startOuterHeightGU);
  const mediaOnlyDisplay = activeDrag.contentVisibility || currentItem.data.mediaOnlyDisplay || 'showAll';
  const measuredNonMediaHeightPx = requestedWidthGU < 12 || mediaOnlyDisplay !== 'showAll'
    ? 0
    : (activeDrag.measuredNonMediaHeightPx ?? nonMediaHeightPx);
  const patch = getLinkMediaResizePatch({
    requestedWidthGU,
    requestedHeightGU,
    gridSizePx: 10 * scale,
    nonMediaHeightPx: measuredNonMediaHeightPx,
    media: currentItem.data.media,
    mediaOnlyDisplay,
    allowMediaOnlyTooSmall: false,
    commit
  });
  return patch ? {
    ...patch,
    mediaOnlyDisplay,
    requestedOuterWidthGU: patch.widthGU,
    requestedOuterHeightGU: requestedHeightGU
  } : null;
};

const getRichMediaNonMediaHeight = (activeDrag: any, zoomScale: any, interfaceScale: any) => {
  const card = activeDrag.richCardElement || activeDrag.imageCardElement;
  const frame = card?.querySelector?.(activeDrag.imageCardElement ? '.link-image-frame' : '.link-video-frame');
  const cardRect = card?.getBoundingClientRect?.();
  const frameRect = frame?.getBoundingClientRect?.();
  if (!cardRect || !frameRect) return activeDrag.latestNonMediaHeightPx ?? activeDrag.startNonMediaHeightPx ?? 0;
  const zoom = Number.isFinite(zoomScale) && zoomScale > 0 ? zoomScale : 1;
  const measured = Math.max(0, (cardRect.height - frameRect.height) / zoom * (interfaceScale || 1));
  if (measured > 0) activeDrag.latestNonMediaHeightPx = measured;
  return activeDrag.latestNonMediaHeightPx ?? activeDrag.startNonMediaHeightPx ?? measured;
};

const hasSameLinkImageResizeIdentity = (item: any, identity: any) => item?.type === 'link'
  && item.data?.url === identity?.url
  && item.data?.image === identity?.image
  && item.data?.mediaType === identity?.mediaType
  && item.data?.imageSize?.width === identity?.imageSize?.width
  && item.data?.imageSize?.height === identity?.imageSize?.height;

const isImageResizeUnlockModifierDown = (event: any) => {
  const platform = typeof navigator !== 'undefined' ? `${navigator.platform || ''} ${navigator.userAgent || ''}` : '';
  return /Mac|iPhone|iPad/i.test(platform) ? Boolean(event?.metaKey) : Boolean(event?.ctrlKey);
};


const getLinkImageResizeData = (activeDrag: any, currentItem: any, worldPoint: any, interfaceScale: any, nonMediaHeightPx: any, commit = false): any => {
  const scale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const distanceX = worldPoint.x - activeDrag.resizeOriginX;
  const distanceY = worldPoint.y - activeDrag.resizeOriginY;
  const rawScaleX = Number.isFinite(activeDrag.resizeStartDistance) && activeDrag.resizeStartDistance > 0
    ? distanceX / activeDrag.resizeStartDistance
    : 1;
  const rawScaleY = Number.isFinite(activeDrag.resizeStartDistanceY) && activeDrag.resizeStartDistanceY > 0
    ? distanceY / activeDrag.resizeStartDistanceY
    : 1;
  const unlockModifier = Boolean(activeDrag.imageResizeModifierDown);
  const aspectLocked = activeDrag.imageAspectLockEnabled && !unlockModifier;
  const mediaOnlyDisplay = activeDrag.contentVisibility === 'mediaOnly-preference'
    ? 'mediaOnly-preference'
    : (aspectLocked ? 'showAll' : (activeDrag.contentVisibility || currentItem.data.mediaOnlyDisplay || 'showAll'));
  if (aspectLocked && activeDrag.contentVisibility !== 'mediaOnly-preference') activeDrag.contentVisibility = 'showAll';
  const minimumWidthScale = 4 / activeDrag.startWidthGU;
  const minimumHeightScale = 4 / activeDrag.startOuterHeightGU;
  const minimumLockedScale = Math.max(minimumWidthScale, 4 / activeDrag.startMediaHeightGU);
  const scaleX = Math.max(aspectLocked ? minimumLockedScale : minimumWidthScale, rawScaleX);
  const scaleY = aspectLocked ? scaleX : Math.max(minimumHeightScale, rawScaleY);
  const requestedWidthGU = Math.max(4, activeDrag.startWidthGU * scaleX);
  const requestedHeightGU = Math.max(4, activeDrag.startOuterHeightGU * scaleY);
  const measuredNonMediaHeightPx = requestedWidthGU < 12 || mediaOnlyDisplay !== 'showAll'
    ? 0
    : (activeDrag.measuredNonMediaHeightPx ?? nonMediaHeightPx);
  const options = {
    requestedWidthGU,
    requestedHeightGU,
    gridSizePx: 10 * scale,
    nonMediaHeightPx: measuredNonMediaHeightPx,
    imageSize: activeDrag.startImageSize,
    mediaOnlyDisplay,
    allowMediaOnlyTooSmall: false,
    commit
  };
  if (!aspectLocked) {
    const patch = getLinkImageFrameResizePatch(options);
    return patch ? { ...patch, mediaOnlyDisplay, requestedOuterWidthGU: patch.widthGU, requestedOuterHeightGU: requestedHeightGU } : null;
  }
  const geometry = getLinkFrameResizeGeometry({ ...options, sourceDimensions: activeDrag.startImageSize });
  return geometry ? {
    widthGU: geometry.widthGU,
    width: geometry.width,
    updateFrameSize: false,
    mediaOnlyDisplay,
    requestedOuterWidthGU: geometry.widthGU,
    requestedOuterHeightGU: requestedHeightGU
  } : null;
};

const getDragVisualInput = (drag: any) => ({
  pointerType: drag.pointerType,
  originClientX: drag.originClientX,
  originClientY: drag.originClientY,
  originCameraX: drag.originCameraX,
  originCameraY: drag.originCameraY,
  pointerClientX: drag.pointerClientX,
  pointerClientY: drag.pointerClientY
});

const hasCurrentInteractionScope = (latestState: any, interaction: any, requireEdit = true) => {
  const state = latestState.stateRef?.current;
  if (!state) return true;
  return state.boardKey === interaction.boardKey
    && state.loadedBoardKey === interaction.boardKey
    && state.actorIdentity === interaction.actorKey
    && state.boardLoaded
    && (!requireEdit || !state.isReadOnly);
};

const resolveDraggedItems = (allItems: any, activeDrag: any) => {
  const draggedIds = new Set<any>((activeDrag?.items || []).map((item: any) => item.id));
  const byId = new Map<any, any>((allItems || [])
    .filter((item: any) => draggedIds.has(item.id))
    .map((item: any) => [item.id, item]));
  (activeDrag?.itemSnapshots || []).forEach((item: any) => {
    if (!byId.has(item.id)) byId.set(item.id, item);
  });
  return (activeDrag?.items || [])
    .map((item: any) => byId.get(item.id))
    .filter(Boolean);
};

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
export function usePointerInteractions({
  // Owned by the caller so other hooks (e.g. autosave) can check whether an
  // interaction is in progress.
  dragState: dragStateRef,
  setDraggedIds,
  setDragVisualInput,
  beginContentInteraction,
  endContentInteraction,
  canInteract = true,
  canSelectItems = true,
  canNavigate = true,
  boardRef,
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
  setSelectionBox,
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
  setIsDraggingOverUnsorted,
  setUnsortedItemDropPreview,
  moveItemsToUnsorted,
  setDropTargetColumnId,
  gridSize,
  interfaceScale = 1,
  snapToGrid,
  deleteItems,
  cloneForDrag,
  commentActions,
  imageReplacementDrop,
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
      itemById: new Map<any, any>(allItems.map((item: any) => [item.id, item])),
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
      commentActions, imageReplacementDrop,
      onDrawingPathStart, onDrawingPathUpdate, onDrawingPathEnd, onDrawingPathCancel
    };
  }, [items, allItems, boardIdentity, stateRef, restoreInteractionItems, extendInteractionRollbackItems, boardKey, actorKey, canInteract, canSelectItems, canNavigate, getItemDimensions, columnLineCache, selectedItemIds, nestedSelection, transform, drawingMode, captureDrawingHistory, restoreDrawingHistory, brushSettings, inkEffect, adaptStrokeColor, contextMenu.visible, gridSize, interfaceScale, snapToGrid, isDraggingOverTrash, isDraggingOverUnsorted, moveItemsToUnsorted, deleteItems, cloneForDrag, commentActions, imageReplacementDrop, onDrawingPathStart, onDrawingPathUpdate, onDrawingPathEnd, onDrawingPathCancel]);

  const clearLiveDrawingStroke = useCallback(() => {
    if (drawingToolbarHiddenRef.current) {
      drawingToolbarHiddenRef.current = false;
      setDrawingToolbarHidden(false);
    }
    liveDrawingStrokeRef.current = null;
    livePointsRef.current = [];
    updateLiveStroke(liveStrokeRef.current, null);
  }, [livePointsRef, liveStrokeRef]);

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

  // Topmost item whose bounding box contains (worldX, worldY) and passes `predicate`.
  const findItemAt = useCallback((worldX: any, worldY: any, predicate: any) => (
    findTopItemAt(latest.current.items, worldX, worldY, latest.current.gridSize, predicate, latest.current.getItemDimensions)
  ), []);

  useLayoutEffect(() => {
    const activeDrag = dragStateRef.current;
    if (activeDrag?.type !== 'resize'
        || (!activeDrag.linkRichMediaModel && !activeDrag.linkImageMediaModel)
        || !activeDrag.latestResizeWorldPoint
        || !activeDrag.latestResizeRequest
        || !hasCurrentInteractionScope(latest.current, activeDrag, true)) return;

    const currentItem = items.find((item: any) => item.id === activeDrag.itemId && item.type === 'link');
    if (!currentItem) return;
    if (activeDrag.linkRichMediaModel) {
      const identity = activeDrag.startMediaIdentity;
      if (currentItem.data.url !== identity.url
          || currentItem.data.media?.provider !== identity.provider
          || currentItem.data.media?.videoId !== identity.videoId
          || currentItem.data.media?.hash !== identity.hash) return;
    } else if (!hasSameLinkImageResizeIdentity(currentItem, activeDrag.startImageIdentity)) return;

    const historyNode = activeDrag.richCardElement || activeDrag.imageCardElement;
    const frame = historyNode?.querySelector?.(activeDrag.imageCardElement ? '.link-image-frame' : '.link-video-frame');
    const cardRect = historyNode?.getBoundingClientRect?.();
    const frameRect = frame?.getBoundingClientRect?.();
    if (!cardRect || !frameRect) return;

    const interfaceScaleAtStart = activeDrag.startInterfaceScale || 1;
    const zoomScale = Number.isFinite(latest.current.transform?.scale) && latest.current.transform.scale > 0
      ? latest.current.transform.scale
      : 1;
    const nonMediaHeightPx = Math.max(0, (cardRect.height - frameRect.height) / zoomScale * interfaceScaleAtStart);
    const requestedSize = activeDrag.latestResizeRequest;
    const widthGU = requestedSize.widthGU;
    const outerHeightGU = requestedSize.outerHeightGU;
    const history = activeDrag.nonMediaHeightToWidthMap;
    const lastSize = activeDrag.lastProcessedResizeRequest || {
      widthGU: activeDrag.startWidthGU,
      outerHeightGU: activeDrag.startOuterHeightGU
    };
    const sizeGrew = widthGU > lastSize.widthGU || outerHeightGU > lastSize.outerHeightGU;
    const previousMeasuredHeightPx = activeDrag.measuredNonMediaHeightPx ?? activeDrag.startNonMediaHeightPx ?? 0;
    const measurementChanged = nonMediaHeightPx > 0 && Math.abs(nonMediaHeightPx - previousMeasuredHeightPx) >= 1;
    const isPreference = activeDrag.contentVisibility === 'mediaOnly-preference';
    if (isPreference) return;

    let measuredHeightPx = previousMeasuredHeightPx;
    if (activeDrag.contentVisibility === 'showAll' && widthGU >= 12 && nonMediaHeightPx > 0) {
      if (measurementChanged) {
        measuredHeightPx = nonMediaHeightPx;
        activeDrag.measuredNonMediaHeightPx = measuredHeightPx;
      }
      const heightGU = nonMediaHeightPx / (10 * interfaceScaleAtStart);
      const priorWidthGU = history?.get(heightGU);
      if (!priorWidthGU || widthGU < priorWidthGU) history?.set(heightGU, widthGU);
      activeDrag.maxRecordedWidthGU = Math.max(activeDrag.maxRecordedWidthGU || 0, widthGU);
    }

    // Locked IMAGE records content measurements but never hides metadata or
    // changes the saved frame aspect.
    const imageAspectLocked = activeDrag.linkImageMediaModel
      && activeDrag.imageAspectLockEnabled
      && !activeDrag.imageResizeModifierDown;
    if (imageAspectLocked) {
      activeDrag.lastProcessedResizeRequest = requestedSize;
      return;
    }

    let effectiveNonMediaHeightPx = widthGU < 12 ? 0 : measuredHeightPx;
    let visibility = activeDrag.contentVisibility || 'showAll';
    let shouldRecompute = measurementChanged || sizeGrew;
    if (visibility === 'mediaOnly-tooSmall' && sizeGrew) {
      const maxRecordedWidthGU = activeDrag.maxRecordedWidthGU || 0;
      const widthExceedsRecorded = widthGU >= maxRecordedWidthGU + 3;
      let recordedSize = { heightGU: 0, widthGU: 0 };
      history?.forEach((recordedWidthGU: any, recordedHeightGU: any) => {
        if (recordedWidthGU <= widthGU && recordedWidthGU > recordedSize.widthGU) {
          recordedSize = { heightGU: recordedHeightGU, widthGU: recordedWidthGU };
        }
      });
      if (!history?.size || widthExceedsRecorded) {
        visibility = 'showAll';
        effectiveNonMediaHeightPx = 0;
      } else if (recordedSize.heightGU <= outerHeightGU - 4) {
        visibility = 'showAll';
        effectiveNonMediaHeightPx = recordedSize.heightGU * 10 * interfaceScaleAtStart;
      } else {
        shouldRecompute = false;
      }
    } else if (visibility === 'mediaOnly-tooSmall') {
      shouldRecompute = false;
    } else if (visibility === 'showAll' && widthGU >= 12
        && outerHeightGU - measuredHeightPx / (10 * interfaceScaleAtStart) < 4) {
      visibility = 'mediaOnly-tooSmall';
      effectiveNonMediaHeightPx = 0;
      shouldRecompute = true;
    }

    activeDrag.contentVisibility = visibility;
    activeDrag.lastProcessedResizeRequest = requestedSize;
    if (!shouldRecompute) return;
    activeDrag.measuredNonMediaHeightPx = effectiveNonMediaHeightPx;
    const calculationItem = { ...currentItem, data: { ...currentItem.data, mediaOnlyDisplay: visibility } };
    const patch: any = activeDrag.linkRichMediaModel
      ? getRichMediaResizeData(
        activeDrag, calculationItem, activeDrag.latestResizeWorldPoint, interfaceScaleAtStart,
        effectiveNonMediaHeightPx, false
      )
      : getLinkImageResizeData(
        activeDrag, calculationItem, activeDrag.latestResizeWorldPoint, interfaceScaleAtStart,
        effectiveNonMediaHeightPx, false
      );
    if (!patch) return;
    patch.mediaOnlyDisplay = visibility;

    const nextData = { ...currentItem.data, widthGU: patch.widthGU, width: patch.width, mediaOnlyDisplay: patch.mediaOnlyDisplay };
    if (activeDrag.linkRichMediaModel) nextData.media = patch.media;
    else if (patch.updateFrameSize) nextData.imageFrameSize = patch.imageFrameSize;
    else if (Object.hasOwn(activeDrag, 'startImageFrameSize')) nextData.imageFrameSize = activeDrag.startImageFrameSize;
    else delete nextData.imageFrameSize;
    if (Object.hasOwn(currentItem.data, 'height')) nextData.height = currentItem.data.height;
    else delete nextData.height;
    if (JSON.stringify(nextData.media) === JSON.stringify(currentItem.data.media)
        && JSON.stringify(nextData.imageFrameSize) === JSON.stringify(currentItem.data.imageFrameSize)
        && nextData.widthGU === currentItem.data.widthGU
        && nextData.width === currentItem.data.width
        && nextData.mediaOnlyDisplay === currentItem.data.mediaOnlyDisplay) return;

    setItems((previous: any) => previous.map((item: any) => {
      if (dragStateRef.current !== activeDrag || !hasCurrentInteractionScope(latest.current, activeDrag, true)) return item;
      if (item.id !== activeDrag.itemId || item.type !== 'link') return item;
      const stillSame = activeDrag.linkRichMediaModel
        ? item.data.url === activeDrag.startMediaIdentity.url
          && item.data.media?.provider === activeDrag.startMediaIdentity.provider
          && item.data.media?.videoId === activeDrag.startMediaIdentity.videoId
          && item.data.media?.hash === activeDrag.startMediaIdentity.hash
        : hasSameLinkImageResizeIdentity(item, activeDrag.startImageIdentity);
      if (!stillSame) return item;
      const data = {
        ...item.data,
        widthGU: patch.widthGU,
        width: patch.width,
        mediaOnlyDisplay: patch.mediaOnlyDisplay
      };
      if (activeDrag.linkRichMediaModel) data.media = patch.media;
      else if (patch.updateFrameSize) data.imageFrameSize = patch.imageFrameSize;
      else if (Object.hasOwn(activeDrag, 'startImageFrameSize')) data.imageFrameSize = activeDrag.startImageFrameSize;
      else delete data.imageFrameSize;
      return { ...item, data };
    }));
  }, [items, transform, interfaceScale, resizeModifierRevision, dragStateRef, setItems]);

  const finishInteraction = useCallback((activeDrag: any) => {
    clearLineAttachmentHover(activeDrag);
    if (activeDrag?.interactionToken == null) return;
    activeDrag.endContentInteraction?.(activeDrag.interactionToken);
    activeDrag.interactionToken = null;
    activeDrag.endContentInteraction = null;
  }, []);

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
        if (Math.abs(touch.clientX - candidate.startX) > 10
            || Math.abs(touch.clientY - candidate.startY) > 10) {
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
        altKey: false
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
    const updateImageResizeModifier = (event: any) => {
      const activeDrag = dragStateRef.current;
      if (activeDrag?.type === 'linking' || activeDrag?.type === 'anchor_arrow') {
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
      updateImageResizeModifier(event);
      if (event.code !== 'Space' || event.repeat || event.defaultPrevented || !latest.current.canNavigate
          || latest.current.drawingMode || latest.current.contextMenuVisible || dragStateRef.current
          || isCanvasNavigationTargetExcluded(event.target)) return;
      spacePressedRef.current = true;
      if (boardRef.current?.matches(':hover')) event.preventDefault();
    };
    const handleKeyUp = (event: any) => {
      updateImageResizeModifier(event);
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
    if (dragStateRef.current || (type === 'pan' && !latest.current.canNavigate)
        || (!latest.current.canInteract && type !== 'pan')) return;
    const state = latest.current.stateRef?.current;
    if (type !== 'pan' && state && !hasCurrentInteractionScope(latest.current, {
      boardKey: latest.current.boardKey,
      actorKey: latest.current.actorKey
    })) return;
    const rollbackInteraction = {
      ...details,
      type: type === 'drag_pickup' || type === 'card_pickup' ? 'drag' : type,
      items: details.items || (details.rollbackDraggedItemId ? [{ id: details.rollbackDraggedItemId }] : []),
      cancelDraggedIds: details.items?.map((item: any) => item.id)
        || (details.rollbackDraggedItemId ? [details.rollbackDraggedItemId] : []),
      itemsBefore: latest.current.allItems
    };
    const interactionToken = SAVE_GESTURES.has(type) ? beginContentInteraction?.(rollbackInteraction) : null;
    const startsVisualDrag = type === 'drag_pickup' || type === 'card_pickup';
    const startTransform = latest.current.transform || {};
    dragStateRef.current = {
      type,
      ...details,
      ...(startsVisualDrag ? {
        pointerType: details.pointerType || 'mouse',
        originClientX: details.startX,
        originClientY: details.startY,
        originCameraX: Number.isFinite(startTransform.x) ? startTransform.x : 0,
        originCameraY: Number.isFinite(startTransform.y) ? startTransform.y : 0,
        pointerClientX: details.startX,
        pointerClientY: details.startY
      } : {}),
      interactionToken,
      endContentInteraction: interactionToken == null ? null : endContentInteraction,
      restoreInteractionItems: interactionToken == null ? null : latest.current.restoreInteractionItems,
      cancelDraggedIds: (details.items || []).map((item: any) => item.id),
      itemsBefore: latest.current.items,
      allItemsBefore: latest.current.allItems,
      selectedBefore: latest.current.selectedItemIds,
      nestedSelectionBefore: latest.current.nestedSelection,
      drawingBefore: latest.current.drawingMode,
      transformBefore: latest.current.transform,
      boardIdentity: latest.current.boardIdentity,
      boardKey: latest.current.boardKey,
      actorKey: latest.current.actorKey
    };
  }, [dragStateRef, beginContentInteraction, endContentInteraction]);

  const clearTodoDropIndicator = useCallback(() => {
    document.querySelectorAll('[data-todo-drop-position]').forEach(element => {
      element.removeAttribute('data-todo-drop-position');
    });
  }, []);

  const showTodoDropIndicator = useCallback((todoId: any, clientY: any) => {
    clearTodoDropIndicator();
    if (!todoId) return;
    const rows = [...document.querySelectorAll('[data-todo-owner-id]')]
      .filter(row => row.getAttribute('data-todo-owner-id') === todoId);
    if (rows.length === 0) return;
    let targetRow = rows[0];
    let targetRect = targetRow.getBoundingClientRect();
    let targetDistance = Math.abs(clientY - (targetRect.top + targetRect.height / 2));
    rows.slice(1).forEach(row => {
      const rect = row.getBoundingClientRect();
      const distance = Math.abs(clientY - (rect.top + rect.height / 2));
      if (distance < targetDistance) {
        targetRow = row;
        targetRect = rect;
        targetDistance = distance;
      }
    });
    targetRow.setAttribute(
      'data-todo-drop-position',
      clientY < targetRect.top + targetRect.height / 2 ? 'before' : 'after'
    );
  }, [clearTodoDropIndicator]);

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

    if (selectedItemIds.length > 0) setSelectedItemIds([]);
    setEditingItemId(null);
    if (contextMenuVisible) closeContextMenu();
    setNestedSelection?.(null);

    // A viewer click on empty canvas only clears selection. Do not leave a
    // marquee visible when content interaction is disabled.
    if (!latest.current.canInteract) {
      setSelectionBox(null);
      return;
    }

    setSelectionBox({ startX: worldX, startY: worldY, endX: worldX, endY: worldY });
    beginInteraction('marquee', { startX: worldX, startY: worldY, pointerId: e.pointerId });
  }, [toWorld, setSelectedItemIds, setNestedSelection, setEditingItemId, closeContextMenu, setSelectionBox, setCursorMode, liveStrokeRef, livePointsRef, beginInteraction]);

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

  const handleItemPointerDown = useCallback((e: any, item: any, sourceSection = SECTION_CANVAS, preparedDragIds: any = null) => {
    const { drawingMode, contextMenuVisible, allItems } = latest.current;
    if (e.button !== 0 || drawingMode || !latest.current.canSelectItems) return;
    const eventTarget = e.target instanceof Element ? e.target : null;
    if (!latest.current.canInteract && eventTarget?.closest('[data-column-card-id]')) return;
    // The item is draggable, so prevent the browser from selecting or
    // starting a native drag of text beneath the pointer. Editing controls
    // stop propagation before this handler and keep their normal behavior.
    if (e.pointerType !== 'touch' || preparedDragIds) e.preventDefault();
    e.stopPropagation();
    if (sourceSection === SECTION_CANVAS) boardRef.current?.focus({ preventScroll: true });
    if (contextMenuVisible) closeContextMenu();
    commentActions?.clearAttachedThreadSelection?.();
    setNestedSelection?.(null);

    const isImageFile = item?.type === 'file' && Number.isFinite(item?.data?.imageAspectRatio) && item.data.imageAspectRatio > 0;
    const deferImageSelection = !preparedDragIds && !e.shiftKey
      && isImageFile
      && latest.current.canInteract
      && !item.data?.locked
      && e.pointerType !== 'touch';
    let dragIds = preparedDragIds || latest.current.selectedItemIds;
    let pendingSelectId: string | null = null;
    if (!preparedDragIds && e.shiftKey) {
      if (dragIds.includes(item.id)) {
        dragIds = dragIds.filter((i: any) => i !== item.id);
        setSelectedItemIds(dragIds);
        return;
      } else {
        dragIds = [...dragIds, item.id];
        setSelectedItemIds(dragIds);
      }
    } else if (!preparedDragIds && !dragIds.includes(item.id)) {
      dragIds = [item.id];
      if (deferImageSelection) {
        pendingSelectId = item.id;
        if (latest.current.selectedItemIds.length > 0) setSelectedItemIds([]);
      } else {
        setSelectedItemIds(dragIds);
      }
    }

    // A read-only viewer can select and copy items, but cannot start a board
    // interaction or change board content.
    if (!latest.current.canInteract) return;

    if (e.pointerType === 'touch' && !preparedDragIds) {
      const eventSnapshot = {
        button: e.button,
        clientX: e.clientX,
        clientY: e.clientY,
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        target: e.target,
        shiftKey: false,
        preventDefault() {},
        stopPropagation() {}
      };
      scheduleTouchCandidate(e, 300, () => {
        const liveItem = latest.current.itemById.get(item.id);
        if (!liveItem || liveItem.data?.locked || !latest.current.canInteract
            || itemSection(liveItem) !== sourceSection) return;
        handleItemPointerDownRef.current?.(eventSnapshot, liveItem, sourceSection, dragIds);
      });
      return;
    }

    // Locked items can still be selected, just not dragged. Other selected
    // (unlocked) items in a multi-select still move.
    const candidates = allItems.filter((i: any) => dragIds.includes(i.id)
      && !i.data?.locked
      && (itemSection(i) === SECTION_CANVAS || itemSection(i) === SECTION_UNSORTED)
      && (itemSection(i) !== SECTION_UNSORTED || i.type !== 'arrow'));
    const unsortedRowRects = new Map<any, any>([...document.querySelectorAll('[data-unsorted-item-id]')]
      .map(element => [element.getAttribute('data-unsorted-item-id'), element.getBoundingClientRect()]));
    const originWorld = toWorld(e);
    const draggedItemsData = candidates.map((candidate: any, index: any) => {
      const { w, h } = getItemSize(candidate);
      let startX = Number.isFinite(candidate.x) ? candidate.x : 0;
      let startY = Number.isFinite(candidate.y) ? candidate.y : 0;
      const section = itemSection(candidate);
      if (section === SECTION_UNSORTED) {
        const rect = unsortedRowRects.get(candidate.id);
        if (rect && boardRef.current) {
          const position = clientToWorld({ clientX: rect.left, clientY: rect.top }, boardRef.current.getBoundingClientRect(), latest.current.transform);
          startX = position.x;
          startY = position.y;
        } else {
          // An unmounted selected row can occur after a virtualized selection.
          // Use a stable offset from the pickup point until it is rendered.
          startX = originWorld.x + index * latest.current.gridSize;
          startY = originWorld.y + index * latest.current.gridSize;
        }
      }
      return { id: candidate.id, startX, startY, width: w, height: h, section };
    });

    if (draggedItemsData.length === 0) {
      if (pendingSelectId) setSelectedItemIds([pendingSelectId]);
      return;
    }

    beginInteraction('drag_pickup', {
      startX: e.clientX,
      startY: e.clientY,
      items: draggedItemsData,
      itemSnapshots: candidates,
      originSection: sourceSection,
      unsortedIds: draggedItemsData.filter((dragItem: any) => dragItem.section === SECTION_UNSORTED).map((dragItem: any) => dragItem.id),
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      hasDuplicated: false,
      pendingSelectId,
      deselectOnDrag: deferImageSelection && dragIds.length === 1 && dragIds[0] === item.id
    });
  }, [closeContextMenu, commentActions, setSelectedItemIds, setNestedSelection, getItemSize, beginInteraction, toWorld, boardRef, scheduleTouchCandidate]);

  const handleUnsortedItemPointerDown = useCallback((event: any, item: any) => (
    handleItemPointerDown(event, item, SECTION_UNSORTED)
  ), [handleItemPointerDown]);

  // Picking up a card inside a column: becomes a real drag once the pointer moves
  const handleCardPointerDown = useCallback((e: any, containerItem: any, card: any, draggedPart: any, preparedTouch = false) => {
    if (e.button !== 0 || latest.current.drawingMode) return;
    if (containerItem.data?.locked || card.data?.locked) {
      e.stopPropagation();
      return;
    }
    // A card pickup becomes a board drag after the movement threshold. Do not
    // let the browser select the card's text during that pending drag.
    if (e.pointerType !== 'touch' || preparedTouch) e.preventDefault();
    e.stopPropagation();
    if (latest.current.contextMenuVisible) closeContextMenu();
    if (e.pointerType === 'touch' && !preparedTouch) {
      const eventSnapshot = {
        button: e.button,
        clientX: e.clientX,
        clientY: e.clientY,
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        target: e.target,
        preventDefault() {},
        stopPropagation() {}
      };
      const taskPart = Boolean(draggedPart) || containerItem.type === 'todo';
      scheduleTouchCandidate(e, taskPart ? 100 : 300, () => {
        const liveContainer = latest.current.itemById.get(containerItem.id);
        if (!liveContainer || liveContainer.data?.locked || !latest.current.canInteract) return;
        let liveCard = card;
        let liveDraggedPart = draggedPart;
        if (liveContainer.type === 'column') {
          liveCard = (liveContainer.data.cards || []).find((current: any) => current.id === card.id);
          if (!liveCard || liveCard.data?.locked) return;
          if (draggedPart) {
            liveDraggedPart = (liveCard.data?.tasks || []).find((task: any) => task.id === draggedPart.id);
            if (!liveDraggedPart) return;
          }
        } else if (liveContainer.type === 'todo') {
          liveCard = (liveContainer.data?.tasks || []).find((task: any) => task.id === card.id);
          if (!liveCard) return;
        }
        handleCardPointerDownRef.current?.(eventSnapshot, liveContainer, liveCard, liveDraggedPart, true);
      });
      return;
    }
    const isTodoTask = containerItem.type === 'todo' || Boolean(draggedPart && card.type === 'todo');
    const rollbackPlaceholderTask = isTodoTask ? createTodoTask({ id: createId() }) : null;
    beginInteraction('card_pickup', {
      containerId: containerItem.id,
      containerType: containerItem.type,
      sourceSection: itemSection(containerItem),
      sourceCardId: draggedPart && containerItem.type === 'column' && card.type === 'todo' ? card.id : null,
      card: draggedPart || card,
      cardItem: draggedPart ? card : null,
      rollbackDraggedItemId: isTodoTask ? createId() : card.id,
      rollbackPlaceholderTask,
      startX: e.clientX,
      startY: e.clientY,
      pointerId: e.pointerId,
      pointerType: e.pointerType
    });
  }, [closeContextMenu, beginInteraction, scheduleTouchCandidate]);

  useLayoutEffect(() => {
    handleItemPointerDownRef.current = handleItemPointerDown;
    handleCardPointerDownRef.current = handleCardPointerDown;
  }, [handleItemPointerDown, handleCardPointerDown]);

  const handleResizePointerDown = useCallback((e: any, item: any) => {
    if (e.button !== 0) return;
    // Resizing must never create a native text selection from nearby content.
    e.preventDefault();
    e.stopPropagation();
    const { w, h } = getItemSize(item);
    const fileImage = item.type === 'file' ? e.currentTarget.parentElement?.querySelector('img') : null;
    const fileImageAspectRatio = fileImage?.naturalWidth > 0 && fileImage?.naturalHeight > 0
      ? fileImage.naturalWidth / fileImage.naturalHeight : null;
    const worldPointer = toWorld(e);
    const colorWidthModel = item.type === 'color' && Number.isFinite(item.data?.width) && item.data.width > 0;
    const colorCard = colorWidthModel ? e.currentTarget.closest?.('[data-color-swatch-card]') : null;
    const colorMedia = colorCard?.querySelector?.('.color-swatch-card__media');
    const colorMediaRect = colorMedia?.getBoundingClientRect?.();
    const colorCardRect = colorCard?.getBoundingClientRect?.();
    const zoomScale = Number.isFinite(latest.current.transform?.scale) && latest.current.transform.scale > 0
      ? latest.current.transform.scale
      : 1;
    const interfaceScaleAtStart = latest.current.interfaceScale || 1;
    const mediaHeightCSS = colorMediaRect ? colorMediaRect.height / zoomScale * interfaceScaleAtStart : h * interfaceScaleAtStart;
    const cardHeightCSS = colorCardRect ? colorCardRect.height / zoomScale * interfaceScaleAtStart : h * interfaceScaleAtStart;
    const noteHeightModel = item.type === 'note' && typeof item.data?.autoHeight === 'boolean';
    const linkWidthModel = item.type === 'link'
      && Number.isFinite(item.data?.widthGU) && item.data.widthGU > 0;
    const linkRichMediaModel = item.type === 'link'
      && isRichLinkMediaVisible(item.data);
    const hasVisibleLinkImage = item.type === 'link'
      && item.data?.showMedia !== false
      && hasLinkMediaPoster(item.data);
    const startImageSize = isValidLinkImageSize(item.data?.imageFrameSize)
      ? item.data.imageFrameSize
      : (isValidLinkImageSize(item.data?.imageSize) ? item.data.imageSize : null);
    const linkImageMediaModel = hasVisibleLinkImage
      && item.data?.mediaType !== 'RICH'
      && (item.data?.mediaType === 'IMAGE' || item.data?.mediaType === undefined)
      && Boolean(startImageSize);
    const imageCard = linkImageMediaModel ? e.currentTarget.closest?.('.link-image-card') : null;
    const imageFrame = imageCard?.querySelector?.('.link-image-frame');
    const imageFrameRect = imageFrame?.getBoundingClientRect?.();
    const imageAspectLockEnabled = item.data?.mediaType === 'IMAGE';
    const richCard = linkRichMediaModel ? e.currentTarget.closest?.('.link-video-card') : null;
    const richFrame = richCard?.querySelector?.('.link-video-frame');
    const richCardRect = richCard?.getBoundingClientRect?.();
    const richFrameRect = richFrame?.getBoundingClientRect?.();
    const noteResizeMetrics = noteHeightModel
      ? measureNoteResizeContent(e.currentTarget, latest.current.transform?.scale, latest.current.interfaceScale, item.data?.backgroundColor === 'transparent')
      : null;
    beginInteraction('resize', {
      itemId: item.id,
      startX: e.clientX,
      startY: e.clientY,
      startWidth: w,
      startHeight: fileImageAspectRatio ? w / fileImageAspectRatio : h,
      ...(fileImageAspectRatio ? { fileImageAspectRatio, fileAttachmentId: item.data?.attachmentId } : {}),
      ...(colorWidthModel ? {
        colorWidthModel: true,
        startInterfaceScale: interfaceScaleAtStart,
        startWidthGU: item.data.width,
        startOuterHeightGU: cardHeightCSS / (10 * interfaceScaleAtStart),
        nonMediaHeightCSS: Math.max(0, cardHeightCSS - mediaHeightCSS),
        resizeOriginX: item.x,
        resizeOriginY: item.y,
        resizeStartDistance: worldPointer.x - item.x,
        resizeStartDistanceY: worldPointer.y - item.y
      } : {}),
      ...(noteHeightModel ? {
        noteHeightModel: true,
        startHeightGU: h / 10,
        resizeOriginY: item.y,
        resizeStartDistanceY: worldPointer.y - item.y,
        startInterfaceScale: latest.current.interfaceScale,
        startContentHeight: noteResizeMetrics?.contentHeight ?? h,
        minimumHeightGU: noteResizeMetrics?.minimumHeightGU ?? NOTE_DEFAULT_MIN_HEIGHT_GU
      } : {}),
      ...(linkWidthModel ? {
        linkWidthModel: true,
        startWidthGU: item.data.widthGU,
        minimumWidthGU: hasVisibleLinkImage ? 3 : LINK_MIN_WIDTH_GU,
        resizeOriginX: item.x,
        resizeStartDistance: worldPointer.x - item.x
      } : {}),
      ...(linkRichMediaModel ? {
        linkRichMediaModel: true,
        startWidthGU: Number.isFinite(item.data.widthGU) && item.data.widthGU > 0
          ? item.data.widthGU
          : getNoteGridUnitsFromWidth(w, interfaceScaleAtStart),
        startMediaIdentity: {
          url: item.data.url,
          provider: item.data.media.provider,
          videoId: item.data.media.videoId,
          hash: item.data.media.hash
        },
        startInterfaceScale: interfaceScaleAtStart,
        startOuterHeightGU: h / 10,
        richCardElement: richCard,
        startNonMediaHeightPx: richCardRect && richFrameRect
          ? Math.max(0, (richCardRect.height - richFrameRect.height) / zoomScale * interfaceScaleAtStart)
          : 0,
        measuredNonMediaHeightPx: richCardRect && richFrameRect
          ? Math.max(0, (richCardRect.height - richFrameRect.height) / zoomScale * interfaceScaleAtStart)
          : 0,
        contentVisibility: item.data.mediaOnlyDisplay === 'mediaOnly-preference'
          ? 'mediaOnly-preference'
          : (item.data.mediaOnlyDisplay === 'mediaOnly-tooSmall' ? 'mediaOnly-tooSmall' : 'showAll'),
        nonMediaHeightToWidthMap: richCard
          ? (nonMediaResizeHistoryRef.current.get(richCard) || (() => {
            const history = new Map<any, any>();
            nonMediaResizeHistoryRef.current.set(richCard, history);
            return history;
          })())
          : new Map<any, any>(),
        maxRecordedWidthGU: 0,
        resizeOriginX: item.x,
        resizeOriginY: item.y,
        resizeStartDistance: worldPointer.x - item.x,
        resizeStartDistanceY: worldPointer.y - item.y
      } : {}),
      ...(linkImageMediaModel ? {
        linkImageMediaModel: true,
        startWidthGU: Number.isFinite(item.data.widthGU) && item.data.widthGU > 0
          ? item.data.widthGU
          : getNoteGridUnitsFromWidth(w, interfaceScaleAtStart),
        startImageIdentity: {
          url: item.data.url,
          image: item.data.image,
          mediaType: item.data.mediaType,
          imageSize: item.data.imageSize
        },
        startImageSize,
        ...(Object.hasOwn(item.data, 'imageFrameSize') ? { startImageFrameSize: item.data.imageFrameSize } : {}),
        startInterfaceScale: interfaceScaleAtStart,
        startOuterHeightGU: h / 10,
        startMediaHeightGU: Math.max(0.01, imageFrameRect ? imageFrameRect.height / zoomScale / 10 : startImageSize.height / startImageSize.width * w / 10),
        imageCardElement: imageCard,
        measuredNonMediaHeightPx: imageCard && imageFrameRect
          ? Math.max(0, (imageCard.getBoundingClientRect().height - imageFrameRect.height) / zoomScale * interfaceScaleAtStart)
          : 0,
        contentVisibility: item.data.mediaOnlyDisplay === 'mediaOnly-preference'
          ? 'mediaOnly-preference'
          : (imageAspectLockEnabled && !isImageResizeUnlockModifierDown(e)
            ? 'showAll'
            : (item.data.mediaOnlyDisplay === 'mediaOnly-tooSmall' ? 'mediaOnly-tooSmall' : 'showAll')),
        nonMediaHeightToWidthMap: imageCard
          ? (nonMediaResizeHistoryRef.current.get(imageCard) || (() => {
            const history = new Map<any, any>();
            nonMediaResizeHistoryRef.current.set(imageCard, history);
            return history;
          })())
          : new Map<any, any>(),
        maxRecordedWidthGU: 0,
        imageAspectLockEnabled,
        imageResizeModifierDown: isImageResizeUnlockModifierDown(e),
        resizeOriginX: item.x,
        resizeOriginY: item.y,
        resizeStartDistance: worldPointer.x - item.x,
        resizeStartDistanceY: worldPointer.y - item.y
      } : {}),
      ...(item.type === 'note' && Number.isFinite(item.data?.widthGU) && item.data.widthGU > 0
        ? {
            startWidthGU: item.data.widthGU,
            resizeOriginX: item.x,
            resizeStartDistance: worldPointer.x - item.x
          }
        : {}),
      pointerId: e.pointerId
    });
    setCursorMode('nwse-resize');
  }, [getItemSize, toWorld, setCursorMode, beginInteraction]);

  const handleLinkPointerDown = useCallback((e: any, item: any) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const { w, h } = item.connectionDimensions
      ? { w: item.connectionDimensions.width, h: item.connectionDimensions.height } : getItemSize(item);
    const cx = item.x + w / 2;
    const cy = item.y + h / 2;
    beginInteraction('linking', { startItemId: item.id, startConnectionPoint: { x: cx, y: cy }, pointerId: e.pointerId });
    try {
      boardRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // The link drag still works through normal bubbling if pointer capture is unavailable.
    }

    const { x: worldX, y: worldY } = toWorld(e);

    if (liveLinkRef.current) liveLinkRef.current.setAttribute('d', `M ${cx},${cy} L ${worldX},${worldY}`);
  }, [boardRef, getItemSize, toWorld, liveLinkRef, beginInteraction]);

  const handleArrowCurvePointerDown = useCallback((e: any, item: any, curve: any) => {
    if (e.button !== 0 || !curve || item.data?.locked) return;
    e.stopPropagation();
    beginInteraction('curve_arrow', { itemId: item.id, startX: e.clientX, startY: e.clientY, curve, pointerId: e.pointerId });
  }, [beginInteraction]);

  const handleArrowAnchorPointerDown = useCallback((e: any, item: any, anchor: any, curve: any) => {
    if (e.button !== 0 || item.data?.locked) return;
    e.stopPropagation();
    setSelectedItemIds([item.id]);
    const offset = item.data?.cpOffset;
    const lineCurve = !item.data?.lineCurve && offset && (offset.x || offset.y) && curve
      ? lineCurveFromPoint(curve.start, curve.end, curve.handle) : null;
    beginInteraction('anchor_arrow', { itemId: item.id, anchor, pointerId: e.pointerId,
      curveEndpoints: curve ? { start: { ...curve.start }, end: { ...curve.end } } : null,
      shiftKey: Boolean(e.shiftKey),
      legacyCurvePromotions: lineCurve ? new Map<any, any>([[item.id, { curve: lineCurve, offset: { ...offset } }]]) : new Map<any, any>() });
    try {
      boardRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Endpoint dragging continues through the board/window handlers without capture.
    }
  }, [setSelectedItemIds, boardRef, beginInteraction]);

  const handleArrowMovePointerDown = useCallback((e: any, item: any) => {
    if (e.button !== 0 || item.data?.locked) return;
    if (item.data.startId || item.data.endId || !item.data.startPoint || !item.data.endPoint
        || !Number.isFinite(item.x) || !Number.isFinite(item.y)
        || ![item.data.startPoint.x, item.data.startPoint.y, item.data.endPoint.x, item.data.endPoint.y].every(Number.isFinite)) return;
    e.stopPropagation();
    setSelectedItemIds([item.id]);
    beginInteraction('move_arrow', {
      itemId: item.id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startItemX: item.x,
      startItemY: item.y,
      startPoint: item.data.startPoint,
      endPoint: item.data.endPoint
    });
    try {
      boardRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Whole-line dragging continues through the board/window handlers without capture.
    }
  }, [setSelectedItemIds, boardRef, beginInteraction]);

  // Applies the latest coalesced pointer position for the active drag.
  const processPointerMove = useCallback((move: any) => {
    const activeDrag = dragStateRef.current;
    if (!activeDrag) return;
    if (activeDrag.boardIdentity !== latest.current.boardIdentity) {
      if (activeDrag.interactionToken != null) {
        activeDrag.restoreInteractionItems?.(activeDrag.boardKey, activeDrag.interactionToken);
      }
      dragStateRef.current = null;
      finishInteraction(activeDrag);
      onDragEnd?.();
      return;
    }
    if (!hasCurrentInteractionScope(latest.current, activeDrag, activeDrag.type !== 'pan')) return;

    if (activeDrag.type === 'drag_pickup' || activeDrag.type === 'card_pickup' || activeDrag.type === 'drag') {
      activeDrag.pointerClientX = move.clientX;
      activeDrag.pointerClientY = move.clientY;
      if (activeDrag.type === 'drag') setDragVisualInput?.(getDragVisualInput(activeDrag));
    }

    const { transform, gridSize, snapToGrid } = latest.current;
    const dxWorld = (move.clientX - activeDrag.startX) / transform.scale;
    const dyWorld = (move.clientY - activeDrag.startY) / transform.scale;
    const { x: worldX, y: worldY } = toWorld(move);
    if (activeDrag.type === 'resize' && !activeDrag.legacyCurvesCaptured
        && (Math.abs(move.clientX - activeDrag.startX) > 0.5 || Math.abs(move.clientY - activeDrag.startY) > 0.5)) {
      activeDrag.legacyCurvesCaptured = true;
      activeDrag.legacyCurvePromotions = captureLegacyLineCurves(latest.current.allItems, [activeDrag.itemId], {
        board: boardRef.current, transform, getDimensions: latest.current.getItemDimensions,
        cache: latest.current.columnLineCache, interfaceScale: latest.current.interfaceScale
      });
      if (activeDrag.legacyCurvePromotions.size) setItems((previous: any) => applyLegacyLineCurves(previous, activeDrag.legacyCurvePromotions));
    }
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

    if (activeDrag.type === 'card_pickup') {
      // Small threshold so a click (to edit) doesn't yank the card out
      if (Math.abs(move.clientX - activeDrag.startX) + Math.abs(move.clientY - activeDrag.startY) < CARD_PICKUP_THRESHOLD) return;
      const card = activeDrag.card;
      setNestedSelection?.(null);
      const isTodoTask = activeDrag.containerType === 'todo' || activeDrag.cardItem?.type === 'todo';
      const type = isTodoTask ? 'todo' : (card.type || 'note');
      const sourceContainer = latest.current.itemById.get(activeDrag.containerId);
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
      const nestedCardDraftScopes = !isTodoTask && activeDrag.containerType === 'column'
        ? [
            ...(enumerateCommentReplyDraftScopesForItem(card, { boardScope: latest.current.commentActions?.scopeKey,
              rootItemId: activeDrag.containerId, container: activeDrag.containerId }) || [null]),
            ...(enumerateCommentReplyDraftScopesForItem(card, { boardScope: latest.current.commentActions?.scopeKey }) || [null])
          ]
        : [];
      const extractionBlockReason = isTodoTask || activeDrag.containerType === 'column'
        ? commentScopeChangeBlock([...taskDraftScopes, ...nestedCardDraftScopes]) : null;
      if (extractionBlockReason) {
        notifyTaskMoveBlocked(extractionBlockReason);
        handlePointerCancelRef.current?.();
        return;
      }
      const noteDefaultData = toolRegistry.note.getInitialData();
      const data = isTodoTask
        ? {
            ...toolRegistry.todo.getInitialData(),
            tasks: [normalizeTodoDepths([{ ...card }])[0]],
            ...(taskComments.length ? { attachedComments: taskComments } : {}),
            width: sourceCard?.data?.width || sourceContainer?.data.width || toolRegistry.todo.getInitialData().width
          }
        : type === 'note'
          ? {
              ...noteDefaultData,
              ...(normalizeNoteData(card.data || {}) || {}),
              widthGU: card.data?.widthGU,
              autoHeight: card.data?.autoHeight,
              width: Number.isFinite(card.data?.width) && card.data.width > 0
                ? card.data.width
                : (Number.isFinite(card.data?.widthGU) && card.data.widthGU > 0
                  ? noteDefaultData.width
                  : getDefaultItemDimensions('note').width)
            }
          : (card.data || toolRegistry.note.getInitialData());
      const { w, h } = getItemSize({ type, data });
      const x = worldX - w / 2;
      const y = worldY - h / 2;
      const draggedItem = { id: draggedItemId, type, x, y, section: SECTION_CANVAS, data };
      activeDrag.legacyCurvePromotions = captureLegacyLineCurves(latest.current.allItems, [card.id], {
        board: boardRef.current, transform, getDimensions: latest.current.getItemDimensions,
        cache: latest.current.columnLineCache, interfaceScale: latest.current.interfaceScale
      });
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
        } else if (activeDrag.containerType === 'column') {
          const liveContainer = prev.find((item: any) => item.id === activeDrag.containerId && item.type === 'column');
          const liveCard = liveContainer?.data?.cards?.find((candidate: any) => candidate.id === card.id);
          if (liveCard !== card) {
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
          if (!isTodoTask) return { ...i, data: { ...i.data, cards: (i.data.cards || []).filter((c: any) => c.id !== card.id) } };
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
        .concat([draggedItem]));
      };
      if (activeDrag.sourceSection === SECTION_UNSORTED) setAllItems(removeCardAndAppendItem);
      else setItems(removeCardAndAppendItem);
      if (extractionGuardFailure) {
        notifyTaskMoveBlocked(extractionGuardFailure);
        handlePointerCancelRef.current?.();
        return;
      }
      setSelectedItemIds([draggedItemId]);
      dragStateRef.current = {
        ...activeDrag,
        type: 'drag',
        startX: move.clientX,
        startY: move.clientY,
        items: [{ id: draggedItemId, startX: x, startY: y, width: w, height: h, section: SECTION_CANVAS }],
        itemSnapshots: [draggedItem],
        promoted: activeDrag.sourceSection === SECTION_UNSORTED,
        unsortedIds: [],
        hasDuplicated: false
      };
      setDragVisualInput?.(getDragVisualInput(dragStateRef.current));
      setDraggedIds(new Set<any>([draggedItemId]));
      return;
    }

    if (activeDrag.type === 'drag_pickup') {
      if (Math.abs(move.clientX - activeDrag.startX) + Math.abs(move.clientY - activeDrag.startY) < 6) return;
      activeDrag.type = 'drag';
      activeDrag.pendingSelectId = null;
      activeDrag.trashRect = document.getElementById('sidebar-trash')?.getBoundingClientRect() || null;
      activeDrag.unsortedEl = document.getElementById('unsorted-dropzone') || null;
      activeDrag.unsortedRect = activeDrag.unsortedEl?.getBoundingClientRect() || null;
      const draggedIdSet = new Set<any>(activeDrag.items.map((item: any) => item.id));
      const hasConnectedArrows = latest.current.allItems.some((item: any) =>
        item.type === 'arrow' && (
          draggedIdSet.has(item.data?.startId) || draggedIdSet.has(item.data?.endId)
          || draggedIdSet.has(item.data?.startContainerId) || draggedIdSet.has(item.data?.endContainerId)
        )
      );
      activeDrag.directDomDrag = !hasConnectedArrows;
      activeDrag.livePositions = new Map<string, { x: number; y: number }>();
      activeDrag.domNodes = new Map<string, HTMLElement>();
      activeDrag.anchorId = activeDrag.items.reduce((cur: string | null, item: any) => (
        !cur || item.id.localeCompare(cur) < 0 ? item.id : cur
      ), null);
      if (activeDrag.deselectOnDrag && latest.current.selectedItemIds.length > 0) {
        setSelectedItemIds([]);
      }
      setDragVisualInput?.(getDragVisualInput(activeDrag));
      setDraggedIds(new Set<any>(activeDrag.items.map((item: any) => item.id)));
    }

    if (activeDrag.type === 'marquee') {
      setSelectionBox((prev: any) => ({ ...prev, endX: worldX, endY: worldY }));
      const minX = Math.min(activeDrag.startX, worldX);
      const maxX = Math.max(activeDrag.startX, worldX);
      const minY = Math.min(activeDrag.startY, worldY);
      const maxY = Math.max(activeDrag.startY, worldY);

      const newSelectedIds = latest.current.items.filter((item: any) => {
        const { w, h } = getItemSize(item);
        return !(item.x > maxX || item.x + w < minX || item.y > maxY || item.y + h < minY);
      }).map((i: any) => i.id);

      // Only publish a new selection when membership actually changed
      const prevIds = latest.current.selectedItemIds;
      if (newSelectedIds.length !== prevIds.length || newSelectedIds.some((id: any, index: any) => id !== prevIds[index])) {
        setSelectedItemIds(newSelectedIds);
      }
      return;
    }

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

    if (activeDrag.type === 'linking') {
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

    if (activeDrag.type === 'anchor_arrow') {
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

    if (activeDrag.type === 'pan') {
      const dx = move.clientX - activeDrag.startX;
      const dy = move.clientY - activeDrag.startY;
      setTransform((prev: any) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }), 'preserve', { pan: true });
      dragStateRef.current.startX = move.clientX;
      dragStateRef.current.startY = move.clientY;

    } else if (activeDrag.type === 'drag') {
      const trashRect = activeDrag.trashRect ?? document.getElementById('sidebar-trash')?.getBoundingClientRect() ?? null;
      if (trashRect) {
        const isOver = move.clientX >= trashRect.left && move.clientX <= trashRect.right &&
                       move.clientY >= trashRect.top && move.clientY <= trashRect.bottom;
        if (isOver !== activeDrag.lastOverTrash) {
          activeDrag.lastOverTrash = isOver;
          setIsDraggingOverTrash(isOver);
        }
      }

      // The unsorted pill (closed) or panel (open), whichever is rendered
      const unsortedEl = activeDrag.unsortedEl?.isConnected ? activeDrag.unsortedEl : document.getElementById('unsorted-dropzone');
      const unsortedRect = activeDrag.unsortedEl?.isConnected && activeDrag.unsortedRect
        ? activeDrag.unsortedRect
        : unsortedEl?.getBoundingClientRect() ?? null;
      if (unsortedEl && unsortedRect) {
        const canMoveDraggedToUnsorted = activeDrag.items.some((dragItem: any) => {
          const item = latest.current.itemById.get(dragItem.id);
          return item && item.type !== 'arrow' && !item.data?.locked
            && [SECTION_CANVAS, SECTION_UNSORTED].includes(itemSection(item));
        });
        const isOver = canMoveDraggedToUnsorted
          && move.clientX >= unsortedRect.left && move.clientX <= unsortedRect.right
          && move.clientY >= unsortedRect.top && move.clientY <= unsortedRect.bottom;
        if (isOver !== activeDrag.lastOverUnsorted) {
          activeDrag.lastOverUnsorted = isOver;
          setIsDraggingOverUnsorted(isOver);
        }
        const unsortedPosition = isOver
          ? getUnsortedDropPosition(unsortedEl, move.clientY, new Set<any>(activeDrag.items.map((item: any) => item.id)))
          : null;
        if (isOver || activeDrag.hadUnsortedPreview) {
          activeDrag.hadUnsortedPreview = Boolean(unsortedPosition);
          setUnsortedItemDropPreview?.((current: any) => {
            if (!unsortedPosition) return current === null ? current : null;
            const next = unsortedPosition.empty
              ? { empty: true }
              : { empty: false, lineTop: unsortedPosition.lineTop, lineLeft: unsortedPosition.lineLeft, lineWidth: unsortedPosition.lineWidth };
            return current?.empty === next.empty && current?.lineTop === next.lineTop
              && current?.lineLeft === next.lineLeft && current?.lineWidth === next.lineWidth ? current : next;
          });
        }
      }

      // Highlight the column under the pointer that would absorb the dragged cards
      const draggedIds = new Set<any>(activeDrag.items.map((d: any) => d.id));
      const draggedTopItems = resolveDraggedItems(latest.current.allItems, activeDrag);
      const completeDraggedGroup = draggedTopItems.length === draggedIds.size;
      const imageTargetReady = completeDraggedGroup && draggedTopItems.length === 1 && draggedTopItems[0].type === 'file'
        ? latest.current.imageReplacementDrop?.hover(activeDrag, draggedTopItems[0], move.clientX, move.clientY)
        : (latest.current.imageReplacementDrop?.clear(), false);
      const commentTargetReady = completeDraggedGroup && draggedTopItems.length === 1 && draggedTopItems[0].type === 'comment'
        ? latest.current.commentActions?.hoverStandaloneComment?.(activeDrag, draggedTopItems[0], move.clientX, move.clientY)
        : (latest.current.commentActions?.clearStandaloneCommentHover?.(), false);
      const hoverColumn = completeDraggedGroup && draggedTopItems.every(canBeColumnCard)
        && findItemAt(worldX, worldY, (i: any) => i.type === 'column' && !draggedIds.has(i.id));
      const isDraggingTodo = completeDraggedGroup && draggedTopItems.every((i: any) => i.type === 'todo');
      const hoverTodo = !hoverColumn && isDraggingTodo && findItemAt(worldX, worldY, (i: any) => i.type === 'todo' && !draggedIds.has(i.id));
      const nextDropTargetId = commentTargetReady || imageTargetReady ? null : hoverColumn?.id || hoverTodo?.id || null;
      if (nextDropTargetId !== activeDrag.lastDropTargetColumnId) {
        activeDrag.lastDropTargetColumnId = nextDropTargetId;
        setDropTargetColumnId(nextDropTargetId);
      }
      if (hoverTodo?.id || activeDrag.hadTodoIndicator) {
        activeDrag.hadTodoIndicator = Boolean(hoverTodo?.id);
        showTodoDropIndicator(hoverTodo?.id || null, move.clientY);
      }

      // Alt-drag duplicates the selection once, then keeps dragging the copies.
      // All dragStateRef mutation and follow-up setState happens OUTSIDE the items
      // updater so the updater stays pure (StrictMode double-invokes updaters).
      if (move.altKey && !activeDrag.hasDuplicated) {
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
        activeDrag.itemSnapshots = canvasDuplicates;
        activeDrag.unsortedIds = [];
        activeDrag.promoted = true;
        activeDrag.domNodes?.clear();
        activeDrag.livePositions?.clear();
        activeDrag.anchorId = activeDrag.items.reduce((cur: string | null, item: any) => (
          !cur || item.id.localeCompare(cur) < 0 ? item.id : cur
        ), null);
        setDraggedIds(new Set<any>(duplicates.map((item: any) => item.id)));
        setSelectedItemIds(duplicates.map((item: any) => item.id));
        setAllItems((prev: any) => [...prev, ...canvasDuplicates]);
      }

      const promoteUnsorted = activeDrag.unsortedIds?.length > 0 && !activeDrag.promoted;
      if (promoteUnsorted) activeDrag.promoted = true;

      if (activeDrag.directDomDrag && !promoteUnsorted) {
        for (let i = 0; i < activeDrag.items.length; i += 1) {
          const dragItemInfo = activeDrag.items[i];
          activeDrag.livePositions?.set(dragItemInfo.id, {
            x: dragItemInfo.startX + dxWorld,
            y: dragItemInfo.startY + dyWorld
          });
        }
        if (activeDrag.anchorId) {
          const baseDx = activeDrag.baseOffsetX || 0;
          const baseDy = activeDrag.baseOffsetY || 0;
          notifyDirectDragMotion({
            anchorId: activeDrag.anchorId,
            deltaX: dxWorld - baseDx,
            deltaY: dyWorld - baseDy,
            movementX: move.clientX - activeDrag.startX,
            movementY: move.clientY - activeDrag.startY
          });
        }
      } else {
        if (promoteUnsorted) {
          activeDrag.baseOffsetX = dxWorld;
          activeDrag.baseOffsetY = dyWorld;
        }
        if (!activeDrag.legacyCurvePromotions) {
          activeDrag.legacyCurvePromotions = captureLegacyLineCurves(latest.current.allItems, activeDrag.items.map((item: any) => item.id), {
            board: boardRef.current, transform, getDimensions: latest.current.getItemDimensions,
            cache: latest.current.columnLineCache, interfaceScale: latest.current.interfaceScale
          });
        }
        const updateDraggedItems = (prev: any) => {
          const newItems = [...applyLegacyLineCurves(prev, activeDrag.legacyCurvePromotions)];
          activeDrag.items.forEach((dragItemInfo: any) => {
            const targetX = dragItemInfo.startX + dxWorld;
            const targetY = dragItemInfo.startY + dyWorld;
            const currentItemIndex = newItems.findIndex(i => i.id === dragItemInfo.id);
            if (currentItemIndex === -1) return;
            newItems[currentItemIndex] = {
              ...newItems[currentItemIndex],
              ...(promoteUnsorted ? { section: SECTION_CANVAS } : {}),
              x: targetX,
              y: targetY
            };
          });
          return promoteUnsorted ? keepSectionRenderableArrows(newItems) : newItems;
        };
        if (activeDrag.promoted) setAllItems(updateDraggedItems);
        else setItems(updateDraggedItems);
      }

    } else if (activeDrag.type === 'resize') {
      setItems((prev: any) => {
        const currentItem = prev.find((i: any) => i.id === activeDrag.itemId);
        if (!currentItem) return prev;

        let newWidth = Math.max(gridSize * 3, snapToGrid(activeDrag.startWidth + dxWorld));
        let newHeight = Math.max(gridSize * 2, snapToGrid(activeDrag.startHeight + dyWorld));

        // Columns grow with their content; only the width is resizable
        if (currentItem.type === 'column') {
          newHeight = currentItem.data.height;
        }

        const fileAspectRatio = currentItem.type === 'file' && currentItem.data.attachmentId === activeDrag.fileAttachmentId
          ? activeDrag.fileImageAspectRatio : currentItem.data.imageAspectRatio;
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

        const nextData = currentItem.type === 'color'
          ? { ...currentItem.data, width: newWidth }
          : { ...currentItem.data, width: newWidth, height: newHeight };
        if (currentItem.type === 'file' && Number.isFinite(fileAspectRatio) && fileAspectRatio > 0) {
          nextData.imageAspectRatio = fileAspectRatio;
        }
        if (currentItem.type === 'note') {
          if (activeDrag.noteHeightModel) {
            const pointerWorld = toWorld(move);
            const startDistance = activeDrag.resizeStartDistanceY;
            const distance = pointerWorld.y - activeDrag.resizeOriginY;
            const rawHeightGU = Number.isFinite(startDistance) && startDistance > 0
              ? activeDrag.startHeightGU * distance / startDistance
              : (activeDrag.startHeight + dyWorld) / 10;
            const previewHeightGU = Math.max(activeDrag.minimumHeightGU, rawHeightGU);
            newHeight = previewHeightGU * 10;
            nextData.height = newHeight;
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
        if (currentItem.type === 'link' && activeDrag.linkRichMediaModel) {
          const identity = activeDrag.startMediaIdentity;
          if (currentItem.data.url !== identity.url
              || currentItem.data.media?.provider !== identity.provider
              || currentItem.data.media?.videoId !== identity.videoId
              || currentItem.data.media?.hash !== identity.hash) return prev;
          const mediaPatch = getRichMediaResizeData(
            activeDrag,
            currentItem,
            toWorld(move),
            activeDrag.startInterfaceScale,
            getRichMediaNonMediaHeight(activeDrag, latest.current.transform?.scale, activeDrag.startInterfaceScale),
            false
          );
          if (!mediaPatch) return prev;
          nextData.widthGU = mediaPatch.widthGU;
          nextData.width = mediaPatch.width;
          nextData.media = mediaPatch.media;
          nextData.mediaOnlyDisplay = mediaPatch.mediaOnlyDisplay;
          if (Object.hasOwn(currentItem.data, 'height')) nextData.height = currentItem.data.height;
          else delete nextData.height;
        }
        if (currentItem.type === 'link' && activeDrag.linkImageMediaModel) {
          if (!hasSameLinkImageResizeIdentity(currentItem, activeDrag.startImageIdentity)) return prev;
          const imagePatch: any = getLinkImageResizeData(
            activeDrag,
            currentItem,
            toWorld(move),
            activeDrag.startInterfaceScale,
            getRichMediaNonMediaHeight(activeDrag, latest.current.transform?.scale, activeDrag.startInterfaceScale),
            false
          );
          if (!imagePatch) return prev;
          nextData.widthGU = imagePatch.widthGU;
          nextData.width = imagePatch.width;
          if (imagePatch.updateFrameSize) nextData.imageFrameSize = imagePatch.imageFrameSize;
          else if (Object.hasOwn(activeDrag, 'startImageFrameSize')) nextData.imageFrameSize = activeDrag.startImageFrameSize;
          else delete nextData.imageFrameSize;
          nextData.mediaOnlyDisplay = imagePatch.mediaOnlyDisplay;
          if (Object.hasOwn(currentItem.data, 'height')) nextData.height = currentItem.data.height;
          else delete nextData.height;
        }
        if (currentItem.type === 'color' && activeDrag.colorWidthModel) {
          Object.assign(nextData, getColorResizeData(activeDrag, toWorld(move), currentItem.data));
        }
        if (currentItem.data.width !== nextData.width || currentItem.data.widthGU !== nextData.widthGU || currentItem.data.height !== nextData.height
            || (activeDrag.linkRichMediaModel && (JSON.stringify(currentItem.data.media) !== JSON.stringify(nextData.media)
              || currentItem.data.mediaOnlyDisplay !== nextData.mediaOnlyDisplay))
            || (activeDrag.linkImageMediaModel && (JSON.stringify(currentItem.data.imageFrameSize) !== JSON.stringify(nextData.imageFrameSize)
              || currentItem.data.mediaOnlyDisplay !== nextData.mediaOnlyDisplay))
            || (currentItem.type === 'note' && !activeDrag.noteHeightModel && currentItem.data.minHeight !== newHeight)
            || (currentItem.type === 'note' && activeDrag.noteHeightModel
              && (currentItem.data.minHeightGU !== nextData.minHeightGU || currentItem.data.maxHeightGU !== nextData.maxHeightGU))) {
          return prev.map((item: any) => item.id === activeDrag.itemId ? { ...item, data: nextData } : item);
        }
        return prev;
      });
    }
  }, [boardRef, toWorld, getItemSize, findItemAt, showTodoDropIndicator, setItems, setAllItems, setSelectedItemIds, setNestedSelection, setSelectionBox, setTransform, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setUnsortedItemDropPreview, setDropTargetColumnId, dragStateRef, liveLinkRef, onDragEnd, setDraggedIds, setDragVisualInput, finishInteraction, commentScopeChangeBlock, notifyTaskMoveBlocked]);

  useLayoutEffect(() => { processPointerMoveRef.current = processPointerMove; }, [processPointerMove]);

  const handlePointerMove = useCallback((e: any) => {
    const touchCandidate: any = touchCandidateRef.current;
    if (touchCandidate?.pointerId === e.pointerId && !touchCandidate.activated
        && (Math.abs(e.clientX - touchCandidate.startX) > 10
          || Math.abs(e.clientY - touchCandidate.startY) > 10)) {
      if (performance.now() < touchCandidate.deadlineAt) {
        clearTouchCandidate(e.pointerId);
        return;
      }
      touchCandidate.activateWhenReady();
    }
    if (touchCandidate?.pointerId === e.pointerId
        && touchCandidate.activated && !touchCandidate.acceptedTouchMove) return;
    const activeDrag = dragStateRef.current;
    if (!activeDrag) return;
    if (e.pointerId !== undefined && activeDrag.pointerId !== undefined && e.pointerId !== activeDrag.pointerId) return;
    if (activeDrag.linkRichMediaModel || activeDrag.linkImageMediaModel) {
      activeDrag.latestResizePointer = {
        clientX: e.clientX,
        clientY: e.clientY,
        altKey: Boolean(e.altKey)
      };
    }
    if (activeDrag.linkImageMediaModel) activeDrag.imageResizeModifierDown = isImageResizeUnlockModifierDown(e);

    // Drawing keeps full pointer fidelity through refs and the live SVG node.
    if (activeDrag.type === 'drawing') {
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
      if (stroke !== liveDrawingStrokeRef.current) {
        liveDrawingStrokeRef.current = stroke;
        livePointsRef.current = stroke.points;
        latest.current.onDrawingPathUpdate?.(stroke);
        updateLiveStroke(liveStrokeRef.current, {
          ...stroke,
          color: latest.current.adaptStrokeColor(stroke.color)
        });
      }
      return;
    }

    // Everything else updates React state: coalesce to one update per frame.
    pendingMoveRef.current = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey, shiftKey: e.shiftKey };
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        const move = pendingMoveRef.current;
        pendingMoveRef.current = null;
        if (move && dragStateRef.current) processPointerMove(move);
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
    const touchCandidate: any = touchCandidateRef.current;
    if (touchCandidate?.pointerId === e.pointerId) {
      clearTouchCandidate(e.pointerId);
      if (!dragStateRef.current || dragStateRef.current.pointerId !== e.pointerId) return;
    }
    const currentDrag = dragStateRef.current;
    if (e.pointerId !== undefined && currentDrag?.pointerId !== undefined && e.pointerId !== currentDrag.pointerId) return;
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
    } else {
      flushPendingMove();
    }
    if (currentDrag && (currentDrag.type === 'linking' || currentDrag.type === 'anchor_arrow')
        && hasCurrentInteractionScope(latest.current, currentDrag, true)) {
      processPointerMove({ clientX: e.clientX, clientY: e.clientY, shiftKey: Boolean(e.shiftKey) });
    }
    const activeDrag = dragStateRef.current;
    if (activeDrag?.spacePan) {
      const pointerId = activeDrag.pointerId;
      setTimeout(() => spacePanPointerIdsRef.current.delete(pointerId), 0);
    }
    const { moveItemsToUnsorted, deleteItems } = latest.current;
    if (activeDrag && activeDrag.boardIdentity !== latest.current.boardIdentity) {
      if (activeDrag.interactionToken != null) {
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
      return;
    }
    if (activeDrag && !hasCurrentInteractionScope(latest.current, activeDrag, activeDrag.type !== 'pan')) {
      if (activeDrag.boardIdentity === latest.current.boardIdentity && activeDrag.interactionToken != null) {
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
      return;
    }
    if (activeDrag?.noteHeightModel) {
      const moved = Math.abs(e.clientX - activeDrag.startX) > 0.5 || Math.abs(e.clientY - activeDrag.startY) > 0.5;
      if (moved) {
        const currentItem = latest.current.itemById.get(activeDrag.itemId);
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
      } else {
        setItems((previous: any) => restoreCancelledInteraction(previous, activeDrag));
      }
    }
    if (activeDrag?.type === 'drag_pickup') {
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
      return;
    }
    if (activeDrag?.type === 'resize' && activeDrag.colorWidthModel) {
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
    } else if (activeDrag?.type === 'resize' && activeDrag.linkRichMediaModel) {
      const releasePointer = activeDrag.releaseResizePointer || { clientX: activeDrag.startX, clientY: activeDrag.startY };
      const moved = Math.abs(releasePointer.clientX - activeDrag.startX) > 0.5
        || Math.abs(releasePointer.clientY - activeDrag.startY) > 0.5;
      if (moved) {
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
    } else if (activeDrag?.type === 'resize' && activeDrag.linkImageMediaModel) {
      const releasePointer = activeDrag.releaseResizePointer || { clientX: activeDrag.startX, clientY: activeDrag.startY };
      const moved = Math.abs(releasePointer.clientX - activeDrag.startX) > 0.5
        || Math.abs(releasePointer.clientY - activeDrag.startY) > 0.5;
      if (moved) {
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
    } else if (activeDrag?.type === 'resize' && Number.isFinite(activeDrag.startWidthGU)) {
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
    const droppedOnTrash = activeDrag?.type === 'drag' && isPointerOverElement('sidebar-trash', e);
    const droppedOnUnsorted = activeDrag?.type === 'drag' && isPointerOverElement('unsorted-dropzone', e);

    if (droppedOnTrash) {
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
      return;
    }

    if (activeDrag?.type === 'drag' && latest.current.commentActions?.dropStandaloneComment?.(activeDrag, e.clientX, e.clientY)) {
      clearTodoDropIndicator();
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
      return;
    }

    if (activeDrag?.type === 'drag' && latest.current.imageReplacementDrop?.drop(activeDrag, e.clientX, e.clientY)) {
      clearTodoDropIndicator();
      dragStateRef.current = null;
      finishInteraction(activeDrag);
      onDragEnd?.();
      setIsDraggingOverTrash(false);
      setIsDraggingOverUnsorted(false);
      setUnsortedItemDropPreview?.(null);
      setDropTargetColumnId(null);
      setSelectionBox(null);
      setCursorMode('auto');
      return;
    }

    // Dropping onto the Unsorted pill/panel moves the dragged items there
    if (droppedOnUnsorted) {
      clearTodoDropIndicator();
      dragStateRef.current = null;
      const ids = activeDrag.items.map((item: any) => item.id);
      const unsortedRoot = document.getElementById('unsorted-dropzone');
      const insertion = getUnsortedDropPosition(unsortedRoot, e.clientY, new Set<any>(ids));
      if (insertion) moveItemsToUnsorted?.(ids, insertion.beforeId);
      else moveItemsToUnsorted?.(ids);
      setUnsortedItemDropPreview?.(null);
      finishInteraction(activeDrag);
      onDragEnd?.();
      setIsDraggingOverUnsorted(false);
      setUnsortedItemDropPreview?.(null);
      setDropTargetColumnId(null);
      setSelectionBox(null);
      setCursorMode('auto');
      return;
    }

    // Dropping cards onto a column absorbs them
    if (activeDrag?.type === 'drag') {
      const { x: worldX, y: worldY } = toWorld(e);

      const draggedIds = new Set<any>(activeDrag.items.map((i: any) => i.id));
      const draggedTopItems = resolveDraggedItems(latest.current.allItems, activeDrag);
      const canAbsorbGroup = draggedTopItems.length > 0 && draggedTopItems.every(canBeColumnCard);
      const targetColumn = canAbsorbGroup && findItemAt(worldX, worldY, (i: any) => i.type === 'column' && !draggedIds.has(i.id));

      if (targetColumn) {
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
          return;
        }
        const boardElement = boardRef.current;
        const list = boardElement
          ? [...boardElement.querySelectorAll('[data-column-comment-drop-area]')]
            .find(element => element.getAttribute('data-column-comment-drop-area') === targetColumn.id)
          : null;
        const rows = list
          ? [...list.querySelectorAll('[data-column-card-id]')].filter(row => row.closest('[data-column-comment-drop-area]') === list
            && !draggedIds.has(row.getAttribute('data-column-card-id')))
          : [];
        const visualIndex = list ? getVerticalInsertionIndex(rows, e.clientY) : rows.length;
        const beforeCardId = rows[visualIndex]?.getAttribute('data-column-card-id') || null;
        const afterCardId = !beforeCardId ? rows.at(-1)?.getAttribute('data-column-card-id') || null : null;
        let columnGuardFailure = null;
        const absorbIntoColumn = (prev: any) => {
          const absorbable = prev.filter((item: any) => draggedIds.has(item.id));
          const destination = prev.find((item: any) => item.id === targetColumn.id && item.type === 'column');
          const liveById = new Map<any, any>(absorbable.map((item: any) => [item.id, item]));
          const orderedLiveItems = draggedTopItems.map((item: any) => liveById.get(item.id));
          if (!destination || absorbable.length !== draggedIds.size
              || orderedLiveItems.some((item: any) => !item || !canBeColumnCard(item))) {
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
          // Keep the original ids so nested boards retain their children.
          const absorbableById = new Map<any, any>(absorbable.map((item: any) => [item.id, item]));
          const newCards = activeDrag.items.map((dragItem: any) => absorbableById.get(dragItem.id)).filter(Boolean).map((item: any) => {
            const card = { ...item };
            delete card.x;
            delete card.y;
            delete card.section;
            return card;
          });
          const destinationCards = destination.data.cards || [];
          const beforeIndex = beforeCardId ? destinationCards.findIndex((card: any) => card.id === beforeCardId) : -1;
          const afterIndex = afterCardId ? destinationCards.findIndex((card: any) => card.id === afterCardId) : -1;
          const insertionIndex = beforeIndex >= 0
            ? beforeIndex
            : (afterIndex >= 0 ? afterIndex + 1 : destinationCards.length);
          const next = prev
            .filter((item: any) => !absorbedIds.has(item.id))
            .map((item: any) => item.id === destination.id
              ? { ...item, data: { ...item.data, cards: [
                ...(item.data.cards || []).slice(0, insertionIndex),
                ...newCards,
                ...(item.data.cards || []).slice(insertionIndex)
              ] } }
              : item);
          return activeDrag.promoted ? keepSectionRenderableArrows(next) : keepRenderableArrows(next);
        };
        if (activeDrag.promoted) setAllItems(absorbIntoColumn);
        else setItems(absorbIntoColumn);
        if (columnGuardFailure) {
          notifyTaskMoveBlocked(columnGuardFailure);
          handlePointerCancelRef.current?.();
          return;
        }
        setSelectedItemIds([targetColumn.id]);
      } else {
        // To-do cards absorb tasks from another to-do card. This is also how
        // a task pulled out of a list is returned to that list or moved into a
        // different one.
        const draggedTodos = draggedTopItems.length > 0 && draggedTopItems.every((item: any) => item.type === 'todo')
          ? draggedTopItems
          : [];
        const targetTodo = draggedTodos.length > 0 && findItemAt(
          worldX,
          worldY,
          (item: any) => item.type === 'todo' && !draggedIds.has(item.id)
        );

        if (targetTodo) {
          const absorbedIds = new Set<any>(draggedIds);
          const incomingTasks = draggedTodos.flatMap((item: any) => item.data.tasks || []);
          const tasksToInsert = avoidTaskIdCollisions(targetTodo.data.tasks || [], incomingTasks);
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
              rootItemId: targetTodo.id, hostItemId: targetTodo.id, threadId: thread.id, taskId: destinationTaskId })
          ]);
          const mergeBlockReason = malformedSourceComments ? 'stale' : commentScopeChangeBlock(mergeDraftScopes);
          if (mergeBlockReason) {
            notifyTaskMoveBlocked(mergeBlockReason);
            handlePointerCancelRef.current?.();
            return;
          }

          // Place the task at the row nearest the pointer, matching the visual
          // insertion point in the source app.
          const rowElements = [...document.querySelectorAll(`[data-todo-owner-id="${targetTodo.id}"]`)]
            .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
          const insertionIndex = getVerticalInsertionIndex(rowElements, e.clientY);

          let mergeGuardFailure = null;
          const absorbIntoTodo = (prev: any) => {
            const liveDragged = prev.filter((item: any) => absorbedIds.has(item.id));
            const liveTarget = prev.find((item: any) => item.id === targetTodo.id && item.type === 'todo');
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
            const currentTasks = liveTarget.data.tasks || [];
            const safeInsertionIndex = Math.min(insertionIndex, currentTasks.length);
            const nextTasks = [...currentTasks];
            nextTasks.splice(safeInsertionIndex, 0, ...tasksToInsert);
            const next = prev
              .filter((item: any) => !absorbedIds.has(item.id))
              .map((item: any) => item.id === liveTarget.id
                ? { ...item, data: { ...item.data, tasks: normalizeTodoDepths(nextTasks),
                  ...(incomingComments.length ? { attachedComments: [...(item.data.attachedComments || []), ...incomingComments] } : {}) } }
                : item);
            return activeDrag.promoted ? keepSectionRenderableArrows(next) : keepRenderableArrows(next);
          };
          if (activeDrag.promoted) setAllItems(absorbIntoTodo);
          else setItems(absorbIntoTodo);
          if (mergeGuardFailure) {
            notifyTaskMoveBlocked(mergeGuardFailure);
            handlePointerCancelRef.current?.();
            return;
          }
          setSelectedItemIds([targetTodo.id]);
        }
      }

      // Items followed the pointer freely during the drag; settle them onto the grid now.
      const { snapToGrid } = latest.current;
      const settleDraggedItems = (prev: any) => {
        const snapped = prev.map((i: any) => {
          if (!draggedIds.has(i.id) || itemSection(i) !== SECTION_CANVAS) return i;
          const live = activeDrag.livePositions?.get(i.id);
          return { ...i, x: snapToGrid(live ? live.x : i.x), y: snapToGrid(live ? live.y : i.y) };
        });
        // Array order is stacking order: bump dragged items to the end so they
        // render on top. Arrows are left in place so connector lines don't jump
        // above cards.
        const stay = snapped.filter((i: any) => !draggedIds.has(i.id) || i.type === 'arrow');
        const raised = snapped.filter((i: any) => draggedIds.has(i.id) && i.type !== 'arrow');
        return [...stay, ...raised];
      };
      if (activeDrag.promoted) setAllItems(settleDraggedItems);
      else setItems(settleDraggedItems);
      clearPendingDirectDragMotion();
    }

    if (activeDrag?.type === 'linking') {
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
      try {
        if (boardRef.current?.hasPointerCapture(activeDrag.pointerId)) {
          boardRef.current.releasePointerCapture(activeDrag.pointerId);
        }
      } catch {
        // Ignore stale pointer ids after the browser has already released capture.
      }
    }

    if (activeDrag?.type === 'anchor_arrow') {
      const { x: worldX, y: worldY } = toWorld(e);

      const original = activeDrag.itemsBefore?.find((item: any) => item.id === activeDrag.itemId);
      const excluded = original?.data?.[activeDrag.anchor === 'start' ? 'endId' : 'startId'];
      const target = findLineAttachmentTarget(e, boardRef.current, latest.current.itemById, excluded);
      const targetItem = target && !target.blocked ? target.item : null;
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

      try {
        if (boardRef.current?.hasPointerCapture(activeDrag.pointerId)) {
          boardRef.current.releasePointerCapture(activeDrag.pointerId);
        }
      } catch {
        // Ignore stale pointer ids after the browser has already released capture.
      }
    }

    if (activeDrag?.type === 'move_arrow') {
      try {
        if (boardRef.current?.hasPointerCapture(activeDrag.pointerId)) {
          boardRef.current.releasePointerCapture(activeDrag.pointerId);
        }
      } catch {
        // Ignore stale pointer ids after the browser has already released capture.
      }
    }

    if (activeDrag?.type === 'drawing') {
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
  }, [flushPendingMove, processPointerMove, isPointerOverElement, toWorld, findItemAt, clearTodoDropIndicator, setItems, setAllItems, setSelectedItemIds, setNestedSelection, setSelectionBox, setCursorMode, setEditingItemId, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setUnsortedItemDropPreview, setDropTargetColumnId, setDrawingMode, onDragEnd, boardRef, liveLinkRef, liveStrokeRef, dragStateRef, finishInteraction, clearTouchCandidate, clearLiveDrawingStroke, cancelLiveDrawingStroke, commentScopeChangeBlock, notifyTaskMoveBlocked]);

  const handlePointerCancel = useCallback((event?: any) => {
    const touchCandidate: any = touchCandidateRef.current;
    if (touchCandidate && (event?.pointerId === undefined || touchCandidate.pointerId === event.pointerId)) {
      clearTouchCandidate(touchCandidate.pointerId);
    }
    const activeDrag = dragStateRef.current;
    if (!activeDrag) return;
    if (event?.pointerId !== undefined && activeDrag.pointerId !== undefined && event.pointerId !== activeDrag.pointerId) return;
    if (activeDrag.interactionToken != null && activeDrag.restoreInteractionItems
        && (activeDrag.boardIdentity !== latest.current.boardIdentity || !latest.current.canInteract
          || !hasCurrentInteractionScope(latest.current, activeDrag, activeDrag.type !== 'pan'))) {
      activeDrag.restoreInteractionItems(activeDrag.boardKey, activeDrag.interactionToken);
    }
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
    if (activeDrag.boardIdentity === latest.current.boardIdentity) {
      if (activeDrag.allItemsBefore) {
        const restore = (current: any) => {
          if (latest.current.boardIdentity !== activeDrag.boardIdentity) return current;
          return restoreCancelledInteraction(current, {
            ...activeDrag,
            itemsBefore: activeDrag.allItemsBefore
          });
        };
        const canUseWritePath = activeDrag.boardIdentity === latest.current.boardIdentity
          && hasCurrentInteractionScope(latest.current, activeDrag, activeDrag.type !== 'pan');
        if (canUseWritePath || activeDrag.interactionToken == null) setAllItems(restore);
      } else if (activeDrag.itemsBefore) {
        if (activeDrag.boardIdentity === latest.current.boardIdentity
            && hasCurrentInteractionScope(latest.current, activeDrag, activeDrag.type !== 'pan')) {
          setItems((current: any) => restoreCancelledInteraction(current, activeDrag));
        }
      }
      if (activeDrag.selectedBefore) setSelectedItemIds(activeDrag.selectedBefore);
      setNestedSelection?.(activeDrag.nestedSelectionBefore || null);
      if (activeDrag.drawingHistoryBefore) latest.current.restoreDrawingHistory?.(activeDrag.drawingHistoryBefore);
      else if (Object.prototype.hasOwnProperty.call(activeDrag, 'drawingBefore')) setDrawingMode(() => activeDrag.drawingBefore);
      if (activeDrag.type === 'pan') setTransform(activeDrag.transformBefore, 'preserve', { pan: true });
    }
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    pendingMoveRef.current = null;
    if (activeDrag.pointerId !== undefined) {
      try {
        if (boardRef.current?.hasPointerCapture(activeDrag.pointerId)) boardRef.current.releasePointerCapture(activeDrag.pointerId);
      } catch { /* Pointer capture may already be released. */ }
    }
    if (activeDrag.type === 'drawing') cancelLiveDrawingStroke();
    else clearLiveDrawingStroke();
    if (liveLinkRef.current) liveLinkRef.current.setAttribute('d', '');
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
      if (dragStateRef.current?.spacePan) handlePointerCancel();
      const candidate: any = touchCandidateRef.current;
      if (candidate) {
        const wasActive = candidate.activated;
        clearTouchCandidate(candidate.pointerId);
        if (wasActive) handlePointerCancel({ pointerId: candidate.pointerId });
      }
    };
    window.addEventListener('blur', handleWindowBlur);
    return () => window.removeEventListener('blur', handleWindowBlur);
  }, [dragStateRef, handlePointerCancel, clearTouchCandidate]);

  // The canvas ends most interactions when the pointer leaves it, but
  // window-tracked drags survive the crossing (that's the whole point).
  const handlePointerLeave = useCallback((e: any) => {
    if (!isWindowTracked()) handlePointerUp(e);
  }, [isWindowTracked, handlePointerUp]);

  useEffect(() => {
    const handleWindowPointerMove = (e: any) => { if (isWindowTracked()) handlePointerMove(e); };
    const handleWindowPointerUp = (e: any) => { if (isWindowTracked()) handlePointerUp(e); };
    const handleWindowPointerCancel = (event: any) => handlePointerCancel(event);
    const handlePageHide = (event: any) => handlePointerCancel(event);

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerCancel);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerCancel);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [isWindowTracked, handlePointerMove, handlePointerUp, handlePointerCancel]);

  useEffect(() => {
    const refreshPreviewAfterScroll = () => {
      const activeDrag = dragStateRef.current;
      const root = document.getElementById('unsorted-dropzone');
      if (activeDrag?.type !== 'drag' || !root) return;
      const canMoveDraggedToUnsorted = activeDrag.items.some((dragItem: any) => {
        const item = latest.current.itemById.get(dragItem.id);
        return item && item.type !== 'arrow' && !item.data?.locked
          && [SECTION_CANVAS, SECTION_UNSORTED].includes(itemSection(item));
      });
      if (!canMoveDraggedToUnsorted) return;
      const rect = root.getBoundingClientRect();
      const { pointerClientX: clientX, pointerClientY: clientY } = activeDrag;
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return;
      const position = getUnsortedDropPosition(root, clientY, new Set<any>(activeDrag.items.map((item: any) => item.id)));
      if (!position) return;
      setUnsortedItemDropPreview?.(position.empty
        ? { empty: true }
        : { empty: false, lineTop: position.lineTop, lineLeft: position.lineLeft, lineWidth: position.lineWidth });
    };
    window.addEventListener('scroll', refreshPreviewAfterScroll, true);
    return () => window.removeEventListener('scroll', refreshPreviewAfterScroll, true);
  }, [dragStateRef, setUnsortedItemDropPreview]);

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

  return {
    drawingToolbarHidden,
    toWorld,
    getItemSize,
    findItemAt,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    cancelCurrentDrawingPath,
    handlePointerLeave,
    handleSpacePanPointerDown,
    isSpacePressed,
    suppressSpacePanClick,
    suppressSpacePanDoubleClick,
    handleItemPointerDown,
    handleUnsortedItemPointerDown,
    handleCardPointerDown,
    handleResizePointerDown,
    handleLinkPointerDown,
    handleArrowCurvePointerDown,
    handleArrowAnchorPointerDown,
    handleArrowMovePointerDown
  };
}
