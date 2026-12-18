import { walkBoardItemTree } from '../../shared/domain/boardItems';
import { getTodoTaskShowAssignments, normalizeTodoDepths } from '../../shared/domain/todoContent';
import { validateTaskAssignmentCloneOperation, validateTaskAssignmentOperation, validateTaskCutOperation, validateTaskCutPasteOperation } from '../../shared/domain/taskAssignments';
import { getBoardAccess } from './access.service';
import { db } from '../database/connection';

const fail = (message: any, status = 409) => { throw Object.assign(new Error(message), { status }); };
const same = (left: any, right: any) => JSON.stringify(left || []) === JSON.stringify(right || []);
const taskAssignees = (task: any) => Array.isArray(task?.assigneeIds) ? task.assigneeIds : [];
const accessibleAssignees = (userIds: any, boardId: any, ownerId: any, cache: any) => userIds.filter((userId: any) => {
  const key = `${boardId}\u0000${userId}`;
  if (!cache.has(key)) cache.set(key, getBoardAccess(userId, boardId));
  const access = cache.get(key);
  return Boolean(access && access.ownerId === ownerId && !access.trashed);
});
// Item IDs are unique across the owner graph; task IDs are only list-local.
// Keep the identity stable when the same Todo moves to another board/container.
const taskKey = (itemId: any, taskId: any) => `${itemId}\u0000${taskId}`;

const findTodo = (rows: any, itemId: any, cardId: any) => {
  if (cardId === undefined) return rows.find((item: any) => item.id === itemId && item.type === 'todo') || null;
  const column = rows.find((item: any) => item.id === itemId && item.type === 'column');
  return column?.data?.cards?.find((card: any) => card?.id === cardId && card.type === 'todo') || null;
};

/** Clear one fully selected task row and its chips as one undoable operation. */
export const applyTaskCutOperation = (ctx: any, operation: any, boardId: any, rows: any, { originalItem }: any) => {
  const validationError = validateTaskCutOperation(operation);
  if (validationError) fail(validationError, 400);
  const todo = findTodo(rows, operation.itemId, operation.cardId);
  if (!todo) fail('The to-do list was not found.', 404);
  originalItem(ctx, boardId, operation.itemId, operation.expectedItemRevision);
  const task = todo.data?.tasks?.find((candidate: any) => candidate?.id === operation.taskId);
  if (!task) fail('The task was not found.', 404);
  const expected = operation.expectedTask;
  for (const field of ['content', ...(Object.hasOwn(expected, 'completed') ? ['completed'] : []), 'due', 'assigneeIds', 'showAssignments', 'showDueDate']) {
    if (Object.hasOwn(task, field) !== Object.hasOwn(expected, field)
        || (Object.hasOwn(expected, field) && JSON.stringify(task[field]) !== JSON.stringify(expected[field]))) {
      fail('The task changed before the cut could be saved.', 409);
    }
  }
  todo.data.tasks = normalizeTodoDepths(todo.data.tasks.filter((candidate: any) => candidate.id !== task.id));
  // Keep the discussion on the source list after its row is cut.
  for (const thread of todo.data.attachedComments ?? []) {
    if (thread.taskId === task.id) delete thread.taskId;
  }
};

function matchesTaskCutResult(ctx: any, target: any, result: any) {
  const namespace = result?.operationNamespace;
  return result?.mutationId === target.sourceMutationId && result.boardId === target.sourceBoardId
    && result.ownerUserId === ctx.owner && namespace === target.sourceNamespace
    && Array.isArray(result.operations) && result.operations.length === 1;
}

function matchesTaskCutOperation(target: any, operation: any) {
  const cutSourceItemId = operation?.cardId || operation?.itemId;
  const cutSourceContainerId = operation?.cardId ? operation.itemId : null;
  return operation?.type === 'task.cut' && operation.boardId === target.sourceBoardId
    && cutSourceItemId === target.sourceItemId && cutSourceContainerId === (target.sourceContainerId || null)
    && operation.taskId === target.sourceTaskId;
}

