import { captureLegacyLineCurves, applyLegacyLineCurves } from '../../../../cards/arrow/legacyLineCurves';
import { useCallback } from 'react';
import { getDragMotionAnchor } from '../useDragVisualMotion';
import { toolRegistry } from '../../../tools/registry';
import { createId } from '../../../../shared/id';
import { normalizeNoteData } from '../../../../shared/domain/noteContent';
import { createTodoTask, normalizeTodoDepths, normalizeTodoTasks } from '../../../../shared/domain/todoContent';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../../../shared/domain/itemSections';
import { canBeColumnCard, hasItemCapability } from '../../../../shared/domain/itemTypes';
import { keepSectionRenderableArrows } from '../../../../shared/domain/boardItems';
import { getColumnDropSlot, getTodoDropSlot } from './geometry';
import { CARD_PICKUP_THRESHOLD } from './constants';
import { getDefaultItemDimensions } from '../../../../shared/domain/itemGeometry';
import { getUnsortedColumnIdAt, getUnsortedDropPosition } from '../../unsorted/dropPosition';
import { createAttachedCommentReplyDraftScope, enumerateCommentReplyDraftScopesForItem } from '../../../../cards/comment/commentReplyDraftScopes';
import { type SelectionTarget } from '../../boards/nestedSelection';
import { getDragVisualInput, hasConnectedArrows, resolveDraggedItems, type PointerContext } from './pointerContext';

export function findUnsortedDragColumn(root: HTMLElement | null, point: { clientX: number; clientY: number },
  draggedItems: any[], draggedCount: number, itemById: ReadonlyMap<string, any>) {
  if (!root || !draggedCount || draggedItems.length !== draggedCount
      || !draggedItems.every(item => canBeColumnCard(item) && !item.data?.locked)) return null;
  const id = getUnsortedColumnIdAt(root, point.clientX, point.clientY);
  const column = id ? itemById.get(id) : null;
  return column?.type === 'column' && itemSection(column) === SECTION_UNSORTED && !column.data?.locked ? column : null;
}

export function canDropAtUnsortedRoot(items: any[], drag: { mixedTargets?: SelectionTarget[]; items: any[] }) {
  const canMove = (item: any) => item && !item.data?.locked
    && (itemSection(item) === SECTION_UNSORTED || hasItemCapability(item, 'unsorted'));
  if (drag.mixedTargets) return items.length === drag.items.length && items.every(canMove);
  return items.some(canMove) && items.every(item => item.type === 'arrow' || canMove(item));
}

export function useTodoDropTarget({
  boardRef, todoDropIndicatorRef, clearTodoDropIndicator
}: Pick<PointerContext,
  'boardRef' | 'todoDropIndicatorRef' | 'clearTodoDropIndicator'
>) {
  const findNestedTodoAt = useCallback((column: any, pointer: { clientX: number; clientY: number }) => {
    const list = document.elementsFromPoint(pointer.clientX, pointer.clientY)
      .map(element => element.closest('[data-todo-drop-list]'))
      .find(element => element?.closest('[data-board-item-id]')?.getAttribute('data-board-item-id') === column.id);
    const todoId = list?.getAttribute('data-todo-drop-list');
    return todoId ? column.data.cards?.find((card: any) => card.id === todoId && card.type === 'todo' && !card.data?.locked) : null;
  }, []);

  const showTodoDropIndicator = useCallback((todoId: string | null, clientY: number) => {
    const { beforeRow, afterRow } = todoId ? getTodoDropSlot(boardRef.current, todoId, clientY) : {};
    const row = beforeRow ?? afterRow;
    const position = beforeRow ? 'before' : 'after';
    const current = todoDropIndicatorRef.current;
    if (current?.row === row && current?.position === position) return;
    clearTodoDropIndicator();
    if (row) {
      row.setAttribute('data-todo-drop-position', position);
      todoDropIndicatorRef.current = { row, position };
    }
  }, [boardRef, clearTodoDropIndicator, todoDropIndicatorRef]);

  return { findNestedTodoAt, showTodoDropIndicator };
}

