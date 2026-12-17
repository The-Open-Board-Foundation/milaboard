import { useCallback } from 'react';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../../../shared/domain/itemSections';
import { clientToWorld, pointerEventSnapshot } from './geometry';
import { getSelectionTargets } from '../../boards/nestedSelection';
import { CANVAS_TOUCH_HOLD_MS, deferCanvasTouchTap } from '../canvasTouchGestures';

/** Apply the pointer-down selection rules. Returns null when the gesture ends after the selection change. */
const applyPickupSelection = (e: any, item: any, preparedDragIds: any, deferSelection: boolean, latest: any, setSelectedItemIds: any) => {
  let dragIds = preparedDragIds || latest.current.selectedItemIds;
  let pendingSelectId: string | null = null;
  if (preparedDragIds) return { dragIds, pendingSelectId };
  if (e.shiftKey || e.ctrlKey || e.metaKey) {
    if (dragIds.includes(item.id)) {
      setSelectedItemIds(dragIds.filter((i: any) => i !== item.id));
      return null;
    }
    dragIds = [...dragIds, item.id];
    setSelectedItemIds(dragIds);
  } else if (!dragIds.includes(item.id)) {
    dragIds = [item.id];
    if (deferSelection) {
      pendingSelectId = item.id;
      if (latest.current.selectedItemIds.length > 0) setSelectedItemIds([]);
    } else {
      setSelectedItemIds(dragIds);
    }
  }
  return { dragIds, pendingSelectId };
};

// Locked items can still be selected, just not dragged. Other selected
// (unlocked) items in a multi-select still move.
const isDraggableCandidate = (candidate: any, dragIds: any) => dragIds.includes(candidate.id)
  && !candidate.data?.locked
  && (itemSection(candidate) === SECTION_CANVAS || itemSection(candidate) === SECTION_UNSORTED)
  && (itemSection(candidate) !== SECTION_UNSORTED || candidate.type !== 'arrow');

const canStartItemPointerDown = (e: any, current: any) => {
  if (e.button !== 0 || current.drawingMode || !current.canSelectItems) return false;
  const eventTarget = e.target instanceof Element ? e.target : null;
  return !(!current.canInteract && eventTarget?.closest('[data-column-card-id]'));
};

const shouldDeferSelection = (e: any, item: any, preparedDragIds: any, current: any) => !preparedDragIds && !e.shiftKey && !e.ctrlKey && !e.metaKey
  && current.canInteract
  && !item.data?.locked
  && e.pointerType !== 'touch';

const isLiveTouchItem = (liveItem: any, current: any, sourceSection: any) => Boolean(liveItem) && !liveItem.data?.locked
  && current.canInteract && itemSection(liveItem) === sourceSection;

const finiteOrZero = (value: any) => (Number.isFinite(value) ? value : 0);

const unsortedStartPoint = (candidate: any, index: number, rects: Map<any, any>, { originWorld, boardRef, latest }: any) => {
  const rect = rects.get(candidate.id);
  if (rect && boardRef.current) {
    return clientToWorld({ clientX: rect.left, clientY: rect.top }, boardRef.current.getBoundingClientRect(), latest.current.transform);
  }
  // An unmounted selected row can occur after a virtualized selection.
  // Use a stable offset from the pickup point until it is rendered.
  return { x: originWorld.x + index * latest.current.gridSize, y: originWorld.y + index * latest.current.gridSize };
};

const buildDraggedItemsData = (candidates: any[], context: any) => {
  const unsortedRowRects = new Map<any, any>([...document.querySelectorAll('[data-unsorted-item-id]')]
    .map(element => [element.getAttribute('data-unsorted-item-id'), element.getBoundingClientRect()]));
  return candidates.map((candidate: any, index: number) => {
    const { w, h } = context.getItemSize(candidate);
    const section = itemSection(candidate);
    const start = section === SECTION_UNSORTED
      ? unsortedStartPoint(candidate, index, unsortedRowRects, context)
      : { x: finiteOrZero(candidate.x), y: finiteOrZero(candidate.y) };
    return { id: candidate.id, startX: start.x, startY: start.y, width: w, height: h, section };
  });
};

const prepareItemPointerDown = (e: any, sourceSection: any, preparedDragIds: any, { boardRef, latest, closeContextMenu, commentActions }: any) => {
  // The item is draggable, so prevent the browser from selecting or
  // starting a native drag of text beneath the pointer. Editing controls
  // stop propagation before this handler and keep their normal behavior.
  if (e.pointerType !== 'touch' || preparedDragIds) e.preventDefault();
  e.stopPropagation();
  if (sourceSection === SECTION_CANVAS) boardRef.current?.focus({ preventScroll: true });
  if (latest.current.contextMenuVisible) closeContextMenu();
  commentActions?.clearAttachedThreadSelection?.();
};

