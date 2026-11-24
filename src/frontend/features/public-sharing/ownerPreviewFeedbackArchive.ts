import { normalizeOwnerPreviewReactionTarget, parseOwnerPreviewFeedbackRaw } from './ownerPreviewFeedback';
import { parseOwnerPreviewEditRaw } from './ownerPreviewEditRecovery';
import { normalizeOwnerPreviewCommentTarget } from './ownerPreviewCommentTarget';

const DATABASE_NAME = 'milaboard-owner-preview-feedback-archive';
const DATABASE_VERSION = 1;
const STORE_NAME = 'feedback';
const COORDINATION_RECORD_TYPE = 'coordination';
const COORDINATION_VERSION = 2;
const ARCHIVE_RECORD_VERSION = 2;
const COORDINATION_ID_MARKER = 'owner-preview-coordination';
const KIND_SET = new Set<any>(['comment', 'draw', 'reply', 'reaction', 'edit']);
const MAX_ARCHIVE_RECORD_BYTES = 4 * 1024 * 1024;
const generationBySlot = new Map<any, any>();
const operationById = new Map<any, any>();
const failedMirrorKeys = new Set<any>();
const latestLeaseById = new Map<any, any>();
let databasePromise: any = null;
let runtimeId: any;

export const OWNER_PREVIEW_FEEDBACK_ARCHIVE_STATUS_EVENT = 'milaboard-owner-preview-feedback-archive-status';
export const OWNER_PREVIEW_FEEDBACK_ARCHIVE_CHANGE_EVENT = 'milaboard:owner-preview-feedback-archive-change';
export const OWNER_PREVIEW_COORDINATION_CHANGE_EVENT = 'milaboard:owner-preview-coordination-change';

let coordinationBroadcastChannel: any = null;
let coordinationSubscribers = 0;
export const subscribeOwnerPreviewCoordination: any = (listener: any) => {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {};
  window.addEventListener(OWNER_PREVIEW_COORDINATION_CHANGE_EVENT, listener);
  coordinationSubscribers += 1;
  if (!coordinationBroadcastChannel && typeof globalThis.BroadcastChannel === 'function') {
    try {
      coordinationBroadcastChannel = new BroadcastChannel(OWNER_PREVIEW_COORDINATION_CHANGE_EVENT);
      coordinationBroadcastChannel.onmessage = (event: any) => {
        window.dispatchEvent(new CustomEvent(OWNER_PREVIEW_COORDINATION_CHANGE_EVENT, { detail: event.data }));
      };
    } catch { coordinationBroadcastChannel = null; }
  }
  return () => {
    window.removeEventListener(OWNER_PREVIEW_COORDINATION_CHANGE_EVENT, listener);
    coordinationSubscribers = Math.max(0, coordinationSubscribers - 1);
    if (!coordinationSubscribers && coordinationBroadcastChannel) {
      coordinationBroadcastChannel.close();
      coordinationBroadcastChannel = null;
    }
  };
};

const hasId = (value: any) => typeof value === 'string' && value.length > 0 && value.length <= 128;
const isSnapshotSequence = (value: any) => Number.isSafeInteger(value) && value > 0;
const isIntentId = (value: any) => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const isPlanFingerprint = (value: any) => typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value);
const withinArchiveLimit = (value: any) => typeof value === 'string'
  && new TextEncoder().encode(value).byteLength <= MAX_ARCHIVE_RECORD_BYTES;
const isScopedKind = (kind: any) => kind === 'reply' || kind === 'reaction';
const slotKey = (rootId: any, boardId: any, kind: any, scopeId: any, threadId: any, messageId: any) => kind === 'edit'
  ? JSON.stringify([rootId, boardId, kind, scopeId, threadId, messageId])
  : JSON.stringify([rootId, boardId, kind, scopeId]);
const sameFeedbackSlot = (left: any, right: any) => left.actorId === right.actorId
  && left.rootId === right.rootId && left.boardId === right.boardId && left.kind === right.kind
  && JSON.stringify(left.scopeId ?? null) === JSON.stringify(right.scopeId ?? null)
  && (left.kind !== 'edit' || left.threadId === right.threadId && left.messageId === right.messageId);
const recordId = (actorId: any, currentRuntimeId: any, slot: any) => JSON.stringify([actorId, currentRuntimeId, slot]);
const mirrorFailureKey = (input: any) => JSON.stringify([input.actorId, getOwnerPreviewFeedbackArchiveRuntimeId(),
  slotKey(input.rootId, input.boardId, input.kind, input.scopeId ?? null, input.threadId, input.messageId)]);
const dispatchArchiveStatus = (input: any, phase: any, message = '') => {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  const { actorId, rootId, boardId, kind, scopeId = null, threadId = null, messageId = null } = input;
  window.dispatchEvent(new CustomEvent(OWNER_PREVIEW_FEEDBACK_ARCHIVE_STATUS_EVENT, {
    detail: { actorId, rootId, boardId, kind, scopeId, threadId, messageId, phase, message }
  }));
};
const dispatchArchiveChange = (actorId: any) => {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent(OWNER_PREVIEW_FEEDBACK_ARCHIVE_CHANGE_EVENT, { detail: { actorId } }));
};
const dispatchCoordinationChange = (actorId: any) => {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent(OWNER_PREVIEW_COORDINATION_CHANGE_EVENT, { detail: { actorId } }));
  try {
    if (typeof globalThis.BroadcastChannel === 'function') {
      const channel = new BroadcastChannel(OWNER_PREVIEW_COORDINATION_CHANGE_EVENT);
      channel.postMessage({ actorId });
      channel.close();
    }
  } catch { /* The durable IndexedDB check remains authoritative. */ }
};
const markMirrorFailed = (input: any, error: any) => {
  failedMirrorKeys.add(mirrorFailureKey(input));
  dispatchArchiveStatus(input, 'failed', error?.message || 'Shared recovery storage is unavailable.');
};
const clearMirrorFailure = (input: any) => {
  failedMirrorKeys.delete(mirrorFailureKey(input));
  dispatchArchiveStatus(input, 'saved');
};
export const hasOwnerPreviewFeedbackArchiveFailure = (input: any) => failedMirrorKeys.has(mirrorFailureKey(input));
const enqueueForRecord = (id: any, operation: any) => {
  const previous = operationById.get(id) || Promise.resolve();
  const current = previous.catch(() => {}).then(operation);
  operationById.set(id, current);
  current.finally(() => {
    if (operationById.get(id) === current) operationById.delete(id);
  }).catch(() => {});
  return current;
};
const archiveKeyActor = (record: any) => {
  try {
    const identity = JSON.parse(record?.id);
    return Array.isArray(identity) && identity.length === 3 && typeof identity[0] === 'string'
      ? identity[0] : null;
  } catch { return null; }
};

const createRuntimeId = () => {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  if (typeof globalThis.crypto?.getRandomValues !== 'function') throw new Error('Secure browser storage is unavailable.');
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
};

export const getOwnerPreviewFeedbackArchiveRuntimeId: any = () => {
  runtimeId ||= createRuntimeId();
  return runtimeId;
};

const openDatabase: any = () => {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('IndexedDB is unavailable.'));
      return;
    }
    let request;
    let blocked = false;
    try { request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION); }
    catch (error: any) { reject(error); return; }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('actorId', 'actorId', { unique: false });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      if (blocked) { database.close(); return; }
      database.onversionchange = () => { databasePromise = null; database.close(); };
      database.onclose = () => { databasePromise = null; };
      resolve(database);
    };
    request.onerror = () => reject(request.error || new Error('Preview feedback archive could not be opened.'));
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Preview feedback archive upgrade is blocked by another page.'));
    };
  }).catch(error => {
    databasePromise = null;
    throw error;
  });
  return databasePromise;
};

const transactionResult: any = (transaction: any, request: any, onSuccess: any) => new Promise((resolve, reject) => {
  let value: any;
  transaction.oncomplete = () => resolve(value);
  transaction.onabort = () => reject(transaction.error || new Error('Preview feedback archive transaction was aborted.'));
  transaction.onerror = () => reject(transaction.error || new Error('Preview feedback archive transaction failed.'));
  request.onsuccess = () => {
    try { value = onSuccess(request.result); }
    catch (error: any) {
      try { transaction.abort(); }
      catch { reject(error); return; }
      reject(error);
    }
  };
  request.onerror = () => reject(request.error || new Error('Preview feedback archive request failed.'));
});