function matchesTaskCutInverse(target: any, operations: any, inverse: any) {
  return !(!Array.isArray(operations) || operations.length !== 1
      || operations[0]?.type !== 'mutation.undo'
      || operations[0]?.targetBoardId !== target.sourceBoardId
      || operations[0]?.targetMutationId !== target.sourceMutationId
      || !Array.isArray(inverse?.items?.[target.sourceBoardId])
      || !Number.isSafeInteger(inverse?.revisions?.[target.sourceBoardId]));
}

function readMatchingCutTask(rows: any[], target: any, expected: any) {
  const sourceTodo = findTodo(rows, target.sourceContainerId || target.sourceItemId,
    target.sourceContainerId ? target.sourceItemId : undefined);
  const sourceTask = sourceTodo?.data?.tasks?.find((task: any) => task?.id === target.sourceTaskId);
  if (!sourceTask || !expected || typeof expected !== 'object' || Array.isArray(expected)) return null;
  for (const field of ['content', ...(Object.hasOwn(expected, 'completed') ? ['completed'] : []), 'due', 'assigneeIds', 'showAssignments', 'showDueDate']) {
    if (Object.hasOwn(sourceTask, field) !== Object.hasOwn(expected, field)
        || (Object.hasOwn(expected, field) && JSON.stringify(sourceTask[field]) !== JSON.stringify(expected[field]))) return null;
  }
  return sourceTask;
}

const taskCutSnapshotFor = (ctx: any, target: any) => {
  const sourceAccess = getBoardAccess(ctx.actor, target.sourceBoardId);
  if (!sourceAccess || sourceAccess.ownerId !== ctx.owner || sourceAccess.trashed || sourceAccess.readOnly
      || !['owner', 'editor'].includes(sourceAccess.role)) return null;
  const stored = db.query(`SELECT result_json AS resultJson, inverse_json AS inverseJson
    FROM mutation_dedup WHERE actor_user_id = ? AND board_id = ? AND mutation_id = ?
      AND datetime(expires_at) > datetime('now')`).get(ctx.actor, target.sourceBoardId, target.sourceMutationId);
  if (!stored) return null;
  let result;
  let inverse;
  try {
    result = JSON.parse(stored.resultJson);
    inverse = JSON.parse(stored.inverseJson);
  } catch { return null; }
  const operation = result?.operations?.[0];
  if (!matchesTaskCutResult(ctx, target, result) || !matchesTaskCutOperation(target, operation)
      || !matchesTaskCutInverse(target, result.inverseOperations, inverse)) return null;
  return readMatchingCutTask(inverse.items[target.sourceBoardId], target, operation.expectedTask);
};

/** Restore assignments from a saved task.cut inverse, without client IDs. */
export const applyTaskCutPasteOperation = (ctx: any, operation: any, destinationBoardId: any, rows: any) => {
  const validationError = validateTaskCutPasteOperation(operation);
  if (validationError) fail(validationError, 400);
  const beforeTaskIndex = getTaskIndex(ctx.before);
  const accessCache = new Map<any, any>();
  for (const target of operation.targets) {
    const targetPlacement = findUniqueTodo(rows, target.targetItemId);
    const targetTodo = targetPlacement?.todo;
    const targetTask = targetTodo?.data?.tasks?.find((task: any) => task?.id === target.targetTaskId);
    if (!targetTodo || !targetTask || beforeTaskIndex.has(taskKey(targetTodo.id, targetTask.id))) {
      fail('A cut task paste target is not a new task.', 409);
    }
    if (taskAssignees(targetTask).length) fail('A cut task paste target already has assignments.', 403);
    const sourceTask = taskCutSnapshotFor(ctx, target);
    if (!sourceTask || !same(sourceTask.content, target.expectedContent)
        || (sourceTask.completed === true) !== target.expectedCompleted
        || !getTodoTaskShowAssignments(sourceTask) || targetTask.showAssignments === false) continue;
    const assigned = taskAssignees(sourceTask).filter((userId: any) => {
      const key = `${destinationBoardId}\u0000${userId}`;
      if (!accessCache.has(key)) accessCache.set(key, getBoardAccess(userId, destinationBoardId));
      const access = accessCache.get(key);
      return Boolean(access && access.ownerId === ctx.owner && !access.trashed);
    });
    if (assigned.length) targetTask.assigneeIds = [...assigned];
    else delete targetTask.assigneeIds;
    ctx.authorizedTaskAssignments.set(taskKey(targetTodo.id, targetTask.id), assigned);
    ctx.authorizedTaskAssignmentVisibility.set(taskKey(targetTodo.id, targetTask.id), targetTask.showAssignments);
  }
};

