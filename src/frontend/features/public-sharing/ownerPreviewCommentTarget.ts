const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

const validTargetIds = (value: any) => ID_PATTERN.test(value.itemId || '')
  && (value.cardId === undefined || ID_PATTERN.test(value.cardId))
  && (value.threadId === undefined || ID_PATTERN.test(value.threadId))
  && (value.taskId === undefined || (ID_PATTERN.test(value.taskId) && Boolean(value.threadId)));

export const normalizeOwnerPreviewCommentTarget = (value: any) => {
  if (typeof value === 'string' && ID_PATTERN.test(value)) return { itemId: value };
  if (!isObject(value) || Object.keys(value).some(key => !['itemId', 'cardId', 'threadId', 'taskId'].includes(key))) return null;
  if (!validTargetIds(value)) return null;
  return { itemId: value.itemId, ...(value.cardId ? { cardId: value.cardId } : {}),
    ...(value.threadId ? { threadId: value.threadId } : {}), ...(value.taskId ? { taskId: value.taskId } : {}) };
};

export const ownerPreviewCommentTargetScope = (target: any, threadId: any) => {
  const normalized = normalizeOwnerPreviewCommentTarget(target);
  if (!normalized) return null;
  if (!normalized.cardId && !normalized.threadId && normalized.itemId === threadId) return threadId;
  return normalized;
};

export const ownerPreviewCommentTargetMatchesOperation = (target: any, operation: any) => {
  const normalized: Record<string, any> = normalizeOwnerPreviewCommentTarget(target) as any;
  if (!normalized || !isObject(operation) || operation.itemId !== normalized.itemId) return false;
  const matchesOptional = (key: any) => Object.hasOwn(operation, key)
    ? normalized[key] !== undefined && operation[key] === normalized[key]
    : normalized[key] === undefined;
  return matchesOptional('cardId') && matchesOptional('threadId') && matchesOptional('taskId');
};

export const ownerPreviewCommentTargetKey = (target: any) => {
  const normalized = normalizeOwnerPreviewCommentTarget(target);
  return normalized ? JSON.stringify(normalized.taskId
    ? [normalized.itemId, normalized.cardId || null, normalized.threadId || null, normalized.taskId]
    : [normalized.itemId, normalized.cardId || null, normalized.threadId || null]) : '';
};
