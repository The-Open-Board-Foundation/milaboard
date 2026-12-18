import { NOTE_TYPES, equal, clone, pruneSyncedNoteCopies, CLONE_SOURCE_KINDS, sameItem } from './coordinatorBoardCache';
import { notePlacements, rebaseItems, overlay } from '../coordinatorState';
import { MAX_BOARD_ITEMS } from '../../../../shared/domain/limits';
import { isValidCloneEntityId, pruneBoardCloneSources } from '../cloneIntents';
import { applyBoardReferenceAccessProjection, createBoardReferenceAccessProjection, mergeBoardReferenceMetadata } from '../boardReferenceMetadata';
import {
  collectAuthoritativeCommentMessages, applyAuthoritativeCommentMessages,
  collectAuthoritativeCommentCreators, applyAuthoritativeCommentCreators
} from '../../../../cards/comment/commentMessages';
import { pruneCommentCloneSources } from '../../../../cards/comment/commentCloneIntents';
import { pruneMentionCloneSources } from '../mentionCloneIntents';
import { pruneLabelCloneSources } from '../../labels/labelCloneIntents';
import { pruneTaskAssignmentCloneSources } from '../taskAssignmentCloneIntents';
import { pruneTodoSharedCloneSources } from '../todoSharedCloneIntents';
import type { CoordinatorRuntime } from './coordinatorTypes';
import type { CoordinatorCache } from './coordinatorCache';
import type { CoordinatorPersistence } from './coordinatorPersistence';
import type { CoordinatorAccess } from './coordinatorAccess';
import type { CoordinatorPositions } from './coordinatorPositions';
import type { CoordinatorHistory } from './coordinatorHistory';

function applySyncPromptCancellations(items: any, cancelledAt: any) {
  if (!Array.isArray(items) || !(cancelledAt instanceof Map) || cancelledAt.size === 0) return items;
  let changed = false;
  const update = (item: any) => {
    if (!item || typeof item !== 'object') return item;
    let data = item.data;
    const cancellation = NOTE_TYPES.has(item.type) ? cancelledAt.get(item.id) : null;
    const marker = item.data?.syncDuplicatePrompt;
    if (cancellation && marker?.sourceBoardId === cancellation.sourceBoardId
        && marker.sourceItemId === cancellation.sourceItemId) {
      data = { ...item.data };
      delete data.syncDuplicatePrompt;
      if (equal(item.data.modifiedAt, cancellation.expectedModifiedAt)
          && Number.isFinite(cancellation.modifiedAt)) data.modifiedAt = cancellation.modifiedAt;
    }
    if (item.type === 'column' && Array.isArray(data?.cards)) {
      const cards = data.cards.map(update);
      if (cards.some((card: any, index: any) => card !== data.cards[index])) data = { ...data, cards };
    }
    if (data === item.data) return item;
    changed = true;
    return { ...item, data };
  };
  const next = items.map(update);
  return changed ? next : items;
}

