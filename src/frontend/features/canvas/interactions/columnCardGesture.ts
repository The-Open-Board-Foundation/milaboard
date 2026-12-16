import { useCallback } from 'react';
import { createId } from '../../../../shared/id';
import { createTodoTask } from '../../../../shared/domain/todoContent';
import { itemSection } from '../../../../shared/domain/itemSections';
import { pointerEventSnapshot } from './geometry';
import { getNestedCardIds } from '../../boards/nestedSelection';
import { canBeColumnCard } from '../../../../shared/domain/itemTypes';
import { CANVAS_TOUCH_HOLD_MS } from '../canvasTouchGestures';

/** Find the current card and dragged task for a delayed touch pickup. Returns null when either is gone or locked. */
const resolveLiveCard = (liveContainer: any, card: any, draggedPart: any) => {
  if (liveContainer.type === 'column') {
    const liveCard = (liveContainer.data.cards || []).find((current: any) => current.id === card.id);
    if (!liveCard || liveCard.data?.locked) return null;
    if (!draggedPart) return { liveCard, liveDraggedPart: draggedPart };
    const liveDraggedPart = (liveCard.data?.tasks || []).find((task: any) => task.id === draggedPart.id);
    return liveDraggedPart ? { liveCard, liveDraggedPart } : null;
  }
  if (liveContainer.type === 'todo') {
    const liveCard = (liveContainer.data?.tasks || []).find((task: any) => task.id === card.id);
    return liveCard ? { liveCard, liveDraggedPart: draggedPart } : null;
  }
  return { liveCard: card, liveDraggedPart: draggedPart };
};

const closestRow = (e: any, enabled: boolean, selector: string) => (
  enabled && e.target instanceof Element ? e.target.closest(selector) : null
);

const cardPickupDetails = (e: any, containerItem: any, card: any, draggedPart: any, columnCardIds?: string[]) => {
  const isTodoTask = containerItem.type === 'todo' || Boolean(draggedPart && card.type === 'todo');
  const isColumn = containerItem.type === 'column';
  const rollbackPlaceholderTask = isTodoTask ? createTodoTask({ id: createId() }) : null;
  return {
    containerId: containerItem.id,
    containerType: containerItem.type,
    sourceSection: itemSection(containerItem),
    sourceCardId: draggedPart && isColumn && card.type === 'todo' ? card.id : null,
    card: draggedPart || card,
    cardItem: draggedPart ? card : null,
    columnCardRow: closestRow(e, !isTodoTask && isColumn, '[data-column-card-id]'),
    columnCardIds,
    todoTaskRow: closestRow(e, isTodoTask, '[data-todo-task-id]'),
    rollbackDraggedItemId: isTodoTask ? createId() : card.id,
    rollbackPlaceholderTask,
    startX: e.clientX,
    startY: e.clientY,
    pointerId: e.pointerId,
    pointerType: e.pointerType
  };
};

export function useColumnCardGesture({ latest, closeContextMenu, beginInteraction, beginMixedGroup, scheduleTouchCandidate, handleCardPointerDownRef }: any) {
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
    if (!draggedPart && containerItem.type === 'column' && beginMixedGroup(e, { columnId: containerItem.id, cardId: card.id })) return;
    if (e.pointerType === 'touch' && !preparedTouch) {
      const eventSnapshot = pointerEventSnapshot(e);
      const taskPart = Boolean(draggedPart) || containerItem.type === 'todo';
      scheduleTouchCandidate(e, taskPart ? 100 : CANVAS_TOUCH_HOLD_MS, () => {
        const liveContainer = latest.current.itemById.get(containerItem.id);
        if (!liveContainer || liveContainer.data?.locked || !latest.current.canInteract) return;
        const live = resolveLiveCard(liveContainer, card, draggedPart);
        if (!live) return;
        handleCardPointerDownRef.current?.(eventSnapshot, liveContainer, live.liveCard, live.liveDraggedPart, true);
      });
      return;
    }
    const selection = latest.current.nestedSelection;
    let columnCardIds: string[] | undefined;
    if (!draggedPart && containerItem.type === 'column' && !selection?.targets && selection?.columnId === containerItem.id) {
      const selectedIds = getNestedCardIds(selection);
      if (selectedIds.length > 1 && selectedIds.includes(card.id)) {
        const selected = new Set(selectedIds);
        const liveContainer = latest.current.itemById.get(containerItem.id);
        const selectedCards = liveContainer?.data?.cards?.filter((candidate: any) => selected.has(candidate.id));
        if (liveContainer?.data?.locked || !selectedCards || selectedCards.length !== selected.size
            || selectedCards.some((candidate: any) => candidate.data?.locked || !canBeColumnCard(candidate))) return;
        columnCardIds = selectedCards.map((candidate: any) => candidate.id);
      }
    }
    beginInteraction('card_pickup', cardPickupDetails(e, containerItem, card, draggedPart, columnCardIds));
  }, [closeContextMenu, beginInteraction, beginMixedGroup, scheduleTouchCandidate, handleCardPointerDownRef, latest]);

  return handleCardPointerDown;
}