const validInput = ({ actorId, rootId, boardId, kind, scopeId, threadId, messageId, raw }: any) => {
  if (!hasId(actorId) || !hasId(rootId) || !hasId(boardId) || !KIND_SET.has(kind)
      || !withinArchiveLimit(raw)) return false;
  if (kind === 'edit') {
    if (!hasId(threadId) || !hasId(messageId)
        || scopeId !== null && scopeId !== undefined && !normalizeOwnerPreviewCommentTarget(scopeId)) return false;
    return !parseOwnerPreviewEditRaw(raw, actorId, rootId, boardId, threadId, messageId, scopeId || null).invalid;
  }
  if (isScopedKind(kind) ? scopeId === null || scopeId === undefined : scopeId !== null && scopeId !== undefined) return false;
  return !parseOwnerPreviewFeedbackRaw(raw, actorId, rootId, boardId, kind, scopeId).invalid;
};

const inspectStoredRecord = (record: any) => {
  let identity;
  try {
    identity = JSON.parse(record?.id);
    if (!Array.isArray(identity) || identity.length !== 3 || typeof identity[0] !== 'string'
        || typeof identity[1] !== 'string' || typeof identity[2] !== 'string') throw new Error('Invalid archive key.');
    const slot = JSON.parse(identity[2]);
    if (!Array.isArray(slot) || ![4, 6].includes(slot.length)) throw new Error('Invalid archive scope.');
    const [rootId, boardId, kind, scopeId, threadId, messageId] = slot;
    const isEdit = kind === 'edit';
    if (isEdit !== (slot.length === 6)) throw new Error('Invalid archive scope.');
    const validArchiveVersion = record.archiveVersion === DATABASE_VERSION
      ? record.snapshotSequence === undefined
      : record.archiveVersion === ARCHIVE_RECORD_VERSION && isSnapshotSequence(record.snapshotSequence);
    const isValid = validArchiveVersion
      && record.actorId === identity[0] && record.runtimeId === identity[1]
      && record.rootId === rootId && record.boardId === boardId && record.kind === kind
      && JSON.stringify(record.scopeId ?? null) === JSON.stringify(scopeId ?? null)
      && Number.isSafeInteger(record.generation) && record.generation > 0
      && (isEdit ? record.threadId === threadId && record.messageId === messageId : true)
      && withinArchiveLimit(record.raw) && typeof record.updatedAt === 'string'
      && Number.isFinite(Date.parse(record.updatedAt));
    if (!isValid) throw new Error('The Preview feedback archive record is invalid.');
    const parsed = isEdit
      ? parseOwnerPreviewEditRaw(record.raw, record.actorId, rootId, boardId, threadId, messageId, scopeId || null)
      : parseOwnerPreviewFeedbackRaw(record.raw, record.actorId, rootId, boardId, kind, scopeId);
    if (parsed.invalid) throw new Error(parsed.error || 'The saved Preview feedback is invalid.');
    return { ...record, invalid: false };
  } catch (error: any) {
    return { ...record, invalid: true, error: error?.message || 'The Preview feedback archive record is invalid.' };
  }
};

const coordinationId = (actorId: any, kind: any, token: any) => JSON.stringify([actorId, COORDINATION_ID_MARKER, kind, token]);
const coordinationActorFromId = (record: any) => {
  try {
    const identity = JSON.parse(record?.id);
    return Array.isArray(identity) && identity.length === 4 && identity[1] === COORDINATION_ID_MARKER
      ? identity[0] : null;
  } catch { return null; }
};
const isCoordinationCandidate = (record: any) => record?.recordType === COORDINATION_RECORD_TYPE
  || coordinationActorFromId(record) !== null;
const isCoordinationScope = ({ kind, scopeId, threadId, messageId }: any) => {
  if (!KIND_SET.has(kind)) return false;
  if (kind === 'edit') return hasId(threadId) && hasId(messageId)
    && (scopeId === null || scopeId === undefined || Boolean(normalizeOwnerPreviewCommentTarget(scopeId)));
  if (kind === 'reply') return Boolean(typeof scopeId === 'string' ? hasId(scopeId)
    : normalizeOwnerPreviewCommentTarget(scopeId));
  if (kind === 'reaction') return Boolean(normalizeOwnerPreviewReactionTarget(scopeId));
  return scopeId === null || scopeId === undefined;
};
const coordinationTargetIds = (scopeId: any, kind: any, targetIds: any[] = [], threadId: any = null) => {
  if (!Array.isArray(targetIds) || targetIds.length > 10_000 || targetIds.some(id => !hasId(id))) return null;
  const result = new Set<any>(targetIds);
  if (kind === 'edit') {
    if (threadId) result.add(threadId);
    const target = normalizeOwnerPreviewCommentTarget(scopeId);
    if (target) for (const id of [target.itemId, target.cardId, target.threadId, target.taskId]) if (id) result.add(id);
  } else if (kind === 'reply') {
    const target = typeof scopeId === 'string' ? { itemId: scopeId } : normalizeOwnerPreviewCommentTarget(scopeId);
    if (target) for (const id of [target.itemId, target.cardId, target.threadId, target.taskId]) if (id) result.add(id);
  } else if (kind === 'reaction') {
    const target = normalizeOwnerPreviewReactionTarget(scopeId);
    if (target) for (const id of [target.itemId, target.cardId]) if (id) result.add(id);
  }
  return [...result].sort();
};
const normalizePurgeTargets = (targets: any) => {
  if (!targets || targets.complete !== true || !Array.isArray(targets.roots)
      || !Array.isArray(targets.boardScopes)) return null;
  const boardScopes = [...new Set<any>(targets.boardScopes)];
  if (boardScopes.some(scope => typeof scope !== 'string' || !scope || scope.length > 136
      || !(hasId(scope) || scope.startsWith('shared:') && hasId(scope.slice(7))))) return null;
  const roots: any[] = [];
  for (const root of targets.roots) {
    if (!root || typeof root !== 'object' || !hasId(root.itemId)
        || typeof root.boardScope !== 'string' || !(hasId(root.boardScope)
          || root.boardScope.startsWith('shared:') && hasId(root.boardScope.slice(7)))) return null;
    roots.push({ boardScope: root.boardScope, itemId: root.itemId });
  }
  return { complete: true, boardScopes, roots };
};
const scopeIntersectsTargets = (scope: any, targets: any) => {
  const boardScopes = new Set<any>([scope.rootId, `shared:${scope.rootId}`, scope.boardId, `shared:${scope.boardId}`]);
  if (targets.boardScopes.some((value: any) => boardScopes.has(value))) return true;
  const stableScope = (value: any) => value.startsWith('shared:') ? value.slice('shared:'.length) : value;
  const stableBoards = new Set<any>([...boardScopes].map(stableScope));
  const wholeBoard = ['comment', 'draw'].includes(scope.kind) && (scope.scopeId === null || scope.scopeId === undefined);
  if (wholeBoard && targets.roots.some((root: any) => stableBoards.has(stableScope(root.boardScope)))) return true;
  const targetIds = new Set<any>(scope.targetIds);
  return targets.roots.some((root: any) => stableBoards.has(stableScope(root.boardScope)) && targetIds.has(root.itemId));
};
const archivedRecordScope = (record: any) => {
  const parsed = record.kind === 'edit'
    ? parseOwnerPreviewEditRaw(record.raw, record.actorId, record.rootId, record.boardId,
      record.threadId, record.messageId, record.scopeId || null)
    : parseOwnerPreviewFeedbackRaw(record.raw, record.actorId, record.rootId, record.boardId,
      record.kind, record.scopeId ?? null);
  if (parsed.invalid) return null;
  const operations = Array.isArray(parsed.request?.operations) ? parsed.request.operations : [];
  const createdItemIds = operations.filter((operation: any) => operation?.type === 'item.create')
    .map((operation: any) => operation.item?.id);
  if (createdItemIds.some((id: any) => !hasId(id))) return null;
  let scopeId = record.scopeId;
  if (record.kind === 'edit' && !scopeId) scopeId = { itemId: record.threadId };
  return { rootId: record.rootId, boardId: record.boardId, kind: record.kind, scopeId: record.scopeId ?? null,
    targetIds: coordinationTargetIds(scopeId, record.kind, createdItemIds, record.threadId) };
};
const actorArchiveRows = (rows: any, actorId: any) => {
  const matching: any[] = [];
  for (const record of rows) {
    if (isCoordinationCandidate(record)) continue;
    const keyActor = archiveKeyActor(record);
    if (record?.actorId === actorId || keyActor === actorId) {
      const inspected = inspectStoredRecord(record);
      if (inspected.invalid) return { complete: false, records: matching };
      matching.push(inspected);
    } else if (!hasId(record?.actorId) && keyActor === null) {
      return { complete: false, records: matching };
    }
  }
  return { complete: true, records: matching };
};
const parseCoordinationRecord = (record: any) => {
  try {
    const identity = JSON.parse(record?.id);
    if (!Array.isArray(identity) || identity.length !== 4 || !hasId(identity[0])
        || identity[1] !== COORDINATION_ID_MARKER || !['lease', 'barrier'].includes(identity[2])
        || !hasId(identity[3])) throw new Error('Invalid coordination key.');
    const commonValid = record.recordType === COORDINATION_RECORD_TYPE
      && record.coordinationVersion === COORDINATION_VERSION
      && record.actorId === identity[0] && record.coordinationKind === identity[2]
      && record.token === identity[3] && hasId(record.runtimeId)
      && Number.isSafeInteger(record.generation) && record.generation > 0
      && typeof record.createdAt === 'string' && Number.isFinite(Date.parse(record.createdAt));
    if (!commonValid) throw new Error('Invalid coordination record.');
    if (identity[2] === 'lease') {
      const scope = { rootId: record.rootId, boardId: record.boardId, kind: record.kind,
        scopeId: record.scopeId, threadId: record.threadId, messageId: record.messageId };
      const targetIds = coordinationTargetIds(record.scopeId, record.kind, record.targetIds, record.threadId);
      const legacyTargetIds = targetIds && (record.kind === 'reply' || record.kind === 'edit')
        && record.scopeId?.taskId ? targetIds.filter(id => id !== record.scopeId.taskId) : null;
      const targetsAreValid = targetIds && (JSON.stringify(targetIds) === JSON.stringify(record.targetIds)
        || legacyTargetIds && !record.targetIds.includes(record.scopeId.taskId)
          && JSON.stringify(legacyTargetIds) === JSON.stringify(record.targetIds));
      let archiveIdentity;
      try { archiveIdentity = JSON.parse(record.archiveId); }
      catch { archiveIdentity = null; }
      const archiveSlot = slotKey(record.rootId, record.boardId, record.kind,
        record.scopeId, record.threadId, record.messageId);
      if (!hasId(record.rootId) || !hasId(record.boardId) || !isCoordinationScope(scope)
          || !targetsAreValid
          || !isSnapshotSequence(record.snapshotSequence)
          || !Number.isSafeInteger(record.archiveGeneration) || record.archiveGeneration < 1
          || !Array.isArray(archiveIdentity) || archiveIdentity.length !== 3
          || archiveIdentity[0] !== record.actorId || archiveIdentity[1] !== record.runtimeId
          || archiveIdentity[2] !== archiveSlot) {
        throw new Error('Invalid writer lease scope.');
      }
      return { ...record, targetIds, invalid: false };
    }
    if (!['prepared', 'sent', 'unknown'].includes(record.phase)
        || !isIntentId(record.intentId) || !isPlanFingerprint(record.planFingerprint)) {
      throw new Error('Invalid purge barrier identity or phase.');
    }
    const targets = normalizePurgeTargets(record.targets);
    if (!targets || JSON.stringify(targets) !== JSON.stringify(record.targets)) {
      throw new Error('Invalid purge barrier scope.');
    }
    return { ...record, targets, invalid: false };
  } catch (error: any) {
    return { ...record, invalid: true, error: error?.message || 'Invalid Preview coordination record.' };
  }
};
const scanCoordinationRecords = (records: any, actorId: any) => {
  const output: any[] = [];
  let complete = true;
  for (const record of records) {
    if (!isCoordinationCandidate(record)) continue;
    const keyActor = coordinationActorFromId(record);
    if (record.actorId !== actorId && keyActor !== actorId && hasId(record.actorId) && hasId(keyActor)) continue;
    if (!hasId(record.actorId) && keyActor && keyActor !== actorId) continue;
    const parsed = parseCoordinationRecord(record);
    if (parsed.actorId !== actorId || parsed.invalid) complete = false;
    output.push(parsed.actorId === actorId ? parsed : { ...parsed, actorId, invalid: true,
      error: 'A Preview coordination row has an invalid account scope.' });
  }
  return { complete, records: output };
};
/** List durable Preview writer leases and purge barriers for one account. */
export const listOwnerPreviewCoordination = async (actorId: any) => {
  if (!hasId(actorId)) return { complete: false, records: [] as any, error: 'The account identity is invalid.' };
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readonly');
  const records = await transactionResult(transaction, transaction.objectStore(STORE_NAME).getAll(), (rows: any) => rows || []);
  return scanCoordinationRecords(records, actorId);
};

