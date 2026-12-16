import { memo, useCallback, useMemo } from 'react';
import { ItemPresentationRegistryContext } from '../items/ItemPresentationActionsContext';
import { CARDS_PER_BLOCK, useCanvasLayoutBlocks } from './useCanvasLayoutBlocks';
import { MAX_OVERVIEW_CANVASES, useProgressiveCanvasCards, type CanvasCardRequest } from './useProgressiveCanvasCards';
import CanvasOverviewPreviews, { type OverviewColors, type OverviewPreview, type OverviewPreviewControls, type OverviewViewport } from './CanvasOverviewPreviews';
import { canRenderOverviewCard, COMPACT_OVERVIEW_MAX_ZOOM } from './overviewCardAppearance';

const EMPTY_IDS = new Set<string>();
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

export const CanvasItemLayer = memo(function CanvasItemLayer({ scope, entries, renderedItems, groupCards, containBlocks, viewportCards, overviewMode, overviewScale, overviewPanCell, isPreview, renderItem, raster }: {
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
  const rasterOnlyBoard = useMemo(() => renderedItems.length <= MAX_WHOLE_RASTER_ITEMS && renderedItems.every(canRenderOverviewCard), [renderedItems]);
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
    if (!runs.length) return null;
    const selectedRuns = runs.sort((a, b) => b.length - a.length).slice(0, MAX_OVERVIEW_CANVASES);
    const slots = 2 ** Math.ceil(Math.log2(selectedRuns.length));
    const pixelBudget = viewport.w * viewport.h * 3 / slots;
    const covered = new Set<string>();
    const layers = new Map<string, React.ReactElement>();
    for (const run of selectedRuns) {
      const firstId = run[0].item.id;
      for (const { item } of run) covered.add(item.id);
      layers.set(firstId, <CanvasOverviewPreviews key={`compact-${firstId}`} domTargets
        clipGaps={run.length !== entries.length}
        previews={run.map(({ item }) => raster.getPreview(item))}
        viewport={viewport} pixelBudget={pixelBudget} getColors={getColors}
        selected={raster.selected} controls={raster.controls} interactive={raster.interactive} />);
    }
    return { covered, layers };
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
    const mode = mountedMode ?? (previewTail || (compactRaster && useCompactLayers) ? 'compact' : undefined);
    const id = blockIds.get(item.id);
    const staticLayer = useCompactLayers?.layers.get(item.id);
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
    const rendered = renderCard(item, mode, overviewEligible, immediate, measurementOnly, Boolean((wholeRaster || useCompactLayers?.covered.has(item.id)) && mode === 'compact'));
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
