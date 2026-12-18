import { settleCardDrop } from './pointerCardDrag';
import { clearPendingDirectDragMotion } from '../useDragVisualMotion';
import { keepRenderableArrows } from '../../../lib/items';
import { createId } from '../../../../shared/id';
import { normalizeTodoDepths } from '../../../../shared/domain/todoContent';
import { SECTION_UNSORTED, itemSection } from '../../../../shared/domain/itemSections';
import { canBeColumnCard } from '../../../../shared/domain/itemTypes';
import { keepSectionRenderableArrows } from '../../../../shared/domain/boardItems';
import { getColumnDropSlot, getTodoDropSlot, insertAtColumnDropSlot } from './geometry';
import { restoreCancelledInteraction } from './boardState';
import { getUnsortedDropPosition } from '../../unsorted/dropPosition';
import { createAttachedCommentReplyDraftScope, enumerateCommentReplyDraftScopesForItem } from '../../../../cards/comment/commentReplyDraftScopes';
import { makeNestedSelection } from '../../boards/nestedSelection';
import { resolveDraggedItems, type PointerContext } from './pointerContext';
import { findUnsortedDragColumn, canDropAtUnsortedRoot } from './pointerContainerDrag';

const avoidTaskIdCollisions = (existingTasks: any, incomingTasks: any) => {
  const usedIds = new Set<any>((existingTasks || []).map((task: any) => task?.id).filter((id: any): boolean => typeof id === 'string'));
  return incomingTasks.map((task: any) => {
    if (typeof task?.id === 'string' && !usedIds.has(task.id)) {
      usedIds.add(task.id);
      return task;
    }
    let id;
    do { id = createId(); } while (usedIds.has(id));
    usedIds.add(id);
    return { ...task, id };
  });
};

