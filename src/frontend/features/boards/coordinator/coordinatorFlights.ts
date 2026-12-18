import {
  revision, clone, findNotePlacement, notePlacementRef, expectedGroupRevisionField,
  CLONE_SOURCE_KINDS, pruneSyncedNoteCopies, equal
} from './coordinatorBoardCache';
import { itemSection } from '../../../../shared/domain/itemSections';
import { collectSyncedNoteChanges, diffBoard } from '../coordinatorState';
import { MAX_OPERATIONS, MAX_BOARD_REQUEST_BYTES } from '../../../../shared/domain/limits';
import { isValidCloneEntityId } from '../cloneIntents';
import type { CoordinatorRuntime } from './coordinatorTypes';
import type { CoordinatorCache } from './coordinatorCache';
import type { CoordinatorAccess } from './coordinatorAccess';

function buildSyncedNoteOperations(groups: any) {
  const byBoard = new Map<any, any>();
  const sharedChangesByGroup = new Map<any, any>();
  for (const group of groups) {
    sharedChangesByGroup.set(group.groupId, group.changes);
    const entry = group.placements[0];
    const placement = entry?.placement || group.source;
    const op = {
      type: 'note.sharedPatch', boardId: entry?.boardId || group.boardId,
      id: placement.item.id,
      ...(placement.containerId ? { containerId: placement.containerId } : {}),
      expectedItemRevision: placement.containerId ? placement.parentRevision : revision(placement.item),
      expectedGroupRevision: group.expectedGroupRevision,
      changes: clone(group.changes)
    };
    const list = byBoard.get(placement.boardId) || [];
    list.push(op);
    byBoard.set(placement.boardId, list);
  }
  return { byBoard, sharedChangesByGroup };
}

function compactMoves(operations: any, boards: any) {
  const deletes = new Map<any, any>(operations.filter((op: any) => op.type === 'item.delete').map((op: any) => [op.itemId, op]));
  const consumed = new Set<any>();
  const moves = new Map<any, any>();
  for (const op of operations) {
    const source = deletes.get(op.itemId);
    if (op.type !== 'item.create' || !source || source.boardId === op.boardId) continue;
    consumed.add(source);
    moves.set(op, {
      type: 'item.move', boardId: source.boardId, toBoardId: op.boardId, itemId: op.itemId,
      expectedItemRevision: source.expectedItemRevision,
      expectedDestinationRevision: boards.get(op.boardId).revision,
      position: op.position, changes: { x: op.item.x, y: op.item.y, section: itemSection(op.item), data: op.item.data }
    });
  }
  return operations.filter((op: any) => !consumed.has(op)).map((op: any) => moves.get(op) || op)
    .sort((a: any, b: any) => Number(a.type === 'item.reorder') - Number(b.type === 'item.reorder'));
}

