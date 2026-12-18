import { listRecoveryArchives } from '../features/boards/recoveryArchive';
import { notePlacements } from '../features/boards/coordinatorState';
import {
  equal, clone, findNotePlacement, CLONE_SOURCE_KINDS, sameItem, sameItems, pruneSyncedNoteCopies,
  startupHistoryResetActors
} from '../features/boards/coordinator/coordinatorBoardCache';
import { itemSection } from '../../shared/domain/itemSections';
import { getNoteText } from '../../shared/domain/noteContent';
import { COLUMN_CONVERSION_OPERATION } from '../../shared/domain/columnConversion';
import { NOTE_CONVERT_TYPE_OPERATION } from '../../shared/domain/operationTypes';
import { isValidBoardCloneSource, sameBoardCloneSource, isValidCloneEntityId, pruneBoardCloneSources } from '../features/boards/cloneIntents';
import { isValidCommentCloneSource, sameCommentCloneSource, pruneCommentCloneSources } from '../../cards/comment/commentCloneIntents';
import { isValidTaskAssignmentCloneSource, sameTaskAssignmentCloneSource, pruneTaskAssignmentCloneSources } from '../features/boards/taskAssignmentCloneIntents';
import { isValidTodoSharedCloneSource, sameTodoSharedCloneSource, pruneTodoSharedCloneSources } from '../features/boards/todoSharedCloneIntents';
import { isValidMentionCloneSource, sameMentionCloneSource, pruneMentionCloneSources } from '../features/boards/mentionCloneIntents';
import { isValidLabelCloneSourceForDestination, sameLabelCloneSource, pruneLabelCloneSources } from '../features/labels/labelCloneIntents';
import { pruneRecoveryArchives } from '../features/boards/coordinatorRecoveryStore';
import { useMemo, useSyncExternalStore, useEffect } from 'react';
import { onSaveResume } from '../lib/saveRetry';
import { createCoordinatorRuntime } from '../features/boards/coordinator/coordinatorTypes';
import { createCoordinatorCache } from '../features/boards/coordinator/coordinatorCache';
import { createCoordinatorPersistence } from '../features/boards/coordinator/coordinatorPersistence';
import { createCoordinatorScheduler } from '../features/boards/coordinator/coordinatorScheduler';
import { createCoordinatorAccess } from '../features/boards/coordinator/coordinatorAccess';
import { createCoordinatorFlights } from '../features/boards/coordinator/coordinatorFlights';
import { createCoordinatorClones } from '../features/boards/coordinator/coordinatorClones';
import { createCoordinatorPositions } from '../features/boards/coordinator/coordinatorPositions';
import { createCoordinatorRemote } from '../features/boards/coordinator/coordinatorRemote';
import { createCoordinatorHistory } from '../features/boards/coordinator/coordinatorHistory';
import { createCoordinatorAcceptance } from '../features/boards/coordinator/coordinatorAcceptance';
import { createCoordinatorFlush } from '../features/boards/coordinator/coordinatorFlush';
import { createCoordinatorCommands } from '../features/boards/coordinator/coordinatorCommands';

