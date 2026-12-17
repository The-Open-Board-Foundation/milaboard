import { onSaveResume, retryableSave, retryDelay } from '../lib/saveRetry';
import { MAX_BOARD_DELTA_REPLACEMENTS, type BoardDeltaMessage } from '../../shared/domain/boardDelta';
import { createId } from '../../shared/id';
import { createCoordinatorRecoveryWriter, pruneRecoveryArchives, readCoordinatorRecovery } from '../features/boards/coordinatorRecoveryStore';
import { createCoordinatorUndoHistory } from '../features/boards/coordinatorUndoHistory';
import { cloneSourceKey, findClonePlacement, findTodoPlacement } from '../features/boards/coordinatorCloneSources';
import { collectSyncedNoteChanges, deepEqual, diffBoard, notePlacements, overlay, rebaseItems, stageDisjointNoteEdits } from '../features/boards/coordinatorState';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { api } from '../lib/api';
import { compactHistory, RECOVERY_VERSION } from '../features/boards/recovery';
import { listRecoveryArchives } from '../features/boards/recoveryArchive';
import { createOperationTransport } from '../features/boards/operationTransport';
import { BOARD_OPERATION_PROTOCOL_MISMATCH, BOARD_OPERATION_PROTOCOL_VERSION, STALE_BOARD_REVISION } from '../../shared/config/boardProtocol';
import {
  collectBoardCardIds, isValidBoardCloneSource, isValidCloneEntityId,
  pruneBoardCloneSources, sameBoardCloneSource
} from '../features/boards/cloneIntents';
import { MAX_BOARD_ITEMS, MAX_BOARD_REQUEST_BYTES, MAX_OPERATIONS } from '../../shared/domain/limits';
import { isValidMutationUndoGroup } from '../../shared/domain/undoGroup';
import { getNoteText } from '../../shared/domain/noteContent';
import { hasValidItemSection, itemSection } from '../../shared/domain/itemSections';
import { isItemTranslateOperation, translateItemPosition } from '../../shared/domain/itemTranslation';
import { isCommentOperationType } from '../../shared/domain/commentOperations';
import { isItemReactionOperationType, validateItemReactionOperation } from '../../shared/domain/itemReactions';
import { isTablePasteOperationType } from '../../shared/domain/tablePaste';
import { isTaskAssignmentOperationType, isTaskCutOperationType, validateTaskCutPasteOperation } from '../../shared/domain/taskAssignments';
import {
  applyAuthoritativeCommentCreators,
  applyAuthoritativeCommentMessages,
  collectAuthoritativeCommentCreators,
  collectAuthoritativeCommentMessages
} from '../features/comments/commentMessages';
import {
  collectNonemptyCommentIds, findCommentThread, isValidCommentCloneSource, pruneCommentCloneSources,
  sameCommentCloneSource
} from '../features/comments/commentCloneIntents';
import {
  collectLabelCloneTargetIds, findLabeledItem, findLabeledItemPlacement,
  isValidLabelCloneSourceForDestination, pruneLabelCloneSources, sameLabelCloneSource
} from '../features/labels/labelCloneIntents';
import { validateCommentCloneOperation } from '../../shared/domain/commentClone';
import { validateLabelCloneOperation } from '../../shared/domain/labelClone';
import { isLabelableItemType } from '../../shared/domain/itemLabels';
import { collectMentionCloneIds, isValidMentionCloneSource, pruneMentionCloneSources, sameMentionCloneSource } from '../features/boards/mentionCloneIntents';
import { validateMentionCloneOperation } from '../../shared/domain/mentionClone';
import { validateTrashRestoreOperation } from '../../shared/domain/trashRestore';
import { collectTodoTaskIds, isValidTaskAssignmentCloneSource, pruneTaskAssignmentCloneSources, sameTaskAssignmentCloneSource } from '../features/boards/taskAssignmentCloneIntents';
import { validateTaskAssignmentCloneOperation } from '../../shared/domain/taskAssignments';
import { isSafeCrossOwnerTodoCopyItem, matchesCrossOwnerTodoCopySnapshot, validateTodoSharedCloneOperation } from '../../shared/domain/todoSharedClone';
import { isValidTodoSharedCloneSource, pruneTodoSharedCloneSources, sameTodoSharedCloneSource } from '../features/boards/todoSharedCloneIntents';
import { normalizeTodoDepths } from '../../shared/domain/todoContent';
import { restoreCancelledInteraction } from '../features/canvas/interactions/boardState';

import { COLUMN_CONVERSION_OPERATION } from '../../shared/domain/columnConversion';
import {
  applyBoardReferenceAccessProjection,
  createBoardReferenceAccessProjection,
  mergeBoardReferenceMetadata,
  mergeProjectedBoardReferenceMetadata
} from '../features/boards/boardReferenceMetadata';
import { prepareServerItemCommand } from '../features/boards/serverItemCommands';
import { commentReplyDraftScopeKey, enumerateCommentReplyDraftScopes } from '../features/comments/commentReplyDraftScopes';
import { boardCloneManifestPath, boardOperationsPath, boardPath, boardPathFor, quickNoteTransferPath, sharedBoardPath } from '../../shared/api/routes';
import { NOTE_CONVERT_TYPE_OPERATION } from '../../shared/domain/operationTypes';

const clone = (value: any) => structuredClone(value);
const equal = deepEqual;
const sameItem = (a: any, b: any) => a === b || (a.id === b.id && a.type === b.type
  && equal(a.x, b.x) && equal(a.y, b.y) && itemSection(a) === itemSection(b) && equal(a.data, b.data));
const sameItems = (a: any, b: any) => a === b || (a.length === b.length
  && a.every((item: any, index: number) => sameItem(item, b[index])));
const revision = (item: any) => item.revision;
const startupHistoryResetActors = new Set<any>();
const MAX_RECENT_CLEAN_BOARDS = 8;
const requiresDurableOperationStorage = (operation: any) => isCommentOperationType(operation?.type)
  || isItemReactionOperationType(operation?.type)
  || isTaskAssignmentOperationType(operation?.type)
  || isTaskCutOperationType(operation?.type)
  || [COLUMN_CONVERSION_OPERATION, NOTE_CONVERT_TYPE_OPERATION, 'note.sync', 'labels.createAndAssign',
    'board.background', 'board.template', 'board.applyTemplate', 'table.paste', 'boards.clone',
    'comments.clone', 'labels.clone', 'mentions.clone', 'tasks.cloneAssignments',
    'tasks.pasteCutAssignments'].includes(operation?.type);

const NOTE_TYPES = new Set<any>(['note', 'document']);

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

function findNotePlacement(items: any, itemId: any) {
  for (const item of items || []) {
    if (item?.id === itemId && NOTE_TYPES.has(item.type)) return { item, containerId: null };
    if (item?.type !== 'column') continue;
    const card = (item.data?.cards || []).find((candidate: any) => candidate?.id === itemId && NOTE_TYPES.has(candidate.type));
    if (card) return { item: card, containerId: item.id };
  }
  return null;
}

