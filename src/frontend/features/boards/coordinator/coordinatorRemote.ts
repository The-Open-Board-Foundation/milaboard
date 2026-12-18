import { clone, pruneSyncedNoteCopies, CLONE_SOURCE_KINDS } from './coordinatorBoardCache';
import {
  mergeBoardReferenceMetadata, createBoardReferenceAccessProjection,
  mergeProjectedBoardReferenceMetadata, applyBoardReferenceAccessProjection
} from '../boardReferenceMetadata';
import { stageDisjointNoteEdits, diffBoard } from '../coordinatorState';
import { pruneBoardCloneSources } from '../cloneIntents';
import { pruneCommentCloneSources } from '../../../../cards/comment/commentCloneIntents';
import { pruneMentionCloneSources } from '../mentionCloneIntents';
import { pruneLabelCloneSources } from '../../labels/labelCloneIntents';
import { pruneTaskAssignmentCloneSources } from '../taskAssignmentCloneIntents';
import { pruneTodoSharedCloneSources } from '../todoSharedCloneIntents';
import { type BoardDeltaMessage, MAX_BOARD_DELTA_REPLACEMENTS } from '../../../../shared/domain/boardDelta';
import type { CoordinatorRuntime, CoordinatorStore } from './coordinatorTypes';
import type { CoordinatorCache } from './coordinatorCache';
import type { CoordinatorPersistence } from './coordinatorPersistence';
import type { CoordinatorScheduler } from './coordinatorScheduler';
import type { CoordinatorAccess } from './coordinatorAccess';

const payloadHasAccessMetadata = (payload: any) => payload?.accessRole !== undefined
  || payload?.readOnly !== undefined || payload?.trashed !== undefined;

