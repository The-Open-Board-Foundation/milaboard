import { enumerateCommentReplyDraftScopes, commentReplyDraftScopeKey } from '../../../../cards/comment/commentReplyDraftScopes';
import { isValidMutationUndoGroup } from '../../../../shared/domain/undoGroup';
import { isItemTranslateOperation } from '../../../../shared/domain/itemTranslation';
import { equal, sameItems, clone } from './coordinatorBoardCache';
import { compactHistory } from '../recovery';
import type { CoordinatorRuntime, CoordinatorStore } from './coordinatorTypes';
import type { CoordinatorCache } from './coordinatorCache';
import type { CoordinatorPersistence } from './coordinatorPersistence';
import type { CoordinatorAccess } from './coordinatorAccess';
import type { CoordinatorRemote } from './coordinatorRemote';

export function createCoordinatorHistory(
  runtime: CoordinatorRuntime,
  cache: CoordinatorCache,
  persistence: CoordinatorPersistence,
  access: CoordinatorAccess,
  remote: CoordinatorRemote,
  getStore: () => CoordinatorStore
) {
  const { MAX_HISTORY_REPLY_SCOPES, past, boards, historyCommentScopeProofs, state, future, interactionTokens } = runtime;
  const { dirty } = cache;
  const { emit, update } = persistence;
  const { accessGenerationSnapshot } = access;
  const { drainRemote } = remote;

  const collectAcceptedHistoryScopes = (result: any, sent: any, updates: any[], newBoards: any[]) => {
    // Capture the exact comment-scope delta before accept() replaces baselines.
    // History actions are opaque inverse operations, so this proof describes
    // the scopes their next inverse action can remove.
    let scopeProofCount = 0;
    let scopeProofComplete = true;
    const scopeProofBefore = new Map<any, any>();
    const scopeProofAfter = new Map<any, any>();
    const collectHistoryScopes = (items: any, boardScope: any, output: any, writable: any) => {
      const remaining = MAX_HISTORY_REPLY_SCOPES - scopeProofCount;
      const scopes = enumerateCommentReplyDraftScopes(items, { boardScope, maxScopes: remaining });
      if (!scopes) {
        scopeProofComplete = false;
        return;
      }
      scopeProofCount += scopes.length;
      if (!writable) return;
      for (const scope of scopes) output.set(commentReplyDraftScopeKey(scope), scope);
    };
    const historyWritableState = (metadata: any, board: any) => {
      if (!metadata || metadata.boardId !== board.stableId
          || typeof metadata.ownerUserId !== 'string' || metadata.ownerUserId !== board.payload?.ownerUserId
          || !['owner', 'editor', 'viewer'].includes(metadata.accessRole)
          || typeof metadata.readOnly !== 'boolean' || typeof metadata.trashed !== 'boolean') return null;
      return ['owner', 'editor'].includes(metadata.accessRole) && !metadata.readOnly && !metadata.trashed;
    };
    const historyProofBoardScopes = new Set<any>();
    const collectHistoryTransition = (alias: any, board: any, payload: any, mayApplyAccess: any) => {
      const boardScope = `${board.shared ? 'shared:' : ''}${board.stableId}`;
      if (historyProofBoardScopes.has(boardScope)) {
        scopeProofComplete = false;
        return;
      }
      historyProofBoardScopes.add(boardScope);
      const resultItems = Array.isArray(payload?.items) ? payload.items : null;
      if (!resultItems) {
        scopeProofComplete = false;
        return;
      }
      if (!mayApplyAccess) {
        scopeProofComplete = false;
        return;
      }
      const beforeWritable = historyWritableState(board.payload, board);
      const afterWritable = historyWritableState(payload, board);
      if (beforeWritable === null || afterWritable === null) {
        scopeProofComplete = false;
        return;
      }
      const captured = sent.kind === 'undo' ? sent.captured?.[alias] : null;
      const beforeItems = sent.kind === 'undo' ? resultItems : board.baseline;
      const logicalAfterItems = sent.kind === 'undo' ? captured : resultItems;
      if (!Array.isArray(beforeItems) || !Array.isArray(logicalAfterItems)) {
        scopeProofComplete = false;
        return;
      }
      const logicalBeforeWritable = sent.kind === 'undo' ? afterWritable : beforeWritable;
      const logicalAfterWritable = sent.kind === 'undo' ? beforeWritable : afterWritable;
      collectHistoryScopes(beforeItems, boardScope, scopeProofBefore, logicalBeforeWritable);
      collectHistoryScopes(logicalAfterItems, boardScope, scopeProofAfter, logicalAfterWritable);
    };
    for (const [alias, board, payload, , mayApplyAccess] of updates) {
      collectHistoryTransition(alias, board, payload, mayApplyAccess);
    }
    if (sent.kind === 'undo' || sent.kind === 'redo') {
      const returnedBoardIds = new Set<any>((result.boards || []).map((board: any) => board?.boardId).filter((id: any): boolean => typeof id === 'string'));
      if (Object.keys(sent.body?.boardRevisions || {}).some(id => !returnedBoardIds.has(id))) {
        scopeProofComplete = false;
      }
    }
    if (newBoards.length > 0) {
      // A result board without a local alias may be newly created or may have
      // existed before this action but was not loaded. The prior scopes cannot
      // be proven from the local snapshot.
      scopeProofComplete = false;
    }
    const undoRemovedScopes: any[] = [];
    const redoRemovedScopes: any[] = [];
    if (scopeProofComplete) {
      for (const [key, scope] of scopeProofAfter) if (!scopeProofBefore.has(key)) undoRemovedScopes.push(scope);
      for (const [key, scope] of scopeProofBefore) if (!scopeProofAfter.has(key)) redoRemovedScopes.push(scope);
    }
    return { complete: scopeProofComplete, undoRemovedScopes, redoRemovedScopes };
  };

  const recordPositionFollowup = (result: any, sent: any, history: any) => {
    const source = past.at(-1);
    const rootBoard = boards.get(sent.root);
    const resultRoot = (result.boards || []).find((board: any) => board.boardId === rootBoard?.stableId);
    const operations = sent.body?.operations || [];
    const sourceIds = source?.inverseOperations?.[0]?.type === 'mutation.undoGroup'
      ? source.inverseOperations[0].targetMutationIds
      : [source?.mutationId];
    const matchesSourceAndResult = () => source && source.root === sent.root
      && source.mutationId === sent.positionFollowup.sourceMutationId
      && source.positionFollowupRevision === sent.positionFollowup.sourceRootRevision
      && rootBoard && result.boards?.length === 1 && resultRoot
      && resultRoot.revision === sent.positionFollowup.sourceRootRevision + 1
      && result.revision === resultRoot.revision
      && result.mutationId === sent.body.mutationId;
    const matchesInverse = () => result.inverseOperations?.length === 1
      && result.inverseOperations[0]?.type === 'mutation.undo'
      && result.inverseOperations[0]?.targetBoardId === rootBoard.stableId
      && result.inverseOperations[0]?.targetMutationId === sent.body.mutationId;
    const matchesPositionOperations = () => Array.isArray(result.operations) && result.operations.length === operations.length
      && operations.length > 0 && sourceIds.length + 1 <= 32
      && !sourceIds.includes(sent.body.mutationId)
      && (source.inverseOperations?.[0]?.type !== 'mutation.undoGroup'
        || isValidMutationUndoGroup(source.inverseOperations[0]))
      && !source.inverseOperations?.[0]?.quickNoteEffects
      && operations.every((operation: any) => operation.boardId === rootBoard.stableId
        && (operation.type === 'item.patch'
          ? operation.itemId && operation.changes && Object.keys(operation.changes).length > 0
            && Object.keys(operation.changes).every((key): boolean => key === 'x' || key === 'y')
            && Object.values<any>(operation.changes).every(Number.isFinite)
          : isItemTranslateOperation(operation)))
      && result.operations.every((operation: any, index: any) => equal(operation, operations[index]));
    if (matchesSourceAndResult() && matchesInverse() && matchesPositionOperations()) {
      const mergedHistory = {
        ...source,
        boardIds: [...new Set<any>([...source.boardIds, ...history.boardIds])],
        inverseOperations: [{
          type: 'mutation.undoGroup', targetBoardId: rootBoard.stableId,
          targetMutationIds: [sent.body.mutationId, ...sourceIds]
        }],
        positionFollowupRevision: resultRoot.revision
      };
      const sourceProof = historyCommentScopeProofs.get(source);
      // Position-only followups do not alter comment scopes. Keep the
      // original entry's directional proof when replacing its identity. If
      // the source came from older recovery and has no proof, keep it
      // unproved so the guard uses the conservative fallback.
      if (sourceProof) historyCommentScopeProofs.set(mergedHistory, sourceProof);
      past[past.length - 1] = mergedHistory;
    } else past.push(history);
  };

  const recordPositionFollowupBase = (result: any, sent: any, history: any) => {
    const rootBoard = boards.get(sent.root);
    const rootResult = (result.boards || []).find((board: any) => board.boardId === rootBoard?.stableId);
    const hasQuickNoteEffect = result.quickNoteTransfer
      || result.inverseOperations?.some((operation: any) => Array.isArray(operation.quickNoteEffects)
        && operation.quickNoteEffects.length > 0);
    if (sent.kind === 'edit' && rootResult && !hasQuickNoteEffect
        && (!Number.isSafeInteger(rootBoard?.payload?.historyFloor)
          || rootResult.revision >= rootBoard.payload.historyFloor)) {
      history.positionFollowupRevision = rootResult.revision;
    }
  };

  const recordAcceptedHistory = (result: any, sent: any, scopeProof: any) => {
    // Keep newer socket snapshots deferred. Reapplying them here would merge
    // same-field edits without server conflict checks.
    const history: any = compactHistory(sent.root, result);
    historyCommentScopeProofs.set(history, scopeProof);
    if (Array.isArray(result.changedLabelIds) && result.changedLabelIds.length > 0) state.labelCatalogVersion += 1;
    const isHistoryAction = sent.kind === 'undo' || sent.kind === 'redo';
    if (isHistoryAction) {
      state.historyActionVersion += 1;
      const source = (sent.kind === 'undo' ? past : future).at(-1);
      state.lastHistoryAction = source ? { version: state.historyActionVersion, sourceMutationId: source.mutationId, mutationId: history.mutationId } : null;
    }
    if (sent.kind === 'undo') { past.pop(); future.push(history); }
    else if (sent.kind === 'redo') { future.pop(); past.push(history); }
    else if (sent.positionFollowup) {
      recordPositionFollowup(result, sent, history);
      future.length = 0;
    } else {
      recordPositionFollowupBase(result, sent, history);
      past.push(history);
      future.length = 0;
    }
    if (sent.kind === 'quick-note-transfer' || isHistoryAction) state.quickNotesVersion += 1;
    if (past.length > 100) past.shift();
  };

  const resolveHistoryBoards = (entry: any) => {
    if (!entry || !Array.isArray(entry.boardIds) || entry.boardIds.length === 0) return null;
    const resolved: any[] = [];
    for (const boardId of entry.boardIds) {
      const matches = [...boards.values()].filter(board => board.stableId === boardId);
      if (!matches.length) return null;
      const current = matches.reduce((latest, board) => board.revision > latest.revision ? board : latest);
      if (matches.some(board => board.revision === current.revision && !sameItems(board.baseline, current.baseline))) return null;
      resolved.push({ boardId, boardScope: `${current.shared ? 'shared:' : ''}${current.stableId}`, items: clone(current.desired) });
    }
    return resolved;
  };

  const checkHistoryDraftGuard: any = (kind: any, entry: any) => {
    if (typeof state.historyDraftGuard !== 'function') {
      return 'Comment reply draft protection is not ready. Try again when the board is ready.';
    }
    const affectedBoards = resolveHistoryBoards(entry);
    if (!affectedBoards) return 'The affected board state is not available. Reload the boards before using history.';
    try {
      const result: any = state.historyDraftGuard({ kind, entry: clone(entry), affectedBoards,
        scopeProof: historyCommentScopeProofs.get(entry) || null });
      return result === true ? '' : (typeof result === 'string' && result ? result : 'Resolve comment reply drafts on the affected boards before using history.');
    } catch {
      return 'Comment reply drafts could not be checked safely. Resolve them or restore browser storage before using history.';
    }
  };

  const startHistory = (kind: any) => {
    if (state.historyBusy || interactionTokens.size > 0 || state.status === 'conflict' || !(kind === 'undo' ? past.length || dirty() : future.length)) return false;
    const initialEntry = (kind === 'undo' ? past : future).at(-1);
    const initialBlock: any = initialEntry
      ? checkHistoryDraftGuard(kind, initialEntry)
      : typeof state.historyDraftGuard === 'function'
        ? (() => {
          try {
            const result: any = state.historyDraftGuard({ kind, entry: null, affectedBoards: [] });
            return result === true ? '' : (typeof result === 'string' && result ? result : 'Resolve comment reply drafts before using history.');
          } catch { return 'Comment reply drafts could not be checked safely. Restore browser storage before using history.'; }
        })()
        : 'Comment reply draft protection is not ready. Try again when the board is ready.';
    if (initialBlock) {
      state.historyBlockMessage = initialBlock;
      emit();
      return false;
    }
    state.historyBlockMessage = '';
    state.historyBusy = true;
    state.historyActionBusy = true;
    emit();
    (async () => {
      await getStore().flush();
      if (interactionTokens.size > 0 || state.flight || dirty() || state.status === 'conflict' || !state.active) return;
      drainRemote(true);
      const entry = (kind === 'undo' ? past : future).at(-1);
      if (!entry?.inverseOperations?.length) return;
      const block = checkHistoryDraftGuard(kind, entry);
      if (block) {
        state.historyBlockMessage = block;
        emit();
        return;
      }
      const rootBoard = boards.get(entry.root);
      if (!rootBoard) throw new Error('A board needed for this undo is no longer available locally. Download your unsaved work.');
      const currentCanonicalBoard = (boardId: any) => {
        const matches = [...boards.values()].filter(board => board.stableId === boardId);
        if (!matches.length) throw new Error('A board needed for this undo is no longer available locally. Download your unsaved work.');
        const current = matches.reduce((latest, board) => board.revision > latest.revision ? board : latest);
        if (matches.some(board => board.revision === current.revision && !sameItems(board.baseline, current.baseline))) {
          throw new Error('A board alias has conflicting saved content. Reload the boards before undo or redo.');
        }
        return current;
      };
      const boardRevisions = Object.fromEntries(entry.boardIds.map((boardId: any) => [boardId, currentCanonicalBoard(boardId).revision]));
      const currentRoot = currentCanonicalBoard(rootBoard.stableId);
      const participants = [...boards].filter(([key, board]) => key === entry.root || entry.boardIds.includes(board.stableId));
      state.flight = {
        root: entry.root, kind,
        captured: Object.fromEntries(participants.map(([alias, board]) => [alias, clone(board.desired)])),
        accessGenerations: accessGenerationSnapshot(participants.map(([alias]) => alias)),
        body: {
          mutationId: `${rootBoard.epoch}:${crypto.randomUUID()}`, baseRevision: currentRoot.revision,
          boardRevisions,
          operations: clone(entry.inverseOperations)
        }
      };
      state.status = 'saving'; update();
      await getStore().flush();
    })().catch(cause => { state.status = 'conflict'; state.error = cause.message; update(); })
      .finally(() => { state.historyBusy = false; state.historyActionBusy = false; drainRemote(); emit(); });
    return true;
  };

  return {
    recordAcceptedHistory,
    collectAcceptedHistoryScopes,
    actions: {
      undo: () => startHistory('undo'),
      redo: () => startHistory('redo'),
    }
  };
}

export type CoordinatorHistory = ReturnType<typeof createCoordinatorHistory>;
