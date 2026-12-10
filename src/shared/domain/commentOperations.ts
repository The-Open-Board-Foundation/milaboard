import { isValidCommentReactionEmoji, validateCommentMessageContent } from './commentContent';

const OPERATION_TYPES = new Set<unknown>(['comment.post', 'comment.edit', 'comment.delete', 'comment.react', 'comment.thread.delete', 'comment.thread.detach']);
const OPERATION_KEYS = new Set<unknown>([
  'type', 'boardId', 'itemId', 'cardId', 'threadId', 'taskId', 'messageId', 'content', 'emoji', 'expectedItemRevision', 'x', 'y', 'section', 'beforeItemId'
]);
const SAFE_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isSafeId = (value: unknown) => typeof value === 'string' && SAFE_ID_PATTERN.test(value);

/** Return true for a supported comment command type. */
export const isCommentOperationType = (type: unknown) => OPERATION_TYPES.has(type);

const hasThreadTarget = (operation: Record<string, unknown>) =>
  Object.hasOwn(operation, 'threadId') && !['messageId', 'content', 'emoji'].some(field => Object.hasOwn(operation, field));

const validateDetach = (operation: Record<string, unknown>) => {
  if (!hasThreadTarget(operation)
    || (operation.section !== undefined && operation.section !== 'canvas' && operation.section !== 'unsorted')) {
    return 'A comment thread detach operation is invalid.';
  }
  const section = operation.section || 'canvas';
  if (section === 'canvas') {
    if (!Number.isFinite(operation.x) || !Number.isFinite(operation.y) || Object.hasOwn(operation, 'beforeItemId')) {
      return 'A canvas comment detach requires coordinates.';
    }
  } else if (!Object.hasOwn(operation, 'beforeItemId')
      || Object.hasOwn(operation, 'x') || Object.hasOwn(operation, 'y')) {
    return 'An Unsorted comment detach requires an insertion target and cannot set canvas coordinates.';
  }
  return null;
};

const validateCommentDestination = (operation: Record<string, unknown>) => {
  if (Object.hasOwn(operation, 'expectedItemRevision')
    && (typeof operation.expectedItemRevision !== 'number' || !Number.isSafeInteger(operation.expectedItemRevision) || operation.expectedItemRevision < 0)) {
    return 'A comment operation has an invalid item revision.';
  }
  if (operation.type !== 'comment.thread.detach'
      && (Object.hasOwn(operation, 'x') || Object.hasOwn(operation, 'y')
        || Object.hasOwn(operation, 'section') || Object.hasOwn(operation, 'beforeItemId'))) {
    return 'Only a comment thread detach operation can set a destination.';
  }
  return null;
};

const validateCommentTarget = (operation: Record<string, unknown>) => {
  if (!isSafeId(operation.itemId)) return 'A comment operation has an invalid item id.';
  for (const [field, label] of [['boardId', 'board'], ['cardId', 'card'], ['threadId', 'thread'], ['taskId', 'task']]) {
    if (Object.hasOwn(operation, field) && !isSafeId(operation[field])) return `A comment operation has an invalid ${label} id.`;
  }
  if (Object.hasOwn(operation, 'taskId') && !Object.hasOwn(operation, 'threadId')) {
    return 'A task comment operation requires an attached thread.';
  }
  if (Object.hasOwn(operation, 'beforeItemId') && operation.beforeItemId !== null && !isSafeId(operation.beforeItemId)) {
    return 'A comment operation has an invalid Unsorted insertion target.';
  }
  if (Object.hasOwn(operation, 'threadId') && operation.cardId === operation.itemId) {
    return 'A comment thread has an invalid attached target.';
  }
  if (operation.type !== 'comment.thread.delete' && operation.type !== 'comment.thread.detach' && !isSafeId(operation.messageId)) return 'A comment operation has an invalid message id.';
  return validateCommentDestination(operation);
};

/** Validate the shared comment command DTO. Return an error string or null. */
export const validateCommentOperation = (operation: unknown) => {
  if (!isObject(operation)) return 'A comment operation must be an object.';
  if (!isCommentOperationType(operation.type)) return 'The comment operation type is invalid.';
  if (Object.keys(operation).some(key => !OPERATION_KEYS.has(key))) {
    return 'A comment operation contains unsupported fields.';
  }
  const targetError = validateCommentTarget(operation);
  if (targetError) return targetError;

  if (operation.type === 'comment.react') {
    if (Object.hasOwn(operation, 'content')) return 'A comment reaction cannot contain message content.';
    if (!isValidCommentReactionEmoji(operation.emoji)) {
      return 'A comment reaction has an invalid emoji.';
    }
    return null;
  }
  if (operation.type === 'comment.thread.delete') {
    if (!hasThreadTarget(operation)) {
      return 'A comment thread delete operation is invalid.';
    }
    return null;
  }
  if (operation.type === 'comment.thread.detach') return validateDetach(operation);
  if (Object.hasOwn(operation, 'emoji')) return 'A comment message operation cannot contain a reaction emoji.';
  if (operation.type === 'comment.delete') {
    if (Object.hasOwn(operation, 'content')) return 'A comment delete operation cannot contain message content.';
    return null;
  }

  if (!Object.hasOwn(operation, 'content')) return 'A comment post or edit operation requires message content.';
  return validateCommentMessageContent(operation.content);
};
