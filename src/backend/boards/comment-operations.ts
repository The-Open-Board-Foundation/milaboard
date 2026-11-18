import {
  MAX_COMMENT_AUTHOR_NAME_LENGTH,
  MAX_COMMENT_MESSAGES,
  MAX_COMMENT_REACTION_EMOJIS,
  MAX_COMMENT_REACTION_ENTRIES,
  validateCommentMessages
} from '../../shared/domain/commentContent';
import { validateCommentOperation } from '../../shared/domain/commentOperations';
import { walkBoardItemTree } from '../../shared/domain/boardItems';
import { ITEM_TYPES, supportsAttachedComments } from '../../shared/domain/itemTypes';
import { itemSection } from '../../shared/domain/itemSections';

const fail = (message: any, status = 409) => { throw Object.assign(new Error(message), { status }); };

export const resolveCommentOperationTarget = (rows: any, op: any) => {
  if (typeof op.itemId !== 'string' || !op.itemId) fail('A comment thread is required.', 400);
  if (op.threadId !== undefined) {
    const root = rows.find((item: any) => item.id === op.itemId);
    const host = op.cardId === undefined
      ? supportsAttachedComments(root) ? root : null
      : root?.type === ITEM_TYPES.COLUMN
        ? root.data?.cards?.find((card: any) => card?.id === op.cardId && supportsAttachedComments(card)) : null;
    const thread = host?.data?.attachedComments?.find((child: any) => child?.id === op.threadId);
    if (!host || !thread || thread.type !== ITEM_TYPES.COMMENT) fail('The attached comment thread was not found.', 404);
    if (Object.hasOwn(op, 'taskId')
        && (host.type !== ITEM_TYPES.TODO || thread.taskId !== op.taskId
          || !host.data?.tasks?.some((task: any) => task?.id === op.taskId))) {
      fail('The task comment thread was not found.', 404);
    }
    return { parent: root, thread, host };
  }
  if (op.cardId !== undefined) {
    const parent = rows.find((item: any) => item.id === op.itemId && item.type === 'column');
    if (!parent || !Array.isArray(parent.data?.cards)) fail('The comment thread was not found.', 404);
    const thread = parent.data.cards.find((card: any) => card?.id === op.cardId);
    if (!thread || thread.type !== 'comment') fail('The comment thread was not found.', 404);
    return { parent, thread };
  }
  const thread = rows.find((item: any) => item.id === op.itemId);
  if (!thread || thread.type !== 'comment') fail('The comment thread was not found.', 404);
  return { parent: thread, thread };
};

const replaceMessages = (target: any, messages: any) => {
  target.thread.data = { ...target.thread.data, messages };
};

