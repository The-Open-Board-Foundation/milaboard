import { MAX_TODO_ASSIGNEES } from './todoContent';
import { validateTodoContent } from './todoContent';
import { isValidTaskDue } from './taskDueDate';
import { MAX_CLONE_SUBTREE_ITEMS } from './limits';

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isTaskAssignmentOperationType = (type: any) => type === 'task.assign';
export const isTaskAssignmentCloneOperationType = (type: any) => type === 'tasks.cloneAssignments';
export const isTaskCutPasteOperationType = (type: any) => type === 'tasks.pasteCutAssignments';
export const isTaskCutOperationType = (type: any) => type === 'task.cut';

export const validateTaskAssignmentOperation = (operation: any) => {
  if (!isObject(operation) || operation.type !== 'task.assign'
      || Object.keys(operation).some(key => !['type', 'boardId', 'itemId', 'cardId', 'taskId', 'assigneeIds', 'showAssignments', 'expectedItemRevision'].includes(key))
      || !ID_PATTERN.test(operation.itemId || '')
      || (operation.boardId !== undefined && !ID_PATTERN.test(operation.boardId || ''))
      || (operation.cardId !== undefined && !ID_PATTERN.test(operation.cardId || ''))
      || !ID_PATTERN.test(operation.taskId || '')
      || !Array.isArray(operation.assigneeIds) || operation.assigneeIds.length > MAX_TODO_ASSIGNEES
      || operation.assigneeIds.some((id: any) => typeof id !== 'string' || !ID_PATTERN.test(id))
      || new Set<any>(operation.assigneeIds).size !== operation.assigneeIds.length
      || (operation.showAssignments !== undefined && typeof operation.showAssignments !== 'boolean')
      || (operation.showAssignments !== undefined && operation.assigneeIds.length > 0)
      || !Number.isSafeInteger(operation.expectedItemRevision) || operation.expectedItemRevision < 0) {
    return 'The task assignment operation is invalid.';
  }
  return null;
};

/** Copy assignments from exact source task rows into newly-created Todo rows. */
export const validateTaskAssignmentCloneOperation = (operation: any) => {
  if (!isObject(operation) || !isTaskAssignmentCloneOperationType(operation.type)
      || Object.keys(operation).some(key => !['type', 'boardId', 'targets'].includes(key))
      || (operation.boardId !== undefined && !ID_PATTERN.test(operation.boardId || ''))
      || !Array.isArray(operation.targets) || operation.targets.length === 0
      || operation.targets.length > MAX_CLONE_SUBTREE_ITEMS) return 'The task assignment copy operation is invalid.';
  const targets = new Set<any>();
  for (const target of operation.targets) {
    const expectedVisibilityValid = target?.expectedShowAssignmentsPresent === true
      ? typeof target.expectedShowAssignments === 'boolean'
      : target?.expectedShowAssignmentsPresent === false && target.expectedShowAssignments === undefined;
    if (!isObject(target)
        || Object.keys(target).some(key => !['sourceBoardId', 'sourceItemId', 'sourceContainerId', 'sourceTaskId',
          'targetItemId', 'targetContainerId', 'targetTaskId', 'expectedAssigneeIds',
          'expectedShowAssignmentsPresent', 'expectedShowAssignments', 'expectedContent', 'expectedCompleted', 'fallbackOnStale'].includes(key))
        || !ID_PATTERN.test(target.sourceBoardId || '') || !ID_PATTERN.test(target.sourceItemId || '')
        || (target.sourceContainerId !== null && target.sourceContainerId !== undefined && !ID_PATTERN.test(target.sourceContainerId || ''))
        || !ID_PATTERN.test(target.sourceTaskId || '') || !ID_PATTERN.test(target.targetItemId || '')
        || (target.targetContainerId !== null && target.targetContainerId !== undefined && !ID_PATTERN.test(target.targetContainerId || ''))
        || !ID_PATTERN.test(target.targetTaskId || '') || target.sourceTaskId === target.targetTaskId
        || !Array.isArray(target.expectedAssigneeIds) || target.expectedAssigneeIds.length > MAX_TODO_ASSIGNEES
        || target.expectedAssigneeIds.some((id: any) => typeof id !== 'string' || !ID_PATTERN.test(id))
        || new Set<any>(target.expectedAssigneeIds).size !== target.expectedAssigneeIds.length
        || typeof target.expectedShowAssignmentsPresent !== 'boolean' || !expectedVisibilityValid
        || (Object.hasOwn(target, 'expectedContent') && validateTodoContent(target.expectedContent))
        || (Object.hasOwn(target, 'expectedCompleted') && typeof target.expectedCompleted !== 'boolean')
        || (Object.hasOwn(target, 'expectedContent') !== Object.hasOwn(target, 'expectedCompleted'))
        || (Object.hasOwn(target, 'fallbackOnStale') && typeof target.fallbackOnStale !== 'boolean')
        || (target.fallbackOnStale === true && !Object.hasOwn(target, 'expectedContent'))) {
      return 'The task assignment copy operation is invalid.';
    }
    const key = `${target.targetItemId}\u0000${target.targetTaskId}`;
    if (targets.has(key)) return 'The task assignment copy operation has duplicate targets.';
    targets.add(key);
  }
  return null;
};

