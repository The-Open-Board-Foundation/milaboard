import { createCoordinatorRecoveryWriter } from '../coordinatorRecoveryStore';
import { RECOVERY_VERSION } from '../recovery';
import { BOARD_OPERATION_PROTOCOL_VERSION } from '../../../../shared/config/boardProtocol';
import { createId } from '../../../../shared/id';
import { createCoordinatorUndoHistory } from '../coordinatorUndoHistory';
import { api } from '../../../lib/api';
import { boardPathFor } from '../../../../shared/api/routes';
import { clone } from './coordinatorBoardCache';
import type { CoordinatorRuntime } from './coordinatorTypes';
import type { CoordinatorCache } from './coordinatorCache';

const MAX_RECENT_CLEAN_BOARDS = 8;

export function createCoordinatorPersistence(
  runtime: CoordinatorRuntime,
  cache: CoordinatorCache
) {
  const {
    pendingTaskCutSettlements, past, state, actor, recoveryInvalid, storageReadable,
    interactionTokens, listeners, storageKey, recoveryRuntimeId, dirtyBoardIds, future, boards,
    interactionOwners, recentBoards, legacyRecoveryRecords, invalidRecoveryRaw
  } = runtime;
  const { hasUnresolvedRecovery, boardKey, refreshDirty } = cache;

  const settleTaskCut = (mutationId: any, committed: any) => {
    const settlement = pendingTaskCutSettlements.get(mutationId);
    if (!settlement) return;
    pendingTaskCutSettlements.delete(mutationId);
    settlement.resolve(committed);
  };
  const reconcileTaskCutSettlements = () => {
    for (const mutationId of pendingTaskCutSettlements.keys()) {
      if (past.some((entry: any) => entry.mutationId === mutationId)) settleTaskCut(mutationId, true);
      else if (state.status === 'conflict') settleTaskCut(mutationId, 'conflict');
      else if (!state.flight && !state.running && !state.historyBusy) settleTaskCut(mutationId, false);
    }
  };

  const persist = (force = false) => {
    if (!actor || state.discardingForReload) return;
    if (recoveryInvalid || !storageReadable) return;
    if (interactionTokens.size > 0 && !force) {
      const wait = Math.max(0, 250 - (Date.now() - state.lastCheckpointAt));
      if (state.checkpointTimer === null) {
        state.checkpointTimer = setTimeout(() => {
          state.checkpointTimer = null;
          persist(true);
          emit();
        }, wait);
      }
      return;
    }
    if (state.checkpointTimer !== null) clearTimeout(state.checkpointTimer);
    state.checkpointTimer = null;
    state.lastCheckpointAt = Date.now();
    state.itemRecovery = null;
    recoveryWriter.write(JSON.stringify(recoveryEnvelope()), hasUnresolvedRecovery());
  };
  const emit = () => { reconcileTaskCutSettlements(); state.version += 1; for (const listener of listeners) listener(); };
  const recoveryWriter = createCoordinatorRecoveryWriter({ actor, storageKey, runtimeId: recoveryRuntimeId, emit });
  const requiredBoardKeys = () => {
    const keys = new Set(dirtyBoardIds);
    const identities = new Set<string>();
    for (const entry of [...past, ...future]) {
      keys.add(entry.root);
      for (const id of entry.boardIds) identities.add(id);
    }
    if (state.flight) {
      keys.add(state.flight.root);
      for (const key of Object.keys(state.flight.captured || {})) keys.add(key);
      for (const key of Object.keys(state.flight.accessGenerations || {})) keys.add(key);
      for (const id of Object.keys(state.flight.body.boardRevisions || {})) identities.add(id);
      for (const operation of state.flight.body.operations || []) {
        if (operation.boardId) identities.add(operation.boardId);
        if (operation.toBoardId) identities.add(operation.toBoardId);
      }
    }
    // Keep aliases together so history and pending access checks see the same revisions.
    for (const key of keys) {
      const board = boards.get(key);
      if (board) identities.add(board.stableId);
    }
    for (const [key, board] of boards) {
      if (identities.has(key) || identities.has(board.stableId) || identities.has(board.requestId)) keys.add(key);
    }
    return keys;
  };
  const trimBoardCache = () => {
    const keep = requiredBoardKeys();
    if (state.viewedBoardKey) keep.add(state.viewedBoardKey);
    for (const owner of interactionOwners.values()) keep.add(owner.boardKey);
    // Retain a small cache for navigation and commands that register another board.
    let cached = 0;
    for (const key of [...recentBoards].reverse()) {
      if (keep.has(key)) continue;
      if (cached < MAX_RECENT_CLEAN_BOARDS) {
        cached += 1;
        continue;
      }
      boards.delete(key);
      recentBoards.delete(key);
    }
  };
  const recoveryEnvelope = () => {
    const keep = requiredBoardKeys();
    return {
      version: RECOVERY_VERSION, protocolVersion: BOARD_OPERATION_PROTOCOL_VERSION, protocolBlocked: state.protocolBlocked,
      boards: [...boards].filter(([key]) => keep.has(key)),
      flight: state.flight ? { ...state.flight, serializedBody: undefined } : null, status: state.status, error: state.error, past, future
    };
  };
  const update = () => { state.itemRecovery = null; persist(); emit(); };
  const persistItemEdit = (key: string, board: any, index: number) => {
    if (recoveryInvalid || !storageReadable || state.discardingForReload || interactionTokens.size > 0) {
      update();
      return;
    }
    // Only the edited card can change between consecutive checkpoints.
    // Keep the exact recovery format and reuse the serialized board data.
    let snapshot = state.itemRecovery;
    if (!snapshot || snapshot.board !== board || snapshot.index !== index) {
      const placeholder = createId(32);
      const marker = JSON.stringify(placeholder);
      const envelope = recoveryEnvelope();
      const raw = JSON.stringify({
        ...envelope,
        boards: envelope.boards.map(([id, entry]) => id === key
          ? [id, { ...entry, desired: entry.desired.map((item: any, position: number) => position === index ? placeholder : item) }]
          : [id, entry])
      });
      const offset = raw.indexOf(marker);
      if (offset === -1 || offset !== raw.lastIndexOf(marker)) {
        update();
        return;
      }
      snapshot = { board, index, prefix: raw.slice(0, offset), suffix: raw.slice(offset + marker.length) };
      state.itemRecovery = snapshot;
    }
    state.lastCheckpointAt = Date.now();
    recoveryWriter.write(snapshot.prefix + JSON.stringify(board.desired[index]) + snapshot.suffix, true);
    emit();
  };
  const { pruneHistoryAtFloor, pruneHistoryForBoardSet } = createCoordinatorUndoHistory(past, future, boards);
  let startupHistoryPruned = false;
  for (const board of boards.values()) {
    startupHistoryPruned = pruneHistoryAtFloor(board.payload) || startupHistoryPruned;
    startupHistoryPruned = pruneHistoryAtFloor(board.remotePayload) || startupHistoryPruned;
  }
  if (startupHistoryPruned) update();
  const failDiscard = (message: string) => {
    state.error = message;
    state.status = 'conflict';
    update();
  };
  const discardLegacyRecovery = () => {
    const legacyRecord = legacyRecoveryRecords[0];
    try {
      if (sessionStorage.getItem(legacyRecord.key) !== legacyRecord.raw) {
        failDiscard(`Legacy recovery data v${legacyRecord.version} changed in browser storage. Reload before discarding it.`);
        return;
      }
      sessionStorage.removeItem(legacyRecord.key);
      state.discardingForReload = true;
      state.active = false;
      clearTimeout(state.timer);
      if (state.checkpointTimer !== null) clearTimeout(state.checkpointTimer);
      state.checkpointTimer = null;
      window.location.reload();
    } catch {
      state.discardingForReload = false;
      failDiscard('Browser storage is unavailable. Legacy recovery data could not be cleared.');
    }
  };
  const discardProtocolBlockedRecovery = () => {
    state.recovering = true;
    const wasActive = state.active;
    clearTimeout(state.timer);
    if (!recoveryInvalid) persist(true);
    if (!recoveryInvalid && recoveryWriter.storageWriteWarning) {
      state.recovering = false;
      failDiscard('Local recovery is not durable. Keep this tab open; it cannot be cleared or reloaded safely.');
      return;
    }
    try {
      sessionStorage.removeItem(storageKey);
      state.discardingForReload = true;
      state.active = false;
      state.protocolCheckGeneration += 1;
      if (state.checkpointTimer !== null) clearTimeout(state.checkpointTimer);
      state.checkpointTimer = null;
      window.location.reload();
    } catch {
      state.discardingForReload = false;
      state.active = wasActive;
      failDiscard('Browser storage is unavailable. These saved changes could not be cleared.');
    } finally { state.recovering = false; }
  };
  const discardInvalidRecovery = () => {
    try {
      if (sessionStorage.getItem(storageKey) !== invalidRecoveryRaw) {
        failDiscard('Recovery data changed in browser storage. Reload before discarding it.');
        return;
      }
      sessionStorage.removeItem(storageKey);
      window.location.reload();
    } catch {
      failDiscard('Browser storage is unavailable. It could not be cleared.');
    }
  };
  // Read every affected board before discarding the unresolved mutation.
  async function fetchReloadPayloads() {
    const payloads: any[] = [];
    const fetchedKeys = new Set<any>();
    for (const [id, board] of boards) {
      const key = boardKey(id);
      if (fetchedKeys.has(key)) continue;
      fetchedKeys.add(key);
      try {
        const payload = await api.get(boardPathFor(id.startsWith('shared:'), board.requestId || id));
        payloads.push([key, payload]);
      } catch (cause: any) {
        if (id.startsWith('shared:') && (cause.status === 403 || cause.status === 404)) continue;
        throw cause;
      }
    }
    return payloads;
  }
  const registerReloadedBoard = (id: any, payload: any) => {
    const shared = id.startsWith('shared:');
    const stableId = payload.sharedBoardId || payload.boardId || id;
    const key = shared ? `shared:${stableId}` : stableId;
    const board = {
      baseline: clone(payload.items), desired: clone(payload.items), revision: payload.revision,
      stableId, requestId: stableId, shared, accessRole: payload.accessRole ?? (shared ? null : 'owner'), epoch: payload.operationEpoch, payload,
      cloneSources: {}, commentCloneSources: {}, labelCloneSources: {}, mentionCloneSources: {}, taskAssignmentCloneSources: {}, todoSharedCloneSources: {}, syncedNoteCopies: {}
    };
    boards.set(key, board);
    recentBoards.add(key);
    refreshDirty(key, board);
  };
  async function reloadBoardsFromServer() {
    state.recovering = true;
    clearTimeout(state.timer);
    if (state.running) await state.running;
    try {
      const recoveryVersion = state.version;
      const payloads = await fetchReloadPayloads();
      if (state.version !== recoveryVersion) throw new Error('New local changes were made during reload. Download your work before reloading again.');
      state.flight = null; past.length = 0; future.length = 0; boards.clear(); recentBoards.clear(); dirtyBoardIds.clear();
      for (const [id, payload] of payloads) registerReloadedBoard(id, payload);
      trimBoardCache();
      state.status = 'saved'; state.error = ''; update();
    } catch (cause: any) { state.status = 'conflict'; state.error = cause.message; update(); }
    finally { state.recovering = false; }
  }

  return {
    update,
    pruneHistoryForBoardSet,
    pruneHistoryAtFloor,
    emit,
    settleTaskCut,
    recoveryWriter,
    persist,
    trimBoardCache,
    persistItemEdit,
    actions: {
      exportRecovery() {
        if (!storageReadable && legacyRecoveryRecords.length === 0) return;
        const legacyRecord = legacyRecoveryRecords[0];
        const recovery = legacyRecord
          ? legacyRecord.raw
          : recoveryInvalid
          ? invalidRecoveryRaw || ''
          : JSON.stringify(recoveryEnvelope(), null, 2);
        const blob = new Blob([recovery], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = legacyRecord
          ? `milaboard-unsaved-work-v${legacyRecord.version}.json`
          : 'milaboard-unsaved-work.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      async discardAndReload() {
        if (state.recovering || state.running || state.historyBusy || interactionTokens.size > 0) return;
        if (!storageReadable) {
          failDiscard('Browser storage is unavailable. Recovery data could not be checked safely, so it was not changed.');
          return;
        }
        if (legacyRecoveryRecords.length > 0) discardLegacyRecovery();
        else if (state.protocolBlocked) discardProtocolBlockedRecovery();
        else if (recoveryInvalid) discardInvalidRecovery();
        else await reloadBoardsFromServer();
      },
    }
  };
}

export type CoordinatorPersistence = ReturnType<typeof createCoordinatorPersistence>;
