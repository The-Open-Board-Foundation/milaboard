import { MAX_TODO_ASSIGNEES } from './todoContent';
import { validateTodoContent } from './todoContent';
import { isValidTaskDue } from './taskDueDate';
import { MAX_CLONE_SUBTREE_ITEMS } from './limits';

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const validId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isTaskAssignmentOperationType = (type: unknown) => type === 'task.assign';
export const isTaskAssignmentCloneOperationType = (type: unknown) => type === 'tasks.cloneAssignments';
export const isTaskCutPasteOperationType = (type: unknown) => type === 'tasks.pasteCutAssignments';
export const isTaskCutOperationType = (type: unknown) => type === 'task.cut';

export const validateTaskAssignmentOperation = (operation: unknown) => {
  if (!isObject(operation) || operation.type !== 'task.assign'
      || Object.keys(operation).some(key => !['type', 'boardId', 'itemId', 'cardId', 'taskId', 'assigneeIds', 'showAssignments', 'expectedItemRevision'].includes(key))
      || !validId(operation.itemId)
      || (operation.boardId !== undefined && !validId(operation.boardId))
      || (operation.cardId !== undefined && !validId(operation.cardId))
      || !validId(operation.taskId)
      || !Array.isArray(operation.assigneeIds) || operation.assigneeIds.length > MAX_TODO_ASSIGNEES
      || operation.assigneeIds.some((id: unknown) => typeof id !== 'string' || !ID_PATTERN.test(id))
      || new Set(operation.assigneeIds).size !== operation.assigneeIds.length
      || (operation.showAssignments !== undefined && typeof operation.showAssignments !== 'boolean')
      || (operation.showAssignments !== undefined && operation.assigneeIds.length > 0)
      || typeof operation.expectedItemRevision !== 'number' || !Number.isSafeInteger(operation.expectedItemRevision) || operation.expectedItemRevision < 0) {
    return 'The task assignment operation is invalid.';
  }
  return null;
};

