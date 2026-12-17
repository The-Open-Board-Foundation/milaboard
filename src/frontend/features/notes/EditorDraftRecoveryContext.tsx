import { actorStoragePrefix, readSessionStorage, removeSessionStorage, writeSessionStorage, parseActorScopedKey } from '../../lib/durableClientStorage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  COMMENT_REPLY_DRAFT_STORAGE_PREFIX,
  COMMENT_REPLY_DRAFT_VERSION,
  EditorDraftRecoveryContext,
  validCommentReplyContent,
  validCommentReplyDraftMessageId,
  validCommentReplyDraftOrigin,
  validCommentReplyDraftScope
} from './editorDraftRecovery';

const STORAGE_PREFIX = 'milaboard.editor-draft.v1:';
const VERSION = 1;
const volatileDraftsByActor = new Map<any, any>();

const volatileCommentReplyDraftsByActor: Map<string, Map<string, {record: any, raw: string, previousRaw: string | null | undefined, acceptedMessageId?: string, acceptedExpectedRaw?: string | null, acceptedContent?: any, conflict?: boolean}>> = new Map<any, any>();

const volatileCommentReplyConflictCopiesByActor: Map<string, Map<string, {record: any, raw: string}>> = new Map<any, any>();
let volatileCommentReplyConflictCopyCounter = 0;
let unloadProtectionEnabled = false;
const warnBeforeUnload = (event: any) => {
  event.preventDefault();
  event.returnValue = '';
};

const protectVolatileDrafts = () => {
  if (typeof window === 'undefined') return;
  const needed = [...volatileDraftsByActor.values()].some(records => records.length > 0)
    || [...volatileCommentReplyDraftsByActor.values()].some(records => [...records.values()].some(record => !record.acceptedMessageId))
    || [...volatileCommentReplyConflictCopiesByActor.values()].some(records => records.size > 0);
  if (needed === unloadProtectionEnabled) return;
  if (needed) window.addEventListener('beforeunload', warnBeforeUnload);
  else window.removeEventListener('beforeunload', warnBeforeUnload);
  unloadProtectionEnabled = needed;
};

const validTodoDraftKind = (value: any) => value.editorKind === 'todo'
  && typeof value.taskId === 'string' && value.taskId.length > 0
  && value.rowId === undefined && value.columnId === undefined;
const validTableDraftKind = (value: any) => value.editorKind === 'table'
  && typeof value.rowId === 'string' && value.rowId.length > 0
  && typeof value.columnId === 'string' && value.columnId.length > 0 && value.taskId === undefined;
const validDraftKind = (value: any) => value.editorKind === undefined
  || validTodoDraftKind(value) || validTableDraftKind(value);
const hasDraftIdentity = (value: any) => typeof value.actor === 'string'
  && typeof value.boardScope === 'string' && typeof value.itemId === 'string'
  && typeof value.draftId === 'string'
  && (value.containerId === null || typeof value.containerId === 'string');
const hasDraftContent = (value: any) => typeof value.timestamp === 'string' && typeof value.domText === 'string'
  && value.baseContent && typeof value.baseContent === 'object'
  && typeof value.sourceSignature === 'string';
const validRecord = (value: any) => value && typeof value === 'object'
  && value.version === VERSION && hasDraftIdentity(value) && hasDraftContent(value) && validDraftKind(value);

