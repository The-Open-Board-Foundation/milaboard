const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export const normalizeOwnerPreviewCommentTarget = value => {
  if (typeof value === 'string' && ID_PATTERN.test(value)) return { itemId: value };
  if (!isObject(value) || Object.keys(value).some(key => !['itemId', 'cardId', 'threadId', 'taskId'].includes(key))) return null;
  if (!ID_PATTERN.test(value.itemId || '')
      || value.cardId !== undefined && !ID_PATTERN.test(value.cardId)
      || value.threadId !== undefined && !ID_PATTERN.test(value.threadId)
      || value.taskId !== undefined && (!ID_PATTERN.test(value.taskId) || !value.threadId)) return null;
  return { itemId: value.itemId, ...(value.cardId ? { cardId: value.cardId } : {}),
    ...(value.threadId ? { threadId: value.threadId } : {}), ...(value.taskId ? { taskId: value.taskId } : {}) };
};

export const ownerPreviewCommentTargetScope = (target, threadId) => {
  const normalized = normalizeOwnerPreviewCommentTarget(target);
  if (!normalized) return null;
  if (!normalized.cardId && !normalized.threadId && normalized.itemId === threadId) return threadId;
  return normalized;
};

export const ownerPreviewCommentTargetMatchesOperation = (target, operation) => {
  const normalized = normalizeOwnerPreviewCommentTarget(target);
  if (!normalized || !isObject(operation) || operation.itemId !== normalized.itemId) return false;
  const matchesOptional = key => Object.hasOwn(operation, key)
    ? normalized[key] !== undefined && operation[key] === normalized[key]
    : normalized[key] === undefined;
  return matchesOptional('cardId') && matchesOptional('threadId') && matchesOptional('taskId');
};

export const ownerPreviewCommentTargetKey = target => {
  const normalized = normalizeOwnerPreviewCommentTarget(target);
  return normalized ? JSON.stringify(normalized.taskId
    ? [normalized.itemId, normalized.cardId || null, normalized.threadId || null, normalized.taskId]
    : [normalized.itemId, normalized.cardId || null, normalized.threadId || null]) : '';
};
