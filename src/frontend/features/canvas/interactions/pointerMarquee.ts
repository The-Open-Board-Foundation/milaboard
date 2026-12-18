import { useCallback } from 'react';
import { createId } from '../../../../shared/id';
import { createDrawingStroke, getDrawingPressure } from '../../../../shared/domain/drawingStrokes';
import { isCanvasNavigationTargetExcluded } from '../navigationGuards';
import { updateLiveStroke } from '../../../lib/strokes';
import { getSelectionTargets } from '../../boards/nestedSelection';
import { deferCanvasTouchTap } from '../canvasTouchGestures';
import { type PointerContext } from './pointerContext';

export function useCanvasPointerDown({
  latest, toWorld, liveDrawingStrokeRef, livePointsRef, liveStrokeRef, beginInteraction, setCursorMode,
  setSelectedItemIds, setEditingItemId, closeContextMenu, setNestedSelection, setSelectionBox,
  dragStateRef
}: Pick<PointerContext,
  'latest' | 'toWorld' | 'liveDrawingStrokeRef' | 'livePointsRef' | 'liveStrokeRef' | 'beginInteraction' |
  'setCursorMode' | 'setSelectedItemIds' | 'setEditingItemId' | 'closeContextMenu' | 'setNestedSelection' |
  'setSelectionBox' | 'dragStateRef'
>) {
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
  }, [latest, toWorld, dragStateRef, setEditingItemId, closeContextMenu, beginInteraction, setSelectionBox, liveDrawingStrokeRef, livePointsRef, liveStrokeRef, setCursorMode, setSelectedItemIds, setNestedSelection]);

  return handlePointerDown;
}

export function moveMarquee({
  activeDrag, worldX, worldY, setSelectionBox, queryBounds, setMarqueeHits
}: Pick<PointerContext,
  'activeDrag' | 'worldX' | 'worldY' | 'setSelectionBox' | 'queryBounds' | 'setMarqueeHits'
>) {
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
}

export function finishMarquee({
  activeDrag, setSelectionTargets
}: Pick<PointerContext,
  'activeDrag' | 'setSelectionTargets'
>) {
  const targets = activeDrag.additive ? getSelectionTargets(activeDrag.nestedSelectionBefore) : [];
  const ids = activeDrag.additive ? [...activeDrag.selectedBefore, ...activeDrag.hits] : [...activeDrag.hits];
  setSelectionTargets([...targets, ...ids.map(cardId => ({ columnId: null, cardId }))]);
}
