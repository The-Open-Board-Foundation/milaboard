import { isValidCloneEntityId } from '../cloneIntents';
import { itemSection } from '../../../../shared/domain/itemSections';
import { revision, clone, singleBoardBody, firstById, currentViewCheck, sameItems } from './coordinatorBoardCache';
import { MAX_OPERATIONS, MAX_BOARD_REQUEST_BYTES } from '../../../../shared/domain/limits';
import { translateItemPosition } from '../../../../shared/domain/itemTranslation';
import { COLUMN_CONVERSION_OPERATION } from '../../../../shared/domain/columnConversion';
import { NOTE_CONVERT_TYPE_OPERATION } from '../../../../shared/domain/operationTypes';
import { isValidMutationUndoGroup } from '../../../../shared/domain/undoGroup';
import type { CoordinatorRuntime, CoordinatorStore } from './coordinatorTypes';
import type { CoordinatorCache } from './coordinatorCache';
import type { CoordinatorPersistence } from './coordinatorPersistence';
import type { CoordinatorScheduler } from './coordinatorScheduler';
import type { CoordinatorAccess } from './coordinatorAccess';

const encodedRequestBytes = (body: any) => {
  try { return new TextEncoder().encode(JSON.stringify(body)).byteLength; }
  catch { return null; }
};
const positionCaptureIsValid = (capture: any) => Boolean(capture) && typeof capture.root === 'string'
  && typeof capture.rootBoardId === 'string' && typeof capture.sourceMutationId === 'string'
  && Number.isSafeInteger(capture.sourceRootRevision) && Array.isArray(capture.targetMutationIds);
const sameCapturedPositionSource = (latest: any, capture: any) => latest.rootBoardId === capture.rootBoardId
  && latest.sourceMutationId === capture.sourceMutationId
  && latest.sourceRootRevision === capture.sourceRootRevision
  && latest.targetMutationIds.length === capture.targetMutationIds.length
  && latest.targetMutationIds.every((id: any, index: any) => id === capture.targetMutationIds[index]);
const positionFollowupEntryIsValid = (position: any, seen: Set<any>) => Boolean(position) && isValidCloneEntityId(position.id)
  && !seen.has(position.id)
  && [position.expectedX, position.expectedY, position.x, position.y].every(Number.isFinite)
  && !(position.x === position.expectedX && position.y === position.expectedY);
const itemAtExpectedPosition = (item: any, position: any) => item.x === position.expectedX && item.y === position.expectedY;
const positionFollowupItemsMatch = (baseline: any, desired: any, position: any) => Boolean(baseline && desired)
  && itemAtExpectedPosition(baseline, position) && itemAtExpectedPosition(desired, position)
  && itemSection(baseline) === 'canvas'
  && baseline.data?.locked !== true && desired.data?.locked !== true
  && Number.isSafeInteger(revision(baseline)) && revision(baseline) >= 0;

