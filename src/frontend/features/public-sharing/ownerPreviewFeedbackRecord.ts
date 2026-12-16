import { validateCommentMessageContent, MAX_COMMENT_MESSAGE_TEXT_BYTES } from '../../../shared/domain/commentContent';
import { validateItemReactionOperation } from '../../../shared/domain/itemReactions';
import { normalizeOwnerPreviewCommentTarget, ownerPreviewCommentTargetMatchesOperation } from './ownerPreviewCommentTarget';

export const STORAGE_VERSION = 1;
export const MAX_FEEDBACK_RECORD_BYTES = 4 * 1024 * 1024;
const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasOnlyKeys = (value: any, allowed: any) => isObject(value) && Object.keys(value).every(key => allowed.includes(key));
export const byteLength = (value: any) => new TextEncoder().encode(value).byteLength;
export const validActor = (value: any) => typeof value === 'string' && value.length > 0;
export const validKind = (value: any) => value === 'comment' || value === 'draw' || value === 'reply' || value === 'reaction';
export const isScopedKind = (kind: any) => kind === 'reply' || kind === 'reaction';
export const normalizeOwnerPreviewReactionTarget = (value: any) => {
  if (!hasOnlyKeys(value, ['itemId', 'cardId']) || !ID_PATTERN.test(value.itemId || '')
      || (value.cardId !== undefined && !ID_PATTERN.test(value.cardId || ''))) return null;
  return { itemId: value.itemId, ...(value.cardId ? { cardId: value.cardId } : {}) };
};
const scopeKey = (scopeId: any, kind: any) => {
  if (typeof scopeId === 'string') return scopeId.startsWith('target-') ? `string-${scopeId}` : scopeId;
  const target = kind === 'reply' ? normalizeOwnerPreviewCommentTarget(scopeId)
    : kind === 'reaction' ? normalizeOwnerPreviewReactionTarget(scopeId) : null;
  return target ? `target-${encodeURIComponent(JSON.stringify(target))}` : '';
};
export const decodeTargetScope = (scopeId: string) => {
  try { return JSON.parse(decodeURIComponent(scopeId.slice(7))); } catch { return scopeId; }
};
export const storageKey = (actor: any, rootId: any, boardId: any, kind: any, scopeId: any) => `milaboard.owner-preview-feedback.v1:${encodeURIComponent(actor)}:${encodeURIComponent(rootId)}:${encodeURIComponent(boardId)}:${kind}${isScopedKind(kind) ? `:${encodeURIComponent(scopeKey(scopeId, kind))}` : ''}`;

const validScopeTarget = (kind: any, scopeId: any) => (kind !== 'reply' || Boolean(normalizeOwnerPreviewCommentTarget(scopeId)))
  && (kind !== 'reaction' || Boolean(normalizeOwnerPreviewReactionTarget(scopeId)));
export const validFlightIdentity = (actor: any, rootId: any, boardId: any, kind: any, scopeId: any) => validActor(actor)
  && Boolean(rootId) && Boolean(boardId) && validKind(kind) && validScopeTarget(kind, scopeId);
export const replyThreadId = (scopeId: any, target: any) => (typeof scopeId === 'string'
  ? scopeId : target?.threadId || target?.cardId || target?.itemId);


const validStrokePoints = (points: any) => Array.isArray(points) && points.length > 0 && points.length <= 100_000;

const validStroke = (stroke: any) => hasOnlyKeys(stroke, ['id', 'points', 'color', 'size', 'thinning', 'smoothing', 'streamline', 'hasPressure'])
  && (stroke.id === undefined || (typeof stroke.id === 'string' && ID_PATTERN.test(stroke.id)))
  && validStrokePoints(stroke.points)
  && (stroke.color === undefined || typeof stroke.color === 'string')
  && (stroke.size === undefined || (Number.isFinite(stroke.size) && stroke.size > 0))
  && ['thinning', 'smoothing', 'streamline'].every(key => stroke[key] === undefined
    || (Number.isFinite(stroke[key]) && stroke[key] >= 0 && stroke[key] <= 1))
  && (stroke.hasPressure === undefined || typeof stroke.hasPressure === 'boolean')
  && stroke.points.every((point: any) => hasOnlyKeys(point, ['x', 'y', 'pressure'])
    && Number.isFinite(point.x) && Number.isFinite(point.y)
    && (point.pressure === undefined || (Number.isFinite(point.pressure) && point.pressure >= 0 && point.pressure <= 1)));

