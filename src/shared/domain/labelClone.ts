import { MAX_OPERATIONS } from './limits';

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

export const validateLabelCloneOperation = (operation: unknown) => {
  if (!isObject(operation) || operation.type !== 'labels.clone'
      || typeof operation.boardId !== 'string' || !ID_PATTERN.test(operation.boardId)
      || !Array.isArray(operation.sources) || !operation.sources.length
      || operation.sources.length > MAX_OPERATIONS || !isObject(operation.sourceRevisions)) {
    return 'Invalid label-copy operation.';
  }
  const sourceBoards = new Set<string>();
  const newItems = new Set<string>();
  for (const source of operation.sources) {
    if (!isObject(source) || Object.keys(source).some(key => !['sourceBoardId', 'sourceItemId', 'newItemId', 'sourceContainerId'].includes(key))
        || typeof source.sourceBoardId !== 'string' || !ID_PATTERN.test(source.sourceBoardId)
        || typeof source.sourceItemId !== 'string' || !ID_PATTERN.test(source.sourceItemId)
        || (source.sourceContainerId !== undefined && source.sourceContainerId !== null
          && (typeof source.sourceContainerId !== 'string' || !ID_PATTERN.test(source.sourceContainerId)))
        || typeof source.newItemId !== 'string' || !ID_PATTERN.test(source.newItemId)
        || source.sourceItemId === source.newItemId || newItems.has(source.newItemId)) {
      return 'Invalid label-copy source.';
    }
    sourceBoards.add(source.sourceBoardId);
    newItems.add(source.newItemId);
  }
  const sourceRevisions = operation.sourceRevisions;
  const revisionIds = Object.keys(sourceRevisions);
  if (revisionIds.length !== sourceBoards.size
      || revisionIds.some(id => !sourceBoards.has(id)
        || typeof sourceRevisions[id] !== 'number' || !Number.isSafeInteger(sourceRevisions[id]) || sourceRevisions[id] < 0)) {
    return 'Label-copy source revisions are invalid.';
  }
  return null;
};
