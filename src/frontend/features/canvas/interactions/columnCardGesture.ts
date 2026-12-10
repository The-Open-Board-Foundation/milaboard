import { useCallback } from 'react';
import { createId } from '../../../../shared/id';
import { createTodoTask } from '../../../../shared/domain/todoContent';
import { itemSection } from '../../../../shared/domain/itemSections';

export function useColumnCardGesture({ latest, closeContextMenu, beginInteraction, scheduleTouchCandidate, handleCardPointerDownRef }: any) {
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
      columnCardRow: !isTodoTask && containerItem.type === 'column' && e.target instanceof Element
        ? e.target.closest('[data-column-card-id]')
        : null,
      todoTaskRow: isTodoTask && e.target instanceof Element ? e.target.closest('[data-todo-task-id]') : null,
      rollbackDraggedItemId: isTodoTask ? createId() : card.id,
      rollbackPlaceholderTask,
      startX: e.clientX,
      startY: e.clientY,
      pointerId: e.pointerId,
      pointerType: e.pointerType
    });
  }, [closeContextMenu, beginInteraction, scheduleTouchCandidate, handleCardPointerDownRef, latest]);

  return handleCardPointerDown;
}