export function pickUpNestedCard({
  move, activeDrag, setNestedSelection, latest, handlePointerCancelRef, commentScopeChangeBlock,
  notifyTaskMoveBlocked, getItemSize, transform, worldX, worldY, boardRef, setAllItems, setItems,
  setDraggedTodoTask, setDraggedColumnCard, setSelectedItemIds, dragStateRef, setDragVisualInput,
  setDraggedIds
}: Pick<PointerContext,
  'move' | 'activeDrag' | 'setNestedSelection' | 'latest' | 'handlePointerCancelRef' |
  'commentScopeChangeBlock' | 'notifyTaskMoveBlocked' | 'getItemSize' | 'transform' | 'worldX' | 'worldY' |
  'boardRef' | 'setAllItems' | 'setItems' | 'setDraggedTodoTask' | 'setDraggedColumnCard' |
  'setSelectedItemIds' | 'dragStateRef' | 'setDragVisualInput' | 'setDraggedIds'
>) {
  // Small threshold so a click (to edit) doesn't yank the card out
  if (Math.abs(move.clientX - activeDrag.startX) + Math.abs(move.clientY - activeDrag.startY) < CARD_PICKUP_THRESHOLD) return;
  const card = activeDrag.card;
  setNestedSelection?.(null);
  const isTodoTask = activeDrag.containerType === 'todo' || activeDrag.cardItem?.type === 'todo';
  const sourceContainer = latest.current.itemById.get(activeDrag.containerId);
  const columnCardIds = !isTodoTask && activeDrag.containerType === 'column'
    ? new Set<string>(activeDrag.columnCardIds ?? [card.id]) : null;
  const pickedCards: any[] = columnCardIds
    ? (sourceContainer?.data?.cards || []).filter((candidate: any) => columnCardIds.has(candidate.id))
    : [card];
  if (columnCardIds && (sourceContainer?.data?.locked || pickedCards.length !== columnCardIds.size
      || !pickedCards.some(candidate => candidate === card)
      || pickedCards.some(candidate => candidate.data?.locked || !canBeColumnCard(candidate)))) {
    handlePointerCancelRef.current?.();
    return;
  }
  function getCardPickupSource() {
    const type = isTodoTask ? 'todo' : (card.type || 'note');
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
    const nestedCardDraftScopes = columnCardIds
      ? pickedCards.flatMap(pickedCard => [
          ...(enumerateCommentReplyDraftScopesForItem(pickedCard, { boardScope: latest.current.commentActions?.scopeKey,
            rootItemId: activeDrag.containerId, container: activeDrag.containerId }) || [null]),
          ...(enumerateCommentReplyDraftScopesForItem(pickedCard, { boardScope: latest.current.commentActions?.scopeKey }) || [null])
        ])
      : [];
    return { type, sourceCard, sourceTodo, taskComments, draggedItemId, taskDraftScopes, nestedCardDraftScopes };
  }

  const { type, sourceCard, sourceTodo, taskComments, draggedItemId, taskDraftScopes, nestedCardDraftScopes } = getCardPickupSource();
  const extractionBlockReason = isTodoTask || activeDrag.containerType === 'column'
    ? commentScopeChangeBlock([...taskDraftScopes, ...nestedCardDraftScopes]) : null;
  if (extractionBlockReason) {
    notifyTaskMoveBlocked(extractionBlockReason);
    handlePointerCancelRef.current?.();
    return;
  }
  function getPickedUpCardData(pickedCard: any, pickedType: string) {
    const noteDefaultData = toolRegistry.note.getInitialData();
    const data = isTodoTask
      ? {
          ...toolRegistry.todo.getInitialData(),
          tasks: [normalizeTodoDepths([{ ...card }])[0]],
          ...(taskComments.length ? { attachedComments: taskComments } : {}),
          width: sourceCard?.data?.width || sourceContainer?.data.width || toolRegistry.todo.getInitialData().width
        }
      : pickedType === 'note'
        ? {
            ...noteDefaultData,
            ...normalizeNoteData(pickedCard.data || {}),
            widthGU: pickedCard.data?.widthGU,
            autoHeight: pickedCard.data?.autoHeight,
            width: Number.isFinite(pickedCard.data?.width) && pickedCard.data.width > 0
              ? pickedCard.data.width
              : (Number.isFinite(pickedCard.data?.widthGU) && pickedCard.data.widthGU > 0
                ? noteDefaultData.width
                : getDefaultItemDimensions('note').width)
          }
        : (pickedCard.data || noteDefaultData);
    return data;
  }

  const data = getPickedUpCardData(card, type);
  const { w, h } = getItemSize({ type, data });
  const sourceRect = (activeDrag.todoTaskRow || activeDrag.columnCardRow)?.getBoundingClientRect();
  const grabX = sourceRect ? Math.max(0, Math.min(w, (activeDrag.startX - sourceRect.left) / transform.scale)) : w / 2;
  const grabY = sourceRect ? Math.max(0, Math.min(h, (activeDrag.startY - sourceRect.top) / transform.scale)) : h / 2;
  const x = worldX - grabX;
  const y = worldY - grabY;
  const draggedItem = { id: draggedItemId, type, x, y, section: SECTION_CANVAS, data };
  const columnRows = new Map<string, HTMLElement>();
  const sourceList = activeDrag.columnCardRow?.parentElement;
  if (sourceList && columnCardIds) {
    for (const element of sourceList.children) {
      if (element instanceof HTMLElement && element.dataset.columnCardId && columnCardIds.has(element.dataset.columnCardId)) {
        columnRows.set(element.dataset.columnCardId, element);
      }
    }
  }
  const draggedItems = pickedCards.map((pickedCard, index) => {
    if (pickedCard.id === card.id) return { item: draggedItem, width: w, height: h };
    const pickedType = pickedCard.type || 'note';
    const pickedData = getPickedUpCardData(pickedCard, pickedType);
    const { w: width, h: height } = getItemSize({ type: pickedType, data: pickedData });
    const rect = columnRows.get(pickedCard.id)?.getBoundingClientRect();
    const dx = rect && sourceRect ? (rect.left - sourceRect.left) / transform.scale : 0;
    const dy = rect && sourceRect ? (rect.top - sourceRect.top) / transform.scale : (index + 1) * (h + 8);
    return {
      item: { id: pickedCard.id, type: pickedType, x: x + dx, y: y + dy, section: SECTION_CANVAS, data: pickedData },
      width, height
    };
  });
  activeDrag.legacyCurvePromotions = captureLegacyLineCurves(latest.current.allItems, pickedCards.map(pickedCard => pickedCard.id), {
    board: boardRef.current, transform, getDimensions: latest.current.getItemDimensions,
    cache: latest.current.columnLineCache, interfaceScale: latest.current.interfaceScale
  });
  function getPickupPlaceholder() {
    const columnSlots = columnRows.size ? sourceContainer.data.cards.flatMap((candidate: any, index: number) => {
      const row = columnRows.get(candidate.id);
      const height = row ? parseFloat(getComputedStyle(row).height) : 0;
      return height > 0 ? [{ card: candidate, index, height }] : [];
    }) : [];
    const sourceTasks = activeDrag.todoTaskRow ? normalizeTodoTasks(sourceTodo?.data?.tasks) ?? [] : [];
    const taskIndex = sourceTasks.findIndex(task => task.id === card.id);
    const taskSlot = taskIndex < 0 ? null : {
      todoId: sourceTodo.id,
      containerId: activeDrag.containerId,
      task: sourceTasks[taskIndex],
      index: taskIndex,
      height: parseFloat(getComputedStyle(activeDrag.todoTaskRow).height),
      placeholderId: activeDrag.rollbackPlaceholderTask.id,
      depths: new Map(sourceTasks.map(task => [task.id, task.depth]))
    };
    return { columnSlots, taskSlot };
  }

  const { columnSlots, taskSlot } = getPickupPlaceholder();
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
    } else if (columnCardIds) {
      const liveContainer = prev.find((item: any) => item.id === activeDrag.containerId && item.type === 'column');
      const liveCards = liveContainer?.data?.cards?.filter((candidate: any) => columnCardIds.has(candidate.id));
      if (liveContainer?.data?.locked || liveCards?.length !== pickedCards.length
          || liveCards.some((candidate: any, index: number) => candidate !== pickedCards[index])) {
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
      if (columnCardIds) return { ...i, data: { ...i.data, cards: (i.data.cards || []).filter((c: any) => !columnCardIds.has(c.id)) } };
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
    .concat(draggedItems.map(({ item }) => item)));
  };
  const updated = activeDrag.sourceSection === SECTION_UNSORTED
    ? setAllItems(removeCardAndAppendItem) : setItems(removeCardAndAppendItem);
  if (extractionGuardFailure || updated === false) {
    notifyTaskMoveBlocked(extractionGuardFailure || 'stale');
    handlePointerCancelRef.current?.();
    return;
  }
  if (taskSlot) setDraggedTodoTask(taskSlot);
  if (columnSlots.length) setDraggedColumnCard({ columnId: activeDrag.containerId, slots: columnSlots });
  setSelectedItemIds([]);
  dragStateRef.current = {
    ...activeDrag,
    type: 'drag',
    startX: move.clientX,
    startY: move.clientY,
    startWorld: { x: worldX, y: worldY },
    items: draggedItems.map(({ item, width, height }) => ({
      id: item.id, startX: item.x, startY: item.y, width, height, section: SECTION_CANVAS
    })),
    itemSnapshotsById: new Map(draggedItems.map(({ item }) => [item.id, item])),
    directDomDrag: isTodoTask || !hasConnectedArrows(latest.current.allItems, new Set(draggedItems.map(({ item }) => item.id))),
    livePositions: new Map<string, { x: number; y: number }>(),
    anchorId: getDragMotionAnchor(draggedItems.map(({ item }) => item))?.id ?? null,
    promoted: activeDrag.sourceSection === SECTION_UNSORTED,
    unsortedIds: [],
    hasDuplicated: false
  };
  setDragVisualInput?.(getDragVisualInput(dragStateRef.current));
  setDraggedIds(new Set(draggedItems.map(({ item }) => item.id)));
  return;
}