/** Atomically reserve a durable writer lease unless a matching purge barrier exists. */
export const acquireOwnerPreviewFeedbackLease = async ({ actorId, rootId, boardId, kind,
  scopeId = null, threadId = null, messageId = null }: any = {}) => ({
  acquired: false,
  reason: hasId(actorId) && hasId(rootId) && hasId(boardId)
    && isCoordinationScope({ kind, scopeId, threadId, messageId })
    ? 'initial-record-required' : 'invalid-scope'
});

/** Atomically save the initial exact draft and reserve its writer scope. */
export const beginOwnerPreviewFeedbackCoordination = async (input: any) => {
  if (!validInput(input) || !isSnapshotSequence(input.snapshotSequence)) {
    return { begun: false, reason: 'invalid-record' };
  }
  const { actorId, rootId, boardId, kind, threadId = null, messageId = null, raw } = input;
  const scopeId = kind === 'reply' && typeof input.scopeId !== 'string'
    ? normalizeOwnerPreviewCommentTarget(input.scopeId)
    : kind === 'reaction' ? normalizeOwnerPreviewReactionTarget(input.scopeId)
      : kind === 'edit' && input.scopeId ? normalizeOwnerPreviewCommentTarget(input.scopeId) : input.scopeId ?? null;
  const slot = slotKey(rootId, boardId, kind, scopeId, threadId, messageId);
  const currentRuntimeId = getOwnerPreviewFeedbackArchiveRuntimeId();
  const archiveId = recordId(actorId, currentRuntimeId, slot);
  const token = createRuntimeId();
  const leaseId = coordinationId(actorId, 'lease', token);
  const parsed = kind === 'edit'
    ? parseOwnerPreviewEditRaw(raw, actorId, rootId, boardId, threadId, messageId, scopeId || null)
    : parseOwnerPreviewFeedbackRaw(raw, actorId, rootId, boardId, kind, scopeId);
  const operations = Array.isArray(parsed.request?.operations) ? parsed.request.operations : [];
  const createdItemIds = operations.filter((operation: any) => operation?.type === 'item.create')
    .map((operation: any) => operation.item?.id);
  const targetIds = coordinationTargetIds(scopeId, kind, createdItemIds, threadId);
  if (!targetIds) return { begun: false, reason: 'invalid-targets' };
  const archive = {
    id: archiveId, archiveVersion: ARCHIVE_RECORD_VERSION, actorId, runtimeId: currentRuntimeId,
    rootId, boardId, kind, scopeId, generation: 1, snapshotSequence: input.snapshotSequence,
    ...(kind === 'edit' ? { threadId, messageId } : {}), raw, updatedAt: new Date().toISOString()
  };
  const lease = {
    id: leaseId, recordType: COORDINATION_RECORD_TYPE, coordinationVersion: COORDINATION_VERSION,
    coordinationKind: 'lease', actorId, runtimeId: currentRuntimeId, token, generation: 1,
    archiveId, archiveGeneration: archive.generation,
    snapshotSequence: input.snapshotSequence,
    rootId, boardId, kind, scopeId,
    ...(kind === 'edit' ? { threadId, messageId } : {}), targetIds,
    createdAt: new Date().toISOString()
  };
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.getAll();
  let outcome;
  try {
    outcome = await transactionResult(transaction, request, (rows: any) => {
      const allRows = Array.isArray(rows) ? rows : [];
      const scan = scanCoordinationRecords(allRows, actorId);
      if (!scan.complete) return { begun: false, reason: 'invalid-coordination' };
      const archives = actorArchiveRows(allRows, actorId);
      if (!archives.complete) return { begun: false, reason: 'invalid-archive' };
      if (archives.records.some(row => sameFeedbackSlot(row, archive))) {
        return { begun: false, reason: 'unresolved-archive' };
      }
      if (scan.records.some(row => row.coordinationKind === 'lease' && sameFeedbackSlot(row, lease))) {
        return { begun: false, reason: 'unresolved-writer' };
      }
      if (scan.records.some(row => row.coordinationKind === 'barrier'
          && scopeIntersectsTargets(lease, row.targets))) return { begun: false, reason: 'purge-in-progress' };
      store.add(archive);
      store.add(lease);
      return { begun: true, archive: inspectStoredRecord(archive), lease };
    });
  } catch (error: any) {
    markMirrorFailed(input, error);
    throw error;
  }
  if (outcome.begun) {
    generationBySlot.set(archiveId, archive.generation);
    latestLeaseById.set(lease.id, lease);
    clearMirrorFailure(input);
    dispatchArchiveChange(actorId);
    dispatchCoordinationChange(actorId);
  }
  return outcome;
};

