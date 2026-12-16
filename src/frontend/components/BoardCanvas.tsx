import { CARDS_PER_BLOCK, useCanvasLayoutBlocks } from '../features/canvas/useCanvasLayoutBlocks';
import { MAX_OVERVIEW_CANVASES, useProgressiveCanvasCards, type CanvasCardRequest } from '../features/canvas/useProgressiveCanvasCards';
import { useOffscreenMeasurements } from '../features/canvas/useOffscreenMeasurements';
import { useCanvasTouchNavigation } from '../features/canvas/useCanvasTouchNavigation';
import DrawingEraser from './DrawingEraser';
import CanvasScrollbars from './CanvasScrollbars';
import DrawingSelection from './DrawingSelection';
import { lazy, memo, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { ViewportPositionContext, ViewportScaleContext } from '../features/canvas/canvasCardViewport';
import { MAX_CANVAS_ITEMS } from '../features/canvas/usePreventOverlap';
import CanvasOverviewPreviews, { type OverviewColors, type OverviewPreview, type OverviewPreviewControls, type OverviewViewport } from '../features/canvas/CanvasOverviewPreviews';
import { resolveOverviewPointerTarget } from '../features/canvas/overviewPointerTargets';
import { getOverviewAppearance } from '../features/canvas/overviewCardAppearance';
import { preloadNoteRichEditor } from '../features/notes/loadNoteRichEditor';

const PresentationFocusLayer = lazy(() => import('../features/presentation/PresentationFocusLayer'));
const PRESENTATION_FOCUS_TRANSFORM = Object.freeze({ x: 0, y: 0, scale: 1 });

// Stable empty map so non-arrow items get an unchanging lookup prop and
// their React.memo comparison holds during drags.
const EMPTY_ITEM_MAP = new Map<any, any>();
const EMPTY_IDS = new Set<string>();
const EMPTY_OPTIONS = Object.freeze({});
// At 20% zoom, standard 14 px card text is 2.8 px at default interface size.
const OVERVIEW_MAX_ZOOM = 0.2;
// Compact previews replace text when the 14 px preview font is at most 1 px.
const COMPACT_OVERVIEW_MAX_ZOOM = 1 / 14;
const OVERVIEW_TYPES = new Set(['note', 'todo', 'color']);
const MAX_WHOLE_RASTER_ITEMS = 8000;
const ZOOM_OUT_RASTER_RUN_LIMIT = 8;
const CONTAINED_BLOCK_STYLE: React.CSSProperties = {
  position: 'absolute', left: 0, top: 0, width: 0, height: 0,
  overflow: 'visible', contain: 'layout style'
};
const COMPOSITED_BLOCK_STYLE: React.CSSProperties = {
  ...CONTAINED_BLOCK_STYLE, willChange: 'opacity'
};
const FLAT_BLOCK_STYLE: React.CSSProperties = { display: 'contents' };

function createRasterPreviewReader(resolveDimensions: (item: any, fallbackSize?: number) => { width: number; height: number }) {
  const cache = new WeakMap<object, OverviewPreview>();
  return (item: any) => {
    let preview = cache.get(item);
    if (!preview) {
      const { width, height } = resolveDimensions(item);
      preview = { ...getOverviewAppearance(item), item, x: item.x, y: item.y, width, height };
      cache.set(item, preview);
    }
    return preview;
  };
}

function createRasterColorReader(theme: string) {
  let colors: OverviewColors | undefined;
  return (element: HTMLCanvasElement) => {
    if (colors) return colors;
    const style = getComputedStyle(element);
    const dark = theme === 'dark';
    colors = {
      background: style.getPropertyValue('--mila-card-bg').trim() || (dark ? 'black' : 'white'),
      foreground: style.getPropertyValue('--mila-card-text').trim() || (dark ? 'white' : 'black'),
      border: style.getPropertyValue('--mila-card-border').trim() || 'transparent',
      selection: style.getPropertyValue('--mila-selection-ring').trim() || 'blue',
    };
    return colors;
  };
}

function PositionedBoardItem(props: Record<string, any>) {
  const transform = useContext(ViewportPositionContext);
  const { resizeContext } = useContext(ViewportScaleContext);
  return <BoardItem {...props} transform={transform} resizeContext={resizeContext} />;
}

function ScaledBoardItem(props: Record<string, any>) {
  const { scale, resizeContext } = useContext(ViewportScaleContext);
  return <BoardItem {...props} transform={{ scale }} resizeContext={resizeContext} />;
}

const CanvasLayerItem = memo(function CanvasLayerItem({ item, measurementOnly, overview, compactOverview, rasterTarget, overviewEligible, renderItem }: {
  item: any;
  measurementOnly: boolean;
  overview: boolean;
  compactOverview: boolean;
  rasterTarget?: boolean;
  overviewEligible: boolean;
  renderItem: (item: any, options: Record<string, any>) => React.ReactElement;
}) {
  return renderItem(item, { measurementOnly, overview, compactOverview, rasterTarget, overviewEligible });
});

type CanvasLayerEntry = {
  item: any;
  overviewEligible: boolean;
  dragging: boolean;
  immediate: boolean;
  measurementOnly: boolean;
};

function getCompactRasterRuns(entries: CanvasLayerEntry[], blockIds: ReadonlyMap<string, number>, detailed: ReadonlySet<string>) {
  const blocks = new Map<number, CanvasLayerEntry[]>();
  for (const entry of entries) {
    if (entry.dragging) continue;
    const id = blockIds.get(entry.item.id);
    if (id === undefined) continue;
    const block = blocks.get(id);
    if (block) block.push(entry);
    else blocks.set(id, [entry]);
  }
  const eligible = (entry: CanvasLayerEntry) => entry.overviewEligible && !entry.immediate && !detailed.has(entry.item.id);
  const runs: CanvasLayerEntry[][] = [];
  let previousPure: CanvasLayerEntry[] | undefined;
  for (const block of blocks.values()) {
    if (block.every(eligible)) {
      if (previousPure) {
        for (const entry of block) previousPure.push(entry);
      } else {
        previousPure = [...block];
        runs.push(previousPure);
      }
      continue;
    }
    previousPure = undefined;
    let run: CanvasLayerEntry[] | undefined;
    for (const entry of block) {
      if (!eligible(entry)) {
        run = undefined;
      } else {
        if (!run) {
          run = [];
          runs.push(run);
        }
        run.push(entry);
      }
    }
  }
  return runs;
}

const CanvasItemLayer = memo(function CanvasItemLayer({ scope, entries, renderedItems, groupCards, containBlocks, viewportCards, overviewMode, overviewScale, overviewPanCell, isPreview, renderItem, raster }: {
  scope: unknown;
  entries: CanvasLayerEntry[];
  renderedItems: readonly { id: string; type: string; data?: { attachedComments?: readonly unknown[] } }[];
  groupCards: boolean;
  containBlocks: boolean;
  viewportCards: ReadonlySet<string>;
  overviewMode: CanvasCardRequest['mode'];
  overviewScale?: number;
  overviewPanCell?: string;
  isPreview: boolean;
  renderItem: Parameters<typeof CanvasLayerItem>[0]['renderItem'];
  raster: {
    viewport: OverviewViewport | null;
    theme: string;
    getPreview: (item: any) => OverviewPreview;
    selected: ReadonlySet<string>;
    controls: OverviewPreviewControls;
    interactive: boolean;
  };
}) {
  const { requests, progressive } = useMemo(() => {
    const visible: CanvasCardRequest[] = [];
    const padded: CanvasCardRequest[] = [];
    for (const { item, overviewEligible, immediate } of entries) {
      if (!overviewEligible) continue;
      const request: CanvasCardRequest = { id: item.id, mode: immediate ? 'full' : overviewMode, immediate };
      (viewportCards.has(item.id) ? visible : padded).push(request);
    }
    const requests = visible.concat(padded);
    return { requests, progressive: requests.length >= CARDS_PER_BLOCK };
  }, [entries, overviewMode, viewportCards]);
  const blockIds = useCanvasLayoutBlocks(scope, groupCards, renderedItems);
  const compositeFullBlocks = useMemo(() => {
    if (!containBlocks || !progressive || overviewMode !== 'full') return false;
    const ids = new Set<number>();
    for (const { item, dragging } of entries) {
      if (dragging) continue;
      const id = blockIds.get(item.id);
      if (id !== undefined) ids.add(id);
      // Count pending cards too so the style stays stable during restoration.
      if (ids.size > MAX_OVERVIEW_CANVASES) return false;
    }
    return true;
  }, [blockIds, containBlocks, entries, overviewMode, progressive]);
  const getRestoreRequests = useCallback(() => {
    const blocks = new Map<number | undefined, { requests: CanvasCardRequest[]; visible: boolean }>();
    for (const { item, overviewEligible, immediate } of entries) {
      if (!overviewEligible) continue;
      const blockId = blockIds.get(item.id);
      let block = blocks.get(blockId);
      if (!block) {
        block = { requests: [], visible: false };
        blocks.set(blockId, block);
      }
      block.requests.push({ id: item.id, mode: immediate ? 'full' : overviewMode, immediate });
      block.visible ||= viewportCards.has(item.id);
    }
    const visible: CanvasCardRequest[] = [];
    const padded: CanvasCardRequest[] = [];
    // Restore in stack order within blocks to avoid fragmenting the raster.
    for (const block of blocks.values()) {
      const target = block.visible ? visible : padded;
      for (const request of block.requests) target.push(request);
    }
    return visible.concat(padded);
  }, [blockIds, entries, overviewMode, viewportCards]);
  const tooManyRuns = useCallback((modes: ReadonlyMap<string, CanvasCardRequest['mode']>) => {
    let count = 0;
    let inRun = false;
    let block: number | undefined;
    let hasMountedInBlock = false;
    for (const { item, overviewEligible, dragging, immediate } of entries) {
      if (dragging) continue;
      const nextBlock = blockIds.get(item.id);
      if (nextBlock !== block) {
        if (hasMountedInBlock) inRun = false;
        block = nextBlock;
        hasMountedInBlock = false;
      }
      const raster = overviewEligible && !immediate && !modes.has(item.id);
      if (raster && !inRun && ++count > ZOOM_OUT_RASTER_RUN_LIMIT) return true;
      if (!raster) hasMountedInBlock = true;
      inRun = raster;
    }
    return false;
  }, [blockIds, entries]);
  const { modes: cardModes, rasterPreviews } = useProgressiveCanvasCards(scope, requests, progressive,
    overviewScale, overviewPanCell, overviewMode, getRestoreRequests, tooManyRuns);

  const compactRaster = progressive && overviewMode === 'compact' && groupCards;
  const hasRaster = rasterPreviews || compactRaster;
  const getColors = useMemo(() => hasRaster ? createRasterColorReader(raster.theme) : null,
    [hasRaster, raster.theme]);
  // The missing-to-compact transition does not change the visual plan.
  // Existing detailed cards split the raster until they become compact.
  const detailedIds = useMemo(() => {
    if (!compactRaster) return EMPTY_IDS;
    let ids: Set<string> | undefined;
    for (const { item, overviewEligible, immediate } of entries) {
      if (!overviewEligible || immediate) continue;
      const mode = cardModes.get(item.id);
      if (mode && mode !== 'compact') (ids ??= new Set()).add(item.id);
    }
    return ids ?? EMPTY_IDS;
  }, [cardModes, compactRaster, entries]);
  const rasterOnlyBoard = useMemo(() => renderedItems.length <= MAX_WHOLE_RASTER_ITEMS && renderedItems.every(item =>
    OVERVIEW_TYPES.has(item.type) && !item.data?.attachedComments?.length), [renderedItems]);
  const nearCompactScale = overviewScale !== undefined && overviewScale <= COMPACT_OVERVIEW_MAX_ZOOM * Math.SQRT2;
  const wholeRaster = hasRaster && nearCompactScale && groupCards && rasterOnlyBoard && entries.length > 0
    && entries.every(({ item, overviewEligible, immediate, dragging }) =>
      overviewEligible && !immediate && !dragging && (!cardModes.has(item.id)
        || (compactRaster && cardModes.get(item.id) === 'compact')));
  const wholePreviews = useMemo(() => wholeRaster ? renderedItems.map(raster.getPreview) : null,
    [wholeRaster, renderedItems, raster.getPreview]);
  const useCompactLayers = useMemo(() => {
    const viewport = raster.viewport;
    if (!compactRaster || wholeRaster || !viewport || !getColors) return null;
    const runs = getCompactRasterRuns(entries, blockIds, detailedIds);
    if (!runs.length || runs.length > MAX_OVERVIEW_CANVASES) return null;
    const pixelBudget = viewport.w * viewport.h * 3 / runs.length;
    // Leave gaps unclipped only when the raster owns the entire card layer.
    const clipGaps = runs.length !== 1 || runs[0].length !== entries.length;
    return new Map(runs.map(run => {
      const firstId = run[0].item.id;
      return [firstId, <CanvasOverviewPreviews key={`compact-${firstId}`} domTargets clipGaps={clipGaps}
        previews={run.map(({ item }) => raster.getPreview(item))}
        viewport={viewport} pixelBudget={pixelBudget} getColors={getColors}
        selected={raster.selected} controls={raster.controls} interactive={raster.interactive} />] as const;
    }));
  }, [blockIds, compactRaster, detailedIds, entries, getColors, raster, wholeRaster]);
  const showOverview = overviewMode !== 'full';
  const flatItems: React.ReactElement[] = [];
  type PreviewRun = { key: string; items: any[] };
  const blocks = new Map<number, (React.ReactElement | PreviewRun)[]>();
  let blockId: number | undefined;
  let members: (React.ReactElement | PreviewRun)[] | undefined;
  let run: PreviewRun | undefined;
  const canRaster = !wholeRaster && !useCompactLayers && rasterPreviews && raster.viewport;
  // The final previews can stay in their real card wrappers
  // instead of repainting a viewport-sized canvas for each full batch.
  let missingTailCards = 0;
  const previewTail = canRaster && overviewMode === 'full' && requests.length - cardModes.size <= CARDS_PER_BLOCK
    && !requests.some(({ id, immediate }) => !immediate && !cardModes.has(id) && ++missingTailCards > CARDS_PER_BLOCK);
  const renderCard = (item: any, mode: CanvasCardRequest['mode'], overviewEligible: boolean, immediate: boolean, measurementOnly: boolean, rasterTarget = false) => (
    <CanvasLayerItem key={item.id} item={item} measurementOnly={measurementOnly}
      overview={mode !== 'full'} compactOverview={mode === 'compact'} rasterTarget={rasterTarget}
      overviewEligible={mode !== 'full' || (overviewEligible && immediate && (showOverview || rasterPreviews))}
      renderItem={renderItem} />
  );

  for (const { item, overviewEligible, dragging, immediate, measurementOnly } of entries) {
    if (dragging) continue;
    const mountedMode = overviewEligible && !immediate ? cardModes.get(item.id) : 'full';
    const mode = mountedMode ?? (previewTail ? 'compact' : undefined);
    const id = blockIds.get(item.id);
    const staticLayer = useCompactLayers?.get(item.id);
    if (!mode && !staticLayer && (!canRaster || id === undefined)) continue;
    if (id !== blockId) {
      blockId = id;
      members = id === undefined ? undefined : blocks.get(id);
      if (id !== undefined && !members) {
        members = [];
        blocks.set(id, members);
      }
      run = undefined;
    }
    if (staticLayer) members?.push(staticLayer);
    if (!mode && !staticLayer && members) {
      if (!run) {
        run = { key: `previews-${item.id}`, items: [] };
        members.push(run);
      }
      run.items.push(item);
      continue;
    }
    if (!mode) continue;
    run = undefined;
    const rendered = renderCard(item, mode, overviewEligible, immediate, measurementOnly, Boolean((wholeRaster || useCompactLayers) && mode === 'compact'));
    if (members) members.push(rendered);
    else flatItems.push(isPreview
      ? <ItemPresentationRegistryContext.Provider key={item.id} value={null}>{rendered}</ItemPresentationRegistryContext.Provider>
      : rendered);
  }

  if (!groupCards) return flatItems;
  const blockStyle = !containBlocks ? FLAT_BLOCK_STYLE
    : (showOverview && progressive) || compositeFullBlocks ? COMPOSITED_BLOCK_STYLE : CONTAINED_BLOCK_STYLE;
  if (!canRaster || !getColors || previewTail) {
    const children = Array.from(blocks, ([id, items]) =>
      <div key={id} style={blockStyle}>{items as React.ReactElement[]}</div>);
    if (wholePreviews && raster.viewport && getColors) {
      children.unshift(
        <div key="whole-overview" style={containBlocks ? COMPOSITED_BLOCK_STYLE : FLAT_BLOCK_STYLE}>
          <CanvasOverviewPreviews previews={wholePreviews} viewport={raster.viewport}
            pixelBudget={raster.viewport.w * raster.viewport.h * 3} getColors={getColors}
            selected={raster.selected} controls={raster.controls} interactive={raster.interactive}
            domTargets={compactRaster} clipGaps={false} reuseAcrossZoom />
        </div>
      );
    }
    return children;
  }

  // Empty blocks can share a canvas. A mounted card ends the run so it
  // keeps the same stack position relative to every preview.
  const groups: { id: number; rasterTail?: number; children: (React.ReactElement | PreviewRun)[] }[] = [];
  const runs: PreviewRun[] = [];
  let previousEmpty: { run: PreviewRun; group: typeof groups[number] } | undefined;
  for (const [id, children] of blocks) {
    if (children.length === 1 && 'items' in children[0]) {
      const child = children[0];
      if (previousEmpty) {
        for (const item of child.items) previousEmpty.run.items.push(item);
        // Keep the canvas as cards mount at the front of the run.
        previousEmpty.group.rasterTail = id;
        continue;
      }
      child.key = 'previews';
      const group = { id, rasterTail: id, children };
      previousEmpty = { run: child, group };
      runs.push(child);
      groups.push(group);
      continue;
    }
    previousEmpty = undefined;
    for (const child of children) {
      if ('items' in child) runs.push(child);
    }
    groups.push({ id, children });
  }

  // Keep the largest runs on canvas. Short runs between mounted cards use
  // compact DOM if the layer limit is reached.
  const canvasRuns = new Set(runs.sort((a, b) => b.items.length - a.items.length).slice(0, MAX_OVERVIEW_CANVASES));
  // Quantize the share so adding or removing a run does not usually resize
  // every other canvas backing buffer.
  const budgetSlots = 2 ** Math.ceil(Math.log2(Math.max(1, canvasRuns.size)));
  const pixelBudget = canRaster.w * canRaster.h * 3 / budgetSlots;
  return groups.map(({ id, rasterTail, children }) => {
    const first = children[0];
    const key = rasterTail !== undefined && 'items' in first && canvasRuns.has(first) ? `raster-${rasterTail}` : id;
    return (
      <div key={key} style={blockStyle}>
        {children.flatMap(child => {
          if (!('items' in child)) return child;
          if (!canvasRuns.has(child)) return child.items.map(item => renderCard(item, 'compact', true, false, false));
          return <CanvasOverviewPreviews key={child.key} previews={child.items.map(raster.getPreview)}
            viewport={canRaster} pixelBudget={pixelBudget} getColors={getColors}
            selected={raster.selected} controls={raster.controls} interactive={raster.interactive} />;
        })}
      </div>
    );
  });
});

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
  attachBoard,
  transform,
  items,
  presentationItems = null,
  previewItems = null,
  itemPresentationScope,
  taskAssignmentCopySource: taskCopySource = null,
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
  onTouchViewportMove,
  onTouchViewportStart,
  onPointerCancel,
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
  onSelectOverviewItem,
  enableOverview = false,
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
  getSnapshotItemDimensions = getItemDimensions,
  resizeContext,
  beginContentInteraction,
  endContentInteraction,
  reportItemSize,
  geometryVersion = 0,
  hasCurrentMeasurement = (item: any) => { void item; return true; },
  presence = EMPTY_OPTIONS,
  liveDrawings = EMPTY_OPTIONS,
  attachments = EMPTY_OPTIONS,
  commentActions,
  attachmentBasePath = '',
  getFileDownloadUrl = undefined,
  showDownloadLinks = true,
  publicFileDetailNavigation = false,
  onOpenFilePreview,
  presentationActive = false,
  presentationSettings = EMPTY_OPTIONS,
  presentationFocusItem = null,
  onFocusPresentationItem,
  onClearPresentationFocus,
  onFinishPresentationFocusEdit
}: any) {
  const { boardId: taskCopyBoardId, namespace: taskCopyNamespace, ownerUserId: taskCopyOwnerId } = taskCopySource || EMPTY_OPTIONS;
  const taskAssignmentCopySource = useMemo(() => taskCopyBoardId ? {
    boardId: taskCopyBoardId, namespace: taskCopyNamespace, ownerUserId: taskCopyOwnerId
  } : null, [taskCopyBoardId, taskCopyNamespace, taskCopyOwnerId]);
  const interfaceScale = useInterfaceScale();
  const { searchContext, labels, canvasSearchFormulaValues } = useLinkLabelContext();
  const isPreview = Array.isArray(previewItems);
  const isLive = !isPreview;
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
  const getCullItemDimensions = useCallback((item: any, fallbackSize: any) => {
    const dimensionsItem = expandedSearchColumns.get(item?.id) || item;
    return item?.connectionDimensions || getSnapshotItemDimensions(dimensionsItem, fallbackSize);
  }, [expandedSearchColumns, getSnapshotItemDimensions]);
  const canonicalPresentationItems = Array.isArray(presentationItems) ? presentationItems : sourceItems;
  const hiddenItemIds = useMemo(() => getPresentationHiddenItemIds(canonicalPresentationItems, isLive && presentationActive, presentationSettings), [canonicalPresentationItems, isLive, presentationActive, presentationSettings]);
  const focusSourceId = getPresentationFocusSourceId(canonicalPresentationItems, isLive && presentationActive, presentationSettings, presentationFocusItem, hiddenItemIds);
  const focusKey = focusSourceId && presentationFocusItem?.item?.id
    ? `${presentationFocusItem.containerId || ''}\u0000${presentationFocusItem.item.id}`
    : null;
  const focusInert = focusKey ? true : undefined;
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
  const renderedItems = useMemo(() => {
    const locked = [];
    const unlocked = [];
    for (const item of visibleItems) {
      if (item.data?.locked === true) locked.push(item);
      else unlocked.push(item);
    }
    return locked.concat(unlocked);
  }, [visibleItems]);
  const getRasterPreview = useMemo(() => createRasterPreviewReader(getCullItemDimensions), [getCullItemDimensions]);
  const rasterFocus = useRef<string | null>(null);
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!focusedItemId || rasterFocus.current !== focusedItemId) return;
    rasterFocus.current = null;
    const board: HTMLElement | null = boardRef.current;
    const card = board?.querySelector<HTMLElement>(`[data-board-item-id="${CSS.escape(focusedItemId)}"]`);
    card?.focus({ preventScroll: true });
  }, [boardRef, focusedItemId]);
  const getFocusedItemId = (target: EventTarget | null) => target instanceof Element
    ? target.closest('[data-board-item-id]')?.getAttribute('data-board-item-id') ?? null
    : null;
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

  useLayoutEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setViewport((previous: any) => previous?.w === w && previous?.h === h ? previous : { w, h });
    };
    update();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [boardRef]);

  // Snap the padded rectangle to quarter-viewport steps. Small pans move
  // the world layer without changing which cards are mounted.
  const scale = transform.scale;
  const stepX = viewport?.w / scale / 4;
  const stepY = viewport?.h / scale / 4;
  const cullX = Math.floor(-transform.x / scale / stepX);
  const cullY = Math.floor(-transform.y / scale / stepY);
  const cullRect = useMemo(() => stepX > 0 && stepY > 0 ? {
    minX: (cullX - 1) * stepX,
    minY: (cullY - 1) * stepY,
    maxX: (cullX + 6) * stepX,
    maxY: (cullY + 6) * stepY
  } : null, [cullX, cullY, stepX, stepY]);

  const cardBounds = useMemo(() => {
    if (isPreview) return [];
    const bounds = [];
    for (const item of renderedItems) {
      if (isLineType(item.type)) continue;
      const { width, height } = getCullItemDimensions(item, gridSize * 5);
      bounds.push({ id: item.id, x: item.x, y: item.y, right: item.x + width, bottom: item.y + height });
    }
    return bounds;
  }, [getCullItemDimensions, gridSize, isPreview, renderedItems]);

  const { offscreenCards, viewportCards } = useMemo(() => {
    const offscreen = new Set<string>();
    const viewport = new Set<string>();
    for (const card of cardBounds) {
      if (!cullRect || card.x > cullRect.maxX || card.right < cullRect.minX
          || card.y > cullRect.maxY || card.bottom < cullRect.minY) {
        offscreen.add(card.id);
      } else if (card.x <= cullRect.maxX - stepX && card.right >= cullRect.minX + stepX
          && card.y <= cullRect.maxY - stepY && card.bottom >= cullRect.minY + stepY) {
        // Include all positions of the viewport within the current snap step.
        viewport.add(card.id);
      }
    }
    return { offscreenCards: offscreen.size ? offscreen : EMPTY_IDS, viewportCards: viewport };
  }, [cardBounds, cullRect, stepX, stepY]);
  const measureOffscreen = Boolean(reportItemSize && cullRect && !isPreview && !focusKey && !drawingMode
    && !draggedIds?.size && !draggedColumnCard && !draggedTodoTask);
  const measurementBatch = useOffscreenMeasurements(itemPresentationScope, measureOffscreen, renderedItems,
    item => offscreenCards.has(item.id) && !hasCurrentMeasurement(item));
  const measurementIds = useMemo(() => measurementBatch.length
    ? new Set(measurementBatch.map(item => item.id)) : EMPTY_IDS, [measurementBatch]);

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
  const viewportScale = useMemo(() => ({
    scale: activeTransform.scale,
    resizeContext
  }), [activeTransform.scale, resizeContext]);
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
  const getMaxDragDimension = () => {
    const dragAnchorDimensions = draggedVisibleItems.length === 1
      ? getRenderItemDimensions(draggedVisibleItems[0], gridSize * 5)
      : null;
    const dragWidth = Number.isFinite(dragAnchorDimensions?.width) && dragAnchorDimensions.width > 0
      ? dragAnchorDimensions.width
      : 0;
    const dragHeight = Number.isFinite(dragAnchorDimensions?.height) && dragAnchorDimensions.height > 0
      ? dragAnchorDimensions.height
      : 0;
    return Math.max(dragWidth, dragHeight);
  };
  // Item dimensions are in unscaled board units. The native size threshold
  // has no confirmed unit mapping, so this is an explicit local inference.
  useDragVisualMotion({
    elementRef: dragVisualRef,
    items: draggedVisibleItems,
    scale: activeTransform.scale,
    cameraX: activeTransform.x,
    cameraY: activeTransform.y,
    mode: dragMotionMode,
    maxDimension: getMaxDragDimension(),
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

  const getEditingCardId = useCallback((item: any) => {
    if (isPreview || !editingItemId || item.type !== 'column') return null;
    return (Array.isArray(item.data?.cards) ? item.data.cards : []).some((card: any) => card.id === editingItemId)
      ? editingItemId
      : null;
  }, [editingItemId, isPreview]);

  const renderItem = useCallback((item: any, focusOptions: Record<string, any> = {}) => {
    const focused = focusOptions.isPresentationFocus;
    const interactive = isLive && !focused;
    if (focusOptions.overview) {
      return <BoardItem key={item.id} item={item} overview compactOverview={focusOptions.compactOverview} rasterTarget={focusOptions.rasterTarget}
        getItemDimensions={getRenderItemDimensions} isSelected={interactive && selectedIdSet.has(item.id)}
        readOnly={readOnly} isDrawingActive={interactive && Boolean(drawingMode)}
        onItemPointerDown={interactive ? onItemPointerDown : undefined}
        onShowContextMenu={interactive ? onShowContextMenu : undefined}
        onSelectOverviewItem={onSelectOverviewItem} setEditingItem={setEditingItem}
        setDrawingMode={setDrawingMode} updateItemData={updateItemData} openBoard={openBoard} childCounts={childCounts} />;
    }
    const getDragProps = () => ({
      draggedItemCount: draggedIds?.size || 0,
      draggedTodoTask: interactive && draggedTodoTask?.containerId === item.id ? draggedTodoTask : null,
      draggedColumnCard: interactive && draggedColumnCard?.columnId === item.id ? draggedColumnCard : null,
      ...getDropProps()
    });
    const getDropProps = () => ({
      columnDropIndex: isLive && dropTargetColumnId === item.id ? dropTargetColumnIndex : null,
      isDropTarget: interactive && (dropTargetColumnId === item.id || dropTargetBoardItemId === item.id),
      dropTargetBoardItemId: interactive ? dropTargetBoardItemId : null,
      isBeingDragged: interactive && draggedIds ? draggedIds.has(item.id) : false,
      isOverValidDropTarget: interactive && Boolean(dropTargetColumnId || isOverBoardDropTarget),
      isOverBoardDropTarget: interactive && Boolean(isOverBoardDropTarget)
    });
    const getPointerHandlers = () => ({
      onItemPointerDown: interactive ? onItemPointerDown : undefined,
      onDeleteItem: interactive ? onDeleteItem : undefined,
      onShowContextMenu: interactive ? onShowContextMenu : undefined,
      onResizeStart: focused ? undefined : onResizeStart,
      onLinkStart: focused ? undefined : onLinkStart,
      onCardDragStart: focused ? undefined : onCardDragStart,
      onArrowCurveStart: focused ? undefined : onArrowCurveStart,
      onArrowAnchorStart: focused ? undefined : onArrowAnchorStart,
      onArrowMoveStart: focused ? undefined : onArrowMoveStart
    });
    const getDrawingProps = () => ({
      isDrawingActive: interactive && Boolean(drawingMode),
      drawingItemId: interactive ? drawingMode?.itemId ?? null : null,
      drawingMode: interactive ? drawingMode : null
    });
    const isLine = isLineType(item.type);
    const getPresentationProps = () => ({
      presentationActive: isLive && presentationActive,
      presentationFocusEnabled: interactive && presentationActive && presentationSettings?.focusSelected !== false,
      presentationHideComments: isLive && presentationActive && presentationSettings?.hideComments === true,
      onFocusPresentationItem,
      presentationContainerId: focusOptions.containerId ?? null,
      isPresentationFocus: focused === true,
      focusNestedCardId: focusOptions.focusNestedCardId ?? null,
      presentationUnsorted: focusOptions.presentationUnsorted === true
    });
    // Columns and standalone comments use viewport coordinates. Arrows and
    // tables only need scale. Attached threads read the viewport themselves.
    const CanvasItem = focused ? BoardItem
      : item.type === 'column' || item.type === 'comment' ? PositionedBoardItem
        : isLine || item.type === 'table' ? ScaledBoardItem : BoardItem;
    return (
      <CanvasItem
        key={item.id}
        item={item}
        measurementOnly={focusOptions.measurementOnly}
        onSelectOverviewItem={focusOptions.overviewEligible ? onSelectOverviewItem : undefined}
        liveDrawingTargetCardKeys={liveDrawingTargetCardKeys}
        measurementItem={focused ? item : (expandedSearchColumns.get(item.id) || item)}
        itemPresentationScope={itemPresentationScope}
        taskAssignmentCopySource={taskAssignmentCopySource}
        use24HourTime={use24HourTime}
        tableLocale={tableLocale}
        currencyDefault={currencyDefault}
        titleTodoLists={titleTodoLists}
        deleteCompletedTasks={deleteCompletedTasks}
        doubleClickNotes={doubleClickNotes}
        dragEffects3d={dragEffects3d}
        dragMotionMode={dragMotionMode}
        isSelected={isLive && selectedIdSet.has(item.id)}
        isEditing={isLive && editingItemId === item.id}
        editingCardId={getEditingCardId(item)}
        {...getDragProps()}
        {...getDrawingProps()}
        theme={theme}
        childCount={childCounts[item.id] || EMPTY_CONTENT_COUNTS}
        childCounts={childCounts}
        boardRef={boardRef}
        transform={focused ? PRESENTATION_FOCUS_TRANSFORM : undefined}
        resizeContext={focused ? focusOptions.resizeContext : undefined}
        interfaceScale={interfaceScale}
        beginContentInteraction={beginContentInteraction}
        endContentInteraction={endContentInteraction}
        geometryVersion={isLine ? geometryVersion : 0}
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
        {...getPresentationProps()}
        onShowCardContextMenu={onShowCardContextMenu}
        setNestedSelection={setNestedSelection}
        nestedSelection={nestedSelection}
        columnDisplay={columnDisplay}
        itemById={isLine ? itemById : EMPTY_ITEM_MAP}
        {...getPointerHandlers()}
        setEditingItem={setEditingItem}
        setDrawingMode={setDrawingMode}
        updateItemData={updateItemData}
        openBoard={openBoard}
        onBoardReferenceGesture={onBoardReferenceGesture}
        readOnly={readOnly}
      />
    );
  }, [attachments, attachmentBasePath, beginContentInteraction, boardRef, childCounts, columnDisplay,
    commentActions, currencyDefault, deleteCompletedTasks, doubleClickNotes, dragEffects3d, draggedColumnCard,
    draggedIds, draggedTodoTask, dragMotionMode, drawingMode, dropTargetBoardItemId, dropTargetColumnId,
    dropTargetColumnIndex, editingItemId, endContentInteraction, expandedSearchColumns, geometryVersion,
    getEditingCardId, getFileDownloadUrl, getRenderItemDimensions, interfaceScale, isLive, isOverBoardDropTarget,
    isPreview, itemById, itemPresentationScope, liveDrawingTargetCardKeys, nestedSelection, onArrowAnchorStart,
    onArrowCurveStart, onArrowMoveStart, onBoardReferenceGesture, onCardDragStart, onDeleteItem,
    onFocusPresentationItem, onItemPointerDown, onLinkStart, onOpenFilePreview, onResizeStart,
    onShowCardContextMenu, onShowContextMenu, onSelectOverviewItem, openBoard, ownerPreviewEdit, ownerPreviewReaction, ownerPreviewReply,
    presentationActive, presentationSettings?.focusSelected, presentationSettings?.hideComments, publicFileDetailNavigation,
    readOnly, reportItemSize, selectedIdSet, setDrawingMode, setEditingItem, setNestedSelection, showDownloadLinks,
    tableLocale, taskAssignmentCopySource, theme, titleTodoLists, updateItemData, use24HourTime]);

  // The validated focus target is resolved from canonical items. This also
  // covers Unsorted items, which are not part of the canvas item list.
  const getFocusedItem = (focusDescriptor: typeof presentationFocusItem) => {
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
        const nestedData = { ...nestedCard.data, width: nestedWidth };
        if (nestedCard.type === 'comment' && nestedData.collapsed === true) nestedData.collapsed = false;
        focusItem = { ...nestedCard, x: 0, y: 0, data: nestedData };
        focusOptions = {
          parentItem: {
            ...focusContainer,
            x: 0,
            y: 0,
            data: { ...focusContainer.data, height: focusDimensions.height }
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
    return { focusItem, focusOptions, focusDimensions };
  };

  const getFocusLayer = () => {
    const focusDescriptor = focusSourceId ? presentationFocusItem : null;
    const { focusItem, focusOptions, focusDimensions } = getFocusedItem(focusDescriptor);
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
            isPresentationFocus: true, resizeContext,
            focusNestedCardId: focusOptions.focusNestedCardId,
            containerId: focusOptions.containerId,
            presentationUnsorted: focusOptions.presentationUnsorted
          })}
        />
      </Suspense>
    ) : null;

    return focusRenderItem || focusLoadingOverlay;
  };
  useCanvasTouchNavigation(boardRef, Boolean(onTouchViewportMove && !drawingMode && !ownerPreviewDrawing && !isPreview && !focusKey),
    itemPresentationScope, onTouchViewportMove, onTouchViewportStart);

  // The first click can replace a raster note with its real card. Track
  // the two releases across that target change so editing still opens.
  const rasterClick = useRef<{
    scope: unknown; id: string; x: number; y: number; time: number; pointerId: number;
    released: boolean; second: boolean;
  } | null>(null);
  const matchesRasterClick = useCallback((event: { clientX: number; clientY: number; timeStamp: number }, id: string) => {
    const click = rasterClick.current;
    return Boolean(click && click.scope === itemPresentationScope && click.id === id
      && event.timeStamp - click.time <= 500 && Math.hypot(event.clientX - click.x, event.clientY - click.y) <= 5);
  }, [itemPresentationScope]);

  const captureRasterPointerDown = (event: React.PointerEvent) => {
    onPointerDownCapture?.(event);
    const click = rasterClick.current;
    if (!click || event.isPropagationStopped()) return;
    const id = getFocusedItemId(event.target);
    if (event.button === 0 && click.released && id && matchesRasterClick(event, id)) {
      click.second = true;
      click.released = false;
      click.pointerId = event.pointerId;
    } else if (!(event.target instanceof HTMLCanvasElement && event.target.hasAttribute('data-overview-previews'))
        || resolveOverviewPointerTarget(event.target, event.clientX, event.clientY) === event.currentTarget) {
      rasterClick.current = null;
    }
  };

  const captureRasterPointerUp = (event: React.PointerEvent) => {
    const click = rasterClick.current;
    if (!click || click.pointerId !== event.pointerId || click.released) return;
    if (draggedIds?.size || !matchesRasterClick(event, click.id)) {
      rasterClick.current = null;
      return;
    }
    click.released = true;
    if (click.second && !readOnly && !drawingMode && !ownerPreviewDrawing) setEditingItem(click.id);
  };

  const handleSurfaceDoubleClick = (event: React.MouseEvent) => {
    const click = rasterClick.current;
    if (click?.second && click.released && matchesRasterClick(event, click.id)) {
      rasterClick.current = null;
      event.stopPropagation();
      return;
    }
    onDoubleClick?.(event);
  };

  const getSurfaceHandlers = () => {
    if (isPreview || focusKey) return {};
    return {
      onPointerDown: ownerPreviewDrawing ? undefined : onPointerDown,
      onClickCapture,
      onDoubleClickCapture,
      onPointerMove: ownerPreviewDrawing ? onPreviewDrawPointerMove : onPointerMove,
      onPointerUp: ownerPreviewDrawing ? onPreviewDrawPointerUp : onPointerUp,
      onPointerCancel: ownerPreviewDrawing ? onPreviewDrawPointerCancel : onPointerCancel,
      onLostPointerCapture: ownerPreviewDrawing ? undefined : onPointerCancel,
      onPointerLeave: ownerPreviewDrawing ? onPreviewDrawPointerUp : (onPointerLeave || onPointerUp),
      onDragEnter,
      onDragOver,
      onDragLeave,
      onDrop,
      onContextMenu,
    };
  };

  // The body portal keeps dragged cards above the surrounding panels.
  const renderDragLayer = () => !isPreview && draggedIds && typeof document !== 'undefined' && createPortal(
    <div
      ref={dragPortalRef}
      className="pointer-events-none fixed left-0 top-0 z-drag"
    >
      <div
        ref={dragVisualRef}
        className="mila-world-content absolute top-0 left-0 transform-origin-top-left"
        inert={focusInert}
        style={{ transform: `translate(${activeTransform.x}px, ${activeTransform.y}px) scale(${activeTransform.scale})` }}
      >
        {renderedItems.filter((item: any) => draggedIds.has(item.id)).map((item: any) => renderItem(item))}
      </div>
    </div>,
    document.body
  );

  const renderScrollbars = () => !isPreview && !focusKey && documentSize && onPanBy && viewport && (renderedItems.length > 0 || Math.abs(transform.x) > 1 || Math.abs(transform.y) > 1) && (
    <CanvasScrollbars
      transform={transform}
      documentSize={documentSize}
      documentOrigin={documentOrigin}
      viewportSize={{ width: viewport.w, height: viewport.h }}
      interfaceScale={interfaceScale}
      onPanBy={onPanBy}
    />
  );

  const renderPreviewStrokes = () => previewDrawingVisible && previewDrawingStrokes.length > 0 && (
    <svg className="absolute top-0 left-0 overflow-visible pointer-events-none z-float">
      {previewDrawingStrokes.map((stroke: any) => <DrawingStroke key={stroke.id} stroke={stroke} color={stroke.color || '#334155'} />)}
    </svg>
  );

  const renderPenStrokes = () => !isPreview && drawingMode && drawingMode.tool === 'pen' && (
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
  );

  const renderEraser = () => !isPreview && drawingMode?.tool === 'eraser' && <DrawingEraser mode={drawingMode} onErase={onEraseDrawingStrokes} transform={activeTransform} adapt={adapt} />;

  const renderDrawingSelection = () => !isPreview && drawingMode?.tool === 'select' && <DrawingSelection mode={drawingMode} setMode={setDrawingMode} transform={activeTransform} adapt={adapt} />;

  const renderPresenceSelections = () => (
    !isPreview && Object.entries<any>(presence).flatMap(([userId, state]) => (Array.isArray(state?.selection) ? state.selection : []).map((id: any) => {
      if (hiddenItemIds.has(id)) return null;
      const item = itemById.get(id);
      if (!item) return null;
      const { width, height } = getRenderItemDimensions(item, gridSize * 5);
      return <div key={`${userId}-${id}`} className="pointer-events-none absolute rounded border-2 border-accent/70" style={{ left: item.x - 3, top: item.y - 3, width: width + 6, height: height + 6 }} />;
    }))
  );

  const renderPresenceCursors = () => (
    !isPreview && <div inert={focusInert}>
      {Object.entries<any>(presence).map(([userId, state]) => state?.cursor && (
        <div key={userId} className="pointer-events-none absolute z-sticky" style={{ left: transform.x + state.cursor.x * transform.scale, top: transform.y + state.cursor.y * transform.scale }}>
          <div className="h-3 w-3 rotate-[-20deg] border-l-2 border-t-2 border-accent" />
          <span className="ml-2 rounded bg-accent px-1.5 py-0.5 text-ui-2xs text-white shadow">{state.name || userId.slice(0, 8)}</span>
        </div>
      ))}
    </div>
  );

  const renderMarquee = () => !isPreview && selectionBox && (
    <div
      className="absolute border border-neutral-400/60 bg-neutral-400/10 pointer-events-none z-float"
      style={{
        left: Math.min(selectionBox.startX, selectionBox.endX),
        top: Math.min(selectionBox.startY, selectionBox.endY),
        width: Math.abs(selectionBox.endX - selectionBox.startX),
        height: Math.abs(selectionBox.endY - selectionBox.startY),
      }}
    />
  );

  const renderDrawingWashout = () => isLive && drawingMode && (
    <div inert={focusInert} className="mila-drawing-washout absolute inset-0 pointer-events-none z-overlay" />
  );

  const lines = useMemo(() => isPreview ? [] : renderedItems.filter((item: any) => isLineType(item.type)),
    [isPreview, renderedItems]);
  const offscreenLines = useMemo(() => {
    const offscreen = new Set<string>();
    for (const item of lines) {
      if (!cullRect || !arrowIntersectsRect(item, itemById, cullRect, gridSize, getCullItemDimensions)) offscreen.add(item.id);
    }
    return offscreen.size ? offscreen : EMPTY_IDS;
  }, [cullRect, getCullItemDimensions, gridSize, itemById, lines]);
  const enableCardOverview = enableOverview && !isPreview && !presentationActive && renderedItems.length > MAX_CANVAS_ITEMS;
  const showOverview = enableCardOverview && activeTransform.scale / interfaceScale <= OVERVIEW_MAX_ZOOM;
  const overviewMode = !showOverview ? 'full' : activeTransform.scale <= COMPACT_OVERVIEW_MAX_ZOOM ? 'compact' : 'overview';
  const layerItems = useMemo(() => {
    const entries = [];
    for (const item of renderedItems) {
      const dragging = !isPreview && Boolean(draggedIds?.has(item.id));
      const pinned = dragging || item.id === focusedItemId || item.id === editingItemId || getEditingCardId(item)
        || item.id === draggedTodoTask?.containerId || item.id === dropTargetColumnId
        || item.id === dropTargetBoardItemId || (selectedIdSet?.size === 1 && selectedIdSet.has(item.id));
      const offscreen = offscreenCards.has(item.id);
      const measuring = measurementIds.has(item.id);
      if (!isPreview && !pinned && (offscreenLines.has(item.id) || (offscreen && !measuring))) continue;

      const overviewEligible = enableCardOverview && OVERVIEW_TYPES.has(item.type) && !item.data?.attachedComments?.length;
      if (dragging && !overviewEligible) continue;
      entries.push({ item, overviewEligible, dragging, immediate: Boolean(pinned || measuring), measurementOnly: !pinned && measuring && offscreen });
    }
    return entries;
  }, [draggedIds, draggedTodoTask?.containerId, dropTargetBoardItemId, dropTargetColumnId, editingItemId, enableCardOverview,
    focusedItemId, getEditingCardId, isPreview, measurementIds, offscreenCards, offscreenLines, renderedItems, selectedIdSet]);

  const raster = useMemo(() => ({
    viewport,
    theme,
    getPreview: getRasterPreview,
    selected: selectedIdSet,
    interactive: !drawingMode && !ownerPreviewDrawing,
    controls: {
      onPointerDown: (event, item) => {
        if (item.type === 'note' && !readOnly && event.button === 0) {
          preloadNoteRichEditor();
          if (event.pointerType === 'mouse') {
            const second = Boolean(rasterClick.current?.released && !rasterClick.current.second && matchesRasterClick(event, item.id));
            rasterClick.current = {
              scope: itemPresentationScope, id: item.id, x: event.clientX, y: event.clientY,
              time: event.timeStamp, pointerId: event.pointerId, released: false, second,
            };
          }
        } else {
          rasterClick.current = null;
        }
        onItemPointerDown?.(event, item);
      },
      onDoubleClick: (event, item) => {
        event.stopPropagation();
        if (!readOnly && item.type === 'note') setEditingItem(item.id);
      },
      onContextMenu: onShowContextMenu,
      onFocus: item => {
        rasterFocus.current = item.id;
        setFocusedItemId(item.id);
      },
      canFocus: item => Boolean(onSelectOverviewItem || (!readOnly && item.type === 'note')),
    } satisfies OverviewPreviewControls,
  }), [viewport, theme, getRasterPreview, selectedIdSet, drawingMode, ownerPreviewDrawing,
    readOnly, itemPresentationScope, matchesRasterClick, onItemPointerDown, setEditingItem, onShowContextMenu, onSelectOverviewItem]);

  return (
    <ViewportPositionContext.Provider value={activeTransform}>
    <ViewportScaleContext.Provider value={viewportScale}>
    <div
      ref={attachBoard ?? boardRef}
      data-board-surface
      data-geometry-version={geometryVersion}
      tabIndex={-1}
      className="flex-1 relative overflow-hidden outline-none"
      style={{ cursor: drawingMode ? drawingMode.tool === 'select' ? 'default' : 'crosshair' : cursorMode, backgroundColor: boardBackgroundColor }}
      {...getSurfaceHandlers()}
      onPointerDownCapture={isPreview || focusKey ? undefined : ownerPreviewDrawing ? onPreviewDrawPointerDown : captureRasterPointerDown}
      onPointerUpCapture={isPreview || focusKey ? undefined : captureRasterPointerUp}
      onPointerCancelCapture={isPreview || focusKey ? undefined : () => { rasterClick.current = null; }}
      onDoubleClick={isPreview || focusKey ? undefined : handleSurfaceDoubleClick}
      onFocusCapture={event => setFocusedItemId(getFocusedItemId(event.target))}
      onBlurCapture={event => setFocusedItemId(getFocusedItemId(event.relatedTarget))}
    >
      {/* Infinite Grid Background. The tile pattern stays fixed inside an
          oversized layer. Only a transform moves it, so the grid shifts by
          sub-pixel amounts like the cards do. */}
      <div
        className="absolute inset-0 overflow-hidden pointer-events-none"
        inert={focusInert}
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
        inert={focusInert}
        style={{ transform: `translate(${activeTransform.x}px, ${activeTransform.y}px) scale(${activeTransform.scale})` }}
      >
        <CanvasItemLayer scope={itemPresentationScope} entries={layerItems} renderedItems={renderedItems}
          groupCards={enableOverview && !isPreview} containBlocks={enableCardOverview && !readOnly}
          viewportCards={viewportCards} overviewMode={overviewMode}
          overviewScale={enableCardOverview ? activeTransform.scale : undefined}
          overviewPanCell={enableCardOverview ? `${cullX}:${cullY}` : undefined} isPreview={isPreview} renderItem={renderItem} raster={raster} />
      {renderPresenceSelections()}
      </div>
      {renderPresenceCursors()}

      {renderDragLayer()}

      {renderScrollbars()}

      {/* Focus Mode Washout Overlay - Sits directly over the board items */}
      {renderDrawingWashout()}

      {/* Transform Container - UI Elements & Active Drawing Strokes Layer */}
      <div
        className="mila-world-content absolute top-0 left-0 transform-origin-top-left pointer-events-none z-float"
        inert={focusInert}
        style={{ transform: `translate(${activeTransform.x}px, ${activeTransform.y}px) scale(${activeTransform.scale})` }}
      >
        {renderPreviewStrokes()}
        {!isPreview && Object.values<any>(liveDrawings).flatMap((draft: any) => (draft.paths || []).map((path: any) => (
          <svg key={`live-drawing-${draft.connectionId}-${draft.sessionId}-${path.id}`} className="absolute top-0 left-0 overflow-visible pointer-events-none z-panel">
            <DrawingStroke stroke={path} color={adapt(path.color || '#334155')} />
          </svg>
        )))}
        {/* Marquee Selection Box */}
        {renderMarquee()}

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
        {renderPenStrokes()}
      </div>
      {renderEraser()}
      {renderDrawingSelection()}
      {getFocusLayer()}
    </div>
    </ViewportScaleContext.Provider>
    </ViewportPositionContext.Provider>
  );
}
