import { createId } from '../../../shared/id.js';
import { validateCommentMessageContent } from '../../../shared/domain/commentContent.js';
import { normalizeOwnerPreviewCommentTarget, ownerPreviewCommentTargetMatchesOperation } from './ownerPreviewCommentTarget.js';

const VERSION = 1;
const MAX_RECORD_BYTES = 1024 * 1024;
const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value, allowed) => isObject(value) && Object.keys(value).every(key => allowed.includes(key));
const byteLength = value => new TextEncoder().encode(value).byteLength;
const mirrorOwnerPreviewEdit = input => {
  void import('./ownerPreviewFeedbackArchive.js')
    .then(({ queueOwnerPreviewFeedbackArchive }) => queueOwnerPreviewFeedbackArchive(input))
    .catch(error => {
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('milaboard-owner-preview-feedback-archive-status', {
        detail: { ...input, phase: 'failed', message: error?.message || 'Shared recovery storage is unavailable.' }
      }));
    });
};
const targetKey = target => {
  const normalized = normalizeOwnerPreviewCommentTarget(target);
  if (!normalized) return '';
  const legacy = !normalized.cardId && !normalized.threadId && normalized.itemId === target?.itemId;
  return legacy ? '' : `:${encodeURIComponent(JSON.stringify(normalized))}`;
};
const recordKey = (actor, rootId, boardId, threadId, messageId, target = null) =>
  `milaboard.owner-preview-feedback.v1:${encodeURIComponent(actor)}:${encodeURIComponent(rootId)}:${encodeURIComponent(boardId)}:edit:${encodeURIComponent(threadId)}:${encodeURIComponent(messageId)}${target ? targetKey(target) : ''}`;

const validContent = content => !validateCommentMessageContent(content)
  && byteLength(JSON.stringify(content)) <= MAX_RECORD_BYTES;

export const validOwnerPreviewEditDraft = (draft, threadId, messageId) => onlyKeys(draft,
  ['threadId', 'messageId', 'originalContent', 'content', 'baseItemRevision'])
  && draft.threadId === threadId && draft.messageId === messageId
  && validContent(draft.originalContent) && validContent(draft.content)
  && Number.isSafeInteger(draft.baseItemRevision) && draft.baseItemRevision >= 0;

export const validOwnerPreviewEditRequest = (request, threadId, messageId, target = null) => onlyKeys(request,
  ['mutationId', 'baseRevision', 'operations'])
  && typeof request.mutationId === 'string' && request.mutationId.length > 0 && request.mutationId.length <= 200
  && Number.isSafeInteger(request.baseRevision) && request.baseRevision >= 0
  && Array.isArray(request.operations) && request.operations.length === 1
  && byteLength(JSON.stringify(request)) <= MAX_RECORD_BYTES
  && onlyKeys(request.operations[0], ['type', 'itemId', 'cardId', 'threadId', 'taskId', 'messageId', 'expectedItemRevision', 'content'])
  && request.operations[0].type === 'comment.edit'
  && ownerPreviewCommentTargetMatchesOperation(target || { itemId: threadId }, request.operations[0])
  && request.operations[0].messageId === messageId
  && Number.isSafeInteger(request.operations[0].expectedItemRevision)
  && request.operations[0].expectedItemRevision >= 0
  && validContent(request.operations[0].content);

const validRecord = (value, actor, rootId, boardId, threadId, messageId, target = null) => onlyKeys(value,
  ['version', 'actor', 'rootId', 'boardId', 'threadId', 'messageId', 'kind', 'request', 'draft', 'timestamp', 'rejected', 'outcomeUnknown', 'target'])
  && value.version === VERSION && value.actor === actor && value.rootId === rootId && value.boardId === boardId
  && value.threadId === threadId && value.messageId === messageId && value.kind === 'edit'
  && (value.request === null || validOwnerPreviewEditRequest(value.request, threadId, messageId, target || { itemId: threadId }))
  && (target ? JSON.stringify(value.target) === JSON.stringify(normalizeOwnerPreviewCommentTarget(target)) : value.target === undefined)
  && validOwnerPreviewEditDraft(value.draft, threadId, messageId)
  && typeof value.timestamp === 'string' && Number.isFinite(Date.parse(value.timestamp))
  && (value.rejected === undefined || value.rejected === true)
  && (value.outcomeUnknown === undefined || value.outcomeUnknown === true)
  && (value.outcomeUnknown !== true || value.request !== null)
  && !(value.rejected === true && value.outcomeUnknown === true)
  && (value.request !== null || value.rejected === undefined);

