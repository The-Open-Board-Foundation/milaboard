import { MAX_TODO_ASSIGNEES, validateTodoContent } from '../../../shared/domain/todoContent';
import { MAX_CLONE_SUBTREE_ITEMS } from '../../../shared/domain/limits';

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isId = (value: any) => typeof value === 'string' && ID_PATTERN.test(value);
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const same = (left: any, right: any) => JSON.stringify(left) === JSON.stringify(right);

export function pairTodoAssignmentClones(sourceItems: any, cloneItems: any, {
  sourceBoardId, namespace, ownerUserId, sourceContainerId = null, targetContainerId = null
}: any) {
  const pairs: any[] = [];
  const seen = new Set<any>();
  const visit = (source: any, copy: any, sourceParentId: any, targetParentId: any) => {
    if (!source || !copy || source.type !== copy.type) return;
    if (source.type === 'todo') {
      const sourceTasks = Array.isArray(source.data?.tasks) ? source.data.tasks : [];
      const targetTasks = Array.isArray(copy.data?.tasks) ? copy.data.tasks : [];
      const taskPairs: any[] = [];
      for (let index = 0; index < sourceTasks.length; index += 1) {
        const sourceTask = sourceTasks[index];
        const targetTask = targetTasks[index];
        if (!isId(sourceTask?.id) || !isId(targetTask?.id) || !Array.isArray(sourceTask.assigneeIds)
            || !sourceTask.assigneeIds.length || seen.has(`${copy.id}\u0000${targetTask.id}`)) continue;
        seen.add(`${copy.id}\u0000${targetTask.id}`);
        taskPairs.push({ sourceTaskId: sourceTask.id, targetTaskId: targetTask.id,
          expectedAssigneeIds: [...sourceTask.assigneeIds],
          expectedShowAssignmentsPresent: Object.hasOwn(sourceTask, 'showAssignments'),
          ...(Object.hasOwn(sourceTask, 'showAssignments') ? { expectedShowAssignments: sourceTask.showAssignments } : {}) });
      }
      if (taskPairs.length) pairs.push({ itemId: copy.id, source: {
        boardId: sourceBoardId, namespace, ownerUserId, sourceItemId: source.id,
        sourceContainerId: sourceParentId, targetContainerId: targetParentId, tasks: taskPairs
      } });
      return;
    }
    if (source.type === 'column' && Array.isArray(source.data?.cards) && Array.isArray(copy.data?.cards)) {
      const sourceCards = source.data.cards;
      const targetCards = copy.data.cards;
      for (let index = 0; index < sourceCards.length; index += 1) {
        visit(sourceCards[index], targetCards[index], source.id, copy.id);
      }
    }
  };
  const sources = Array.isArray(sourceItems) ? sourceItems : [];
  const copies = Array.isArray(cloneItems) ? cloneItems : [];
  for (let index = 0; index < Math.min(sources.length, copies.length); index += 1) {
    visit(sources[index], copies[index], sourceContainerId, targetContainerId);
  }
  return pairs;
}

export const collectTodoTaskIds = (items: any) => {
  const result = new Map<any, any>();
  const visit = (item: any) => {
    if (item?.type === 'todo' && typeof item.id === 'string') {
      result.set(item.id, new Set<any>((Array.isArray(item.data?.tasks) ? item.data.tasks : []).map((task: any) => task?.id).filter(isId)));
    } else if (item?.type === 'column') (item.data?.cards || []).forEach(visit);
  };
  (Array.isArray(items) ? items : []).forEach(visit);
  return result;
};

export const isValidTaskAssignmentCloneSource = (source: any, ownerUserId?: any) => isObject(source)
  && Object.keys(source).every(key => ['boardId', 'namespace', 'ownerUserId', 'sourceItemId', 'sourceContainerId', 'targetContainerId', 'tasks'].includes(key))
  && isId(source.boardId) && ['owner', 'shared'].includes(source.namespace)
  && (typeof ownerUserId === 'string' ? source.ownerUserId === ownerUserId : isId(source.ownerUserId))
  && isId(source.sourceItemId)
  && (source.sourceContainerId === null || isId(source.sourceContainerId))
  && (source.targetContainerId === null || isId(source.targetContainerId))
  && Array.isArray(source.tasks) && source.tasks.length > 0 && source.tasks.length <= MAX_CLONE_SUBTREE_ITEMS
  && source.tasks.every((task: any) => {
    if (!isObject(task) || !isId(task.sourceTaskId) || !isId(task.targetTaskId) || task.sourceTaskId === task.targetTaskId) return false;
    if (Object.hasOwn(task, 'cutMutationId')) {
      return Object.keys(task).every(key => ['sourceTaskId', 'targetTaskId', 'cutMutationId', 'expectedContent', 'expectedCompleted'].includes(key))
        && typeof task.cutMutationId === 'string' && /^[0-9A-Za-z_-]{1,32}:[0-9a-fA-F-]{36}$/.test(task.cutMutationId)
        && typeof task.expectedCompleted === 'boolean' && !validateTodoContent(task.expectedContent);
    }
    return Object.keys(task).every(key => ['sourceTaskId', 'targetTaskId', 'expectedAssigneeIds',
      'expectedShowAssignmentsPresent', 'expectedShowAssignments', 'expectedContent', 'expectedCompleted', 'fallbackOnStale'].includes(key))
      && Array.isArray(task.expectedAssigneeIds) && task.expectedAssigneeIds.length > 0
      && task.expectedAssigneeIds.length <= MAX_TODO_ASSIGNEES && task.expectedAssigneeIds.every(isId)
      && new Set<any>(task.expectedAssigneeIds).size === task.expectedAssigneeIds.length
      && typeof task.expectedShowAssignmentsPresent === 'boolean'
      && (task.expectedShowAssignmentsPresent
        ? typeof task.expectedShowAssignments === 'boolean'
        : task.expectedShowAssignments === undefined)
      && (Object.hasOwn(task, 'expectedContent') === Object.hasOwn(task, 'expectedCompleted'))
      && (!Object.hasOwn(task, 'expectedContent') || (typeof task.expectedCompleted === 'boolean'
        && !validateTodoContent(task.expectedContent)))
      && (!Object.hasOwn(task, 'fallbackOnStale') || typeof task.fallbackOnStale === 'boolean')
      && (task.fallbackOnStale !== true || Object.hasOwn(task, 'expectedContent'));
  });

export const isValidTaskAssignmentCloneSources = (sources: any, ownerUserId: any) => isObject(sources)
  && Object.keys(sources).length <= MAX_CLONE_SUBTREE_ITEMS
  && Object.entries<any>(sources).every(([itemId, source]) => isId(itemId)
    && isValidTaskAssignmentCloneSource(source, ownerUserId));

export const pruneTaskAssignmentCloneSources = (sources: any, desired: any, baseline: any) => {
  const desiredTodos = collectTodoTaskIds(desired);
  const baselineTodos = collectTodoTaskIds(baseline);
  const next = Object.create(null);
  for (const [itemId, source] of Object.entries<any>(sources || {})) {
    const desiredTasks = desiredTodos.get(itemId);
    if (!desiredTasks || baselineTodos.has(itemId)) continue;
    const tasks = source.tasks.filter((task: any) => desiredTasks.has(task.targetTaskId));
    if (tasks.length) next[itemId] = { ...source, tasks };
  }
  return next;
};

export const sameTaskAssignmentCloneSource = (left: any, right: any) => same(left, right);
