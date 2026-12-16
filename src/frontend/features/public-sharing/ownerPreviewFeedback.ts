import { readSessionStorage, removeSessionStorage, writeSessionStorage } from '../../lib/durableClientStorage';
import { createId } from '../../../shared/id';
import { normalizeOwnerPreviewCommentTarget } from './ownerPreviewCommentTarget';
import { queueOwnerPreviewFeedbackArchive } from './ownerPreviewFeedbackArchive';
import { STORAGE_VERSION, MAX_FEEDBACK_RECORD_BYTES, byteLength, validActor, validKind, isScopedKind, decodeTargetScope, storageKey, validFlightIdentity, replyThreadId, recordFieldsAreValid, normalizeOwnerPreviewReactionTarget, validOwnerPreviewFeedbackDraft, validOwnerPreviewFeedbackRequest, parseOwnerPreviewFeedbackRaw } from './ownerPreviewFeedbackRecord';

export { normalizeOwnerPreviewReactionTarget, validOwnerPreviewFeedbackDraft, validOwnerPreviewFeedbackRequest, parseOwnerPreviewFeedbackRaw } from './ownerPreviewFeedbackRecord';

const mirrorOwnerPreviewFeedback = (input: any) => {
  void Promise.resolve().then(() => queueOwnerPreviewFeedbackArchive(input)).catch(error => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('milaboard-owner-preview-feedback-archive-status', {
      detail: { ...input, phase: 'failed', message: error?.message || 'Shared recovery storage is unavailable.' }
    }));
  });
};

export function readOwnerPreviewFeedbackFlight(actor: any, rootId: any, boardId: any, kind: any, scopeId: any = null) {
  if (!validFlightIdentity(actor, rootId, boardId, kind, scopeId)) return null;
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

function decodeFlightScope(kind: any, encodedScopeId: any) {
  if (!isScopedKind(kind)) return null;
  const scopeId = decodeURIComponent(encodedScopeId);
  if (scopeId.startsWith('string-target-')) return scopeId.slice(7);
  if (scopeId.startsWith('target-')) return decodeTargetScope(scopeId);
  return scopeId;
}

function parseFlightStorageKey(suffix: string) {
  const [encodedBoardId, kind, encodedScopeId, ...rest] = suffix.split(':');
  if (!encodedBoardId || !validKind(kind) || rest.length || isScopedKind(kind) !== Boolean(encodedScopeId)) return null;
  return { boardId: decodeURIComponent(encodedBoardId), kind, scopeId: decodeFlightScope(kind, encodedScopeId) };
}

export function listOwnerPreviewFeedbackFlights(actor: any, rootId: any, boardFilter: any = null) {
  if (!validActor(actor) || !rootId) return [];
  const prefix = `milaboard.owner-preview-feedback.v1:${encodeURIComponent(actor)}:${encodeURIComponent(rootId)}:`;
  const records: any[] = [];
  try {
    for (let index = 0; index < sessionStorage.length; index += 1) {
      const key = sessionStorage.key(index);
      if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
      const parsedKey = parseFlightStorageKey(key.slice(prefix.length));
      if (!parsedKey) continue;
      const { boardId, kind, scopeId } = parsedKey;
      if (boardFilter && boardId !== boardFilter) continue;
      const record = readOwnerPreviewFeedbackFlight(actor, rootId, boardId, kind, scopeId);
      if (record) records.push({ ...record, boardId, kind, scopeId });
    }
  } catch { return records; }
  return records;
}

function validStoredFlightPayload(kind: any, request: any, draft: any, scopeId: any, rejected: any) {
  return (request === null || validOwnerPreviewFeedbackRequest(kind, request, scopeId))
    && validOwnerPreviewFeedbackDraft(kind, draft) && !(rejected && request === null);
}

function replyDraftMatchesScope(kind: any, draft: any, scopeId: any) {
  if (kind !== 'reply') return true;
  const target = normalizeOwnerPreviewCommentTarget(scopeId);
  return Boolean(target) && draft.threadId === replyThreadId(scopeId, target);
}

function storedFlightTarget(kind: any, scopeId: any) {
  if (kind === 'reply' && typeof scopeId !== 'string') return { target: normalizeOwnerPreviewCommentTarget(scopeId) };
  if (kind === 'reaction') return { target: normalizeOwnerPreviewReactionTarget(scopeId) };
  return {};
}

export function storeOwnerPreviewFeedbackFlight(actor: any, rootId: any, boardId: any, kind: any, request: any, draft: any,
  { rejected = false, scopeId = null, mirror = true }: any = {}) {
  if (!validFlightIdentity(actor, rootId, boardId, kind, scopeId)
      || !validStoredFlightPayload(kind, request, draft, scopeId, rejected)) return false;
  if (!replyDraftMatchesScope(kind, draft, scopeId)) return false;
  try {
    const value = { version: STORAGE_VERSION, actor, rootId, boardId, kind, request, draft,
      ...storedFlightTarget(kind, scopeId),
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

const validReactionReplacement = (kind: any, request: any, draft: any, scopeId: any) => kind === 'reaction'
  && validOwnerPreviewFeedbackRequest(kind, request, scopeId) && validOwnerPreviewFeedbackDraft(kind, draft);

export function replaceRejectedOwnerPreviewFeedbackFlight(actor: any, rootId: any, boardId: any, kind: any, expectedRaw: any, request: any, draft: any,
  scopeId: any = null, { mirror = true }: any = {}) {
  if (!validFlightIdentity(actor, rootId, boardId, kind, scopeId) || typeof expectedRaw !== 'string'
      || !validReactionReplacement(kind, request, draft, scopeId)) return null;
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
  if (!validFlightIdentity(actor, rootId, boardId, kind, scopeId) || typeof expectedRaw !== 'string') return null;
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
  if (!validFlightIdentity(actor, rootId, boardId, kind, scopeId)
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
  if (!validFlightIdentity(actor, rootId, boardId, kind, scopeId) || typeof expectedRaw !== 'string') return false;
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