/** Add target IDs to one exact writer lease without shrinking its protected scope. */
export const updateOwnerPreviewFeedbackLease = async (lease: any, targetIds: any) => {
  if (!lease || lease.recordType !== COORDINATION_RECORD_TYPE || lease.coordinationKind !== 'lease'
      || !hasId(lease.actorId) || !hasId(lease.token) || !Number.isSafeInteger(lease.generation)
      || lease.generation < 1) return false;
  const nextTargetIds = coordinationTargetIds(lease.scopeId, lease.kind, targetIds, lease.threadId);
  if (!nextTargetIds) return false;
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.getAll();
  const updated: any = await transactionResult(transaction, request, (rows: any) => {
    const current = (rows || []).find((row: any) => row.id === lease.id);
    const parsed = current && parseCoordinationRecord(current);
    if (!parsed || parsed.invalid || parsed.actorId !== lease.actorId
        || parsed.runtimeId !== lease.runtimeId || parsed.token !== lease.token
        || parsed.generation !== lease.generation) return false;
    const next = { ...parsed,
      targetIds: [...new Set<any>([...parsed.targetIds, ...nextTargetIds])].sort(),
      generation: parsed.generation + 1 };
    const scan = scanCoordinationRecords(rows || [], lease.actorId);
    if (!scan.complete || scan.records.some(row => row.coordinationKind === 'barrier'
        && scopeIntersectsTargets(next, row.targets))) return false;
    store.put(next);
    return next;
  });
  if (updated) {
    latestLeaseById.set(updated.id, updated);
    dispatchCoordinationChange(lease.actorId);
  }
  return updated;
};

/** Resume a same-runtime archived request only when every stored identity and raw byte matches. */
export const resumeOwnerPreviewFeedbackLeaseWithExactArchive = async (input: any, archive: any, lease: any) => {
  if (!validInput(input) || !isSnapshotSequence(input.snapshotSequence)
      || !archive || archive.raw !== input.raw || archive.invalid
      || !lease || !leaseMatchesArchiveInput(lease, input)
      || archive.actorId !== input.actorId || archive.rootId !== input.rootId
      || archive.boardId !== input.boardId || archive.kind !== input.kind
      || JSON.stringify(archive.scopeId ?? null) !== JSON.stringify(input.scopeId ?? null)
      || (input.kind === 'edit' && (archive.threadId !== input.threadId
        || archive.messageId !== input.messageId))) {
    return { resumed: false, reason: 'identity-mismatch' };
  }
  const currentRuntimeId = getOwnerPreviewFeedbackArchiveRuntimeId();
  if (archive.runtimeId !== currentRuntimeId || lease.runtimeId !== currentRuntimeId
      || archive.id !== recordId(input.actorId, currentRuntimeId,
        slotKey(input.rootId, input.boardId, input.kind, input.scopeId ?? null, input.threadId, input.messageId))) {
    return { resumed: false, reason: 'different-runtime' };
  }
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.getAll();
  const outcome: any = await transactionResult(transaction, request, (rows: any) => {
    const allRows = Array.isArray(rows) ? rows : [];
    const scan = scanCoordinationRecords(allRows, input.actorId);
    if (!scan.complete) return { resumed: false, reason: 'invalid-coordination' };
    const archives = actorArchiveRows(allRows, input.actorId);
    if (!archives.complete) return { resumed: false, reason: 'invalid-archive' };
    const currentLease = allRows.find(row => row.id === lease.id);
    const parsedLease = currentLease && parseCoordinationRecord(currentLease);
    if (!parsedLease || parsedLease.invalid || parsedLease.coordinationKind !== 'lease'
        || parsedLease.actorId !== lease.actorId || parsedLease.runtimeId !== lease.runtimeId
        || parsedLease.token !== lease.token || parsedLease.generation !== lease.generation
        || !leaseMatchesArchiveInput(parsedLease, input)) {
      return { resumed: false, reason: 'lease-changed' };
    }
    const currentArchive = allRows.find(row => row.id === archive.id);
    const inspected = currentArchive && inspectStoredRecord(currentArchive);
    if (!inspected || inspected.invalid || inspected.raw !== input.raw
        || inspected.runtimeId !== currentRuntimeId || inspected.actorId !== input.actorId
        || !sameFeedbackSlot(inspected, input) || parsedLease.archiveId !== inspected.id
        || parsedLease.archiveGeneration !== inspected.generation
        || inspected.archiveVersion !== ARCHIVE_RECORD_VERSION
        || inspected.snapshotSequence !== input.snapshotSequence
        || parsedLease.snapshotSequence !== input.snapshotSequence) {
      return { resumed: false, reason: 'archive-changed' };
    }
    if (archives.records.some(row => row.id !== archive.id && sameFeedbackSlot(row, input))
        || scan.records.some(row => row.coordinationKind === 'lease'
          && row.id !== lease.id && sameFeedbackSlot(row, input))) {
      return { resumed: false, reason: 'duplicate-slot' };
    }
    const scope = archivedRecordScope(inspected);
    if (!scope || scan.records.some(row => row.coordinationKind === 'barrier'
        && scopeIntersectsTargets(scope, row.targets))) return { resumed: false, reason: 'purge-in-progress' };
    const nextLease = { ...parsedLease,
      targetIds: [...new Set<any>([...parsedLease.targetIds, ...scope.targetIds!])].sort(),
      generation: parsedLease.generation + 1 };
    store.put(nextLease);
    return { resumed: true, lease: nextLease, archive: inspected };
  });
  if (outcome.resumed) {
    latestLeaseById.set(outcome.lease.id, outcome.lease);
    dispatchCoordinationChange(input.actorId);
  }
  return outcome;
};