const PENDING_CLONE_SOURCE_ORDER = ['cloneSources', 'commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'taskAssignmentCloneSources', 'todoSharedCloneSources'];

const pendingCloneManifest = (pending: Record<string, any[]>) => {
  const fields = PENDING_CLONE_SOURCE_ORDER.filter(field => pending[field].length);
  if (!fields.length) return {};
  return { cloneManifestPending: true, ...Object.fromEntries(fields.map(field => [field, pending[field]])) };
};

export function createCoordinatorFlights(
  runtime: CoordinatorRuntime,
  cache: CoordinatorCache,
  access: CoordinatorAccess
) {
  const { actor, boards, dirtyBoardIds } = runtime;
  const { boardKey, pruneItemCloneSources } = cache;
  const { boardAllowed } = access;

  const flightOwnerScope = (board: any) => (board.shared
    ? (board.payload?.ownerUserId || board.payload?.ownerId || board.stableId)
    : actor);
  // A single request must stay within one authorization namespace. This
  // avoids combining an owner board with a shared board (or boards from
  // different owners) into one atomic batch.
  const selectFlightBoards = (allChanged: any[]) => {
    const [, firstBoard] = allChanged[0];
    const ownerScope = flightOwnerScope(firstBoard);
    return allChanged.filter(([, board]) => board.shared === firstBoard.shared && flightOwnerScope(board) === ownerScope);
  };
  const withRequestBoardIds = (operation: any) => {
    const next = { ...operation };
    const source = boards.get(operation.boardId);
    if (source) next.boardId = source.requestId || operation.boardId;
    if (operation.toBoardId) {
      const destination = boards.get(operation.toBoardId);
      next.toBoardId = destination?.requestId || operation.toBoardId;
    }
    return next;
  };
  const syncedNoteCopyOperation = (board: any, targetItemId: any, intent: any) => {
    const targetPlacement = findNotePlacement(board.desired, targetItemId);
    const sourcePlacement = findNotePlacement(board.desired, intent.source.itemId);
    if (!targetPlacement || findNotePlacement(board.baseline, targetItemId)
        || !sourcePlacement || sourcePlacement.item.type !== targetPlacement.item.type) return null;
    const sourceBoard = boards.get(boardKey(intent.source.boardKey));
    if (!sourceBoard || sourceBoard.stableId !== intent.source.boardId) {
      throw new Error('The source note changed boards before the copy could be synced.');
    }
    return {
      type: 'note.sync',
      source: notePlacementRef(sourceBoard.requestId || sourceBoard.stableId, intent.source.itemId, intent.source.containerId),
      target: notePlacementRef(board.requestId || board.stableId, targetItemId, targetPlacement.containerId),
      ...expectedGroupRevisionField(intent.expectedGroupRevision)
    };
  };
  const buildFlightOperations = (changed: any[]) => {
    const syncedOperations = buildSyncedNoteOperations(collectSyncedNoteChanges(changed));
    const operations = compactMoves([
      ...[...syncedOperations.byBoard.values()].flat(),
      ...changed.flatMap(([id, board]) => diffBoard(id, board, syncedOperations.sharedChangesByGroup))
    ], boards).map(withRequestBoardIds);
    for (const [, board] of changed) {
      for (const [targetItemId, intent] of Object.entries<any>(board.syncedNoteCopies || {})) {
        const operation = syncedNoteCopyOperation(board, targetItemId, intent);
        if (operation) operations.push(operation);
      }
    }
    if (operations.length > MAX_OPERATIONS) {
      throw new Error(`This edit needs ${operations.length} operations. The limit is ${MAX_OPERATIONS}. Your edits are still in this tab.`);
    }
    return operations;
  };
  const encodeFlightBody = (body: any) => {
    let serializedBody: string;
    try { serializedBody = JSON.stringify(body); }
    catch { throw new Error('These changes cannot be encoded for saving. Your edits are still in this tab.'); }
    if (new TextEncoder().encode(serializedBody).byteLength > MAX_BOARD_REQUEST_BYTES) {
      throw new Error(`This save is larger than ${Math.round(MAX_BOARD_REQUEST_BYTES / (1024 * 1024))} MiB. Your edits are still in this tab.`);
    }
    return serializedBody;
  };
  const collectBoardPendingCloneSources = (pending: Record<string, any[]>, destinationBoardKey: any, board: any, destinationOwnerId: any) => {
    for (const kind of CLONE_SOURCE_KINDS) {
      const desiredIds = kind.collect(board.desired);
      const baselineIds = kind.collect(board.baseline);
      for (const [itemId, source] of Object.entries<any>(board[kind.field] || {})) {
        if (!desiredIds.has(itemId) || baselineIds.has(itemId)) continue;
        if (!isValidCloneEntityId(itemId) || typeof destinationOwnerId !== 'string'
            || !kind.isValid(source, destinationOwnerId)) {
          throw new Error(`${kind.subject} Your edits are still in this tab.`);
        }
        pending[kind.field].push({ boardKey: destinationBoardKey, itemId, source: clone(source) });
      }
    }
  };
  const collectPendingCloneSources = (changed: any[], destinationOwnerId: any) => {
    const pending: Record<string, any[]> = Object.fromEntries(CLONE_SOURCE_KINDS.map(kind => [kind.field, []]));
    for (const [destinationBoardKey, board] of changed) {
      pruneItemCloneSources(board);
      board.syncedNoteCopies = pruneSyncedNoteCopies(board.syncedNoteCopies, board.desired, board.baseline);
      collectBoardPendingCloneSources(pending, destinationBoardKey, board, destinationOwnerId);
    }
    return pending;
  };
  const singleNotePatchIndex = (body: any, board: any) => {
    const operation = body.operations[0];
    if (!board || board.shared || body.source || body.operations.length !== 1
        || operation.type !== 'item.patch' || operation.boardId !== board.stableId
        || board.revision !== body.baseRevision || !Object.hasOwn(operation.changes || {}, 'data')
        || Object.keys(operation.changes).length !== 1) return -1;
    return board.baseline.findIndex((item: any) => item.id === operation.itemId && item.type === 'note');
  };
  const captureNotePatchItems = (board: any) => board.desired.map((item: any, index: number) => {
    const baseline = board.baseline[index];
    // Baseline rows are coordinator-owned. Reuse an exact match while keeping
    // the flight independent of the desired items exposed to the editor.
    return equal(baseline, item) ? baseline : clone(item);
  });
  const notePatchRequest = (sent: any, board: any) => {
    if (sent.kind !== 'edit' || sent.positionFollowup || Object.keys(sent.captured).length !== 1) return null;
    const index = singleNotePatchIndex(sent.body, board);
    return index < 0 ? null : { baseline: board.baseline, index, operation: sent.body.operations[0] };
  };
  const makeFlight = () => {
    const allChanged = [...boards.entries()].filter(([id]) => dirtyBoardIds.has(id));
    if (!allChanged.length) return null;
    if (allChanged.some(([, board]) => !boardAllowed(board))) {
      throw Object.assign(new Error('You can no longer edit this board. Your edits are still in this tab.'), { status: 403 });
    }
    const changed = selectFlightBoards(allChanged);
    const [root, rootBoard] = changed[0];
    if (!rootBoard.epoch) throw new Error('Versioned saves are unavailable. Keep your unsaved work.');
    const operations = buildFlightOperations(changed);
    const body = {
      mutationId: `${rootBoard.epoch}:${crypto.randomUUID()}`, baseRevision: rootBoard.revision,
      boardRevisions: Object.fromEntries(changed.map(([, board]) => [board.stableId, board.revision])), operations: clone(operations),
      ...(changed.some(([, board]) => board.archiveImportPending) ? { source: 'board-archive-import' } : {})
    };
    const serializedBody = encodeFlightBody(body);
    const pending = collectPendingCloneSources(changed, rootBoard.payload?.ownerUserId);
    for (const [, board] of changed) delete board.archiveImportPending;
    const captureNotePatch = changed.length === 1 && singleNotePatchIndex(body, rootBoard) >= 0;
    return {
      root, kind: 'edit', captured: captureNotePatch ? { [root]: captureNotePatchItems(rootBoard) }
        : Object.fromEntries(changed.map(([id, board]) => [id, clone(board.desired)])),
      accessGenerations: Object.fromEntries(changed.map(([id, board]) => [id, board.accessGeneration || 0])),
      body, serializedBody,
      ...pendingCloneManifest(pending)
    };
  };

  return {
    notePatchRequest,
    makeFlight
  };
}

export type CoordinatorFlights = ReturnType<typeof createCoordinatorFlights>;
