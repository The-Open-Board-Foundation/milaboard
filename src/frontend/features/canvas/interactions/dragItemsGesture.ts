import { useCallback } from 'react';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../../../shared/domain/itemSections';
import { clientToWorld } from './geometry';

export function useDragItemsGesture({ latest, boardRef, closeContextMenu, commentActions, setNestedSelection, setSelectedItemIds, scheduleTouchCandidate, handleItemPointerDownRef, toWorld, getItemSize, beginInteraction }: any) {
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

    const deferSelection = !preparedDragIds && !e.shiftKey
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
      if (deferSelection) {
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
      deselectOnDrag: deferSelection && dragIds.length === 1 && dragIds[0] === item.id
    });
  }, [closeContextMenu, commentActions, setSelectedItemIds, setNestedSelection, getItemSize, beginInteraction, toWorld, boardRef, scheduleTouchCandidate, handleItemPointerDownRef, latest]);

  const handleUnsortedItemPointerDown = useCallback((event: any, item: any) => (
    handleItemPointerDown(event, item, SECTION_UNSORTED)
  ), [handleItemPointerDown]);

  return { handleItemPointerDown, handleUnsortedItemPointerDown };
}