export const validateTaskCutOperation = (operation: any) => {
  const expected = operation?.expectedTask;
  if (!isObject(operation) || !isTaskCutOperationType(operation.type)
      || Object.keys(operation).some(key => !['type', 'boardId', 'itemId', 'cardId', 'taskId', 'expectedItemRevision', 'expectedTask'].includes(key))
      || !ID_PATTERN.test(operation.itemId || '')
      || (operation.boardId !== undefined && !ID_PATTERN.test(operation.boardId || ''))
      || (operation.cardId !== undefined && !ID_PATTERN.test(operation.cardId || ''))
      || !ID_PATTERN.test(operation.taskId || '')
      || !Number.isSafeInteger(operation.expectedItemRevision) || operation.expectedItemRevision < 0
      || !isObject(expected)
      || Object.keys(expected).some(key => !['content', 'completed', 'due', 'assigneeIds', 'showAssignments', 'showDueDate'].includes(key))
      || (Object.hasOwn(expected, 'completed') && typeof expected.completed !== 'boolean')
      || validateTodoContent(expected.content)
      || (Object.hasOwn(expected, 'due') && !isValidTaskDue(expected.due))
      || (Object.hasOwn(expected, 'assigneeIds') && (!Array.isArray(expected.assigneeIds)
        || expected.assigneeIds.length > MAX_TODO_ASSIGNEES
        || expected.assigneeIds.some((id: any) => typeof id !== 'string' || !ID_PATTERN.test(id))
        || new Set<any>(expected.assigneeIds).size !== expected.assigneeIds.length))
      || (Object.hasOwn(expected, 'showAssignments') && typeof expected.showAssignments !== 'boolean')
      || (Object.hasOwn(expected, 'showDueDate') && typeof expected.showDueDate !== 'boolean')) {
    return 'The task cut operation is invalid.';
  }
  return null;
};

export const validateTaskCutPasteOperation = (operation: any) => {
  if (!isObject(operation) || !isTaskCutPasteOperationType(operation.type)
      || Object.keys(operation).some(key => !['type', 'boardId', 'targets'].includes(key))
      || (operation.boardId !== undefined && !ID_PATTERN.test(operation.boardId || ''))
      || !Array.isArray(operation.targets) || operation.targets.length === 0
      || operation.targets.length > MAX_CLONE_SUBTREE_ITEMS) return 'The task cut paste operation is invalid.';
  const seen = new Set<any>();
  for (const target of operation.targets) {
    if (!isObject(target)
        || Object.keys(target).some(key => !['sourceBoardId', 'sourceNamespace', 'sourceMutationId', 'sourceItemId', 'sourceContainerId',
          'sourceTaskId', 'targetItemId', 'targetContainerId', 'targetTaskId', 'expectedContent', 'expectedCompleted'].includes(key))
        || !ID_PATTERN.test(target.sourceBoardId || '')
        || !['owner', 'shared'].includes(target.sourceNamespace)
        || typeof target.sourceMutationId !== 'string' || target.sourceMutationId.length > 200
        || !/^[0-9A-Za-z_-]{1,32}:[0-9a-fA-F-]{36}$/.test(target.sourceMutationId)
        || !ID_PATTERN.test(target.sourceItemId || '')
        || (target.sourceContainerId !== null && target.sourceContainerId !== undefined && !ID_PATTERN.test(target.sourceContainerId || ''))
        || !ID_PATTERN.test(target.sourceTaskId || '') || !ID_PATTERN.test(target.targetItemId || '')
        || (target.targetContainerId !== null && target.targetContainerId !== undefined && !ID_PATTERN.test(target.targetContainerId || ''))
        || !ID_PATTERN.test(target.targetTaskId || '') || target.sourceTaskId === target.targetTaskId
        || validateTodoContent(target.expectedContent) || typeof target.expectedCompleted !== 'boolean') {
      return 'The task cut paste operation is invalid.';
    }
    const key = `${target.targetItemId}\u0000${target.targetTaskId}`;
    if (seen.has(key)) return 'The task cut paste operation has duplicate targets.';
    seen.add(key);
  }
  return null;
};

export const normalizeTaskAssigneeIds = (value: any) => Array.isArray(value) ? [...value] : [];