export function commitCardDrop({
  activeDrag, latest, e, clearTodoDropIndicator, dragStateRef, setSelectedItemIds, setNestedSelection,
  finishInteraction, onDragEnd, setIsDraggingOverTrash, setIsDraggingOverUnsorted,
  setUnsortedItemDropPreview, setDropTargetColumnId, setSelectionBox, setCursorMode, isPointerOverElement,
  deleteItems, takeDragForTransfer, resetDragUi, handlePointerCancelRef, moveItemsToUnsorted, toWorld,
  findItemAt, findNestedTodoAt, commentScopeChangeBlock, notifyTaskMoveBlocked, boardRef, setAllItems,
  setItems, revealUnsortedDrop, setEditingItemId
}: Pick<PointerContext,
  'activeDrag' | 'latest' | 'e' | 'clearTodoDropIndicator' | 'dragStateRef' | 'setSelectedItemIds' |
  'setNestedSelection' | 'finishInteraction' | 'onDragEnd' | 'setIsDraggingOverTrash' |
  'setIsDraggingOverUnsorted' | 'setUnsortedItemDropPreview' | 'setDropTargetColumnId' | 'setSelectionBox' |
  'setCursorMode' | 'isPointerOverElement' | 'deleteItems' | 'takeDragForTransfer' | 'resetDragUi' |
  'handlePointerCancelRef' | 'moveItemsToUnsorted' | 'toWorld' | 'findItemAt' | 'findNestedTodoAt' |
  'commentScopeChangeBlock' | 'notifyTaskMoveBlocked' | 'boardRef' | 'setAllItems' | 'setItems' |
  'revealUnsortedDrop' | 'setEditingItemId'
>) {
  const unsortedRoot = activeDrag?.type === 'drag' ? document.getElementById('unsorted-dropzone') : null;
  const draggedTopItems = activeDrag?.type === 'drag' ? resolveDraggedItems(latest.current.itemById, activeDrag) : [];
  const unsortedColumn = findUnsortedDragColumn(unsortedRoot, e, draggedTopItems, activeDrag?.items?.length, latest.current.itemById);
  function dropOnWorkspaceTarget() {
    function finishItemTargetDrop(clearSelection: boolean) {
      latest.current.boardItemDrop?.clear?.();
      clearTodoDropIndicator();
      dragStateRef.current = null;
      if (clearSelection) {
        setSelectedItemIds([]);
        setNestedSelection?.(null);
      }
      finishInteraction(activeDrag);
      onDragEnd?.();
      setIsDraggingOverTrash(false);
      setIsDraggingOverUnsorted(false);
      setUnsortedItemDropPreview?.(null);
      setDropTargetColumnId(null);
      setSelectionBox(null);
      setCursorMode('auto');
    }

    const droppedOnTrash = activeDrag?.type === 'drag' && isPointerOverElement('sidebar-trash', e);
    const droppedOnUnsorted = activeDrag?.type === 'drag' && !unsortedColumn && isPointerOverElement('unsorted-dropzone', e);

    if (droppedOnTrash) {
      latest.current.boardItemDrop?.clear?.();
      clearTodoDropIndicator();
      deleteItems(activeDrag.items.map((item: any) => item.id));
      setIsDraggingOverTrash(false);
      setIsDraggingOverUnsorted(false);
      setUnsortedItemDropPreview?.(null);
      setDropTargetColumnId(null);
      dragStateRef.current = null;
      finishInteraction(activeDrag);
      setSelectionBox(null);
      setCursorMode('auto');
      onDragEnd?.();
      return true;
    }

    if (activeDrag?.type === 'drag' && latest.current.commentActions?.dropStandaloneComment?.(activeDrag, e.clientX, e.clientY)) {
      finishItemTargetDrop(true);
      return true;
    }

    if (activeDrag?.type === 'drag' && latest.current.imageReplacementDrop?.drop(activeDrag, e.clientX, e.clientY)) {
      finishItemTargetDrop(false);
      return true;
    }

    // Dropping onto a board card, shortcut, or breadcrumb moves the dragged items into that board's Unsorted section.
    const boardDrop = activeDrag?.type === 'drag'
      ? latest.current.boardItemDrop?.drop?.(activeDrag, draggedTopItems, e.clientX, e.clientY)
      : null;
    if (boardDrop) {
      clearPendingDirectDragMotion();
      clearTodoDropIndicator();
      const moveRequests = takeDragForTransfer(activeDrag);
      resetDragUi(activeDrag);
      void latest.current.boardItemDrop?.move?.({ items: moveRequests, boardId: boardDrop.boardId });
      return true;
    }

    function dropOnUnsorted() {
      // Dropping onto the Unsorted pill/panel moves the dragged items there
      if (droppedOnUnsorted) {
        if (!canDropAtUnsortedRoot(draggedTopItems, activeDrag)) {
          handlePointerCancelRef.current?.();
          return true;
        }
        const ids = activeDrag.items.map((item: any) => item.id);
        const unsortedRoot = document.getElementById('unsorted-dropzone');
        const insertion = getUnsortedDropPosition(unsortedRoot, e.clientY, new Set<any>(ids));
        if (activeDrag.mixedTargets && !moveItemsToUnsorted?.(ids, insertion?.beforeId ?? null, true, Boolean(insertion))) {
          handlePointerCancelRef.current?.();
          return true;
        }
        clearTodoDropIndicator();
        dragStateRef.current = null;
        if (!activeDrag.mixedTargets) moveItemsToUnsorted?.(ids, insertion?.beforeId, false, Boolean(insertion));
        setUnsortedItemDropPreview?.(null);
        finishInteraction(activeDrag);
        onDragEnd?.();
        setIsDraggingOverUnsorted(false);
        setUnsortedItemDropPreview?.(null);
        setDropTargetColumnId(null);
        setSelectionBox(null);
        setCursorMode('auto');
        return true;
      }
    }

    if (dropOnUnsorted()) return true;
  }

  if (dropOnWorkspaceTarget()) return true;

  // Dropping cards onto a column absorbs them
  function dropOnCanvas() {
    if (activeDrag?.type === 'drag') {
      const { x: worldX, y: worldY } = toWorld(e);

      const draggedIds = new Set<string>(activeDrag.items.map((i: any) => i.id));
      const canAbsorbGroup = draggedTopItems.length === draggedIds.size && draggedTopItems.length > 0
        && draggedTopItems.every(canBeColumnCard);
      const targetColumn = unsortedColumn || (canAbsorbGroup && findItemAt(worldX, worldY,
        (i: any) => i.type === 'column' && !i.data?.locked && !draggedIds.has(i.id)));

      const nestedTodo = targetColumn && !unsortedColumn && activeDrag.todoTaskRow && draggedTopItems.every((item: any) => item.type === 'todo')
        && findNestedTodoAt(targetColumn, e);
      if (targetColumn && !nestedTodo) {
        function absorbIntoColumnTarget() {
          const columnDraftScopes = draggedTopItems.flatMap((item: any) => {
            const sourceScopes = enumerateCommentReplyDraftScopesForItem(item, { boardScope: latest.current.commentActions?.scopeKey });
            const destinationScopes = enumerateCommentReplyDraftScopesForItem(item, { boardScope: latest.current.commentActions?.scopeKey,
              rootItemId: targetColumn.id, container: targetColumn.id });
            return sourceScopes === null || destinationScopes === null ? [null] : [...sourceScopes, ...destinationScopes];
          });
          const columnBlockReason = commentScopeChangeBlock(columnDraftScopes);
          if (columnBlockReason) {
            notifyTaskMoveBlocked(columnBlockReason);
            handlePointerCancelRef.current?.();
            return true;
          }
          const slot = getColumnDropSlot(unsortedColumn ? unsortedRoot : boardRef.current, targetColumn.id, e.clientY, draggedIds);
          const useAllSections = Boolean(unsortedColumn || activeDrag.promoted
            || draggedTopItems.some(item => itemSection(item) === SECTION_UNSORTED));
          let columnGuardFailure = null;
          let unchangedOrder = false;
          const absorbIntoColumn = (prev: any) => {
            const absorbable = prev.filter((item: any) => draggedIds.has(item.id));
            const destination = prev.find((item: any) => item.id === targetColumn.id && item.type === 'column');
            const liveById = new Map<any, any>(absorbable.map((item: any) => [item.id, item]));
            const orderedLiveItems = draggedTopItems.map((item: any) => liveById.get(item.id));
            if (!destination || destination.data?.locked || itemSection(destination) !== itemSection(targetColumn)
                || absorbable.length !== draggedIds.size
                || orderedLiveItems.some((item: any) => !item || item.data?.locked || !canBeColumnCard(item))) {
              columnGuardFailure = 'stale';
              return prev;
            }
            const currentScopes = orderedLiveItems.flatMap((item: any) => {
              const sourceScopes = enumerateCommentReplyDraftScopesForItem(item, { boardScope: latest.current.commentActions?.scopeKey });
              const destinationScopes = enumerateCommentReplyDraftScopesForItem(item, { boardScope: latest.current.commentActions?.scopeKey,
                rootItemId: targetColumn.id, container: targetColumn.id });
              return sourceScopes === null || destinationScopes === null ? [null] : [...sourceScopes, ...destinationScopes];
            });
            if (JSON.stringify(currentScopes) !== JSON.stringify(columnDraftScopes)) {
              columnGuardFailure = 'stale';
              return prev;
            }
            const currentBlock = commentScopeChangeBlock(currentScopes);
            if (currentBlock) {
              columnGuardFailure = currentBlock;
              return prev;
            }
            const absorbedIds = new Set<any>(absorbable.map((item: any) => item.id));
            const isColumnReorder = activeDrag.columnCardRow && activeDrag.containerId === destination.id;
            const originalCards = isColumnReorder
              ? (activeDrag.allItemsBefore || activeDrag.itemsBefore)?.find((item: any) => item.id === destination.id)?.data?.cards
              : undefined;
            const originalsById = new Map<string, any>(originalCards?.map((card: any) => [card.id, card]));
            // Keep the original ids so nested boards retain their children.
            const absorbableById = new Map<any, any>(absorbable.map((item: any) => [item.id, item]));
            const newCards = activeDrag.items.map((dragItem: any) => absorbableById.get(dragItem.id)).filter(Boolean).map((item: any) => {
              const original = originalsById.get(item.id) ?? activeDrag.originalMixedCards?.get(item.id);
              if (original) return original;
              const card = { ...item };
              delete card.x;
              delete card.y;
              delete card.section;
              return card;
            });
            const cards = insertAtColumnDropSlot(destination.data.cards || [], newCards, slot);
            if (originalCards?.length === cards.length && cards.every((card, index) => card.id === originalCards[index].id)) {
              unchangedOrder = true;
              return restoreCancelledInteraction(prev, useAllSections
                ? { ...activeDrag, itemsBefore: activeDrag.allItemsBefore } : activeDrag);
            }
            const next = prev
              .filter((item: any) => !absorbedIds.has(item.id))
              .map((item: any) => item.id === destination.id
                ? { ...item, data: { ...item.data, cards } }
                : item);
            return useAllSections ? keepSectionRenderableArrows(next) : keepRenderableArrows(next);
          };
          const updated = useAllSections ? setAllItems(absorbIntoColumn) : setItems(absorbIntoColumn);
          if (columnGuardFailure || updated === false) {
            notifyTaskMoveBlocked(columnGuardFailure || 'stale');
            handlePointerCancelRef.current?.();
            return true;
          }
          const groupIds = activeDrag.mixedTargets ? activeDrag.items.map((item: any) => item.id) : activeDrag.columnCardIds;
          if (unsortedColumn && !slot.prepend && !unchangedOrder) {
            revealUnsortedDrop(activeDrag.items[0].id, targetColumn.id);
          }
          if (slot.prepend) {
            setSelectedItemIds([]);
            setNestedSelection?.(null);
            setEditingItemId(null);
          } else if (groupIds) {
            const selection = makeNestedSelection(targetColumn.id, groupIds);
            const primaryId = activeDrag.nestedSelectionBefore?.cardId;
            setSelectedItemIds([]);
            setNestedSelection?.(selection && groupIds.includes(primaryId)
              ? { ...selection, cardId: primaryId } : selection);
          } else {
            setSelectedItemIds([targetColumn.id]);
          }
        }

        if (absorbIntoColumnTarget()) return true;
        return false;
      } else {
        function isOriginalTodo(targetTodo: any) {
          return nestedTodo
            ? activeDrag.containerId === targetColumn.id && activeDrag.sourceCardId === targetTodo.id
            : activeDrag.containerId === targetTodo.id && !activeDrag.sourceCardId;
        }

        function getTasksToInsert(targetTodo: any, draggedTodos: any[]) {
          const incomingTasks = draggedTodos.flatMap((item: any) => item.data.tasks || []);
          const isSourceTodo = isOriginalTodo(targetTodo);
          const destinationTasks = (targetTodo.data.tasks || []).filter((task: any) =>
            !isSourceTodo || task.id !== activeDrag.rollbackPlaceholderTask?.id);
          return { destinationTasks, tasksToInsert: avoidTaskIdCollisions(destinationTasks, incomingTasks) };
        }

        function absorbIntoTodoTarget() {
          // To-do cards absorb tasks from another to-do card. This is also how
          // a task pulled out of a list is returned to that list or moved into a
          // different one.
          const draggedTodos = !activeDrag.mixedTargets && draggedTopItems.length > 0 && draggedTopItems.every((item: any) => item.type === 'todo')
            ? draggedTopItems
            : [];
          const targetTodo = nestedTodo || (draggedTodos.length > 0 && findItemAt(
            worldX,
            worldY,
            (item: any) => item.type === 'todo' && !draggedIds.has(item.id)
          ));

          if (targetTodo) {
            const absorbedIds = new Set<any>(draggedIds);
            const { destinationTasks, tasksToInsert } = getTasksToInsert(targetTodo, draggedTodos);
            let taskOffset = 0;
            const taskIdRemaps = draggedTodos.map((item: any) => {
              const taskIds = new Map<any, any>((item.data.tasks || []).map((task: any, index: any) => [task.id, tasksToInsert[taskOffset + index]?.id || task.id]));
              taskOffset += (item.data.tasks || []).length;
              return taskIds;
            });
            const malformedSourceComments = draggedTodos.some((item: any) => Object.hasOwn(item.data || {}, 'attachedComments')
              && (!Array.isArray(item.data.attachedComments) || item.data.attachedComments.some((thread: any) => !thread
                || thread.type !== 'comment' || typeof thread.id !== 'string' || !thread.id.trim())));
            const incomingCommentPairs = draggedTodos.flatMap((item: any, sourceIndex: any) => (item.data.attachedComments || []).map((thread: any) => ({
              sourceItem: item,
              thread,
              destinationTaskId: thread.taskId ? taskIdRemaps[sourceIndex].get(thread.taskId) || thread.taskId : null
            })));
            const incomingComments = incomingCommentPairs.map(({ thread, destinationTaskId }: any) => thread.taskId
              ? { ...thread, taskId: destinationTaskId } : thread);
            const mergeDraftScopes = incomingCommentPairs.flatMap(({ sourceItem, thread, destinationTaskId }: any) => [
              createAttachedCommentReplyDraftScope({ boardScope: latest.current.commentActions?.scopeKey,
                rootItemId: sourceItem.id, hostItemId: sourceItem.id, threadId: thread.id, taskId: thread.taskId ?? null }),
              createAttachedCommentReplyDraftScope({ boardScope: latest.current.commentActions?.scopeKey,
                rootItemId: nestedTodo ? targetColumn.id : targetTodo.id, hostItemId: targetTodo.id,
                container: nestedTodo ? targetColumn.id : null, threadId: thread.id, taskId: destinationTaskId })
            ]);
            const mergeBlockReason = malformedSourceComments ? 'stale' : commentScopeChangeBlock(mergeDraftScopes);
            if (mergeBlockReason) {
              notifyTaskMoveBlocked(mergeBlockReason);
              handlePointerCancelRef.current?.();
              return true;
            }

            const { index: insertionIndex } = getTodoDropSlot(boardRef.current, targetTodo.id, e.clientY);

            let mergeGuardFailure = null;
            const absorbIntoTodo = (prev: any) => {
              const liveDragged = prev.filter((item: any) => absorbedIds.has(item.id));
              const liveTarget = nestedTodo
                ? prev.find((item: any) => item.id === targetColumn.id && item.type === 'column')?.data.cards
                  ?.find((card: any) => card.id === targetTodo.id && card.type === 'todo')
                : prev.find((item: any) => item.id === targetTodo.id && item.type === 'todo');
              const sameSourceTasks = liveDragged.length === draggedIds.size
                && liveDragged.every((item: any) => {
                  const snapshot = draggedTodos.find((source: any) => source.id === item.id);
                  return item.type === 'todo' && snapshot && item.data?.tasks === snapshot.data?.tasks;
                });
              if (!liveTarget || liveDragged.length !== draggedIds.size || !sameSourceTasks
                  || liveDragged.some((item: any) => item.type !== 'todo')
                  || liveTarget.data?.tasks !== targetTodo.data?.tasks
                  || liveTarget.data?.attachedComments !== targetTodo.data?.attachedComments
                  || incomingCommentPairs.some(({ sourceItem, thread }: any) => {
                    const liveSource = liveDragged.find((item: any) => item.id === sourceItem.id);
                    return !Array.isArray(liveSource?.data?.attachedComments)
                      || !liveSource.data.attachedComments.some((current: any) => current === thread);
                  })) {
                mergeGuardFailure = 'stale';
                return prev;
              }
              const currentBlock = commentScopeChangeBlock(mergeDraftScopes);
              if (currentBlock) {
                mergeGuardFailure = currentBlock;
                return prev;
              }
              const nextTasks = [...destinationTasks];
              nextTasks.splice(insertionIndex, 0, ...tasksToInsert);
              const updatedTodo = { ...liveTarget, data: { ...liveTarget.data, tasks: normalizeTodoDepths(nextTasks),
                ...(incomingComments.length ? { attachedComments: [...(liveTarget.data.attachedComments || []), ...incomingComments] } : {}) } };
              const next = prev
                .filter((item: any) => !absorbedIds.has(item.id))
                .map((item: any) => {
                  if (!nestedTodo) return item.id === liveTarget.id ? updatedTodo : item;
                  if (item.id !== targetColumn.id) return item;
                  const cards = item.data.cards.map((card: any) => card === liveTarget ? updatedTodo : card);
                  return { ...item, data: { ...item.data, cards } };
                });
              return activeDrag.promoted ? keepSectionRenderableArrows(next) : keepRenderableArrows(next);
            };
            if (activeDrag.promoted) setAllItems(absorbIntoTodo);
            else setItems(absorbIntoTodo);
            if (mergeGuardFailure) {
              notifyTaskMoveBlocked(mergeGuardFailure);
              handlePointerCancelRef.current?.();
              return true;
            }
            setSelectedItemIds([nestedTodo ? targetColumn.id : targetTodo.id]);
            if (nestedTodo) setNestedSelection?.({ columnId: targetColumn.id, cardId: targetTodo.id });
          }
        }

        if (absorbIntoTodoTarget()) return true;
      }

      settleCardDrop({ activeDrag, latest, setAllItems, setItems, setSelectedItemIds, draggedIds });
    }
  }
  return dropOnCanvas();
}