const findUniqueTodo = (rows: any, itemId: any) => {
  const matches: any[] = [];
  for (const item of rows || []) {
    if (item?.type === 'todo' && item.id === itemId) matches.push({ todo: item, containerId: null });
    if (item?.type === 'column') {
      for (const card of item.data?.cards || []) {
        if (card?.type === 'todo' && card.id === itemId) matches.push({ todo: card, containerId: item.id });
      }
    }
  }
  return matches.length === 1 ? matches[0] : null;
};

const getTaskIndex = (rowsByBoard: any) => {
  const index = new Map<any, any>();
  for (const [boardId, rows] of rowsByBoard) {
    for (const entry of walkBoardItemTree(rows)) {
      if (entry.item.type !== 'todo') continue;
      for (const task of entry.item.data?.tasks || []) {
        if (task && typeof task.id === 'string') index.set(taskKey(entry.item.id, task.id), { task, item: entry.item, boardId });
      }
    }
  }
  return index;
};

/** Return assignees added by direct task.assign operations in the final batch state. */
export const collectTaskAssignmentNotificationChanges = (ctx: any) => {
  const targets = ctx.taskAssignmentNotificationTargets;
  if (!targets?.size) return [];
  const before = getTaskIndex(ctx.before);
  const next = getTaskIndex(ctx.items);
  const changes: any[] = [];
  for (const key of targets) {
    const current = next.get(key);
    if (!current) continue;
    const previous = before.get(key);
    const previousAssignees = new Set<any>(taskAssignees(previous?.task));
    const assigneeIds = taskAssignees(current.task).filter((userId: any) => !previousAssignees.has(userId));
    if (assigneeIds.length) changes.push({ boardId: current.boardId, itemId: current.item.id,
      taskId: current.task.id, assigneeIds });
  }
  return changes;
};

const getTaskEntriesById = (index: any) => {
  const entries = new Map<any, any>();
  for (const entry of index.values()) {
    const taskId = entry.task.id;
    if (!entries.has(taskId)) entries.set(taskId, []);
    entries.get(taskId).push(entry);
  }
  return entries;
};

const uniqueMovedTaskSource = (entry: any, key: any, beforeByTaskId: any, nextByTaskId: any) => {
  const sources = beforeByTaskId.get(entry.task.id) || [];
  const destinations = nextByTaskId.get(entry.task.id) || [];
  if (sources.length !== 1 || destinations.length !== 1) return null;
  const source = sources[0];
  return taskKey(source.item.id, source.task.id) === key ? null : source;
};

const restoredAssignees = (ctx: any, itemId: any, taskId: any) => {
  const findItem = (item: any) => {
    if (item?.id === itemId && item.type === 'todo') return item;
    if (item?.type === 'column') return (item.data?.cards || []).map(findItem).find(Boolean) || null;
    return null;
  };
  for (const snapshot of ctx.restoredItemSnapshots.values()) {
    const item = findItem(snapshot);
    const task = item?.data?.tasks?.find((candidate: any) => candidate?.id === taskId);
    if (task) return taskAssignees(task);
  }
  return undefined;
};

const trustedCloneTask = (ctx: any, itemId: any, taskId: any) => {
  const snapshot = ctx.trustedCloneSnapshots.get(itemId);
  if (snapshot?.type !== 'todo' || !Array.isArray(snapshot.data?.tasks)) return null;
  return snapshot.data.tasks.find((task: any) => task?.id === taskId) || null;
};