export function useDragItemsGesture({ latest, boardRef, closeContextMenu, commentActions, setNestedSelection, setSelectionTargets, setSelectedItemIds, scheduleTouchCandidate, handleItemPointerDownRef, toWorld, getItemSize, beginInteraction, beginMixedGroup }: any) {
  const handleItemPointerDown = useCallback((e: any, item: any, sourceSection = SECTION_CANVAS, preparedDragIds: any = null) => {
    const { allItems } = latest.current;
    if (!canStartItemPointerDown(e, latest.current)) return;
    const nestedSelection = latest.current.nestedSelection;
    const target = { columnId: null, cardId: item.id };
    if (!preparedDragIds && deferCanvasTouchTap(e, () => {
      if (!latest.current.canSelectItems || !latest.current.itemById.has(item.id)) return;
      if (latest.current.contextMenuVisible) closeContextMenu();
      commentActions?.clearAttachedThreadSelection?.();
      setNestedSelection?.(null);
      setSelectedItemIds([item.id]);
    })) {
      e.stopPropagation();
      if (!latest.current.canInteract || item.data?.locked) return;
      if (getSelectionTargets(nestedSelection).some(entry => entry.columnId === null && entry.cardId === item.id)
          && beginMixedGroup(e, target)) return;
      const eventSnapshot = pointerEventSnapshot(e, { shiftKey: false });
      scheduleTouchCandidate(e, CANVAS_TOUCH_HOLD_MS, () => {
        const liveItem = latest.current.itemById.get(item.id);
        if (!isLiveTouchItem(liveItem, latest.current, sourceSection)) return;
        const selected: string[] = latest.current.selectedItemIds;
        const ids = selected.includes(item.id) ? selected : [item.id];
        setSelectedItemIds(ids);
        handleItemPointerDownRef.current?.(eventSnapshot, liveItem, sourceSection, ids);
      });
      return;
    }
    prepareItemPointerDown(e, sourceSection, preparedDragIds, { boardRef, latest, closeContextMenu, commentActions });
    if (nestedSelection && !preparedDragIds) {
      const targets = getSelectionTargets(nestedSelection);
      const isSelected = targets.some(entry => entry.columnId === null && entry.cardId === item.id);
      if (!e.altKey && (e.shiftKey || e.ctrlKey || e.metaKey)) {
        const toggle = e.ctrlKey || e.metaKey;
        if (!isSelected) setSelectionTargets([...targets, target]);
        else if (toggle) setSelectionTargets(targets.filter(entry => entry.columnId !== null || entry.cardId !== item.id));
        return;
      }
      if (isSelected && beginMixedGroup(e, target)) return;
    }
    setNestedSelection?.(null);

    const deferSelection = shouldDeferSelection(e, item, preparedDragIds, latest.current);
    const selection = applyPickupSelection(e, item, preparedDragIds, deferSelection, latest, setSelectedItemIds);
    if (!selection) return;
    const { dragIds, pendingSelectId } = selection;

    // A read-only viewer can select and copy items, but cannot start a board
    // interaction or change board content.
    if (!latest.current.canInteract) return;

    if (e.pointerType === 'touch' && !preparedDragIds) {
      const eventSnapshot = pointerEventSnapshot(e, { shiftKey: false });
      scheduleTouchCandidate(e, CANVAS_TOUCH_HOLD_MS, () => {
        const liveItem = latest.current.itemById.get(item.id);
        if (!isLiveTouchItem(liveItem, latest.current, sourceSection)) return;
        handleItemPointerDownRef.current?.(eventSnapshot, liveItem, sourceSection, dragIds);
      });
      return;
    }

    const candidates = allItems.filter((candidate: any) => isDraggableCandidate(candidate, dragIds));
    const originWorld = toWorld(e);
    const draggedItemsData = buildDraggedItemsData(candidates, { originWorld, boardRef, latest, getItemSize });

    if (draggedItemsData.length === 0) {
      if (pendingSelectId) setSelectedItemIds([pendingSelectId]);
      return;
    }

    beginInteraction('drag_pickup', {
      heldItemId: item.id,
      startX: e.clientX,
      startY: e.clientY,
      startWorld: originWorld,
      items: draggedItemsData,
      itemSnapshotsById: new Map(candidates.map((item: any) => [item.id, item])),
      originSection: sourceSection,
      unsortedIds: draggedItemsData.filter((dragItem: any) => dragItem.section === SECTION_UNSORTED).map((dragItem: any) => dragItem.id),
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      hasDuplicated: false,
      pendingSelectId,
      deselectOnDrag: deferSelection && dragIds.length === 1 && dragIds[0] === item.id
    });
  }, [closeContextMenu, commentActions, setSelectedItemIds, setNestedSelection, setSelectionTargets, getItemSize, beginInteraction, beginMixedGroup, toWorld, boardRef, scheduleTouchCandidate, handleItemPointerDownRef, latest]);

  const handleUnsortedItemPointerDown = useCallback((event: any, item: any) => (
    handleItemPointerDown(event, item, SECTION_UNSORTED)
  ), [handleItemPointerDown]);

  return { handleItemPointerDown, handleUnsortedItemPointerDown };
}
