import DrawingEraser from './DrawingEraser';
import CanvasScrollbars from './CanvasScrollbars';
import DrawingSelection from './DrawingSelection';
import  { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import BoardItem from './BoardItem';
import DrawingStroke from './DrawingStroke';
import { ItemPresentationRegistryContext } from '../features/items/ItemPresentationActionsContext';
import { getArrowBounds, buildArrowEndpointIndex } from '../features/canvas/canvasBounds';
import { useColumnLineGeometry } from '../features/canvas/useColumnLineGeometry';
import { getItemDimensions as getSavedItemDimensions } from '../../shared/domain/itemGeometry';
import { EMPTY_CONTENT_COUNTS } from '../../shared/domain/contentCounts';
import { getPresentationFocusSourceId, getPresentationHiddenItemIds } from '../features/presentation/presentationVisibility';
import { useInterfaceScale } from '../hooks/useInterfaceSize';
import { getDragMotionMode, useDragVisualMotion } from '../features/canvas/useDragVisualMotion';
import { useLinkLabelContext } from '../features/labels/LabelContext';
import { createColumnSearchMatcher } from '../features/labels/labelSearch';
import { isLineType } from '../tools/cardCapabilities';

const PresentationFocusLayer = lazy(() => import('../features/presentation/PresentationFocusLayer'));
const PRESENTATION_FOCUS_TRANSFORM = Object.freeze({ x: 0, y: 0, scale: 1 });

// Stable empty map so non-arrow items get an unchanging lookup prop and
// their React.memo comparison holds during drags.
const EMPTY_ITEM_MAP = new Map<any, any>();

const arrowIntersectsRect = (arrow: any, itemById: any, rect: any, gridSize: any, getItemDimensions: any) => {
  const bounds = getArrowBounds(arrow, itemById, gridSize, getItemDimensions);
  if (!bounds) return false;
  return !(bounds.minX > rect.maxX || bounds.maxX < rect.minX || bounds.minY > rect.maxY || bounds.maxY < rect.minY);
};

// The pannable/zoomable board surface: grid background, the item layer (with
// off-screen items culled), and the overlay layer (marquee box, live link
// line, in-progress drawing strokes).
export default function BoardCanvas({
  boardRef,
  transform,
  items,
  presentationItems = null,
  previewItems = null,
  itemPresentationScope,
  taskAssignmentCopySource = null,
  columnLineCache = null,
  use24HourTime = false,
  tableLocale,
  currencyDefault = 'USD',
  titleTodoLists = true,
  deleteCompletedTasks = true,
  doubleClickNotes = true,
  dragEffects3d = true,
  gridSize,
  gridStyle,
  boardBackgroundColor,
  cursorMode,
  selectedIdSet,
  nestedSelection,
  columnDisplay,
  editingItemId,
  dropTargetColumnId,
  dropTargetColumnIndex,
  draggedColumnCard,
  draggedTodoTask,
  dropTargetBoardItemId = null,
  isOverBoardDropTarget = false,
  draggedIds,
  dragPointerType = null,
  dragMovementX = 0,
  dragMovementY = 0,
  drawingMode,
  ownerPreviewDrawing = false,
  ownerPreviewReply = null,
  ownerPreviewEdit = null,
  ownerPreviewReaction = null,
  previewDrawingVisible = false,
  previewDrawingStrokes = [],
  onPreviewDrawPointerDown,
  onPreviewDrawPointerMove,
  onPreviewDrawPointerUp,
  onPreviewDrawPointerCancel,
  onEraseDrawingStrokes,
  adapt,
  theme,
  childCounts,
  selectionBox,
  liveLinkRef,
  liveStrokeRef,
  onWheel,
  documentSize = null,
  documentOrigin,
  onPanBy,
  onPointerDown,
  onPointerDownCapture,
  onClickCapture,
  onDoubleClickCapture,
  onPointerMove,
  onPointerUp,
  onPointerLeave,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  onDoubleClick,
  onContextMenu,
  onItemPointerDown,
  onDeleteItem,
  onShowContextMenu,
  onShowCardContextMenu,
  setNestedSelection,
  setEditingItem,
  setDrawingMode,
  updateItemData,
  openBoard,
  onBoardReferenceGesture,
  onResizeStart,
  onLinkStart,
  onCardDragStart,
  onArrowCurveStart,
  onArrowAnchorStart,
  onArrowMoveStart,
  readOnly = false,
  getItemDimensions = getSavedItemDimensions,
  resizeContext,
  beginContentInteraction,
  endContentInteraction,
  reportItemSize,
  geometryVersion = 0,
  hasCurrentMeasurement = (item: any) => { void item; return true; },
  presence = {},
  liveDrawings = {},
  attachments = {},
  commentActions,
  attachmentBasePath = '',
  getFileDownloadUrl = undefined,
  showDownloadLinks = true,
  publicFileDetailNavigation = false,
  onOpenFilePreview,
  presentationActive = false,
  presentationSettings = ({} as {focusSelected?: boolean, hideComments?: boolean}),
  presentationFocusItem = null,
  onFocusPresentationItem,
  onClearPresentationFocus,
  onFinishPresentationFocusEdit
}: any) {
  const interfaceScale = useInterfaceScale();
  const { searchContext, labels, canvasSearchFormulaValues } = useLinkLabelContext();
  const isPreview = Array.isArray(previewItems);
  const sourceItems = isPreview ? previewItems : items;
  const searchLabelId = searchContext?.labelId;
  const searchQuery = searchContext?.query;
  const matchesColumnSearch = useMemo(() => isPreview ? () => false : createColumnSearchMatcher({
    labelId: searchLabelId,
    query: searchQuery
  }, {
    attachments,
    labels,
    formulaValuesByTableId: canvasSearchFormulaValues,
    tableLocale
  }), [attachments, canvasSearchFormulaValues, isPreview, labels, searchLabelId, searchQuery, tableLocale]);
  const expandedSearchColumns = useMemo(() => new Map<any, any>(
    !isPreview
      ? sourceItems.filter(matchesColumnSearch)
        .map((item: any) => [item.id, { ...item, data: { ...item.data, collapsed: false } }])
      : []
  ), [isPreview, matchesColumnSearch, sourceItems]);
  const getRenderItemDimensions = useCallback((item: any, fallbackSize: any) => {
    const dimensionsItem = expandedSearchColumns.get(item?.id) || item;
    return item?.connectionDimensions || getItemDimensions(dimensionsItem, fallbackSize);
  }, [expandedSearchColumns, getItemDimensions]);
  const canonicalPresentationItems = Array.isArray(presentationItems) ? presentationItems : sourceItems;
  const hiddenItemIds = useMemo(() => getPresentationHiddenItemIds(canonicalPresentationItems, !isPreview && presentationActive, presentationSettings), [canonicalPresentationItems, isPreview, presentationActive, presentationSettings]);
  const focusSourceId = getPresentationFocusSourceId(canonicalPresentationItems, !isPreview && presentationActive, presentationSettings, presentationFocusItem, hiddenItemIds);
  const focusKey = focusSourceId && presentationFocusItem?.item?.id
    ? `${presentationFocusItem.containerId || ''}\u0000${presentationFocusItem.item.id}`
    : null;
  const liveDrawingTargetItemIds = useMemo(() => new Set<any>(Object.values<any>(liveDrawings)
    .filter((draft: any) => draft.targetItemId && !draft.targetContainerId)
    .map((draft: any) => draft.targetItemId)), [liveDrawings]);
  const liveDrawingTargetCardKeys = useMemo(() => new Set<any>(Object.values<any>(liveDrawings)
    .filter((draft: any) => draft.targetItemId && draft.targetContainerId)
    .map((draft: any) => `${draft.targetContainerId}\u0000${draft.targetItemId}`)), [liveDrawings]);
  const visibleItems = useMemo(() => sourceItems.filter((item: any) => !hiddenItemIds.has(item.id)
    && item.id !== focusSourceId && (isPreview || !liveDrawingTargetItemIds.has(item.id))),
  [focusSourceId, hiddenItemIds, isPreview, liveDrawingTargetItemIds, sourceItems]);
  // Lock Position also lowers an item in the visual stack. Keep this derived
  // from the saved lock flag so unlocking restores the original order without
  // changing board data or creating a history entry. Preserve saved order
  // within both groups.
  const renderedItems = useMemo(() => visibleItems
    .map((item: any, index: any) => ({ item, index }))
    .sort((a: any, b: any) => Number(a.item.data?.locked !== true) - Number(b.item.data?.locked !== true) || a.index - b.index)
    .map((entry: any) => entry.item), [visibleItems]);
  // Zoom needs a non-passive wheel listener (preventDefault), so it's attached
  // manually here, where the board element is guaranteed to be mounted,
  // instead of through React's onWheel.
  useEffect(() => {
    const boardEl = boardRef.current;
    if (!boardEl) return;
    const wheelHandler = isPreview ? (event: any) => event.preventDefault() : onWheel;
    const preventMiddleScroll = (e: any) => {
      if (e.button === 1) e.preventDefault();
    };
    // On Linux the middle button pastes the primary selection when it is
    // released, so mouseup and auxclick need the same guard as mousedown.
    boardEl.addEventListener('mousedown', preventMiddleScroll);
    boardEl.addEventListener('mouseup', preventMiddleScroll);
    boardEl.addEventListener('auxclick', preventMiddleScroll);
    boardEl.addEventListener('wheel', wheelHandler, { passive: false });
    return () => {
      boardEl.removeEventListener('mousedown', preventMiddleScroll);
      boardEl.removeEventListener('mouseup', preventMiddleScroll);
      boardEl.removeEventListener('auxclick', preventMiddleScroll);
      boardEl.removeEventListener('wheel', wheelHandler);
    };
  }, [boardRef, isPreview, onWheel]);

  // --- VIEWPORT CULLING ---
  const [viewport, setViewport] = useState<any>(null);

  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const update = () => setViewport({ w: el.clientWidth, h: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [boardRef]);

  // Visible world rect padded by half a viewport on each side, so items pop in
  // before they scroll into view.
  const cullRect = useMemo(() => {
    if (!viewport) return null;
    const worldW = viewport.w / transform.scale;
    const worldH = viewport.h / transform.scale;
    const left = -transform.x / transform.scale;
    const top = -transform.y / transform.scale;
    const marginX = worldW / 2;
    const marginY = worldH / 2;
    return {
      minX: left - marginX,
      minY: top - marginY,
      maxX: left + worldW + marginX,
      maxY: top + worldH + marginY
    };
  }, [viewport, transform]);

  // Arrows resolve both endpoints on every render. Index once so that work is
  // O(items + arrows), rather than scanning every item for every arrow.
  // Keep the canonical index for arrows even when comments are hidden from the
  // presentation render. Their endpoint data remains valid and unchanged.
  const previewTransform = useMemo(() => {
    if (!isPreview || !viewport || visibleItems.length === 0) return transform;
    const bounds = visibleItems.reduce((result: any, item: any) => {
      const { width, height } = getRenderItemDimensions(item, gridSize * 5);
      result.left = Math.min(result.left, item.x);
      result.top = Math.min(result.top, item.y);
      result.right = Math.max(result.right, item.x + width);
      result.bottom = Math.max(result.bottom, item.y + height);
      return result;
    }, { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
    const contentWidth = Math.max(1, bounds.right - bounds.left);
    const contentHeight = Math.max(1, bounds.bottom - bounds.top);
    // Keep clear space for the chooser at the lower right. The transform is
    // local to this preview and never changes the saved board viewport.
    const chooserSpace = viewport.w >= 560 ? 280 : 0;
    const areaWidth = Math.max(160, viewport.w - chooserSpace - 48);
    const areaHeight = Math.max(160, viewport.h - 64);
    const scale = Math.min(interfaceScale, areaWidth / contentWidth, areaHeight / contentHeight);
    return {
      scale,
      x: (areaWidth - contentWidth * scale) / 2 - bounds.left * scale,
      y: (areaHeight - contentHeight * scale) / 2 - bounds.top * scale
    };
  }, [getRenderItemDimensions, gridSize, interfaceScale, isPreview, transform, viewport, visibleItems]);
  const activeTransform = isPreview ? previewTransform : transform;
  const localColumnLineCache = useMemo(() => ({ scope: itemPresentationScope, entries: new Map<any, any>() }), [itemPresentationScope]).entries;
  const activeColumnLineCache = columnLineCache || localColumnLineCache;
  const columnLineGeometry = useColumnLineGeometry(boardRef, sourceItems, activeTransform, activeColumnLineCache, interfaceScale);
  const isColumnCollapsed = useCallback((column: any) => !expandedSearchColumns.has(column.id)
    && (columnDisplay?.getCollapsed?.(column) ?? column.data?.collapsed === true), [columnDisplay, expandedSearchColumns]);
  const itemById = useMemo(() => buildArrowEndpointIndex(sourceItems, columnLineGeometry, getRenderItemDimensions,
    { isColumnCollapsed, hideUnmeasured: !isPreview }),
  [sourceItems, columnLineGeometry, getRenderItemDimensions, isColumnCollapsed, isPreview]);
  const dragVisualRef = useRef(null);
  const dragPortalRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!draggedIds || !dragPortalRef.current) return;

    const updateOrigin = () => {
      const rect = boardRef?.current?.getBoundingClientRect();
      if (!rect || !dragPortalRef.current) return;
      dragPortalRef.current.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
    };

    updateOrigin();
    window.addEventListener('resize', updateOrigin);
    const observer = boardRef?.current ? new ResizeObserver(updateOrigin) : null;
    if (observer && boardRef?.current) observer.observe(boardRef.current);

    return () => {
      window.removeEventListener('resize', updateOrigin);
      observer?.disconnect();
    };
  }, [boardRef, draggedIds]);
  const draggedVisibleItems = useMemo(() => !isPreview && draggedIds
    ? renderedItems.filter((item: any) => draggedIds.has(item.id))
    : [], [draggedIds, isPreview, renderedItems]);
  const dragMotionMode = getDragMotionMode(draggedVisibleItems, dragEffects3d);
  const dragAnchorDimensions = draggedVisibleItems.length === 1
    ? getRenderItemDimensions(draggedVisibleItems[0], gridSize * 5)
    : null;
  const dragWidth = Number.isFinite(dragAnchorDimensions?.width) && dragAnchorDimensions.width > 0
    ? dragAnchorDimensions.width
    : 0;
  const dragHeight = Number.isFinite(dragAnchorDimensions?.height) && dragAnchorDimensions.height > 0
    ? dragAnchorDimensions.height
    : 0;
  const maxDragDimension = Math.max(dragWidth, dragHeight);
  // Item dimensions are in unscaled board units. The native size threshold
  // has no confirmed unit mapping, so this is an explicit local inference.
  useDragVisualMotion({
    elementRef: dragVisualRef,
    items: draggedVisibleItems,
    scale: activeTransform.scale,
    cameraX: activeTransform.x,
    cameraY: activeTransform.y,
    mode: dragMotionMode,
    maxDimension: maxDragDimension,
    movementX: dragMovementX,
    movementY: dragMovementY,
    isTouch: dragPointerType === 'touch'
  });

  // Keep the board grid aligned with whichever transform draws the items.
  const backgroundSize = gridSize * activeTransform.scale;
  const bgOffsetX = activeTransform.x - backgroundSize / 2;
  const bgOffsetY = activeTransform.y - backgroundSize / 2;
  const gridTile = backgroundSize > 0 ? backgroundSize : 1;
  const wrapGridOffset = (value: number) => ((value % gridTile) + gridTile) % gridTile;
  const gridShiftX = wrapGridOffset(bgOffsetX);
  const gridShiftY = wrapGridOffset(bgOffsetY);
  const gridBackgroundImage = useMemo(() => {
    const gridDotColor = 'var(--mila-grid-dot-color)';
    if (gridStyle === 'dots') {
      const dotSize = Math.max(0.9, 0.95 * activeTransform.scale);
      return `radial-gradient(circle, ${gridDotColor} ${dotSize}px, transparent ${dotSize}px)`;
    }
    if (gridStyle === 'lines') {
      return `
        linear-gradient(to right, ${gridDotColor} 1px, transparent 1px),
        linear-gradient(to bottom, ${gridDotColor} 1px, transparent 1px)
      `;
    }
    return 'none';
  }, [activeTransform.scale, gridStyle]);

  const getEditingCardId = (item: any) => {
    if (isPreview || !editingItemId || item.type !== 'column') return null;
    return (Array.isArray(item.data?.cards) ? item.data.cards : []).some((card: any) => card.id === editingItemId)
      ? editingItemId
      : null;
  };

  const renderItem = (item: any, focusOptions: Record<string, any> = {}) => (
    <BoardItem
      key={item.id}
      item={item}
      liveDrawingTargetCardKeys={liveDrawingTargetCardKeys}
      measurementItem={focusOptions.isPresentationFocus ? item : (expandedSearchColumns.get(item.id) || item)}
      itemPresentationScope={itemPresentationScope}
      taskAssignmentCopySource={taskAssignmentCopySource}
      use24HourTime={use24HourTime}
      tableLocale={tableLocale}
      currencyDefault={currencyDefault}
      titleTodoLists={titleTodoLists}
      deleteCompletedTasks={deleteCompletedTasks}
      doubleClickNotes={doubleClickNotes}
      dragEffects3d={dragEffects3d}
      draggedItemCount={draggedIds?.size || 0}
      dragMotionMode={dragMotionMode}
      isSelected={!isPreview && selectedIdSet.has(item.id)}
      isEditing={!isPreview && editingItemId === item.id}
      editingCardId={getEditingCardId(item)}
      draggedTodoTask={!isPreview && !focusOptions.isPresentationFocus && draggedTodoTask?.containerId === item.id ? draggedTodoTask : null}
      draggedColumnCard={!isPreview && !focusOptions.isPresentationFocus && draggedColumnCard?.columnId === item.id ? draggedColumnCard : null}
      columnDropIndex={!isPreview && dropTargetColumnId === item.id ? dropTargetColumnIndex : null}
      isDropTarget={!isPreview && !focusOptions.isPresentationFocus && (dropTargetColumnId === item.id || dropTargetBoardItemId === item.id)}
      dropTargetBoardItemId={!isPreview && !focusOptions.isPresentationFocus ? dropTargetBoardItemId : null}
      isBeingDragged={!isPreview && !focusOptions.isPresentationFocus && draggedIds ? draggedIds.has(item.id) : false}
      isOverValidDropTarget={!isPreview && !focusOptions.isPresentationFocus && Boolean(dropTargetColumnId || isOverBoardDropTarget)}
      isOverBoardDropTarget={!isPreview && !focusOptions.isPresentationFocus && Boolean(isOverBoardDropTarget)}
      isDrawingActive={!isPreview && !focusOptions.isPresentationFocus && Boolean(drawingMode)}
      drawingItemId={!isPreview && !focusOptions.isPresentationFocus ? drawingMode?.itemId ?? null : null}
      drawingMode={isPreview || focusOptions.isPresentationFocus ? null : drawingMode}
      theme={theme}
      childCount={childCounts[item.id] || EMPTY_CONTENT_COUNTS}
      childCounts={childCounts}
      boardRef={boardRef}
      transform={focusOptions.isPresentationFocus ? PRESENTATION_FOCUS_TRANSFORM : activeTransform}
      resizeContext={resizeContext}
      interfaceScale={interfaceScale}
      beginContentInteraction={beginContentInteraction}
      endContentInteraction={endContentInteraction}
      geometryVersion={isLineType(item.type) ? geometryVersion : 0}
      getItemDimensions={getRenderItemDimensions}
      reportItemSize={reportItemSize}
      attachments={attachments}
      commentActions={commentActions}
      ownerPreviewReply={ownerPreviewReply}
      ownerPreviewEdit={ownerPreviewEdit}
      ownerPreviewReaction={ownerPreviewReaction}
      attachmentBasePath={attachmentBasePath}
      getFileDownloadUrl={getFileDownloadUrl}
      showDownloadLinks={showDownloadLinks}
      publicFileDetailNavigation={publicFileDetailNavigation}
      onOpenFilePreview={onOpenFilePreview}
      isPreview={isPreview}
      presentationActive={!isPreview && presentationActive}
      presentationFocusEnabled={!isPreview && !focusOptions.isPresentationFocus && presentationActive && presentationSettings?.focusSelected !== false}
      presentationHideComments={!isPreview && presentationActive && presentationSettings?.hideComments === true}
      onFocusPresentationItem={onFocusPresentationItem}
      presentationContainerId={focusOptions.containerId ?? null}
      isPresentationFocus={focusOptions.isPresentationFocus === true}
      focusNestedCardId={focusOptions.focusNestedCardId ?? null}
      presentationUnsorted={focusOptions.presentationUnsorted === true}
      onShowCardContextMenu={onShowCardContextMenu}
      setNestedSelection={setNestedSelection}
      nestedSelection={nestedSelection}
      columnDisplay={columnDisplay}
      itemById={isLineType(item.type) ? itemById : EMPTY_ITEM_MAP}
      onItemPointerDown={isPreview || focusOptions.isPresentationFocus ? undefined : onItemPointerDown}
      onDeleteItem={isPreview || focusOptions.isPresentationFocus ? undefined : onDeleteItem}
      onShowContextMenu={isPreview || focusOptions.isPresentationFocus ? undefined : onShowContextMenu}
      setEditingItem={setEditingItem}
      setDrawingMode={setDrawingMode}
      updateItemData={updateItemData}
      openBoard={openBoard}
      onBoardReferenceGesture={onBoardReferenceGesture}
      onResizeStart={focusOptions.isPresentationFocus ? undefined : onResizeStart}
      onLinkStart={focusOptions.isPresentationFocus ? undefined : onLinkStart}
      onCardDragStart={focusOptions.isPresentationFocus ? undefined : onCardDragStart}
      onArrowCurveStart={focusOptions.isPresentationFocus ? undefined : onArrowCurveStart}
      onArrowAnchorStart={focusOptions.isPresentationFocus ? undefined : onArrowAnchorStart}
      onArrowMoveStart={focusOptions.isPresentationFocus ? undefined : onArrowMoveStart}
      readOnly={readOnly}
    />
  );

  // The validated focus target is resolved from canonical items. This also
  // covers Unsorted items, which are not part of the canvas item list.
  const focusDescriptor = focusSourceId ? presentationFocusItem : null;
  let focusItem = focusDescriptor?.item || null;
  let focusOptions: Record<string, any> = {};
  let focusDimensions = focusItem ? getRenderItemDimensions(focusItem, gridSize * 5) : null;
  if (focusDescriptor?.containerId) {
    const focusContainer = canonicalPresentationItems.find((item: any) => item.id === focusDescriptor.containerId && item.type === 'column') || null;
    const nestedCard = focusContainer?.data?.cards?.find((card: any) => card.id === focusItem.id) || null;
    if (!nestedCard || nestedCard.type === 'comment' && hiddenItemIds.has(nestedCard.id)) {
      focusItem = null;
      focusDimensions = null;
    } else {
      const containerDimensions = getRenderItemDimensions(focusContainer, gridSize * 5);
      const nestedWidth = Math.max(1, containerDimensions.width - 16);
      const nestedData = { ...(nestedCard.data || {}), width: nestedWidth };
      if (nestedCard.type === 'comment' && nestedData.collapsed === true) nestedData.collapsed = false;
      focusItem = { ...nestedCard, x: 0, y: 0, data: nestedData };
      focusOptions = {
        parentItem: {
          ...focusContainer,
          x: 0,
          y: 0,
          data: { ...(focusContainer.data || {}), height: focusDimensions.height }
        },
        focusNestedCardId: nestedCard.id,
        containerId: focusContainer.id,
        presentationUnsorted: focusContainer.section === 'unsorted' || focusItem.section === 'unsorted'
      };
      focusDimensions = { ...focusDimensions, width: containerDimensions.width };
    }
  } else if (focusItem?.type === 'comment' && focusItem.data?.collapsed === true) {
    focusItem = { ...focusItem, data: { ...focusItem.data, collapsed: false } };
    focusDimensions = getRenderItemDimensions(focusItem, gridSize * 5);
  }
  const focusLoadingOverlay = focusKey ? (
    <div className="fixed inset-0 z-focus flex items-center justify-center bg-black/[0.56]" role="status" aria-live="polite" aria-busy="true">
      <span className="rounded bg-black/60 px-3 py-2 text-sm text-white">Opening focused item…</span>
    </div>
  ) : null;
  const focusRenderItem = focusKey && focusItem && focusDimensions ? (
    <Suspense fallback={focusLoadingOverlay}>
      <PresentationFocusLayer
        item={focusItem}
        dimensions={focusDimensions}
        restoreFocusTarget={{ itemId: focusDescriptor.item.id, containerId: focusDescriptor.containerId || null }}
        onClose={onClearPresentationFocus}
        onFinishEditing={onFinishPresentationFocusEdit}
        renderItem={() => renderItem(focusOptions.parentItem || focusItem, {
          isPresentationFocus: true,
          focusNestedCardId: focusOptions.focusNestedCardId,
          containerId: focusOptions.containerId,
          presentationUnsorted: focusOptions.presentationUnsorted
        })}
      />
    </Suspense>
  ) : null;

  return (
    <div
      ref={boardRef}
      data-board-surface
      data-geometry-version={geometryVersion}
      tabIndex={-1}
      className="flex-1 relative overflow-hidden outline-none"
      style={{ cursor: drawingMode ? drawingMode.tool === 'select' ? 'default' : 'crosshair' : cursorMode, backgroundColor: boardBackgroundColor }}
      onPointerDown={isPreview || focusKey || ownerPreviewDrawing ? undefined : onPointerDown}
      onPointerDownCapture={isPreview || focusKey ? undefined : ownerPreviewDrawing ? onPreviewDrawPointerDown : onPointerDownCapture}
      onClickCapture={isPreview || focusKey ? undefined : onClickCapture}
      onDoubleClickCapture={isPreview || focusKey ? undefined : onDoubleClickCapture}
      onPointerMove={isPreview || focusKey ? undefined : ownerPreviewDrawing ? onPreviewDrawPointerMove : onPointerMove}
      onPointerUp={isPreview || focusKey ? undefined : ownerPreviewDrawing ? onPreviewDrawPointerUp : onPointerUp}
      onPointerCancel={isPreview || focusKey ? undefined : ownerPreviewDrawing ? onPreviewDrawPointerCancel : undefined}
      onPointerLeave={isPreview || focusKey ? undefined : ownerPreviewDrawing ? onPreviewDrawPointerUp : (onPointerLeave || onPointerUp)}
      onDragEnter={isPreview || focusKey ? undefined : onDragEnter}
      onDragOver={isPreview || focusKey ? undefined : onDragOver}
      onDragLeave={isPreview || focusKey ? undefined : onDragLeave}
      onDrop={isPreview || focusKey ? undefined : onDrop}
      onDoubleClick={isPreview || focusKey ? undefined : onDoubleClick}
      onContextMenu={isPreview || focusKey ? undefined : onContextMenu}
    >
      {/* Infinite Grid Background. The tile pattern stays fixed inside an
          oversized layer. Only a transform moves it, so the grid shifts by
          sub-pixel amounts like the cards do. */}
      <div
        className="absolute inset-0 overflow-hidden pointer-events-none"
        inert={focusKey ? true : undefined}
      >
        <div
          className="absolute will-change-transform"
          style={{
            left: -gridTile,
            top: -gridTile,
            width: `calc(100% + ${gridTile}px)`,
            height: `calc(100% + ${gridTile}px)`,
            backgroundImage: gridBackgroundImage,
            backgroundSize: `${backgroundSize}px ${backgroundSize}px`,
            transform: `translate(${gridShiftX}px, ${gridShiftY}px)`
          }}
        />
      </div>
      {/* Transform Container - Base Board Items Layer */}
      <div
        className="mila-world-content absolute top-0 left-0 transform-origin-top-left"
        inert={focusKey ? true : undefined}
        style={{ transform: `translate(${activeTransform.x}px, ${activeTransform.y}px) scale(${activeTransform.scale})` }}
      >
      {renderedItems.map((item: any) => {
          // Actively dragged items render in the elevated drag layer below
          if (!isPreview && draggedIds?.has(item.id)) return null;

          // Cull items fully outside the padded viewport. Arrows stay: their
          // extent depends on their endpoints, not their own x/y. The item
          // being edited stays so its focused input never unmounts.
          if (!isPreview && cullRect && !isLineType(item.type) && item.id !== editingItemId && !getEditingCardId(item)) {
            const shouldKeepUntilMeasured = !hasCurrentMeasurement(item);
            const { width: w, height: h } = getRenderItemDimensions(item, gridSize * 5);
            if (!shouldKeepUntilMeasured && (item.x > cullRect.maxX || item.x + w < cullRect.minX || item.y > cullRect.maxY || item.y + h < cullRect.minY)) {
              return null;
            }
          }
          if (!isPreview && cullRect && isLineType(item.type) && !arrowIntersectsRect(item, itemById, cullRect, gridSize, getRenderItemDimensions)) return null;

          const rendered = renderItem(item);
          return isPreview ? <ItemPresentationRegistryContext.Provider key={item.id} value={null}>{rendered}</ItemPresentationRegistryContext.Provider> : rendered;
        })}
      {!isPreview && Object.entries<any>(presence).flatMap(([userId, state]) => (Array.isArray(state?.selection) ? state.selection : []).map((id: any) => {
          if (hiddenItemIds.has(id)) return null;
          const item = itemById.get(id);
          if (!item) return null;
          const { width, height } = getRenderItemDimensions(item, gridSize * 5);
          return <div key={`${userId}-${id}`} className="pointer-events-none absolute rounded border-2 border-accent/70" style={{ left: item.x - 3, top: item.y - 3, width: width + 6, height: height + 6 }} />;
        }))}
      </div>
      {!isPreview && <div inert={focusKey ? true : undefined}>
        {Object.entries<any>(presence).map(([userId, state]) => state?.cursor && (
          <div key={userId} className="pointer-events-none absolute z-sticky" style={{ left: transform.x + state.cursor.x * transform.scale, top: transform.y + state.cursor.y * transform.scale }}>
            <div className="h-3 w-3 rotate-[-20deg] border-l-2 border-t-2 border-accent" />
            <span className="ml-2 rounded bg-accent px-1.5 py-0.5 text-ui-2xs text-white shadow">{state.name || userId.slice(0, 8)}</span>
          </div>
        ))}
      </div>}

      {/* Transform Container - Drag Layer. Portaled to document.body at the
          canvas origin so dragged cards float cleanly above TopBar,
          BoardHeader, Sidebar, Trash, and Unsorted without clipping. */}
      {!isPreview && draggedIds && typeof document !== 'undefined' && createPortal(
          <div
            ref={dragPortalRef}
            className="pointer-events-none fixed left-0 top-0 z-drag"
          >
            <div
              ref={dragVisualRef}
              className="mila-world-content absolute top-0 left-0 transform-origin-top-left"
              inert={focusKey ? true : undefined}
              style={{ transform: `translate(${activeTransform.x}px, ${activeTransform.y}px) scale(${activeTransform.scale})` }}
            >
              {renderedItems.filter((item: any) => draggedIds.has(item.id)).map(renderItem)}
            </div>
          </div>,
          document.body
        )}

      {!isPreview && !focusKey && documentSize && onPanBy && viewport && (renderedItems.length > 0 || Math.abs(transform.x) > 1 || Math.abs(transform.y) > 1) && (
        <CanvasScrollbars
          transform={transform}
          documentSize={documentSize}
          documentOrigin={documentOrigin}
          viewportSize={{ width: viewport.w, height: viewport.h }}
          interfaceScale={interfaceScale}
          onPanBy={onPanBy}
        />
      )}

      {/* Focus Mode Washout Overlay - Sits directly over the board items */}
      {!isPreview && drawingMode && (
        <div inert={focusKey ? true : undefined} className="mila-drawing-washout absolute inset-0 pointer-events-none z-overlay" />
      )}

      {/* Transform Container - UI Elements & Active Drawing Strokes Layer */}
      <div
        className="mila-world-content absolute top-0 left-0 transform-origin-top-left pointer-events-none z-float"
        inert={focusKey ? true : undefined}
        style={{ transform: `translate(${activeTransform.x}px, ${activeTransform.y}px) scale(${activeTransform.scale})` }}
      >
        {previewDrawingVisible && previewDrawingStrokes.length > 0 && (
          <svg className="absolute top-0 left-0 overflow-visible pointer-events-none z-float">
            {previewDrawingStrokes.map((stroke: any) => <DrawingStroke key={stroke.id} stroke={stroke} color={stroke.color || '#334155'} />)}
          </svg>
        )}
        {!isPreview && Object.values<any>(liveDrawings).flatMap((draft: any) => (draft.paths || []).map((path: any) => (
          <svg key={`live-drawing-${draft.connectionId}-${draft.sessionId}-${path.id}`} className="absolute top-0 left-0 overflow-visible pointer-events-none z-panel">
            <DrawingStroke stroke={path} color={adapt(path.color || '#334155')} />
          </svg>
        )))}
        {/* Marquee Selection Box */}
        {!isPreview && selectionBox && (
          <div
            className="absolute border border-neutral-400/60 bg-neutral-400/10 pointer-events-none z-float"
            style={{
              left: Math.min(selectionBox.startX, selectionBox.endX),
              top: Math.min(selectionBox.startY, selectionBox.endY),
              width: Math.abs(selectionBox.endX - selectionBox.startX),
              height: Math.abs(selectionBox.endY - selectionBox.startY),
            }}
          />
        )}

        {/* Live Hover Link Line */}
        <svg className="absolute top-0 left-0 overflow-visible pointer-events-none z-float">
          <defs>
            <marker id="live-link-arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill="var(--mila-n-400)" />
            </marker>
          </defs>
          <path
            ref={liveLinkRef}
            d=""
            fill="none"
            stroke="var(--mila-n-400)"
            strokeWidth="2"
            markerEnd="url(#live-link-arrowhead)"
            className="pointer-events-none"
          />
        </svg>

        {/* Drawing Mode Stroke Renderer */}
        {!isPreview && drawingMode && drawingMode.tool === 'pen' && (
          <svg className="absolute top-0 left-0 overflow-visible pointer-events-none z-float">
            {drawingMode.strokes.map((s: any) => (
              <DrawingStroke
                key={s.id}
                stroke={s}
                color={adapt(s.color || '#334155')}
              />
            ))}
            <path
              ref={liveStrokeRef}
              d=""
            />
          </svg>
        )}
      </div>
      {!isPreview && drawingMode?.tool === 'eraser' && <DrawingEraser mode={drawingMode} onErase={onEraseDrawingStrokes} transform={activeTransform} adapt={adapt} />}
      {!isPreview && drawingMode?.tool === 'select' && <DrawingSelection mode={drawingMode} setMode={setDrawingMode} transform={activeTransform} adapt={adapt} />}
      {focusRenderItem || focusLoadingOverlay}
    </div>
  );
}