/** Replace assignees on one task row, after checking current board access. */
export const applyTaskAssignmentOperation = (ctx: any, operation: any, boardId: any, rows: any, { originalItem }: any) => {
  const validationError = validateTaskAssignmentOperation(operation);
  if (validationError) fail(validationError, 400);
  const todo = findTodo(rows, operation.itemId, operation.cardId);
  if (!todo) fail('The to-do list was not found.', 404);
  originalItem(ctx, boardId, operation.itemId, operation.expectedItemRevision);
  const task = todo.data?.tasks?.find((candidate: any) => candidate?.id === operation.taskId);
  if (!task) fail('The task was not found.', 404);

  ctx.taskAssignmentNotificationTargets ||= new Set<any>();
  ctx.taskAssignmentNotificationTargets.add(taskKey(todo.id, task.id));

  if (operation.showAssignments === undefined && task.showAssignments === false && operation.assigneeIds.length) {
    fail('Enable task assignments before assigning this task.', 409);
  }

  for (const userId of operation.assigneeIds) {
    const access = getBoardAccess(userId, boardId);
    if (!access || access.ownerId !== ctx.owner || access.trashed) {
      fail('An assignee does not have active access to this board.', 403);
    }
  }

  task.assigneeIds = [...operation.assigneeIds];
  const key = taskKey(todo.id, task.id);
  ctx.authorizedTaskAssignments.set(key, [...operation.assigneeIds]);
  if (operation.showAssignments !== undefined) {
    task.showAssignments = operation.showAssignments;
    ctx.authorizedTaskAssignmentVisibility.set(key, operation.showAssignments);
  }
  // The operation is row-scoped; the parent revision protects nested cards too.
};

/** Copy task assignments through a server-checked source-to-target mapping. */
function matchesAssignmentCloneSource(sourceTask: any, target: any) {
  return !(!sourceTask || !same(taskAssignees(sourceTask), target.expectedAssigneeIds)
      || Object.hasOwn(sourceTask, 'showAssignments') !== target.expectedShowAssignmentsPresent
      || sourceTask.showAssignments !== target.expectedShowAssignments
      || (Object.hasOwn(target, 'expectedContent')
        && (!same(sourceTask.content, target.expectedContent) || sourceTask.completed !== target.expectedCompleted)));
}

function validateAssignmentSourceBoard(ctx: any, target: any) {
  const sourceBoard = ctx.beforeBoards.get(target.sourceBoardId);
  const sourceAccess = sourceBoard && getBoardAccess(ctx.actor, target.sourceBoardId);
  if (!sourceBoard || !sourceAccess || sourceAccess.ownerId !== ctx.owner || sourceAccess.trashed || sourceAccess.readOnly) {
    if (target.fallbackOnStale === true) return false;
    fail('A task assignment source is not available for copying.', 403);
  }
  return true;
}

function findAssignmentSourceTask(placement: any, taskId: any) {
  return placement?.todo?.data?.tasks?.find((task: any) => task?.id === taskId);
}

function resolveAssignmentCloneSource(ctx: any, target: any) {
  if (!validateAssignmentSourceBoard(ctx, target)) return null;
  const sourceKey = taskKey(target.sourceItemId, target.sourceTaskId);
  const sourceAssignmentAuthorization = ctx.authorizedTaskAssignments.get(sourceKey);
  const sourceRows = sourceAssignmentAuthorization
    ? ctx.items.get(target.sourceBoardId) || []
    : ctx.before.get(target.sourceBoardId) || [];
  const sourcePlacement = findUniqueTodo(sourceRows, target.sourceItemId);
  if (sourcePlacement && target.sourceContainerId !== sourcePlacement.containerId
      && !sourceAssignmentAuthorization) {
    if (target.fallbackOnStale === true) return null;
    fail('The copied task source moved before its assignments could be saved.', 409);
  }
  const sourceTask = findAssignmentSourceTask(sourcePlacement, target.sourceTaskId);
  if (sourceAssignmentAuthorization && !same(sourceAssignmentAuthorization, target.expectedAssigneeIds)) {
    if (target.fallbackOnStale === true) return null;
    fail('A copied task assignment does not match its authorized source operation.', 409);
  }
  if (!matchesAssignmentCloneSource(sourceTask, target)) {
    if (target.fallbackOnStale === true) return null;
    fail('A copied task changed before its assignments could be saved.', 409);
  }

  return sourceTask;
}

