import { MAX_BOARD_ITEMS } from './limits';
import { collectItemMentionOccurrences } from './mentionOccurrences';

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasOnlyKeys = (value: Record<string, unknown>, keys: Set<string>) => Object.keys(value).every(key => keys.has(key));
const validId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);
const hasBoardLinkNode = (value: unknown) => {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(hasBoardLinkNode);
  return isObject(value) && (value.type === 'boardLink' || Object.values(value).some(hasBoardLinkNode));
};
const hasCloneOrSyncKey = (value: unknown): boolean => {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(hasCloneOrSyncKey);
  return isObject(value) && Object.keys(value).some(key => /clone|sync/i.test(key) || hasCloneOrSyncKey(value[key]));
};
const stableValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stableValue(value[key])]));
};

/** Validate the server-trusted cross-owner To-do clone command. */
export const validateTodoSharedCloneOperation = (operation: unknown) => {
  if (!isObject(operation) || operation.type !== 'todos.cloneShared'
      || !hasOnlyKeys(operation, new Set(['type', 'boardId', 'sources', 'sourceRevisions']))
      || !validId(operation.boardId) || !Array.isArray(operation.sources)
      || operation.sources.length < 1 || operation.sources.length > MAX_BOARD_ITEMS
      || !isObject(operation.sourceRevisions)) return 'Invalid shared To-do clone operation.';

  const sourceBoards = new Set<string>();
  const newItems = new Set<string>();
  for (const source of operation.sources) {
    if (!isObject(source) || !hasOnlyKeys(source, new Set([
      'sourceBoardId', 'sourceItemId', 'sourceContainerId', 'newItemId', 'tasks'
    ])) || !validId(source.sourceBoardId) || !validId(source.sourceItemId)
        || !(source.sourceContainerId === undefined || source.sourceContainerId === null
          || validId(source.sourceContainerId))
        || !validId(source.newItemId) || source.newItemId === source.sourceItemId
        || newItems.has(source.newItemId) || !Array.isArray(source.tasks)
        || source.tasks.length > MAX_BOARD_ITEMS) return 'Invalid shared To-do clone source.';
    const sourceTaskIds = new Set<string>();
    const targetTaskIds = new Set<string>();
    for (const task of source.tasks) {
      if (!isObject(task) || !hasOnlyKeys(task, new Set(['sourceTaskId', 'targetTaskId']))
          || !validId(task.sourceTaskId) || !validId(task.targetTaskId)
          || task.sourceTaskId === task.targetTaskId
          || sourceTaskIds.has(task.sourceTaskId) || targetTaskIds.has(task.targetTaskId)) {
        return 'Invalid shared To-do task mapping.';
      }
      sourceTaskIds.add(task.sourceTaskId);
      targetTaskIds.add(task.targetTaskId);
    }
    sourceBoards.add(source.sourceBoardId);
    newItems.add(source.newItemId);
  }
  const revisions = operation.sourceRevisions;
  const revisionIds = Object.keys(revisions);
  if (revisionIds.length !== sourceBoards.size
      || revisionIds.some(id => !validId(id) || !sourceBoards.has(id)
        || !Number.isSafeInteger(revisions[id]) || typeof revisions[id] !== 'number' || (revisions[id] as number) < 0)) {
    return 'Shared To-do source revisions are invalid.';
  }
  return null;
};

/** Return whether an item contains only non-collaborative To-do content. */
type CopyItem = Record<string, unknown> & { type: string; data: Record<string, unknown> };
const isSafeCopyItem = (item: unknown): item is CopyItem => {
  if (!isObject(item) || item.type !== 'todo' || !isObject(item.data)) return false;
  if (hasCloneOrSyncKey(item.data)) return false;
  if (item.data.attachedComments !== undefined
      && (!Array.isArray(item.data.attachedComments) || item.data.attachedComments.length > 0)) return false;
  if (collectItemMentionOccurrences(item).length > 0) return false;
  return !hasBoardLinkNode(item.data);
};

export const isSafeCrossOwnerTodoCopyItem = (item: unknown): boolean => isSafeCopyItem(item);

/** Compare copied To-do snapshots after applying the supplied task ID map. */
export const matchesCrossOwnerTodoCopySnapshot = (source: unknown, target: unknown, taskMappings: unknown) => {
  if (!isSafeCopyItem(source) || !isSafeCopyItem(target)
      || source.type !== target.type || !Array.isArray(taskMappings)
      || !Array.isArray(source.data.tasks) || !Array.isArray(target.data.tasks)
      || source.data.tasks.length !== target.data.tasks.length
      || taskMappings.length !== source.data.tasks.length) return false;

  const sourceToTarget = new Map<string, string>();
  const targetIds = new Set<string>();
  for (const mapping of taskMappings) {
    if (!isObject(mapping) || !validId(mapping.sourceTaskId) || !validId(mapping.targetTaskId)
        || sourceToTarget.has(mapping.sourceTaskId) || targetIds.has(mapping.targetTaskId)) return false;
    sourceToTarget.set(mapping.sourceTaskId, mapping.targetTaskId);
    targetIds.add(mapping.targetTaskId);
  }
  for (let index = 0; index < source.data.tasks.length; index += 1) {
    const sourceTask = source.data.tasks[index];
    const targetTask = target.data.tasks[index];
    const mapping = taskMappings[index];
    if (!isObject(sourceTask) || !isObject(targetTask) || !isObject(mapping)
        || mapping.sourceTaskId !== sourceTask.id || mapping.targetTaskId !== targetTask.id
        || sourceToTarget.get(sourceTask.id as string) !== targetTask.id) return false;
  }

  const canonical = (item: CopyItem) => {
    const copy = { ...item };
    delete copy.id;
    delete copy.createdAt;
    delete copy.revision;
    delete copy.x;
    delete copy.y;
    delete copy.section;
    const data = { ...item.data };
    delete data.createdAt;
    delete data.reactions;
    data.tasks = (data.tasks as Record<string, unknown>[]).map(task => {
      const taskCopy = { ...task };
      delete taskCopy.id;
      return taskCopy;
    });
    copy.data = data;
    return copy;
  };
  return JSON.stringify(stableValue(canonical(source))) === JSON.stringify(stableValue(canonical(target)));
};