export function createCoordinatorPositions(
  runtime: CoordinatorRuntime,
  cache: CoordinatorCache,
  persistence: CoordinatorPersistence,
  scheduler: CoordinatorScheduler,
  access: CoordinatorAccess,
  getStore: () => CoordinatorStore
) {
  const { past, boards, actor, state, recoveryInvalid, storageReadable, interactionTokens } = runtime;
  const { boardKey, dirty, refreshDirty, pruneItemCloneSources } = cache;
  const { update, recoveryWriter } = persistence;
  const { schedule } = scheduler;
  const { boardAllowed, accessGenerationSnapshot } = access;

  const applyPositionList = (items: any, positions: any, boardId: any, { requireRevision = false }: any = {}) => {
    if (!Array.isArray(items) || !Array.isArray(positions) || positions.length === 0
        || positions.length > MAX_OPERATIONS) return null;
    const nextItems = clone(items);
    const byId = new Map<any, any>(nextItems.map((item: any) => [item.id, item]));
    const seen = new Set<any>();
    const operations: any[] = [];
    for (const position of positions) {
      if (!position || !isValidCloneEntityId(position.id) || seen.has(position.id)
          || ![position.expectedX, position.expectedY, position.x, position.y].every(Number.isFinite)
          || (position.x === position.expectedX && position.y === position.expectedY)) return null;
      seen.add(position.id);
      const item = byId.get(position.id);
      if (!item || item.x !== position.expectedX || item.y !== position.expectedY
          || itemSection(item) !== 'canvas' || item.data?.locked === true
          || (requireRevision && (!Number.isSafeInteger(revision(item)) || revision(item) < 0))) return null;
      if (item.type === 'arrow') {
        const dx = position.x - position.expectedX;
        const dy = position.y - position.expectedY;
        const translated = translateItemPosition({ ...item, section: itemSection(item) }, dx, dy);
        if (!translated) return null;
        item.x = translated.x;
        item.y = translated.y;
        item.data = translated.data;
        operations.push({ type: 'item.translate', boardId, itemId: item.id, expectedItemRevision: revision(item), dx, dy });
      } else {
        const changes: Record<string, any> = {};
        if (position.x !== position.expectedX) changes.x = position.x;
        if (position.y !== position.expectedY) changes.y = position.y;
        Object.assign(item, changes);
        operations.push({ type: 'item.patch', boardId, itemId: item.id, changes, expectedItemRevision: revision(item) });
      }
    }
    return { items: nextItems, operations };
  };

  const deferredPositionSourceIsEligible = (sent: any, board: any, root: any) => Boolean(sent && board
    && sent.kind === 'edit' && !sent.cloneManifestPending
    && !sent.cloneSources?.length && !sent.commentCloneSources?.length && !sent.labelCloneSources?.length && !sent.mentionCloneSources?.length
    && sent.root === root && board.stableId
    && !sent.body?.operations?.some((operation: any) => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERT_TYPE_OPERATION, 'boards.clone', 'comments.clone', 'labels.clone', 'mentions.clone', 'labels.createAndAssign'].includes(operation.type))
    && sent.body.boardRevisions[board.stableId] !== undefined
    && sent.body.operations?.length > 0
    && sent.body.operations.some((operation: any) => operation.boardId === board.stableId));

  const deferredMarkerIsEligible = (sent: any, board: any, marker: any) => Boolean(marker)
    && deferredPositionSourceIsEligible(sent, board, sent.root)
    && marker.sourceMutationId === sent.body.mutationId && marker.rootBoardId === board.stableId
    && Array.isArray(marker.positions) && marker.positions.length > 0
    && boardAllowed(board) && board.payload?.containerMode !== 'column';
  const capturedMatchesExpectedPositions = (captured: any, positions: any) => {
    const capturedById = new Map<any, any>(captured.map((item: any) => [item.id, item]));
    return positions.every((position: any) => {
      const item = capturedById.get(position.id);
      return Boolean(item) && item.x === position.expectedX && item.y === position.expectedY;
    });
  };
  const groupedUndoTargetsBoard = (grouped: any, board: any, sourceMutationId: any) => (grouped.type === 'mutation.undo'
    ? grouped.targetBoardId === board.stableId && grouped.targetMutationId === sourceMutationId
    : grouped.type === 'mutation.undoGroup' && isValidMutationUndoGroup(grouped)
      && grouped.targetBoardId === board.stableId);
  const boardAboveHistoryFloor = (board: any) => !Number.isSafeInteger(board.payload?.historyFloor)
    || board.revision >= board.payload.historyFloor;
  const deferredSourceMatchesFlight = (sent: any, board: any, source: any, sourceIds: any) => source.root === sent.root
    && source.mutationId === (sent.positionFollowup?.sourceMutationId || sent.body.mutationId)
    && sourceIds.includes(sent.body.mutationId)
    && source.positionFollowupRevision === board.revision
    && source.boardIds.includes(board.stableId);
  const canGroupDeferredPositions = (sent: any, board: any, source: any) => {
    const grouped = source?.inverseOperations?.[0];
    const sourceMutationId = source?.mutationId;
    const sourceIds = grouped?.type === 'mutation.undoGroup'
      ? grouped.targetMutationIds
      : [sourceMutationId];
    return Boolean(source) && deferredSourceMatchesFlight(sent, board, source, sourceIds)
      && Boolean(grouped) && source.inverseOperations.length === 1
      && groupedUndoTargetsBoard(grouped, board, sourceMutationId)
      && !grouped.quickNoteEffects && sourceIds.length < 32
      && boardAboveHistoryFloor(board);
  };
  const makeDeferredPositionFlight = (sent: any, board: any) => {
    const marker = sent?.deferredPositionFollowup;
    const captured = sent?.captured?.[sent.root];
    if (!deferredMarkerIsEligible(sent, board, marker)) return null;
    const applied = applyPositionList(board.baseline, marker.positions, board.stableId, { requireRevision: true });
    if (!applied || !captured) return null;
    if (!capturedMatchesExpectedPositions(captured, marker.positions)) return null;
    const body = singleBoardBody(board, `${board.epoch}:${crypto.randomUUID()}`, applied.operations);
    const requestBytes = encodedRequestBytes(body);
    if (requestBytes === null || requestBytes > MAX_BOARD_REQUEST_BYTES) return null;

    const source = past.at(-1);
    const sourceMutationId = source?.mutationId;
    const canGroup = canGroupDeferredPositions(sent, board, source);
    return {
      root: sent.root,
      kind: 'edit',
      ...(canGroup ? {
        positionFollowup: { sourceMutationId, sourceRootRevision: board.revision }
      } : { durablePositionOnly: true }),
      captured: { [sent.root]: applied.items },
      accessGenerations: { [sent.root]: board.accessGeneration || 0 },
      body
    };
  };

  const capturePositionFollowup: any = (rootId: string) => {
    const key = boardKey(rootId);
    const board = boards.get(key);
    const source = past.at(-1);
    if (!actor || !state.active || !board || !boardAllowed(board) || !board.epoch
        || board.payload?.containerMode === 'column' || recoveryInvalid || !storageReadable
        || state.recovering || state.protocolBlocked || state.status !== 'saved' || state.flight || dirty()
        || state.running || state.historyBusy || interactionTokens.size > 0 || !source
        || source.root !== key || !Number.isSafeInteger(source.positionFollowupRevision)
        || source.positionFollowupRevision !== board.revision) return null;
    const grouped = source.inverseOperations?.[0];
    if (source.inverseOperations?.length !== 1
        || (grouped?.type === 'mutation.undoGroup'
          && (!isValidMutationUndoGroup(grouped) || grouped.targetBoardId !== board.stableId))
        || (grouped?.type !== 'mutation.undoGroup'
          && (grouped?.type !== 'mutation.undo' || grouped.targetBoardId !== board.stableId
            || grouped.targetMutationId !== source.mutationId))) return null;
    const targetMutationIds = grouped.type === 'mutation.undoGroup'
      ? [...grouped.targetMutationIds]
      : [source.mutationId];
    if (targetMutationIds.length < 1 || targetMutationIds.length >= 32
        || new Set<any>(targetMutationIds).size !== targetMutationIds.length) return null;
    return {
      root: key,
      rootBoardId: board.stableId,
      sourceMutationId: source.mutationId,
      sourceRootRevision: source.positionFollowupRevision,
      targetMutationIds
    };
  };

  /**
   * Save measured position follow-ups. For arrows, x/y are the wrapper origin
   * plus the geometry translation delta, not the arrow endpoint target.
   */
  const positionFollowupBoardBlocked = (board: any) => !boardAllowed(board) || !board.epoch
    || board.payload?.containerMode === 'column' || recoveryInvalid || !storageReadable
    || state.recovering || state.protocolBlocked || state.status !== 'saved' || state.flight || dirty()
    || state.running || state.historyBusy || interactionTokens.size > 0;
  const positionFollowupSourceChanged = (capture: any, key: any, board: any) => {
    const latestCapture = capturePositionFollowup(key);
    return !actor || !state.active || !board || !latestCapture || key !== capture.root
      || !sameCapturedPositionSource(latestCapture, capture)
      || board.revision !== capture.sourceRootRevision || positionFollowupBoardBlocked(board);
  };
  const positionFollowupOperation = (board: any, baseline: any, desired: any, position: any) => {
    if (baseline.type === 'arrow') {
      const dx = position.x - position.expectedX;
      const dy = position.y - position.expectedY;
      const translated = translateItemPosition({ ...baseline, section: itemSection(baseline) }, dx, dy);
      if (!translated) throw new Error('Only free canvas arrows can be translated by a position follow-up.');
      desired.x = translated.x;
      desired.y = translated.y;
      desired.data = translated.data;
      return {
        type: 'item.translate', boardId: board.stableId, itemId: position.id,
        expectedItemRevision: revision(baseline), dx, dy
      };
    }
    const changes: Record<string, any> = {};
    if (position.x !== position.expectedX) changes.x = position.x;
    if (position.y !== position.expectedY) changes.y = position.y;
    Object.assign(desired, changes);
    return {
      type: 'item.patch', boardId: board.stableId, itemId: position.id, changes,
      expectedItemRevision: revision(baseline)
    };
  };
  const buildPositionFollowupOperations = (board: any, nextDesired: any, positions: any[]) => {
    const seen = new Set<any>();
    const operations: any[] = [];
    const baselineById = firstById(board.baseline);
    const desiredById = firstById(nextDesired);
    for (const position of positions) {
      if (!positionFollowupEntryIsValid(position, seen)) {
        throw new Error('The position follow-up contains an invalid or unchanged item position.');
      }
      seen.add(position.id);
      const baseline = baselineById.get(position.id);
      const desired = desiredById.get(position.id);
      if (!positionFollowupItemsMatch(baseline, desired, position)) {
        throw new Error('An item changed before the position follow-up could be saved.');
      }
      operations.push(positionFollowupOperation(board, baseline, desired, position));
    }
    return operations;
  };
  const positionFollowupCommitted = (mutationId: any) => past.some((history: any) => history.mutationId === mutationId
    || history.inverseOperations?.some((operation: any) => operation.type === 'mutation.undoGroup'
      && operation.targetMutationIds.includes(mutationId)));

  /**
   * Save measured position follow-ups. For arrows, x/y are the wrapper origin
   * plus the geometry translation delta, not the arrow endpoint target.
   */
  async function savePositionFollowup(capture: any, positions: Array<{id:string,expectedX:number,expectedY:number,x:number,y:number}>, { isCurrent }: any = {}) {
    const currentView = currentViewCheck(isCurrent);
    if (!positionCaptureIsValid(capture) || !Array.isArray(positions) || positions.length === 0
        || positions.length > MAX_OPERATIONS || !currentView()) {
      throw new Error('The position follow-up details are invalid or no longer current.');
    }
    const key = boardKey(capture.root);
    const board = boards.get(key);
    if (positionFollowupSourceChanged(capture, key, board)) {
      throw new Error('The source save or board state changed. Keep the items in their current positions and retry.');
    }
    const nextDesired = clone(board.desired);
    const operations = buildPositionFollowupOperations(board, nextDesired, positions);
    if (!currentView()) throw new Error('The board changed before the position follow-up could be sent.');

    const mutationId = `${board.epoch}:${crypto.randomUUID()}`;
    const body = singleBoardBody(board, mutationId, operations);
    const requestBytes = encodedRequestBytes(body);
    if (requestBytes === null) throw new Error('The position follow-up cannot be encoded.');
    if (requestBytes > MAX_BOARD_REQUEST_BYTES) {
      throw new Error('The position follow-up is too large to save.');
    }
    board.desired = nextDesired;
    refreshDirty(key, board);
    state.flight = {
      root: key,
      kind: 'edit',
      positionFollowup: {
        sourceMutationId: capture.sourceMutationId,
        sourceRootRevision: capture.sourceRootRevision
      },
      captured: { [key]: clone(nextDesired) },
      accessGenerations: accessGenerationSnapshot([key]),
      body
    };
    state.status = 'saving';
    state.error = '';
    update();
    await getStore().flush();
    if (positionFollowupCommitted(mutationId)) return true;
    throw new Error(state.error || 'Waiting to save. We’ll try again automatically.');
  }

  const flightBlocksPositionChanges = (sent: any) => (sent
    ? sent.kind !== 'edit' || sent.cloneManifestPending === true
      || sent.body?.operations?.some((operation: any) => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERT_TYPE_OPERATION].includes(operation.type))
    : Boolean(state.running));
  const positionEditingSuspended = () => recoveryInvalid || !storageReadable
    || recoveryWriter.storageWriteWarning || state.recovering || state.protocolBlocked || state.status === 'conflict' || state.status === 'error'
    || state.historyBusy || state.historyActionBusy || state.preparingConversion || interactionTokens.size > 0;
  const positionChangesBlocked = (board: any, sent: any) => !actor || !state.active || !board || !boardAllowed(board)
    || board.payload?.containerMode === 'column' || positionEditingSuspended()
    || flightBlocksPositionChanges(sent);
  const NO_DEFERRED_POSITIONS = { stagedMarker: undefined, deferred: false };
  const applyStagedPositionMarker = (sent: any, board: any, key: any, stagedMarker: any) => {
    if (stagedMarker !== undefined) sent.deferredPositionFollowup = stagedMarker;
    else if (sent.deferredPositionFollowup && deferredPositionSourceIsEligible(sent, board, key)) {
      delete sent.deferredPositionFollowup;
    }
  };
  // Returns the merged marker positions, or null when the new positions do
  // not continue from the captured source save.
  const mergeDeferredMarkerPositions = (sourceCaptured: any, existing: any, board: any, positions: any[]) => {
    const originalById = new Map<any, any>(sourceCaptured.map((item: any) => [item.id, item]));
    const markerById = new Map<any, any>((existing?.positions || []).map((position: any) => [position.id, { ...position }]));
    for (const position of positions) {
      const original = originalById.get(position.id);
      const current = board.desired.find((item: any) => item.id === position.id);
      if (!original || !current || !itemAtExpectedPosition(current, position)) return null;
      const expected = markerById.get(position.id);
      if (!expected && !itemAtExpectedPosition(original, position)) return null;
      const markerPosition = {
        id: position.id,
        expectedX: expected?.expectedX ?? original.x,
        expectedY: expected?.expectedY ?? original.y,
        x: position.x,
        y: position.y
      };
      if (markerPosition.x === markerPosition.expectedX && markerPosition.y === markerPosition.expectedY) {
        markerById.delete(position.id);
      } else markerById.set(position.id, markerPosition);
    }
    return [...markerById.values()];
  };
  const canAggregateDeferredPositions = (sourceCaptured: any, existing: any, board: any) => {
    if (!existing) return Boolean(sourceCaptured) && sameItems(board.desired, sourceCaptured);
    if (existing.sealed) return false;
    const priorProjection = applyPositionList(sourceCaptured, existing.positions, board.stableId);
    if (!priorProjection) return false;
    return sameItems(board.desired, priorProjection.items);
  };
  const stageDeferredPositions = (sent: any, board: any, key: any, positions: any[]) => {
    const sourceCaptured = sent.captured?.[key];
    const existing = sent.deferredPositionFollowup;
    const stagedMarker = existing ? clone(existing) : undefined;
    if (!canAggregateDeferredPositions(sourceCaptured, existing, board)) {
      if (existing) stagedMarker.sealed = true;
      return { stagedMarker, deferred: false };
    }
    const markerPositions = mergeDeferredMarkerPositions(sourceCaptured, existing, board, positions);
    if (!markerPositions || markerPositions.length > MAX_OPERATIONS) {
      if (existing) stagedMarker.sealed = true;
      return { stagedMarker, deferred: false };
    }
    if (!markerPositions.length) return { stagedMarker: undefined, deferred: false };
    return {
      stagedMarker: {
        rootBoardId: board.stableId,
        sourceMutationId: sent.body.mutationId,
        sealed: false,
        positions: markerPositions
      },
      deferred: true
    };
  };

  return {
    makeDeferredPositionFlight,
    actions: {
      capturePositionFollowup,
      savePositionFollowup,
      applyPositionChanges(rootId: string, positions: Array<{id:string,expectedX:number,expectedY:number,x:number,y:number}>, { isCurrent }: any = {}) {
        const rejected = { accepted: false, items: null, deferred: false };
        const currentView = currentViewCheck(isCurrent);
        const key = boardKey(rootId);
        const board = boards.get(key);
        const sent = state.flight;
        if (!currentView() || positionChangesBlocked(board, sent)) return rejected;
        const applied = applyPositionList(board.desired, positions, board.stableId);
        if (!applied || !currentView()) return rejected;

        const isRootFlight = Boolean(sent) && key === sent.root;
        const staged = isRootFlight && deferredPositionSourceIsEligible(sent, board, key)
          ? stageDeferredPositions(sent, board, key, positions)
          : NO_DEFERRED_POSITIONS;

        if (!currentView()) return rejected;
        if (isRootFlight) applyStagedPositionMarker(sent, board, key, staged.stagedMarker);
        board.desired = applied.items;
        pruneItemCloneSources(board);
        refreshDirty(key, board);
        if (state.status !== 'conflict') state.status = dirty() || state.flight ? 'saving' : 'saved';
        update();
        schedule();
        return { accepted: true, items: clone(board.desired), deferred: staged.deferred };
      },
    }
  };
}

export type CoordinatorPositions = ReturnType<typeof createCoordinatorPositions>;