export function createCoordinatorRemote(
  runtime: CoordinatorRuntime,
  cache: CoordinatorCache,
  persistence: CoordinatorPersistence,
  scheduler: CoordinatorScheduler,
  access: CoordinatorAccess,
  getStore: () => CoordinatorStore
) {
  const { deltaItemArrays, interactionTokens, state, boards, dirtyBoardIds, recentBoards } = runtime;
  const { pruneItemCloneSources, clearRemotePayload, refreshDirty, dirty, boardKey } = cache;
  const { pruneHistoryAtFloor, update, trimBoardCache } = persistence;
  const { schedule } = scheduler;
  const { boardRole, projectSharedPayload, boardAllowed, markAccess } = access;

  const adoptRemotePayload = (id: string, board: any, payload: any, desired: any[]) => {
    pruneHistoryAtFloor(payload);
    board.baseline = deltaItemArrays.has(payload.items) ? payload.items : clone(payload.items);
    board.desired = desired;
    board.revision = payload.revision;
    board.payload = { ...board.payload, ...mergeBoardReferenceMetadata(board.payload, payload), accessRole: boardRole(board) };
    pruneItemCloneSources(board);
    board.syncedNoteCopies = pruneSyncedNoteCopies(board.syncedNoteCopies, desired, board.baseline);
    clearRemotePayload(board);
    refreshDirty(id, board);
  };
  const drainRemote = (beforeHistoryCommand = false) => {
    if (interactionTokens.size > 0 || state.flight || state.running || (state.historyBusy && !beforeHistoryCommand)
        || state.recovering || dirty() || state.status === 'conflict') return false;
    let changed = false;
    for (const [id, board] of boards) {
      const latest = board.remotePayload;
      if (!latest || !Number.isSafeInteger(latest.revision)) continue;
      if (pruneHistoryAtFloor(latest)) changed = true;
      if (latest.revision <= board.revision || !boardRole(board)) {
        clearRemotePayload(board);
        continue;
      }
      const { payload } = projectSharedPayload(board, latest);
      const desired = deltaItemArrays.has(payload.items)
        ? payload.items.map((item: any, index: number) => item === board.baseline[index] ? board.desired[index] : clone(item))
        : clone(payload.items);
      adoptRemotePayload(id, board, payload, desired);
      changed = true;
    }
    if (changed) update();
    return changed;
  };

  const remoteMatchesBoard = (board: any, payload: any) => Array.isArray(payload?.items)
    && payload.boardId === board.stableId && (payload.sharedBoardId ?? payload.boardId) === board.stableId
    && typeof payload.ownerUserId === 'string' && payload.ownerUserId === board.payload?.ownerUserId
    && (payload.operationNamespace === undefined || payload.operationNamespace === (board.shared ? 'shared' : 'owner'))
    && Boolean(board.epoch) && payload.operationEpoch === board.epoch;
  const remoteCanRebase = (board: any, payload: any) => remoteMatchesBoard(board, payload)
    && boardAllowed(board) && payload.accessRole === boardRole(board) && !payload.readOnly && !payload.trashed
    && (payload.containerMode || 'board') === (board.payload?.containerMode || 'board')
    && board.remoteAccessGeneration === (board.accessGeneration || 0)
    && Number.isSafeInteger(payload.revision) && payload.revision > board.revision;
  const collaborationConflict = () => Object.assign(
    new Error('Someone else changed the same item. Your edits are still in this tab.'), { status: 409 });

  const preflightRemoteEdits = () => {
    const changed = [...boards].filter(([id]) => dirtyBoardIds.has(id));
    const pending = changed.find(([, board]) => board.remotePayload?.revision > board.revision
      || board.rejectedBaseRevision === board.revision);
    if (!pending) return;
    const [id, board] = pending;
    const latest = board.remotePayload;
    if (changed.length !== 1 || !remoteCanRebase(board, latest) || board.archiveImportPending
        || [...boards.values()].some(other => other !== board && other.stableId === board.stableId)
        || CLONE_SOURCE_KINDS.some(({ field }) => Object.keys(board[field] || {}).length)
        || Object.keys(board.syncedNoteCopies || {}).length) throw collaborationConflict();
    const { payload } = projectSharedPayload(board, latest);
    const desired = stageDisjointNoteEdits(board.baseline, board.desired, payload.items);
    if (!desired) throw collaborationConflict();
    const operations = diffBoard(id, { baseline: payload.items, desired, revision: payload.revision });
    if (!operations.length || operations.some(operation => operation.type !== 'item.patch'
        || Object.keys(operation.changes).length !== 1 || !Object.hasOwn(operation.changes, 'data')
        || !Number.isSafeInteger(operation.expectedItemRevision))) throw collaborationConflict();
    adoptRemotePayload(id, board, payload, desired);
    update();
  };

  const hasPendingLocalWork = () => interactionTokens.size > 0 || state.flight || state.running || dirty() || state.historyBusy
    || state.recovering || state.status === 'conflict';
  const applyRemoteProjection = (board: any, payload: any) => {
    const projected = projectSharedPayload(board, payload, { refreshEqual: true });
    if (projected.projection) board.payload.referenceAccessProjection = projected.projection;
    return projected.payload;
  };
  const mergeRemoteReferenceMetadata = (board: any, payload: any) => {
    const mergedMetadata = mergeBoardReferenceMetadata(board.payload, payload);
    board.payload = { ...board.payload, childCounts: mergedMetadata.childCounts, childRevisions: mergedMetadata.childRevisions };
  };
  const queueRemotePayload = (board: any, payload: any) => {
    if (boardRole(board) && (!board.remotePayload || payload.revision >= board.remotePayload.revision)) {
      board.remotePayload = deltaItemArrays.has(payload.items) ? payload : clone(payload);
      board.remoteAccessGeneration = board.accessGeneration || 0;
    }
  };
  async function applyRemoteRevision(board: any, payload: any, historyPruned: any) {
    const needsFlush: any = hasPendingLocalWork();
    if (!Number.isSafeInteger(payload?.revision) || payload.revision <= board.revision) {
      if (state.flight && needsFlush && state.status !== 'conflict') await getStore().flush();
      if (historyPruned) update();
      return;
    }
    queueRemotePayload(board, payload);
    update();
    if (needsFlush) {
      if (state.status !== 'conflict') await getStore().flush();
      if (hasPendingLocalWork()) return;
    }
    drainRemote();
  }
  const registeredBoardKey = (id: any, routeKey: string, payload: any) => {
    const shared = routeKey.startsWith('shared:');
    const stableId = payload.sharedBoardId || payload.boardId || id;
    return { shared, stableId, key: shared ? `shared:${stableId}` : stableId };
  };
  const projectRegisteredPayload = (existing: any, shared: boolean, payload: any) => {
    if (existing) {
      const projected = projectSharedPayload(existing, payload);
      if (projected.projection) existing.payload.referenceAccessProjection = projected.projection;
      return projected.payload;
    }
    if (shared) return { ...payload, referenceAccessProjection: createBoardReferenceAccessProjection(payload) };
    return payload;
  };
  const createRegisteredBoard = ({ stableId, shared }: any, payload: any, existing: any) => {
    const items = payload.items || [];
    return {
      baseline: clone(items), desired: clone(items), revision: payload.revision,
      stableId, requestId: stableId, shared, accessRole: payload.accessRole ?? (shared ? null : 'owner'), epoch: payload.operationEpoch,
      payload: shared ? { ...payload, referenceAccessProjection: createBoardReferenceAccessProjection(payload) } : payload,
      cloneSources: pruneBoardCloneSources(existing?.cloneSources, items, items),
      commentCloneSources: pruneCommentCloneSources(existing?.commentCloneSources, items, items),
      mentionCloneSources: pruneMentionCloneSources(existing?.mentionCloneSources, items, items),
      labelCloneSources: pruneLabelCloneSources(existing?.labelCloneSources, items, items),
      taskAssignmentCloneSources: pruneTaskAssignmentCloneSources(existing?.taskAssignmentCloneSources, items, items),
      todoSharedCloneSources: pruneTodoSharedCloneSources(existing?.todoSharedCloneSources, items, items)
    };
  };
  const registeredBoardHasPendingWork = (key: any) => interactionTokens.size > 0 || state.flight || state.running || state.historyBusy
    || state.recovering || dirtyBoardIds.has(key);
  const queueRegisteredPayload = (existing: any, payload: any) => {
    if (payload.revision > existing.revision) queueRemotePayload(existing, payload);
  };

  return {
    drainRemote,
    collaborationConflict,
    remoteCanRebase,
    remoteMatchesBoard,
    preflightRemoteEdits,
    actions: {
      // Queue remote state behind local durable work. This prevents a socket
      // snapshot from replacing edits that are still waiting for confirmation.
      async applyRemotePayload(id: any, payload: any) {
        const key = boardKey(id);
        const board = boards.get(key);
        if (!board) { getStore().registerBoard(key, payload); return; }
        payload = applyRemoteProjection(board, payload);
        const historyPruned = pruneHistoryAtFloor(payload);
        mergeRemoteReferenceMetadata(board, payload);
        if (payloadHasAccessMetadata(payload)) markAccess(id, payload.accessRole, payload, true);
        if (payload.revision === board.revision) {
          if (board.shared) {
            getStore().applyReferenceAccessProjection(key, payload);
            return;
          }
          board.payload = { ...board.payload, breadcrumbs: payload.breadcrumbs };
          update();
        }
        await applyRemoteRevision(board, payload, historyPruned);
      },
      applyRemoteDelta(id: string, delta: BoardDeltaMessage, onError: (error: unknown) => void) {
        const key = boardKey(id);
        const board = boards.get(key);
        if (!board || !boardRole(board) || delta.boardId !== board.stableId
            || delta.namespace !== (board.shared ? 'shared' : 'owner')
            || !board.epoch || delta.operationEpoch !== board.epoch
            || !Number.isSafeInteger(delta.baseRevision) || !Number.isSafeInteger(delta.revision)
            || delta.revision !== delta.baseRevision + 1) return false;

        // A newer remote payload can wait here while a local save is in flight.
        // It is already server-confirmed and is the base for the next socket frame.
        const queued = board.remotePayload;
        const confirmed = queued?.revision > board.revision ? queued : null;
        const revision = confirmed?.revision ?? board.revision;
        if (delta.revision <= revision) return true;
        if (delta.baseRevision !== revision || !Array.isArray(delta.replacements)
            || !delta.replacements.length || delta.replacements.length > MAX_BOARD_DELTA_REPLACEMENTS) return false;

        const items = (confirmed?.items ?? board.baseline).slice();
        const positions = new Map<string, number>(items.map((item: any, index: number) => [item.id, index]));
        const seen = new Set<string>();
        for (const replacement of delta.replacements) {
          const index = positions.get(replacement?.id);
          if (index === undefined || seen.has(replacement.id)) return false;
          const previous = items[index];
          if (replacement.type !== previous.type || !Number.isSafeInteger(replacement.revision)
              || replacement.revision <= previous.revision || !replacement.data
              || typeof replacement.data !== 'object' || Array.isArray(replacement.data)) return false;
          seen.add(replacement.id);
          items[index] = replacement;
        }
        const payload = {
          ...(confirmed ?? board.payload), boardId: board.stableId, sharedBoardId: board.stableId,
          revision: delta.revision, items, operationNamespace: delta.namespace
        };
        if (!remoteMatchesBoard(board, payload)) return false;
        if (board.shared) {
          const projection = board.payload.referenceAccessProjection;
          if (!projection || projection.revision > revision) return false;
          // The authorized delta preserves the set of visible references.
          payload.referenceAccessProjection = { ...projection, revision: delta.revision };
          board.payload.referenceAccessProjection = payload.referenceAccessProjection;
        }
        deltaItemArrays.add(items);
        // The confirmed payload is queued before the first awaited flush.
        void applyRemoteRevision(board, payload, pruneHistoryAtFloor(payload)).catch(onError);
        return true;
      },
      registerBoard(id: any, payload: any, viewed = false) {
        state.itemRecovery = null;
        const identity = registeredBoardKey(id, boardKey(id), payload);
        const { key } = identity;
        if (viewed) state.viewedBoardKey = key;
        recentBoards.delete(key);
        recentBoards.add(key);
        const existing = boards.get(key);
        payload = projectRegisteredPayload(existing, identity.shared, payload);
        const historyPruned = pruneHistoryAtFloor(payload);
        if (existing && payloadHasAccessMetadata(payload)) markAccess(key, payload.accessRole, payload);
        if (existing && payload.revision < existing.revision) {
          trimBoardCache();
          if (historyPruned) update();
          return existing.desired;
        }
        if (!existing || !registeredBoardHasPendingWork(key)) {
          const board = createRegisteredBoard(identity, payload, existing);
          boards.set(key, board);
          refreshDirty(key, board);
        }
        else queueRegisteredPayload(existing, payload);
        trimBoardCache();
        if (dirty() || state.flight) { if (state.status !== 'conflict') state.status = 'saving'; schedule(); }
        update();
        return boards.get(key).desired;
      },
      updateBoardMetadata(id: any, payload: any) {
        const board = boards.get(boardKey(id));
        if (!board) return;
        if (payload.accessRole !== undefined || payload.readOnly !== undefined || payload.trashed !== undefined) {
          markAccess(id, payload.accessRole, payload);
        }
      },
      updateBoardReferenceCounts(id: any, childCounts: any, childRevisions: any) {
        const board = boards.get(boardKey(id));
        if (!board || !childCounts || typeof childCounts !== 'object' || Array.isArray(childCounts)) return;
        const incoming = { childCounts, childRevisions };
        const projection = board.payload?.referenceAccessProjection;
        const metadata = mergeBoardReferenceMetadata(board.payload, incoming);
        board.payload = { ...board.payload, ...clone(metadata) };
        if (board.remotePayload) {
          const remoteMetadata = board.shared && projection && board.remotePayload.revision <= projection.revision
            ? mergeProjectedBoardReferenceMetadata(metadata, board.remotePayload, projection)
            : mergeBoardReferenceMetadata(metadata, board.remotePayload);
          board.remotePayload = { ...board.remotePayload, childCounts: remoteMetadata.childCounts, childRevisions: remoteMetadata.childRevisions };
        }
        update();
      },
      applyReferenceAccessProjection(id: any, payload: any) {
        const key = boardKey(id);
        let board = boards.get(key);
        if (!board) {
          getStore().registerBoard(key, payload);
          board = boards.get(key);
          if (!board) return false;
        }
        if (!board.shared || !Number.isSafeInteger(payload?.revision)
            || payload.revision < board.revision) return false;
        const projection = createBoardReferenceAccessProjection(payload);
        if (!projection) return false;
        const previousBaseline = board.baseline;
        board.baseline = clone(previousBaseline);
        applyBoardReferenceAccessProjection(board.baseline, projection);
        board.desired = clone(board.desired);
        applyBoardReferenceAccessProjection(board.desired, projection, previousBaseline);
        const payloadItems = clone(board.payload.items || []);
        applyBoardReferenceAccessProjection(payloadItems, projection);
        board.payload.referenceAccessProjection = projection;
        const metadata = mergeProjectedBoardReferenceMetadata(board.payload, payload, projection);
        board.payload = {
          ...board.payload, items: payloadItems, childCounts: metadata.childCounts, childRevisions: metadata.childRevisions,
          breadcrumbs: payload.breadcrumbs, breadcrumbDetached: payload.breadcrumbDetached
        };
        if (board.remotePayload) {
          if (board.remotePayload.revision <= projection.revision) {
            const projectedRemote = projectSharedPayload(board, board.remotePayload);
            board.remotePayload = projectedRemote.payload;
          } else {
            const merged = mergeBoardReferenceMetadata(board.payload, board.remotePayload);
            board.remotePayload = { ...board.remotePayload, childCounts: merged.childCounts, childRevisions: merged.childRevisions };
          }
        }
        refreshDirty(key, board);
        if (payload.revision > board.revision
            && (!board.remotePayload || payload.revision >= board.remotePayload.revision)) {
          const projectedPayload = { ...payload, items: clone(payload.items || []) };
          applyBoardReferenceAccessProjection(projectedPayload.items, projection);
          queueRemotePayload(board, projectedPayload);
        }
        update();
        if (!dirty() && !state.flight && !state.running) drainRemote();
        return true;
      },
    }
  };
}

export type CoordinatorRemote = ReturnType<typeof createCoordinatorRemote>;
