import {
  MAX_COMMENT_AUTHOR_NAME_LENGTH,
  MAX_COMMENT_MESSAGES,
  validateCommentMessages
} from '../../shared/domain/commentContent.js';
import { validateCommentOperation } from '../../shared/domain/commentOperations.js';
import { walkBoardItemTree } from '../../shared/domain/boardItems.js';
import { ITEM_TYPES, supportsAttachedComments } from '../../shared/domain/itemTypes.js';

const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };

const threadTarget = (rows, op) => {
  if (typeof op.itemId !== 'string' || !op.itemId) fail('A comment thread is required.', 400);
  if (op.threadId !== undefined) {
    const root = rows.find(item => item.id === op.itemId);
    const host = op.cardId === undefined
      ? supportsAttachedComments(root) ? root : null
      : root?.type === ITEM_TYPES.COLUMN
        ? root.data?.cards?.find(card => card?.id === op.cardId && supportsAttachedComments(card)) : null;
    const thread = host?.data?.attachedComments?.find(child => child?.id === op.threadId);
    if (!host || !thread || thread.type !== ITEM_TYPES.COMMENT) fail('The attached comment thread was not found.', 404);
    return { parent: root, thread, host };
  }
  if (op.cardId !== undefined) {
    const parent = rows.find(item => item.id === op.itemId && item.type === 'column');
    if (!parent || !Array.isArray(parent.data?.cards)) fail('The comment thread was not found.', 404);
    const thread = parent.data.cards.find(card => card?.id === op.cardId);
    if (!thread || thread.type !== 'comment') fail('The comment thread was not found.', 404);
    return { parent, thread };
  }
  const thread = rows.find(item => item.id === op.itemId);
  if (!thread || thread.type !== 'comment') fail('The comment thread was not found.', 404);
  return { parent: thread, thread };
};

const replaceMessages = (target, messages) => {
  target.thread.data = { ...target.thread.data, messages };
};

const getBeforeCommentIndex = ctx => {
  if (ctx.beforeCommentIndex) return ctx.beforeCommentIndex;
  const messagesById = new Map();
  const itemIds = new Set();
  for (const beforeRows of ctx.before.values()) {
    for (const { item } of walkBoardItemTree(beforeRows)) {
      if (typeof item?.id === 'string') itemIds.add(item.id);
      if (item?.type === 'comment') messagesById.set(item.id, structuredClone(item.data?.messages || []));
    }
  }
  ctx.beforeCommentIndex = { messagesById, itemIds };
  return ctx.beforeCommentIndex;
};

/** Index comment threads separately from board placements. */
export const indexCommentThreads = itemsByBoard => {
  const threads = new Map();
  for (const [boardId, rows] of itemsByBoard) {
    for (const entry of walkBoardItemTree(rows)) {
      if (entry.item?.type === 'comment' && typeof entry.item.id === 'string') {
        threads.set(entry.item.id, { ...entry, boardId });
      }
    }
  }
  return threads;
};

const messagesMatchTrustedState = (ctx, target) => {
  const current = target.thread.data?.messages;
  if (validateCommentMessages(current)) return false;
  const authorized = ctx.authorizedCommentMessages.get(target.thread.id);
  if (authorized) return JSON.stringify(current) === JSON.stringify(authorized);
  if (ctx.restore) return true;
  const originalMessages = getBeforeCommentIndex(ctx).messagesById.get(target.thread.id);
  if (originalMessages) return JSON.stringify(current) === JSON.stringify(originalMessages);
  const cloned = ctx.trustedCloneSnapshots.get(target.thread.id);
  if (cloned?.type === 'comment') return JSON.stringify(current) === JSON.stringify(cloned.data?.messages);
  const restored = ctx.restoredItemSnapshots.get(target.thread.id);
  if (restored?.type === 'comment') return JSON.stringify(current) === JSON.stringify(restored.data?.messages);
  return current.length === 0;
};

const boundedAuthorName = value => {
  let cleaned = '';
  for (const character of typeof value === 'string' ? value : '') {
    const code = character.codePointAt(0);
    cleaned += code <= 0x1f || (code >= 0x7f && code <= 0x9f) ? ' ' : character;
  }
  const name = cleaned.replace(/\s+/gu, ' ').trim().slice(0, MAX_COMMENT_AUTHOR_NAME_LENGTH);
  return name || 'Member';
};