const invalidRecord = (raw, error, value, threadId, messageId) => ({ raw, invalid: true, error,
  draft: validOwnerPreviewEditDraft(value?.draft, threadId, messageId) ? value.draft : null, request: null });

export function readOwnerPreviewEditFlight(actor, rootId, boardId, threadId, messageId, target = null) {
  if (typeof actor !== 'string' || !actor || !ID_PATTERN.test(rootId || '') || !ID_PATTERN.test(boardId || '')
      || !ID_PATTERN.test(threadId || '') || !ID_PATTERN.test(messageId || '')) return null;
  let raw;
  try { raw = sessionStorage.getItem(recordKey(actor, rootId, boardId, threadId, messageId, target)); }
  catch { return { raw: null, invalid: true, error: 'Browser storage could not be read.', draft: null, request: null }; }
  if (raw === null) return null;
  return parseOwnerPreviewEditRaw(raw, actor, rootId, boardId, threadId, messageId, target);
}

export function parseOwnerPreviewEditRaw(raw, actor, rootId, boardId, threadId, messageId, target = null) {
  if (typeof actor !== 'string' || !actor || !ID_PATTERN.test(rootId || '') || !ID_PATTERN.test(boardId || '')
      || !ID_PATTERN.test(threadId || '') || !ID_PATTERN.test(messageId || '')) {
    return invalidRecord(raw, 'The saved edit record has an invalid identity.', null, threadId, messageId);
  }
  if (typeof raw !== 'string') {
    return invalidRecord(raw, 'The saved edit record is not text.', null, threadId, messageId);
  }
  let value;
  try { value = JSON.parse(raw); }
  catch { return invalidRecord(raw, 'The saved edit record is not valid JSON.', null, threadId, messageId); }
  if (!validRecord(value, actor, rootId, boardId, threadId, messageId, target)) {
    return invalidRecord(raw, 'The saved edit record does not match this message or its data format.', value, threadId, messageId);
  }
  return { ...value, raw };
}

export function listOwnerPreviewEditFlights(actor, rootId, boardId) {
  if (typeof actor !== 'string' || !actor || !ID_PATTERN.test(rootId || '') || !ID_PATTERN.test(boardId || '')) return [];
  const prefix = `milaboard.owner-preview-feedback.v1:${encodeURIComponent(actor)}:${encodeURIComponent(rootId)}:${encodeURIComponent(boardId)}:edit:`;
  const records = [];
  try {
    for (let index = 0; index < sessionStorage.length; index += 1) {
      const key = sessionStorage.key(index);
      if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
      const [encodedThreadId, encodedMessageId, ...rest] = key.slice(prefix.length).split(':');
      if (rest.length > 1 || !encodedThreadId || !encodedMessageId) continue;
      const threadId = decodeURIComponent(encodedThreadId);
      const messageId = decodeURIComponent(encodedMessageId);
      let target = null;
      if (rest.length === 1) {
        try { target = JSON.parse(decodeURIComponent(rest[0])); } catch { continue; }
      }
      const record = readOwnerPreviewEditFlight(actor, rootId, boardId, threadId, messageId, target);
      if (record) records.push(record);
    }
  } catch { return records; }
  return records;
}

export function storeOwnerPreviewEditFlight(actor, rootId, boardId, threadId, messageId, request, draft, { rejected = false, target = null, mirror = true } = {}) {
  if (typeof actor !== 'string' || !actor || !ID_PATTERN.test(rootId || '') || !ID_PATTERN.test(boardId || '')
      || !ID_PATTERN.test(threadId || '') || !ID_PATTERN.test(messageId || '')
      || !validOwnerPreviewEditDraft(draft, threadId, messageId)
      || (request !== null && !validOwnerPreviewEditRequest(request, threadId, messageId, target || { itemId: threadId }))
      || (rejected && request === null)) return false;
  try {
    const normalizedTarget = target && normalizeOwnerPreviewCommentTarget(target);
    if (target && !normalizedTarget) return false;
    const value = { version: VERSION, actor, rootId, boardId, threadId, messageId, kind: 'edit', request, draft,
      ...(target ? { target: normalizedTarget } : {}),
      ...(rejected ? { rejected: true } : {}), timestamp: new Date().toISOString() };
    const raw = JSON.stringify(value);
    if (byteLength(raw) > MAX_RECORD_BYTES) return false;
    sessionStorage.setItem(recordKey(actor, rootId, boardId, threadId, messageId, target), raw);
    if (mirror) mirrorOwnerPreviewEdit({ actorId: actor, rootId, boardId, kind: 'edit', threadId, messageId,
      scopeId: normalizedTarget || null, raw });
    return raw;
  } catch { return false; }
}

