import { validateCommentMessages } from '../../../shared/domain/commentContent';
import { validateCommentOperation } from '../../../shared/domain/commentOperations';
import { createStandaloneCommentReplyDraftScope, createAttachedCommentReplyDraftScope } from '../../../cards/comment/commentReplyDraftScopes';
import { validCommentReplyContent, validCommentReplyDraftMessageId } from '../notes/editorDraftRecovery';

const sameJson = (left: any, right: any) => JSON.stringify(left) === JSON.stringify(right);

const DEFAULT_ATTRS: Record<string, Record<string, any>> = {
  paragraph: { size: 'normal', textAlign: 'left' },
  heading: { textAlign: 'left' },
  orderedList: { start: 1 },
};

/** Remove attributes that equal their editor defaults. */
const stripDefaultAttrs = (result: any) => {
  const attrs = result.attrs;
  if (!attrs || !Object.hasOwn(DEFAULT_ATTRS, result.type)) return;
  const defaults = DEFAULT_ATTRS[result.type];
  let removed = result.type === 'paragraph';
  for (const [key, value] of Object.entries(defaults)) {
    if (attrs[key] !== value) continue;
    delete attrs[key];
    removed = true;
  }
  if (removed && !Object.keys(attrs).length) delete result.attrs;
};

const comparableCommentContent = (value: any): any => {
  if (Array.isArray(value)) return value.map(comparableCommentContent);
  if (!value || typeof value !== 'object') return value;
  const result: any = Object.fromEntries(Object.entries<any>(value).map(([key, child]): any => [key, comparableCommentContent(child)]));
  stripDefaultAttrs(result);
  return result;
};

export const sameCommentReplyContent = (left: any, right: any) => sameJson(
  comparableCommentContent(left), comparableCommentContent(right)
);

const findAttachedHost = (items: any, operation: any) => {
  const root = items.find((item: any) => item?.id === operation.itemId);
  if (!operation.cardId) return { root, host: root };
  const host = root?.type === 'column' ? root.data?.cards?.find((card: any) => card?.id === operation.cardId) : null;
  return { root, host };
};

const findAttachedThreadTarget = (items: any, operation: any, boardScope: any) => {
  const { root, host } = findAttachedHost(items, operation);
  const thread = host?.data?.attachedComments?.find((entry: any) => entry?.id === operation.threadId);
  if (!root || !host || thread?.type !== 'comment') return null;
  const scope = createAttachedCommentReplyDraftScope({
    boardScope, rootItemId: operation.itemId, hostItemId: operation.cardId || operation.itemId,
    threadId: operation.threadId, taskId: thread.taskId ?? null,
    container: operation.cardId ? operation.itemId : null
  });
  return scope ? { scope, root, host, thread } : null;
};

const findStandaloneThreadTarget = (items: any, operation: any, boardScope: any) => {
  const container = operation.cardId ? items.find((item: any) => item?.id === operation.itemId && item.type === 'column') : null;
  const thread = operation.cardId
    ? container?.data?.cards?.find((card: any) => card?.id === operation.cardId && card.type === 'comment')
    : items.find((item: any) => item?.id === operation.itemId && item.type === 'comment');
  if (!thread) return null;
  const scope = createStandaloneCommentReplyDraftScope(boardScope, thread.id, {
    rootItemId: container?.id || thread.id, hostItemId: thread.id, container: container?.id || null
  });
  return scope ? { scope, root: container || thread, host: thread, thread } : null;
};

const findThreadTarget = (items: any, operation: any, boardScope: any) => (operation.threadId
  ? findAttachedThreadTarget(items, operation, boardScope)
  : findStandaloneThreadTarget(items, operation, boardScope));

const FLIGHT_KEYS = ['root', 'kind', 'captured', 'accessGenerations', 'body'];

const isSingleCommentPostFlight = (flight: any, boardKey: any, archivedBoard: any, stableBoardId: any) => {
  const operations = flight?.body?.operations;
  return Boolean(flight) && flight.kind === 'edit' && flight.root === boardKey && Array.isArray(operations)
    && Object.keys(flight).every(key => FLIGHT_KEYS.includes(key))
    && operations.length === 1 && operations[0]?.type === 'comment.post'
    && flight.body.baseRevision === archivedBoard?.revision
    && flight.body.boardRevisions?.[stableBoardId] === archivedBoard?.revision;
};

const isValidCommentPost = (operation: any, stableBoardId: any) => operation.boardId === stableBoardId
  && !validateCommentOperation(operation)
  && validCommentReplyDraftMessageId(operation.messageId) && validCommentReplyContent(operation.content);

/** Return the single comment.post operation of a valid archived flight, or null. */
const readCommentPostOperation = (flight: any, boardKey: any, archivedBoard: any, stableBoardId: any) => {
  if (!isSingleCommentPostFlight(flight, boardKey, archivedBoard, stableBoardId)) return null;
  const operation = flight.body.operations[0];
  return isValidCommentPost(operation, stableBoardId) ? operation : null;
};

const classifyReplyPost = (current: any, captured: any, operation: any, authUserId: any) => {
  const base = { scope: current.scope, messageId: operation.messageId, content: operation.content };
  const existing = current.thread.data.messages.find((message: any) => message.id === operation.messageId);
  if (existing) {
    const samePost = existing.authorId === authUserId && sameCommentReplyContent(existing.content, operation.content);
    return { state: samePost ? 'already-sent' : 'conflict', ...base };
  }
  const unchanged = sameJson(current.thread.data.messages, captured.thread.data.messages);
  return { state: unchanged ? 'safe' : 'conflict', ...base };
};

type ArchivedReplyPlan = {
  state: string;
  scope?: NonNullable<ReturnType<typeof findThreadTarget>>['scope'];
  messageId: string;
  content: unknown;
};

/** Inspect one archived comment post without sending it. */
export const planArchivedCommentReplyDraft = ({ envelope, archivedBoard, boardKey, stableBoardId, currentItems, authUserId }: any): ArchivedReplyPlan | null => {
  const flight = envelope?.flight;
  const operation = readCommentPostOperation(flight, boardKey, archivedBoard, stableBoardId);
  if (!operation) return null;
  const capturedItems = flight.captured?.[boardKey];
  if (!Array.isArray(capturedItems)) return null;
  const current = findThreadTarget(currentItems || [], operation, boardKey);
  const captured = findThreadTarget(capturedItems, operation, boardKey);
  if (!current || !captured || !sameJson(current.scope, captured.scope)
      || validateCommentMessages(current.thread.data?.messages) || validateCommentMessages(captured.thread.data?.messages)) {
    return { state: 'conflict', messageId: operation.messageId, content: operation.content };
  }
  return classifyReplyPost(current, captured, operation, authUserId);
};