function copyTaskAssignments(ctx: any, targetTask: any, sourceTask: any, destinationBoardId: any, key: any, accessCache: Map<any, any>) {
  const shouldShowAssignments = getTodoTaskShowAssignments(sourceTask);
  const keepAssignments = shouldShowAssignments && targetTask.showAssignments !== false;
  const assigned = keepAssignments
    ? accessibleAssignees(taskAssignees(sourceTask), destinationBoardId, ctx.owner, accessCache) : [];
  if (assigned.length) targetTask.assigneeIds = [...assigned];
  else delete targetTask.assigneeIds;
  // A hidden target state is an explicit post-copy edit. Otherwise, make
  // an absent legacy visibility flag explicit before adding assignees.
  if (keepAssignments && targetTask.showAssignments === undefined) targetTask.showAssignments = true;
  ctx.authorizedTaskAssignments.set(key, [...assigned]);
  ctx.authorizedTaskAssignmentVisibility.set(key, targetTask.showAssignments);
}

export const applyTaskAssignmentCloneOperation = (ctx: any, operation: any, destinationBoardId: any, rows: any) => {
  const validationError = validateTaskAssignmentCloneOperation(operation);
  if (validationError) fail(validationError, 400);
  const beforeTaskIndex = getTaskIndex(ctx.before);
  const accessCache = new Map<any, any>();
  for (const target of operation.targets) {
    // A row-copy target is still required to be a new task even when its
    // source has gone stale and assignment restoration will be skipped.
    const targetPlacement = findUniqueTodo(rows, target.targetItemId);
    const targetTodo = targetPlacement?.todo;
    const targetTask = targetTodo?.data?.tasks?.find((task: any) => task?.id === target.targetTaskId);
    if (!targetTodo || !targetTask || beforeTaskIndex.has(taskKey(targetTodo.id, targetTask.id))) {
      fail('A copied task target is not a new task.', 409);
    }
    const sourceTask = resolveAssignmentCloneSource(ctx, target);
    if (!sourceTask) continue;

    // The card can move after paste but before the debounced save. Resolve its
    // unique current placement by stable item ID instead of trusting the old
    // container recorded by the client.
    const key = taskKey(targetTodo.id, targetTask.id);
    if (ctx.authorizedTaskAssignments.has(key)) continue;
    if (taskAssignees(targetTask).length) fail('A copied task target already has assignments.', 403);

    copyTaskAssignments(ctx, targetTask, sourceTask, destinationBoardId, key, accessCache);

  }
};

function pruneTaskAssignees(ctx: any, entry: any, actual: any, accessCache: Map<any, any>) {
  const validAssignees = accessibleAssignees(actual, entry.boardId, ctx.owner, accessCache);
  if (validAssignees.length !== actual.length) {
    if (validAssignees.length) entry.task.assigneeIds = validAssignees;
    else delete entry.task.assigneeIds;
  }
}

function validateMovedTaskAssignments(ctx: any, entry: any, actual: any, movedSource: any, accessCache: Map<any, any>) {
  // A task row moved between lists keeps its metadata only when the
  // stable task ID identifies exactly one source and one destination.
  // Duplicate IDs remain list-local and ambiguous matches are copies.
  if (movedSource) {
    if (entry.task.showAssignments !== movedSource.task.showAssignments) {
      return 'Task assignment visibility can only change through task.assign.';
    }
    if (!same(actual, taskAssignees(movedSource.task))) {
      return 'Task assignments can only change through task.assign.';
    }
  }
  if (actual.length && movedSource) {
    pruneTaskAssignees(ctx, entry, actual, accessCache);
  } else if (actual.length) {
    // Copies and new task rows do not inherit assignments.
    delete entry.task.assigneeIds;
  }
  return null;
}

