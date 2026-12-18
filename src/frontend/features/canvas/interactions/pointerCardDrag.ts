import { captureLegacyLineCurves, applyLegacyLineCurves } from '../../../../cards/arrow/legacyLineCurves';
import { useCallback } from 'react';
import { clearPendingDirectDragMotion, getDragMotionAnchor, notifyDirectDragMotion } from '../useDragVisualMotion';
import { SECTION_CANVAS, itemSection } from '../../../../shared/domain/itemSections';
import { keepSectionRenderableArrows } from '../../../../shared/domain/boardItems';
import { CARD_PICKUP_THRESHOLD } from './constants';
import { enumerateCommentReplyDraftScopesForItem } from '../../../../cards/comment/commentReplyDraftScopes';
import { getMixedDragGeometry, resolveMixedCardDrag } from './mixedCardDrag';
import type { DraggedColumnCard } from '../../../tools/toolContext';
import { getUnsortedSlots, getDragVisualInput, hasConnectedArrows, resolveDraggedItems, type PointerContext } from './pointerContext';

export function pickUpMixedGroup({
  move, activeDrag, latest, handlePointerCancelRef, commentScopeChangeBlock, notifyTaskMoveBlocked,
  boardRef, toWorld, setAllItems, setDraggedColumnCard, setSelectedItemIds, setNestedSelection,
  dragStateRef, getItemSize, setDragVisualInput, setDraggedIds
}: Pick<PointerContext,
  'move' | 'activeDrag' | 'latest' | 'handlePointerCancelRef' | 'commentScopeChangeBlock' |
  'notifyTaskMoveBlocked' | 'boardRef' | 'toWorld' | 'setAllItems' | 'setDraggedColumnCard' |
  'setSelectedItemIds' | 'setNestedSelection' | 'dragStateRef' | 'getItemSize' | 'setDragVisualInput' |
  'setDraggedIds'
>) {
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

export function activateItemDrag({
  move, activeDrag, latest, setSelectedItemIds, setDragVisualInput, setDraggedIds
}: Pick<PointerContext,
  'move' | 'activeDrag' | 'latest' | 'setSelectedItemIds' | 'setDragVisualInput' | 'setDraggedIds'
>) {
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

export function moveDraggedItems({
  move, activeDrag, latest, getItemSize, setDragVisualInput, setDraggedIds, setSelectedItemIds,
  setAllItems, worldX, worldY, boardRef, transform, setItems
}: Pick<PointerContext,
  'move' | 'activeDrag' | 'latest' | 'getItemSize' | 'setDragVisualInput' | 'setDraggedIds' |
  'setSelectedItemIds' | 'setAllItems' | 'worldX' | 'worldY' | 'boardRef' | 'transform' | 'setItems'
>) {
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

export function finishPendingDragPickup({
  activeDrag, setSelectionTargets, setSelectedItemIds, dragStateRef, finishInteraction, onDragEnd,
  setCursorMode, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setUnsortedItemDropPreview,
  setDropTargetColumnId, clearTodoDropIndicator
}: Pick<PointerContext,
  'activeDrag' | 'setSelectionTargets' | 'setSelectedItemIds' | 'dragStateRef' | 'finishInteraction' |
  'onDragEnd' | 'setCursorMode' | 'setIsDraggingOverTrash' | 'setIsDraggingOverUnsorted' |
  'setUnsortedItemDropPreview' | 'setDropTargetColumnId' | 'clearTodoDropIndicator'
>) {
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

export function useBoardTransfer({
  dragStateRef, latest, boardRef, toWorld, getItemSize, takeDragForTransfer, rafRef, pendingMoveRef,
  clearTodoDropIndicator, resetDragUi
}: Pick<PointerContext,
  'dragStateRef' | 'latest' | 'boardRef' | 'toWorld' | 'getItemSize' | 'takeDragForTransfer' | 'rafRef' |
  'pendingMoveRef' | 'clearTodoDropIndicator' | 'resetDragUi'
>) {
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
  }, [dragStateRef, latest, boardRef, toWorld, takeDragForTransfer, rafRef, pendingMoveRef, clearTodoDropIndicator, resetDragUi, getItemSize]);

  return finishDragForBoardTransfer;
}

export function settleCardDrop({
  activeDrag, latest, setAllItems, setItems, setSelectedItemIds, draggedIds
}: Pick<PointerContext, 'activeDrag' | 'latest' | 'setAllItems' | 'setItems' | 'setSelectedItemIds'> & {
  draggedIds: ReadonlySet<string>;
}) {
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
  if (updated && settledGroup && groupIds) setSelectedItemIds(groupIds);
  clearPendingDirectDragMotion();
}
