import { readSessionStorage, removeSessionStorage, writeSessionStorage } from '../../lib/durableClientStorage';
import { createId } from '../../../shared/id';
import { validateCommentMessageContent } from '../../../shared/domain/commentContent';
import { normalizeOwnerPreviewCommentTarget, ownerPreviewCommentTargetMatchesOperation } from './ownerPreviewCommentTarget';

const VERSION = 1;
const MAX_RECORD_BYTES = 1024 * 1024;
const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value: any, allowed: any) => isObject(value) && Object.keys(value).every(key => allowed.includes(key));
const byteLength = (value: any) => new TextEncoder().encode(value).byteLength;
const mirrorOwnerPreviewEdit = (input: any) => {
  void import('./ownerPreviewFeedbackArchive')
    .then(({ queueOwnerPreviewFeedbackArchive }: any) => queueOwnerPreviewFeedbackArchive(input))
    .catch(error => {
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('milaboard-owner-preview-feedback-archive-status', {
        detail: { ...input, phase: 'failed', message: error?.message || 'Shared recovery storage is unavailable.' }
      }));
    });
};
const targetKey = (target: any) => {
  const normalized = normalizeOwnerPreviewCommentTarget(target);
  if (!normalized) return '';
  return `:${encodeURIComponent(JSON.stringify(normalized))}`;
};
const recordKey = (actor: any, rootId: any, boardId: any, threadId: any, messageId: any, target: any = null) =>
  `milaboard.owner-preview-feedback.v1:${encodeURIComponent(actor)}:${encodeURIComponent(rootId)}:${encodeURIComponent(boardId)}:edit:${encodeURIComponent(threadId)}:${encodeURIComponent(messageId)}${target ? targetKey(target) : ''}`;

const validContent = (content: any) => !validateCommentMessageContent(content)
  && byteLength(JSON.stringify(content)) <= MAX_RECORD_BYTES;

export const validOwnerPreviewEditDraft = (draft: any, threadId: any, messageId: any) => onlyKeys(draft,
  ['threadId', 'messageId', 'originalContent', 'content', 'baseItemRevision'])
  && draft.threadId === threadId && draft.messageId === messageId
  && validContent(draft.originalContent) && validContent(draft.content)
  && Number.isSafeInteger(draft.baseItemRevision) && draft.baseItemRevision >= 0;

const validEditOperation = (operation: any, threadId: any, messageId: any, target: any) => onlyKeys(operation, ['type', 'itemId', 'cardId', 'threadId', 'taskId', 'messageId', 'expectedItemRevision', 'content'])
  && operation.type === 'comment.edit'
  && ownerPreviewCommentTargetMatchesOperation(target || { itemId: threadId }, operation)
  && operation.messageId === messageId
  && Number.isSafeInteger(operation.expectedItemRevision)
  && operation.expectedItemRevision >= 0
  && validContent(operation.content);

export const validOwnerPreviewEditRequest = (request: any, threadId: any, messageId: any, target: any = null) => onlyKeys(request,
  ['mutationId', 'baseRevision', 'operations'])
  && typeof request.mutationId === 'string' && request.mutationId.length > 0 && request.mutationId.length <= 200
  && Number.isSafeInteger(request.baseRevision) && request.baseRevision >= 0
  && Array.isArray(request.operations) && request.operations.length === 1
  && byteLength(JSON.stringify(request)) <= MAX_RECORD_BYTES
  && validEditOperation(request.operations[0], threadId, messageId, target);

const validEditRecordState = (value: any) => typeof value.timestamp === 'string' && Number.isFinite(Date.parse(value.timestamp))
  && (value.rejected === undefined || value.rejected === true)
  && (value.outcomeUnknown === undefined || value.outcomeUnknown === true)
  && (value.outcomeUnknown !== true || value.request !== null)
  && !(value.rejected === true && value.outcomeUnknown === true)
  && (value.request !== null || value.rejected === undefined);

const matchesEditRecord = (value: any, actor: any, rootId: any, boardId: any, threadId: any, messageId: any) =>
  value.version === VERSION && value.actor === actor && value.rootId === rootId && value.boardId === boardId
  && value.threadId === threadId && value.messageId === messageId && value.kind === 'edit';