export function createCoordinator(actor: any, onUnauthorized: any) {
  const runtime = createCoordinatorRuntime(actor, onUnauthorized);
  const cache = createCoordinatorCache(runtime);
  const persistence = createCoordinatorPersistence(runtime, cache);
  const scheduler = createCoordinatorScheduler(runtime, () => store);
  const access = createCoordinatorAccess(runtime, cache, persistence, scheduler);
  const flights = createCoordinatorFlights(runtime, cache, access);
  const clones = createCoordinatorClones(runtime, cache, persistence);
  const positions = createCoordinatorPositions(runtime, cache, persistence, scheduler, access, () => store);
  const remote = createCoordinatorRemote(runtime, cache, persistence, scheduler, access, () => store);
  const history = createCoordinatorHistory(runtime, cache, persistence, access, remote, () => store);
  const acceptance = createCoordinatorAcceptance(runtime, cache, persistence, access, positions, history);
  const flush = createCoordinatorFlush(runtime, cache, persistence, scheduler, access, flights, clones, remote, acceptance, () => store);
  const commands = createCoordinatorCommands(runtime, cache, persistence, scheduler, access, remote, () => store);

  const {
    listeners, state, recoveryInvalid, legacyRecoveryRecords, legacyStorageReadError,
    storageReadable, recoveryRuntimeId, interactionTokens, conversionPending, boards, past, future,
    interactionOwners, dirtyBoardIds, saved
  } = runtime;
  const { dirty, boardKey, applyInteractionRollback, refreshDirty, hasUnresolvedRecovery } = cache;
  const { recoveryWriter, pruneHistoryForBoardSet, update, emit, persist, persistItemEdit, trimBoardCache } = persistence;
  const { schedule } = scheduler;
  const { boardRole, getPendingAccess, markAccess, registerCloneSources, boardAllowed, storeCloneSources } = access;
  const { notePatchRequest } = flights;
  const { remoteMatchesBoard, drainRemote } = remote;
  const { recheckBlockedProtocol } = flush;

  const store: any = {
    ...persistence.actions,
    ...positions.actions,
    ...remote.actions,
    ...history.actions,
    ...flush.actions,
    ...commands.actions,
    subscribe(listener: any) { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => state.version,
    get status() { return state.status; },
    get error() { return state.error; },
    get recoveryInvalid() { return recoveryInvalid; },
    get legacyRecovery() { return legacyRecoveryRecords.length > 0; },
    get legacyRecoveryVersion() { return legacyRecoveryRecords[0]?.version ?? null; },
    get legacyRecoveryRemaining() { return Math.max(0, legacyRecoveryRecords.length - 1); },
    get legacyRecoveryCheckFailed() { return Boolean(legacyStorageReadError); },
    get recoveryUnavailable() { return !storageReadable; },
    get storageWriteWarning() { return recoveryWriter.storageWriteWarning; },
    get recoveryArchiveError() { return recoveryWriter.recoveryArchiveError; },
    get recoveryRuntimeId() { return recoveryRuntimeId; },
    listRecoveryArchives() { return listRecoveryArchives(actor); },
    get protocolBlocked() { return state.protocolBlocked; },
    get canReloadApp() {
      return storageReadable && !recoveryWriter.storageWriteWarning && !state.running && !state.historyBusy
        && interactionTokens.size === 0 && !state.recovering;
    },
    get contentLocked() { return conversionPending() || state.historyActionBusy || state.flight?.kind === 'undo' || state.flight?.kind === 'redo'; },
    get hasPending() { return Boolean(interactionTokens.size || state.flight || state.running || state.historyBusy || state.recovering || dirty()); },
    get changeVersion() { return state.version; },
    get historyActionVersion() { return state.historyActionVersion; },
    get lastHistoryAction() { return state.lastHistoryAction; },
    getRecoveryNotes(id: string) {
      if (state.status !== 'conflict') return [];
      const board = boards.get(boardKey(id));
      const saved = board?.remotePayload;
      if (!boardRole(board) || !remoteMatchesBoard(board, saved) || saved.accessRole !== boardRole(board)
          || board.remoteAccessGeneration !== (board.accessGeneration || 0)) return [];
      const placements = (items: any[]) => new Map(notePlacements(items).map(placement => [placement.item.id, placement]));
      const local = placements(board.desired);
      const confirmed = placements(saved.items);
      return notePlacements(board.baseline).flatMap(({ item, containerId }) => {
        const draft = local.get(item.id)?.item;
        if (item.type !== 'note' || !draft || equal(item.data?.content, draft.data?.content)
            && equal(item.data?.text, draft.data?.text)) return [];
        const remote = confirmed.get(item.id);
        const moved = remote && (containerId !== remote.containerId || itemSection(item) !== itemSection(remote.item)
          || item.x !== remote.item.x || item.y !== remote.item.y);
        return [{
          id: item.id,
          local: getNoteText(draft.data),
          saved: remote ? getNoteText(remote.item.data) : '',
          location: !remote ? 'The note is no longer on this board.' : moved ? 'The saved note moved.' : ''
        }];
      });
    },
    get pendingEditMutationId() { return state.flight?.kind === 'edit' ? state.flight.body.mutationId : null; },
    get labelCatalogVersion() { return state.labelCatalogVersion; },
    get canApplyPositionChanges() {
      return Boolean(state.active && actor && state.status !== 'conflict' && state.status !== 'error' && !state.flight && !state.running && !state.historyBusy
        && !state.recovering && !recoveryInvalid && storageReadable && !recoveryWriter.storageWriteWarning && !state.protocolBlocked
        && interactionTokens.size === 0);
    },
    get canApplyOptimisticPositionChanges() {
      return Boolean(state.active && actor && state.status !== 'conflict' && state.status !== 'error'
        && (!state.flight ? !state.running : state.flight.kind === 'edit' && state.flight.cloneManifestPending !== true
          && !state.flight.body?.operations?.some((operation: any) => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERT_TYPE_OPERATION].includes(operation.type)))
        && !state.recovering && !recoveryInvalid && storageReadable && !recoveryWriter.storageWriteWarning && !state.protocolBlocked
        && !state.historyBusy && !state.historyActionBusy && !state.preparingConversion && interactionTokens.size === 0);
    },
    get canRetryPending() {
      return Boolean(state.active && actor && state.flight && !recoveryInvalid && storageReadable && !state.recovering && !state.protocolBlocked
        && !state.running && !state.historyBusy && interactionTokens.size === 0
        && (state.status === 'conflict' || state.status === 'error') && !getPendingAccess(state.flight).accessDenied);
    },
    get retryBlockedMessage() {
      if (!state.active || !state.flight || (state.status !== 'conflict' && state.status !== 'error') || !getPendingAccess(state.flight).accessDenied) return '';
      return 'Board access changed. Restore edit access before you retry. Your edits are still in this tab.';
    },
    get quickNotesVersion() { return state.quickNotesVersion; },
    get canUndo() { return interactionTokens.size === 0 && !state.historyBusy && state.status !== 'conflict' && (past.length > 0 || dirty()); },
    get canRedo() { return interactionTokens.size === 0 && !state.historyBusy && state.status !== 'conflict' && future.length > 0 && !dirty(); },
    setHistoryDraftGuard(guard: any) { state.historyDraftGuard = typeof guard === 'function' ? guard : null; },
    get historyBlockMessage() { return state.historyBlockMessage; },
    invalidateHistoryForBoards(ids: any) {
      const changed = pruneHistoryForBoardSet(ids);
      if (changed) update();
      return changed;
    },
    get hasActiveInteraction() { return interactionTokens.size > 0; },
    beginInteraction(scope: any) {
      const token = Symbol('board-content-interaction');
      interactionTokens.add(token);
      if (scope && typeof scope.boardKey === 'string' && scope.actorIdentity === actor
          && ['drag', 'resize', 'curve_arrow', 'anchor_arrow', 'move_arrow'].includes(scope.interaction?.type)
          && Array.isArray(scope.interaction?.itemsBefore)) {
        interactionOwners.set(token, {
          boardKey: boardKey(scope.boardKey), actorIdentity: actor, interaction: clone(scope.interaction)
        });
      }
      clearTimeout(state.timer);
      emit();
      return token;
    },
    restoreInteractionItems(id: any, token: any, actorIdentity: any) {
      const key = boardKey(id);
      const owner = interactionOwners.get(token);
      const board = boards.get(key);
      if (!owner || owner.actorIdentity !== actor || owner.actorIdentity !== actorIdentity
          || owner.boardKey !== key || !interactionTokens.has(token) || !board || !owner.interaction) return null;
      const changed = applyInteractionRollback(key, board, owner.interaction);
      if (changed && state.status !== 'conflict') state.status = dirty() || state.flight ? 'saving' : 'saved';
      update();
      return { accepted: true, items: clone(board.desired) };
    },
    extendInteractionRollbackItems(id: any, token: any, actorIdentity: any, itemIds: any) {
      const key = boardKey(id);
      const owner = interactionOwners.get(token);
      if (!owner || owner.actorIdentity !== actor || owner.actorIdentity !== actorIdentity
          || owner.boardKey !== key || !interactionTokens.has(token) || !owner.interaction
          || !Array.isArray(itemIds) || itemIds.length === 0
          || itemIds.some(itemId => typeof itemId !== 'string' || !itemId
            || owner.interaction.itemsBefore.some((item: any) => item.id === itemId))) return false;
      const currentIds = new Set<any>(owner.interaction.items.map((item: any) => item.id));
      for (const itemId of itemIds) currentIds.add(itemId);
      owner.interaction.items = [...currentIds].map(itemId => ({ id: itemId }));
      owner.interaction.cancelDraggedIds = [...currentIds];
      return true;
    },
    endInteraction(token: any) {
      if (!interactionTokens.delete(token)) return false;
      interactionOwners.delete(token);
      if (interactionTokens.size === 0) {
        persist(true);
        emit();
        if (state.flight || dirty()) schedule();
        else drainRemote();
      } else emit();
      return true;
    },
    setBoardAccess(id: any, role: any, metadata: any) { markAccess(id, role, metadata); },
    registerBoardCloneSources(id: any, entries: any) {
      return registerCloneSources(id, entries, 'cloneSources', {
        rejectMessage: 'The destination board cannot accept copied boards.',
        ownerMessage: 'The destination board owner is unavailable. Reload the board before copying.',
        emptyMessage: 'The copied board source list is empty or invalid.',
        invalidMessage: 'The copied board source information is invalid or belongs to another account.',
        conflictMessage: 'This copied board ID already has different source information.',
        sourceOf: (entry: any) => entry?.source || {
          boardId: entry?.boardId, namespace: entry?.namespace, ownerUserId: entry?.ownerUserId
        },
        isValid: (itemId: any, source: any, ownerUserId: string) => isValidBoardCloneSource(source, ownerUserId),
        same: sameBoardCloneSource
      });
    },
    getBoardCloneSource(id: any, itemId: any) {
      const source = boards.get(boardKey(id))?.cloneSources?.[itemId];
      return source ? clone(source) : null;
    },
    registerCommentCloneSources(id: any, entries: any) {
      return registerCloneSources(id, entries, 'commentCloneSources', {
        rejectMessage: 'The destination board cannot accept copied comments.',
        ownerMessage: 'The destination board owner is unavailable. Reload the board before copying comments.',
        emptyMessage: 'The copied comment source list is empty or invalid.',
        invalidMessage: 'The copied comment source information is invalid or belongs to another account.',
        conflictMessage: 'This copied comment ID already has different source information.',
        isValid: (threadId: any, source: any, ownerUserId: string) => isValidCommentCloneSource(source, ownerUserId),
        same: sameCommentCloneSource
      });
    },
    getCommentCloneSource(id: any, threadId: any) {
      const source = boards.get(boardKey(id))?.commentCloneSources?.[threadId];
      return source ? clone(source) : null;
    },
    registerTaskAssignmentCloneSources(id: any, entries: any) {
      return registerCloneSources(id, entries, 'taskAssignmentCloneSources', {
        rejectMessage: 'The destination board cannot accept copied task assignments.',
        ownerMessage: 'The destination board owner is unavailable. Reload the board before copying tasks.',
        emptyMessage: 'The copied task assignment source list is empty or invalid.',
        invalidMessage: 'The copied task assignment source information is invalid or belongs to another account.',
        conflictMessage: 'This copied task list already has different assignment source information.',
        isValid: (itemId: any, source: any, ownerUserId: string) => isValidTaskAssignmentCloneSource(source, ownerUserId),
        same: sameTaskAssignmentCloneSource
      });
    },
    registerTodoSharedCloneSources(id: any, entries: any) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !boardAllowed(board) || !Array.isArray(entries) || entries.length === 0) {
        throw new Error('The destination board cannot accept copied To-dos.');
      }
      const ownerUserId = board.payload?.ownerUserId;
      if (typeof ownerUserId !== 'string' || board.shared || board.payload?.accessRole !== 'owner') {
        throw new Error('Cross-owner To-do copies require a Board owned by your account.');
      }
      const records = entries.map((entry: any) => [entry?.itemId, entry?.source]);
      storeCloneSources(key, board, 'todoSharedCloneSources', records, ownerUserId, {
        invalidMessage: 'The copied To-do source information is invalid.',
        conflictMessage: 'This copied To-do ID already has different source information.',
        isValid: (itemId: any, source: any, owner: string) => isValidTodoSharedCloneSource(source, owner),
        same: sameTodoSharedCloneSource
      });
      return entries.length;
    },
    registerMentionCloneSources(id: any, entries: any) {
      return registerCloneSources(id, entries, 'mentionCloneSources', {
        rejectMessage: 'The destination board cannot accept copied mentions.',
        ownerMessage: 'The destination board owner is unavailable. Reload the board before copying.',
        emptyMessage: 'The copied mention source list is empty or invalid.',
        invalidMessage: 'The copied mention source information is invalid or belongs to another account.',
        conflictMessage: 'This copied item ID already has different mention source information.',
        isValid: (itemId: any, source: any, ownerUserId: string) => isValidMentionCloneSource(source, ownerUserId),
        same: sameMentionCloneSource,
        alwaysInvalidate: true
      });
    },
    getMentionCloneSource(id: any, itemId: any) {
      const source = boards.get(boardKey(id))?.mentionCloneSources?.[itemId];
      return source ? clone(source) : null;
    },
    registerLabelCloneSources(id: any, entries: any) {
      return registerCloneSources(id, entries, 'labelCloneSources', {
        rejectMessage: 'The destination board cannot accept copied item labels.',
        ownerMessage: 'The destination board owner is unavailable. Reload the board before copying labels.',
        emptyMessage: 'The copied item label source list is empty or invalid.',
        invalidMessage: 'The copied item label source information is invalid.',
        conflictMessage: 'This copied item ID already has different label source information.',
        isValid: (itemId: any, source: any, ownerUserId: string) => source?.itemId !== itemId
          && isValidLabelCloneSourceForDestination(source, ownerUserId),
        same: sameLabelCloneSource
      });
    },
    getLabelCloneSource(id: any, itemId: any) {
      const source = boards.get(boardKey(id))?.labelCloneSources?.[itemId];
      return source ? clone(source) : null;
    },
    registerSyncedNoteCopies(id: any, entries: any) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !boardAllowed(board) || !Array.isArray(entries) || entries.length === 0) {
        throw new Error('This board cannot accept a synced note copy.');
      }
      const next = Object.assign(Object.create(null), board.syncedNoteCopies || {});
      for (const entry of entries) {
        const source = entry?.source;
        if (!isValidCloneEntityId(entry?.itemId) || !isValidCloneEntityId(source?.itemId)
            || source.boardKey !== key || source.boardId !== board.stableId
            || (source.containerId !== null && !isValidCloneEntityId(source.containerId))
            || (entry.expectedGroupRevision !== undefined
              && (!Number.isSafeInteger(entry.expectedGroupRevision) || entry.expectedGroupRevision < 1))) {
          throw new Error('The synced note source information is invalid.');
        }
        const sourcePlacement = findNotePlacement(board.desired, source.itemId);
        if (!sourcePlacement || sourcePlacement.containerId !== (source.containerId || null)) {
          throw new Error('The source note changed before the copy could be synced.');
        }
        const targetPlacement = findNotePlacement(board.desired, entry.itemId);
        if (!targetPlacement || targetPlacement.item.type !== sourcePlacement.item.type) {
          throw new Error('Synced copies must have the same note or document type.');
        }
        next[entry.itemId] = {
          source: clone(source), expectedGroupRevision: entry.expectedGroupRevision
        };
      }
      board.syncedNoteCopies = next;
      update();
      if (dirty()) schedule();
      return entries.length;
    },
    getBoard(id: any): any {
      const key = boardKey(id);
      const board = boards.get(key);
      return board ? {
        items: board.desired, revision: board.revision, payload: board.payload,
        hasLocalChanges: dirtyBoardIds.has(key) || Boolean(state.flight?.captured?.[key])
      } : null;
    },
    observeBoard(id: any, items: any, imported = false, previousItems?: any[]) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !actor) return;
      if (!boardAllowed(board) || store.contentLocked) return;
      // The board subscriber publishes the coordinator's desired array after each edit.
      // Compare against that snapshot to verify that this update replaces only one card.
      const pendingNotePatch = state.flight?.root === key && !state.flight.deferredPositionFollowup
        ? notePatchRequest(state.flight, board) : null;
      if (!imported && !board.archiveImportPending && ((!state.flight && !state.running) || pendingNotePatch)
          && !state.recovering && state.status !== 'conflict'
          && previousItems && previousItems === board.desired
          && previousItems.length === items.length && interactionTokens.size === 0
          && CLONE_SOURCE_KINDS.every(({ field }) => !Object.keys(board[field] || {}).length)
          && !Object.keys(board.syncedNoteCopies || {}).length) {
        let changedIndex = -1;
        for (let index = 0; index < items.length; index += 1) {
          if (items[index] === previousItems[index]) continue;
          if (changedIndex !== -1) { changedIndex = -1; break; }
          changedIndex = index;
        }
        const item = items[changedIndex];
        const before = board.desired[changedIndex];
        const baseline = board.baseline[changedIndex];
        if (item && (!pendingNotePatch || changedIndex === pendingNotePatch.index) && before.id === item.id && before.type === item.type && baseline?.id === item.id
            && equal(item.x, before.x) && equal(item.y, before.y)
            && itemSection(item) === itemSection(before) && !sameItem(baseline, item)) {
          if (sameItem(before, item)) return;
          const desired = board.desired.slice();
          desired[changedIndex] = clone(item);
          board.desired = desired;
          dirtyBoardIds.add(key);
          state.status = 'saving';
          persistItemEdit(key, board, changedIndex);
          schedule();
          return;
        }
      }
      if (sameItems(board.desired, items)) return;
      if (state.flight?.root === key && state.flight.deferredPositionFollowup) {
        state.flight.deferredPositionFollowup.sealed = true;
      }
      board.desired = clone(items);
      if (imported) board.archiveImportPending = true;
      board.cloneSources = pruneBoardCloneSources(board.cloneSources, board.desired, board.baseline);
      board.commentCloneSources = pruneCommentCloneSources(board.commentCloneSources, board.desired, board.baseline);
      board.mentionCloneSources = pruneMentionCloneSources(board.mentionCloneSources, board.desired, board.baseline);
      board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
      board.taskAssignmentCloneSources = pruneTaskAssignmentCloneSources(board.taskAssignmentCloneSources, board.desired, board.baseline);
      board.todoSharedCloneSources = pruneTodoSharedCloneSources(board.todoSharedCloneSources, board.desired, board.baseline);
      board.syncedNoteCopies = pruneSyncedNoteCopies(board.syncedNoteCopies, board.desired, board.baseline);
      refreshDirty(key, board);
      if (state.status !== 'conflict') state.status = dirty() || state.flight ? 'saving' : 'saved';
      update(); schedule();
    },
    get logoutBlocker() {
      if (recoveryWriter.storageWriteWarning || recoveryInvalid || !storageReadable || state.protocolBlocked) {
        return 'Resolve the board recovery warning before logging out.';
      }
      if (!state.active || store.hasPending || state.historyActionBusy || state.preparingConversion || state.status !== 'saved') {
        return state.error || 'Finish any board changes or active interactions, then try logging out again.';
      }
      return '';
    },
    async flushForLogout() {
      if (storageReadable && !recoveryInvalid && !state.protocolBlocked) {
        if (state.running) await state.running;
        else if (store.canRetryPending) await store.retryPending();
        else await store.flush();
      }
      return store.logoutBlocker;
    },
    reloadApp() {
      if (!store.canReloadApp || state.recovering) return false;
      if (!recoveryInvalid) persist(true);
      emit();
      if (!store.canReloadApp) return false;
      window.location.reload();
      return true;
    },
    start() {
      if (!startupHistoryResetActors.has(actor)) {
        startupHistoryResetActors.add(actor);
        if (actor) void pruneRecoveryArchives(actor, (saved?.past || []).map((entry: any) => entry.mutationId)).catch(() => { /* Retry on the next page load. */ });
        const cleanSavedRecovery = Boolean(saved && state.status === 'saved' && saved.status === 'saved'
          && saved.error === '' && !state.flight && !state.protocolBlocked && !recoveryInvalid
          && storageReadable && !dirty());
        if (cleanSavedRecovery && (past.length > 0 || future.length > 0)) {
          past.length = 0;
          future.length = 0;
          persist(true);
          emit();
        }
      }
      trimBoardCache();
      if (saved || hasUnresolvedRecovery()) persist(true);
      state.active = true;
      state.activation += 1;
      if (state.protocolBlocked) recheckBlockedProtocol();
      else if (state.flight || dirty()) schedule();
    },
    stop() {
      state.active = false;
      state.protocolCheckGeneration += 1;
      clearTimeout(state.timer);
      persist(true);
      recoveryWriter.releaseArchiveWorker();
    },
    beforeUnload(event: any) {
      if (state.discardingForReload) return;
      if (!state.flight && !dirty() && interactionTokens.size === 0) return;
      persist(true); event.preventDefault(); event.returnValue = '';
    }
  };
  return store;
}

export function useOperationCoordinator({ authState, onUnauthorized }: any) {
  const actor = authState?.homeBoardId || authState?.email || '';
  const coordinator = useMemo(() => createCoordinator(actor, onUnauthorized), [actor, onUnauthorized]);
  useSyncExternalStore(coordinator.subscribe, coordinator.getSnapshot, coordinator.getSnapshot);
  useEffect(() => {
    coordinator.start();
    const unsubscribe = onSaveResume(coordinator.resumeSave);
    window.addEventListener('beforeunload', coordinator.beforeUnload);
    return () => { unsubscribe(); coordinator.stop(); window.removeEventListener('beforeunload', coordinator.beforeUnload); };
  }, [coordinator]);
  return coordinator;
}