const nextEditTimestamp = message => {
  const previousTime = Date.parse(message.editedAt || message.createdAt);
  return new Date(Math.max(Date.now(), Number.isFinite(previousTime) ? previousTime : 0)).toISOString();
};

/** Apply a server-authored comment message operation to an already-touched board. */
export const applyCommentOperation = (ctx, op, boardId, rows, { originalItem, getAuthorName }) => {
  const validationError = validateCommentOperation(op);
  if (validationError) fail(validationError, 400);

  const target = threadTarget(rows, op);
  const before = getBeforeCommentIndex(ctx);
  const threadExisted = before.messagesById.has(target.thread.id);
  const parentExisted = before.itemIds.has(target.parent.id);
  if (op.expectedItemRevision !== undefined) {
    originalItem(ctx, boardId, target.parent.id, op.expectedItemRevision);
  } else if (threadExisted || parentExisted || op.type !== 'comment.post') {
    fail('An expected item revision is required.', 400);
  }
  if (!messagesMatchTrustedState(ctx, target)) fail('Comment messages cannot be changed by this operation.', 403);

  const messages = structuredClone(target.thread.data.messages);
  const index = messages.findIndex(message => message.id === op.messageId);
  if (op.type === 'comment.post') {
    if (index >= 0) fail('This comment message id is already in use.', 409);
    if (messages.length >= MAX_COMMENT_MESSAGES) fail('This comment thread has reached its message limit.', 413);
    const authorName = getAuthorName(ctx.actor);
    messages.push({
      id: op.messageId,
      content: op.content,
      authorId: ctx.actor,
      authorName: boundedAuthorName(authorName),
      createdAt: new Date().toISOString()
    });
  } else {
    if (index < 0) fail('The comment message was not found.', 404);
    if (messages[index].authorId !== ctx.actor) fail('You can change only your own comments.', 403);
    if (op.type === 'comment.delete') {
      messages.splice(index, 1);
    } else {
      if (JSON.stringify(messages[index].content) !== JSON.stringify(op.content)) {
        messages[index] = { ...messages[index], content: op.content, editedAt: nextEditTimestamp(messages[index]) };
      }
    }
  }

  replaceMessages(target, messages);
  ctx.authorizedCommentMessages.set(target.thread.id, structuredClone(messages));
};

/** Reject author metadata changes through generic item operations. */
export const validateCommentThreadIntegrity = (ctx, nextIndex, beforeThreads, nextThreads) => {
  if (ctx.restore) return;
  for (const [id, entry] of nextThreads) {
    if (entry.kind !== 'attached-comment' && entry.item.data?.creatorId !== undefined) {
      return 'Only an attached comment thread can store a creator id.';
    }
    const previous = beforeThreads.get(id);
    if (previous?.item === entry.item && previous.item.data === entry.item.data) continue;
    const messages = entry.item.data?.messages;
    if (validateCommentMessages(messages)) return 'A comment thread has invalid messages.';
    const authorized = ctx.authorizedCommentMessages.get(id);
    if (authorized) {
      if (JSON.stringify(messages) !== JSON.stringify(authorized)) return 'Comment messages cannot be changed by this operation.';
      continue;
    }
    if (previous?.item.type === 'comment') {
      if (JSON.stringify(messages) !== JSON.stringify(previous.item.data?.messages)) return 'Comment messages require a comment operation.';
      continue;
    }
    const cloned = ctx.trustedCloneSnapshots.get(id);
    if (cloned?.type === 'comment' && JSON.stringify(messages) === JSON.stringify(cloned.data?.messages)) continue;
    const restored = ctx.restoredItemSnapshots.get(id);
    if (restored?.type === 'comment' && JSON.stringify(messages) === JSON.stringify(restored.data?.messages)) continue;
    if (messages.length !== 0) return 'New comment threads must start empty.';
  }
  for (const id of beforeThreads.keys()) {
    if (nextThreads.has(id)) continue;
    const replacement = nextIndex.get(id)?.item;
    if (replacement && replacement.type !== 'comment') return 'A comment thread cannot be changed to another item type.';
  }
  return null;
};