const validRecord = (value: any, actor: any, rootId: any, boardId: any, threadId: any, messageId: any, target: any = null) => onlyKeys(value,
  ['version', 'actor', 'rootId', 'boardId', 'threadId', 'messageId', 'kind', 'request', 'draft', 'timestamp', 'rejected', 'outcomeUnknown', 'target'])
  && matchesEditRecord(value, actor, rootId, boardId, threadId, messageId)
  && (value.request === null || validOwnerPreviewEditRequest(value.request, threadId, messageId, target || { itemId: threadId }))
  && (target ? JSON.stringify(value.target) === JSON.stringify(normalizeOwnerPreviewCommentTarget(target)) : value.target === undefined)
  && validOwnerPreviewEditDraft(value.draft, threadId, messageId)
  && validEditRecordState(value);

const invalidRecord = (raw: any, error: any, value: any, threadId: any, messageId: any) => ({ raw, invalid: true, error,
  draft: validOwnerPreviewEditDraft(value?.draft, threadId, messageId) ? value.draft : null, request: null as any });

export function readOwnerPreviewEditFlight(actor: any, rootId: any, boardId: any, threadId: any, messageId: any, target: any = null) {
  if (!validEditFlightScope(actor, [rootId, boardId, threadId, messageId])) return null;
  let raw;
  try {
    raw = readSessionStorage(recordKey(actor, rootId, boardId, threadId, messageId, target));
    if (raw === null && target && !target.cardId && !target.threadId && target.itemId === threadId) {
      raw = readSessionStorage(recordKey(actor, rootId, boardId, threadId, messageId));
      if (raw !== null) return parseOwnerPreviewEditRaw(raw, actor, rootId, boardId, threadId, messageId);
    }
  }
  catch { return { raw: null, invalid: true, error: 'Browser storage could not be read.', draft: null, request: null }; }
  if (raw === null) return null;
  return parseOwnerPreviewEditRaw(raw, actor, rootId, boardId, threadId, messageId, target);
}