export function markOwnerPreviewEditFlightRejected(actor, rootId, boardId, threadId, messageId, expectedRaw, target = null, { mirror = true } = {}) {
  if (typeof expectedRaw !== 'string') return null;
  try {
    const key = recordKey(actor, rootId, boardId, threadId, messageId, target);
    if (sessionStorage.getItem(key) !== expectedRaw) return null;
    const current = JSON.parse(expectedRaw);
    if (!validRecord(current, actor, rootId, boardId, threadId, messageId, target)
        || !current.request || current.outcomeUnknown === true) return null;
    const raw = JSON.stringify({ ...current, rejected: true, timestamp: new Date().toISOString() });
    sessionStorage.setItem(key, raw);
    if (mirror) mirrorOwnerPreviewEdit({ actorId: actor, rootId, boardId, kind: 'edit', threadId, messageId,
      scopeId: target || null, raw });
    return raw;
  } catch { return null; }
}

export function markOwnerPreviewEditFlightUnknown(actor, rootId, boardId, threadId, messageId, expectedRaw, target = null, { mirror = true } = {}) {
  if (typeof expectedRaw !== 'string') return null;
  try {
    const key = recordKey(actor, rootId, boardId, threadId, messageId, target);
    if (sessionStorage.getItem(key) !== expectedRaw) return null;
    const current = JSON.parse(expectedRaw);
    if (!validRecord(current, actor, rootId, boardId, threadId, messageId, target)
        || !current.request || current.rejected === true) return null;
    if (current.outcomeUnknown === true) return expectedRaw;
    const raw = JSON.stringify({ ...current, outcomeUnknown: true, timestamp: new Date().toISOString() });
    if (byteLength(raw) > MAX_RECORD_BYTES) return null;
    sessionStorage.setItem(key, raw);
    if (mirror) mirrorOwnerPreviewEdit({ actorId: actor, rootId, boardId, kind: 'edit', threadId, messageId,
      scopeId: target || null, raw });
    return raw;
  } catch { return null; }
}

export function recoverOwnerPreviewEditFlight(actor, rootId, boardId, threadId, messageId, expectedRaw, draft, target = null) {
  if (typeof expectedRaw !== 'string' || !validOwnerPreviewEditDraft(draft, threadId, messageId)) return null;
  try {
    const key = recordKey(actor, rootId, boardId, threadId, messageId, target);
    if (sessionStorage.getItem(key) !== expectedRaw) return null;
    const value = JSON.parse(expectedRaw);
    if (validRecord(value, actor, rootId, boardId, threadId, messageId, target)) return null;
    const normalizedTarget = target && normalizeOwnerPreviewCommentTarget(target);
    if (target && !normalizedTarget) return null;
    const recovered = { version: VERSION, actor, rootId, boardId, threadId, messageId, kind: 'edit', request: null,
      ...(target ? { target: normalizedTarget } : {}),
      draft, timestamp: new Date().toISOString() };
    const raw = JSON.stringify(recovered);
    if (byteLength(raw) > MAX_RECORD_BYTES) return null;
    sessionStorage.setItem(key, raw);
    mirrorOwnerPreviewEdit({ actorId: actor, rootId, boardId, kind: 'edit', threadId, messageId,
      scopeId: normalizedTarget || null, raw });
    return raw;
  } catch { return null; }
}

export function clearOwnerPreviewEditFlight(actor, rootId, boardId, threadId, messageId, expectedRaw, target = null) {
  if (typeof expectedRaw !== 'string') return false;
  try {
    const key = recordKey(actor, rootId, boardId, threadId, messageId, target);
    if (sessionStorage.getItem(key) !== expectedRaw) return false;
    sessionStorage.removeItem(key);
    return true;
  } catch { return false; }
}

export function makeOwnerPreviewEditRequest({ operationEpoch, baseRevision, threadId, messageId, itemRevision, content, target = null }) {
  if (typeof operationEpoch !== 'string' || !operationEpoch || !Number.isSafeInteger(baseRevision) || baseRevision < 0
      || !Number.isSafeInteger(itemRevision) || itemRevision < 0 || !ID_PATTERN.test(threadId || '')
      || !ID_PATTERN.test(messageId || '') || !validContent(content)) return null;
  const locator = target || { itemId: threadId };
  const normalizedTarget = normalizeOwnerPreviewCommentTarget(locator);
  if (!normalizedTarget) return null;
  return { mutationId: `${operationEpoch}:${createId()}`, baseRevision, operations: [{ type: 'comment.edit',
    ...normalizedTarget, messageId, expectedItemRevision: itemRevision, content }] };
}
