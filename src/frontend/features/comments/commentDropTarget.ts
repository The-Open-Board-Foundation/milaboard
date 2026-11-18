import { isDocumentDetailView } from '../../../shared/domain/documentContent';
import { supportsAttachedComments } from '../../../shared/domain/itemTypes';

export const canAttachComment = (item: any) => supportsAttachedComments(item)
  && (item.type !== 'document' || isDocumentDetailView(item.data));

export const findCommentDropTarget = (items: any, target: any) => {
  if (!(target instanceof Element)) return null;
  const taskNode = target.closest('[data-todo-task-id]');
  const taskId = taskNode?.getAttribute('data-todo-task-id');
  const cardNode = target.closest('[data-column-card-id]');
  if (cardNode) {
    const columnNode = cardNode.closest('[data-board-item-id], [data-unsorted-item-id]');
    const columnId = columnNode?.getAttribute('data-board-item-id') || columnNode?.getAttribute('data-unsorted-item-id');
    const column = items.find((item: any) => item.id === columnId && item.type === 'column');
    const item = column?.data?.cards?.find((card: any) => card.id === cardNode.getAttribute('data-column-card-id'));
    if (!canAttachComment(item)) return null;
    if (taskId) return item.type === 'todo' && item.data?.tasks?.some((task: any) => task.id === taskId)
      ? { item, node: taskNode, columnId, taskId } : null;
    return { item, node: cardNode, columnId };
  }
  const node = target.closest('[data-board-item-id], [data-unsorted-item-id]');
  const id = node?.getAttribute('data-board-item-id') || node?.getAttribute('data-unsorted-item-id');
  const item = items.find((entry: any) => entry.id === id);
  if (taskId) return item?.type === 'todo' && item.data?.tasks?.some((task: any) => task.id === taskId)
    ? { item, node: taskNode, columnId: null, taskId } : null;
  if (item?.type === 'column' && target.closest('[data-column-comment-drop-area]')?.getAttribute('data-column-comment-drop-area') !== item.id) return null;
  return canAttachComment(item) ? { item, node, columnId: null } : null;
};