export function createCoordinatorAcceptance(
  runtime: CoordinatorRuntime,
  cache: CoordinatorCache,
  persistence: CoordinatorPersistence,
  access: CoordinatorAccess,
  positions: CoordinatorPositions,
  history: CoordinatorHistory
) {
  const { boards, recentBoards, dirtyBoardIds, state } = runtime;
  const { refreshDirty } = cache;
  const { pruneHistoryAtFloor } = persistence;
  const { byStableId, projectSharedPayload, boardRole, boardAllowed } = access;
  const { makeDeferredPositionFlight } = positions;
  const { recordAcceptedHistory, collectAcceptedHistoryScopes } = history;

  const collectCancelledSyncPrompts = (result: any, sent: any) => {
    let cancelledAt = new Map<any, any>();
    if (result.cancelledSyncPrompts !== undefined) {
      const cancellations = result.cancelledSyncPrompts;
      const sentPending = new Map<any, any>(Object.values<any>(sent.captured || {}).flatMap(items =>
        notePlacements(items).filter(({ item }: any) => item.data?.syncDuplicatePrompt?.state === 'pending')
          .map(({ item }: any) => [item.id, item])));
      const authoritative = new Map<any, any>((result.boards || []).flatMap((payload: any) => notePlacements(payload?.items)
        .map(({ item }: any) => [item.id, item])));
      if (result.mutationId !== sent.body?.mutationId || !Array.isArray(cancellations) || cancellations.length === 0
          || cancellations.length > MAX_BOARD_ITEMS || cancellations.some(entry => {
            const prior = sentPending.get(entry?.itemId);
            const confirmed = authoritative.get(entry?.itemId);
            return !entry || Object.keys(entry).length !== 3
              || !isValidCloneEntityId(entry.itemId) || !isValidCloneEntityId(entry.sourceBoardId)
              || !isValidCloneEntityId(entry.sourceItemId) || !prior || !confirmed
              || prior.data.syncDuplicatePrompt.sourceBoardId !== entry.sourceBoardId
              || prior.data.syncDuplicatePrompt.sourceItemId !== entry.sourceItemId
              || confirmed.data?.syncDuplicatePrompt !== undefined;
          }) || new Set<any>(cancellations.map(entry => entry?.itemId)).size !== cancellations.length) {
        throw new Error('The saved sync prompt result is invalid. Reload the saved board.');
      }
      cancelledAt = new Map<any, any>(cancellations.map(entry => [entry.itemId, {
        sourceBoardId: entry.sourceBoardId,
        sourceItemId: entry.sourceItemId,
        modifiedAt: authoritative.get(entry.itemId).data?.modifiedAt,
        expectedModifiedAt: sentPending.get(entry.itemId).data?.modifiedAt
      }]));
    }
    return cancelledAt;
  };

  const findAcceptedBoardEntries = (sourcePayload: any, shared: boolean, sent: any, syncCanonicalAliases: boolean) => {
    const entries: any[] = [];
    const namespaceEntry = byStableId(sourcePayload.boardId, shared);
    if (namespaceEntry) entries.push(namespaceEntry);
    if (syncCanonicalAliases && Object.hasOwn(sent.body?.boardRevisions || {}, sourcePayload.boardId)) {
      for (const alias of Object.keys(sent.captured || {})) {
        const board = boards.get(alias);
        if (board?.stableId === sourcePayload.boardId
            && board.payload?.ownerUserId === sourcePayload.ownerUserId
            && !entries.some(([entryAlias]) => entryAlias === alias)) {
          entries.push([alias, board]);
        }
      }
    }
    return entries;
  };

  const stageAcceptedBoardUpdate = (alias: string, board: any, sourcePayload: any, sent: any) => {
    const { payload, projection } = projectSharedPayload(board, sourcePayload);
    const captured = sent.captured[alias] || board.baseline;
    const sentAccessGeneration = sent.accessGenerations?.[alias];
    const accessIsCurrent = sentAccessGeneration === undefined
      ? !board.payload?.readOnly && !board.payload?.trashed
      : sentAccessGeneration === (board.accessGeneration || 0);
    const revisionIsCurrent = payload.revision >= board.revision
      && payload.revision >= (board.remotePayload?.revision || 0);
    const mayApplyAccess = accessIsCurrent && revisionIsCurrent;
    const desired = rebaseItems(captured, board.desired, payload.items);
    applyBoardReferenceAccessProjection(desired, projection, board.baseline);
    return [alias, board, payload, desired, mayApplyAccess, projection];
  };

  const stageAcceptedBoards = (result: any, sent: any) => {
    const updates: any[] = [];
    const newBoards: any[] = [];
    const syncCanonicalAliases = sent.body?.operations?.some((operation: any) => operation.type === 'item.restoreTo')
      || sent.kind === 'undo' || sent.kind === 'redo';
    for (const sourcePayload of result.boards || []) {
      pruneHistoryAtFloor(sourcePayload);
      const rootBoard = boards.get(sent.root);
      const shared = Boolean(rootBoard?.shared);
      const entries = findAcceptedBoardEntries(sourcePayload, shared, sent, syncCanonicalAliases);
      if (!entries.length) {
        const stableId = sourcePayload.sharedBoardId || sourcePayload.boardId;
        const requestId = stableId;
        const alias = shared ? `shared:${stableId}` : stableId;
        if (boards.has(alias)) throw new Error('A newly created board conflicts with saved local board state.');
        const projection = shared ? createBoardReferenceAccessProjection(sourcePayload) : null;
        newBoards.push([alias, {
          baseline: clone(sourcePayload.items || []), desired: clone(sourcePayload.items || []), revision: sourcePayload.revision,
          stableId, requestId, shared, accessRole: sourcePayload.accessRole ?? (shared ? null : 'owner'),
          epoch: sourcePayload.operationEpoch || rootBoard?.epoch,
          payload: projection ? { ...sourcePayload, referenceAccessProjection: projection } : sourcePayload,
          cloneSources: {}, commentCloneSources: {}, labelCloneSources: {}, mentionCloneSources: {}, taskAssignmentCloneSources: {}, syncedNoteCopies: {}
        }]);
        continue;
      }
      for (const [alias, board] of entries) {
        updates.push(stageAcceptedBoardUpdate(alias, board, sourcePayload, sent));
      }
    }
    return { updates, newBoards };
  };

  const stageAcceptedDesired = (result: any, updates: any[], newBoards: any[], cancelledAt: Map<any, any>) => {
    // A column's cards array is atomic during the normal rebase. Repair only
    // server-owned message arrays by thread ID across all loaded desired
    // boards, and stage every change before mutating coordinator state.
    const stagedDesired = new Map<any, any>(updates.map(([alias, , , desired]) => [alias, desired]));
    for (const [alias, board] of newBoards) stagedDesired.set(alias, board.desired);
    if (cancelledAt.size > 0) {
      for (const [alias, desired] of stagedDesired) {
        const repaired = applySyncPromptCancellations(desired, cancelledAt);
        if (repaired !== desired) stagedDesired.set(alias, repaired);
      }
    }
    const repairComments = (authoritative: Map<any, any>, repair: (items: any, authoritative: any) => any) => {
      if (!authoritative.size) return;
      for (const [alias, board] of boards) {
        const base = stagedDesired.has(alias) ? stagedDesired.get(alias) : board.desired;
        const repaired = repair(base, authoritative);
        if (repaired !== base) stagedDesired.set(alias, repaired);
      }
      for (const [alias, board] of newBoards) {
        const base = stagedDesired.get(alias) || board.desired;
        const repaired = repair(base, authoritative);
        if (repaired !== base) stagedDesired.set(alias, repaired);
      }
    };
    repairComments(collectAuthoritativeCommentMessages(result.boards), applyAuthoritativeCommentMessages);
    repairComments(collectAuthoritativeCommentCreators(result.boards), applyAuthoritativeCommentCreators);
    return stagedDesired;
  };

  const applyAcceptedAccess = (board: any, payload: any, mayApplyAccess: boolean, projection: any) => {
    const trashed = mayApplyAccess && payload.trashed !== undefined ? Boolean(payload.trashed) : Boolean(board.payload?.trashed);
    const readOnly = (mayApplyAccess && payload.readOnly !== undefined
      ? Boolean(payload.readOnly)
      : Boolean(board.payload?.readOnly)) || trashed;
    const containerMode = mayApplyAccess ? payload.containerMode : board.payload?.containerMode;
    const isTemplate = mayApplyAccess && payload.isTemplate !== undefined ? payload.isTemplate : board.payload?.isTemplate;
    board.payload = { ...board.payload, ...mergeBoardReferenceMetadata(board.payload, payload), accessRole: boardRole(board), trashed, readOnly, containerMode,
      ...(isTemplate === undefined ? {} : { isTemplate }) };
    if (projection) board.payload.referenceAccessProjection = projection;
  };

  const applyAcceptedBoards = (updates: any[], newBoards: any[], stagedDesired: Map<any, any>) => {
    for (const [alias, board, payload, desired, mayApplyAccess, projection] of updates) {
      board.baseline = clone(payload.items);
      board.desired = stagedDesired.get(alias) || desired;
      board.cloneSources = pruneBoardCloneSources(board.cloneSources, board.desired, board.baseline);
      board.commentCloneSources = pruneCommentCloneSources(board.commentCloneSources, board.desired, board.baseline);
      board.mentionCloneSources = pruneMentionCloneSources(board.mentionCloneSources, board.desired, board.baseline);
      board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
      board.taskAssignmentCloneSources = pruneTaskAssignmentCloneSources(board.taskAssignmentCloneSources, board.desired, board.baseline);
      board.todoSharedCloneSources = pruneTodoSharedCloneSources(board.todoSharedCloneSources, board.desired, board.baseline);
      board.syncedNoteCopies = pruneSyncedNoteCopies(board.syncedNoteCopies, board.desired, board.baseline);
      board.revision = payload.revision;
      applyAcceptedAccess(board, payload, mayApplyAccess, projection);
      refreshDirty(alias, board);
    }
    for (const [alias, board] of newBoards) {
      board.desired = stagedDesired.get(alias) || board.desired;
      boards.set(alias, board);
      recentBoards.add(alias);
      refreshDirty(alias, board);
    }
    const updatedAliases = new Set<any>([...updates.map(([alias]) => alias), ...newBoards.map(([alias]) => alias)]);
    for (const [alias, desired] of stagedDesired) {
      if (updatedAliases.has(alias)) continue;
      const board = boards.get(alias);
      if (!board || desired === board.desired) continue;
      board.desired = desired;
      refreshDirty(alias, board);
    }
  };

  const expandNotePatch = (result: any, sent: any, board: any, request: any) => {
    const patch = result.notePatch;
    if (!request || board !== boards.get(sent.root) || board.baseline !== request.baseline
        || board.revision !== sent.body.baseRevision || result.mutationId !== sent.body.mutationId
        || patch.baseRevision !== board.revision || patch.index !== request.index
        || patch.board?.boardId !== board.stableId || patch.board.ownerUserId !== board.payload?.ownerUserId
        || patch.board.revision !== board.revision + 1 || result.revision !== patch.board.revision
        || patch.item?.id !== request.operation.itemId || patch.item.type !== 'note'
        || patch.item.revision !== request.operation.expectedItemRevision + 1) return null;
    const items = request.baseline.slice();
    items[request.index] = patch.item;
    return { ...result, boards: [{ ...patch.board, items }] };
  };

  const acceptNotePatch = (result: any, sent: any, board: any, request: any) => {
    const payload = result.boards[0];
    if (result.notePatch.hasComments !== false || sent.deferredPositionFollowup
        || sent.accessGenerations?.[sent.root] !== (board.accessGeneration || 0)
        || payload.revision < (board.remotePayload?.revision || 0)
        || payload.accessRole !== 'owner' || payload.readOnly || payload.trashed
        || CLONE_SOURCE_KINDS.some(({ field }) => Object.keys(board[field] || {}).length)
        || Object.keys(board.syncedNoteCopies || {}).length) return false;
    const captured = sent.captured[sent.root];
    const current = board.desired;
    if (!captured || captured.length !== current.length || current.length !== payload.items.length) return false;
    const desired = current.slice();
    const previousPayloadItems = board.payload.items || [];
    const payloadItems = payload.items.slice();
    for (let index = 0; index < desired.length; index += 1) {
      const confirmed = payload.items[index];
      const local = current[index];
      const original = captured[index];
      if (local.id !== confirmed.id || original.id !== confirmed.id) return false;
      const previousPayloadItem = previousPayloadItems[index];
      payloadItems[index] = equal(previousPayloadItem, confirmed) ? previousPayloadItem : clone(confirmed);
      if (index === request.index) {
        desired[index] = sameItem(original, local) ? clone(confirmed) : overlay(original, local, confirmed);
      } else {
        if (!sameItem(original, local)) return false;
        if (!equal(local, confirmed)) desired[index] = clone(confirmed);
      }
    }
    pruneHistoryAtFloor(payload);
    board.baseline = payload.items;
    board.desired = desired;
    board.revision = payload.revision;
    applyAcceptedAccess(board, { ...payload, items: payloadItems }, true, null);
    if (sameItem(payload.items[request.index], desired[request.index])) {
      dirtyBoardIds.delete(sent.root);
      delete board.archiveImportPending;
    } else dirtyBoardIds.add(sent.root);
    recordAcceptedHistory(result, sent, { complete: true, undoRemovedScopes: [], redoRemovedScopes: [] });
    state.flight = null;
    return true;
  };

  const accept = (result: any, sent: any) => {
    // Calculate all overlays before changing any baseline. A failed overlay
    // must leave the complete local recovery state intact.
    const cancelledAt = collectCancelledSyncPrompts(result, sent);
    const { updates, newBoards } = stageAcceptedBoards(result, sent);

    const stagedDesired = stageAcceptedDesired(result, updates, newBoards, cancelledAt);

    const scopeProof = collectAcceptedHistoryScopes(result, sent, updates, newBoards);

    applyAcceptedBoards(updates, newBoards, stagedDesired);
    recordAcceptedHistory(result, sent, scopeProof);
    state.flight = null;
    if (sent.deferredPositionFollowup) {
      const positionFlight = makeDeferredPositionFlight(sent, boards.get(sent.root));
      if (positionFlight) state.flight = positionFlight;
    }
  };

  const checkAcceptedAccess = () => {
    const blockedPending = [...boards.entries()].some(([id, board]) => dirtyBoardIds.has(id) && !boardAllowed(board));
    if (blockedPending) {
      state.status = 'conflict';
      state.error = 'Board access changed. Your edits are still in this tab.';
    } else state.error = '';
  };

  return {
    expandNotePatch,
    acceptNotePatch,
    accept,
    checkAcceptedAccess
  };
}

export type CoordinatorAcceptance = ReturnType<typeof createCoordinatorAcceptance>;
