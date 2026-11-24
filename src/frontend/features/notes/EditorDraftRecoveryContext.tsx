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

const validRecord = (value: any) => value && typeof value === 'object'
  && value.version === VERSION && typeof value.actor === 'string'
  && typeof value.boardScope === 'string' && typeof value.itemId === 'string'
  && typeof value.draftId === 'string'
  && (value.containerId === null || typeof value.containerId === 'string')
  && typeof value.timestamp === 'string' && typeof value.domText === 'string'
  && value.baseContent && typeof value.baseContent === 'object'
  && typeof value.sourceSignature === 'string'
  && (value.editorKind === undefined
    || (value.editorKind === 'todo' && typeof value.taskId === 'string' && value.taskId.length > 0
      && value.rowId === undefined && value.columnId === undefined)
    || (value.editorKind === 'table' && typeof value.rowId === 'string' && value.rowId.length > 0
      && typeof value.columnId === 'string' && value.columnId.length > 0 && value.taskId === undefined));

const actorPrefix = (actor: any) => actorStoragePrefix(STORAGE_PREFIX, actor);
const recordKey = ({ actor, boardScope, containerId = null, itemId, draftId }: any) => `${actorPrefix(actor)}${encodeURIComponent(JSON.stringify([boardScope, containerId, itemId, draftId]))}`;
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
      return false;
    }
    try {
      let saved = false;
      for (let attempt = 0; attempt < 8 && !saved; attempt += 1) {
        const draftId = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${attempt}`;
        const stored = { ...record, version: VERSION, actor, draftId, timestamp: new Date().toISOString() };
        if (!validRecord(stored)) throw new Error('Invalid draft record.');
        const key = recordKey(stored);
        if (readSessionStorage(key) !== null) continue;
        writeSessionStorage(key, JSON.stringify(stored));
        saved = true;
      }
      if (!saved) throw new Error('Could not allocate a unique editor draft key.');
      refresh();
      return true;
    } catch {
      const stored = { ...record, version: VERSION, actor, draftId: globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`, timestamp: new Date().toISOString() };
      const next = [...(volatileDraftsByActor.get(actor) || []), { ...stored, key: `volatile:${stored.draftId}`, raw: null, volatile: true }];
      volatileDraftsByActor.set(actor, next);
      protectVolatileDrafts();
      setVolatileDrafts(next);
      setWriteError('A composing editor draft could not be stored in this tab. It was not sent to the server.');
      refresh();
      return false;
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
        if (raw === null) {
          volatileCommentReplyDraftsByActor.get(actor)?.delete(key);
          if (volatileCommentReplyDraftsByActor.get(actor)?.size === 0) volatileCommentReplyDraftsByActor.delete(actor);
          protectVolatileDrafts();
          return [];
        }
        let current;
        try { current = JSON.parse(raw); }
        catch {
          volatileCommentReplyDraftsByActor.get(actor)?.delete(key);
          if (volatileCommentReplyDraftsByActor.get(actor)?.size === 0) volatileCommentReplyDraftsByActor.delete(actor);
          protectVolatileDrafts();
          setScanError('The comment reply draft in browser storage is invalid. It was left unchanged.');
          return [{ ...scope, invalid: true, storageRaw: raw }];
        }
        if (current && typeof current === 'object' && typeof current.actor === 'string' && current.actor !== actor) {
          setScanError('A reply draft record has a different account identity. It was hidden and left unchanged.');
          return [{ ...scope, actor, invalid: true, foreignActor: true }];
        }
        if (!validStoredCommentReplyDraft(current) || current.actor !== actor
            || commentReplyDraftKey(current.actor, current) !== key) {
          volatileCommentReplyDraftsByActor.get(actor)?.delete(key);
          if (volatileCommentReplyDraftsByActor.get(actor)?.size === 0) volatileCommentReplyDraftsByActor.delete(actor);
          protectVolatileDrafts();
          setScanError('The comment reply draft in browser storage is invalid. It was left unchanged.');
          return [{ ...scope, invalid: true, storageRaw: raw }];
        }
        if (raw === volatile.acceptedExpectedRaw && current.messageId === volatile.acceptedMessageId
            && JSON.stringify(current.content) === JSON.stringify(volatile.acceptedContent)) {
          removeSessionStorage(key);
          volatileCommentReplyDraftsByActor.get(actor)?.delete(key);
          if (volatileCommentReplyDraftsByActor.get(actor)?.size === 0) volatileCommentReplyDraftsByActor.delete(actor);
          protectVolatileDrafts();
          return [];
        }
        volatileCommentReplyDraftsByActor.get(actor)?.delete(key);
        if (volatileCommentReplyDraftsByActor.get(actor)?.size === 0) volatileCommentReplyDraftsByActor.delete(actor);
        protectVolatileDrafts();
        volatile = null;
      }
      if (volatile) {
        if (raw === volatile.previousRaw || raw === volatile.raw) {
          let persistedBaseline = null;
          let foreignPersistedBaseline = false;
          if (raw !== null && raw === volatile.previousRaw) {
            let baseline;
            try { baseline = JSON.parse(raw); } catch { baseline = null; }
            if (baseline && typeof baseline === 'object' && typeof baseline.actor === 'string'
                && baseline.actor !== actor) {
              foreignPersistedBaseline = true;
            } else if (validStoredCommentReplyDraft(baseline) && baseline.actor === actor
                && commentReplyDraftKey(baseline.actor, baseline) === key) {
              persistedBaseline = { content: baseline.content, messageId: baseline.messageId, timestamp: baseline.timestamp };
            }
          }
          return [{ ...volatile.record, storageRaw: volatile.raw, volatile: true,
            ...(raw !== null && raw === volatile.previousRaw ? { hasPersistedBaseline: true } : {}),
            ...(persistedBaseline ? { persistedBaseline } : {}),
            ...(foreignPersistedBaseline ? { foreignPersistedBaseline: true } : {}),
            ...(volatile.conflict ? { conflict: true } : {}) }];
        }
        setScanError('The comment reply draft changed in browser storage while a newer tab copy was active. The tab copy is available to recover, and the stored value was left unchanged.');
        return [{ ...volatile.record, storageRaw: volatile.raw, persistedRaw: raw, volatile: true, conflict: true }];
      }
      if (raw === null) {
        return [];
      }
      let value;
      try { value = JSON.parse(raw); }
      catch {
        setScanError('The comment reply draft in browser storage is invalid. It was left unchanged.');
        return [{ ...scope, invalid: true, storageRaw: raw }];
      }
      if (value && typeof value === 'object' && typeof value.actor === 'string' && value.actor !== actor) {
        setScanError('A reply draft record has a different account identity. It was hidden and left unchanged.');
        return [{ ...scope, actor, invalid: true, foreignActor: true }];
      }
      if (!validStoredCommentReplyDraft(value) || value.actor !== actor
        || commentReplyDraftKey(value.actor, value) !== commentReplyDraftKey(actor, scope)) {
        setScanError('The comment reply draft in browser storage is invalid. It was left unchanged.');
        return [{ ...scope, invalid: true, storageRaw: raw }];
      }
      return [{ ...value, storageRaw: raw }];
    } catch {
      setScanError('Comment reply drafts could not be read because browser storage is unavailable.');
      const volatile = volatileCommentReplyDraftsByActor.get(actor)?.get(commentReplyDraftKey(actor, scope));
      if (volatile?.acceptedMessageId) return [{ ...scope, accepted: true, messageId: volatile.acceptedMessageId, volatile: true }];
      return volatile ? [{ ...volatile.record, storageRaw: volatile.raw, volatile: true }]
        : [{ ...scope, unavailable: true }];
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
    const scopes = new Map<any, any>();
    let complete = true;
    const addScope = (scope: any) => {
      if (!validCommentReplyDraftScope(scope)) {
        complete = false;
        return;
      }
      const key = commentReplyDraftKey(actor, scope);
      scopes.set(key, scope);
    };
    try {
      const storage = globalThis.sessionStorage;
      if (!storage) return { complete: false, scopes: [] };
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
        const keyScope = parseCommentReplyDraftKey(actor, key);
        if (!keyScope) {
          complete = false;
          continue;
        }
        addScope(keyScope);
        const raw = storage.getItem(key);
        if (raw === null) {
          complete = false;
          continue;
        }
        let record;
        try { record = JSON.parse(raw); } catch { record = null; }
        if (!validStoredCommentReplyDraft(record) || record.actor !== actor
            || commentReplyDraftKey(record.actor, record) !== key) {
          complete = false;
          if (validStoredCommentReplyDraft(record) && record.actor === actor) addScope(record);
        }
      }
      for (const [key, entry] of volatileCommentReplyDraftsByActor.get(actor) || []) {
        const keyScope = parseCommentReplyDraftKey(actor, key);
        if (!keyScope) {
          complete = false;
          continue;
        }
        addScope(keyScope);
        if (entry?.record && validStoredCommentReplyDraft(entry.record) && entry.record.actor === actor) {
          addScope(entry.record);
          if (commentReplyDraftKey(entry.record.actor, entry.record) !== key) complete = false;
        } else if (!entry?.acceptedMessageId) complete = false;
      }
      for (const entry of volatileCommentReplyConflictCopiesByActor.get(actor)?.values() || []) {
        if (entry?.record && validStoredCommentReplyDraft(entry.record) && entry.record.actor === actor) addScope(entry.record);
        else complete = false;
      }
    } catch {
      complete = false;
    }
    return { complete, scopes: [...scopes.values()] };
  }, [actor]);

  const listAllCommentReplyDrafts = useCallback(() => {
    if (!actor) return { complete: false, records: [] };
    const inventory = getCommentReplyDraftInventory();
    const records: any[] = [];
    const seen = new Set<any>();
    const prefix = commentReplyDraftPrefix(actor);
    let complete = inventory.complete === true;
    const addScope = (scope: any) => {
      if (!validCommentReplyDraftScope(scope)) {
        complete = false;
        return;
      }
      const key = commentReplyDraftKey(actor, scope);
      if (seen.has(key)) return;
      seen.add(key);
      const found = listCommentReplyDrafts(scope);
      for (const record of found) {
        if (record.accepted) continue;
        records.push(record.foreignActor
          ? { actor, invalid: true, foreignActor: true }
          : { ...record, actor, key });
      }
    };

    for (const scope of inventory.scopes || []) addScope(scope);
    // Preserve opaque records only when they do not assert another actor.
    // A malformed key must not be interpreted as a valid draft scope.
    try {
      const storage = globalThis.sessionStorage;
      if (!storage) return { complete: false, records };
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (typeof key !== 'string' || !key.startsWith(prefix) || seen.has(key)) continue;
        const raw = storage.getItem(key);
        let value;
        try { value = JSON.parse(raw || 'null'); } catch { value = null; }
        const foreignActor = value && typeof value === 'object'
          && typeof value.actor === 'string' && value.actor !== actor;
        records.push(foreignActor
          ? { actor, invalid: true, foreignActor: true }
          : { actor, key, invalid: true, storageRaw: raw, persisted: true });
        complete = false;
      }
    } catch {
      complete = false;
    }
    for (const [key, entry] of volatileCommentReplyDraftsByActor.get(actor) || []) {
      if (seen.has(key)) continue;
      const scope = parseCommentReplyDraftKey(actor, key);
      if (scope) addScope(scope);
      else {
        complete = false;
        if (entry?.record?.actor === actor) {
          records.push({ ...entry.record, key, storageRaw: entry.raw, volatile: true, invalid: true });
        }
      }
    }
    for (const [copyId, entry] of volatileCommentReplyConflictCopiesByActor.get(actor) || []) {
      if (!validStoredCommentReplyDraft(entry?.record) || entry.record.actor !== actor) {
        complete = false;
        continue;
      }
      const key = commentReplyDraftKey(actor, entry.record);
      records.push({ ...entry.record, key: `${key}::page-copy:${copyId}`, storageRaw: entry.raw,
        volatile: true, conflict: true, preservedCopy: true, copyId });
    }
    return { complete, records };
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
    if (!actor || !validCommentReplyDraftScope(scope) || !validCommentReplyContent(content)
      || !validCommentReplyDraftMessageId(messageId)
      || (metadata !== null && (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)
        || Object.keys(metadata).some(key => key !== 'recoverySource')
        || metadata.recoverySource !== undefined && !validCommentReplyDraftOrigin(metadata.recoverySource)))) {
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
    let inheritedSource = metadata?.recoverySource || existingVolatile?.record?.recoverySource;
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
      const raw = JSON.stringify(record);
      const records = volatileCommentReplyDraftsByActor.get(actor) || new Map<any, any>();
      records.set(key, { record, raw, previousRaw, conflict: true });
      volatileCommentReplyDraftsByActor.set(actor, records);
      protectVolatileDrafts();
      return false;
    };
    try {
      const existingRaw = readSessionStorage(key);
      if (existingVolatile) {
        if (expectedRaw !== undefined && expectedRaw !== existingVolatile.raw) {
          setScanError('The comment reply draft changed in this tab. Reload it before updating.');
          return preserveRejectedDraft();
        }
        if (existingRaw !== existingVolatile.previousRaw && existingRaw !== existingVolatile.raw) {
          return preserveRejectedDraft();
        }
        previousRaw = existingVolatile.previousRaw;
      } else {
        if (expectedRaw !== undefined && existingRaw !== expectedRaw) {
          setScanError('The saved comment reply changed in browser storage. Reload it before updating.');
          return preserveRejectedDraft();
        }
        previousRaw = existingRaw;
      }
      if (existingRaw !== null) {
        let existing;
        try { existing = JSON.parse(existingRaw); }
        catch {
          setScanError('The comment reply draft in browser storage is invalid. It was left unchanged.');
          return preserveRejectedDraft();
        }
        if (!validStoredCommentReplyDraft(existing) || existing.actor !== actor
            || commentReplyDraftKey(existing.actor, existing) !== key) {
          setScanError('The comment reply draft in browser storage is invalid. It was left unchanged.');
          return preserveRejectedDraft();
        }
        if (existing.messageId !== messageId) {
          setWriteError('A different unsent reply is already saved for this thread. Resume or discard it before starting another reply.');
          return preserveRejectedDraft();
        }
        if (metadata?.recoverySource && existing.recoverySource
            && !sameCommentDraftOrigin(existing.recoverySource, metadata.recoverySource)) {
          setWriteError('A reply from a different recovery archive is already saved for this thread. It was left unchanged.');
          return preserveRejectedDraft();
        }
        inheritedSource = existing.recoverySource || inheritedSource;
      }
      const record = createRecord();
      const raw = JSON.stringify(record);
      writeSessionStorage(key, raw);
      const volatile = volatileCommentReplyDraftsByActor.get(actor);
      volatile?.delete(key);
      if (volatile?.size === 0) volatileCommentReplyDraftsByActor.delete(actor);
      protectVolatileDrafts();
      refresh();
      return true;
    } catch {
      if (existingVolatile) return preserveRejectedDraft();
      const record = createRecord();
      const raw = JSON.stringify(record);
      const records = volatileCommentReplyDraftsByActor.get(actor) || new Map<any, any>();
      records.set(key, { record, raw, previousRaw });
      volatileCommentReplyDraftsByActor.set(actor, records);
      protectVolatileDrafts();
      setWriteError('A comment reply draft could not be stored in browser storage. It is available only in this tab and was not sent. It can be lost if you leave or reload.');
      refresh();
      return false;
    }
  }, [actor, preserveCommentReplyDraftCopy, refresh]);

  const saveCommentReplyDraft = upsertCommentReplyDraft;

  const clearCommentReplyDraft = useCallback((scope: any, expectedRaw: any, { acceptedMessageId, acceptedContent, discardVolatileOnly = false, expectedMessageId }: any = ({} as {acceptedMessageId?: string, acceptedContent?: any, discardVolatileOnly?: boolean, expectedMessageId?: string})) => {
    if (!actor || !validCommentReplyDraftScope(scope)) {
      setWriteError('The comment reply draft could not be cleared because its account or thread scope is invalid.');
      return false;
    }
    if (acceptedMessageId && (!validCommentReplyDraftMessageId(acceptedMessageId)
        || !validCommentReplyContent(acceptedContent))) return false;
    try {
      const key = commentReplyDraftKey(actor, scope);
      const volatile: any = volatileCommentReplyDraftsByActor.get(actor);
      const volatileRecord = volatile?.get(key);
      if (acceptedMessageId) {
        const exactContent = (entry: any) => validStoredCommentReplyDraft(entry)
          && entry.actor === actor && commentReplyDraftKey(entry.actor, entry) === key
          && entry.messageId === acceptedMessageId
          && JSON.stringify(entry.content) === JSON.stringify(acceptedContent);
        if (expectedRaw === undefined) {
          setScanError('The reply was sent, but its exact saved draft version could not be confirmed. The saved value was left unchanged.');
          return false;
        }
        if (volatileRecord && (volatileRecord.raw !== expectedRaw || !exactContent(volatileRecord.record))) {
          setScanError('The reply was sent, but its tab copy changed before cleanup. The newer copy was left unchanged.');
          return false;
        }
        const currentRaw = readSessionStorage(key);
        if (currentRaw === expectedRaw && currentRaw !== null) {
          let current;
          try { current = JSON.parse(currentRaw); } catch { current = null; }
          if (!exactContent(current)) {
            setScanError('The reply was sent, but its saved content changed before cleanup. The saved value was left unchanged.');
            return false;
          }
          removeSessionStorage(key);
        } else if (currentRaw !== expectedRaw) {
          if (currentRaw !== null) {
            let current;
            try { current = JSON.parse(currentRaw); } catch { current = null; }
            if (current && typeof current === 'object' && typeof current.actor === 'string' && current.actor !== actor) {
              setScanError('The reply was sent, but the saved value has a different account identity. It was left unchanged.');
              return false;
            }
          }
          if (volatileRecord) {
            volatile.delete(key);
            if (volatile.size === 0) volatileCommentReplyDraftsByActor.delete(actor);
          }
          setScanError('The reply was sent, but its saved draft changed before cleanup. The saved value was left unchanged.');
          protectVolatileDrafts();
          refresh();
          return false;
        }
        if (volatileRecord) {
          volatile.delete(key);
          if (volatile.size === 0) volatileCommentReplyDraftsByActor.delete(actor);
        }
        protectVolatileDrafts();
        refresh();
        return true;
      }
      if (volatileRecord) {
        if (expectedRaw !== undefined && volatileRecord.raw !== expectedRaw) {
          setScanError('The comment reply draft changed in this tab. Reload the draft before clearing it.');
          return false;
        }
        if (discardVolatileOnly) {
          if (!expectedRaw || expectedMessageId !== volatileRecord.record.messageId || volatileRecord.acceptedMessageId) {
            setScanError('The tab reply could not be discarded because its identity changed. Reload the draft before clearing it.');
            return false;
          }
          volatile.delete(key);
          if (volatile.size === 0) volatileCommentReplyDraftsByActor.delete(actor);
          protectVolatileDrafts();
          refresh();
          return true;
        }
        let currentRaw;
        try { currentRaw = readSessionStorage(key); }
        catch {
          setWriteError('The comment reply draft could not be discarded because browser storage is unavailable. It remains in this tab.');
          return false;
        }
        if (currentRaw !== null) {
          let currentRecord;
          try { currentRecord = JSON.parse(currentRaw); } catch { currentRecord = null; }
          if (currentRecord && typeof currentRecord === 'object'
              && typeof currentRecord.actor === 'string' && currentRecord.actor !== actor) {
            setScanError('A reply draft record has a different account identity. It was left unchanged.');
            return false;
          }
        }
        if (currentRaw !== volatileRecord.previousRaw && currentRaw !== null) {
          setScanError('The saved comment reply changed while a newer tab copy was active. Both copies were left unchanged.');
          return false;
        }
        if (currentRaw !== null) removeSessionStorage(key);
        volatile.delete(key);
        if (volatile.size === 0) volatileCommentReplyDraftsByActor.delete(actor);
        protectVolatileDrafts();
        refresh();
        return true;
      }
      if (discardVolatileOnly) return false;
      const rawBeforeClear = readSessionStorage(key);
      if (rawBeforeClear !== null) {
        let currentRecord;
        try { currentRecord = JSON.parse(rawBeforeClear); } catch { currentRecord = null; }
        if (currentRecord && typeof currentRecord === 'object'
            && typeof currentRecord.actor === 'string' && currentRecord.actor !== actor) {
          setScanError('A reply draft record has a different account identity. It was left unchanged.');
          return false;
        }
      }
      if (expectedRaw !== undefined) {
        const currentRaw = readSessionStorage(key);
        if (currentRaw !== expectedRaw) {
          setScanError('The comment reply draft changed in browser storage. Reload the draft before clearing it.');
          return false;
        }
      }
      removeSessionStorage(key);
      refresh();
      return true;
    } catch {
      const key = commentReplyDraftKey(actor, scope);
      const volatile: any = volatileCommentReplyDraftsByActor.get(actor);
      const volatileRecord = volatile?.get(key);
      if (acceptedMessageId) {
        if (volatileRecord) {
          if (volatileRecord.raw !== expectedRaw || !validStoredCommentReplyDraft(volatileRecord.record)
              || volatileRecord.record.messageId !== acceptedMessageId
              || JSON.stringify(volatileRecord.record.content) !== JSON.stringify(acceptedContent)) {
            setScanError('The reply was sent, but its tab copy changed before cleanup. The newer copy was left unchanged.');
            return false;
          }
          volatileRecord.acceptedMessageId = acceptedMessageId;
          volatileRecord.acceptedExpectedRaw = expectedRaw ?? null;
          volatileRecord.acceptedContent = acceptedContent;
          volatile.set(key, volatileRecord);
        } else {
          const records = volatileCommentReplyDraftsByActor.get(actor) || new Map<any, any>();
          records.set(key, {
            record: { ...scope, version: COMMENT_REPLY_DRAFT_VERSION, actor,
              content: acceptedContent, messageId: acceptedMessageId, timestamp: new Date().toISOString() },
            raw: '', previousRaw: expectedRaw, acceptedMessageId,
            acceptedExpectedRaw: expectedRaw ?? null, acceptedContent
          });
          volatileCommentReplyDraftsByActor.set(actor, records);
        }
        protectVolatileDrafts();
        setScanError('The reply was sent, but browser storage could not be checked. Its exact saved version will be reconciled when storage is available.');
        return false;
      }
      setWriteError(volatileRecord
        ? 'The comment reply draft could not be discarded because browser storage is unavailable. It remains in this tab.'
        : 'The comment reply draft could not be cleared because browser storage is unavailable.');
      return false;
    }
  }, [actor, refresh]);

  const discardCommentReplyDraftRecord = useCallback((record: any) => {
    if (!actor || record?.actor !== actor || typeof record.key !== 'string') return false;
    const prefix = commentReplyDraftPrefix(actor);
    if (record.preservedCopy === true && typeof record.copyId === 'string') {
      const copies: any = volatileCommentReplyConflictCopiesByActor.get(actor);
      const current = copies?.get(record.copyId);
      if (!current || current.raw !== record.storageRaw || current.record.actor !== actor
          || commentReplyDraftKey(actor, current.record) !== commentReplyDraftKey(actor, record)) {
        setScanError('The saved tab reply copy changed. It was left unchanged. Reload the draft list before discarding it.');
        return false;
      }
      copies.delete(record.copyId);
      if (copies.size === 0) volatileCommentReplyConflictCopiesByActor.delete(actor);
      protectVolatileDrafts();
      refresh();
      return true;
    }
    if (!record.key.startsWith(prefix) || typeof record.storageRaw !== 'string') return false;
    if (record.volatile && validCommentReplyDraftScope(storedCommentReplyDraftScope(record))) {
      return clearCommentReplyDraft(storedCommentReplyDraftScope(record), record.storageRaw,
        { discardVolatileOnly: true, expectedMessageId: record.messageId });
    }
    const scope = parseCommentReplyDraftKey(actor, record.key);
    if (scope) return clearCommentReplyDraft(scope, record.storageRaw);
    try {
      let rawRecord;
      try { rawRecord = JSON.parse(record.storageRaw); } catch { rawRecord = null; }
      if (rawRecord && typeof rawRecord === 'object' && typeof rawRecord.actor === 'string'
          && rawRecord.actor !== actor) {
        setScanError('A reply draft record has a different account identity. It was left unchanged.');
        return false;
      }
      if (readSessionStorage(record.key) !== record.storageRaw) {
        setScanError('The comment reply draft changed in browser storage. Reload the draft list before discarding it.');
        return false;
      }
      removeSessionStorage(record.key);
      refresh();
      return true;
    } catch {
      setWriteError('The comment reply draft could not be discarded because browser storage is unavailable.');
      return false;
    }
  }, [actor, clearCommentReplyDraft, refresh]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      if (!actor) { setDrafts([]); return; }
      const prefix = actorPrefix(actor);
      const records: any[] = [];
      let malformedFound = false;
      let otherActorFound = false;
      try {
        for (let index = 0; index < sessionStorage.length; index += 1) {
          const key = sessionStorage.key(index);
          if (!key?.startsWith(prefix)) continue;
          const raw = readSessionStorage(key);
          let value;
          try { value = JSON.parse(raw || 'null'); } catch { value = null; }
          if (value && typeof value === 'object' && typeof value.actor === 'string' && value.actor !== actor) {
            otherActorFound = true;
          } else if (validRecord(value) && value.actor === actor && recordKey(value) === key) {
            records.push({ ...value, key, raw });
          }
          else if (validRecord(value) && value.actor === actor) {
            malformedFound = true;
            records.push({ key, raw, actor, invalid: true, draftId: key.slice(prefix.length) });
          } else if (value == null || !validRecord(value)) {
            malformedFound = true;
            records.push({ key, raw, actor, invalid: true, draftId: key.slice(prefix.length) });
          } else otherActorFound = true;
        }
        if (active) {
          const warnings: any[] = [];
          if (malformedFound) warnings.push('Some local editor draft records are invalid. Download or discard them explicitly; they were not changed.');
          if (otherActorFound) warnings.push('A draft record under this account key names a different account. It was hidden and left unchanged.');
          setScanError(warnings.join(' '));
          setDrafts(records.sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || '')));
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

  const discardDraft = useCallback((key: any, expectedRaw: any) => {
    if (typeof key === 'string' && key.startsWith('volatile:')) {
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
    }
    if (typeof key !== 'string' || !key.startsWith(actorPrefix(actor || ''))) return false;
    try {
      if (readSessionStorage(key) !== expectedRaw) {
        setScanError('The editor draft changed in browser storage. Reload the draft list before removing it.');
        refresh();
        return false;
      }
      let value;
      try { value = JSON.parse(expectedRaw || 'null'); } catch { value = null; }
      if (value && typeof value === 'object' && typeof value.actor === 'string' && value.actor !== actor) {
        setScanError('The editor draft names a different account. It was left unchanged.');
        refresh();
        return false;
      }
      removeSessionStorage(key);
      refresh();
      return true;
    } catch {
      setScanError('The editor draft could not be removed from browser storage.');
      return false;
    }
  }, [actor, refresh]);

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

