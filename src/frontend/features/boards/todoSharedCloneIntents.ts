import { isSafeCrossOwnerTodoCopyItem } from '../../../shared/domain/todoSharedClone';

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isId = (value: any) => typeof value === 'string' && ID_PATTERN.test(value);

export const isValidTodoSharedCloneSource = (source: any, destinationOwnerId: any) => isObject(source)
  && Object.keys(source).every(key => ['boardId', 'namespace', 'ownerUserId', 'sourceItemId', 'sourceContainerId', 'tasks'].includes(key))
  && isId(source.boardId) && source.namespace === 'shared'
  && isId(source.ownerUserId) && source.ownerUserId !== destinationOwnerId
  && isId(source.sourceItemId)
  && (source.sourceContainerId === null || isId(source.sourceContainerId))
  && Array.isArray(source.tasks) && source.tasks.length <= 5000
  && new Set<any>(source.tasks.map((task: any) => task?.sourceTaskId)).size === source.tasks.length
  && new Set<any>(source.tasks.map((task: any) => task?.targetTaskId)).size === source.tasks.length
  && source.tasks.every((task: any) => isObject(task) && Object.keys(task).length === 2
    && isId(task.sourceTaskId) && isId(task.targetTaskId) && task.sourceTaskId !== task.targetTaskId);

export const isSafeNewTodoSharedClone = (source: any, target: any) => isSafeCrossOwnerTodoCopyItem(source)
  && isSafeCrossOwnerTodoCopyItem(target)
  && source.data.tasks.length === target.data.tasks.length;

export const pruneTodoSharedCloneSources = (sources: any, desired: any, baseline: any) => {
  const todos = (items: any) => new Set<any>((items || []).flatMap((item: any) => [
    ...(item?.type === 'todo' ? [item.id] : []),
    ...(item?.type === 'column' ? (item.data?.cards || []).filter((card: any) => card?.type === 'todo').map((card: any) => card.id) : [])
  ]));
  const desiredIds = todos(desired);
  const baselineIds = todos(baseline);
  const next = Object.create(null);
  for (const [itemId, source] of Object.entries<any>(sources || {})) {
    if (desiredIds.has(itemId) && !baselineIds.has(itemId)) next[itemId] = source;
  }
  return next;
};

export const sameTodoSharedCloneSource = (left: any, right: any) => JSON.stringify(left) === JSON.stringify(right);