const validCommentDraft = (draft: any) => hasOnlyKeys(draft, ['text', 'position']) && typeof draft.text === 'string'
    && byteLength(draft.text) <= MAX_COMMENT_MESSAGE_TEXT_BYTES
    && (draft.position === undefined || (hasOnlyKeys(draft.position, ['x', 'y'])
      && Number.isFinite(draft.position.x) && Number.isFinite(draft.position.y)));

export const validOwnerPreviewFeedbackDraft = (kind: any, draft: any) => {
  if (kind === 'comment') return validCommentDraft(draft);
  if (kind === 'draw') return hasOnlyKeys(draft, ['strokes']) && Array.isArray(draft.strokes)
    && draft.strokes.length <= 100_000 && draft.strokes.every(validStroke);
  if (kind === 'reaction') return hasOnlyKeys(draft, ['emoji'])
    && typeof draft.emoji === 'string'
    && !validateItemReactionOperation({ type: 'item.react', itemId: 'PreviewItem', emoji: draft.emoji, expectedItemRevision: 0 });
  return kind === 'reply' && hasOnlyKeys(draft, ['threadId', 'text'])
    && ID_PATTERN.test(draft.threadId || '') && typeof draft.text === 'string'
    && byteLength(draft.text) <= MAX_COMMENT_MESSAGE_TEXT_BYTES;
};

const validCreateItem = (operation: any, type: any) => hasOnlyKeys(operation, ['type', 'item'])
  && operation.type === 'item.create' && hasOnlyKeys(operation.item, ['id', 'type', 'x', 'y', 'data', 'section'])
  && ID_PATTERN.test(operation.item.id || '') && operation.item.type === type
  && Number.isFinite(operation.item.x) && Number.isFinite(operation.item.y)
  && (operation.item.section === undefined || operation.item.section === 'canvas');

const positiveDimension = (value: any) => Number.isFinite(value) && value > 0;

const validDrawCreate = (operation: any) => {
  if (!validCreateItem(operation, 'draw')) return false;
  const data = operation.item.data;
  return hasOnlyKeys(data, ['strokes', 'width', 'height', 'originalWidth', 'originalHeight', 'scaleStrokes', 'createdAt'])
    && Array.isArray(data.strokes) && data.strokes.length > 0 && data.strokes.every(validStroke)
    && positiveDimension(data.width) && positiveDimension(data.height)
    && positiveDimension(data.originalWidth)
    && positiveDimension(data.originalHeight) && data.scaleStrokes === true
    && (data.createdAt === undefined || (Number.isSafeInteger(data.createdAt) && data.createdAt >= 0));
};

const validRequestEnvelope = (request: any) => hasOnlyKeys(request, ['mutationId', 'baseRevision', 'operations'])
  && typeof request.mutationId === 'string' && request.mutationId.length >= 1 && request.mutationId.length <= 200
  && Number.isSafeInteger(request.baseRevision) && request.baseRevision >= 0
  && Array.isArray(request.operations) && request.operations.length >= 1
  && byteLength(JSON.stringify(request)) <= MAX_FEEDBACK_RECORD_BYTES;

const validReplyRequest = (request: any, scopeId: any) => {
  const target = normalizeOwnerPreviewCommentTarget(scopeId);
  if (request.operations.length !== 1 || !target) return false;
  const [post] = request.operations;
  return hasOnlyKeys(post, ['type', 'itemId', 'cardId', 'threadId', 'taskId', 'messageId', 'expectedItemRevision', 'content'])
    && post.type === 'comment.post' && ownerPreviewCommentTargetMatchesOperation(target, post)
    && typeof post.messageId === 'string' && ID_PATTERN.test(post.messageId)
    && Number.isSafeInteger(post.expectedItemRevision) && post.expectedItemRevision >= 0
    && !validateCommentMessageContent(post.content);
};

const validReactionRequest = (request: any, scopeId: any) => {
  const target = normalizeOwnerPreviewReactionTarget(scopeId);
  if (!target || request.operations.length !== 1) return false;
  const [operation] = request.operations;
  return !validateItemReactionOperation(operation)
    && operation.itemId === target.itemId
    && (operation.cardId || null) === (target.cardId || null);
};