/** Copy assignments from exact source task rows into newly-created Todo rows. */
export const validateTaskAssignmentCloneOperation = (operation: unknown) => {
  if (!isObject(operation) || !isTaskAssignmentCloneOperationType(operation.type)
      || Object.keys(operation).some(key => !['type', 'boardId', 'targets'].includes(key))
      || (operation.boardId !== undefined && !validId(operation.boardId))
      || !Array.isArray(operation.targets) || operation.targets.length === 0
      || operation.targets.length > MAX_CLONE_SUBTREE_ITEMS) return 'The task assignment copy operation is invalid.';
  const targets = new Set<string>();
  for (const target of operation.targets) {
    const expectedVisibilityValid = target?.expectedShowAssignmentsPresent === true
      ? typeof target.expectedShowAssignments === 'boolean'
      : target?.expectedShowAssignmentsPresent === false && target.expectedShowAssignments === undefined;
    if (!isObject(target)
        || Object.keys(target).some(key => !['sourceBoardId', 'sourceItemId', 'sourceContainerId', 'sourceTaskId',
          'targetItemId', 'targetContainerId', 'targetTaskId', 'expectedAssigneeIds',
          'expectedShowAssignmentsPresent', 'expectedShowAssignments', 'expectedContent', 'expectedCompleted', 'fallbackOnStale'].includes(key))
        || !validId(target.sourceBoardId) || !validId(target.sourceItemId)
        || (target.sourceContainerId !== null && target.sourceContainerId !== undefined && !validId(target.sourceContainerId))
        || !validId(target.sourceTaskId) || !validId(target.targetItemId)
        || (target.targetContainerId !== null && target.targetContainerId !== undefined && !validId(target.targetContainerId))
        || !validId(target.targetTaskId) || target.sourceTaskId === target.targetTaskId
        || !Array.isArray(target.expectedAssigneeIds) || target.expectedAssigneeIds.length > MAX_TODO_ASSIGNEES
        || target.expectedAssigneeIds.some((id: unknown) => typeof id !== 'string' || !ID_PATTERN.test(id))
        || new Set(target.expectedAssigneeIds).size !== target.expectedAssigneeIds.length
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

export const validateTaskCutOperation = (operation: unknown) => {
  const expected = isObject(operation) ? operation.expectedTask : undefined;
  if (!isObject(operation) || !isTaskCutOperationType(operation.type)
      || Object.keys(operation).some(key => !['type', 'boardId', 'itemId', 'cardId', 'taskId', 'expectedItemRevision', 'expectedTask'].includes(key))
      || !validId(operation.itemId)
      || (operation.boardId !== undefined && !validId(operation.boardId))
      || (operation.cardId !== undefined && !validId(operation.cardId))
      || !validId(operation.taskId)
      || typeof operation.expectedItemRevision !== 'number' || !Number.isSafeInteger(operation.expectedItemRevision) || operation.expectedItemRevision < 0
      || !isObject(expected)
      || Object.keys(expected).some(key => !['content', 'completed', 'due', 'assigneeIds', 'showAssignments', 'showDueDate'].includes(key))
      || (Object.hasOwn(expected, 'completed') && typeof expected.completed !== 'boolean')
      || validateTodoContent(expected.content)
      || (Object.hasOwn(expected, 'due') && !isValidTaskDue(expected.due))
      || (Object.hasOwn(expected, 'assigneeIds') && (!Array.isArray(expected.assigneeIds)
        || expected.assigneeIds.length > MAX_TODO_ASSIGNEES
        || expected.assigneeIds.some((id: unknown) => typeof id !== 'string' || !ID_PATTERN.test(id))
        || new Set(expected.assigneeIds).size !== expected.assigneeIds.length))
      || (Object.hasOwn(expected, 'showAssignments') && typeof expected.showAssignments !== 'boolean')
      || (Object.hasOwn(expected, 'showDueDate') && typeof expected.showDueDate !== 'boolean')) {
    return 'The task cut operation is invalid.';
  }
  return null;
};

export const validateTaskCutPasteOperation = (operation: unknown) => {
  if (!isObject(operation) || !isTaskCutPasteOperationType(operation.type)
      || Object.keys(operation).some(key => !['type', 'boardId', 'targets'].includes(key))
      || (operation.boardId !== undefined && !validId(operation.boardId))
      || !Array.isArray(operation.targets) || operation.targets.length === 0
      || operation.targets.length > MAX_CLONE_SUBTREE_ITEMS) return 'The task cut paste operation is invalid.';
  const seen = new Set<string>();
  for (const target of operation.targets) {
    if (!isObject(target)
        || Object.keys(target).some(key => !['sourceBoardId', 'sourceNamespace', 'sourceMutationId', 'sourceItemId', 'sourceContainerId',
          'sourceTaskId', 'targetItemId', 'targetContainerId', 'targetTaskId', 'expectedContent', 'expectedCompleted'].includes(key))
        || !validId(target.sourceBoardId)
        || (typeof target.sourceNamespace !== 'string' || !['owner', 'shared'].includes(target.sourceNamespace))
        || typeof target.sourceMutationId !== 'string' || target.sourceMutationId.length > 200
        || !/^[0-9A-Za-z_-]{1,32}:[0-9a-fA-F-]{36}$/.test(target.sourceMutationId)
        || !validId(target.sourceItemId)
        || (target.sourceContainerId !== null && target.sourceContainerId !== undefined && !validId(target.sourceContainerId))
        || !validId(target.sourceTaskId) || !validId(target.targetItemId)
        || (target.targetContainerId !== null && target.targetContainerId !== undefined && !validId(target.targetContainerId))
        || !validId(target.targetTaskId) || target.sourceTaskId === target.targetTaskId
        || validateTodoContent(target.expectedContent) || typeof target.expectedCompleted !== 'boolean') {
      return 'The task cut paste operation is invalid.';
    }
    const key = `${target.targetItemId}\u0000${target.targetTaskId}`;
    if (seen.has(key)) return 'The task cut paste operation has duplicate targets.';
    seen.add(key);
  }
  return null;
};

export const normalizeTaskAssigneeIds = (value: unknown) => Array.isArray(value) ? [...value] : [];