const newDraftId = (suffix = '') => globalThis.crypto?.randomUUID?.()
  || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${suffix}`;

const actorPrefix = (actor: any) => actorStoragePrefix(STORAGE_PREFIX, actor);
const recordKey = ({ actor, boardScope, containerId = null, itemId, draftId }: any) => `${actorPrefix(actor)}${encodeURIComponent(JSON.stringify([boardScope, containerId, itemId, draftId]))}`;
/** Writes a draft to session storage under a new key. Throws when it cannot. */
function persistEditorDraft(actor: any, record: any) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const stored = { ...record, version: VERSION, actor, draftId: newDraftId(`-${attempt}`), timestamp: new Date().toISOString() };
    if (!validRecord(stored)) throw new Error('Invalid draft record.');
    const key = recordKey(stored);
    if (readSessionStorage(key) !== null) continue;
    const raw = JSON.stringify(stored);
    if (!writeSessionStorage(key, raw)) throw new Error('Editor draft storage is unavailable.');
    return { key, raw };
  }
  throw new Error('Could not allocate a unique editor draft key.');
}

function createVolatileEditorDraft(actor: any, record: any) {
  const stored = { ...record, version: VERSION, actor, draftId: newDraftId(), timestamp: new Date().toISOString() };
  return { ...stored, key: `volatile:${stored.draftId}`, raw: null, volatile: true };
}

const commentReplyDraftPrefix = (actor: any) => actorStoragePrefix(COMMENT_REPLY_DRAFT_STORAGE_PREFIX, actor);
const commentReplyDraftKey = (actor: any, scope: any) => `${commentReplyDraftPrefix(actor)}${encodeURIComponent(JSON.stringify(scope.scopeKind === 'standalone'
  ? ['standalone', scope.boardScope, scope.rootItemId, scope.hostItemId, scope.threadId, scope.taskId, scope.container]
  : [scope.boardScope, scope.rootItemId, scope.hostItemId, scope.threadId, scope.taskId, scope.container]))}`;
const parseCommentReplyDraftKey = (actor: any, key: any) => {
  const encoded = parseActorScopedKey(key, COMMENT_REPLY_DRAFT_STORAGE_PREFIX, actor);
  if (encoded === null) return null;
  try {
    const tuple = JSON.parse(encoded);
    const standalone = Array.isArray(tuple) && tuple.length === 7 && tuple[0] === 'standalone';
    if (!Array.isArray(tuple) || (!standalone && tuple.length !== 6)) return null;
    const values = standalone ? tuple.slice(1) : tuple;
    const scope = {
      ...(standalone ? { scopeKind: 'standalone' } : {}),
      boardScope: values[0], rootItemId: values[1], hostItemId: values[2], threadId: values[3],
      taskId: values[4], container: values[5]
    };
    return validCommentReplyDraftScope(scope) && commentReplyDraftKey(actor, scope) === key ? scope : null;
  } catch {
    return null;
  }
};
const storedCommentReplyDraftScope = (value: any) => ({
  ...(value?.scopeKind ? { scopeKind: value.scopeKind } : {}),
  boardScope: value?.boardScope,
  rootItemId: value?.rootItemId,
  hostItemId: value?.hostItemId,
  threadId: value?.threadId,
  taskId: value?.taskId,
  container: value?.container
});
const sameCommentDraftOrigin = (left: any, right: any) => left?.kind === right?.kind
  && left?.archiveId === right?.archiveId && left?.generation === right?.generation;
const validStoredCommentReplyDraft = (value: any) => value && typeof value === 'object'
  && value.version === COMMENT_REPLY_DRAFT_VERSION && typeof value.actor === 'string'
  && validCommentReplyDraftScope(storedCommentReplyDraftScope(value)) && validCommentReplyContent(value.content)
  && validCommentReplyDraftMessageId(value.messageId)
  && typeof value.timestamp === 'string'
  && (value.recoverySource === undefined || validCommentReplyDraftOrigin(value.recoverySource));

type ReportMessage = (message: string) => void;

const INVALID_STORED_REPLY_MESSAGE = 'The comment reply draft in browser storage is invalid. It was left unchanged.';
const FOREIGN_REPLY_HIDDEN_MESSAGE = 'A reply draft record has a different account identity. It was hidden and left unchanged.';
const FOREIGN_REPLY_KEPT_MESSAGE = 'A reply draft record has a different account identity. It was left unchanged.';

const parseJsonOr = (raw: any, fallback: any) => {
  try { return JSON.parse(raw); } catch { return fallback; }
};
const INVALID_JSON = Symbol('invalid-json');
const sameJson = (left: any, right: any) => JSON.stringify(left) === JSON.stringify(right);
const namesOtherActor = (value: any, actor: any) => Boolean(value) && typeof value === 'object'
  && typeof value.actor === 'string' && value.actor !== actor;
const isOwnReplyDraft = (value: any, actor: any, key: any) => validStoredCommentReplyDraft(value)
  && value.actor === actor && commentReplyDraftKey(value.actor, value) === key;
const isOwnReplyEntry = (entry: any, actor: any) => Boolean(entry?.record)
  && validStoredCommentReplyDraft(entry.record) && entry.record.actor === actor;

const deleteVolatileReply = (actor: any, key: any) => {
  const records = volatileCommentReplyDraftsByActor.get(actor);
  records?.delete(key);
  if (records?.size === 0) volatileCommentReplyDraftsByActor.delete(actor);
};
const setVolatileReply = (actor: any, key: any, entry: any) => {
  const records = volatileCommentReplyDraftsByActor.get(actor) || new Map<any, any>();
  records.set(key, entry);
  volatileCommentReplyDraftsByActor.set(actor, records);
};

const initialRecoverySource = (metadata: any, existingVolatile: any) => metadata?.recoverySource
  || existingVolatile?.record?.recoverySource;

/** Reads a stored reply draft. Returns `result` when the record is invalid or names another account. */
function readStoredReplyDraft(actor: any, key: any, scope: any, raw: string, report: ReportMessage): { result: any[] } | { value: any } {
  const value = parseJsonOr(raw, INVALID_JSON);
  if (value !== INVALID_JSON && namesOtherActor(value, actor)) {
    report(FOREIGN_REPLY_HIDDEN_MESSAGE);
    return { result: [{ ...scope, actor, invalid: true, foreignActor: true }] };
  }
  if (value === INVALID_JSON || !isOwnReplyDraft(value, actor, key)) {
    report(INVALID_STORED_REPLY_MESSAGE);
    return { result: [{ ...scope, invalid: true, storageRaw: raw }] };
  }
  return { value };
}

/** Reconciles a reply that was accepted while storage was unavailable. Returns null when the stored value must be listed normally. */
function resolveAcceptedReplyDraft(actor: any, key: any, scope: any, raw: string | null, volatile: any, report: ReportMessage): any[] | null {
  if (raw === null) {
    deleteVolatileReply(actor, key);
    protectVolatileDrafts();
    return [];
  }
  const stored = readStoredReplyDraft(actor, key, scope, raw, report);
  if ('result' in stored) {
    if (!stored.result[0].foreignActor) {
      deleteVolatileReply(actor, key);
      protectVolatileDrafts();
    }
    return stored.result;
  }
  const current = stored.value;
  const matchesAccepted = raw === volatile.acceptedExpectedRaw && current.messageId === volatile.acceptedMessageId
    && sameJson(current.content, volatile.acceptedContent);
  if (matchesAccepted) removeSessionStorage(key);
  deleteVolatileReply(actor, key);
  protectVolatileDrafts();
  return matchesAccepted ? [] : null;
}

function readPersistedBaseline(actor: any, key: any, raw: string) {
  const baseline = parseJsonOr(raw, null);
  if (namesOtherActor(baseline, actor)) return { foreignPersistedBaseline: true };
  if (isOwnReplyDraft(baseline, actor, key)) {
    return { persistedBaseline: { content: baseline.content, messageId: baseline.messageId, timestamp: baseline.timestamp } };
  }
  return {};
}

function listVolatileReplyDraft(actor: any, key: any, raw: string | null, volatile: any, report: ReportMessage) {
  if (raw !== volatile.previousRaw && raw !== volatile.raw) {
    report('The comment reply draft changed in browser storage while a newer tab copy was active. The tab copy is available to recover, and the stored value was left unchanged.');
    return [{ ...volatile.record, storageRaw: volatile.raw, persistedRaw: raw, volatile: true, conflict: true }];
  }
  const hasBaseline = raw !== null && raw === volatile.previousRaw;
  return [{ ...volatile.record, storageRaw: volatile.raw, volatile: true,
    ...(hasBaseline ? { hasPersistedBaseline: true, ...readPersistedBaseline(actor, key, raw) } : {}),
    ...(volatile.conflict ? { conflict: true } : {}) }];
}

function listUnavailableReplyDraft(actor: any, scope: any) {
  const volatile = volatileCommentReplyDraftsByActor.get(actor)?.get(commentReplyDraftKey(actor, scope));
  if (volatile?.acceptedMessageId) return [{ ...scope, accepted: true, messageId: volatile.acceptedMessageId, volatile: true }];
  return volatile ? [{ ...volatile.record, storageRaw: volatile.raw, volatile: true }]
    : [{ ...scope, unavailable: true }];
}

interface ScopeCollector {
  actor: any;
  scopes: Map<any, any>;
  complete: boolean;
}

const collectScope = (collector: ScopeCollector, scope: any) => {
  if (!validCommentReplyDraftScope(scope)) {
    collector.complete = false;
    return;
  }
  collector.scopes.set(commentReplyDraftKey(collector.actor, scope), scope);
};

function collectStoredReplyScope(collector: ScopeCollector, storage: Storage, key: string) {
  const keyScope = parseCommentReplyDraftKey(collector.actor, key);
  if (!keyScope) {
    collector.complete = false;
    return;
  }
  collectScope(collector, keyScope);
  const raw = storage.getItem(key);
  if (raw === null) {
    collector.complete = false;
    return;
  }
  const record = parseJsonOr(raw, null);
  if (isOwnReplyDraft(record, collector.actor, key)) return;
  collector.complete = false;
  if (validStoredCommentReplyDraft(record) && record.actor === collector.actor) collectScope(collector, record);
}

function collectVolatileReplyScope(collector: ScopeCollector, key: string, entry: any) {
  const keyScope = parseCommentReplyDraftKey(collector.actor, key);
  if (!keyScope) {
    collector.complete = false;
    return;
  }
  collectScope(collector, keyScope);
  if (isOwnReplyEntry(entry, collector.actor)) {
    collectScope(collector, entry.record);
    if (commentReplyDraftKey(entry.record.actor, entry.record) !== key) collector.complete = false;
  } else if (!entry?.acceptedMessageId) collector.complete = false;
}

interface ReplyListCollector {
  actor: any;
  seen: Set<any>;
  records: any[];
  complete: boolean;
  list: (scope: any) => any[];
}

function addListedReplyScope(collector: ReplyListCollector, scope: any) {
  if (!validCommentReplyDraftScope(scope)) {
    collector.complete = false;
    return;
  }
  const { actor } = collector;
  const key = commentReplyDraftKey(actor, scope);
  if (collector.seen.has(key)) return;
  collector.seen.add(key);
  for (const record of collector.list(scope)) {
    if (record.accepted) continue;
    collector.records.push(record.foreignActor
      ? { actor, invalid: true, foreignActor: true }
      : { ...record, actor, key });
  }
}

function collectOpaqueStoredReplies(collector: ReplyListCollector, storage: Storage, prefix: string) {
  const { actor } = collector;
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (typeof key !== 'string' || !key.startsWith(prefix) || collector.seen.has(key)) continue;
    const raw = storage.getItem(key);
    const value = parseJsonOr(raw || 'null', null);
    collector.records.push(namesOtherActor(value, actor)
      ? { actor, invalid: true, foreignActor: true }
      : { actor, key, invalid: true, storageRaw: raw, persisted: true });
    collector.complete = false;
  }
}

function collectUnparsedVolatileReplies(collector: ReplyListCollector) {
  const { actor } = collector;
  for (const [key, entry] of volatileCommentReplyDraftsByActor.get(actor) || []) {
    if (collector.seen.has(key)) continue;
    const scope = parseCommentReplyDraftKey(actor, key);
    if (scope) {
      addListedReplyScope(collector, scope);
      continue;
    }
    collector.complete = false;
    if (entry?.record?.actor === actor) {
      collector.records.push({ ...entry.record, key, storageRaw: entry.raw, volatile: true, invalid: true });
    }
  }
}

function collectConflictCopyRecords(collector: ReplyListCollector) {
  const { actor } = collector;
  for (const [copyId, entry] of volatileCommentReplyConflictCopiesByActor.get(actor) || []) {
    if (!validStoredCommentReplyDraft(entry?.record) || entry.record.actor !== actor) {
      collector.complete = false;
      continue;
    }
    const key = commentReplyDraftKey(actor, entry.record);
    collector.records.push({ ...entry.record, key: `${key}::page-copy:${copyId}`, storageRaw: entry.raw,
      volatile: true, conflict: true, preservedCopy: true, copyId });
  }
}

const validReplyDraftInput = (actor: any, scope: any, content: any, messageId: any) => Boolean(actor)
  && validCommentReplyDraftScope(scope) && validCommentReplyContent(content) && validCommentReplyDraftMessageId(messageId);

const invalidReplyMetadata = (metadata: any) => metadata !== null && (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)
  || Object.keys(metadata).some(key => key !== 'recoverySource')
  || (metadata.recoverySource !== undefined && !validCommentReplyDraftOrigin(metadata.recoverySource)));

/** Returns the previous raw value for an upsert, or null when the update must be rejected. */
function getUpsertPreviousRaw(existingVolatile: any, expectedRaw: any, existingRaw: string | null, reportScan: ReportMessage) {
  if (existingVolatile) {
    if (expectedRaw !== undefined && expectedRaw !== existingVolatile.raw) {
      reportScan('The comment reply draft changed in this tab. Reload it before updating.');
      return null;
    }
    if (existingRaw !== existingVolatile.previousRaw && existingRaw !== existingVolatile.raw) return null;
    return { previousRaw: existingVolatile.previousRaw };
  }
  if (expectedRaw !== undefined && existingRaw !== expectedRaw) {
    reportScan('The saved comment reply changed in browser storage. Reload it before updating.');
    return null;
  }
  return { previousRaw: existingRaw };
}

function checkExistingReplyDraft(actor: any, key: any, existingRaw: string, messageId: any, metadata: any, reportScan: ReportMessage, reportWrite: ReportMessage) {
  const existing = parseJsonOr(existingRaw, INVALID_JSON);
  if (existing === INVALID_JSON || !isOwnReplyDraft(existing, actor, key)) {
    reportScan(INVALID_STORED_REPLY_MESSAGE);
    return { ok: false };
  }
  if (existing.messageId !== messageId) {
    reportWrite('A different unsent reply is already saved for this thread. Resume or discard it before starting another reply.');
    return { ok: false };
  }
  if (metadata?.recoverySource && existing.recoverySource
      && !sameCommentDraftOrigin(existing.recoverySource, metadata.recoverySource)) {
    reportWrite('A reply from a different recovery archive is already saved for this thread. It was left unchanged.');
    return { ok: false };
  }
  return { ok: true, recoverySource: existing.recoverySource };
}

interface ReplyClearContext {
  actor: any;
  scope: any;
  key: string;
  expectedRaw: any;
  volatile: any;
  volatileRecord: any;
  acceptedMessageId?: string;
  acceptedContent?: any;
  discardVolatileOnly: boolean;
  expectedMessageId?: string;
  scan: ReportMessage;
  write: ReportMessage;
  refresh: () => void;
}

const finishVolatileReplyClear = (context: ReplyClearContext) => {
  deleteVolatileReply(context.actor, context.key);
  protectVolatileDrafts();
  context.refresh();
};

function rejectChangedAcceptedReply(context: ReplyClearContext, currentRaw: string | null) {
  if (currentRaw !== null && namesOtherActor(parseJsonOr(currentRaw, null), context.actor)) {
    context.scan('The reply was sent, but the saved value has a different account identity. It was left unchanged.');
    return false;
  }
  if (context.volatileRecord) deleteVolatileReply(context.actor, context.key);
  context.scan('The reply was sent, but its saved draft changed before cleanup. The saved value was left unchanged.');
  protectVolatileDrafts();
  context.refresh();
  return false;
}

function clearAcceptedReplyDraft(context: ReplyClearContext) {
  const { actor, key, expectedRaw, volatileRecord } = context;
  const exactContent = (entry: any) => isOwnReplyDraft(entry, actor, key)
    && entry.messageId === context.acceptedMessageId && sameJson(entry.content, context.acceptedContent);
  if (expectedRaw === undefined) {
    context.scan('The reply was sent, but its exact saved draft version could not be confirmed. The saved value was left unchanged.');
    return false;
  }
  if (volatileRecord && (volatileRecord.raw !== expectedRaw || !exactContent(volatileRecord.record))) {
    context.scan('The reply was sent, but its tab copy changed before cleanup. The newer copy was left unchanged.');
    return false;
  }
  const currentRaw = readSessionStorage(key);
  if (currentRaw !== expectedRaw) return rejectChangedAcceptedReply(context, currentRaw);
  if (currentRaw !== null) {
    if (!exactContent(parseJsonOr(currentRaw, null))) {
      context.scan('The reply was sent, but its saved content changed before cleanup. The saved value was left unchanged.');
      return false;
    }
    removeSessionStorage(key);
  }
  if (volatileRecord) deleteVolatileReply(actor, key);
  protectVolatileDrafts();
  context.refresh();
  return true;
}

function discardVolatileReplyOnly(context: ReplyClearContext) {
  const { volatileRecord } = context;
  if (!context.expectedRaw || context.expectedMessageId !== volatileRecord.record.messageId || volatileRecord.acceptedMessageId) {
    context.scan('The tab reply could not be discarded because its identity changed. Reload the draft before clearing it.');
    return false;
  }
  finishVolatileReplyClear(context);
  return true;
}

function clearVolatileReplyDraft(context: ReplyClearContext) {
  const { actor, key, expectedRaw, volatileRecord } = context;
  if (expectedRaw !== undefined && volatileRecord.raw !== expectedRaw) {
    context.scan('The comment reply draft changed in this tab. Reload the draft before clearing it.');
    return false;
  }
  if (context.discardVolatileOnly) return discardVolatileReplyOnly(context);
  let currentRaw;
  try { currentRaw = readSessionStorage(key); }
  catch {
    context.write('The comment reply draft could not be discarded because browser storage is unavailable. It remains in this tab.');
    return false;
  }
  if (currentRaw !== null && namesOtherActor(parseJsonOr(currentRaw, null), actor)) {
    context.scan(FOREIGN_REPLY_KEPT_MESSAGE);
    return false;
  }
  if (currentRaw !== volatileRecord.previousRaw && currentRaw !== null) {
    context.scan('The saved comment reply changed while a newer tab copy was active. Both copies were left unchanged.');
    return false;
  }
  if (currentRaw !== null) removeSessionStorage(key);
  finishVolatileReplyClear(context);
  return true;
}

function clearStoredReplyDraft(context: ReplyClearContext) {
  if (context.discardVolatileOnly) return false;
  const rawBeforeClear = readSessionStorage(context.key);
  if (rawBeforeClear !== null && namesOtherActor(parseJsonOr(rawBeforeClear, null), context.actor)) {
    context.scan(FOREIGN_REPLY_KEPT_MESSAGE);
    return false;
  }
  if (context.expectedRaw !== undefined && readSessionStorage(context.key) !== context.expectedRaw) {
    context.scan('The comment reply draft changed in browser storage. Reload the draft before clearing it.');
    return false;
  }
  removeSessionStorage(context.key);
  context.refresh();
  return true;
}

function recordAcceptedReplyOffline(context: ReplyClearContext) {
  const { actor, key, scope, expectedRaw, volatileRecord, acceptedMessageId, acceptedContent } = context;
  if (volatileRecord) {
    if (volatileRecord.raw !== expectedRaw || !validStoredCommentReplyDraft(volatileRecord.record)
        || volatileRecord.record.messageId !== acceptedMessageId
        || !sameJson(volatileRecord.record.content, acceptedContent)) {
      context.scan('The reply was sent, but its tab copy changed before cleanup. The newer copy was left unchanged.');
      return false;
    }
    volatileRecord.acceptedMessageId = acceptedMessageId;
    volatileRecord.acceptedExpectedRaw = expectedRaw ?? null;
    volatileRecord.acceptedContent = acceptedContent;
    context.volatile.set(key, volatileRecord);
  } else {
    setVolatileReply(actor, key, {
      record: { ...scope, version: COMMENT_REPLY_DRAFT_VERSION, actor,
        content: acceptedContent, messageId: acceptedMessageId, timestamp: new Date().toISOString() },
      raw: '', previousRaw: expectedRaw, acceptedMessageId,
      acceptedExpectedRaw: expectedRaw ?? null, acceptedContent
    });
  }
  protectVolatileDrafts();
  context.scan('The reply was sent, but browser storage could not be checked. Its exact saved version will be reconciled when storage is available.');
  return false;
}

function discardPreservedReplyCopy(actor: any, record: any, reportScan: ReportMessage, refresh: () => void) {
  const copies: any = volatileCommentReplyConflictCopiesByActor.get(actor);
  const current = copies?.get(record.copyId);
  if (!current || current.raw !== record.storageRaw || current.record.actor !== actor
      || commentReplyDraftKey(actor, current.record) !== commentReplyDraftKey(actor, record)) {
    reportScan('The saved tab reply copy changed. It was left unchanged. Reload the draft list before discarding it.');
    return false;
  }
  copies.delete(record.copyId);
  if (copies.size === 0) volatileCommentReplyConflictCopiesByActor.delete(actor);
  protectVolatileDrafts();
  refresh();
  return true;
}

function discardOpaqueReplyRecord(actor: any, record: any, reportScan: ReportMessage, reportWrite: ReportMessage, refresh: () => void) {
  try {
    if (namesOtherActor(parseJsonOr(record.storageRaw, null), actor)) {
      reportScan(FOREIGN_REPLY_KEPT_MESSAGE);
      return false;
    }
    if (readSessionStorage(record.key) !== record.storageRaw) {
      reportScan('The comment reply draft changed in browser storage. Reload the draft list before discarding it.');
      return false;
    }
    removeSessionStorage(record.key);
    refresh();
    return true;
  } catch {
    reportWrite('The comment reply draft could not be discarded because browser storage is unavailable.');
    return false;
  }
}

function classifyEditorDraft(value: any, actor: any, key: string) {
  if (namesOtherActor(value, actor)) return 'foreign';
  const valid = validRecord(value);
  if (valid && value.actor === actor) return recordKey(value) === key ? 'valid' : 'malformed';
  if (value == null || !valid) return 'malformed';
  return 'foreign';
}

function scanEditorDrafts(actor: any) {
  const prefix = actorPrefix(actor);
  const scan = { records: [] as any[], malformedFound: false, otherActorFound: false };
  for (let index = 0; index < sessionStorage.length; index += 1) {
    const key = sessionStorage.key(index);
    if (!key?.startsWith(prefix)) continue;
    const raw = readSessionStorage(key);
    const value = parseJsonOr(raw || 'null', null);
    const kind = classifyEditorDraft(value, actor, key);
    if (kind === 'foreign') scan.otherActorFound = true;
    else if (kind === 'valid') scan.records.push({ ...value, key, raw });
    else {
      scan.malformedFound = true;
      scan.records.push({ key, raw, actor, invalid: true, draftId: key.slice(prefix.length) });
    }
  }
  return scan;
}

function editorDraftScanWarnings({ malformedFound, otherActorFound }: { malformedFound: boolean; otherActorFound: boolean }) {
  const warnings: any[] = [];
  if (malformedFound) warnings.push('Some local editor draft records are invalid. Download or discard them explicitly; they were not changed.');
  if (otherActorFound) warnings.push('A draft record under this account key names a different account. It was hidden and left unchanged.');
  return warnings.join(' ');
}

export function EditorDraftRecoveryProvider({ actor, children }: any) {
  const [revision, setRevision] = useState(0);
  const [writeError, setWriteError] = useState('');
  const [scanError, setScanError] = useState('');
  const [drafts, setDrafts] = useState<any[]>([]);
  const [volatileDrafts, setVolatileDrafts] = useState(() => volatileDraftsByActor.get(actor) || []);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  const saveDraft = useCallback((record: any) => {
    if (!actor || !record?.boardScope || !record?.itemId) {
      setWriteError('A composing editor draft could not be stored because its account scope is unavailable.');
      refresh();
      return null;
    }
    try {
      const stored = persistEditorDraft(actor, record);
      refresh();
      return stored;
    } catch {
      const draft = createVolatileEditorDraft(actor, record);
      const next = [...(volatileDraftsByActor.get(actor) || []), draft];
      volatileDraftsByActor.set(actor, next);
      protectVolatileDrafts();
      setVolatileDrafts(next);
      setWriteError('A composing editor draft could not be stored in this tab. It was not sent to the server.');
      refresh();
      return { key: draft.key, raw: null };
    }
  }, [actor, refresh]);

  const listCommentReplyDrafts = useCallback((scope: any) => {
    if (!actor || !validCommentReplyDraftScope(scope)) {
      setScanError('Comment reply drafts could not be listed because their account or thread scope is invalid.');
      return [];
    }
    try {
      const key = commentReplyDraftKey(actor, scope);
      let volatile: any = volatileCommentReplyDraftsByActor.get(actor)?.get(key);
      const raw = readSessionStorage(key);
      if (volatile?.acceptedMessageId) {
        const accepted = resolveAcceptedReplyDraft(actor, key, scope, raw, volatile, setScanError);
        if (accepted) return accepted;
        volatile = null;
      }
      if (volatile) return listVolatileReplyDraft(actor, key, raw, volatile, setScanError);
      if (raw === null) return [];
      const stored = readStoredReplyDraft(actor, key, scope, raw, setScanError);
      return 'result' in stored ? stored.result : [{ ...stored.value, storageRaw: raw }];
    } catch {
      setScanError('Comment reply drafts could not be read because browser storage is unavailable.');
      return listUnavailableReplyDraft(actor, scope);
    }
  }, [actor]);

  const hasUnresolvedCommentReplyDraft = useCallback((scope: any) => {
    if (!actor || !validCommentReplyDraftScope(scope)) {
      return true;
    }
    const key = commentReplyDraftKey(actor, scope);
    if (volatileCommentReplyDraftsByActor.get(actor)?.has(key)) return true;
    const conflictCopies = [...(volatileCommentReplyConflictCopiesByActor.get(actor)?.values() || [])];
    if (conflictCopies.some(entry => !validStoredCommentReplyDraft(entry.record)
        || commentReplyDraftKey(actor, entry.record) === key)) return true;
    try {
      return readSessionStorage(key) !== null;
    } catch {
      return true;
    }
  }, [actor]);

  const preserveCommentReplyDraftCopy = useCallback((scope: any, content: any, messageId: any) => {
    if (!actor || !validCommentReplyDraftScope(scope) || !validCommentReplyContent(content)
        || !validCommentReplyDraftMessageId(messageId)) return false;
    const record = { ...scope, version: COMMENT_REPLY_DRAFT_VERSION, actor, content,
      messageId, timestamp: new Date().toISOString() };
    const raw = JSON.stringify(record);
    const records = volatileCommentReplyConflictCopiesByActor.get(actor) || new Map<any, any>();
    const canonicalKey = commentReplyDraftKey(actor, scope);
    const sameScopeCount = [...records.values()].filter(entry => (
      validStoredCommentReplyDraft(entry.record) && commentReplyDraftKey(actor, entry.record) === canonicalKey
    )).length;
    if (records.size >= 500 || sameScopeCount >= 20) {
      setWriteError('An additional reply copy could not be retained because this tab has reached its local copy limit. Download the open reply before leaving this thread.');
      return false;
    }
    volatileCommentReplyConflictCopyCounter += 1;
    const copyId = `${messageId}:${Date.now()}:${volatileCommentReplyConflictCopyCounter}`;
    records.set(copyId, { record, raw });
    volatileCommentReplyConflictCopiesByActor.set(actor, records);
    protectVolatileDrafts();
    refresh();
    return { copyId, raw, messageId };
  }, [actor, refresh]);

  const updateCommentReplyDraftCopy = useCallback((scope: any, copyId: any, content: any, messageId: any, expectedRaw: any) => {
    if (!actor || !validCommentReplyDraftScope(scope) || !validCommentReplyContent(content)
        || !validCommentReplyDraftMessageId(messageId) || typeof copyId !== 'string') return false;
    const records: any = volatileCommentReplyConflictCopiesByActor.get(actor);
    const current = records?.get(copyId);
    const key = commentReplyDraftKey(actor, scope);
    if (!current || current.raw !== expectedRaw || current.record.actor !== actor
        || current.record.messageId !== messageId || commentReplyDraftKey(actor, current.record) !== key) {
      setScanError('The page-only reply copy changed. Its saved version was left unchanged.');
      return false;
    }
    const record = { ...scope, version: COMMENT_REPLY_DRAFT_VERSION, actor, content,
      messageId, timestamp: new Date().toISOString() };
    const raw = JSON.stringify(record);
    records.set(copyId, { record, raw });
    protectVolatileDrafts();
    refresh();
    return { copyId, raw, messageId };
  }, [actor, refresh]);

  const clearCommentReplyDraftCopy = useCallback((scope: any, copyId: any, messageId: any, expectedRaw: any, acceptedContent: any) => {
    if (!actor || !validCommentReplyDraftScope(scope) || typeof copyId !== 'string'
        || !validCommentReplyDraftMessageId(messageId) || !validCommentReplyContent(acceptedContent)) return false;
    const records: any = volatileCommentReplyConflictCopiesByActor.get(actor);
    const current = records?.get(copyId);
    if (!current || current.raw !== expectedRaw || current.record.actor !== actor
        || current.record.messageId !== messageId || commentReplyDraftKey(actor, current.record) !== commentReplyDraftKey(actor, scope)
        || JSON.stringify(current.record.content) !== JSON.stringify(acceptedContent)) return false;
    records.delete(copyId);
    if (records.size === 0) volatileCommentReplyConflictCopiesByActor.delete(actor);
    protectVolatileDrafts();
    refresh();
    return true;
  }, [actor, refresh]);

  const getCommentReplyDraftInventory = useCallback(() => {
    if (!actor) return { complete: false, scopes: [] };
    const prefix = commentReplyDraftPrefix(actor);
    const collector: ScopeCollector = { actor, scopes: new Map<any, any>(), complete: true };
    try {
      const storage = globalThis.sessionStorage;
      if (!storage) return { complete: false, scopes: [] };
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (typeof key === 'string' && key.startsWith(prefix)) collectStoredReplyScope(collector, storage, key);
      }
      for (const [key, entry] of volatileCommentReplyDraftsByActor.get(actor) || []) collectVolatileReplyScope(collector, key, entry);
      for (const entry of volatileCommentReplyConflictCopiesByActor.get(actor)?.values() || []) {
        if (isOwnReplyEntry(entry, actor)) collectScope(collector, entry.record);
        else collector.complete = false;
      }
    } catch {
      collector.complete = false;
    }
    return { complete: collector.complete, scopes: [...collector.scopes.values()] };
  }, [actor]);

  const listAllCommentReplyDrafts = useCallback(() => {
    if (!actor) return { complete: false, records: [] };
    const inventory = getCommentReplyDraftInventory();
    const prefix = commentReplyDraftPrefix(actor);
    const collector: ReplyListCollector = { actor, seen: new Set<any>(), records: [], complete: inventory.complete === true, list: listCommentReplyDrafts };
    for (const scope of inventory.scopes || []) addListedReplyScope(collector, scope);
    // Preserve opaque records only when they do not assert another actor.
    // A malformed key must not be interpreted as a valid draft scope.
    try {
      const storage = globalThis.sessionStorage;
      if (!storage) return { complete: false, records: collector.records };
      collectOpaqueStoredReplies(collector, storage, prefix);
    } catch {
      collector.complete = false;
    }
    collectUnparsedVolatileReplies(collector);
    collectConflictCopyRecords(collector);
    return { complete: collector.complete, records: collector.records };
  }, [actor, getCommentReplyDraftInventory, listCommentReplyDrafts]);

  const canReadCommentReplyDraftStorage = useCallback(() => {
    if (!actor) return false;
    try {
      readSessionStorage(`${commentReplyDraftPrefix(actor)}__history_check__`);
      return true;
    } catch {
      return false;
    }
  }, [actor]);

  const upsertCommentReplyDraft = useCallback((scope: any, content: any, messageId: any, expectedRaw: any, metadata: any = null) => {
    if (!validReplyDraftInput(actor, scope, content, messageId) || invalidReplyMetadata(metadata)) {
      setWriteError('The comment reply draft was not stored because its account, thread scope, message ID, or rich content is invalid.');
      return false;
    }
    const key = commentReplyDraftKey(actor, scope);
    const existingVolatile = volatileCommentReplyDraftsByActor.get(actor)?.get(key);
    if (existingVolatile?.acceptedMessageId) {
      setWriteError('A reply was already accepted while browser storage was unavailable. Reopen this thread after storage is available before starting another reply.');
      return false;
    }
    let previousRaw = existingVolatile ? existingVolatile.previousRaw : expectedRaw;
    let inheritedSource = initialRecoverySource(metadata, existingVolatile);
    const createRecord = () => ({ ...scope, version: COMMENT_REPLY_DRAFT_VERSION, actor, content,
      messageId, timestamp: new Date().toISOString(), ...(inheritedSource ? { recoverySource: inheritedSource } : {}) });
    const preserveRejectedDraft = () => {
      if (existingVolatile) {
        const copy = preserveCommentReplyDraftCopy(scope, content, messageId);
        setWriteError(copy
          ? 'The newer volatile reply was kept. This reply was stored as a separate page-only copy.'
          : 'The newer volatile reply was kept. This reply could not be copied because the page-only copy limit was reached. Keep it open or download it before leaving.');
        return false;
      }
      const record = createRecord();
      setVolatileReply(actor, key, { record, raw: JSON.stringify(record), previousRaw, conflict: true });
      protectVolatileDrafts();
      return false;
    };
    try {
      const existingRaw = readSessionStorage(key);
      const base = getUpsertPreviousRaw(existingVolatile, expectedRaw, existingRaw, setScanError);
      if (!base) return preserveRejectedDraft();
      previousRaw = base.previousRaw;
      if (existingRaw !== null) {
        const existing = checkExistingReplyDraft(actor, key, existingRaw, messageId, metadata, setScanError, setWriteError);
        if (!existing.ok) return preserveRejectedDraft();
        inheritedSource = existing.recoverySource || inheritedSource;
      }
      writeSessionStorage(key, JSON.stringify(createRecord()));
      deleteVolatileReply(actor, key);
      protectVolatileDrafts();
      refresh();
      return true;
    } catch {
      if (existingVolatile) return preserveRejectedDraft();
      const record = createRecord();
      setVolatileReply(actor, key, { record, raw: JSON.stringify(record), previousRaw });
      protectVolatileDrafts();
      setWriteError('A comment reply draft could not be stored in browser storage. It is available only in this tab and was not sent. It can be lost if you leave or reload.');
      refresh();
      return false;
    }
  }, [actor, preserveCommentReplyDraftCopy, refresh]);

  const saveCommentReplyDraft = upsertCommentReplyDraft;

  const clearCommentReplyDraft = useCallback((scope: any, expectedRaw: any, options: any = ({} as {acceptedMessageId?: string, acceptedContent?: any, discardVolatileOnly?: boolean, expectedMessageId?: string})) => {
    const { acceptedMessageId, acceptedContent, discardVolatileOnly = false, expectedMessageId } = options;
    if (!actor || !validCommentReplyDraftScope(scope)) {
      setWriteError('The comment reply draft could not be cleared because its account or thread scope is invalid.');
      return false;
    }
    if (acceptedMessageId && (!validCommentReplyDraftMessageId(acceptedMessageId)
        || !validCommentReplyContent(acceptedContent))) return false;
    const createContext = (): ReplyClearContext => {
      const key = commentReplyDraftKey(actor, scope);
      const volatile: any = volatileCommentReplyDraftsByActor.get(actor);
      return { actor, scope, key, expectedRaw, volatile, volatileRecord: volatile?.get(key), acceptedMessageId, acceptedContent,
        discardVolatileOnly, expectedMessageId, scan: setScanError, write: setWriteError, refresh };
    };
    try {
      const context = createContext();
      if (acceptedMessageId) return clearAcceptedReplyDraft(context);
      if (context.volatileRecord) return clearVolatileReplyDraft(context);
      return clearStoredReplyDraft(context);
    } catch {
      const context = createContext();
      if (acceptedMessageId) return recordAcceptedReplyOffline(context);
      setWriteError(context.volatileRecord
        ? 'The comment reply draft could not be discarded because browser storage is unavailable. It remains in this tab.'
        : 'The comment reply draft could not be cleared because browser storage is unavailable.');
      return false;
    }
  }, [actor, refresh]);

  const discardCommentReplyDraftRecord = useCallback((record: any) => {
    if (!actor || record?.actor !== actor || typeof record.key !== 'string') return false;
    const prefix = commentReplyDraftPrefix(actor);
    if (record.preservedCopy === true && typeof record.copyId === 'string') {
      return discardPreservedReplyCopy(actor, record, setScanError, refresh);
    }
    if (!record.key.startsWith(prefix) || typeof record.storageRaw !== 'string') return false;
    if (record.volatile && validCommentReplyDraftScope(storedCommentReplyDraftScope(record))) {
      return clearCommentReplyDraft(storedCommentReplyDraftScope(record), record.storageRaw,
        { discardVolatileOnly: true, expectedMessageId: record.messageId });
    }
    const scope = parseCommentReplyDraftKey(actor, record.key);
    if (scope) return clearCommentReplyDraft(scope, record.storageRaw);
    return discardOpaqueReplyRecord(actor, record, setScanError, setWriteError, refresh);
  }, [actor, clearCommentReplyDraft, refresh]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      if (!actor) { setDrafts([]); return; }
      try {
        const scan = scanEditorDrafts(actor);
        if (active) {
          setScanError(editorDraftScanWarnings(scan));
          setDrafts(scan.records.sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || '')));
        }
      } catch {
        if (active) {
          setScanError('Editor drafts could not be checked because browser storage is unavailable.');
          setDrafts([]);
        }
      }
    });
    return () => { active = false; };
  }, [actor, revision]);

  const discardVolatileDraft = useCallback((key: string) => {
    const current = volatileDraftsByActor.get(actor) || [];
    const target = current.find((draft: any) => draft.key === key);
    if (!target || target.actor !== actor) {
      setScanError('The editor draft belongs to a different account or is no longer available. It was left unchanged.');
      return false;
    }
    const next = current.filter((draft: any) => draft.key !== key);
    volatileDraftsByActor.set(actor, next);
    protectVolatileDrafts();
    setVolatileDrafts(next);
    return true;
  }, [actor]);

  const discardDraft = useCallback((key: any, expectedRaw: any) => {
    if (typeof key === 'string' && key.startsWith('volatile:')) return discardVolatileDraft(key);
    if (typeof key !== 'string' || !key.startsWith(actorPrefix(actor || ''))) return false;
    try {
      if (readSessionStorage(key) !== expectedRaw) {
        setScanError('The editor draft changed in browser storage. Reload the draft list before removing it.');
        refresh();
        return false;
      }
      if (namesOtherActor(parseJsonOr(expectedRaw || 'null', null), actor)) {
        setScanError('The editor draft names a different account. It was left unchanged.');
        refresh();
        return false;
      }
      if (!removeSessionStorage(key)) throw new Error('Editor draft storage is unavailable.');
      refresh();
      return true;
    } catch {
      setScanError('The editor draft could not be removed from browser storage.');
      return false;
    }
  }, [actor, discardVolatileDraft, refresh]);

  const acknowledgeStorageError = useCallback(() => {
    setWriteError('');
    setScanError('');
  }, []);

  const storageError = writeError || scanError;
  const value = useMemo(() => ({
    actor, saveDraft, drafts: [...drafts, ...volatileDrafts.filter((draft: any) => draft.actor === actor)],
    discardDraft, listCommentReplyDrafts, listAllCommentReplyDrafts, discardCommentReplyDraftRecord,
    hasUnresolvedCommentReplyDraft, preserveCommentReplyDraftCopy, updateCommentReplyDraftCopy, clearCommentReplyDraftCopy, saveCommentReplyDraft, upsertCommentReplyDraft,
    clearCommentReplyDraft, canReadCommentReplyDraftStorage, getCommentReplyDraftInventory,
    storageError, acknowledgeStorageError, revision
  }), [actor, saveDraft, drafts, volatileDrafts, discardDraft, listCommentReplyDrafts,
    listAllCommentReplyDrafts, discardCommentReplyDraftRecord,
    hasUnresolvedCommentReplyDraft, preserveCommentReplyDraftCopy, updateCommentReplyDraftCopy, clearCommentReplyDraftCopy, saveCommentReplyDraft, upsertCommentReplyDraft, clearCommentReplyDraft, storageError,
    canReadCommentReplyDraftStorage, getCommentReplyDraftInventory, acknowledgeStorageError, revision]);
  return <EditorDraftRecoveryContext.Provider value={value}>{children}</EditorDraftRecoveryContext.Provider>;
}