const getBeforeCommentIndex = (ctx: any) => {
  if (ctx.beforeCommentIndex) return ctx.beforeCommentIndex;
  const messagesById = new Map<any, any>();
  const itemIds = new Set<any>();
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
export const indexCommentThreads = (itemsByBoard: any) => {
  const threads = new Map<any, any>();
  for (const [boardId, rows] of itemsByBoard) {
    for (const entry of walkBoardItemTree(rows)) {
      if (entry.item?.type === 'comment' && typeof entry.item.id === 'string') {
        threads.set(entry.item.id, { ...entry, boardId });
      }
    }
  }
  return threads;
};

const messagesMatchTrustedState = (ctx: any, target: any) => {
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

const boundedAuthorName = (value: any) => {
  let cleaned = '';
  for (const character of typeof value === 'string' ? value : '') {
    const code: any = character.codePointAt(0);
    cleaned += code <= 0x1f || (code >= 0x7f && code <= 0x9f) ? ' ' : character;
  }
  const name = cleaned.replace(/\s+/gu, ' ').trim().slice(0, MAX_COMMENT_AUTHOR_NAME_LENGTH);
  return name || 'Member';
};

const nextEditTimestamp = (message: any) => {
  const previousTime = Date.parse(message.editedAt || message.createdAt);
  return new Date(Math.max(Date.now(), Number.isFinite(previousTime) ? previousTime : 0)).toISOString();
};

/** Apply a server-authored comment message operation to an already-touched board. */
export const applyCommentOperation = (ctx: any, op: any, boardId: any, rows: any, { originalItem, getAuthorName }: any) => {
  const validationError = validateCommentOperation(op);
  if (validationError) fail(validationError, 400);

  const target = resolveCommentOperationTarget(rows, op);
  const before = getBeforeCommentIndex(ctx);
  const threadExisted = before.messagesById.has(target.thread.id);
  const parentExisted = before.itemIds.has(target.parent.id);
  if (op.expectedItemRevision !== undefined) {
    originalItem(ctx, boardId, target.parent.id, op.expectedItemRevision);
  } else if (threadExisted || parentExisted || op.type !== 'comment.post') {
    fail('An expected item revision is required.', 400);
  }
  if (!messagesMatchTrustedState(ctx, target)) fail('Comment messages cannot be changed by this operation.', 403);

  if (op.type === 'comment.thread.delete') {
    const messages = target.thread.data?.messages || [];
    const canDeleteEmptyThread = messages.length === 0 && target.thread.data?.creatorId === ctx.actor;
    const canDeleteAuthoredThread = messages.length > 0 && messages.every((message: any) => message.authorId === ctx.actor);
    if (!canDeleteEmptyThread && !canDeleteAuthoredThread) fail('This comment thread contains messages you cannot delete.', 403);
    ctx.authorizedAttachedCommentDeletes?.add(target.thread.id);
    target.host.data = { ...target.host.data,
      attachedComments: target.host.data.attachedComments.filter((child: any) => child.id !== target.thread.id) };
    return;
  }

  if (op.type === 'comment.thread.detach') {
    if (!target.host || !Array.isArray(target.host.data?.attachedComments)) {
      fail('The attached comment thread was not found.', 404);
    }
    if (rows.some((row: any) => row.id === target.thread.id)) fail('The comment thread already exists on the board.', 409);
    ctx.authorizedAttachedCommentDetaches?.add(target.thread.id);
    target.host.data = { ...target.host.data,
      attachedComments: target.host.data.attachedComments.filter((child: any) => child.id !== target.thread.id) };
    const data = { ...target.thread.data };
    delete data.creatorId;
    const section = op.section || 'canvas';
    const detached = section === 'unsorted'
      ? { ...target.thread, x: 0, y: 0, section: 'unsorted', data }
      : { ...target.thread, x: op.x, y: op.y, data };
    delete detached.taskId;
    if (section === 'unsorted') {
      const insertionIndex = op.beforeItemId === null || op.beforeItemId === undefined
        ? (() => {
          let lastUnsorted = -1;
          rows.forEach((row: any, index: any) => { if (itemSection(row) === 'unsorted') lastUnsorted = index; });
          return lastUnsorted < 0 ? rows.length : lastUnsorted + 1;
        })()
        : rows.findIndex((row: any) => row.id === op.beforeItemId && itemSection(row) === 'unsorted');
      if (insertionIndex < 0) fail('The Unsorted insertion target is no longer available.', 409);
      rows.splice(insertionIndex, 0, detached);
    } else {
      delete detached.section;
      rows.push(detached);
    }
    return;
  }

  const messages = structuredClone(target.thread.data.messages);
  const index = messages.findIndex((message: any) => message.id === op.messageId);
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
    if (op.type === 'comment.react') {
      const message = messages[index];
      const reactions = structuredClone(message.reactions || []);
      const reactionIndex = reactions.findIndex((reaction: any) => reaction.emoji === op.emoji);
      if (reactionIndex < 0) {
        if (reactions.length >= MAX_COMMENT_REACTION_EMOJIS) fail('This comment has reached its reaction limit.', 413);
        const totalUsers = reactions.reduce((total: any, reaction: any) => total + reaction.userIds.length, 0);
        if (totalUsers >= MAX_COMMENT_REACTION_ENTRIES) fail('This comment has reached its reaction limit.', 413);
        reactions.push({ emoji: op.emoji, userIds: [ctx.actor] });
      } else {
        const users = reactions[reactionIndex].userIds;
        const actorIndex = users.indexOf(ctx.actor);
        if (actorIndex >= 0) {
          users.splice(actorIndex, 1);
          if (!users.length) reactions.splice(reactionIndex, 1);
        } else {
          const totalUsers = reactions.reduce((total: any, reaction: any) => total + reaction.userIds.length, 0);
          if (totalUsers >= MAX_COMMENT_REACTION_ENTRIES) fail('This comment has reached its reaction limit.', 413);
          users.push(ctx.actor);
        }
      }
      messages[index] = { ...message, ...(reactions.length ? { reactions } : {}) };
      if (!reactions.length) delete messages[index].reactions;
    } else if (messages[index].authorId !== ctx.actor) fail('You can change only your own comments.', 403);
    else if (op.type === 'comment.delete') {
      messages.splice(index, 1);
    } else if (op.type === 'comment.edit') {
      if (JSON.stringify(messages[index].content) !== JSON.stringify(op.content)) {
        messages[index] = { ...messages[index], content: op.content, editedAt: nextEditTimestamp(messages[index]) };
      }
    }
  }

  replaceMessages(target, messages);
  ctx.authorizedCommentMessages.set(target.thread.id, structuredClone(messages));
};

/** Reject author metadata changes through generic item operations. */
export const validateCommentThreadIntegrity = (ctx: any, nextIndex: any, beforeThreads: any, nextThreads: any) => {
  if (ctx.restore) return;
  for (const [id, entry] of nextThreads) {
    if (entry.kind !== 'attached-comment' && entry.item.data?.creatorId !== undefined) {
      return 'Only an attached comment thread can store a creator id.';
    }
    const previous = beforeThreads.get(id);
    if (previous && previous.kind !== entry.kind
        && (previous.kind === 'attached-comment' || entry.kind === 'attached-comment')
        && !(previous.kind === 'attached-comment' && entry.kind === 'item'
          && ctx.authorizedAttachedCommentDetaches?.has(id))) {
      return 'A comment thread can change placement only through an authorized comment operation.';
    }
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
    const previous = beforeThreads.get(id);
    if (previous?.kind === 'attached-comment' && ctx.authorizedAttachedCommentDetaches?.has(id)
        && nextIndex.get(id)?.item?.type === 'comment') continue;
    if (previous?.kind === 'attached-comment' && !ctx.authorizedAttachedCommentDeletes?.has(id)) {
      const hostId = previous.parentItem?.id;
      if (hostId && nextIndex.has(hostId)) {
        return 'An attached comment thread can be removed only by an authorized comment operation.';
      }
    }
    const replacement = nextIndex.get(id)?.item;
    if (replacement && replacement.type !== 'comment') return 'A comment thread cannot be changed to another item type.';
  }
  return null;
};