function pruneSyncedNoteCopies(value: any, desired: any, baseline: any) {
  const next = Object.create(null);
  for (const [itemId, intent] of Object.entries<any>(value || {})) {
    const source = findNotePlacement(desired, intent?.source?.itemId);
    if (findNotePlacement(desired, itemId) && !findNotePlacement(baseline, itemId)
        && source && source.containerId === (intent.source.containerId || null)) next[itemId] = intent;
  }
  return next;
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

const CLONE_SOURCE_KINDS = [
  { field: 'cloneSources', collect: collectBoardCardIds, isValid: isValidBoardCloneSource, same: sameBoardCloneSource, subject: 'A copied board has invalid source information.' },
  { field: 'commentCloneSources', collect: collectNonemptyCommentIds, isValid: isValidCommentCloneSource, same: sameCommentCloneSource, subject: 'A copied comment has invalid source information.' },
  { field: 'mentionCloneSources', collect: collectMentionCloneIds, isValid: isValidMentionCloneSource, same: sameMentionCloneSource, subject: 'A copied mention has invalid source information.' },
  { field: 'labelCloneSources', collect: collectLabelCloneTargetIds, isValid: isValidLabelCloneSourceForDestination, same: sameLabelCloneSource, subject: 'A copied item has invalid label source information.' },
  { field: 'taskAssignmentCloneSources', collect: collectTodoTaskIds, isValid: isValidTaskAssignmentCloneSource, same: sameTaskAssignmentCloneSource, subject: 'A copied task has invalid assignment source information.' },
  { field: 'todoSharedCloneSources', collect: collectTodoTaskIds, isValid: isValidTodoSharedCloneSource, same: sameTodoSharedCloneSource, subject: 'A copied To-do has invalid source information.' }
];
// These kinds track one id per entry. Task-based kinds need per-task checks.
const ID_CLONE_SOURCE_KINDS = CLONE_SOURCE_KINDS.filter(kind => kind.collect !== collectTodoTaskIds);
const PENDING_CLONE_SOURCE_ORDER = ['cloneSources', 'commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'taskAssignmentCloneSources', 'todoSharedCloneSources'];

const encodedRequestBytes = (body: any) => {
  try { return new TextEncoder().encode(JSON.stringify(body)).byteLength; }
  catch { return null; }
};
const notePlacementRef = (boardId: any, itemId: any, containerId: any) => ({
  boardId,
  itemId,
  ...(containerId ? { containerId } : {})
});
const expectedGroupRevisionField = (value: any) => (Number.isSafeInteger(value) ? { expectedGroupRevision: value } : {});
const currentViewCheck = (isCurrent: any) => () => {
  try { return typeof isCurrent === 'function' && isCurrent() === true; }
  catch { return false; }
};
const singleBoardBody = (board: any, mutationId: any, operations: any) => ({
  mutationId,
  baseRevision: board.revision,
  boardRevisions: { [board.stableId]: board.revision },
  operations
});
const pendingCloneManifest = (pending: Record<string, any[]>) => {
  const fields = PENDING_CLONE_SOURCE_ORDER.filter(field => pending[field].length);
  if (!fields.length) return {};
  return { cloneManifestPending: true, ...Object.fromEntries(fields.map(field => [field, pending[field]])) };
};

const firstById = (items: any) => {
  const byId = new Map<any, any>();
  for (const item of items) if (!byId.has(item?.id)) byId.set(item?.id, item);
  return byId;
};
const todoDeleteRequestIsValid = ({ itemId, columnId, taskIds, expectedTasks }: any) => typeof itemId === 'string'
  && Array.isArray(taskIds) && taskIds.length > 0
  && taskIds.every(taskId => typeof taskId === 'string') && new Set<any>(taskIds).size === taskIds.length
  && Array.isArray(expectedTasks) && expectedTasks.length === taskIds.length
  && (columnId === undefined || typeof columnId === 'string');
const findTodoDeleteTarget = (items: any, itemId: any, columnId: any) => {
  const hostId = columnId || itemId;
  const host = items.find((item: any) => item.id === hostId);
  if (!columnId) return { hostId, host, target: host };
  return { hostId, host, target: host?.type === 'column' ? host.data?.cards?.find((card: any) => card.id === itemId) : null };
};
const assertTodoTasksUnchanged = (taskIds: any[], currentTasks: any[], expectedTasks: any[]) => {
  const currentTasksById = firstById(currentTasks);
  const expectedTasksById = firstById(expectedTasks);
  if (taskIds.some(taskId => {
    const currentTask = currentTasksById.get(taskId);
    const expectedTask = expectedTasksById.get(taskId);
    return !currentTask || !expectedTask || !equal(currentTask, expectedTask);
  })) throw new Error('A task changed before deletion. Retry from the current board.');
};
const commentThreadDeletableBy = (thread: any, actorId: any) => {
  const messages = Array.isArray(thread?.data?.messages) ? thread.data.messages : [];
  if (messages.length === 0) return thread.data?.creatorId === actorId;
  return messages.every((message: any) => message?.authorId === actorId);
};
const assertTaskCommentsDeletable = (commentsToDelete: any[], actorId: any) => {
  for (const thread of commentsToDelete) {
    if (!commentThreadDeletableBy(thread, actorId)) {
      throw new Error('This task has a comment thread that contains another person’s messages or belongs to another person. Keep the task or ask its author to remove the thread.');
    }
  }
  if (commentsToDelete.length + 1 > MAX_OPERATIONS) {
    throw new Error('This deletion includes too many comment threads. Delete fewer tasks at one time.');
  }
};
const SAFE_ENTITY_ID = /^[0-9A-Za-z_-]{1,128}$/;
const labelTargetRefIsValid = (target: any) => typeof target.itemId === 'string' && SAFE_ENTITY_ID.test(target.itemId)
  && (target.containerId === undefined || (typeof target.containerId === 'string' && SAFE_ENTITY_ID.test(target.containerId)));
const findLabelTargetItem = (items: any, target: any) => (target.containerId
  ? items.find((row: any) => row.type === 'column' && row.id === target.containerId)?.data?.cards?.find((card: any) => card.id === target.itemId)
  : items.find((row: any) => row.id === target.itemId));
const newLabelDetailsAreValid = (label: any, cleanName: string, targets: any) => Boolean(cleanName) && cleanName.length <= 30
  && /^#[0-9a-fA-F]{6}$/.test(label?.color || '')
  && Array.isArray(targets) && targets.length > 0 && targets.length <= MAX_BOARD_ITEMS;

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
const quickNoteTransferIsValid = (sourceNoteId: any, sourceRevision: any, { x, y, section }: any) => typeof sourceNoteId === 'string'
  && SAFE_ENTITY_ID.test(sourceNoteId)
  && Number.isSafeInteger(sourceRevision) && sourceRevision >= 1
  && Number.isFinite(x) && Number.isFinite(y)
  && hasValidItemSection({ id: 'quick-note-transfer', type: 'note', x, y, section, data: {} });

const validNotePlacement = (placement: any) => Boolean(placement) && isValidCloneEntityId(placement.itemId)
  && (placement.containerId == null || isValidCloneEntityId(placement.containerId));
const syncPlacementsMatch = (sourcePlacement: any, targetPlacement: any, source: any, target: any, options: any) => sourcePlacement.containerId === (source.containerId || null)
  && targetPlacement.containerId === (target.containerId || null)
  && sourcePlacement.item.data?.syncedNote?.groupId === options.expectedSourceData?.syncedNote?.groupId
  && equal(sourcePlacement.item.data, options.expectedSourceData)
  && equal(targetPlacement.item.data, options.expectedTargetData)
  && !targetPlacement.item.data?.syncedNote;
const payloadHasAccessMetadata = (payload: any) => payload?.accessRole !== undefined
  || payload?.readOnly !== undefined || payload?.trashed !== undefined;

const flightRequiresDurableRequest = (sent: any, operations: any[]) => sent.kind === 'quick-note-transfer'
  || sent.cloneManifestPending === true
  || Boolean(sent.positionFollowup)
  || Boolean(sent.deferredPositionFollowup) || sent.durablePositionOnly === true
  || sent.durableRequest === 'todo-task-delete'
  || operations.some(requiresDurableOperationStorage);
const mutationIdMatchesEpoch = (mutationId: string, epoch: any) => mutationId.startsWith(`${epoch}:`)
  && mutationId.length > String(epoch || '').length + 1;
const quickNoteTransferBodyIsValid = (sent: any, requestBoard: any) => typeof sent.quickNoteSourceId === 'string'
  && SAFE_ENTITY_ID.test(sent.quickNoteSourceId)
  && Number.isSafeInteger(sent.body.sourceRevision) && sent.body.sourceRevision >= 1
  && sent.body.targetBoardId === requestBoard?.stableId
  && Number.isSafeInteger(sent.body.baseRevision) && sent.body.baseRevision >= 0
  && mutationIdMatchesEpoch(sent.body.mutationId, requestBoard?.epoch);

const ensureBoardSourceMaps = (board: any) => {
  board.commentCloneSources ||= Object.create(null);
  board.labelCloneSources ||= Object.create(null);
  board.mentionCloneSources ||= Object.create(null);
  board.taskAssignmentCloneSources ||= Object.create(null);
  board.todoSharedCloneSources ||= Object.create(null);
  board.syncedNoteCopies ||= Object.create(null);
};
const restoredCoordinatorState = (saved: any) => ({
  protocolBlocked: Boolean(saved?.protocolBlocked),
  boards: saved?.boards || [],
  flight: saved?.flight || null,
  past: saved?.past || [],
  future: saved?.future || []
});
const initialCoordinatorStatus = (parsedSaved: any, saved: any, protocolBlocked: boolean) => ({
  status: parsedSaved.error || saved?.status === 'conflict' || protocolBlocked ? 'conflict' : 'saved',
  error: parsedSaved.error || saved?.error || (protocolBlocked ? 'The app and server versions do not match. Your edits are still in this tab.' : '')
});

function createCoordinator(actor: any, onUnauthorized: any) {
  const deltaItemArrays = new WeakSet<any[]>();
  const { storageKey, recoveryRuntimeId, legacyRecoveryRecords, legacyStorageReadError, parsedSaved, saved, invalidRecoveryRaw, recoveryInvalid, storageReadable } = readCoordinatorRecovery(actor);
  const savedState = restoredCoordinatorState(saved);
  let protocolBlocked = savedState.protocolBlocked;
  const operationTransport = createOperationTransport();
  const boards = new Map<any, any>(savedState.boards);
  const recentBoards = new Set(boards.keys());
  let viewedBoardKey: string | null = null;
  for (const board of boards.values()) ensureBoardSourceMaps(board);
  const dirtyBoardIds = new Set<any>();
  const listeners = new Set<any>();
  let flight = savedState.flight;
  let { status, error } = initialCoordinatorStatus(parsedSaved, saved, protocolBlocked);
  let timer: any;
  let retryAt = 0;
  let attempts = 0;
  let running: any = null;
  let active = false;
  let activation = 0;
  let version = 0;
  let historyActionVersion = 0;
  let lastHistoryAction: { version: number; sourceMutationId: string; mutationId: string } | null = null;
  let quickNotesVersion = 0;
  let labelCatalogVersion = 0;
  let historyBusy = false;
  let historyDraftGuard: any = null;
  let historyBlockMessage = '';
  let historyActionBusy = false;
  let preparingConversion = false;
  const conversionPending = () => preparingConversion || Boolean(flight?.body?.operations?.some((operation: any) => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERT_TYPE_OPERATION].includes(operation.type)));
  let recovering = false;
  let discardingForReload = false;
  let protocolCheckGeneration = 0;
  const interactionTokens = new Set<any>();
  const interactionOwners = new Map<any, any>();
  let checkpointTimer: any = null;
  let lastCheckpointAt = 0;
  let itemRecovery: { board: any; index: number; prefix: string; suffix: string } | null = null;
  const { past, future } = savedState;
  // Proof is intentionally coordinator-local. Old or recovered history entries
  // have no proof and use the conservative board-wide guard.
  const historyCommentScopeProofs = new WeakMap();
  const MAX_HISTORY_REPLY_SCOPES = 20000;
  const pendingTaskCutSettlements = new Map<any, any>();
  const settleTaskCut = (mutationId: any, committed: any) => {
    const settlement = pendingTaskCutSettlements.get(mutationId);
    if (!settlement) return;
    pendingTaskCutSettlements.delete(mutationId);
    settlement.resolve(committed);
  };
  const reconcileTaskCutSettlements: any = () => {
    for (const mutationId of pendingTaskCutSettlements.keys()) {
      if (past.some((entry: any) => entry.mutationId === mutationId)) settleTaskCut(mutationId, true);
      else if (status === 'conflict') settleTaskCut(mutationId, 'conflict');
      else if (!flight && !running && !historyBusy) settleTaskCut(mutationId, false);
    }
  };

  const boardKey = (id: any) => {
    if (!actor || String(id).startsWith('shared:')) return id;
    if (id === 'home') return actor;
    return id;
  };

  const refreshDirty = (id: any, board = boards.get(id)) => {
    if (board && !sameItems(board.baseline, board.desired)) dirtyBoardIds.add(id);
    else {
      dirtyBoardIds.delete(id);
      if (board) delete board.archiveImportPending;
    }
  };
  const applyInteractionRollback = (id: any, board: any, interaction: any) => {
    if (!board || !interaction) return false;
    const next = restoreCancelledInteraction(clone(board.desired), interaction);
    if (!Array.isArray(next) || sameItems(board.desired, next)) return false;
    board.desired = clone(next);
    board.cloneSources = pruneBoardCloneSources(board.cloneSources, board.desired, board.baseline);
    board.commentCloneSources = pruneCommentCloneSources(board.commentCloneSources, board.desired, board.baseline);
    board.mentionCloneSources = pruneMentionCloneSources(board.mentionCloneSources, board.desired, board.baseline);
    board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
    board.taskAssignmentCloneSources = pruneTaskAssignmentCloneSources(board.taskAssignmentCloneSources, board.desired, board.baseline);
    board.todoSharedCloneSources = pruneTodoSharedCloneSources(board.todoSharedCloneSources, board.desired, board.baseline);
    board.syncedNoteCopies = pruneSyncedNoteCopies(board.syncedNoteCopies, board.desired, board.baseline);
    refreshDirty(id, board);
    return true;
  };
  for (const [id, board] of boards) refreshDirty(id, board);
  const dirty = () => dirtyBoardIds.size > 0;
  const hasUnresolvedRecovery = () => dirty() || Boolean(flight);
  const persist: any = (force = false) => {
    if (!actor || discardingForReload) return;
    if (recoveryInvalid || !storageReadable) return;
    if (interactionTokens.size > 0 && !force) {
      const wait = Math.max(0, 250 - (Date.now() - lastCheckpointAt));
      if (checkpointTimer === null) {
        checkpointTimer = setTimeout(() => {
          checkpointTimer = null;
          persist(true);
          emit();
        }, wait);
      }
      return;
    }
    clearTimeout(checkpointTimer);
    checkpointTimer = null;
    lastCheckpointAt = Date.now();
    itemRecovery = null;
    recoveryWriter.write(JSON.stringify(recoveryEnvelope()), hasUnresolvedRecovery());
  };
  const emit = () => { reconcileTaskCutSettlements(); version += 1; for (const listener of listeners) listener(); };
  const recoveryWriter = createCoordinatorRecoveryWriter({ actor, storageKey, runtimeId: recoveryRuntimeId, emit });
  const requiredBoardKeys = () => {
    const keys = new Set(dirtyBoardIds);
    const identities = new Set<string>();
    for (const entry of [...past, ...future]) {
      keys.add(entry.root);
      for (const id of entry.boardIds) identities.add(id);
    }
    if (flight) {
      keys.add(flight.root);
      for (const key of Object.keys(flight.captured || {})) keys.add(key);
      for (const key of Object.keys(flight.accessGenerations || {})) keys.add(key);
      for (const id of Object.keys(flight.body.boardRevisions || {})) identities.add(id);
      for (const operation of flight.body.operations || []) {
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
    if (viewedBoardKey) keep.add(viewedBoardKey);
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
      version: RECOVERY_VERSION, protocolVersion: BOARD_OPERATION_PROTOCOL_VERSION, protocolBlocked,
      boards: [...boards].filter(([key]) => keep.has(key)),
      flight: flight ? { ...flight, serializedBody: undefined } : null, status, error, past, future
    };
  };
  const update = () => { itemRecovery = null; persist(); emit(); };
  const persistItemEdit = (key: string, board: any, index: number) => {
    if (recoveryInvalid || !storageReadable || discardingForReload || interactionTokens.size > 0) {
      update();
      return;
    }
    // Only the edited card can change between consecutive checkpoints.
    // Keep the exact recovery format and reuse the serialized board data.
    let snapshot = itemRecovery;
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
      itemRecovery = snapshot;
    }
    lastCheckpointAt = Date.now();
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
    if (changed && flight?.cloneManifestPending && Object.hasOwn(flight.captured || {}, key)) {
      flight = null;
      if (status !== 'conflict') { status = dirty() ? 'saving' : 'saved'; error = ''; }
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
    if (status !== 'conflict') status = dirty() || flight ? 'saving' : 'saved';
  };
  const isHistoryFlightParticipant = (board: any) => (flight?.kind === 'undo' || flight?.kind === 'redo')
    && Object.hasOwn(flight.body.boardRevisions || {}, board.stableId) && historyAllowed(board);
  const lostAccessHasPendingEdits = (key: any, board: any) => dirtyBoardIds.has(key)
    || Boolean(flight?.captured?.[key] && !isHistoryFlightParticipant(board));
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
      status = 'conflict';
      error = 'Board access changed. Your edits are still in this tab.';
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
  const schedule: any = () => {
    clearTimeout(timer);
    if (active && actor && storageReadable && !recoveryInvalid && !recovering && interactionTokens.size === 0 && status !== 'conflict') timer = setTimeout(() => store.flush(), Math.max(350, retryAt - Date.now()));
  };
  const pruneItemCloneSources = (board: any) => {
    board.cloneSources = pruneBoardCloneSources(board.cloneSources, board.desired, board.baseline);
    board.commentCloneSources = pruneCommentCloneSources(board.commentCloneSources, board.desired, board.baseline);
    board.mentionCloneSources = pruneMentionCloneSources(board.mentionCloneSources, board.desired, board.baseline);
    board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
    board.taskAssignmentCloneSources = pruneTaskAssignmentCloneSources(board.taskAssignmentCloneSources, board.desired, board.baseline);
    board.todoSharedCloneSources = pruneTodoSharedCloneSources(board.todoSharedCloneSources, board.desired, board.baseline);
  };
  const accessGenerationSnapshot = (participants: Iterable<string>) => Object.fromEntries(
    [...participants].map(key => [key, boards.get(key).accessGeneration || 0])
  );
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

  const cloneFlightBlocked = (sent: any) => !active || !actor || recoveryInvalid || !storageReadable || recovering
    || status === 'conflict' || interactionTokens.size > 0 || flight !== sent;
  const capturedBoardIsCurrent = (sent: any, id: any, captured: any) => {
    const board = boards.get(id);
    return Boolean(board) && sameItems(captured, board.desired)
      && board.revision === sent.body.boardRevisions?.[board.stableId]
      && !(board.remotePayload && board.remotePayload.revision > board.revision);
  };
  const idCloneEntryIsCurrent = (kind: any, entry: any) => {
    const board = boards.get(entry.boardKey);
    if (!board || !kind.same(board[kind.field]?.[entry.itemId], entry.source)) return false;
    return kind.collect(board.desired).has(entry.itemId) && !kind.collect(board.baseline).has(entry.itemId);
  };
  const taskAssignmentCloneEntryIsCurrent = (entry: any) => {
    const board = boards.get(entry.boardKey);
    if (!board || !sameTaskAssignmentCloneSource(board.taskAssignmentCloneSources?.[entry.itemId], entry.source)) return false;
    const desiredTasks = collectTodoTaskIds(board.desired).get(entry.itemId);
    const baselineTasks = collectTodoTaskIds(board.baseline).get(entry.itemId);
    return Boolean(desiredTasks) && !baselineTasks && entry.source.tasks.every((task: any) => desiredTasks.has(task.targetTaskId));
  };
  const todoSharedPlacementsMatch = (entry: any, desired: any, captured: any, baseline: any) => Boolean(desired && captured) && !baseline
    && isSafeCrossOwnerTodoCopyItem(desired.item)
    && isSafeCrossOwnerTodoCopyItem(captured.item)
    && desired.containerId === captured.containerId
    && entry.source.tasks.length === desired.item.data.tasks.length
    && entry.source.tasks.every((task: any, index: any) => task.targetTaskId === desired.item.data.tasks[index]?.id);
  const todoSharedCloneEntryIsCurrent = (sent: any, entry: any) => {
    const board = boards.get(entry.boardKey);
    if (!board || !sameTodoSharedCloneSource(board.todoSharedCloneSources?.[entry.itemId], entry.source)
        || !isValidTodoSharedCloneSource(entry.source, board.payload?.ownerUserId)) return false;
    return todoSharedPlacementsMatch(
      entry,
      findTodoPlacement(board.desired, entry.itemId),
      findTodoPlacement(sent.captured?.[entry.boardKey], entry.itemId),
      findTodoPlacement(board.baseline, entry.itemId)
    );
  };
  const cloneFlightIsCurrent = (sent: any) => {
    if (cloneFlightBlocked(sent)) return false;
    if (!Object.entries<any>(sent.captured || {}).every(([id, captured]) => capturedBoardIsCurrent(sent, id, captured))) return false;
    if (!ID_CLONE_SOURCE_KINDS.every(kind => (sent[kind.field] || []).every((entry: any) => idCloneEntryIsCurrent(kind, entry)))) return false;
    if (!(sent.taskAssignmentCloneSources || []).every(taskAssignmentCloneEntryIsCurrent)) return false;
    return (sent.todoSharedCloneSources || []).every((entry: any) => todoSharedCloneEntryIsCurrent(sent, entry));
  };

  const cloneFlightHasNewerRemote = (sent: any) => Object.keys(sent.captured || {}).some(id => {
    const board = boards.get(id);
    return board?.remotePayload && board.remotePayload.revision > board.revision;
  });

  const buildCloneRequestBody = (sent: any, addedOperations: any[]) => {
    const baseOperations = sent.body.operations.map(clone);
    const reorderOperations = baseOperations.filter((operation: any) => operation.type === 'item.reorder');
    const orderedBaseOperations = baseOperations.filter((operation: any) => operation.type !== 'item.reorder');
    const completedOperations = [...orderedBaseOperations, ...addedOperations, ...reorderOperations];
    if (completedOperations.length > MAX_OPERATIONS) {
      throw Object.assign(new Error(`This edit exceeds the ${MAX_OPERATIONS} operation limit. Your edits are still in this tab.`), { status: 413 });
    }
    const completedBody = { ...sent.body, operations: completedOperations };
    let serializedBody: string;
    try { serializedBody = JSON.stringify(completedBody); }
    catch { throw Object.assign(new Error('These changes cannot be encoded for saving. Your edits are still in this tab.'), { status: 400 }); }
    if (new TextEncoder().encode(serializedBody).byteLength > MAX_BOARD_REQUEST_BYTES) {
      throw Object.assign(new Error(`This save is larger than ${Math.round(MAX_BOARD_REQUEST_BYTES / (1024 * 1024))} MiB. Your edits are still in this tab.`), { status: 413 });
    }
    return { body: completedBody, serializedBody };
  };

  const getCloneDestinationOwner = (destination: ReturnType<typeof boards.get>) => destination?.payload?.ownerUserId;

  const completeCloneManifest = async (sent: any) => {
    if (!sent.cloneManifestPending) return true;
    function checkCloneFlight(conflictMessage = 'A board changed while preparing this copy. Your pending changes are kept for recovery.') {
      if (cloneFlightIsCurrent(sent)) return true;
      if (flight === sent && cloneFlightHasNewerRemote(sent)) {
        status = 'conflict';
        error = conflictMessage;
        update();
        return false;
      }
      if (flight === sent) {
        flight = null;
        if (status !== 'conflict') { status = dirty() ? 'saving' : 'saved'; error = ''; }
        update();
      }
      return false;
    }

    if (!checkCloneFlight()) return false;
    const destination = boards.get(sent.root);
    const ownerUserId = getCloneDestinationOwner(destination);
    const hasCloneSources = (entries: unknown) => Array.isArray(entries) && entries.length > 0;
    const hasBoardSources = hasCloneSources(sent.cloneSources);
    const hasCommentSources = hasCloneSources(sent.commentCloneSources);
    const hasLabelSources = hasCloneSources(sent.labelCloneSources);
    const hasMentionSources = hasCloneSources(sent.mentionCloneSources);
    const hasTaskAssignmentSources = hasCloneSources(sent.taskAssignmentCloneSources);
    const hasTodoSharedCloneSources = hasCloneSources(sent.todoSharedCloneSources);
    const hasSources = [
      hasBoardSources, hasCommentSources, hasLabelSources, hasMentionSources,
      hasTaskAssignmentSources, hasTodoSharedCloneSources
    ].some(Boolean);
    const hasKnownSourceOwner = () => hasSources && typeof ownerUserId === 'string';
    if (!destination || !hasKnownSourceOwner()) {
      throw Object.assign(new Error('The copied board source information is incomplete. Your edits are still in this tab.'), { status: 409 });
    }
    const addedOperations: any[] = [];

    if (hasBoardSources) {
      function collectBoardSources() {
        const sourceDescriptors = new Map<any, any>();
        for (const entry of sent.cloneSources) {
          if (entry.source.ownerUserId !== ownerUserId) {
            throw Object.assign(new Error('A copied board belongs to another account.'), { status: 403 });
          }
          sourceDescriptors.set(cloneSourceKey(entry.source), {
            boardId: entry.source.boardId,
            namespace: entry.source.namespace
          });
        }
        return sourceDescriptors;
      }

      const sourceDescriptors = collectBoardSources();
      const requestId = destination.requestId || sent.root;
      const manifest = await api.post(boardCloneManifestPath(destination.shared, requestId), {
        sources: [...sourceDescriptors.values()]
      });
      if (!checkCloneFlight()) return false;
      function appendBoardCloneOperation() {
        if (!manifest || manifest.ownerUserId !== ownerUserId || !Array.isArray(manifest.sources)
            || !manifest.revisions || typeof manifest.revisions !== 'object' || Array.isArray(manifest.revisions)) {
          throw Object.assign(new Error('The server returned an invalid copy manifest. Your edits are still in this tab.'), { status: 409 });
        }
        const sourceByRequest = new Map<any, any>();
        for (const source of manifest.sources) {
          if (!source || typeof source.requestedBoardId !== 'string'
              || !['owner', 'shared'].includes(source.namespace) || !isValidCloneEntityId(source.boardId)) {
            throw Object.assign(new Error('The server returned an invalid copy manifest. Your edits are still in this tab.'), { status: 409 });
          }
          const key = `${source.namespace}\u0000${source.requestedBoardId}`;
          if (sourceByRequest.has(key)) throw Object.assign(new Error('The server returned duplicate copy sources.'), { status: 409 });
          sourceByRequest.set(key, source.boardId);
        }
        if (sourceByRequest.size !== sourceDescriptors.size) {
          throw Object.assign(new Error('The server returned an incomplete copy manifest. Your edits are still in this tab.'), { status: 409 });
        }
        const sourceRevisions = Object.create(null);
        for (const [id, value] of Object.entries<any>(manifest.revisions)) {
          if (!isValidCloneEntityId(id) || !Number.isSafeInteger(value) || value < 0) {
            throw Object.assign(new Error('The server returned invalid source revisions. Your edits are still in this tab.'), { status: 409 });
          }
          sourceRevisions[id] = value;
        }
        const sources: any[] = [];
        for (const entry of sent.cloneSources) {
          const requestKey = `${entry.source.namespace}\u0000${entry.source.boardId}`;
          const sourceBoardId = sourceByRequest.get(requestKey);
          if (!sourceBoardId || !Object.hasOwn(sourceRevisions, sourceBoardId)) {
            throw Object.assign(new Error('The server returned an incomplete copy manifest. Your edits are still in this tab.'), { status: 409 });
          }
          sources.push({ sourceBoardId, newBoardId: entry.itemId });
        }
        addedOperations.push({ type: 'boards.clone', sources, sourceRevisions });
      }

      appendBoardCloneOperation();
    }

    if (hasCommentSources) {
      function collectCommentSources() {
        const sourceBoards = new Map<any, any>();
        for (const entry of sent.commentCloneSources) {
          if (!isValidCommentCloneSource(entry.source, ownerUserId)) {
            throw Object.assign(new Error('A copied comment belongs to another account or has invalid source data.'), { status: 403 });
          }
          const key = `${entry.source.namespace}\u0000${entry.source.boardId}`;
          if (!sourceBoards.has(key)) sourceBoards.set(key, entry.source);
        }
        return sourceBoards;
      }

      const sourceBoards = collectCommentSources();
      const loadedSources = new Map<any, any>();
      await Promise.all([...sourceBoards].map(async ([key, source]) => {
        const payload = await api.get(boardPathFor(source.namespace === 'shared', source.boardId));
        const sourceBoardId = payload?.sharedBoardId || payload?.boardId;
        if (!payload || sourceBoardId !== source.boardId || payload.ownerUserId !== ownerUserId
            || payload.trashed === true || !Number.isSafeInteger(payload.revision) || payload.revision < 0
            || !Array.isArray(payload.items)) {
          throw Object.assign(new Error('The source comment is no longer available to copy.'), { status: 409 });
        }
        loadedSources.set(key, payload);
      }));

      if (!checkCloneFlight('A board changed while preparing this comment copy. Your pending changes are kept for recovery.')) return false;

      function appendCommentCloneOperations() {
        const operationsByDestination = new Map<any, any>();
        for (const entry of sent.commentCloneSources) {
          const sourceKey = `${entry.source.namespace}\u0000${entry.source.boardId}`;
          const sourcePayload = loadedSources.get(sourceKey);
          const sourceThread = findCommentThread(sourcePayload?.items, entry.source.threadId);
          const destinationBoard = boards.get(entry.boardKey);
          const capturedThread = findCommentThread(sent.captured?.[entry.boardKey], entry.itemId);
          if (!sourceThread || !Array.isArray(sourceThread.data?.messages) || sourceThread.data.messages.length === 0
              || !capturedThread || !equal(capturedThread.data?.messages, sourceThread.data.messages)
              || !destinationBoard || !isValidCloneEntityId(entry.itemId)) {
            throw Object.assign(new Error('The original comment changed. Copy it again.'), { status: 409 });
          }
          const destinationId = destinationBoard.stableId;
          let group = operationsByDestination.get(destinationId);
          if (!group) {
            group = { boardId: destinationId, sources: [], sourceRevisions: Object.create(null) };
            operationsByDestination.set(destinationId, group);
          }
          group.sources.push({ sourceBoardId: entry.source.boardId, sourceThreadId: entry.source.threadId, newThreadId: entry.itemId });
          group.sourceRevisions[entry.source.boardId] = sourcePayload.revision;
        }
        for (const operation of operationsByDestination.values()) {
          if (validateCommentCloneOperation({ type: 'comments.clone', ...operation })) {
            throw Object.assign(new Error('The copied comment operation is invalid. Your edits are still in this tab.'), { status: 409 });
          }
          addedOperations.push({ type: 'comments.clone', ...operation });
        }
      }

      appendCommentCloneOperations();
    }

    if (hasLabelSources) {
      function collectLabelSources() {
        const sourceBoards = new Map<any, any>();
        for (const entry of sent.labelCloneSources) {
          if (!isValidLabelCloneSourceForDestination(entry.source, ownerUserId)) {
            throw Object.assign(new Error('A copied item has invalid label source information.'), { status: 403 });
          }
          const key = `${entry.source.namespace}\u0000${entry.source.boardId}`;
          if (!sourceBoards.has(key)) sourceBoards.set(key, entry.source);
        }
        return sourceBoards;
      }

      const sourceBoards = collectLabelSources();
      const loadedSources = new Map<any, any>();
      await Promise.all([...sourceBoards].map(async ([key, source]) => {
        const payload = await api.get(boardPathFor(source.namespace === 'shared', source.boardId));
        const sourceBoardId = payload?.sharedBoardId || payload?.boardId;
        if (!payload || sourceBoardId !== source.boardId || payload.ownerUserId !== source.ownerUserId
            || payload.trashed === true || !Number.isSafeInteger(payload.revision) || payload.revision < 0
            || !Array.isArray(payload.items)) {
          throw Object.assign(new Error('The source item is no longer available to copy.'), { status: 409 });
        }
        loadedSources.set(key, payload);
      }));

      if (!checkCloneFlight('A board changed while preparing this Link copy. Your pending changes are kept for recovery.')) return false;

      function appendLabelCloneOperations() {
        const operationsByDestination = new Map<any, any>();
        for (const entry of sent.labelCloneSources) {
          const sourceKey = `${entry.source.namespace}\u0000${entry.source.boardId}`;
          const sourcePayload = loadedSources.get(sourceKey);
          const destinationBoard = boards.get(entry.boardKey);
          const crossOwnerSource = entry.source.ownerUserId !== destinationBoard?.payload?.ownerUserId;
          const sourcePlacement = crossOwnerSource
            ? findLabeledItemPlacement(sourcePayload?.items, entry.source.itemId, entry.source.containerId ?? null)
            : { item: findLabeledItem(sourcePayload?.items, entry.source.itemId), containerId: entry.source.containerId ?? null };
          const sourceItem = sourcePlacement?.item;
          const capturedItem = findLabeledItem(sent.captured?.[entry.boardKey], entry.itemId);
          if (!sourceItem || !capturedItem
              || (crossOwnerSource && sourcePlacement.containerId !== (entry.source.containerId ?? null))
              || !equal(Array.isArray(capturedItem.data?.labels) ? capturedItem.data.labels : [],
                Array.isArray(sourceItem.data?.labels) ? sourceItem.data.labels : [])
              || !destinationBoard || !isValidCloneEntityId(entry.itemId)) {
            throw Object.assign(new Error('The source item labels changed. Copy the item again.'), { status: 409 });
          }
          const destinationId = destinationBoard.stableId;
          let group = operationsByDestination.get(destinationId);
          if (!group) {
            group = { boardId: destinationId, sources: [], sourceRevisions: Object.create(null) };
            operationsByDestination.set(destinationId, group);
          }
          group.sources.push({ sourceBoardId: entry.source.boardId, sourceItemId: entry.source.itemId,
            sourceContainerId: entry.source.containerId ?? null, newItemId: entry.itemId });
          group.sourceRevisions[entry.source.boardId] = sourcePayload.revision;
        }
        for (const operation of operationsByDestination.values()) {
          if (validateLabelCloneOperation({ type: 'labels.clone', ...operation })) {
            throw Object.assign(new Error('The copied item label operation is invalid. Your edits are still in this tab.'), { status: 409 });
          }
          addedOperations.push({ type: 'labels.clone', ...operation });
        }
      }

      appendLabelCloneOperations();
    }

    function appendMentionCloneOperations() {
      if (hasMentionSources) {
        const operationsByDestination = new Map<any, any>();
        for (const entry of sent.mentionCloneSources) {
          if (!isValidMentionCloneSource(entry.source, ownerUserId)) {
            throw Object.assign(new Error('A copied mention has invalid source information.'), { status: 403 });
          }
          const destinationBoard = boards.get(entry.boardKey);
          if (!destinationBoard || !isValidCloneEntityId(entry.itemId)) {
            throw Object.assign(new Error('The copied mention destination is unavailable.'), { status: 409 });
          }
          const target = findClonePlacement(destinationBoard.desired, entry.itemId);
          if (!target || findClonePlacement(destinationBoard.baseline, entry.itemId)
              || target.item.type === 'board') {
            throw Object.assign(new Error('The copied item is no longer available. Your edits are still in this tab.'), { status: 409 });
          }
          const destinationId = destinationBoard.stableId;
          let group = operationsByDestination.get(destinationId);
          if (!group) {
            group = { boardId: destinationId, sources: [] };
            operationsByDestination.set(destinationId, group);
          }
          group.sources.push({ sourceBoardId: entry.source.boardId, sourceItemId: entry.source.itemId,
            sourceContainerId: entry.source.containerId || null, targetItemId: entry.itemId,
            sourceRevision: entry.source.revision, contextMap: entry.source.contextMap });
        }
        for (const operation of operationsByDestination.values()) {
          const validationError = validateMentionCloneOperation({ type: 'mentions.clone', ...operation });
          if (validationError) throw Object.assign(new Error(`${validationError} Your edits are still in this tab.`), { status: 409 });
          addedOperations.push({ type: 'mentions.clone', ...operation });
        }
      }
    }

    appendMentionCloneOperations();

    function appendValidatedTaskAssignmentOperations(operationsByDestination: Map<any, any>, cutOperationsByDestination: Map<any, any>) {
      for (const operation of operationsByDestination.values()) {
        const cloneOperation = { type: 'tasks.cloneAssignments', ...operation };
        if (validateTaskAssignmentCloneOperation(cloneOperation)) {
          throw Object.assign(new Error('The copied task assignment operation is invalid. Your edits are still in this tab.'), { status: 409 });
        }
        addedOperations.push(cloneOperation);
      }
      for (const operation of cutOperationsByDestination.values()) {
        const cutPasteOperation = { type: 'tasks.pasteCutAssignments', ...operation };
        if (validateTaskCutPasteOperation(cutPasteOperation)) {
          throw Object.assign(new Error('The copied cut task reference is invalid. Your edits are still in this tab.'), { status: 409 });
        }
        addedOperations.push(cutPasteOperation);
      }
    }

    function getTaskAssignmentDestination(entry: any) {
      const destinationBoard = boards.get(entry.boardKey);
      if (!destinationBoard || entry.source.ownerUserId !== ownerUserId
          || !isValidTaskAssignmentCloneSource(entry.source, ownerUserId)) {
        throw Object.assign(new Error('The copied task assignment source is unavailable or belongs to another account.'), { status: 403 });
      }
      const destinationTasks = collectTodoTaskIds(sent.captured?.[entry.boardKey]).get(entry.itemId);
      const baselineTasks = collectTodoTaskIds(destinationBoard.baseline).get(entry.itemId);
      if (!destinationTasks || baselineTasks || entry.source.tasks.some((task: any) => !destinationTasks.has(task.targetTaskId))) {
        throw Object.assign(new Error('A copied task changed before its assignments could be saved.'), { status: 409 });
      }
      return destinationBoard;
    }

    function appendTaskAssignmentOperations() {
      if (hasTaskAssignmentSources) {
        const operationsByDestination = new Map<any, any>();
        const cutOperationsByDestination = new Map<any, any>();
        for (const entry of sent.taskAssignmentCloneSources) {
          const destinationBoard = getTaskAssignmentDestination(entry);
          const destinationId = destinationBoard.stableId;
          const isCutPaste = entry.source.tasks.some((task: any) => Object.hasOwn(task, 'cutMutationId'));
          let operation = (isCutPaste ? cutOperationsByDestination : operationsByDestination).get(destinationId);
          if (!operation) {
            operation = { boardId: destinationId, targets: [] };
            (isCutPaste ? cutOperationsByDestination : operationsByDestination).set(destinationId, operation);
          }
          for (const task of entry.source.tasks) {
            if (Object.hasOwn(task, 'cutMutationId')) operation.targets.push({
              sourceBoardId: entry.source.boardId,
              sourceNamespace: entry.source.namespace,
              sourceMutationId: task.cutMutationId,
              sourceItemId: entry.source.sourceItemId,
              sourceContainerId: entry.source.sourceContainerId,
              sourceTaskId: task.sourceTaskId,
              targetItemId: entry.itemId,
              targetContainerId: entry.source.targetContainerId,
              targetTaskId: task.targetTaskId,
              expectedContent: task.expectedContent,
              expectedCompleted: task.expectedCompleted
            });
            else operation.targets.push({
              sourceBoardId: entry.source.boardId,
              sourceItemId: entry.source.sourceItemId,
              sourceContainerId: entry.source.sourceContainerId,
              sourceTaskId: task.sourceTaskId,
              targetItemId: entry.itemId,
              targetContainerId: entry.source.targetContainerId,
              targetTaskId: task.targetTaskId,
              expectedAssigneeIds: task.expectedAssigneeIds,
              expectedShowAssignmentsPresent: task.expectedShowAssignmentsPresent,
              ...(task.expectedShowAssignmentsPresent ? { expectedShowAssignments: task.expectedShowAssignments } : {}),
              ...(Object.hasOwn(task, 'expectedContent') ? {
                expectedContent: task.expectedContent,
                expectedCompleted: task.expectedCompleted
              } : {}),
              ...(task.fallbackOnStale === true ? { fallbackOnStale: true } : {})
            });
          }
        }
        appendValidatedTaskAssignmentOperations(operationsByDestination, cutOperationsByDestination);
      }
    }

    appendTaskAssignmentOperations();

    if (hasTodoSharedCloneSources) {
      function collectSharedTodoSources() {
        const sourceBoards = new Map<any, any>();
        for (const entry of sent.todoSharedCloneSources) {
          const source = entry.source;
          if (!isValidTodoSharedCloneSource(source, ownerUserId)) {
            throw Object.assign(new Error('A copied To-do has invalid source information.'), { status: 403 });
          }
          sourceBoards.set(`${source.namespace}\u0000${source.boardId}`, source);
        }
        return sourceBoards;
      }

      const sourceBoards = collectSharedTodoSources();
      const loadedSources = new Map<any, any>();
      await Promise.all([...sourceBoards].map(async ([key, source]) => {
        const payload = await api.get(sharedBoardPath(source.boardId));
        const sourceBoardId = payload?.sharedBoardId || payload?.boardId;
        if (!payload || sourceBoardId !== source.boardId || payload.ownerUserId !== source.ownerUserId
            || payload.trashed === true || !Number.isSafeInteger(payload.revision) || payload.revision < 0
            || !Array.isArray(payload.items)) {
          throw Object.assign(new Error('The shared To-do source is no longer available.'), { status: 403 });
        }
        loadedSources.set(key, payload);
      }));
      if (!checkCloneFlight('A board changed while preparing this To-do copy. Your pending changes are kept for recovery.')) return false;

      function appendSharedTodoOperations() {
        const operationsByDestination = new Map<any, any>();
        for (const entry of sent.todoSharedCloneSources) {
          const source = entry.source;
          const sourcePayload = loadedSources.get(`${source.namespace}\u0000${source.boardId}`);
          const destinationBoard = boards.get(entry.boardKey);
          const sourcePlacement = findTodoPlacement(sourcePayload?.items, source.sourceItemId);
          const targetPlacement = findTodoPlacement(sent.captured?.[entry.boardKey], entry.itemId);
          const baselineTarget = findTodoPlacement(destinationBoard?.baseline, entry.itemId);
          if (!destinationBoard || destinationBoard.payload?.ownerUserId !== ownerUserId
              || !sourcePayload || sourcePayload.ownerUserId === ownerUserId
              || !sourcePlacement || sourcePlacement.containerId !== (source.sourceContainerId || null)
              || !targetPlacement || baselineTarget
              || !matchesCrossOwnerTodoCopySnapshot(sourcePlacement.item, targetPlacement.item, source.tasks)) {
            throw Object.assign(new Error('The To-do source or copy changed. Copy it again.'), { status: 409 });
          }
          const destinationId = destinationBoard.stableId;
          let operation = operationsByDestination.get(destinationId);
          if (!operation) {
            operation = { boardId: destinationId, sources: [], sourceRevisions: Object.create(null) };
            operationsByDestination.set(destinationId, operation);
          }
          operation.sources.push({
            sourceBoardId: source.boardId,
            sourceItemId: source.sourceItemId,
            sourceContainerId: source.sourceContainerId,
            newItemId: entry.itemId,
            tasks: clone(source.tasks)
          });
          operation.sourceRevisions[source.boardId] = sourcePayload.revision;
        }
        for (const operation of operationsByDestination.values()) {
          const cloneOperation = { type: 'todos.cloneShared', ...operation };
          if (validateTodoSharedCloneOperation(cloneOperation)) {
            throw Object.assign(new Error('The shared To-do copy operation is invalid. Your edits are still in this tab.'), { status: 409 });
          }
          addedOperations.push(cloneOperation);
        }
      }

      appendSharedTodoOperations();
    }

    if (!checkCloneFlight()) return false;
    Object.assign(sent, buildCloneRequestBody(sent, addedOperations));
    sent.cloneManifestPending = false;
    delete sent.cloneSources;
    delete sent.commentCloneSources;
    delete sent.labelCloneSources;
    delete sent.mentionCloneSources;
    delete sent.taskAssignmentCloneSources;
    delete sent.todoSharedCloneSources;
    update();
    return true;
  };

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
    if (Array.isArray(result.changedLabelIds) && result.changedLabelIds.length > 0) labelCatalogVersion += 1;
    const isHistoryAction = sent.kind === 'undo' || sent.kind === 'redo';
    if (isHistoryAction) {
      historyActionVersion += 1;
      const source = (sent.kind === 'undo' ? past : future).at(-1);
      lastHistoryAction = source ? { version: historyActionVersion, sourceMutationId: source.mutationId, mutationId: history.mutationId } : null;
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
    if (sent.kind === 'quick-note-transfer' || isHistoryAction) quickNotesVersion += 1;
    if (past.length > 100) past.shift();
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
    flight = null;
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
    flight = null;
    if (sent.deferredPositionFollowup) {
      const positionFlight = makeDeferredPositionFlight(sent, boards.get(sent.root));
      if (positionFlight) flight = positionFlight;
    }
  };

  const checkAcceptedAccess = () => {
    const blockedPending = [...boards.entries()].some(([id, board]) => dirtyBoardIds.has(id) && !boardAllowed(board));
    if (blockedPending) {
      status = 'conflict';
      error = 'Board access changed. Your edits are still in this tab.';
    } else error = '';
  };

  const recheckBlockedProtocol = async () => {
    const generation = ++protocolCheckGeneration;
    try {
      await operationTransport.check({ force: true });
      if (generation !== protocolCheckGeneration || !protocolBlocked) return;
      protocolBlocked = false;
      status = 'saving';
      error = '';
      schedule();
      update();
    } catch (cause: any) {
      if (generation !== protocolCheckGeneration || !protocolBlocked) return;
      status = 'conflict';
      error = cause.code === BOARD_OPERATION_PROTOCOL_MISMATCH
        ? cause.message
        : 'Could not check whether this app can save. Your unsaved work is kept for recovery.';
      update();
    }
  };

  const clearRemotePayload = (board: any) => {
    delete board.remotePayload;
    delete board.remoteAccessGeneration;
  };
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
    if (interactionTokens.size > 0 || flight || running || (historyBusy && !beforeHistoryCommand)
        || recovering || dirty() || status === 'conflict') return false;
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
    if (typeof historyDraftGuard !== 'function') {
      return 'Comment reply draft protection is not ready. Try again when the board is ready.';
    }
    const affectedBoards = resolveHistoryBoards(entry);
    if (!affectedBoards) return 'The affected board state is not available. Reload the boards before using history.';
    try {
      const result: any = historyDraftGuard({ kind, entry: clone(entry), affectedBoards,
        scopeProof: historyCommentScopeProofs.get(entry) || null });
      return result === true ? '' : (typeof result === 'string' && result ? result : 'Resolve comment reply drafts on the affected boards before using history.');
    } catch {
      return 'Comment reply drafts could not be checked safely. Resolve them or restore browser storage before using history.';
    }
  };

  const startHistory = (kind: any) => {
    if (historyBusy || interactionTokens.size > 0 || status === 'conflict' || !(kind === 'undo' ? past.length || dirty() : future.length)) return false;
    const initialEntry = (kind === 'undo' ? past : future).at(-1);
    const initialBlock: any = initialEntry
      ? checkHistoryDraftGuard(kind, initialEntry)
      : typeof historyDraftGuard === 'function'
        ? (() => {
          try {
            const result: any = historyDraftGuard({ kind, entry: null, affectedBoards: [] });
            return result === true ? '' : (typeof result === 'string' && result ? result : 'Resolve comment reply drafts before using history.');
          } catch { return 'Comment reply drafts could not be checked safely. Restore browser storage before using history.'; }
        })()
        : 'Comment reply draft protection is not ready. Try again when the board is ready.';
    if (initialBlock) {
      historyBlockMessage = initialBlock;
      emit();
      return false;
    }
    historyBlockMessage = '';
    historyBusy = true;
    historyActionBusy = true;
    emit();
    (async () => {
      await store.flush();
      if (interactionTokens.size > 0 || flight || dirty() || status === 'conflict' || !active) return;
      drainRemote(true);
      const entry = (kind === 'undo' ? past : future).at(-1);
      if (!entry?.inverseOperations?.length) return;
      const block = checkHistoryDraftGuard(kind, entry);
      if (block) {
        historyBlockMessage = block;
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
      flight = {
        root: entry.root, kind,
        captured: Object.fromEntries(participants.map(([alias, board]) => [alias, clone(board.desired)])),
        accessGenerations: accessGenerationSnapshot(participants.map(([alias]) => alias)),
        body: {
          mutationId: `${rootBoard.epoch}:${crypto.randomUUID()}`, baseRevision: currentRoot.revision,
          boardRevisions,
          operations: clone(entry.inverseOperations)
        }
      };
      status = 'saving'; update();
      await store.flush();
    })().catch(cause => { status = 'conflict'; error = cause.message; update(); })
      .finally(() => { historyBusy = false; historyActionBusy = false; drainRemote(); emit(); });
    return true;
  };

  const isOwnedTemplateBoard = (board: any, rootBoard: any) => (
    board.accessRole === 'owner' && board.payload?.ownerUserId === rootBoard.payload?.ownerUserId
    && board.payload?.kind === 'board' && (board.payload?.containerMode || 'board') === 'board'
  );

  async function runItemCommand(id: string, command: Record<string, any>, { isCurrent, mutationId: requestedMutationId }: any = {}) {
    const currentView = () => {
      try { return typeof isCurrent === 'function' && isCurrent() === true; }
      catch { return false; }
    };
    const verifyCommandAvailable = () => {
      if (!currentView()) throw new Error('The board changed before the change could be saved.');
      if (!actor || !active || recoveryInvalid || !storageReadable || recovering || protocolBlocked
          || interactionTokens.size > 0 || historyBusy) {
        throw new Error('This change is unavailable while the board is busy.');
      }
      if (status === 'conflict') throw new Error(error || 'Resolve the current board conflict before changing this item.');
    };
    verifyCommandAvailable();
    const prepared = prepareServerItemCommand(command);
    const commandSnapshot = prepared.snapshot;

    const key = boardKey(id);
    const initialActor = actor;
    const initialBoard = boards.get(key);
    const captureInitialBoard = () => {
      const initialStableId = initialBoard?.stableId;
      const initialRequestId = initialBoard?.requestId;
      const initialBoardRevision = initialBoard?.revision;
      const initialBoardDesired = initialBoard ? clone(initialBoard.desired) : null;
      const initialBoardBaseline = initialBoard ? clone(initialBoard.baseline) : null;
      const initialShared = initialBoard?.shared;
      const initialAccessGeneration = initialBoard?.accessGeneration || 0;
      if (!initialBoard || !boardAllowed(initialBoard)) throw new Error('This board cannot accept changes.');
      if (!initialBoard.epoch) throw new Error('The board is out of date. Reload the board before saving.');
      return { initialStableId, initialRequestId, initialBoardRevision, initialBoardDesired,
        initialBoardBaseline, initialShared, initialAccessGeneration };
    };
    const { initialStableId, initialRequestId, initialBoardRevision, initialBoardDesired,
      initialBoardBaseline, initialShared, initialAccessGeneration } = captureInitialBoard();
    const isBoardTemplateCommand = commandSnapshot.type === 'board.template';
    const isBoardApplyTemplateCommand = commandSnapshot.type === 'board.applyTemplate';
    const captureTemplateBoard = (templateKey: any) => {
      const board = templateKey ? boards.get(templateKey) : null;
      return { board, revision: board?.revision, accessGeneration: board?.accessGeneration || 0 };
    };
    const templateTargetKey = isBoardTemplateCommand ? boardKey(commandSnapshot.boardId) : null;
    const { board: initialTemplateTarget, revision: initialTemplateTargetRevision,
      accessGeneration: initialTemplateTargetAccessGeneration } = captureTemplateBoard(templateTargetKey);
    const verifyInitialTemplateTarget = () => {
      if (isBoardTemplateCommand && (!initialTemplateTarget || initialBoard.shared
          || initialBoard.accessRole !== 'owner' || typeof initialBoard.payload?.ownerUserId !== 'string'
          || !boardAllowed(initialTemplateTarget) || initialTemplateTarget.shared
          || !isOwnedTemplateBoard(initialTemplateTarget, initialBoard))) {
        throw new Error('Only an active board owned by this account can become a template.');
      }
    };
    verifyInitialTemplateTarget();
    const applyTemplateSourceKey = isBoardApplyTemplateCommand ? boardKey(commandSnapshot.templateBoardId) : null;
    const { board: initialApplyTemplateSource, revision: initialApplyTemplateSourceRevision,
      accessGeneration: initialApplyTemplateSourceAccessGeneration } = captureTemplateBoard(applyTemplateSourceKey);
    const verifyInitialApplyTemplateSource = () => {
      if (isBoardApplyTemplateCommand && (!initialApplyTemplateSource || initialBoard.shared
          || initialBoard.accessRole !== 'owner' || typeof initialBoard.payload?.ownerUserId !== 'string'
          || !boardAllowed(initialApplyTemplateSource) || initialApplyTemplateSource.shared
          || !isOwnedTemplateBoard(initialApplyTemplateSource, initialBoard)
          || initialApplyTemplateSource.payload?.isTemplate !== true
          || commandSnapshot.sourceRevisions[initialApplyTemplateSource.stableId] !== initialApplyTemplateSource.revision)) {
        throw new Error('The custom template is not available to this account. Reload the template list and retry.');
      }
    };
    verifyInitialApplyTemplateSource();

    const matchesApplyBoardRefresh = (rootBoard: any) => (
      isBoardApplyTemplateCommand && rootBoard && initialBoard
        && rootBoard.stableId === initialStableId && rootBoard.requestId === initialRequestId
        && rootBoard.shared === initialShared && rootBoard.revision === initialBoardRevision
        && sameItems(rootBoard.desired, initialBoardDesired) && sameItems(rootBoard.baseline, initialBoardBaseline)
        && (rootBoard.accessGeneration || 0) === initialAccessGeneration
        && !(rootBoard.remotePayload && rootBoard.remotePayload.revision > rootBoard.revision)
    );

    const itemCommandViewError = (rootBoard: any, equivalentApplyBoardRefresh: boolean, viewIsCurrent: boolean) => {
      return isBoardApplyTemplateCommand && !viewIsCurrent
        ? 'The board view changed while preparing the template. Retry from the current board.'
        : isBoardApplyTemplateCommand && rootBoard !== initialBoard && !equivalentApplyBoardRefresh
          ? 'The destination board changed while preparing the template. Reload it and retry.'
          : 'The board changed while saving. Retry the change from the current board.';
    };
    const verifyItemCommandAfterFlush = (rootBoard: any, equivalentApplyBoardRefresh: boolean) => {
      const viewIsCurrent = currentView();
      if (!active || actor !== initialActor || !viewIsCurrent || recoveryInvalid || !storageReadable
          || recovering || protocolBlocked || interactionTokens.size > 0
          || (rootBoard !== initialBoard && !equivalentApplyBoardRefresh)
          || !rootBoard || rootBoard.stableId !== initialStableId || rootBoard.requestId !== initialRequestId
          || rootBoard.shared !== initialShared || (rootBoard.accessGeneration || 0) !== initialAccessGeneration) {
        throw new Error(itemCommandViewError(rootBoard, equivalentApplyBoardRefresh, viewIsCurrent));
      }
    };
    const verifyItemCommandCanSend = (rootBoard: any) => {
      if (flight || dirty() || status !== 'saved') {
        throw new Error(error || 'Finish saving board changes before sending this change. The request has not been sent.');
      }
      if (interactionTokens.size > 0 || !boardAllowed(rootBoard) || !rootBoard.epoch) {
        throw new Error('Board access changed before the change could be sent.');
      }
    };

    if (commandSnapshot.type === 'task.cut' && requestedMutationId) {
      let resolve;
      const promise = new Promise(done => { resolve = done; });
      pendingTaskCutSettlements.set(requestedMutationId, { promise, resolve });
    }

    historyBusy = true;
    preparingConversion = prepared.locksBoard;
    update();
    try {
      await store.flush();
      const rootBoard = boards.get(key);
      const equivalentApplyBoardRefresh = matchesApplyBoardRefresh(rootBoard);
      verifyItemCommandAfterFlush(rootBoard, equivalentApplyBoardRefresh);
      verifyItemCommandCanSend(rootBoard);
      const templateTarget = isBoardTemplateCommand ? boards.get(templateTargetKey) : null;
      const verifyTemplateTarget = () => {
        if (isBoardTemplateCommand && (templateTarget !== initialTemplateTarget
            || !templateTarget || !boardAllowed(templateTarget) || templateTarget.shared
            || templateTarget.revision !== initialTemplateTargetRevision
            || (templateTarget.accessGeneration || 0) !== initialTemplateTargetAccessGeneration
            || (templateTarget.remotePayload && templateTarget.remotePayload.revision > templateTarget.revision)
            || !isOwnedTemplateBoard(templateTarget, rootBoard)
            || templateTarget.payload?.trashed || templateTarget.payload?.readOnly)) {
          throw new Error('The target board changed or is no longer available. Reload and retry.');
        }
      };
      verifyTemplateTarget();
      const applyTemplateSource = isBoardApplyTemplateCommand ? boards.get(applyTemplateSourceKey) : null;
      const verifyApplyTemplateSource = () => {
        if (isBoardApplyTemplateCommand && (applyTemplateSource !== initialApplyTemplateSource
            || !applyTemplateSource || !boardAllowed(applyTemplateSource) || applyTemplateSource.shared
            || applyTemplateSource.revision !== initialApplyTemplateSourceRevision
            || (applyTemplateSource.accessGeneration || 0) !== initialApplyTemplateSourceAccessGeneration
            || (applyTemplateSource.remotePayload && applyTemplateSource.remotePayload.revision > applyTemplateSource.revision)
            || !isOwnedTemplateBoard(applyTemplateSource, rootBoard)
            || applyTemplateSource.payload?.isTemplate !== true
            || commandSnapshot.sourceRevisions[applyTemplateSource.stableId] !== applyTemplateSource.revision)) {
          throw new Error('The custom template changed or is no longer available. Reload and retry.');
        }
      };
      verifyApplyTemplateSource();
      const verifyTemplateDestination = () => {
        if (isBoardApplyTemplateCommand && (rootBoard.shared || rootBoard.accessRole !== 'owner'
            || rootBoard.payload?.ownerUserId !== applyTemplateSource.payload?.ownerUserId
            || rootBoard.payload?.kind !== 'board' || (rootBoard.payload?.containerMode || 'board') !== 'board'
            || rootBoard.payload?.isTemplate === true || rootBoard.payload?.trashed || rootBoard.payload?.readOnly
            || rootBoard.desired.length > 0 || rootBoard.baseline.length > 0)) {
          throw new Error('Apply a custom template only to an active, empty board owned by this account.');
        }
      };
      verifyTemplateDestination();

      const prepareItemOperation = () => {
        const parent = prepared.target(rootBoard.desired, rootBoard.revision);
        const expectedItemRevision = parent?.revision;
        if (!isBoardTemplateCommand && (!Number.isSafeInteger(expectedItemRevision) || expectedItemRevision < 0)) {
          throw new Error('The item is out of date. Reload the board and retry.');
        }

        const isNoteConversion = commandSnapshot.type === NOTE_CONVERT_TYPE_OPERATION;
        const targetPlacement: any = isNoteConversion ? findNotePlacement(rootBoard.desired, commandSnapshot.itemId) : null;
        if (isNoteConversion && (!targetPlacement || targetPlacement.containerId !== (commandSnapshot.containerId || null))) {
          throw new Error('The note changed before conversion. Reload the board and retry.');
        }
        const operation = isBoardApplyTemplateCommand ? commandSnapshot : isBoardTemplateCommand ? {
          type: 'board.template', boardId: templateTarget.stableId,
          expectedBoardRevision: templateTarget.revision, isTemplate: commandSnapshot.isTemplate
        } : commandSnapshot.type === 'board.background' ? {
          ...commandSnapshot, boardId: rootBoard.stableId, expectedBoardRevision: rootBoard.revision
        } : isNoteConversion ? {
          type: NOTE_CONVERT_TYPE_OPERATION, boardId: rootBoard.stableId, id: commandSnapshot.itemId,
          ...(targetPlacement.containerId ? { containerId: targetPlacement.containerId } : {}),
          expectedItemRevision,
          ...(targetPlacement.item.data?.syncedNote ? { expectedGroupRevision: targetPlacement.item.data.syncedNote.revision } : {}),
          targetType: commandSnapshot.targetType
        } : {
          ...commandSnapshot,
          boardId: rootBoard.stableId,
          expectedItemRevision
        };
        const operationError = prepared.validate(operation);
        if (operationError) throw new Error(operationError);
        return operation;
      };
      const reserveMutationId = () => {
        const mutationId = requestedMutationId || `${rootBoard.epoch}:${crypto.randomUUID()}`;
        if (typeof mutationId !== 'string' || mutationId.length > 200
            || !mutationId.startsWith(`${rootBoard.epoch}:`) || mutationId.length <= String(rootBoard.epoch).length + 1) {
          throw new Error('This cut expired. Retry the cut from the current board.');
        }
        return mutationId;
      };
      const prepareItemFlight = (operation: any, mutationId: string) => {
        return {
          root: key,
          kind: 'edit',
          captured: { [key]: clone(rootBoard.desired), ...(templateTarget && templateTargetKey !== key
            ? { [templateTargetKey]: clone(templateTarget.desired) } : {}), ...(applyTemplateSource && applyTemplateSourceKey !== key
            ? { [applyTemplateSourceKey]: clone(applyTemplateSource.desired) } : {}) },
          accessGenerations: accessGenerationSnapshot([key, ...(templateTarget ? [templateTargetKey] : []),
            ...(applyTemplateSource ? [applyTemplateSourceKey] : [])]),
          body: {
            mutationId,
            baseRevision: rootBoard.revision,
            boardRevisions: { [rootBoard.stableId]: rootBoard.revision,
              ...(templateTarget ? { [templateTarget.stableId]: templateTarget.revision } : {}),
              ...(applyTemplateSource ? { [applyTemplateSource.stableId]: applyTemplateSource.revision } : {}) },
            operations: [operation]
          }
        };
      };
      const operation = prepareItemOperation();
      const mutationId = reserveMutationId();
      flight = prepareItemFlight(operation, mutationId);
      status = 'saving';
      error = '';
      update();
      await store.flush();
      if (past.some((entry: any) => entry.mutationId === mutationId)) {
        settleTaskCut(mutationId, true);
        return true;
      }
      throw new Error(error || 'Waiting to save. We’ll try again automatically.');
    } finally {
      historyBusy = false;
      preparingConversion = false;
      if (flight || dirty()) schedule();
      else drainRemote();
      emit();
    }
  }

  const commandEditingBlocked = (checkStorageWarning = false) => !actor || !active || recoveryInvalid || !storageReadable
    || (checkStorageWarning && !recoveryWriter.latestIsDurable) || recovering || protocolBlocked
    || interactionTokens.size > 0 || historyBusy;
  const snapshotCommandBoard = (key: any) => {
    const board = boards.get(key);
    return {
      actor, board, stableId: board?.stableId, requestId: board?.requestId,
      shared: board?.shared, accessGeneration: board?.accessGeneration || 0
    };
  };
  const commandBoardChanged = (snapshot: any, board: any) => board !== snapshot.board || !board
    || board.stableId !== snapshot.stableId || board.requestId !== snapshot.requestId
    || board.shared !== snapshot.shared || (board.accessGeneration || 0) !== snapshot.accessGeneration;
  const commandSessionChanged = (snapshot: any, currentView: any, checkStorageWarning = false) => !active
    || actor !== snapshot.actor || !currentView() || recoveryInvalid || !storageReadable
    || (checkStorageWarning && !recoveryWriter.latestIsDurable) || recovering || protocolBlocked || interactionTokens.size > 0;
  const assertCommandSettled = (message: string) => {
    if (flight || dirty() || status !== 'saved') throw new Error(error || message);
  };
  async function submitCommandFlight(nextFlight: any, pendingMessage: string) {
    const mutationId = nextFlight.body.mutationId;
    flight = nextFlight;
    status = 'saving';
    error = '';
    update();
    await store.flush();
    if (past.some((entry: any) => entry.mutationId === mutationId)) return true;
    throw new Error(error || pendingMessage);
  }
  async function runExclusiveCommand(task: () => Promise<any>) {
    historyBusy = true;
    update();
    try {
      await store.flush();
      return await task();
    } finally {
      historyBusy = false;
      if (flight || dirty()) schedule();
      else drainRemote();
      emit();
    }
  }

  const buildTodoTaskDeleteOperations = (rootBoard: any, { hostId, itemId, columnId, expectedItemRevision, commentsToDelete, nextData }: any) => {
    const cardField = columnId ? { cardId: itemId } : {};
    const operations = commentsToDelete.map((thread: any) => ({
      type: 'comment.thread.delete',
      boardId: rootBoard.stableId,
      itemId: hostId,
      ...cardField,
      threadId: thread.id,
      expectedItemRevision
    }));
    operations.push({
      type: columnId ? 'nested-card.patch' : 'item.patch',
      boardId: rootBoard.stableId,
      itemId: hostId,
      ...cardField,
      expectedItemRevision,
      changes: { data: nextData }
    });
    return operations;
  };
  const prepareTodoTaskDelete = (rootBoard: any, { actorId, itemId, columnId, taskIds, expectedTasks, fallbackTask, showTitle }: any) => {
    const { hostId, host, target } = findTodoDeleteTarget(rootBoard.desired, itemId, columnId);
    if (target?.type !== 'todo') throw new Error('The to-do list is no longer on this board.');
    const expectedItemRevision = host.revision;
    if (!Number.isSafeInteger(expectedItemRevision) || expectedItemRevision < 0) {
      throw new Error('The to-do list is out of date. Reload the board and retry.');
    }
    const taskIdSet = new Set<any>(taskIds);
    const currentTasks = Array.isArray(target.data?.tasks) ? target.data.tasks : [];
    assertTodoTasksUnchanged(taskIds, currentTasks, expectedTasks);
    const hasComments = Array.isArray(target.data?.attachedComments);
    const currentComments = hasComments ? target.data.attachedComments : [];
    const commentsToDelete = currentComments.filter((thread: any) => taskIdSet.has(thread?.taskId));
    assertTaskCommentsDeletable(commentsToDelete, actorId);

    let nextTasks = normalizeTodoDepths(currentTasks.filter((task: any) => !taskIdSet.has(task.id)));
    if (!nextTasks.length && fallbackTask) nextTasks = [fallbackTask];
    const nextComments = currentComments.filter((thread: any) => !taskIdSet.has(thread?.taskId));
    const nextData = {
      ...target.data,
      tasks: nextTasks,
      ...(hasComments ? { attachedComments: nextComments } : {}),
      ...(showTitle ? { showTitle: true } : {}),
      modifiedAt: Date.now()
    };
    return buildTodoTaskDeleteOperations(rootBoard, { hostId, itemId, columnId, expectedItemRevision, commentsToDelete, nextData });
  };
  const assertTodoTaskDeleteAllowed = (currentView: any, request: any) => {
    if (!currentView()) throw new Error('The board changed before the task could be deleted.');
    if (typeof request.actorId !== 'string' || !request.actorId) throw new Error('The current account is unavailable. Reload the board and retry.');
    if (commandEditingBlocked()) {
      throw new Error('Task deletion is unavailable while the board is busy.');
    }
    if (status === 'conflict') throw new Error(error || 'Resolve the current board conflict before deleting this task.');
    if (!todoDeleteRequestIsValid(request)) throw new Error('The task deletion request is invalid.');
  };
  const assertCommandBoardEditable = (board: any, deniedMessage: string, epochMessage: string) => {
    if (!board || !boardAllowed(board)) throw new Error(deniedMessage);
    if (!board.epoch) throw new Error(epochMessage);
  };

  async function runTodoTaskDeleteCommand(id: string, { actorId, itemId, columnId, taskIds, expectedTasks, fallbackTask, showTitle = false, isCurrent }: any = {}) {
    const currentView = currentViewCheck(isCurrent);
    const request = { actorId, itemId, columnId, taskIds, expectedTasks, fallbackTask, showTitle };
    assertTodoTaskDeleteAllowed(currentView, request);

    const key = boardKey(id);
    const snapshot = snapshotCommandBoard(key);
    assertCommandBoardEditable(snapshot.board, 'This board cannot accept changes.', 'The board is out of date. Reload the board before saving.');

    return runExclusiveCommand(async () => {
      const rootBoard = boards.get(key);
      if (commandSessionChanged(snapshot, currentView) || commandBoardChanged(snapshot, rootBoard)) {
        throw new Error('The board changed while saving. Retry the task deletion from the current board.');
      }
      assertCommandSettled('Finish saving board changes before deleting this task. The request was not sent.');
      if (!boardAllowed(rootBoard) || !rootBoard.epoch) throw new Error('Board access changed before the task deletion could be sent.');

      const operations = prepareTodoTaskDelete(rootBoard, request);
      return submitCommandFlight({
        root: key,
        kind: 'edit',
        durableRequest: 'todo-task-delete',
        captured: { [key]: clone(rootBoard.desired) },
        accessGenerations: accessGenerationSnapshot([key]),
        body: singleBoardBody(rootBoard, `${rootBoard.epoch}:${crypto.randomUUID()}`, operations)
      }, 'Waiting to save. We’ll try again automatically.');
    });
  }

  async function createAndAssignLinkLabel(rootId: string, label: {name:string,color:string}, targets: Array<{itemId:string,containerId?:string}>, { isCurrent }: any = {}) {
    const currentView = currentViewCheck(isCurrent);
    const cleanName = typeof label?.name === 'string' ? label.name.trim() : '';
    if (!currentView() || !newLabelDetailsAreValid(label, cleanName, targets)) {
      throw new Error('The new label details are invalid or no longer current.');
    }
    if (commandEditingBlocked(true)) {
      throw new Error('Label creation is unavailable while the board is busy.');
    }
    if (status === 'conflict') throw new Error(error || 'Resolve the current board conflict before creating a label.');
    const key = boardKey(rootId);
    const snapshot = snapshotCommandBoard(key);
    const initialBoard = snapshot.board;
    const targetRefs = targets.map(target => ({
      itemId: target.itemId,
      ...(target.containerId ? { containerId: target.containerId } : {})
    }));
    const targetKeys = targetRefs.map(target => target.itemId);
    if (!initialBoard || !boardAllowed(initialBoard) || !initialBoard.epoch
        || !targetRefs.every(labelTargetRefIsValid)
        || new Set<any>(targetKeys).size !== targetKeys.length) {
      throw new Error('The selected items cannot accept a new label.');
    }
    const targetItemsMatch = (items: any) => targetRefs.every(target => isLabelableItemType(findLabelTargetItem(items, target)));
    if (!targetItemsMatch(initialBoard.desired)) throw new Error('The selected items changed. Try again.');

    return runExclusiveCommand(async () => {
      const board = boards.get(key);
      if (commandSessionChanged(snapshot, currentView, true) || commandBoardChanged(snapshot, board)) {
        throw new Error('The board changed while preparing the new label. Retry from the current board.');
      }
      assertCommandSettled('Finish saving board changes before creating a label.');
      if (!boardAllowed(board) || !board.epoch || !targetItemsMatch(board.desired)) {
        throw new Error('Board access or item selection changed before the label could be created.');
      }
      return submitCommandFlight({
        root: key,
        kind: 'edit',
        captured: { [key]: clone(board.desired) },
        accessGenerations: accessGenerationSnapshot([key]),
        body: singleBoardBody(board, `${board.epoch}:${crypto.randomUUID()}`, [{ type: 'labels.createAndAssign', boardId: board.stableId,
          label: { name: cleanName, color: label.color.toLowerCase() }, targets: targetRefs }])
      }, 'Waiting to save. We’ll try again automatically.');
    });
  }

  
  const capturePositionFollowup: any = (rootId: string) => {
    const key = boardKey(rootId);
    const board = boards.get(key);
    const source = past.at(-1);
    if (!actor || !active || !board || !boardAllowed(board) || !board.epoch
        || board.payload?.containerMode === 'column' || recoveryInvalid || !storageReadable
        || recovering || protocolBlocked || status !== 'saved' || flight || dirty()
        || running || historyBusy || interactionTokens.size > 0 || !source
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
    || recovering || protocolBlocked || status !== 'saved' || flight || dirty()
    || running || historyBusy || interactionTokens.size > 0;
  const positionFollowupSourceChanged = (capture: any, key: any, board: any) => {
    const latestCapture = capturePositionFollowup(key);
    return !actor || !active || !board || !latestCapture || key !== capture.root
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
    flight = {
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
    status = 'saving';
    error = '';
    update();
    await store.flush();
    if (positionFollowupCommitted(mutationId)) return true;
    throw new Error(error || 'Waiting to save. We’ll try again automatically.');
  }

  async function transferQuickNote(targetBoardKey: string, sourceNoteId: string, sourceRevision: number, { x, y, section = 'canvas', isCurrent }: any) {
    const currentView = currentViewCheck(isCurrent);
    if (!currentView()) throw new Error('The Quick Notes view changed before transfer started.');
    if (!quickNoteTransferIsValid(sourceNoteId, sourceRevision, { x, y, section })) {
      throw new Error('The Quick Note transfer details are invalid.');
    }
    if (commandEditingBlocked()) {
      throw new Error('Quick Note transfer is unavailable while the board is busy.');
    }
    if (status === 'conflict') throw new Error(error || 'Resolve the current board conflict before transferring a Quick Note.');

    const key = boardKey(targetBoardKey);
    const snapshot = snapshotCommandBoard(key);
    assertCommandBoardEditable(snapshot.board, 'This board cannot accept a Quick Note.', 'The board is out of date. Reload the board before transferring a Quick Note.');

    return runExclusiveCommand(async () => {
      const target = boards.get(key);
      if (commandSessionChanged(snapshot, currentView) || commandBoardChanged(snapshot, target)) {
        throw new Error('The board changed while preparing the Quick Note transfer. Retry from the current board.');
      }
      assertCommandSettled('Finish saving board changes before transferring this Quick Note.');
      if (!boardAllowed(target) || !target.epoch || interactionTokens.size > 0) {
        throw new Error('Board access changed before the Quick Note could be transferred.');
      }
      return submitCommandFlight({
        root: key,
        kind: 'quick-note-transfer',
        captured: { [key]: clone(target.desired) },
        accessGenerations: { [key]: target.accessGeneration || 0 },
        quickNoteSourceId: sourceNoteId,
        body: {
          sourceRevision,
          targetBoardId: target.stableId,
          baseRevision: target.revision,
          mutationId: `${target.epoch}:${crypto.randomUUID()}`,
          x,
          y,
          section
        }
      }, 'Waiting to save. We’ll try again automatically.');
    });
  }

  const flightBlocksPositionChanges = (sent: any) => (sent
    ? sent.kind !== 'edit' || sent.cloneManifestPending === true
      || sent.body?.operations?.some((operation: any) => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERT_TYPE_OPERATION].includes(operation.type))
    : Boolean(running));
  const positionEditingSuspended = () => recoveryInvalid || !storageReadable
    || recoveryWriter.storageWriteWarning || recovering || protocolBlocked || status === 'conflict' || status === 'error'
    || historyBusy || historyActionBusy || preparingConversion || interactionTokens.size > 0;
  const positionChangesBlocked = (board: any, sent: any) => !actor || !active || !board || !boardAllowed(board)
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

  const noteSyncOperation = (board: any, source: any, target: any, options: any) => {
    const sourcePlacement = findNotePlacement(board.desired, source.itemId);
    const targetPlacement = findNotePlacement(board.desired, target.itemId);
    if (!sourcePlacement || !targetPlacement || !syncPlacementsMatch(sourcePlacement, targetPlacement, source, target, options)) {
      throw new Error('A note changed while the sync prompt was open. The copy remains independent.');
    }
    if (sourcePlacement.item.type !== targetPlacement.item.type) {
      throw new Error('Synced copies must have the same note or document type.');
    }
    const groupRevision = sourcePlacement.item.data?.syncedNote?.revision;
    if (sourcePlacement.item.data?.syncedNote && (!Number.isSafeInteger(groupRevision) || groupRevision < 1)) {
      throw new Error('The source note has invalid sync data. Reload the board and retry.');
    }
    const boardId = board.requestId || board.stableId;
    return {
      type: 'note.sync',
      source: notePlacementRef(boardId, source.itemId, sourcePlacement.containerId),
      target: notePlacementRef(boardId, target.itemId, targetPlacement.containerId),
      ...expectedGroupRevisionField(groupRevision)
    };
  };
  const hasPendingLocalWork = () => interactionTokens.size > 0 || flight || running || dirty() || historyBusy
    || recovering || status === 'conflict';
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
      if (flight && needsFlush && status !== 'conflict') await store.flush();
      if (historyPruned) update();
      return;
    }
    queueRemotePayload(board, payload);
    update();
    if (needsFlush) {
      if (status !== 'conflict') await store.flush();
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
  const registeredBoardHasPendingWork = (key: any) => interactionTokens.size > 0 || flight || running || historyBusy
    || recovering || dirtyBoardIds.has(key);
  const queueRegisteredPayload = (existing: any, payload: any) => {
    if (payload.revision > existing.revision) queueRemotePayload(existing, payload);
  };

  const affectedEntryAccessIsCurrent = (sent: any, access: any, entry: any) => {
    if (!entry) return false;
    const [key, board] = entry;
    if (sent.accessGenerations?.[key] !== undefined
        && sent.accessGenerations[key] !== (board.accessGeneration || 0)) return false;
    if (access.allowCrossNamespace && board.payload?.ownerUserId !== access.rootOwnerId) return false;
    return sent.kind !== 'edit' && board !== access.requestBoard
      ? ['owner', 'editor'].includes(boardRole(board)) : boardAllowed(board);
  };
  const quickNoteTransferFlightIsCurrent = (sent: any, requestBoard: any) => requestBoard === boards.get(sent.root)
    && quickNoteTransferBodyIsValid(sent, requestBoard);
  const flightSendGuard = (sent: any, access: any, requiresDurableRequest: boolean) => async () => {
    await recoveryWriter.waitForRecoveryArchive();
    if (!active || flight !== sent || status !== 'saving' || interactionTokens.size > 0) return false;
    if (requiresDurableRequest && !recoveryWriter.latestIsDurable) {
      throw Object.assign(new Error('Browser storage is full. Free space, then retry this change.'), {
        status: 409,
        code: 'ITEM_COMMAND_RECOVERY_STORAGE_BLOCKED'
      });
    }
    if (!access.affectedEntries.every((entry: any) => affectedEntryAccessIsCurrent(sent, access, entry))) {
      throw Object.assign(new Error('Board access changed while preparing this save. Your edits are still in this tab.'), { status: 403 });
    }
    if (sent.kind === 'quick-note-transfer' && !quickNoteTransferFlightIsCurrent(sent, access.requestBoard)) {
      throw Object.assign(new Error('The board changed before the Quick Note transfer could be sent. Retry from the current board.'), { status: 409 });
    }
    return true;
  };
  const canContinueFlush = () => active && interactionTokens.size === 0 && status !== 'conflict';
  // Sends one flight. The result tells the flush loop whether to continue,
  // stop, or stop and reschedule.
  async function sendFlight(sent: any) {
    if (sent.cloneManifestPending) {
      const complete = await completeCloneManifest(sent);
      if (!complete) return canContinueFlush() ? 'continue' : 'break';
    }
    if (flight !== sent) return canContinueFlush() ? 'continue' : 'break';
    const requestId = boards.get(sent.root)?.requestId || sent.root;
    const access = getPendingAccess(sent);
    if (access.accessDenied) throw Object.assign(new Error('Board access changed. Your edits are still in this tab.'), { status: 403 });
    const canSend = flightSendGuard(sent, access, flightRequiresDurableRequest(sent, access.operations)
      || access.requestBoard.rejectedBaseRevision !== undefined);
    const path = sent.kind === 'quick-note-transfer'
      ? quickNoteTransferPath(sent.quickNoteSourceId)
      : boardOperationsPath(Boolean(access.requestBoard?.shared), requestId);
    const request = notePatchRequest(sent, access.requestBoard);
    let result = await operationTransport.post(path, sent.body, canSend, Boolean(request), sent.serializedBody);
    if (!result) return 'reschedule';
    if (result.notePatch) {
      const expanded = expandNotePatch(result, sent, access.requestBoard, request);
      // A retry gets the original complete result from mutation deduplication.
      result = expanded || await operationTransport.post(path, sent.body, canSend, false, sent.serializedBody);
      if (!result) return 'reschedule';
    }
    if (!result.notePatch || !acceptNotePatch(result, sent, access.requestBoard, request)) accept(result, sent);
    delete access.requestBoard.rejectedBaseRevision;
    checkAcceptedAccess();
    if (!flight && !dirty() && status !== 'conflict') status = 'saved';
    update();
    return 'sent';
  }
  const staleEditBoard = (sent: any, cause: any) => {
    if (cause.status !== 409 || cause.code !== STALE_BOARD_REVISION || flight !== sent
        || sent.kind !== 'edit' || sent.body.source || sent.positionFollowup || sent.deferredPositionFollowup
        || Object.keys(sent.captured).length !== 1
        || !sent.body.operations.length || sent.body.operations.some((operation: any) => operation.type !== 'item.patch')) return null;
    return boards.get(sent.root);
  };
  async function fetchRejectedEditBase(id: string, board: any, recoveryOnly = false) {
    await recoveryWriter.waitForRecoveryArchive();
    if (!active || recovering || (!recoveryOnly && status === 'conflict')) return;
    if (!recoveryWriter.latestIsDurable || !boardAllowed(board)) throw collaborationConflict();
    if (remoteCanRebase(board, board.remotePayload)) return;
    const generation = board.accessGeneration || 0;
    const currentActivation = activation;
    const path = boardPathFor(board.shared, board.requestId);
    let payload;
    try {
      payload = await api.get(path, { cache: 'no-store' });
    } catch (cause: any) {
      if (active && activation === currentActivation && boards.get(id) === board
          && generation === (board.accessGeneration || 0) && [403, 404].includes(cause.status)) markAccess(id, null);
      if (cause.status === 401) onUnauthorized?.();
      if (!recoveryOnly && retryableSave(cause.status)) {
        handleFlushFailure(cause);
        return false;
      }
      throw collaborationConflict();
    }
    if (!active || activation !== currentActivation || recovering || boards.get(id) !== board
        || generation !== (board.accessGeneration || 0) || (!recoveryOnly && status === 'conflict')) return;
    if (!remoteMatchesBoard(board, payload)) throw collaborationConflict();
    store.registerBoard(id, payload);
    if (status !== 'conflict' && !remoteCanRebase(board, board.remotePayload)) throw collaborationConflict();
  }

  const handleFlushFailure = (cause: any) => {
    if (cause.status === 401) onUnauthorized?.();
    if (cause.code === 'ITEM_COMMAND_RECOVERY_STORAGE_BLOCKED') {
      status = 'conflict';
      error = cause.message;
      update();
      return;
    }
    if (cause.code === BOARD_OPERATION_PROTOCOL_MISMATCH) {
      protocolBlocked = true;
      status = 'conflict';
      error = cause.message || 'The app and server versions do not match. Your edits are still in this tab.';
      update();
      return;
    }
    const retryable = cause.status == null || retryableSave(cause.status);
    status = retryable ? 'error' : 'conflict';
    error = retryable ? 'Waiting to save. We’ll try again automatically.' : cause.message || 'The board could not be saved.';
    update();
    if (retryable && active) {
      retryAt = Date.now() + retryDelay(attempts++);
      schedule();
    }
  };
  const failDiscard = (message: string) => {
    error = message;
    status = 'conflict';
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
      discardingForReload = true;
      active = false;
      clearTimeout(timer);
      clearTimeout(checkpointTimer);
      checkpointTimer = null;
      window.location.reload();
    } catch {
      discardingForReload = false;
      failDiscard('Browser storage is unavailable. Legacy recovery data could not be cleared.');
    }
  };
  const discardProtocolBlockedRecovery = () => {
    recovering = true;
    const wasActive = active;
    clearTimeout(timer);
    if (!recoveryInvalid) persist(true);
    if (!recoveryInvalid && recoveryWriter.storageWriteWarning) {
      recovering = false;
      failDiscard('Local recovery is not durable. Keep this tab open; it cannot be cleared or reloaded safely.');
      return;
    }
    try {
      sessionStorage.removeItem(storageKey);
      discardingForReload = true;
      active = false;
      protocolCheckGeneration += 1;
      clearTimeout(checkpointTimer);
      checkpointTimer = null;
      window.location.reload();
    } catch {
      discardingForReload = false;
      active = wasActive;
      failDiscard('Browser storage is unavailable. These saved changes could not be cleared.');
    } finally { recovering = false; }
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
    recovering = true;
    clearTimeout(timer);
    if (running) await running;
    try {
      const recoveryVersion = version;
      const payloads = await fetchReloadPayloads();
      if (version !== recoveryVersion) throw new Error('New local changes were made during reload. Download your work before reloading again.');
      flight = null; past.length = 0; future.length = 0; boards.clear(); recentBoards.clear(); dirtyBoardIds.clear();
      for (const [id, payload] of payloads) registerReloadedBoard(id, payload);
      trimBoardCache();
      status = 'saved'; error = ''; update();
    } catch (cause: any) { status = 'conflict'; error = cause.message; update(); }
    finally { recovering = false; }
  }

  const store: any = {
    subscribe(listener: any) { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => version,
    get status() { return status; },
    get error() { return error; },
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
    get protocolBlocked() { return protocolBlocked; },
    get canReloadApp() {
      return storageReadable && !recoveryWriter.storageWriteWarning && !running && !historyBusy
        && interactionTokens.size === 0 && !recovering;
    },
    get contentLocked() { return conversionPending() || historyActionBusy || flight?.kind === 'undo' || flight?.kind === 'redo'; },
    get hasPending() { return Boolean(interactionTokens.size || flight || running || historyBusy || recovering || dirty()); },
    get changeVersion() { return version; },
    get historyActionVersion() { return historyActionVersion; },
    get lastHistoryAction() { return lastHistoryAction; },
    getRecoveryNotes(id: string) {
      if (status !== 'conflict') return [];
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
    get pendingEditMutationId() { return flight?.kind === 'edit' ? flight.body.mutationId : null; },
    get labelCatalogVersion() { return labelCatalogVersion; },
    get canApplyPositionChanges() {
      return Boolean(active && actor && status !== 'conflict' && status !== 'error' && !flight && !running && !historyBusy
        && !recovering && !recoveryInvalid && storageReadable && !recoveryWriter.storageWriteWarning && !protocolBlocked
        && interactionTokens.size === 0);
    },
    get canApplyOptimisticPositionChanges() {
      return Boolean(active && actor && status !== 'conflict' && status !== 'error'
        && (!flight ? !running : flight.kind === 'edit' && flight.cloneManifestPending !== true
          && !flight.body?.operations?.some((operation: any) => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERT_TYPE_OPERATION].includes(operation.type)))
        && !recovering && !recoveryInvalid && storageReadable && !recoveryWriter.storageWriteWarning && !protocolBlocked
        && !historyBusy && !historyActionBusy && !preparingConversion && interactionTokens.size === 0);
    },
    get canRetryPending() {
      return Boolean(active && actor && flight && !recoveryInvalid && storageReadable && !recovering && !protocolBlocked
        && !running && !historyBusy && interactionTokens.size === 0
        && (status === 'conflict' || status === 'error') && !getPendingAccess(flight).accessDenied);
    },
    get retryBlockedMessage() {
      if (!active || !flight || (status !== 'conflict' && status !== 'error') || !getPendingAccess(flight).accessDenied) return '';
      return 'Board access changed. Restore edit access before you retry. Your edits are still in this tab.';
    },
    get quickNotesVersion() { return quickNotesVersion; },
    capturePositionFollowup,
    savePositionFollowup,
    createAndAssignLinkLabel,
    applyPositionChanges(rootId: string, positions: Array<{id:string,expectedX:number,expectedY:number,x:number,y:number}>, { isCurrent }: any = {}) {
      const rejected = { accepted: false, items: null, deferred: false };
      const currentView = currentViewCheck(isCurrent);
      const key = boardKey(rootId);
      const board = boards.get(key);
      const sent = flight;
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
      if (status !== 'conflict') status = dirty() || flight ? 'saving' : 'saved';
      update();
      schedule();
      return { accepted: true, items: clone(board.desired), deferred: staged.deferred };
    },
    get canUndo() { return interactionTokens.size === 0 && !historyBusy && status !== 'conflict' && (past.length > 0 || dirty()); },
    get canRedo() { return interactionTokens.size === 0 && !historyBusy && status !== 'conflict' && future.length > 0 && !dirty(); },
    setHistoryDraftGuard(guard: any) { historyDraftGuard = typeof guard === 'function' ? guard : null; },
    get historyBlockMessage() { return historyBlockMessage; },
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
      clearTimeout(timer);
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
      if (changed && status !== 'conflict') status = dirty() || flight ? 'saving' : 'saved';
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
        if (flight || dirty()) schedule();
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
    async runNoteSync(id: any, source: any, target: any, options: Record<string, any> = {}) {
      if (commandEditingBlocked()) {
        throw new Error('This change is unavailable while the board is busy.');
      }
      if (status === 'conflict') throw new Error(error || 'Resolve the current board conflict before syncing notes.');
      const key = boardKey(id);
      const snapshot = snapshotCommandBoard(key);
      const initialBoard = snapshot.board;
      const isCurrent = typeof options.isCurrent === 'function' ? options.isCurrent : () => true;
      if (!initialBoard || !boardAllowed(initialBoard) || !validNotePlacement(source) || !validNotePlacement(target)
          || source.itemId === target.itemId
          || typeof initialBoard.payload?.ownerUserId !== 'string' || !isCurrent()) {
        throw new Error('The notes are not available to sync on this board.');
      }
      if (!initialBoard.epoch) throw new Error('The board is out of date. Reload the board before syncing notes.');
      return runExclusiveCommand(async () => {
        const board = boards.get(key);
        if (!active || actor !== snapshot.actor || !isCurrent() || commandBoardChanged(snapshot, board)) {
          throw new Error('The board changed while preparing the synced copy. Retry from the current board.');
        }
        if (flight || dirty() || status !== 'saved' || interactionTokens.size > 0) {
          throw new Error(error || 'Finish saving board changes before syncing these notes.');
        }
        if (!boardAllowed(board) || board.payload?.ownerUserId !== initialBoard.payload?.ownerUserId) {
          throw new Error('The board is no longer available to sync these notes.');
        }
        const operation = noteSyncOperation(board, source, target, options);
        return submitCommandFlight({
          root: key,
          kind: 'edit',
          captured: { [key]: clone(board.desired) },
          accessGenerations: accessGenerationSnapshot([key]),
          body: singleBoardBody(board, `${board.epoch}:${crypto.randomUUID()}`, [operation])
        }, 'Waiting to save. We’ll try again automatically.');
      });
    },
    runCommentCommand(id: any, command: any, options: any) {
      if (!isCommentOperationType(command?.type)) return Promise.reject(new Error('Invalid comment command.'));
      return runItemCommand(id, command, options);
    },
    runTodoTaskDeleteCommand(id: any, command: any, options: any) {
      return runTodoTaskDeleteCommand(id, { ...command, ...options });
    },
    async runSelectionReaction(id: string, itemIds: string[], emoji: string, actorId: string, isCurrent: () => boolean, placements?: ReadonlyMap<string, string | null>) {
      if (!actorId || !itemIds.length || itemIds.length > MAX_OPERATIONS || new Set(itemIds).size !== itemIds.length
          || commandEditingBlocked(true) || !isCurrent()) {
        throw new Error('Reactions are unavailable for this selection.');
      }
      const key = boardKey(id);
      const snapshot = snapshotCommandBoard(key);
      assertCommandBoardEditable(snapshot.board, 'This board cannot accept reactions.', 'Reload the board before adding reactions.');
      return runExclusiveCommand(async () => {
        const board = boards.get(key);
        if (commandSessionChanged(snapshot, isCurrent, true) || commandBoardChanged(snapshot, board) || !boardAllowed(board)) {
          throw new Error('The board or selection changed before reactions could be saved.');
        }
        assertCommandSettled('Finish saving this board before adding reactions.');
        const topById = new Map<string, any>(board.desired.map((item: any) => [item.id, item]));
        const childrenByColumn = new Map<string, Map<string, any>>();
        const notes = itemIds.map(itemId => {
          const columnId = placements?.get(itemId);
          const column = columnId ? topById.get(columnId) : null;
          if (!columnId) return { note: topById.get(itemId), column: null };
          if (column?.type !== 'column') return { note: null, column: null };
          let children = childrenByColumn.get(columnId);
          if (!children) {
            children = new Map((column.data?.cards ?? []).map((card: any) => [card.id, card]));
            childrenByColumn.set(columnId, children);
          }
          return { note: children.get(itemId), column };
        });
        if (notes.some(({ note }) => note?.type !== 'note')) throw new Error('Some selected notes are no longer available.');
        const alreadyReacted = ({ note }: { note: any }) => note.data?.reactions?.some((reaction: any) =>
          reaction.emoji === emoji && reaction.userIds?.includes(actorId)) === true;
        const remove = notes.every(alreadyReacted);
        const operations = notes.filter(entry => remove || !alreadyReacted(entry)).map(({ note, column }) => ({
          type: 'item.react', boardId: board.stableId, itemId: column?.id ?? note.id,
          ...(column ? { cardId: note.id } : {}), expectedItemRevision: column ? column.revision : note.revision, emoji
        }));
        if (operations.some(operation => validateItemReactionOperation(operation))) {
          throw new Error('A selected note or reaction is invalid. Reload the board and try again.');
        }
        return submitCommandFlight({
          root: key, kind: 'edit', captured: { [key]: clone(board.desired) },
          accessGenerations: accessGenerationSnapshot([key]),
          body: singleBoardBody(board, `${board.epoch}:${crypto.randomUUID()}`, operations)
        }, 'Waiting to save. We’ll try again automatically.');
      });
    },
    runItemReactionCommand(id: any, command: any, options: any) {
      if (!isItemReactionOperationType(command?.type)) return Promise.reject(new Error('Invalid item reaction command.'));
      return runItemCommand(id, command, options);
    },
    runTablePasteCommand(id: any, command: any, options: any) {
      if (!isTablePasteOperationType(command?.type)) return Promise.reject(new Error('Invalid table paste command.'));
      return runItemCommand(id, command, options);
    },
    runTaskAssignmentCommand(id: any, command: any, options: any) {
      if (!isTaskAssignmentOperationType(command?.type)) return Promise.reject(new Error('Invalid task assignment command.'));
      return runItemCommand(id, command, options);
    },
    runTaskCutCommand(id: any, command: any, options: any) {
      if (!isTaskCutOperationType(command?.type)) return Promise.reject(new Error('Invalid task cut command.'));
      return runItemCommand(id, command, options);
    },
    waitForTaskCut(mutationId: any) {
      return pendingTaskCutSettlements.get(mutationId)?.promise || null;
    },
    createTaskCutMutationId(id: any) {
      const board = boards.get(boardKey(id));
      if (!actor || !active || !board || !boardAllowed(board) || !board.epoch) return null;
      return `${board.epoch}:${crypto.randomUUID()}`;
    },
    transferQuickNote(targetBoardKey: any, sourceNoteId: any, sourceRevision: any, options: any) {
      return transferQuickNote(targetBoardKey, sourceNoteId, sourceRevision, options);
    },
    convertColumn(id: any, itemId: any, options: any) {
      return runItemCommand(id, { type: COLUMN_CONVERSION_OPERATION, itemId,
        ...(options?.colorSelection ? { colorSelection: options.colorSelection } : {}),
        ...(options?.boardPaletteJson ? { boardPaletteJson: options.boardPaletteJson } : {}) }, options);
    },
    setBoardBackground(id: any, background: any, options: any) {
      return runItemCommand(id, { type: 'board.background', background }, options);
    },
    
    async getBoardTemplateState(id: string, targetBoardId: string, options: {isCurrent?: () => boolean} = {}) {
      const { isCurrent } = options;
      const currentView = () => {
        try { return typeof isCurrent === 'function' && isCurrent() === true; }
        catch { return false; }
      };
      const rootBoard = boards.get(boardKey(id));
      if (!currentView() || !rootBoard || !boardAllowed(rootBoard) || rootBoard.shared
          || rootBoard.accessRole !== 'owner' || typeof rootBoard.payload?.ownerUserId !== 'string') return null;
      const payload = await api.get(boardPath(targetBoardId));
      if (!currentView() || boards.get(boardKey(id)) !== rootBoard
          || payload?.ownerUserId !== rootBoard.payload.ownerUserId || payload?.accessRole !== 'owner'
          || payload?.readOnly || payload?.trashed || payload?.kind !== 'board'
          || (payload?.containerMode || 'board') !== 'board' || payload?.isTemplate === undefined) return null;
      return { isTemplate: payload.isTemplate === true, revision: payload.revision };
    },
    
    async setBoardTemplate(id: string, targetBoardId: string, isTemplate: boolean, options: {isCurrent?: () => boolean, expectedCurrent?: boolean} = {}) {
      const { isCurrent, expectedCurrent } = options;
      const currentView = () => {
        try { return typeof isCurrent === 'function' && isCurrent() === true; }
        catch { return false; }
      };
      if (!currentView() || typeof targetBoardId !== 'string' || typeof isTemplate !== 'boolean'
          || typeof expectedCurrent !== 'boolean') {
        throw new Error('The board changed before template status could be saved.');
      }
      const rootBoard = boards.get(boardKey(id));
      if (!rootBoard || !boardAllowed(rootBoard) || rootBoard.shared || rootBoard.accessRole !== 'owner'
          || typeof rootBoard.payload?.ownerUserId !== 'string') throw new Error('Only the board owner can change template status.');
      const payload = await api.get(boardPath(targetBoardId));
      if (!currentView() || boards.get(boardKey(id)) !== rootBoard) {
        throw new Error('The board changed while template status was loading. Retry from the current board.');
      }
      if (payload?.ownerUserId !== rootBoard.payload?.ownerUserId || payload?.accessRole !== 'owner'
          || payload?.readOnly || payload?.trashed || payload?.kind !== 'board'
          || (payload?.containerMode || 'board') !== 'board' || !Number.isSafeInteger(payload?.revision)
          || payload?.operationEpoch !== rootBoard.epoch || typeof payload?.isTemplate !== 'boolean') {
        throw new Error('Only an active board owned by this account can become a template.');
      }
      if (payload.isTemplate !== expectedCurrent) {
        throw new Error('The board template status changed. Reopen the menu and retry.');
      }
      if (payload.isTemplate === isTemplate) return true;
      store.registerBoard(targetBoardId, payload);
      const registeredTarget = boards.get(boardKey(targetBoardId));
      if (!registeredTarget || registeredTarget.revision !== payload.revision
          || registeredTarget.payload?.isTemplate !== payload.isTemplate
          || (registeredTarget.remotePayload && registeredTarget.remotePayload.revision > registeredTarget.revision)
          || dirtyBoardIds.has(boardKey(targetBoardId))) {
        throw new Error('The target board changed while loading. Reopen the menu and retry.');
      }
      return runItemCommand(id, { type: 'board.template', boardId: payload.boardId, isTemplate }, { isCurrent });
    },
    
    async applyBoardTemplate(id: string, command: {templateBoardId: string, sourceRevisions: Record<string, number>}, options: {isCurrent?: () => boolean} = {}) {
      const currentView = () => {
        try { return typeof options.isCurrent === 'function' && options.isCurrent() === true; }
        catch { return false; }
      };
      if (!currentView() || typeof command?.templateBoardId !== 'string'
          || !command.sourceRevisions || typeof command.sourceRevisions !== 'object'
          || Array.isArray(command.sourceRevisions)) throw new Error('The board view changed before the template could be applied.');
      const targetKey = boardKey(id);
      const target = boards.get(targetKey);
      if (!target || !boardAllowed(target) || target.shared || target.accessRole !== 'owner'
          || typeof target.payload?.ownerUserId !== 'string' || !target.epoch) {
        throw new Error('Only the board owner can apply a custom template.');
      }
      const payload = await api.get(boardPath(command.templateBoardId));
      if (!currentView() || boards.get(targetKey) !== target) throw new Error('The board view changed while loading the template. Retry from the current board.');
      if (payload?.boardId !== command.templateBoardId || payload?.ownerUserId !== target.payload.ownerUserId
          || payload?.accessRole !== 'owner' || payload?.readOnly || payload?.trashed
          || payload?.kind !== 'board' || (payload?.containerMode || 'board') !== 'board'
          || payload?.isTemplate !== true || !Number.isSafeInteger(payload?.revision)
          || payload?.operationEpoch !== target.epoch
          || command.sourceRevisions[command.templateBoardId] !== payload.revision) {
        throw new Error('The custom template changed or is no longer available. Reload the template list and retry.');
      }
      store.registerBoard(command.templateBoardId, payload);
      const registered = boards.get(boardKey(command.templateBoardId));
      if (!registered || registered.revision !== payload.revision || registered.payload?.isTemplate !== true
          || (registered.remotePayload && registered.remotePayload.revision > registered.revision)
          || dirtyBoardIds.has(boardKey(command.templateBoardId))) {
        throw new Error('The custom template changed while loading. Reload the template list and retry.');
      }
      return runItemCommand(id, {
        type: 'board.applyTemplate', templateBoardId: payload.boardId,
        sourceRevisions: command.sourceRevisions
      }, { isCurrent: options.isCurrent });
    },
    convertNote(id: any, itemId: any, targetType: any, options: Record<string, any> = {}) {
      const key = boardKey(id);
      const placement = findNotePlacement(boards.get(key)?.desired, itemId);
      return runItemCommand(id, {
        type: NOTE_CONVERT_TYPE_OPERATION, itemId,
        ...(placement?.containerId ? { containerId: placement.containerId } : {}), targetType
      }, options);
    },
    async restoreTrash(id: any, trashItemId: any, options: Record<string, any> = {}) {
      const isCurrent = typeof options?.isCurrent === 'function' ? options.isCurrent : () => true;
      const verifyRestoreAvailable = () => {
        if (!isCurrent()) throw new Error('The trash view changed before restore started.');
        if (!actor || !active || recoveryInvalid || !storageReadable || recovering || interactionTokens.size > 0 || historyBusy) {
          throw new Error('Trash restore is unavailable while the board is busy.');
        }
        if (status === 'conflict') throw new Error(error || 'Resolve the current board conflict before restoring an item.');
        if (typeof trashItemId !== 'string' || !trashItemId) throw new Error('The trash item ID is invalid.');
      };
      verifyRestoreAvailable();
      const key = boardKey(id);
      const rootBoard = boards.get(key);
      const requestedDestination = options?.destination || null;
      const destinationKey = requestedDestination ? boardKey(requestedDestination.key) : key;
      const destinationBoard = boards.get(destinationKey);
      const initialActor = actor;
      const initialStableId = rootBoard?.stableId;
      if (!rootBoard || !boardAllowed(rootBoard)) throw new Error('This board cannot restore items from trash.');
      if (!rootBoard.epoch) throw new Error('The board is out of date. Reload the board before restoring an item.');
      const verifyRestorePlacement = () => {
        if (!['canvas', 'unsorted'].includes(requestedDestination.section)
            || !Number.isFinite(requestedDestination.x) || !Number.isFinite(requestedDestination.y)
            || (requestedDestination.containerId !== undefined
              && (typeof requestedDestination.containerId !== 'string' || !requestedDestination.containerId))
            || (requestedDestination.position !== undefined
              && (!Number.isSafeInteger(requestedDestination.position) || requestedDestination.position < 0))) {
          throw new Error('The restore destination is invalid.');
        }
      };
      const verifyRestoreDestination = () => {
        if (requestedDestination) {
          if (!destinationBoard || !boardAllowed(destinationBoard)) throw new Error('This board cannot receive a restored item.');
          if (typeof requestedDestination.key !== 'string' || !requestedDestination.key
              || typeof requestedDestination.boardId !== 'string' || requestedDestination.boardId !== destinationBoard.stableId
              || (requestedDestination.namespace !== 'owner' && requestedDestination.namespace !== 'shared')
              || destinationBoard.shared !== (requestedDestination.namespace === 'shared')) {
            throw new Error('The restore destination changed. Reload the trash list.');
          }
          if (typeof rootBoard.payload?.ownerUserId !== 'string'
              || destinationBoard.payload?.ownerUserId !== rootBoard.payload.ownerUserId) {
            throw new Error('Items can only be restored within the same account.');
          }
          verifyRestorePlacement();
        }
      };
      verifyRestoreDestination();

      historyBusy = true;
      update();
      try {
        await store.flush();
        const verifyRestoreDestinationAfterFlush = () => {
          if (requestedDestination && (!boardAllowed(destinationBoard)
              || destinationBoard.stableId !== requestedDestination.boardId
              || destinationBoard.shared !== (requestedDestination.namespace === 'shared')
              || typeof rootBoard.payload?.ownerUserId !== 'string'
              || destinationBoard.payload?.ownerUserId !== rootBoard.payload.ownerUserId)) {
            throw new Error('The restore destination is no longer available.');
          }
        };
        const verifyRestoreAfterFlush = () => {
          if (!isCurrent()) throw new Error('The trash view changed while restore was waiting.');
          if (!active || actor !== initialActor || boards.get(key) !== rootBoard || rootBoard.stableId !== initialStableId
              || (requestedDestination && boards.get(destinationKey) !== destinationBoard)) {
            throw new Error('The board changed while trash restore was waiting. Reload the trash list.');
          }
          if (flight || dirty() || status !== 'saved') {
            throw new Error(error || 'Finish saving board changes before restoring an item.');
          }
          if (!boardAllowed(rootBoard)) throw new Error('This board can no longer restore items from trash.');
          if (!rootBoard.epoch) throw new Error('The board is out of date. Reload the board before restoring an item.');
          verifyRestoreDestinationAfterFlush();
          if (!isCurrent()) throw new Error('The trash view changed before restore started.');
        };
        verifyRestoreAfterFlush();

        const prepareRestore = () => {
          const sameStableBoard = requestedDestination && destinationBoard.stableId === rootBoard.stableId;
          if (sameStableBoard && (destinationBoard.revision !== rootBoard.revision
              || !sameItems(destinationBoard.desired, rootBoard.desired))) {
            throw new Error('The board changed while trash restore was waiting. Reload the trash list.');
          }
          const participants = sameStableBoard ? [...boards.entries()].filter(([, board]) => board.stableId === rootBoard.stableId)
            : requestedDestination ? [[key, rootBoard], [destinationKey, destinationBoard]]
              : [[key, rootBoard]];
          if (requestedDestination?.containerId
              && !destinationBoard.desired.some((item: any) => item?.id === requestedDestination.containerId && item.type === 'column')) {
            throw new Error('The destination column is no longer available.');
          }
          const captured = Object.fromEntries(participants.map(([boardKey, board]) => [boardKey, clone(board.desired)]));
          const revisionParticipants = sameStableBoard ? [[key, rootBoard]]
            : requestedDestination ? [[key, rootBoard], [destinationKey, destinationBoard]]
              : [[key, rootBoard]];
          const boardRevisions = Object.fromEntries(revisionParticipants.map(([, board]) => [board.stableId, board.revision]));
          const restoreOperation = requestedDestination
            ? {
              type: 'item.restoreTo', trashItemId,
              destination: {
                boardId: destinationBoard.stableId,
                section: requestedDestination.section,
                x: requestedDestination.x,
                y: requestedDestination.y,
                ...(requestedDestination.containerId ? { containerId: requestedDestination.containerId } : {}),
                ...(requestedDestination.position !== undefined ? { position: requestedDestination.position } : {})
              }
            }
            : { type: 'item.restore', trashItemId };
          if (requestedDestination) {
            const operationError = validateTrashRestoreOperation(restoreOperation);
            if (operationError) throw new Error(operationError);
          }
          return { captured, boardRevisions, restoreOperation };
        };
        const { captured, boardRevisions, restoreOperation } = prepareRestore();

        flight = {
          root: key,
          kind: 'edit',
          captured,
          accessGenerations: accessGenerationSnapshot(Object.keys(captured)),
          body: {
            mutationId: `${rootBoard.epoch}:${crypto.randomUUID()}`,
            baseRevision: rootBoard.revision,
            boardRevisions,
            operations: [restoreOperation]
          }
        };
        status = 'saving';
        error = '';
        update();
        await store.flush();
        if (flight || status !== 'saved') throw new Error(error || 'The trash item could not be restored. Your request is kept for recovery.');
        return true;
      } finally {
        historyBusy = false;
        if (flight || dirty()) schedule();
        else drainRemote();
        emit();
      }
    },
    getBoard(id: any): any {
      const key = boardKey(id);
      const board = boards.get(key);
      return board ? {
        items: board.desired, revision: board.revision, payload: board.payload,
        hasLocalChanges: dirtyBoardIds.has(key) || Boolean(flight?.captured?.[key])
      } : null;
    },
    // Queue remote state behind local durable work. This prevents a socket
    // snapshot from replacing edits that are still waiting for confirmation.
    async applyRemotePayload(id: any, payload: any) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board) { store.registerBoard(key, payload); return; }
      payload = applyRemoteProjection(board, payload);
      const historyPruned = pruneHistoryAtFloor(payload);
      mergeRemoteReferenceMetadata(board, payload);
      if (payloadHasAccessMetadata(payload)) markAccess(id, payload.accessRole, payload, true);
      if (payload.revision === board.revision) {
        if (board.shared) {
          store.applyReferenceAccessProjection(key, payload);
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
      itemRecovery = null;
      const identity = registeredBoardKey(id, boardKey(id), payload);
      const { key } = identity;
      if (viewed) viewedBoardKey = key;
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
      if (dirty() || flight) { if (status !== 'conflict') status = 'saving'; schedule(); }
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
        store.registerBoard(key, payload);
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
      if (!dirty() && !flight && !running) drainRemote();
      return true;
    },
    observeBoard(id: any, items: any, imported = false, previousItems?: any[]) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !actor) return;
      if (!boardAllowed(board) || store.contentLocked) return;
      // The board subscriber publishes the coordinator's desired array after each edit.
      // Compare against that snapshot to verify that this update replaces only one card.
      const pendingNotePatch = flight?.root === key && !flight.deferredPositionFollowup
        ? notePatchRequest(flight, board) : null;
      if (!imported && !board.archiveImportPending && ((!flight && !running) || pendingNotePatch)
          && !recovering && status !== 'conflict'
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
          status = 'saving';
          persistItemEdit(key, board, changedIndex);
          schedule();
          return;
        }
      }
      if (sameItems(board.desired, items)) return;
      if (flight?.root === key && flight.deferredPositionFollowup) {
        flight.deferredPositionFollowup.sealed = true;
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
      if (status !== 'conflict') status = dirty() || flight ? 'saving' : 'saved';
      update(); schedule();
    },
    flush() {
      if (running) return running;
      if (!active || !actor || !storageReadable || recoveryInvalid || recovering || interactionTokens.size > 0 || status === 'conflict') return Promise.resolve();
      clearTimeout(timer);
      let rescheduleAfterFlight = false;
      let replacedStaleEdit = false;
      running = (async () => {
        await Promise.resolve();
        while (active && !recovering && interactionTokens.size === 0 && status !== 'conflict') {
          if (!flight) {
            const rejected = [...boards].find(([id, board]) => dirtyBoardIds.has(id) && board.rejectedBaseRevision === board.revision);
            if (rejected && await fetchRejectedEditBase(...rejected) === false) break;
            if (!canContinueFlush() || recovering) break;
            preflightRemoteEdits();
            flight = makeFlight();
          }
          if (!flight) {
            for (const board of boards.values()) delete board.rejectedBaseRevision;
            if (status !== 'saved' || recoveryWriter.storageWriteWarning || checkpointTimer !== null) {
              status = 'saved';
              update();
            }
            break;
          }
          status = 'saving'; update();
          let outcome;
          const sent = flight;
          try {
            outcome = await sendFlight(sent);
            if (outcome === 'sent') attempts = retryAt = 0;
          } catch (cause: any) {
            const rejected = staleEditBoard(sent, cause);
            if (rejected) {
              const exhausted = replacedStaleEdit || rejected.rejectedBaseRevision !== undefined;
              replacedStaleEdit = true;
              flight = null;
              rejected.rejectedBaseRevision = rejected.revision;
              if (exhausted && status !== 'conflict') {
                status = 'conflict';
                error = collaborationConflict().message;
              }
              persist(true);
              emit();
              if (canContinueFlush()) continue;
              if (exhausted && active && boardAllowed(rejected)) await fetchRejectedEditBase(sent.root, rejected, true);
              break;
            }
            if (cause.status === 403 && sent.kind === 'edit') {
              for (const id of Object.keys(sent.captured)) {
                const board = boards.get(id);
                if (board) clearRemotePayload(board);
              }
            }
            handleFlushFailure(cause);
            break;
          }
          if (outcome === 'continue' || outcome === 'sent') continue;
          if (outcome === 'reschedule') rescheduleAfterFlight = true;
          break;
        }
      })().catch(cause => { status = 'conflict'; error = cause.message; update(); })
        .finally(() => {
          running = null;
          if (!flight && status === 'saving') status = dirty() ? 'saving' : 'saved';
          drainRemote();
          trimBoardCache();
          emit();
          if (rescheduleAfterFlight && active && status !== 'conflict' && interactionTokens.size === 0 && (flight || dirty())) schedule();
        });
      return running;
    },
    get logoutBlocker() {
      if (recoveryWriter.storageWriteWarning || recoveryInvalid || !storageReadable || protocolBlocked) {
        return 'Resolve the board recovery warning before logging out.';
      }
      if (!active || store.hasPending || historyActionBusy || preparingConversion || status !== 'saved') {
        return error || 'Finish any board changes or active interactions, then try logging out again.';
      }
      return '';
    },
    async flushForLogout() {
      if (storageReadable && !recoveryInvalid && !protocolBlocked) {
        if (running) await running;
        else if (store.canRetryPending) await store.retryPending();
        else await store.flush();
      }
      return store.logoutBlocker;
    },
    retryPending() {
      if (!store.canRetryPending || protocolBlocked) return Promise.resolve(false);
      const sent = flight;
      const { affectedEntries } = getPendingAccess(sent);
      sent.accessGenerations = {
        ...sent.accessGenerations,
        ...Object.fromEntries(affectedEntries.map(([key, board]: any) => [key, board.accessGeneration || 0]))
      };
      clearTimeout(timer);
      status = 'saving';
      error = '';
      update();
      // Retry the persisted flight exactly as stored. Do not rebuild its
      // operations or change its mutation ID and revision checks.
      return store.flush().then(() => status === 'saved');
    },
    reloadApp() {
      if (!store.canReloadApp || recovering) return false;
      if (!recoveryInvalid) persist(true);
      emit();
      if (!store.canReloadApp) return false;
      window.location.reload();
      return true;
    },
    undo: () => startHistory('undo'),
    redo: () => startHistory('redo'),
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
      if (recovering || running || historyBusy || interactionTokens.size > 0) return;
      if (!storageReadable) {
        failDiscard('Browser storage is unavailable. Recovery data could not be checked safely, so it was not changed.');
        return;
      }
      if (legacyRecoveryRecords.length > 0) discardLegacyRecovery();
      else if (protocolBlocked) discardProtocolBlockedRecovery();
      else if (recoveryInvalid) discardInvalidRecovery();
      else await reloadBoardsFromServer();
    },
    resumeSave() {
      if (!active || running) return;
      if (protocolBlocked) void recheckBlockedProtocol();
      else if (retryAt && (flight || dirty())) {
        clearTimeout(timer);
        retryAt = 0;
        void store.flush();
      }
    },
    start() {
      if (!startupHistoryResetActors.has(actor)) {
        startupHistoryResetActors.add(actor);
        if (actor) void pruneRecoveryArchives(actor, (saved?.past || []).map((entry: any) => entry.mutationId)).catch(() => { /* Retry on the next page load. */ });
        const cleanSavedRecovery = Boolean(saved && status === 'saved' && saved.status === 'saved'
          && saved.error === '' && !flight && !protocolBlocked && !recoveryInvalid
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
      active = true;
      activation += 1;
      if (protocolBlocked) recheckBlockedProtocol();
      else if (flight || dirty()) schedule();
    },
    stop() {
      active = false;
      protocolCheckGeneration += 1;
      clearTimeout(timer);
      persist(true);
      recoveryWriter.releaseArchiveWorker();
    },
    beforeUnload(event: any) {
      if (discardingForReload) return;
      if (!flight && !dirty() && interactionTokens.size === 0) return;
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
