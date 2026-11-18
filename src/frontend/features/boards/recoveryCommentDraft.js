import { validateCommentMessages } from '../../../shared/domain/commentContent.js';
import { validateCommentOperation } from '../../../shared/domain/commentOperations.js';
import { createStandaloneCommentReplyDraftScope, createAttachedCommentReplyDraftScope } from '../comments/commentReplyDraftScopes.js';
import { validCommentReplyContent, validCommentReplyDraftMessageId } from '../notes/editorDraftRecovery.js';

const sameJson = (left, right) => JSON.stringify(left) === JSON.stringify(right);

const comparableCommentContent = value => {
  if (Array.isArray(value)) return value.map(comparableCommentContent);
  if (!value || typeof value !== 'object') return value;
  const result = Object.fromEntries(Object.entries(value).map(([key, child]) => [key, comparableCommentContent(child)]));
  const attrs = result.attrs;
  if (attrs && result.type === 'paragraph') {
    if (attrs.size === 'normal') delete attrs.size;
    if (attrs.textAlign === 'left') delete attrs.textAlign;
    if (!Object.keys(attrs).length) delete result.attrs;
  } else if (attrs && result.type === 'heading' && attrs.textAlign === 'left') {
    delete attrs.textAlign;
    if (!Object.keys(attrs).length) delete result.attrs;
  } else if (attrs && result.type === 'orderedList' && attrs.start === 1) {
    delete attrs.start;
    if (!Object.keys(attrs).length) delete result.attrs;
  }
  return result;
};

export const sameCommentReplyContent = (left, right) => sameJson(
  comparableCommentContent(left), comparableCommentContent(right)
);

const findThreadTarget = (items, operation, boardScope) => {
  if (operation.threadId) {
    const root = items.find(item => item?.id === operation.itemId);
    const host = operation.cardId
      ? root?.type === 'column' ? root.data?.cards?.find(card => card?.id === operation.cardId) : null
      : root;
    const thread = host?.data?.attachedComments?.find(entry => entry?.id === operation.threadId);
    if (!root || !host || thread?.type !== 'comment') return null;
    const scope = createAttachedCommentReplyDraftScope({
      boardScope, rootItemId: operation.itemId, hostItemId: operation.cardId || operation.itemId,
      threadId: operation.threadId, taskId: thread.taskId ?? null,
      container: operation.cardId ? operation.itemId : null
    });
    return scope ? { scope, root, host, thread } : null;
  }

  const container = operation.cardId ? items.find(item => item?.id === operation.itemId && item.type === 'column') : null;
  const thread = operation.cardId
    ? container?.data?.cards?.find(card => card?.id === operation.cardId && card.type === 'comment')
    : items.find(item => item?.id === operation.itemId && item.type === 'comment');
  if (!thread) return null;
  const scope = createStandaloneCommentReplyDraftScope(boardScope, thread.id, {
    rootItemId: container?.id || thread.id, hostItemId: thread.id, container: container?.id || null
  });
  return scope ? { scope, root: container || thread, host: thread, thread } : null;
};

/** Inspect one archived comment post without sending it. */
export const planArchivedCommentReplyDraft = ({ envelope, archivedBoard, boardKey, stableBoardId, currentItems, authUserId }) => {
  const flight = envelope?.flight;
  const operations = flight?.body?.operations;
  if (!flight || flight.kind !== 'edit' || flight.root !== boardKey || !Array.isArray(operations)
      || Object.keys(flight).some(key => !['root', 'kind', 'captured', 'accessGenerations', 'body'].includes(key))
      || operations.length !== 1 || operations[0]?.type !== 'comment.post'
      || flight.body.baseRevision !== archivedBoard?.revision
      || flight.body.boardRevisions?.[stableBoardId] !== archivedBoard?.revision) return null;
  const operation = operations[0];
  if (operation.boardId !== stableBoardId || validateCommentOperation(operation)
      || !validCommentReplyDraftMessageId(operation.messageId) || !validCommentReplyContent(operation.content)) return null;
  const capturedItems = flight.captured?.[boardKey];
  if (!Array.isArray(capturedItems)) return null;
  const current = findThreadTarget(currentItems || [], operation, boardKey);
  const captured = findThreadTarget(capturedItems, operation, boardKey);
  if (!current || !captured || !sameJson(current.scope, captured.scope)
      || validateCommentMessages(current.thread.data?.messages) || validateCommentMessages(captured.thread.data?.messages)) {
    return { state: 'conflict', messageId: operation.messageId, content: operation.content };
  }

  const existing = current.thread.data.messages.find(message => message.id === operation.messageId);
  if (existing) {
    const samePost = existing.authorId === authUserId && sameCommentReplyContent(existing.content, operation.content);
    return { state: samePost ? 'already-sent' : 'conflict', scope: current.scope,
      messageId: operation.messageId, content: operation.content };
  }
  if (!sameJson(current.thread.data.messages, captured.thread.data.messages)) {
    return { state: 'conflict', scope: current.scope, messageId: operation.messageId, content: operation.content };
  }
  return { state: 'safe', scope: current.scope, messageId: operation.messageId, content: operation.content };
};
