import { readSessionStorage, removeSessionStorage, writeSessionStorage } from '../../lib/durableClientStorage';
import { createId } from '../../../shared/id';
import { validateCommentMessageContent, MAX_COMMENT_MESSAGE_TEXT_BYTES } from '../../../shared/domain/commentContent';
import { validateItemReactionOperation } from '../../../shared/domain/itemReactions';
import { normalizeOwnerPreviewCommentTarget, ownerPreviewCommentTargetMatchesOperation } from './ownerPreviewCommentTarget';

const STORAGE_VERSION = 1;
const MAX_FEEDBACK_RECORD_BYTES = 4 * 1024 * 1024;
const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasOnlyKeys = (value: any, allowed: any) => isObject(value) && Object.keys(value).every(key => allowed.includes(key));
const byteLength = (value: any) => new TextEncoder().encode(value).byteLength;
const validActor = (value: any) => typeof value === 'string' && value.length > 0;
const validKind = (value: any) => value === 'comment' || value === 'draw' || value === 'reply' || value === 'reaction';
const isScopedKind = (kind: any) => kind === 'reply' || kind === 'reaction';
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
const decodeTargetScope = (scopeId: string) => {
  try { return JSON.parse(decodeURIComponent(scopeId.slice(7))); } catch { return scopeId; }
};
const storageKey = (actor: any, rootId: any, boardId: any, kind: any, scopeId: any) => `milaboard.owner-preview-feedback.v1:${encodeURIComponent(actor)}:${encodeURIComponent(rootId)}:${encodeURIComponent(boardId)}:${kind}${isScopedKind(kind) ? `:${encodeURIComponent(scopeKey(scopeId, kind))}` : ''}`;

const mirrorOwnerPreviewFeedback = (input: any) => {
  void import('./ownerPreviewFeedbackArchive')
    .then(({ queueOwnerPreviewFeedbackArchive }: any) => queueOwnerPreviewFeedbackArchive(input))
    .catch(error => {
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('milaboard-owner-preview-feedback-archive-status', {
        detail: { ...input, phase: 'failed', message: error?.message || 'Shared recovery storage is unavailable.' }
      }));
    });
};

const validStroke = (stroke: any) => hasOnlyKeys(stroke, ['id', 'points', 'color', 'size', 'thinning', 'smoothing', 'streamline', 'hasPressure'])
  && (stroke.id === undefined || (typeof stroke.id === 'string' && ID_PATTERN.test(stroke.id)))
  && Array.isArray(stroke.points) && stroke.points.length > 0 && stroke.points.length <= 100_000
  && (stroke.color === undefined || typeof stroke.color === 'string')
  && (stroke.size === undefined || (Number.isFinite(stroke.size) && stroke.size > 0))
  && ['thinning', 'smoothing', 'streamline'].every(key => stroke[key] === undefined
    || (Number.isFinite(stroke[key]) && stroke[key] >= 0 && stroke[key] <= 1))
  && (stroke.hasPressure === undefined || typeof stroke.hasPressure === 'boolean')
  && stroke.points.every((point: any) => hasOnlyKeys(point, ['x', 'y', 'pressure'])
    && Number.isFinite(point.x) && Number.isFinite(point.y)
    && (point.pressure === undefined || (Number.isFinite(point.pressure) && point.pressure >= 0 && point.pressure <= 1)));