function validateExistingTaskAssignments(ctx: any, entry: any, actual: any, previous: any, movedSource: any, accessCache: Map<any, any>) {
  const restored = restoredAssignees(ctx, entry.item.id, entry.task.id);
  if (previous) {
    if (!same(actual, taskAssignees(previous.task))) return 'Task assignments can only change through task.assign.';
    if (entry.task.showAssignments !== previous.task.showAssignments) {
      return 'Task assignment visibility can only change through task.assign.';
    }
    if (previous.boardId !== entry.boardId && actual.length) {
      pruneTaskAssignees(ctx, entry, actual, accessCache);
    }
  } else if (restored !== undefined) {
    if (!same(actual, restored)) return 'A restored task assignment does not match its saved snapshot.';
    if (actual.length) {
      pruneTaskAssignees(ctx, entry, actual, accessCache);
    }
  } else return validateMovedTaskAssignments(ctx, entry, actual, movedSource, accessCache);
  return null;
}

function hasUnauthorizedAssignmentVisibility(ctx: any, key: any, entry: any, previous: any, movedSource: any, cloneTask: any) {
  const visibilitySourceTask = previous?.task || movedSource?.task || cloneTask;
  return ctx.authorizedTaskAssignmentVisibility.has(key)
    ? entry.task.showAssignments !== ctx.authorizedTaskAssignmentVisibility.get(key)
    : visibilitySourceTask && entry.task.showAssignments !== visibilitySourceTask.showAssignments;
}

function validateAuthorizedTaskAssignments(ctx: any, key: any, entry: any, actual: any, previous: any, movedSource: any, cloneTask: any, accessCache: Map<any, any>) {
  const assignmentBoardId = cloneTask
    ? ctx.trustedCloneAccessBoards?.get(entry.boardId) || entry.boardId
    : entry.boardId;
  if (ctx.authorizedTaskAssignments.has(key)) {
    if (!same(actual, ctx.authorizedTaskAssignments.get(key))) return 'Task assignments can only change through task.assign.';
    const visibilityChangedOutsideOperation = hasUnauthorizedAssignmentVisibility(ctx, key, entry, previous, movedSource, cloneTask);
    if (visibilityChangedOutsideOperation) {
      return 'Task assignment visibility can only change through task.assign.';
    }
  } else {
    if (!same(actual, taskAssignees(cloneTask))) return 'A copied task assignment does not match its server-validated source.';
    if (entry.task.showAssignments !== cloneTask.showAssignments) {
      return 'Task assignment visibility can only change through task.assign.';
    }
  }
  if (accessibleAssignees(actual, assignmentBoardId, ctx.owner, accessCache).length !== actual.length) {
    return 'An assignee does not have active access to this board.';
  }
  return null;
}

function validateTaskAssignmentEntry(ctx: any, key: any, entry: any, previous: any, beforeByTaskId: any, nextByTaskId: any, accessCache: Map<any, any>) {
  const actual = taskAssignees(entry.task);
  const movedSource = previous ? null : uniqueMovedTaskSource(entry, key, beforeByTaskId, nextByTaskId);
  const cloneTask = previous || movedSource ? null : trustedCloneTask(ctx, entry.item.id, entry.task.id);
  if (ctx.authorizedTaskAssignments.has(key) || cloneTask) {
    return validateAuthorizedTaskAssignments(ctx, key, entry, actual, previous, movedSource, cloneTask, accessCache);
  }
  return validateExistingTaskAssignments(ctx, entry, actual, previous, movedSource, accessCache);
}

/** Guard task assignment metadata from generic item patches and copies. */
export const validateTaskAssignmentIntegrity = (ctx: any) => {
  if (ctx.restore) return null;
  const before = getTaskIndex(ctx.before);
  const next = getTaskIndex(ctx.items);
  const beforeByTaskId = getTaskEntriesById(before);
  const nextByTaskId = getTaskEntriesById(next);
  const accessCache = new Map<any, any>();

  for (const [key, assigned] of ctx.authorizedTaskAssignments) {
    const actual = next.get(key);
    if (!actual || !same(taskAssignees(actual.task), assigned)) return 'A task assignment target changed during the operation.';
  }

  for (const [key, visible] of ctx.authorizedTaskAssignmentVisibility) {
    const actual = next.get(key);
    if (!actual || actual.task.showAssignments !== visible) return 'A task assignment visibility target changed during the operation.';
  }

  for (const [key, entry] of next) {
    const error = validateTaskAssignmentEntry(ctx, key, entry, before.get(key), beforeByTaskId, nextByTaskId, accessCache);
    if (error) return error;
  }
  return null;
};