const validCommentCreate = (create: any) => validCreateItem(create, 'comment')
  && hasOnlyKeys(create.item.data, ['messages', 'width', 'height'])
  && Array.isArray(create.item.data.messages) && create.item.data.messages.length === 0
  && Number.isFinite(create.item.data.width) && create.item.data.width > 0
  && Number.isFinite(create.item.data.height) && create.item.data.height > 0;

const validCommentRequest = (request: any) => {
  if (request.operations.length !== 2) return false;
  const [create, post] = request.operations;
  if (!validCommentCreate(create)) return false;
  return hasOnlyKeys(post, ['type', 'itemId', 'messageId', 'content']) && post.type === 'comment.post'
    && post.itemId === create.item.id && typeof post.messageId === 'string' && ID_PATTERN.test(post.messageId)
    && !validateCommentMessageContent(post.content);
};

export const validOwnerPreviewFeedbackRequest = (kind: any, request: any, scopeId: any = null) => {
  if (!validRequestEnvelope(request)) return false;
  if (kind === 'draw') return request.operations.every(validDrawCreate);
  if (kind === 'reply') return validReplyRequest(request, scopeId);
  if (kind === 'reaction') return validReactionRequest(request, scopeId);
  return kind === 'comment' && validCommentRequest(request);
};

const recordStateIsValid = (value: any) => typeof value.timestamp === 'string' && Number.isFinite(Date.parse(value.timestamp))
  && (value.rejected === undefined || value.rejected === true)
  && (value.outcomeUnknown === undefined || value.outcomeUnknown === true)
  && (value.outcomeUnknown !== true || value.request !== null)
  && !(value.rejected === true && value.outcomeUnknown === true)
  && (value.request !== null || value.rejected === undefined);

const recordTargetMatches = (value: any, kind: any, scopeId: any, normalizedTarget: any) => {
  const targetMatches = !isScopedKind(kind) || typeof scopeId === 'string'
    ? value?.target === undefined
    : JSON.stringify(value?.target) === JSON.stringify(normalizedTarget);
  return targetMatches && (kind !== 'reply' || value.draft.threadId === replyThreadId(scopeId, normalizedTarget));
};

const matchesFeedbackRecord = (value: any, actor: any, rootId: any, boardId: any, kind: any) =>
  Object.hasOwn(value, 'version') && value.version === STORAGE_VERSION
    && value.actor === actor && value.rootId === rootId && value.boardId === boardId && value.kind === kind;

export const recordFieldsAreValid = (value: any, actor: any, rootId: any, boardId: any, kind: any, scopeId: any = null) => {
  const allowed = ['version', 'actor', 'rootId', 'boardId', 'kind', 'request', 'draft', 'timestamp', 'rejected', 'outcomeUnknown', 'target'];
  const normalizedTarget: any = kind === 'reply' ? normalizeOwnerPreviewCommentTarget(scopeId)
    : kind === 'reaction' ? normalizeOwnerPreviewReactionTarget(scopeId) : null;
  return hasOnlyKeys(value, allowed) && matchesFeedbackRecord(value, actor, rootId, boardId, kind)
    && Object.hasOwn(value, 'request') && (value.request === null || validOwnerPreviewFeedbackRequest(kind, value.request, scopeId))
    && Object.hasOwn(value, 'draft') && validOwnerPreviewFeedbackDraft(kind, value.draft)
    && recordTargetMatches(value, kind, scopeId, normalizedTarget)
    && recordStateIsValid(value);
};

export const invalidRecord = (raw: any, error: any, value: any = null, kind: any = null) => {
  const safeDraft = validOwnerPreviewFeedbackDraft(kind, value?.draft) ? value.draft : null;
  return { raw, invalid: true, error, draft: safeDraft, request: null as any };
};

export function parseOwnerPreviewFeedbackRaw(raw: any, actor: any, rootId: any, boardId: any, kind: any, scopeId: any = null) {
  if (!validFlightIdentity(actor, rootId, boardId, kind, scopeId)) {
    return invalidRecord(raw, 'The saved feedback record has an invalid identity.', null, kind);
  }
  if (typeof raw !== 'string') {
    return invalidRecord(raw, 'The saved feedback record is not text.', null, kind);
  }
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    return invalidRecord(raw, 'The saved feedback record is not valid JSON.', null, kind);
  }
  if (!recordFieldsAreValid(value, actor, rootId, boardId, kind, scopeId)) {
    return invalidRecord(raw, 'The saved feedback record does not match its board, action, or data format.', value, kind);
  }
  return { ...value, raw };
}