/** Claim one exact archived request and fence its prior writer before returning a new lease. */
export const claimOwnerPreviewFeedbackRecovery = async ({ archive, raw, lease = null, snapshotSequence }: any = {}) => {
  if (!archive || archive.invalid || typeof archive.id !== 'string' || archive.raw !== raw
      || !Number.isSafeInteger(archive.generation) || archive.generation < 1
      || !isSnapshotSequence(snapshotSequence)
      || !validInput({ actorId: archive.actorId, rootId: archive.rootId, boardId: archive.boardId,
        kind: archive.kind, scopeId: archive.scopeId ?? null, threadId: archive.threadId ?? null,
        messageId: archive.messageId ?? null, raw })) {
    return { claimed: false, reason: 'invalid-archive' };
  }
  const input = { actorId: archive.actorId, rootId: archive.rootId, boardId: archive.boardId,
    kind: archive.kind, scopeId: archive.scopeId ?? null, threadId: archive.threadId ?? null,
    messageId: archive.messageId ?? null, raw };
  if (!sameFeedbackSlot(archive, input)) return { claimed: false, reason: 'identity-mismatch' };
  const currentRuntimeId = getOwnerPreviewFeedbackArchiveRuntimeId();
  const targetId = recordId(input.actorId, currentRuntimeId,
    slotKey(input.rootId, input.boardId, input.kind, input.scopeId, input.threadId, input.messageId));
  const token = createRuntimeId();
  const nextLeaseId = coordinationId(input.actorId, 'lease', token);
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.getAll();
  let outcome;
  try {
    outcome = await transactionResult(transaction, request, (rows: any) => {
      const allRows = Array.isArray(rows) ? rows : [];
      const scan = scanCoordinationRecords(allRows, input.actorId);
      if (!scan.complete) return { claimed: false, reason: 'invalid-coordination' };
      const archives = actorArchiveRows(allRows, input.actorId);
      if (!archives.complete) return { claimed: false, reason: 'invalid-archive' };
      const currentArchive = allRows.find(row => row.id === archive.id);
      const inspected = currentArchive && inspectStoredRecord(currentArchive);
      if (!inspected || inspected.invalid || inspected.generation !== archive.generation
          || inspected.raw !== raw || inspected.actorId !== archive.actorId
          || inspected.runtimeId !== archive.runtimeId || !sameFeedbackSlot(inspected, input)) {
        return { claimed: false, reason: 'archive-changed' };
      }
      if (inspected.archiveVersion === ARCHIVE_RECORD_VERSION
          && inspected.snapshotSequence !== snapshotSequence) {
        return { claimed: false, reason: 'snapshot-changed' };
      }
      if (archives.records.some(row => row.id !== archive.id && sameFeedbackSlot(row, input))) {
        return { claimed: false, reason: 'duplicate-archive' };
      }
      const matchingLeases = scan.records.filter(row => row.coordinationKind === 'lease'
        && sameFeedbackSlot(row, input));
      let previousLease: any = null;
      if (lease) {
        const currentLease = allRows.find(row => row.id === lease.id);
        previousLease = currentLease && parseCoordinationRecord(currentLease);
        if (!previousLease || previousLease.invalid || previousLease.coordinationKind !== 'lease'
            || previousLease.actorId !== lease.actorId || previousLease.runtimeId !== lease.runtimeId
            || previousLease.token !== lease.token || previousLease.generation !== lease.generation
            || !sameFeedbackSlot(previousLease, input) || previousLease.archiveId !== inspected.id
            || previousLease.archiveGeneration !== inspected.generation
            || previousLease.snapshotSequence !== snapshotSequence || matchingLeases.length !== 1
            || matchingLeases[0].id !== lease.id) {
          return { claimed: false, reason: 'lease-changed' };
        }
      } else if (matchingLeases.length) {
        return { claimed: false, reason: 'active-writer' };
      }
      const scope = archivedRecordScope(inspected);
      if (!scope) return { claimed: false, reason: 'invalid-archive' };
      if (scan.records.some(row => row.coordinationKind === 'barrier'
          && scopeIntersectsTargets(scope, row.targets))) return { claimed: false, reason: 'purge-in-progress' };
      const destination = allRows.find(row => row.id === targetId);
      if (targetId !== archive.id && destination) return { claimed: false, reason: 'destination-conflict' };
      const sameArchiveProtocol = inspected.archiveVersion === ARCHIVE_RECORD_VERSION
        && inspected.snapshotSequence === snapshotSequence;
      const nextArchive = targetId === archive.id && sameArchiveProtocol ? inspected : {
        ...inspected, id: targetId, archiveVersion: ARCHIVE_RECORD_VERSION, runtimeId: currentRuntimeId,
        generation: inspected.generation + 1, snapshotSequence, updatedAt: new Date().toISOString()
      };
      const nextLease = {
        id: nextLeaseId, recordType: COORDINATION_RECORD_TYPE, coordinationVersion: COORDINATION_VERSION,
        coordinationKind: 'lease', actorId: input.actorId, runtimeId: currentRuntimeId, token,
        generation: previousLease ? previousLease.generation + 1 : 1,
        archiveId: nextArchive.id, archiveGeneration: nextArchive.generation,
        snapshotSequence,
        rootId: input.rootId, boardId: input.boardId, kind: input.kind, scopeId: input.scopeId,
        ...(input.kind === 'edit' ? { threadId: input.threadId, messageId: input.messageId } : {}),
        targetIds: [...new Set<any>([...(previousLease?.targetIds || []), ...scope.targetIds!])].sort(),
        createdAt: previousLease?.createdAt || new Date().toISOString()
      };
      if (targetId !== archive.id) {
        store.delete(archive.id);
        store.add(nextArchive);
      }
      if (previousLease) store.delete(previousLease.id);
      store.add(nextLease);
      return { claimed: true, archive: inspectStoredRecord(nextArchive), lease: nextLease,
        previousLeaseId: previousLease?.id || null };
    });
  } catch (error: any) {
    markMirrorFailed(input, error);
    throw error;
  }
  if (outcome.claimed) {
    generationBySlot.set(outcome.archive.id,
      Math.max(generationBySlot.get(outcome.archive.id) || 0, outcome.archive.generation));
    if (outcome.previousLeaseId) latestLeaseById.delete(outcome.previousLeaseId);
    latestLeaseById.set(outcome.lease.id, outcome.lease);
    clearMirrorFailure(input);
    dispatchArchiveChange(input.actorId);
    dispatchCoordinationChange(input.actorId);
  }
  return outcome;
};

/** Release only the exact writer lease returned by an acquire or update call. */
export const releaseOwnerPreviewFeedbackLease = async (lease: any) => {
  if (!lease || lease.recordType !== COORDINATION_RECORD_TYPE || lease.coordinationKind !== 'lease'
      || !hasId(lease.actorId) || !hasId(lease.token) || !Number.isSafeInteger(lease.generation)
      || lease.generation < 1) return false;
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.get(lease.id);
  const deleted = await transactionResult(transaction, request, (current: any) => {
    const parsed = current && parseCoordinationRecord(current);
    if (!parsed || parsed.invalid || parsed.actorId !== lease.actorId || parsed.runtimeId !== lease.runtimeId
        || parsed.token !== lease.token || parsed.generation !== lease.generation) return false;
    store.delete(lease.id);
    return true;
  });
  if (deleted) {
    latestLeaseById.delete(lease.id);
    dispatchCoordinationChange(lease.actorId);
  }
  return deleted;
};

/**
 * Atomically reserve a purge plan. `intentId` is local reconciliation state, not a server
 * idempotency key. An `unknown` phase must be checked against server state before release.
 */
export const acquireOwnerPreviewPurgeBarrier = async ({ actorId, targets, intentId, planFingerprint }: any = {}) => {
  const normalizedTargets = normalizePurgeTargets(targets);
  if (!hasId(actorId) || !normalizedTargets || !isIntentId(intentId)
      || !isPlanFingerprint(planFingerprint)) return { acquired: false, reason: 'invalid-scope' };
  const scanTargets = { ...normalizedTargets };
  const token = createRuntimeId();
  const id = coordinationId(actorId, 'barrier', token);
  const barrier = {
    id, recordType: COORDINATION_RECORD_TYPE, coordinationVersion: COORDINATION_VERSION,
    coordinationKind: 'barrier', actorId, runtimeId: getOwnerPreviewFeedbackArchiveRuntimeId(),
    token, generation: 1, targets: scanTargets, phase: 'prepared', intentId, planFingerprint,
    createdAt: new Date().toISOString()
  };
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.getAll();
  const outcome: any = await transactionResult(transaction, request, (rows: any) => {
    const scan = scanCoordinationRecords(rows || [], actorId);
    if (!scan.complete) return { acquired: false, reason: 'invalid-coordination' };
    const archives = actorArchiveRows(rows || [], actorId);
    if (!archives.complete) return { acquired: false, reason: 'invalid-archive' };
    if (archives.records.some(record => {
      const scope = archivedRecordScope(record);
      return !scope || scopeIntersectsTargets(scope, normalizedTargets);
    })) return { acquired: false, reason: 'active-feedback' };
    const conflicts = scan.records.filter(row => row.coordinationKind === 'lease'
      && scopeIntersectsTargets(row, normalizedTargets));
    if (conflicts.length) return { acquired: false, reason: 'active-writers', leases: conflicts };
    if (scan.records.some(row => row.coordinationKind === 'barrier'
        && scopeTargetsOverlap(normalizedTargets, row.targets))) {
      return { acquired: false, reason: 'purge-in-progress' };
    }
    store.add(barrier);
    return { acquired: true, barrier };
  });
  if (outcome.acquired) dispatchCoordinationChange(actorId);
  return outcome;
};

const scopeTargetsOverlap = (left: any, right: any) => {
  const stableScope = (value: any) => value.startsWith('shared:') ? value.slice('shared:'.length) : value;
  const leftBoards = new Set<any>(left.boardScopes.map(stableScope));
  const rightBoards = new Set<any>(right.boardScopes.map(stableScope));
  if ([...leftBoards].some(value => rightBoards.has(value))) return true;
  if (left.roots.some((root: any) => rightBoards.has(stableScope(root.boardScope)))
      || right.roots.some((root: any) => leftBoards.has(stableScope(root.boardScope)))) return true;
  const rightByBoard = new Map<any, any>();
  for (const root of right.roots) {
    const boardScope = stableScope(root.boardScope);
    if (!rightByBoard.has(boardScope)) rightByBoard.set(boardScope, new Set<any>());
    rightByBoard.get(boardScope).add(root.itemId);
  }
  return left.roots.some((root: any) => rightByBoard.get(stableScope(root.boardScope))?.has(root.itemId));
};

/** Advance a purge barrier through exact compare-and-swap phases. */
export const updateOwnerPreviewPurgeBarrierPhase = async (barrier: any, phase: any) => {
  if (!barrier || barrier.recordType !== COORDINATION_RECORD_TYPE
      || barrier.coordinationKind !== 'barrier' || !hasId(barrier.actorId)
      || !hasId(barrier.token) || !Number.isSafeInteger(barrier.generation)
      || !isIntentId(barrier.intentId) || !isPlanFingerprint(barrier.planFingerprint)
      || !['sent', 'unknown'].includes(phase)) return null;
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.get(barrier.id);
  const updated = await transactionResult(transaction, request, (current: any) => {
    const parsed = current && parseCoordinationRecord(current);
    if (!parsed || parsed.invalid || parsed.coordinationKind !== 'barrier'
        || parsed.actorId !== barrier.actorId || parsed.runtimeId !== barrier.runtimeId
        || parsed.token !== barrier.token || parsed.generation !== barrier.generation
        || parsed.intentId !== barrier.intentId || parsed.planFingerprint !== barrier.planFingerprint
        || JSON.stringify(parsed.targets) !== JSON.stringify(barrier.targets)
        || parsed.phase !== barrier.phase) return null;
    if (parsed.phase === phase) return parsed;
    if (!(parsed.phase === 'prepared' && phase === 'sent'
        || parsed.phase === 'sent' && phase === 'unknown')) return null;
    const next = { ...parsed, phase, generation: parsed.generation + 1 };
    store.put(next);
    return next;
  });
  if (updated) dispatchCoordinationChange(barrier.actorId);
  return updated;
};

