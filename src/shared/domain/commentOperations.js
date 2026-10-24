import { validateCommentMessageContent } from './commentContent.js';

const OPERATION_TYPES = new Set(['comment.post', 'comment.edit', 'comment.delete']);
const OPERATION_KEYS = new Set([
  'type', 'boardId', 'itemId', 'cardId', 'threadId', 'messageId', 'content', 'expectedItemRevision'
]);
const SAFE_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isSafeId = value => typeof value === 'string' && SAFE_ID_PATTERN.test(value);

/** Return true for a supported comment command type. */
export const isCommentOperationType = type => OPERATION_TYPES.has(type);

/** Validate the shared comment command DTO. Return an error string or null. */
export const validateCommentOperation = operation => {
  if (!isObject(operation)) return 'A comment operation must be an object.';
  if (!isCommentOperationType(operation.type)) return 'The comment operation type is invalid.';
  if (Object.keys(operation).some(key => !OPERATION_KEYS.has(key))) {
    return 'A comment operation contains unsupported fields.';
  }
  if (!isSafeId(operation.itemId)) return 'A comment operation has an invalid item id.';
  if (Object.hasOwn(operation, 'boardId') && !isSafeId(operation.boardId)) {
    return 'A comment operation has an invalid board id.';
  }
  if (Object.hasOwn(operation, 'cardId') && !isSafeId(operation.cardId)) {
    return 'A comment operation has an invalid card id.';
  }
  if (Object.hasOwn(operation, 'threadId') && !isSafeId(operation.threadId)) {
    return 'A comment operation has an invalid thread id.';
  }
  if (Object.hasOwn(operation, 'threadId') && operation.cardId === operation.itemId) {
    return 'A comment thread has an invalid attached target.';
  }
  if (!isSafeId(operation.messageId)) return 'A comment operation has an invalid message id.';
  if (Object.hasOwn(operation, 'expectedItemRevision')
    && (!Number.isSafeInteger(operation.expectedItemRevision) || operation.expectedItemRevision < 0)) {
    return 'A comment operation has an invalid item revision.';
  }

  if (operation.type === 'comment.delete') {
    if (Object.hasOwn(operation, 'content')) return 'A comment delete operation cannot contain message content.';
    return null;
  }

  if (!Object.hasOwn(operation, 'content')) return 'A comment post or edit operation requires message content.';
  return validateCommentMessageContent(operation.content);
};
