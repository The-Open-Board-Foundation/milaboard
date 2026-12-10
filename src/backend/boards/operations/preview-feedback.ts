import { MAX_ITEM_DATA_BYTES, MAX_OPERATIONS } from '../../../shared/domain/limits';
import { validateItemData } from '../../../shared/domain/itemValidation';
import { validateItemReactionOperation } from '../../../shared/domain/itemReactions';
import { validateCommentOperation } from '../../../shared/domain/commentOperations';
import { getOwnerPreviewFeedbackWriteAccess } from '../public-links.service';

const fail = (message: any, status = 409, code: any = undefined) => {
  throw Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
};
const object = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = (value: any) => Number.isSafeInteger(value) && value >= 0;
const entityIdPattern = /^[0-9A-Za-z_-]{1,128}$/;

const hasOnlyKeys = (value: any, required: any, optional: any[] = []) => object(value)
  && required.every((key: any) => Object.hasOwn(value, key))
  && Object.keys(value).every(key => required.includes(key) || optional.includes(key));

const validatePreviewItemCreate = (operation: any, type: any) => {
  if (!hasOnlyKeys(operation, ['type', 'item']) || operation.type !== 'item.create') return false;
  const itemKeys = ['id', 'type', 'x', 'y', 'data'];
  if (!hasOnlyKeys(operation.item, itemKeys, ['section']) || operation.item.type !== type
      || !entityIdPattern.test(operation.item.id || '')
      || !Number.isFinite(operation.item.x) || !Number.isFinite(operation.item.y)
      || (operation.item.section !== undefined && operation.item.section !== 'canvas')) return false;

  const dataKeys = type === 'comment'
    ? ['messages', 'width', 'height']
    : ['strokes', 'width', 'height', 'originalWidth', 'originalHeight', 'scaleStrokes'];
  if (!hasOnlyKeys(operation.item.data, dataKeys, type === 'draw' ? ['createdAt'] : [])
      || Buffer.byteLength(JSON.stringify(operation.item.data), 'utf8') > MAX_ITEM_DATA_BYTES
      || validateItemData(operation.item)) return false;
  if (type === 'comment') return operation.item.data.messages.length === 0;
  return operation.item.data.scaleStrokes === true
    && (operation.item.data.createdAt === undefined
      || (Number.isSafeInteger(operation.item.data.createdAt) && operation.item.data.createdAt >= 0));
};

function validateNewPreviewComment(operations: any[]) {
  if (operations.length !== 2 || !validatePreviewItemCreate(operations[0], 'comment')) {
    fail('Preview supports only new Comments and Drawings.', 400);
  }
  const threadId = operations[0].item.id;
  const message = operations[1];
  if (!hasOnlyKeys(message, ['type', 'itemId', 'messageId', 'content'])
      || message.type !== 'comment.post' || message.itemId !== threadId
      || validateCommentOperation(message)) {
    fail('Preview supports only a new Comment with its first message.', 400);
  }
}

function validatePreviewReaction(reaction: any, targetBoardId: any) {
  if (validateItemReactionOperation(reaction)
      || (reaction.boardId !== undefined && reaction.boardId !== targetBoardId)) {
    fail('Preview item reaction request is invalid.', 400);
  }
}

export const validatePreviewFeedbackRequest = (body: any, targetBoardId: any) => {
  if (!hasOnlyKeys(body, ['mutationId', 'baseRevision', 'operations'])
      || !Array.isArray(body.operations) || !body.operations.length || body.operations.length > MAX_OPERATIONS) {
    fail('Invalid Preview feedback request.', 400);
  }
  const operations = body.operations;
  const drawingBatch = operations.every((operation: any) => validatePreviewItemCreate(operation, 'draw'));
  if (drawingBatch) return;
  if (operations.length === 1 && operations[0]?.type === 'item.react') {
    validatePreviewReaction(operations[0], targetBoardId);
    return;
  }
  if (operations.length === 1 && ['comment.post', 'comment.edit'].includes(operations[0]?.type)) {
    const message = operations[0];
    if (!hasOnlyKeys(message, ['type', 'itemId', 'messageId', 'content', 'expectedItemRevision'], ['cardId', 'threadId', 'taskId'])
        || !integer(message.expectedItemRevision) || validateCommentOperation(message)) {
      fail('Preview supports only a reply to or edit of an existing Comment.', 400);
    }
    return;
  }
  validateNewPreviewComment(operations);

};

export const validateOwnerPreviewFeedbackContext = (actor: any, requested: any, preview: any, requireEnabled: any) => {
  if (!preview || preview.targetBoardId !== requested || preview.currentSession?.() !== true) {
    fail('The Preview session is no longer available.', 401);
  }
  const access: any = getOwnerPreviewFeedbackWriteAccess(actor, preview.rootBoardId, requested);
  if (!access || access.ownerId !== actor || access.boardId !== requested) {
    fail('The Preview board is no longer available.', 404);
  }
  if (requireEnabled && !access.publishedFeedbackEnabled) {
    fail('Preview feedback is disabled for this board.', 403, 'OWNER_PREVIEW_FEEDBACK_DISABLED');
  }
  return access;
};