/** Release only the exact purge barrier returned by acquisition. */
export const releaseOwnerPreviewPurgeBarrier = async (barrier: any) => {
  if (!barrier || barrier.recordType !== COORDINATION_RECORD_TYPE || barrier.coordinationKind !== 'barrier'
      || !hasId(barrier.actorId) || !hasId(barrier.token) || !Number.isSafeInteger(barrier.generation)
      || barrier.generation < 1 || !isIntentId(barrier.intentId)
      || !isPlanFingerprint(barrier.planFingerprint) || barrier.phase !== 'prepared') return false;
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.get(barrier.id);
  const deleted = await transactionResult(transaction, request, (current: any) => {
    const parsed = current && parseCoordinationRecord(current);
    if (!parsed || parsed.invalid || parsed.actorId !== barrier.actorId || parsed.runtimeId !== barrier.runtimeId
        || parsed.token !== barrier.token || parsed.generation !== barrier.generation
        || parsed.phase !== barrier.phase || parsed.intentId !== barrier.intentId
        || parsed.planFingerprint !== barrier.planFingerprint
        || JSON.stringify(parsed.targets) !== JSON.stringify(barrier.targets)) return false;
    store.delete(barrier.id);
    return true;
  });
  if (deleted) dispatchCoordinationChange(barrier.actorId);
  return deleted;
};

/** Release a sent or unknown barrier only after checking the exact plan outcome on the server. */
export const releaseOwnerPreviewPurgeBarrierAfterReconciliation = async (barrier: any, confirmation: any) => {
  if (!barrier || barrier.recordType !== COORDINATION_RECORD_TYPE || barrier.coordinationKind !== 'barrier'
      || !hasId(barrier.actorId) || !hasId(barrier.token) || !Number.isSafeInteger(barrier.generation)
      || barrier.generation < 1 || !['sent', 'unknown'].includes(barrier.phase)
      || !isIntentId(barrier.intentId) || !isPlanFingerprint(barrier.planFingerprint)
      || confirmation?.intentId !== barrier.intentId
      || confirmation?.planFingerprint !== barrier.planFingerprint
      || !['purge-complete', 'purge-not-applied'].includes(confirmation?.outcome)) return false;
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.get(barrier.id);
  const deleted = await transactionResult(transaction, request, (current: any) => {
    const parsed = current && parseCoordinationRecord(current);
    if (!parsed || parsed.invalid || parsed.coordinationKind !== 'barrier'
        || parsed.actorId !== barrier.actorId || parsed.runtimeId !== barrier.runtimeId
        || parsed.token !== barrier.token || parsed.generation !== barrier.generation
        || parsed.phase !== barrier.phase || parsed.intentId !== barrier.intentId
        || parsed.planFingerprint !== barrier.planFingerprint
        || JSON.stringify(parsed.targets) !== JSON.stringify(barrier.targets)) return false;
    store.delete(barrier.id);
    return true;
  });
  if (deleted) dispatchCoordinationChange(barrier.actorId);
  return deleted;
};

/** Save one exact Preview feedback record. A newer generation wins within this page runtime. */
export const writeOwnerPreviewFeedbackArchive = async ({ actorId, rootId, boardId, kind, scopeId = null, threadId = null, messageId = null, raw }: any) => {
  if (!validInput({ actorId, rootId, boardId, kind, scopeId, threadId, messageId, raw })) {
    throw new Error('The Preview feedback archive record is invalid.');
  }
  const currentRuntimeId = getOwnerPreviewFeedbackArchiveRuntimeId();
  const slot = slotKey(rootId, boardId, kind, scopeId, threadId, messageId);
  const id = recordId(actorId, currentRuntimeId, slot);
  const generation = (generationBySlot.get(id) || 0) + 1;
  generationBySlot.set(id, generation);
  const saved = await enqueueForRecord(id, async () => {
    const database = await openDatabase();
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(id);
    return transactionResult(transaction, request, (current: any) => {
      if (current && (current.id !== id || current.actorId !== actorId || current.runtimeId !== currentRuntimeId
          || !Number.isSafeInteger(current.generation) || typeof current.raw !== 'string'
          || inspectStoredRecord(current).invalid)) {
        throw new Error('An existing Preview feedback archive is invalid and was left unchanged.');
      }
      if (current?.archiveVersion === ARCHIVE_RECORD_VERSION) {
        throw new Error('This Preview record uses coordinated recovery storage and needs its exact writer lease.');
      }
      if (current && current.generation >= generation) return inspectStoredRecord(current);
      const record = {
        id, archiveVersion: DATABASE_VERSION, actorId, runtimeId: currentRuntimeId,
        rootId, boardId, kind, scopeId: scopeId ?? null, generation,
        ...(kind === 'edit' ? { threadId, messageId } : {}),
        raw, updatedAt: new Date().toISOString()
      };
      store.put(record);
      return inspectStoredRecord(record);
    });
  });
  return saved;
};

const leaseMatchesArchiveInput = (lease: any, input: any) => lease.actorId === input.actorId
  && lease.rootId === input.rootId && lease.boardId === input.boardId && lease.kind === input.kind
  && JSON.stringify(lease.scopeId ?? null) === JSON.stringify(input.scopeId ?? null)
  && (input.kind !== 'edit' || lease.threadId === input.threadId && lease.messageId === input.messageId);

const exactLeaseFromDatabase = async (lease: any) => {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readonly');
  const current = await transactionResult(transaction,
    transaction.objectStore(STORE_NAME).get(lease.id), (value: any) => value || null);
  const parsed = current && parseCoordinationRecord(current);
  if (!parsed || parsed.invalid || parsed.coordinationKind !== 'lease'
      || parsed.actorId !== lease.actorId || parsed.runtimeId !== lease.runtimeId || parsed.token !== lease.token
      || parsed.generation !== lease.generation) return null;
  return parsed;
};