export function parseOwnerPreviewEditRaw(raw: any, actor: any, rootId: any, boardId: any, threadId: any, messageId: any, target: any = null) {
  if (!validEditFlightScope(actor, [rootId, boardId, threadId, messageId])) {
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

export function listOwnerPreviewEditFlights(actor: any, rootId: any, boardId: any) {
  if (!validEditFlightScope(actor, [rootId, boardId])) return [];
  const prefix = `milaboard.owner-preview-feedback.v1:${encodeURIComponent(actor)}:${encodeURIComponent(rootId)}:${encodeURIComponent(boardId)}:edit:`;
  const records: any[] = [];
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

function validEditFlightScope(actor: unknown, ids: string[]) {
  return typeof actor === 'string' && Boolean(actor) && ids.every(id => ID_PATTERN.test(id || ''));
}

function validEditFlightPayload(request: any, draft: any, threadId: any, messageId: any, target: any, rejected: any) {
  return validOwnerPreviewEditDraft(draft, threadId, messageId)
    && (request === null || validOwnerPreviewEditRequest(request, threadId, messageId, target || { itemId: threadId }))
    && !(rejected && request === null);
}

function serializeEditFlight(fields: Record<string, any>, target: any, rejected: any) {
  const value = { ...fields,
    ...(target !== undefined ? { target } : {}),
    ...(rejected ? { rejected: true } : {}), timestamp: new Date().toISOString() };
  const raw = JSON.stringify(value);
  return byteLength(raw) > MAX_RECORD_BYTES ? null : raw;
}

export function storeOwnerPreviewEditFlight(actor: any, rootId: any, boardId: any, threadId: any, messageId: any, request: any, draft: any, { rejected = false, target = null, mirror = true }: any = {}) {
  if (!validEditFlightScope(actor, [rootId, boardId, threadId, messageId])
      || !validEditFlightPayload(request, draft, threadId, messageId, target, rejected)) return false;
  try {
    const normalizedTarget = target && normalizeOwnerPreviewCommentTarget(target);
    if (target && !normalizedTarget) return false;
    const raw = serializeEditFlight({ version: VERSION, actor, rootId, boardId, threadId, messageId, kind: 'edit', request, draft },
      target ? normalizedTarget : undefined, rejected);
    if (!raw) return false;
    writeSessionStorage(recordKey(actor, rootId, boardId, threadId, messageId, target), raw);
    if (mirror) mirrorOwnerPreviewEdit({ actorId: actor, rootId, boardId, kind: 'edit', threadId, messageId,
      scopeId: normalizedTarget || null, raw });
    return raw;
  } catch { return false; }
}

export function markOwnerPreviewEditFlightRejected(actor: any, rootId: any, boardId: any, threadId: any, messageId: any, expectedRaw: any, target: any = null, { mirror = true }: any = {}) {
  if (typeof expectedRaw !== 'string') return null;
  try {
    const key = recordKey(actor, rootId, boardId, threadId, messageId, target);
    if (readSessionStorage(key) !== expectedRaw) return null;
    const current = JSON.parse(expectedRaw);
    if (!validRecord(current, actor, rootId, boardId, threadId, messageId, target)
        || !current.request || current.outcomeUnknown === true) return null;
    const raw = JSON.stringify({ ...current, rejected: true, timestamp: new Date().toISOString() });
    writeSessionStorage(key, raw);
    if (mirror) mirrorOwnerPreviewEdit({ actorId: actor, rootId, boardId, kind: 'edit', threadId, messageId,
      scopeId: target || null, raw });
    return raw;
  } catch { return null; }
}

export function markOwnerPreviewEditFlightUnknown(actor: any, rootId: any, boardId: any, threadId: any, messageId: any, expectedRaw: any, target: any = null, { mirror = true }: any = {}) {
  if (typeof expectedRaw !== 'string') return null;
  try {
    const key = recordKey(actor, rootId, boardId, threadId, messageId, target);
    if (readSessionStorage(key) !== expectedRaw) return null;
    const current = JSON.parse(expectedRaw);
    if (!validRecord(current, actor, rootId, boardId, threadId, messageId, target)
        || !current.request || current.rejected === true) return null;
    if (current.outcomeUnknown === true) return expectedRaw;
    const raw = JSON.stringify({ ...current, outcomeUnknown: true, timestamp: new Date().toISOString() });
    if (byteLength(raw) > MAX_RECORD_BYTES) return null;
    writeSessionStorage(key, raw);
    if (mirror) mirrorOwnerPreviewEdit({ actorId: actor, rootId, boardId, kind: 'edit', threadId, messageId,
      scopeId: target || null, raw });
    return raw;
  } catch { return null; }
}

export function recoverOwnerPreviewEditFlight(actor: any, rootId: any, boardId: any, threadId: any, messageId: any, expectedRaw: any, draft: any, target: any = null) {
  if (typeof expectedRaw !== 'string' || !validOwnerPreviewEditDraft(draft, threadId, messageId)) return null;
  try {
    const key = recordKey(actor, rootId, boardId, threadId, messageId, target);
    if (readSessionStorage(key) !== expectedRaw) return null;
    const value = JSON.parse(expectedRaw);
    if (validRecord(value, actor, rootId, boardId, threadId, messageId, target)) return null;
    const normalizedTarget = target && normalizeOwnerPreviewCommentTarget(target);
    if (target && !normalizedTarget) return null;
    const recovered = { version: VERSION, actor, rootId, boardId, threadId, messageId, kind: 'edit', request: null as any,
      ...(target ? { target: normalizedTarget } : {}),
      draft, timestamp: new Date().toISOString() };
    const raw = JSON.stringify(recovered);
    if (byteLength(raw) > MAX_RECORD_BYTES) return null;
    writeSessionStorage(key, raw);
    mirrorOwnerPreviewEdit({ actorId: actor, rootId, boardId, kind: 'edit', threadId, messageId,
      scopeId: normalizedTarget || null, raw });
    return raw;
  } catch { return null; }
}

export function clearOwnerPreviewEditFlight(actor: any, rootId: any, boardId: any, threadId: any, messageId: any, expectedRaw: any, target: any = null) {
  if (typeof expectedRaw !== 'string') return false;
  try {
    const key = recordKey(actor, rootId, boardId, threadId, messageId, target);
    if (readSessionStorage(key) !== expectedRaw) return false;
    removeSessionStorage(key);
    return true;
  } catch { return false; }
}

export function makeOwnerPreviewEditRequest({ operationEpoch, baseRevision, threadId, messageId, itemRevision, content, target = null }: any) {
  if (typeof operationEpoch !== 'string' || !operationEpoch || !Number.isSafeInteger(baseRevision) || baseRevision < 0
      || !Number.isSafeInteger(itemRevision) || itemRevision < 0 || !ID_PATTERN.test(threadId || '')
      || !ID_PATTERN.test(messageId || '') || !validContent(content)) return null;
  const locator = target || { itemId: threadId };
  const normalizedTarget = normalizeOwnerPreviewCommentTarget(locator);
  if (!normalizedTarget) return null;
  return { mutationId: `${operationEpoch}:${createId()}`, baseRevision, operations: [{ type: 'comment.edit',
    ...normalizedTarget, messageId, expectedItemRevision: itemRevision, content }] };
}