export const validOwnerPreviewFeedbackDraft = (kind: any, draft: any) => {
  if (kind === 'comment') return hasOnlyKeys(draft, ['text', 'position']) && typeof draft.text === 'string'
    && byteLength(draft.text) <= MAX_COMMENT_MESSAGE_TEXT_BYTES
    && (draft.position === undefined || (hasOnlyKeys(draft.position, ['x', 'y'])
      && Number.isFinite(draft.position.x) && Number.isFinite(draft.position.y)));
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

const validDrawCreate = (operation: any) => {
  if (!validCreateItem(operation, 'draw')) return false;
  const data = operation.item.data;
  return hasOnlyKeys(data, ['strokes', 'width', 'height', 'originalWidth', 'originalHeight', 'scaleStrokes', 'createdAt'])
    && Array.isArray(data.strokes) && data.strokes.length > 0 && data.strokes.every(validStroke)
    && Number.isFinite(data.width) && data.width > 0 && Number.isFinite(data.height) && data.height > 0
    && Number.isFinite(data.originalWidth) && data.originalWidth > 0
    && Number.isFinite(data.originalHeight) && data.originalHeight > 0 && data.scaleStrokes === true
    && (data.createdAt === undefined || (Number.isSafeInteger(data.createdAt) && data.createdAt >= 0));
};

export const validOwnerPreviewFeedbackRequest = (kind: any, request: any, scopeId: any = null) => {
  if (!hasOnlyKeys(request, ['mutationId', 'baseRevision', 'operations'])
      || typeof request.mutationId !== 'string' || request.mutationId.length < 1 || request.mutationId.length > 200
      || !Number.isSafeInteger(request.baseRevision) || request.baseRevision < 0
      || !Array.isArray(request.operations) || request.operations.length < 1
      || byteLength(JSON.stringify(request)) > MAX_FEEDBACK_RECORD_BYTES) return false;
  if (kind === 'draw') return request.operations.every(validDrawCreate);
  if (kind === 'reply') {
    const target = normalizeOwnerPreviewCommentTarget(scopeId);
    if (request.operations.length !== 1 || !target) return false;
    const [post] = request.operations;
    return hasOnlyKeys(post, ['type', 'itemId', 'cardId', 'threadId', 'taskId', 'messageId', 'expectedItemRevision', 'content'])
      && post.type === 'comment.post' && ownerPreviewCommentTargetMatchesOperation(target, post)
      && typeof post.messageId === 'string' && ID_PATTERN.test(post.messageId)
      && Number.isSafeInteger(post.expectedItemRevision) && post.expectedItemRevision >= 0
      && !validateCommentMessageContent(post.content);
  }
  if (kind === 'reaction') {
    const target = normalizeOwnerPreviewReactionTarget(scopeId);
    if (!target || request.operations.length !== 1) return false;
    const [operation] = request.operations;
    return !validateItemReactionOperation(operation)
      && operation.itemId === target.itemId
      && (operation.cardId || null) === (target.cardId || null);
  }
  if (kind !== 'comment' || request.operations.length !== 2) return false;
  const [create, post] = request.operations;
  if (!validCreateItem(create, 'comment') || !hasOnlyKeys(create.item.data, ['messages', 'width', 'height'])
      || !Array.isArray(create.item.data.messages) || create.item.data.messages.length !== 0
      || !Number.isFinite(create.item.data.width) || create.item.data.width <= 0
      || !Number.isFinite(create.item.data.height) || create.item.data.height <= 0) return false;
  return hasOnlyKeys(post, ['type', 'itemId', 'messageId', 'content']) && post.type === 'comment.post'
    && post.itemId === create.item.id && typeof post.messageId === 'string' && ID_PATTERN.test(post.messageId)
    && !validateCommentMessageContent(post.content);
};

const recordFieldsAreValid = (value: any, actor: any, rootId: any, boardId: any, kind: any, scopeId: any = null) => {
  const allowed = ['version', 'actor', 'rootId', 'boardId', 'kind', 'request', 'draft', 'timestamp', 'rejected', 'outcomeUnknown', 'target'];
  const normalizedTarget: any = kind === 'reply' ? normalizeOwnerPreviewCommentTarget(scopeId)
    : kind === 'reaction' ? normalizeOwnerPreviewReactionTarget(scopeId) : null;
  const targetMatches = !isScopedKind(kind) || typeof scopeId === 'string'
    ? value?.target === undefined
    : JSON.stringify(value?.target) === JSON.stringify(normalizedTarget);
  return hasOnlyKeys(value, allowed) && Object.hasOwn(value, 'version') && value.version === STORAGE_VERSION
    && value.actor === actor && value.rootId === rootId && value.boardId === boardId && value.kind === kind
    && Object.hasOwn(value, 'request') && (value.request === null || validOwnerPreviewFeedbackRequest(kind, value.request, scopeId))
    && Object.hasOwn(value, 'draft') && validOwnerPreviewFeedbackDraft(kind, value.draft)
    && targetMatches
    && (kind !== 'reply' || value.draft.threadId === (typeof scopeId === 'string' ? scopeId : normalizedTarget?.threadId || normalizedTarget?.cardId || normalizedTarget?.itemId))
    && typeof value.timestamp === 'string' && Number.isFinite(Date.parse(value.timestamp))
    && (value.rejected === undefined || value.rejected === true)
    && (value.outcomeUnknown === undefined || value.outcomeUnknown === true)
    && (value.outcomeUnknown !== true || value.request !== null)
    && !(value.rejected === true && value.outcomeUnknown === true)
    && (value.request !== null || value.rejected === undefined);
};

const invalidRecord = (raw: any, error: any, value: any = null, kind: any = null) => {
  const safeDraft = validOwnerPreviewFeedbackDraft(kind, value?.draft) ? value.draft : null;
  return { raw, invalid: true, error, draft: safeDraft, request: null as any };
};

export function readOwnerPreviewFeedbackFlight(actor: any, rootId: any, boardId: any, kind: any, scopeId: any = null) {
  if (!validActor(actor) || !rootId || !boardId || !validKind(kind)
      || kind === 'reply' && !normalizeOwnerPreviewCommentTarget(scopeId)
      || kind === 'reaction' && !normalizeOwnerPreviewReactionTarget(scopeId)) return null;
  let raw;
  try {
    raw = readSessionStorage(storageKey(actor, rootId, boardId, kind, scopeId));
    if (raw === null && isScopedKind(kind) && typeof scopeId === 'string' && scopeId.startsWith('target-')) {
      raw = readSessionStorage(`milaboard.owner-preview-feedback.v1:${encodeURIComponent(actor)}:${encodeURIComponent(rootId)}:${encodeURIComponent(boardId)}:${kind}:${encodeURIComponent(scopeId)}`);
    }
  } catch {
    return { raw: null, invalid: true, error: 'Browser storage could not be read.', draft: null, request: null };
  }
  if (raw === null) return null;
  return parseOwnerPreviewFeedbackRaw(raw, actor, rootId, boardId, kind, scopeId);
}

/** Restore one exact validated raw record without changing its bytes or mirroring it. */
export function restoreOwnerPreviewFeedbackFlight(actor: any, rootId: any, boardId: any, kind: any, scopeId: any, raw: any) {
  if (!validActor(actor) || !rootId || !boardId || !validKind(kind) || typeof raw !== 'string') return false;
  const parsed = parseOwnerPreviewFeedbackRaw(raw, actor, rootId, boardId, kind, scopeId);
  if (parsed.invalid) return false;
  try {
    const key = storageKey(actor, rootId, boardId, kind, scopeId);
    const current = readSessionStorage(key);
    if (current !== null && current !== raw) return false;
    if (current === raw) return true;
    writeSessionStorage(key, raw);
    return true;
  } catch {
    return false;
  }
}

export function parseOwnerPreviewFeedbackRaw(raw: any, actor: any, rootId: any, boardId: any, kind: any, scopeId: any = null) {
  if (!validActor(actor) || !rootId || !boardId || !validKind(kind)
      || kind === 'reply' && !normalizeOwnerPreviewCommentTarget(scopeId)
      || kind === 'reaction' && !normalizeOwnerPreviewReactionTarget(scopeId)) {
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

export function listOwnerPreviewFeedbackFlights(actor: any, rootId: any, boardFilter: any = null) {
  if (!validActor(actor) || !rootId) return [];
  const prefix = `milaboard.owner-preview-feedback.v1:${encodeURIComponent(actor)}:${encodeURIComponent(rootId)}:`;
  const records: any[] = [];
  try {
    for (let index = 0; index < sessionStorage.length; index += 1) {
      const key = sessionStorage.key(index);
      if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
      const [encodedBoardId, kind, encodedScopeId, ...rest] = key.slice(prefix.length).split(':');
      if (!encodedBoardId || !validKind(kind) || rest.length || isScopedKind(kind) !== Boolean(encodedScopeId)) continue;
      const boardId = decodeURIComponent(encodedBoardId);
      let scopeId: any = isScopedKind(kind) ? decodeURIComponent(encodedScopeId) : null;
      if (isScopedKind(kind) && scopeId.startsWith('string-target-')) {
        scopeId = scopeId.slice(7);
      } else if (isScopedKind(kind) && scopeId.startsWith('target-')) {
        scopeId = decodeTargetScope(scopeId);
      }
      if (boardFilter && boardId !== boardFilter) continue;
      const record = readOwnerPreviewFeedbackFlight(actor, rootId, boardId, kind, scopeId);
      if (record) records.push({ ...record, boardId, kind, scopeId });
    }
  } catch { return records; }
  return records;
}

export function storeOwnerPreviewFeedbackFlight(actor: any, rootId: any, boardId: any, kind: any, request: any, draft: any,
  { rejected = false, scopeId = null, mirror = true }: any = {}) {
  if (!validActor(actor) || !rootId || !boardId || !validKind(kind)
      || kind === 'reply' && !normalizeOwnerPreviewCommentTarget(scopeId)
      || kind === 'reaction' && !normalizeOwnerPreviewReactionTarget(scopeId)
      || (request !== null && !validOwnerPreviewFeedbackRequest(kind, request, scopeId))
      || !validOwnerPreviewFeedbackDraft(kind, draft) || (rejected && request === null)) return false;
  if (kind === 'reply') {
    const target = normalizeOwnerPreviewCommentTarget(scopeId);
    const threadId = typeof scopeId === 'string' ? scopeId : target?.threadId || target?.cardId || target?.itemId;
    if (!target || draft.threadId !== threadId) return false;
  }
  try {
    const value = { version: STORAGE_VERSION, actor, rootId, boardId, kind, request, draft,
      ...(kind === 'reply' && typeof scopeId !== 'string' ? { target: normalizeOwnerPreviewCommentTarget(scopeId) } : {}),
      ...(kind === 'reaction' ? { target: normalizeOwnerPreviewReactionTarget(scopeId) } : {}),
      ...(rejected ? { rejected: true } : {}), timestamp: new Date().toISOString() };
    const raw = JSON.stringify(value);
    if (byteLength(raw) > MAX_FEEDBACK_RECORD_BYTES) return false;
    writeSessionStorage(storageKey(actor, rootId, boardId, kind, scopeId), raw);
    if (mirror) mirrorOwnerPreviewFeedback({ actorId: actor, rootId, boardId, kind, scopeId, raw });
    return raw;
  } catch {
    return false;
  }
}

export function replaceRejectedOwnerPreviewFeedbackFlight(actor: any, rootId: any, boardId: any, kind: any, expectedRaw: any, request: any, draft: any,
  scopeId: any = null, { mirror = true }: any = {}) {
  if (!validActor(actor) || !rootId || !boardId || !validKind(kind) || typeof expectedRaw !== 'string'
      || kind !== 'reaction' || !normalizeOwnerPreviewReactionTarget(scopeId)
      || !validOwnerPreviewFeedbackRequest(kind, request, scopeId) || !validOwnerPreviewFeedbackDraft(kind, draft)) return null;
  try {
    const key = storageKey(actor, rootId, boardId, kind, scopeId);
    if (readSessionStorage(key) !== expectedRaw) return null;
    const previous = JSON.parse(expectedRaw);
    if (!recordFieldsAreValid(previous, actor, rootId, boardId, kind, scopeId)
        || !previous.request || previous.rejected !== true) return null;
    const value = { version: STORAGE_VERSION, actor, rootId, boardId, kind, request, draft,
      target: normalizeOwnerPreviewReactionTarget(scopeId), timestamp: new Date().toISOString() };
    const raw = JSON.stringify(value);
    if (byteLength(raw) > MAX_FEEDBACK_RECORD_BYTES) return null;
    writeSessionStorage(key, raw);
    if (mirror) mirrorOwnerPreviewFeedback({ actorId: actor, rootId, boardId, kind, scopeId, raw });
    return raw;
  } catch { return null; }
}

export function markOwnerPreviewFeedbackFlightRejected(actor: any, rootId: any, boardId: any, kind: any, expectedRaw: any, scopeId: any = null, { mirror = true }: any = {}) {
  if (!validActor(actor) || !rootId || !boardId || !validKind(kind) || typeof expectedRaw !== 'string'
      || kind === 'reply' && !normalizeOwnerPreviewCommentTarget(scopeId)
      || kind === 'reaction' && !normalizeOwnerPreviewReactionTarget(scopeId)) return null;
  try {
    const key = storageKey(actor, rootId, boardId, kind, scopeId);
    if (readSessionStorage(key) !== expectedRaw) return null;
    const current = JSON.parse(expectedRaw);
    if (!recordFieldsAreValid(current, actor, rootId, boardId, kind, scopeId) || !current.request
        || current.outcomeUnknown === true) return null;
    const raw = JSON.stringify({ ...current, rejected: true, timestamp: new Date().toISOString() });
    writeSessionStorage(key, raw);
    if (mirror) mirrorOwnerPreviewFeedback({ actorId: actor, rootId, boardId, kind, scopeId, raw });
    return raw;
  } catch {
    return null;
  }
}

export function markOwnerPreviewFeedbackFlightUnknown(actor: any, rootId: any, boardId: any, kind: any, expectedRaw: any, scopeId: any = null, { mirror = true }: any = {}) {
  if (!validActor(actor) || !rootId || !boardId || !validKind(kind)
      || kind === 'reply' && !normalizeOwnerPreviewCommentTarget(scopeId)
      || kind === 'reaction' && !normalizeOwnerPreviewReactionTarget(scopeId)
      || typeof expectedRaw !== 'string') return null;
  try {
    const key = storageKey(actor, rootId, boardId, kind, scopeId);
    if (readSessionStorage(key) !== expectedRaw) return null;
    const current = JSON.parse(expectedRaw);
    if (!recordFieldsAreValid(current, actor, rootId, boardId, kind, scopeId) || !current.request
        || current.rejected === true) return null;
    if (current.outcomeUnknown === true) return expectedRaw;
    const raw = JSON.stringify({ ...current, outcomeUnknown: true, timestamp: new Date().toISOString() });
    writeSessionStorage(key, raw);
    if (mirror) mirrorOwnerPreviewFeedback({ actorId: actor, rootId, boardId, kind, scopeId, raw });
    return raw;
  } catch {
    return null;
  }
}

export function clearOwnerPreviewFeedbackFlight(actor: any, rootId: any, boardId: any, kind: any, expectedRaw: any, scopeId: any = null) {
  if (!validActor(actor) || !rootId || !boardId || !validKind(kind) || typeof expectedRaw !== 'string'
      || kind === 'reply' && !normalizeOwnerPreviewCommentTarget(scopeId)
      || kind === 'reaction' && !normalizeOwnerPreviewReactionTarget(scopeId)) return false;
  try {
    const key = storageKey(actor, rootId, boardId, kind, scopeId);
    if (readSessionStorage(key) !== expectedRaw) return false;
    removeSessionStorage(key);
    return true;
  } catch {
    return false;
  }
}

export function makeOwnerPreviewFeedbackRequest({ operationEpoch, baseRevision, operations }: any) {
  if (typeof operationEpoch !== 'string' || !operationEpoch || !Number.isSafeInteger(baseRevision)
      || !Array.isArray(operations) || operations.length === 0) return null;
  return { mutationId: `${operationEpoch}:${createId()}`, baseRevision, operations };
}
