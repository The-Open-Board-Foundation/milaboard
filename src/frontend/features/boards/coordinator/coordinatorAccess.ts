import { isValidCloneEntityId } from '../cloneIntents';
import { clone } from './coordinatorBoardCache';
import {
  createBoardReferenceAccessProjection, applyBoardReferenceAccessProjection,
  mergeProjectedBoardReferenceMetadata
} from '../boardReferenceMetadata';
import type { CoordinatorRuntime } from './coordinatorTypes';
import type { CoordinatorCache } from './coordinatorCache';
import type { CoordinatorPersistence } from './coordinatorPersistence';
import type { CoordinatorScheduler } from './coordinatorScheduler';

export function createCoordinatorAccess(
  runtime: CoordinatorRuntime,
  cache: CoordinatorCache,
  persistence: CoordinatorPersistence,
  scheduler: CoordinatorScheduler
) {
  const { boards, state, interactionOwners, dirtyBoardIds, deltaItemArrays } = runtime;
  const { dirty, boardKey, applyInteractionRollback, clearRemotePayload } = cache;
  const { update, pruneHistoryForBoardSet } = persistence;
  const { schedule } = scheduler;

  const byStableId = (id: any, shared: any) => [...boards.entries()].find(([, board]) => board.stableId === id && (shared === undefined || board.shared === shared));
  const boardRole = (board: any) => {
    if (!board) return null;
    if (Object.prototype.hasOwnProperty.call(board, 'accessRole')) return board.accessRole;
    if (Object.prototype.hasOwnProperty.call(board.payload || {}, 'accessRole')) return board.payload.accessRole;
    return board.shared ? null : 'owner';
  };
  const boardAllowed = (board: any) => ['owner', 'editor'].includes(boardRole(board))
    && !board.payload?.readOnly && !board.payload?.trashed;
  const getPendingAccess = (sent: any) => {
    if (!sent) return { requestBoard: null, operations: [], affectedEntries: [], allowCrossNamespace: false, rootOwnerId: null, accessDenied: true };
    const requestBoard = boards.get(sent.root);
    const operations = Array.isArray(sent.body.operations) ? sent.body.operations : [];
    const revisionKeys = Object.keys(sent.body.boardRevisions || {});
    const capturedKeys = sent.kind === 'edit' ? Object.keys(sent.captured || {}) : [];
    const affected = new Set<any>([
      sent.root,
      ...capturedKeys,
      ...revisionKeys,
      ...operations.flatMap((operation: any) => [operation.boardId, operation.toBoardId].filter(Boolean))
    ]);
    const allowCrossNamespace = operations.some((operation: any) => operation.type === 'item.restoreTo')
      || sent.kind === 'undo' || sent.kind === 'redo';
    const rootOwnerId = requestBoard?.payload?.ownerUserId;
    const affectedEntries = [...affected].map(key => {
      const matches = [...boards.entries()].filter(([id, board]) => (
        id === key || board.requestId === key || board.stableId === key
      ));
      const eligible = allowCrossNamespace
        ? matches.filter(([, board]) => typeof rootOwnerId === 'string'
          && board.payload?.ownerUserId === rootOwnerId
          && ['owner', 'editor'].includes(boardRole(board)))
        : matches.filter(([, board]) => !requestBoard || board.shared === requestBoard.shared);
      const preferredNamespace = eligible.filter(([, board]) => !requestBoard || board.shared === requestBoard.shared);
      const candidates = preferredNamespace.length ? preferredNamespace : eligible;
      const exact = candidates.filter(([id]) => id === key);
      if (exact.length === 1) return exact[0];
      if (exact.length > 1) return undefined;
      return candidates.length === 1 ? candidates[0] : undefined;
    });
    const accessDenied = affectedEntries.some(entry => {
      const board = entry?.[1];
      if (!board) return true;
      if (sent.kind === 'edit' || board === requestBoard) return !boardAllowed(board);
      return !['owner', 'editor'].includes(boardRole(board));
    }) || (allowCrossNamespace && affectedEntries.some(entry => entry?.[1]?.payload?.ownerUserId !== rootOwnerId));
    return { requestBoard, operations, affectedEntries, allowCrossNamespace, rootOwnerId, accessDenied };
  };
  const historyAllowed = (board: any) => ['owner', 'editor'].includes(boardRole(board))
    && !board.payload?.trashed && (!board.payload?.readOnly || board.payload?.containerMode === 'column');
  const setAccess = (board: any, role: any, metadata: Record<string, any> = {}) => {
    const previousRole = boardRole(board);
    const previousMode = board.payload?.containerMode || 'board';
    const containerMode = metadata.containerMode ?? previousMode;
    const accessRole = role || null;
    const previousTrashed = Boolean(board.payload?.trashed);
    const previousReadOnly = Boolean(board.payload?.readOnly || previousTrashed);
    const trashed = metadata.trashed === undefined ? previousTrashed : Boolean(metadata.trashed);
    const readOnly = (metadata.readOnly === undefined ? previousReadOnly : Boolean(metadata.readOnly)) || trashed;
    if (board.accessRole === accessRole && board.payload?.accessRole === accessRole
        && board.payload?.containerMode === containerMode && board.payload?.trashed === trashed
        && board.payload?.readOnly === readOnly) return false;
    board.accessRole = accessRole;
    const representationChanged = containerMode !== previousMode
      && ['owner', 'editor'].includes(role) && role === previousRole
      && !trashed && !previousTrashed && readOnly === (containerMode === 'column')
      && previousReadOnly === (previousMode === 'column');
    if (role !== previousRole || trashed !== previousTrashed || (readOnly !== previousReadOnly && !representationChanged)) {
      board.accessGeneration = (board.accessGeneration || 0) + 1;
    }
    board.payload = {
      ...board.payload,
      readOnly,
      containerMode,
      trashed,
      accessRole
    };
    return true;
  };
  const cloneSourceRecords = (entries: any, sourceOf: (entry: any) => any) => {
    if (Array.isArray(entries)) return entries.map(entry => [entry?.itemId, sourceOf(entry)]);
    return entries && typeof entries === 'object' ? Object.entries<any>(entries) : null;
  };
  const cloneSourcesChanged = (current: any, next: any, same: (a: any, b: any) => boolean) =>
    Object.entries<any>(next).some(([entityId, source]) => !same(current?.[entityId], source))
    || Object.keys(current || {}).some(entityId => !Object.hasOwn(next, entityId));
  const storeCloneSources = (key: any, board: any, field: string, records: any[], ownerUserId: string, config: any) => {
    const current = board[field];
    const next = Object.assign(Object.create(null), current || {});
    for (const [entityId, source] of records) {
      if (!isValidCloneEntityId(entityId) || !config.isValid(entityId, source, ownerUserId)) {
        throw new Error(config.invalidMessage);
      }
      if (next[entityId] && !config.same(next[entityId], source)) throw new Error(config.conflictMessage);
      next[entityId] = clone(source);
    }
    const changed = config.alwaysInvalidate || cloneSourcesChanged(current, next, config.same);
    board[field] = next;
    if (changed && state.flight?.cloneManifestPending && Object.hasOwn(state.flight.captured || {}, key)) {
      state.flight = null;
      if (state.status !== 'conflict') { state.status = dirty() ? 'saving' : 'saved'; state.error = ''; }
    }
    update();
    if (dirty()) schedule();
  };
  const registerCloneSources = (id: any, entries: any, field: string, config: any) => {
    const key = boardKey(id);
    const board = boards.get(key);
    if (!board || !boardAllowed(board)) throw new Error(config.rejectMessage);
    const ownerUserId = board.payload?.ownerUserId;
    if (typeof ownerUserId !== 'string') throw new Error(config.ownerMessage);
    const records = cloneSourceRecords(entries, config.sourceOf || ((entry: any) => entry?.source));
    if (!records?.length) throw new Error(config.emptyMessage);
    storeCloneSources(key, board, field, records, ownerUserId, config);
    return records.length;
  };
  const rollbackLostBoardAccess = (key: any, board: any) => {
    for (const owner of interactionOwners.values()) {
      if (owner.boardKey === key) applyInteractionRollback(key, board, owner.interaction);
    }
    if (state.status !== 'conflict') state.status = dirty() || state.flight ? 'saving' : 'saved';
  };
  const isHistoryFlightParticipant = (board: any) => (state.flight?.kind === 'undo' || state.flight?.kind === 'redo')
    && Object.hasOwn(state.flight.body.boardRevisions || {}, board.stableId) && historyAllowed(board);
  const lostAccessHasPendingEdits = (key: any, board: any) => dirtyBoardIds.has(key)
    || Boolean(state.flight?.captured?.[key] && !isHistoryFlightParticipant(board));
  const markAccess = (id: any, role: any, metadata: Record<string, any> = {}, persistRelatedChanges = false) => {
    const key = boardKey(id);
    const board = boards.get(key);
    if (!board) return;
    const wasAllowed = boardAllowed(board);
    const accessChanged = setAccess(board, role === undefined ? boardRole(board) : role, metadata);
    if (accessChanged && board.remoteAccessGeneration !== (board.accessGeneration || 0)) clearRemotePayload(board);
    if (wasAllowed && !boardAllowed(board)) rollbackLostBoardAccess(key, board);
    const historyChanged = (role === null || !historyAllowed(board)) && pruneHistoryForBoardSet([board.stableId]);
    if (wasAllowed && !boardAllowed(board) && lostAccessHasPendingEdits(key, board)) {
      state.status = 'conflict';
      state.error = 'Board access changed. Your edits are still in this tab.';
    }
    if (accessChanged || historyChanged || persistRelatedChanges) update();
  };
  const projectSharedPayload = (board: any, source: any, { refreshEqual = false }: any = {}) => {
    if (!board?.shared || !source || !Number.isSafeInteger(source.revision)) {
      return { payload: source, projection: board?.payload?.referenceAccessProjection };
    }
    let projection = board.payload?.referenceAccessProjection;
    if (!projection || source.revision > projection.revision
        || (refreshEqual && source.revision === projection.revision)) {
      projection = createBoardReferenceAccessProjection(source) || projection;
    }
    if (!projection || source.revision > projection.revision
        || (deltaItemArrays.has(source.items) && source.referenceAccessProjection === projection)) {
      return { payload: source, projection };
    }
    const payload = { ...source, items: clone(source.items || []), referenceAccessProjection: projection };
    applyBoardReferenceAccessProjection(payload.items, projection);
    const metadata = mergeProjectedBoardReferenceMetadata(board.payload, source, projection);
    return {
      payload: {
        ...payload,
        childCounts: metadata.childCounts,
        childRevisions: metadata.childRevisions,
        referenceAccessProjection: projection
      },
      projection
    };
  };
  const accessGenerationSnapshot = (participants: Iterable<string>) => Object.fromEntries(
    [...participants].map(key => [key, boards.get(key).accessGeneration || 0])
  );

  return {
    boardAllowed,
    byStableId,
    projectSharedPayload,
    boardRole,
    accessGenerationSnapshot,
    getPendingAccess,
    markAccess,
    registerCloneSources,
    storeCloneSources
  };
}

export type CoordinatorAccess = ReturnType<typeof createCoordinatorAccess>;