/** Atomically save exact request data and advance its writer lease before dispatch. */
export const writeExactOwnerPreviewFeedbackArchiveWithLease = async (input: any, lease: any) => {
  if (!validInput(input) || !isSnapshotSequence(input.snapshotSequence)
      || !lease || lease.recordType !== COORDINATION_RECORD_TYPE
      || lease.coordinationKind !== 'lease' || !leaseMatchesArchiveInput(lease, input)) {
    throw new Error('The Preview feedback lease does not match this archive record.');
  }
  const currentRuntimeId = getOwnerPreviewFeedbackArchiveRuntimeId();
  if (lease.actorId !== input.actorId || lease.runtimeId !== currentRuntimeId) {
    throw new Error('The Preview feedback lease belongs to another browser runtime.');
  }
  const slot = slotKey(input.rootId, input.boardId, input.kind, input.scopeId ?? null, input.threadId, input.messageId);
  const id = recordId(input.actorId, currentRuntimeId, slot);
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.getAll();
  const result: any = await transactionResult(transaction, request, (rows: any) => {
    const allRows = Array.isArray(rows) ? rows : [];
    const scan = scanCoordinationRecords(allRows, input.actorId);
    if (!scan.complete) throw new Error('Preview coordination storage is invalid and was left unchanged.');
    const currentLease = allRows.find(row => row.id === lease.id);
    const parsedLease = currentLease && parseCoordinationRecord(currentLease);
    if (!parsedLease || parsedLease.invalid || parsedLease.coordinationKind !== 'lease'
        || parsedLease.actorId !== lease.actorId || parsedLease.runtimeId !== lease.runtimeId
        || parsedLease.token !== lease.token || parsedLease.generation !== lease.generation
        || !leaseMatchesArchiveInput(parsedLease, input)) {
      throw new Error('The Preview feedback lease changed before the archive could be confirmed.');
    }
    if (scan.records.some(row => row.coordinationKind === 'lease'
        && row.id !== lease.id && sameFeedbackSlot(row, parsedLease))) {
      throw new Error('Another browser runtime has an unresolved Preview writer for this scope.');
    }
    const archiveScope = { rootId: input.rootId, boardId: input.boardId, kind: input.kind,
      scopeId: input.scopeId ?? null,
      targetIds: coordinationTargetIds(input.scopeId ?? null, input.kind,
        (() => {
          const parsed = input.kind === 'edit'
            ? parseOwnerPreviewEditRaw(input.raw, input.actorId, input.rootId, input.boardId,
              input.threadId, input.messageId, input.scopeId || null)
            : parseOwnerPreviewFeedbackRaw(input.raw, input.actorId, input.rootId, input.boardId,
              input.kind, input.scopeId);
          return Array.isArray(parsed.request?.operations)
            ? parsed.request.operations.filter((operation: any) => operation?.type === 'item.create').map((operation: any) => operation.item?.id)
            : [];
        })(), input.threadId) };
    if (scan.records.some(row => row.coordinationKind === 'barrier'
        && scopeIntersectsTargets(archiveScope, row.targets))) {
      throw new Error('A Trash purge is in progress for this Preview scope. The request was not sent.');
    }
    const current = allRows.find(row => row.id === id);
    const archives = actorArchiveRows(allRows, input.actorId);
    if (!archives.complete) throw new Error('Preview feedback archive storage is invalid and was left unchanged.');
    if (archives.records.some(row => row.id !== id && sameFeedbackSlot(row, input))) {
      throw new Error('Another browser runtime has unresolved Preview feedback for this scope.');
    }
    if (current && (current.actorId !== input.actorId || current.runtimeId !== currentRuntimeId
        || !Number.isSafeInteger(current.generation) || typeof current.raw !== 'string'
        || inspectStoredRecord(current).invalid)) {
      throw new Error('An existing Preview feedback archive is invalid and was left unchanged.');
    }
    if (!current || parsedLease.archiveId !== current.id
        || parsedLease.archiveGeneration !== current.generation
        || current.archiveVersion !== ARCHIVE_RECORD_VERSION
        || parsedLease.snapshotSequence !== current.snapshotSequence) {
      throw new Error('The Preview feedback lease is not bound to the exact archived request.');
    }
    if (input.snapshotSequence < current.snapshotSequence
        || input.snapshotSequence === current.snapshotSequence && input.raw !== current.raw) {
      throw new Error('A newer Preview draft is already archived. This older snapshot was not saved.');
    }
    const sameSnapshot = input.snapshotSequence === current.snapshotSequence && input.raw === current.raw;
    const generation = sameSnapshot ? current.generation
      : Math.max(generationBySlot.get(id) || 0, current.generation) + 1;
    const archiveRecord = sameSnapshot ? inspectStoredRecord(current) : {
      id, archiveVersion: ARCHIVE_RECORD_VERSION, actorId: input.actorId, runtimeId: currentRuntimeId,
      rootId: input.rootId, boardId: input.boardId, kind: input.kind, scopeId: input.scopeId ?? null, generation,
      snapshotSequence: input.snapshotSequence,
      ...(input.kind === 'edit' ? { threadId: input.threadId, messageId: input.messageId } : {}),
      raw: input.raw, updatedAt: new Date().toISOString(), invalid: false
    };
    if (archiveRecord.invalid || archiveRecord.raw !== input.raw) {
      throw new Error('The Preview feedback archive changed before it could be confirmed.');
    }
    if (!sameSnapshot) store.put(archiveRecord);
    if (sameSnapshot && parsedLease.snapshotSequence === input.snapshotSequence) {
      return { record: archiveRecord, lease: parsedLease };
    }
    const nextTargetIds = [...new Set<any>([...parsedLease.targetIds!, ...archiveScope.targetIds!])].sort();
    const nextLease = { ...parsedLease, archiveId: archiveRecord.id,
      archiveGeneration: archiveRecord.generation, targetIds: nextTargetIds,
      snapshotSequence: input.snapshotSequence,
      generation: parsedLease.generation + 1 };
    store.put(nextLease);
    return { record: archiveRecord, lease: nextLease };
  });
  generationBySlot.set(id, Math.max(generationBySlot.get(id) || 0, result.record.generation));
  latestLeaseById.set(result.lease.id, result.lease);
  clearMirrorFailure(input);
  dispatchArchiveChange(input.actorId);
  dispatchCoordinationChange(input.actorId);
  return result;
};

/** Serialize background draft snapshots with exact lease-generation updates. */
export const queueOwnerPreviewFeedbackArchiveWithLease = (input: any, lease: any) => {
  if (!lease || typeof lease.id !== 'string') return Promise.reject(new Error('The Preview feedback lease is invalid.'));
  return enqueueForRecord(`lease:${lease.id}`, async () => {
    const latest = latestLeaseById.get(lease.id);
    const candidate = latest && latest.actorId === lease.actorId && latest.runtimeId === lease.runtimeId
      && latest.token === lease.token && latest.generation >= lease.generation ? latest : lease;
    const currentLease = await exactLeaseFromDatabase(candidate);
    if (!currentLease || !leaseMatchesArchiveInput(currentLease, input)) {
      throw new Error('The Preview feedback lease changed before the draft could be mirrored.');
    }
    return writeExactOwnerPreviewFeedbackArchiveWithLease(input, currentLease);
  }).catch((error: any) => {
    markMirrorFailed(input, error);
    throw error;
  });
};

/** Save a raw record and confirm that the committed archive still contains that exact text. */
export const writeExactOwnerPreviewFeedbackArchive = async (input: any) => {
  try {
    const record = await writeOwnerPreviewFeedbackArchive(input);
    if (record.invalid || record.raw !== input.raw) {
      throw new Error('The Preview feedback archive changed before the request could be confirmed.');
    }
    clearMirrorFailure(input);
    dispatchArchiveChange(input.actorId);
    return record;
  } catch (error: any) {
    markMirrorFailed(input, error);
    throw error;
  }
};

/** Mirror a draft update without changing its existing sessionStorage record. */
export const queueOwnerPreviewFeedbackArchive = (input: any) => writeOwnerPreviewFeedbackArchive(input)
  .then(record => {
    if (record.invalid || record.raw !== input.raw) throw new Error('The Preview feedback archive did not keep the latest record.');
    clearMirrorFailure(input);
    dispatchArchiveChange(input.actorId);
    return record;
  })
  .catch((error: any): any => {
    markMirrorFailed(input, error);
    return null;
  });

/** List records for one account. Invalid matching records remain visible for safe recovery. */
export const listOwnerPreviewFeedbackArchives = async (actorId: any) => {
  if (!hasId(actorId)) return [];
  if ([...failedMirrorKeys].some(key => {
    try { return JSON.parse(key)?.[0] === actorId; }
    catch { return true; }
  })) throw new Error('A Preview feedback record could not be mirrored safely. Resolve its storage warning before emptying Trash.');
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readonly');
  const request = transaction.objectStore(STORE_NAME).getAll();
  return transactionResult(transaction, request, (records: any) => (Array.isArray(records) ? records : [])
    .flatMap(record => {
      if (isCoordinationCandidate(record)) return [];
      const keyActor = archiveKeyActor(record);
      if (record?.actorId === actorId || keyActor === actorId) return [inspectStoredRecord(record)];
      if (!hasId(record?.actorId) && keyActor === null) return [{ id: null, actorId, invalid: true, raw: null,
        error: 'An unrecognized Preview feedback archive record prevents a safe storage check.' }];
      return [];
    })
    .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''))));
};

/** Delete only the exact archive record that the user or confirmed save resolved. */
export const deleteOwnerPreviewFeedbackArchive = async (record: any) => {
  if (!record || typeof record.id !== 'string' || !hasId(record.actorId)
      || typeof record.runtimeId !== 'string' || !record.runtimeId
      || !Number.isSafeInteger(record.generation) || record.generation < 1
      || typeof record.raw !== 'string') return false;
  return enqueueForRecord(record.id, async () => {
    const database = await openDatabase();
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();
    const deleted = await transactionResult(transaction, request, (rows: any) => {
      const allRows = Array.isArray(rows) ? rows : [];
      const current = allRows.find(row => row.id === record.id);
      const coordination = scanCoordinationRecords(allRows, record.actorId);
      if (!coordination.complete || coordination.records.some(row => row.coordinationKind === 'lease'
          && row.archiveId === record.id && row.archiveGeneration === record.generation)) return false;
      if (current?.id !== record.id || current?.actorId !== record.actorId
          || current?.runtimeId !== record.runtimeId || current?.generation !== record.generation
          || current?.raw !== record.raw) return false;
      store.delete(current.id);
      return true;
    });
    if (deleted && record.runtimeId === getOwnerPreviewFeedbackArchiveRuntimeId()) {
      clearMirrorFailure({ actorId: record.actorId, rootId: record.rootId, boardId: record.boardId,
        kind: record.kind, scopeId: record.scopeId, threadId: record.threadId, messageId: record.messageId });
    }
    if (deleted) dispatchArchiveChange(record.actorId);
    return deleted;
  });
};

