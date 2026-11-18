import { MAX_TODO_ASSIGNEES, validateTodoContent } from '../../../shared/domain/todoContent.js';
import { MAX_CLONE_SUBTREE_ITEMS } from '../../../shared/domain/limits.js';

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isId = value => typeof value === 'string' && ID_PATTERN.test(value);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

export function pairTodoAssignmentClones(sourceItems, cloneItems, {
  sourceBoardId, namespace, ownerUserId, sourceContainerId = null, targetContainerId = null
}) {
  const pairs = [];
  const seen = new Set();
  const visit = (source, copy, sourceParentId, targetParentId) => {
    if (!source || !copy || source.type !== copy.type) return;
    if (source.type === 'todo') {
      const sourceTasks = Array.isArray(source.data?.tasks) ? source.data.tasks : [];
      const targetTasks = Array.isArray(copy.data?.tasks) ? copy.data.tasks : [];
      const taskPairs = [];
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

export const collectTodoTaskIds = items => {
  const result = new Map();
  const visit = item => {
    if (item?.type === 'todo' && typeof item.id === 'string') {
      result.set(item.id, new Set((Array.isArray(item.data?.tasks) ? item.data.tasks : []).map(task => task?.id).filter(isId)));
    } else if (item?.type === 'column') (item.data?.cards || []).forEach(visit);
  };
  (Array.isArray(items) ? items : []).forEach(visit);
  return result;
};

export const isValidTaskAssignmentCloneSource = (source, ownerUserId) => isObject(source)
  && Object.keys(source).every(key => ['boardId', 'namespace', 'ownerUserId', 'sourceItemId', 'sourceContainerId', 'targetContainerId', 'tasks'].includes(key))
  && isId(source.boardId) && ['owner', 'shared'].includes(source.namespace)
  && (typeof ownerUserId === 'string' ? source.ownerUserId === ownerUserId : isId(source.ownerUserId))
  && isId(source.sourceItemId)
  && (source.sourceContainerId === null || isId(source.sourceContainerId))
  && (source.targetContainerId === null || isId(source.targetContainerId))
  && Array.isArray(source.tasks) && source.tasks.length > 0 && source.tasks.length <= MAX_CLONE_SUBTREE_ITEMS
  && source.tasks.every(task => {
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
      && new Set(task.expectedAssigneeIds).size === task.expectedAssigneeIds.length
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

export const isValidTaskAssignmentCloneSources = (sources, ownerUserId) => isObject(sources)
  && Object.keys(sources).length <= MAX_CLONE_SUBTREE_ITEMS
  && Object.entries(sources).every(([itemId, source]) => isId(itemId)
    && isValidTaskAssignmentCloneSource(source, ownerUserId));

export const pruneTaskAssignmentCloneSources = (sources, desired, baseline) => {
  const desiredTodos = collectTodoTaskIds(desired);
  const baselineTodos = collectTodoTaskIds(baseline);
  const next = Object.create(null);
  for (const [itemId, source] of Object.entries(sources || {})) {
    const desiredTasks = desiredTodos.get(itemId);
    if (!desiredTasks || baselineTodos.has(itemId)) continue;
    const tasks = source.tasks.filter(task => desiredTasks.has(task.targetTaskId));
    if (tasks.length) next[itemId] = { ...source, tasks };
  }
  return next;
};

export const sameTaskAssignmentCloneSource = (left, right) => same(left, right);