export function hoverDropTargets({
  activeDrag, latest, move, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setUnsortedItemDropPreview,
  findItemAt, worldX, worldY, findNestedTodoAt, boardRef, setDropTargetColumnId, showTodoDropIndicator
}: Pick<PointerContext,
  'activeDrag' | 'latest' | 'move' | 'setIsDraggingOverTrash' | 'setIsDraggingOverUnsorted' |
  'setUnsortedItemDropPreview' | 'findItemAt' | 'worldX' | 'worldY' | 'findNestedTodoAt' | 'boardRef' |
  'setDropTargetColumnId' | 'showTodoDropIndicator'
>) {
  const draggedIds = new Set<string>(activeDrag.items.map((item: any) => item.id));
  const draggedTopItems = resolveDraggedItems(latest.current.itemById, activeDrag);
  const unsortedEl = activeDrag.unsortedEl?.isConnected ? activeDrag.unsortedEl : document.getElementById('unsorted-dropzone');
  const unsortedColumn = findUnsortedDragColumn(unsortedEl, move, draggedTopItems, draggedIds.size, latest.current.itemById);
  function hoverTrash() {
    const trashRect = activeDrag.trashRect ?? document.getElementById('sidebar-trash')?.getBoundingClientRect() ?? null;
    if (trashRect) {
      const isOver = move.clientX >= trashRect.left && move.clientX <= trashRect.right &&
                     move.clientY >= trashRect.top && move.clientY <= trashRect.bottom;
      if (isOver !== activeDrag.lastOverTrash) {
        activeDrag.lastOverTrash = isOver;
        setIsDraggingOverTrash(isOver);
      }
    }
  }

  hoverTrash();

  function hoverUnsorted() {
    // The unsorted pill (closed) or panel (open), whichever is rendered
    const unsortedRect = unsortedEl?.getBoundingClientRect();
    if (unsortedEl && unsortedRect) {
      const canMoveDraggedToUnsorted = !unsortedColumn && canDropAtUnsortedRoot(draggedTopItems, activeDrag);
      const isOver = canMoveDraggedToUnsorted
        && move.clientX >= unsortedRect.left && move.clientX <= unsortedRect.right
        && move.clientY >= unsortedRect.top && move.clientY <= unsortedRect.bottom;
      if (isOver !== activeDrag.lastOverUnsorted) {
        activeDrag.lastOverUnsorted = isOver;
        setIsDraggingOverUnsorted(isOver);
      }
      const unsortedPosition = isOver
        ? getUnsortedDropPosition(unsortedEl, move.clientY, draggedIds)
        : null;
      const slots = activeDrag.unsortedSlots;
      const originalSlot = slots?.length === draggedIds.size && slots.every((slot: any, offset: number) =>
        slot.index === (unsortedPosition?.index ?? -1) + offset);
      if (isOver || activeDrag.hadUnsortedPreview) {
        activeDrag.hadUnsortedPreview = Boolean(unsortedPosition);
        setUnsortedItemDropPreview?.((current: any) => {
          if (!unsortedPosition || originalSlot) return current === null ? current : null;
          const next = unsortedPosition.empty
            ? { empty: true }
            : { empty: false, lineTop: unsortedPosition.lineTop, lineLeft: unsortedPosition.lineLeft, lineWidth: unsortedPosition.lineWidth };
          return current?.empty === next.empty && current?.lineTop === next.lineTop
            && current?.lineLeft === next.lineLeft && current?.lineWidth === next.lineWidth ? current : next;
        });
      }
    }
  }

  hoverUnsorted();

  function hoverBoardItems() {
    // Highlight the column under the pointer that would absorb the dragged cards
    const completeDraggedGroup = draggedTopItems.length === draggedIds.size;
    function hoverSpecialDropTargets() {
      const imageTargetReady = completeDraggedGroup && draggedTopItems.length === 1 && draggedTopItems[0].type === 'file'
        ? latest.current.imageReplacementDrop?.hover(activeDrag, draggedTopItems[0], move.clientX, move.clientY)
        : (latest.current.imageReplacementDrop?.clear(), false);
      const commentTargetReady = completeDraggedGroup && draggedTopItems.length === 1 && draggedTopItems[0].type === 'comment'
        ? latest.current.commentActions?.hoverStandaloneComment?.(activeDrag, draggedTopItems[0], move.clientX, move.clientY)
        : (latest.current.commentActions?.clearStandaloneCommentHover?.(), false);
      const boardTargetReady = !activeDrag.lastOverTrash && !imageTargetReady && !commentTargetReady && completeDraggedGroup
        ? Boolean(latest.current.boardItemDrop?.hover?.(activeDrag, draggedTopItems, move.clientX, move.clientY))
        : (latest.current.boardItemDrop?.clear?.(), false);
      if (boardTargetReady) {
        if (activeDrag.lastOverUnsorted) {
          activeDrag.lastOverUnsorted = false;
          setIsDraggingOverUnsorted(false);
        }
        if (activeDrag.hadUnsortedPreview) {
          activeDrag.hadUnsortedPreview = false;
          setUnsortedItemDropPreview?.(null);
        }
      }
      return { imageTargetReady, commentTargetReady, boardTargetReady };
    }

    const { imageTargetReady, commentTargetReady, boardTargetReady } = hoverSpecialDropTargets();
    function hoverColumnOrTodo() {
      const canHoverCard = () => !activeDrag.lastOverTrash && !activeDrag.lastOverUnsorted && !boardTargetReady;
      const hoverColumn = canHoverCard() && (unsortedColumn || (completeDraggedGroup && draggedTopItems.every(canBeColumnCard)
        && findItemAt(worldX, worldY, (i: any) => i.type === 'column' && !i.data?.locked && !draggedIds.has(i.id))));
      const isDraggingTodo = !activeDrag.mixedTargets && completeDraggedGroup && draggedTopItems.every((i: any) => i.type === 'todo');
      const nestedTodo = hoverColumn && !unsortedColumn && isDraggingTodo && activeDrag.todoTaskRow && findNestedTodoAt(hoverColumn, move);
      const hoverTodo = nestedTodo || (canHoverCard() && !hoverColumn && isDraggingTodo
        && findItemAt(worldX, worldY, (i: any) => i.type === 'todo' && !draggedIds.has(i.id)));
      const nextDropTargetId = commentTargetReady || imageTargetReady || boardTargetReady ? null : (nestedTodo ? null : hoverColumn?.id) || hoverTodo?.id || null;
      const columnIndex = hoverColumn && nextDropTargetId === hoverColumn.id
        ? getColumnDropSlot(unsortedColumn ? unsortedEl : boardRef.current, hoverColumn.id, move.clientY, draggedIds).index
        : null;
      setDropTargetColumnId(nextDropTargetId, columnIndex);
      if (hoverTodo?.id || activeDrag.hadTodoIndicator) {
        activeDrag.hadTodoIndicator = Boolean(hoverTodo?.id);
        showTodoDropIndicator(hoverTodo?.id || null, move.clientY);
      }
    }

    hoverColumnOrTodo();
  }

  hoverBoardItems();
}