/** Clear an exact coordinated request only after server acceptance and refresh confirmation. */
export const clearAcknowledgedOwnerPreviewFeedback = async ({
  archive, lease, raw, snapshotSequence, confirmation
}: any = {}) => {
  if (!archive || archive.invalid || archive.archiveVersion !== ARCHIVE_RECORD_VERSION
      || typeof archive.id !== 'string' || archive.raw !== raw
      || !Number.isSafeInteger(archive.generation) || archive.generation < 1
      || !isSnapshotSequence(snapshotSequence) || archive.snapshotSequence !== snapshotSequence
      || !lease || lease.recordType !== COORDINATION_RECORD_TYPE || lease.coordinationKind !== 'lease'
      || !Number.isSafeInteger(lease.generation) || lease.generation < 1
      || typeof confirmation?.mutationId !== 'string' || !confirmation.mutationId
      || confirmation.mutationId.length > 200 || confirmation?.outcome !== 'server-accepted'
      || confirmation?.refreshConfirmed !== true) return false;
  const input = {
    actorId: archive.actorId, rootId: archive.rootId, boardId: archive.boardId,
    kind: archive.kind, scopeId: archive.scopeId ?? null,
    threadId: archive.threadId ?? null, messageId: archive.messageId ?? null, raw
  };
  if (!validInput(input) || !sameFeedbackSlot(archive, input)
      || leaseMatchesArchiveInput(lease, input) !== true
      || archive.actorId !== lease.actorId || archive.runtimeId !== lease.runtimeId
      || archive.id !== lease.archiveId || archive.generation !== lease.archiveGeneration
      || lease.snapshotSequence !== snapshotSequence) return false;
  const parsedRequest = input.kind === 'edit'
    ? parseOwnerPreviewEditRaw(raw, input.actorId, input.rootId, input.boardId,
      input.threadId, input.messageId, input.scopeId || null)
    : parseOwnerPreviewFeedbackRaw(raw, input.actorId, input.rootId, input.boardId, input.kind, input.scopeId);
  if (parsedRequest.invalid || !parsedRequest.request || parsedRequest.rejected === true
      || parsedRequest.request.mutationId !== confirmation.mutationId) return false;

  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.getAll();
  let deleted;
  try {
    deleted = await transactionResult(transaction, request, (rows: any) => {
      const allRows = Array.isArray(rows) ? rows : [];
      const coordination = scanCoordinationRecords(allRows, input.actorId);
      if (!coordination.complete) return false;
      const archives = actorArchiveRows(allRows, input.actorId);
      if (!archives.complete) return false;
      const currentArchive = allRows.find(row => row.id === archive.id);
      const inspected = currentArchive && inspectStoredRecord(currentArchive);
      const currentLeaseRow = allRows.find(row => row.id === lease.id);
      const currentLease = currentLeaseRow && parseCoordinationRecord(currentLeaseRow);
      if (!inspected || inspected.invalid || inspected.archiveVersion !== ARCHIVE_RECORD_VERSION
          || inspected.generation !== archive.generation || inspected.raw !== raw
          || inspected.snapshotSequence !== snapshotSequence || !sameFeedbackSlot(inspected, input)
          || !currentLease || currentLease.invalid || currentLease.coordinationKind !== 'lease'
          || currentLease.actorId !== lease.actorId || currentLease.runtimeId !== lease.runtimeId
          || currentLease.token !== lease.token || currentLease.generation !== lease.generation
          || currentLease.archiveId !== inspected.id
          || currentLease.archiveGeneration !== inspected.generation
          || currentLease.snapshotSequence !== snapshotSequence || !sameFeedbackSlot(currentLease, input)) return false;
      if (archives.records.some(row => row.id !== inspected.id && sameFeedbackSlot(row, input))
          || coordination.records.some(row => row.coordinationKind === 'lease'
            && row.id !== currentLease.id && sameFeedbackSlot(row, input))) return false;
      const scope = archivedRecordScope(inspected);
      if (!scope || coordination.records.some(row => row.coordinationKind === 'barrier'
          && scopeIntersectsTargets(scope, row.targets))) return false;
      store.delete(inspected.id);
      store.delete(currentLease.id);
      return true;
    });
  } catch (error: any) {
    markMirrorFailed(input, error);
    throw error;
  }
  if (deleted) {
    latestLeaseById.delete(lease.id);
    generationBySlot.delete(archive.id);
    clearMirrorFailure(input);
    dispatchArchiveChange(input.actorId);
    dispatchCoordinationChange(input.actorId);
  }
  return deleted;
};

/** Remove one exact unsent draft and its lease after an explicit user discard. */
export const discardOwnerPreviewFeedbackDraft = async ({
  archive, lease, raw, snapshotSequence, confirmation
}: any = {}) => {
  if (!['discard-draft', 'discard-rejected-request'].includes(confirmation?.action) || !archive || archive.invalid
      || archive.archiveVersion !== ARCHIVE_RECORD_VERSION || archive.raw !== raw
      || !Number.isSafeInteger(archive.generation) || archive.generation < 1
      || !isSnapshotSequence(snapshotSequence) || archive.snapshotSequence !== snapshotSequence
      || !lease || lease.recordType !== COORDINATION_RECORD_TYPE || lease.coordinationKind !== 'lease'
      || !Number.isSafeInteger(lease.generation) || lease.generation < 1) return false;
  const input = { actorId: archive.actorId, rootId: archive.rootId, boardId: archive.boardId,
    kind: archive.kind, scopeId: archive.scopeId ?? null, threadId: archive.threadId ?? null,
    messageId: archive.messageId ?? null, raw };
  if (!validInput(input) || !sameFeedbackSlot(archive, input)
      || leaseMatchesArchiveInput(lease, input) !== true
      || archive.actorId !== lease.actorId || archive.runtimeId !== lease.runtimeId
      || archive.id !== lease.archiveId || archive.generation !== lease.archiveGeneration
      || lease.snapshotSequence !== snapshotSequence) return false;
  const parsed = input.kind === 'edit'
    ? parseOwnerPreviewEditRaw(raw, input.actorId, input.rootId, input.boardId,
      input.threadId, input.messageId, input.scopeId || null)
    : parseOwnerPreviewFeedbackRaw(raw, input.actorId, input.rootId, input.boardId, input.kind, input.scopeId);
  if (parsed.invalid || parsed.outcomeUnknown === true
      || confirmation.action === 'discard-draft' && parsed.request
      || confirmation.action === 'discard-rejected-request' && (!parsed.request || parsed.rejected !== true)) return false;

  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.getAll();
  const deleted = await transactionResult(transaction, request, (rows: any) => {
    const allRows = Array.isArray(rows) ? rows : [];
    const coordination = scanCoordinationRecords(allRows, input.actorId);
    const archives = actorArchiveRows(allRows, input.actorId);
    if (!coordination.complete || !archives.complete) return false;
    const currentArchiveRow = allRows.find(row => row.id === archive.id);
    const currentArchive = currentArchiveRow && inspectStoredRecord(currentArchiveRow);
    const currentLeaseRow = allRows.find(row => row.id === lease.id);
    const currentLease = currentLeaseRow && parseCoordinationRecord(currentLeaseRow);
    if (!currentArchive || currentArchive.invalid || currentArchive.archiveVersion !== ARCHIVE_RECORD_VERSION
        || currentArchive.generation !== archive.generation || currentArchive.raw !== raw
        || currentArchive.snapshotSequence !== snapshotSequence || !sameFeedbackSlot(currentArchive, input)
        || !currentLease || currentLease.invalid || currentLease.coordinationKind !== 'lease'
        || currentLease.actorId !== lease.actorId || currentLease.runtimeId !== lease.runtimeId
        || currentLease.token !== lease.token || currentLease.generation !== lease.generation
        || currentLease.archiveId !== currentArchive.id || currentLease.archiveGeneration !== currentArchive.generation
        || currentLease.snapshotSequence !== snapshotSequence || !sameFeedbackSlot(currentLease, input)) return false;
    if (archives.records.some(row => row.id !== currentArchive.id && sameFeedbackSlot(row, input))
        || coordination.records.some(row => row.coordinationKind === 'lease'
          && row.id !== currentLease.id && sameFeedbackSlot(row, input))) return false;
    const scope = archivedRecordScope(currentArchive);
    if (!scope || coordination.records.some(row => row.coordinationKind === 'barrier'
        && scopeIntersectsTargets(scope, row.targets))) return false;
    store.delete(currentArchive.id);
    store.delete(currentLease.id);
    return true;
  });
  if (deleted) {
    latestLeaseById.delete(lease.id);
    generationBySlot.delete(archive.id);
    clearMirrorFailure(input);
    dispatchArchiveChange(input.actorId);
    dispatchCoordinationChange(input.actorId);
  }
  return deleted;
};
