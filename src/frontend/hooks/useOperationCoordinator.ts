import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { api } from '../lib/api';
import { compactHistory, parseRecoveryEnvelope, pruneHistoryForFloors, RECOVERY_VERSION } from '../features/boards/recovery';
import { deleteRecoveryArchive, listRecoveryArchives, writeRecoveryArchive } from '../features/boards/recoveryArchive';
import { createOperationTransport } from '../features/boards/operationTransport';
import { BOARD_OPERATION_PROTOCOL_MISMATCH, BOARD_OPERATION_PROTOCOL_VERSION } from '../../shared/config/boardProtocol';
import {
  collectBoardCardIds, isValidBoardCloneSource, isValidCloneEntityId,
  pruneBoardCloneSources, sameBoardCloneSource
} from '../features/boards/cloneIntents';
import { MAX_BOARD_ITEMS, MAX_BOARD_REQUEST_BYTES, MAX_OPERATIONS } from '../../shared/domain/limits';
import { isValidMutationUndoGroup } from '../../shared/domain/undoGroup';
import { hasValidItemSection, itemSection } from '../../shared/domain/itemSections';
import { isItemTranslateOperation, translateItemPosition } from '../../shared/domain/itemTranslation';
import { isCommentOperationType } from '../../shared/domain/commentOperations';
import { isItemReactionOperationType } from '../../shared/domain/itemReactions';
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
const equal = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
const content = ({ id, type, x, y, data, section }: any) => ({ id, type, x, y, section: itemSection({ section }), data });
const sameItems = (a: any, b: any) => equal(a.map(content), b.map(content));
const revision = (item: any) => item.revision;
const cloneSourceKey = (source: any) => `${source.namespace}\u0000${source.boardId}\u0000${source.ownerUserId}`;
const startupHistoryResetActors = new Set<any>();
const requiresDurableOperationStorage = (operation: any) => isCommentOperationType(operation?.type)
  || isItemReactionOperationType(operation?.type)
  || isTaskAssignmentOperationType(operation?.type)
  || isTaskCutOperationType(operation?.type)
  || [COLUMN_CONVERSION_OPERATION, NOTE_CONVERT_TYPE_OPERATION, 'note.sync', 'labels.createAndAssign',
    'board.background', 'board.template', 'board.applyTemplate', 'table.paste', 'boards.clone',
    'comments.clone', 'labels.clone', 'mentions.clone', 'tasks.cloneAssignments',
    'tasks.pasteCutAssignments'].includes(operation?.type);

// Apply only the fields changed after a request was sent. Server fields that
// the user did not change remain intact. Arrays (including cards) are atomic.
function overlay(base: any, desired: any, confirmed: any) {
  if (equal(base, desired)) return clone(confirmed);
  if (!base || !desired || !confirmed || Array.isArray(desired)
      || typeof desired !== 'object' || typeof confirmed !== 'object') return clone(desired);
  const result = { ...confirmed };
  for (const key of new Set<any>([...Object.keys(base), ...Object.keys(desired)])) {
    if (key === 'revision' || equal(base[key], desired[key])) continue;
    if (!(key in desired)) delete result[key];
    else result[key] = overlay(base[key], desired[key], confirmed[key]);
  }
  return result;
}

function rebaseItems(captured: any, desired: any, confirmed: any) {
  const old = new Map<any, any>(captured.map((item: any) => [item.id, item]));
  const local = new Map<any, any>(desired.map((item: any) => [item.id, item]));
  const result = new Map<any, any>(confirmed.map((item: any) => [item.id, clone(item)]));
  for (const [id, previous] of old) {
    if (!local.has(id)) result.delete(id);
    else if (!equal(content(previous), content(local.get(id)))) {
      if (!result.has(id)) throw new Error('An edited item was deleted. Download your unsaved work.');
      result.set(id, overlay(previous, local.get(id), result.get(id)));
    }
  }
  for (const [id, item] of local) if (!old.has(id)) result.set(id, clone(item));
  const oldOrder = captured.map((item: any) => item.id).filter((id: any) => local.has(id));
  const newOrder = desired.map((item: any) => item.id).filter((id: any) => old.has(id));
  const order = equal(oldOrder, newOrder) ? confirmed.map((item: any) => item.id) : desired.map((item: any) => item.id);
  return [...new Set<any>([...order, ...desired.map((item: any) => item.id), ...result.keys()])]
    .filter(id => result.has(id)).map(id => result.get(id));
}

function diffBoard(boardId: any, board: any, sharedChangesByGroup = new Map<any, any>()) {
  const old = new Map<any, any>(board.baseline.map((item: any) => [item.id, item]));
  const next = new Map<any, any>(board.desired.map((item: any) => [item.id, item]));
  const operations: any[] = [];
  board.desired.forEach((item: any, position: any) => {
    const previous = old.get(item.id);
    if (!previous) {
      operations.push({ type: 'item.create', boardId, itemId: item.id, item: {
        ...content(item), data: stripSyncedItemData(item.data)
      }, position });
      return;
    }
    const changes: Record<string, any> = {};
    for (const key of ['type', 'x', 'y', 'section', 'data']) {
      const previousValue = key === 'section' ? itemSection(previous) : previous[key];
      const nextValue = key === 'section' ? itemSection(item) : item[key];
      if (!equal(previousValue, nextValue)) {
        if (key === 'type' && ['note', 'document'].includes(previous.type) && ['note', 'document'].includes(item.type)) continue;
        if (key !== 'data' || !hasSyncedNote(previous)) changes[key] = key === 'data'
          ? stripSyncedItemData(projectSyncedData(item, sharedChangesByGroup)) : clone(nextValue);
        else if (!equal(localNoteData(previous.data, previous.type), localNoteData(item.data, item.type))) {
          changes.data = stripSyncedItemData(projectSyncedData(item, sharedChangesByGroup));
        }
      }
    }
    if (Object.keys(changes).length) operations.push({
      type: 'item.patch', boardId, itemId: item.id, changes, expectedItemRevision: revision(previous)
    });
  });
  for (const item of board.baseline) if (!next.has(item.id)) operations.push({
    type: 'item.delete', boardId, itemId: item.id, expectedItemRevision: revision(item)
  });
  if (!equal(board.baseline.map((item: any) => item.id), board.desired.map((item: any) => item.id))) operations.push({
    type: 'item.reorder', boardId, itemIds: board.desired.map((item: any) => item.id), expectedBoardRevision: board.revision
  });
  return operations;
}

const NOTE_TYPES = new Set<any>(['note', 'document']);
const SHARED_NOTE_FIELDS = ['content', 'color', 'backgroundColor'];
const hasSyncedNote = (item: any) => NOTE_TYPES.has(item?.type) && typeof item.data?.syncedNote?.groupId === 'string'
  && Number.isSafeInteger(item.data.syncedNote.revision) && item.data.syncedNote.revision > 0;

function stripSyncedItemData(data: any) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return clone(data);
  const copy = clone(data);
  delete copy.syncedNote;
  if (Array.isArray(copy.cards)) copy.cards = copy.cards.map(stripSyncedItem);
  return copy;
}

function stripSyncedItem(item: any) {
  if (!item || typeof item !== 'object') return item;
  const copy = clone(item);
  if (NOTE_TYPES.has(copy.type) && copy.data) delete copy.data.syncedNote;
  if (Array.isArray(copy.data?.cards)) copy.data.cards = copy.data.cards.map(stripSyncedItem);
  return copy;
}

function localNoteData(data: any, type: any) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const copy = { ...data };
  delete copy.syncedNote;
  for (const field of SHARED_NOTE_FIELDS) delete copy[field];
  if (type === 'document') delete copy.title;
  return copy;
}

function notePlacements(items: any, containerId: any = null, parentRevision: any = null, result: any[] = []) {
  for (const item of items || []) {
    if (NOTE_TYPES.has(item?.type)) result.push({ item, containerId, parentRevision });
    if (item?.type === 'column') notePlacements(item.data?.cards, item.id, revision(item), result);
  }
  return result;
}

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

function collectSyncedNoteChanges(changed: any) {
  const groups = new Map<any, any>();
  for (const [boardId, board] of changed) {
    const desiredNotes = new Map<any, any>(notePlacements(board.desired).map(placement => [placement.item.id, placement]));
    for (const previous of notePlacements(board.baseline)) {
      if (!hasSyncedNote(previous.item)) continue;
      const desired = desiredNotes.get(previous.item.id);
      if (!desired) continue;
      const groupId = previous.item.data.syncedNote.groupId;
      let group = groups.get(groupId);
      if (!group) {
        group = {
          boardId, source: previous, expectedGroupRevision: previous.item.data.syncedNote.revision,
          changes: Object.create(null), placements: []
        };
        groups.set(groupId, group);
      } else if (group.expectedGroupRevision !== previous.item.data.syncedNote.revision) {
        throw new Error('Synced copies have different group revisions. Reload the board and retry.');
      }
      const changedFields: Record<string, any> = {};
      const sharedFields = previous.item.type === 'document' ? [...SHARED_NOTE_FIELDS, 'title'] : SHARED_NOTE_FIELDS;
      for (const field of sharedFields) {
        const oldValue = previous.item.data?.[field];
        let nextValue = desired.item.data?.[field];
        if (field === 'color' && !Object.hasOwn(desired.item.data || {}, field)
            && Object.hasOwn(previous.item.data || {}, field)) nextValue = null;
        if (field === 'backgroundColor' && !Object.hasOwn(desired.item.data || {}, field)
            && Object.hasOwn(previous.item.data || {}, field)) {
          throw new Error('The background color of a synced note cannot be cleared this way.');
        }
        if (equal(oldValue, nextValue)) continue;
        changedFields[field] = clone(nextValue);
        if (Object.hasOwn(group.changes, field) && !equal(group.changes[field], nextValue)) {
          throw new Error('Two copies of the same synced note have different edits. Retry with one copy selected.');
        }
        group.changes[field] = clone(nextValue);
      }
      if (Object.keys(changedFields).length) group.placements.push({ boardId, placement: previous, changes: changedFields });
    }
  }
  return [...groups].filter(([, group]) => Object.keys(group.changes).length > 0)
    .map(([groupId, group]) => ({ groupId, ...group }));
}

function projectSyncedData(item: any, sharedChangesByGroup: any) {
  const copy = clone(item.data || {});
  if (NOTE_TYPES.has(item.type)) {
    const shared = sharedChangesByGroup.get(item.data?.syncedNote?.groupId);
    if (shared) Object.assign(copy, clone(shared));
  }
  if (item.type === 'column' && Array.isArray(copy.cards)) {
    copy.cards = copy.cards.map((card: any) => {
      const projected = clone(card);
      const shared = sharedChangesByGroup.get(card.data?.syncedNote?.groupId);
      if (shared) projected.data = { ...projected.data, ...clone(shared) };
      return projected;
    });
  }
  return copy;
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

function findTodoPlacement(items: any, itemId: any) {
  for (const item of items || []) {
    if (item?.type === 'todo' && item.id === itemId) return { item, containerId: null };
    if (item?.type !== 'column') continue;
    const card = (item.data?.cards || []).find((candidate: any) => candidate?.type === 'todo' && candidate.id === itemId);
    if (card) return { item: card, containerId: item.id };
  }
  return null;
}

function findClonePlacement(items: any, itemId: any) {
  for (let index = 0; index < (items || []).length; index += 1) {
    const item = items[index];
    if (item?.id === itemId) return { item, containerId: null, position: index };
    if (item?.type !== 'column') continue;
    const cardIndex = (item.data?.cards || []).findIndex((card: any) => card?.id === itemId);
    if (cardIndex >= 0) return { item: item.data.cards[cardIndex], containerId: item.id, position: cardIndex };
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

function createCoordinator(actor: any, onUnauthorized: any) {
  const storageKey = `milaboard.operations.v${RECOVERY_VERSION}:${actor}`;
  const recoveryRuntimeId = globalThis.crypto?.randomUUID?.()
    || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const legacyStorageKeys = actor ? [
    { version: 2, key: `milaboard.operations.v2:${actor}` },
    { version: 3, key: `milaboard.operations.v3:${actor}` }
  ] : [];
  const legacyRecoveryRecords: any[] = [];
  let legacyStorageReadError = '';
  try {
    for (const entry of legacyStorageKeys) {
      const raw = sessionStorage.getItem(entry.key);
      if (raw !== null) legacyRecoveryRecords.push({ ...entry, raw });
    }
  } catch { legacyStorageReadError = 'Browser storage is unavailable. Legacy recovery data cannot be checked safely.'; }
  let rawSaved = null;
  let storageReadError = '';
  try { rawSaved = actor ? sessionStorage.getItem(storageKey) : null; }
  catch { storageReadError = 'Browser storage is unavailable. Unsaved changes cannot be kept for recovery.'; }
  const parsedSaved = storageReadError || legacyStorageReadError
    ? { envelope: null, error: storageReadError || legacyStorageReadError }
    : parseRecoveryEnvelope(rawSaved);
  const saved = parsedSaved.envelope;
  const invalidRecoveryRaw = parsedSaved.error ? rawSaved : null;
  const recoveryInvalid = Boolean(parsedSaved.error && rawSaved !== null) || legacyRecoveryRecords.length > 0;
  const storageReadable = !storageReadError && !legacyStorageReadError;
  let storageWriteWarning = '';
  let recoveryArchiveError = '';
  let recoveryArchiveRevision = 0;
  let recoveryArchiveGeneration = 0;
  let recoveryArchiveMayExist = false;
  let recoveryArchiveRecord: any = null;
  
  let recoveryArchiveQueue: Promise<unknown> = Promise.resolve();
  
  let recoveryArchiveWrite: Promise<unknown> = Promise.resolve();
  let protocolBlocked = Boolean(saved?.protocolBlocked);
  const operationTransport = createOperationTransport();
  const boards = new Map<any, any>(saved?.boards || []);
  for (const board of boards.values()) {
    board.commentCloneSources ||= Object.create(null);
    board.labelCloneSources ||= Object.create(null);
    board.mentionCloneSources ||= Object.create(null);
    board.taskAssignmentCloneSources ||= Object.create(null);
    board.todoSharedCloneSources ||= Object.create(null);
    board.syncedNoteCopies ||= Object.create(null);
  }
  const dirtyBoardIds = new Set<any>();
  const listeners = new Set<any>();
  let flight = saved?.flight || null;
  let status = parsedSaved.error || saved?.status === 'conflict' || protocolBlocked ? 'conflict' : 'saved';
  let error = parsedSaved.error || saved?.error || (protocolBlocked ? 'The app and server versions do not match. Your changes are kept for recovery.' : '');
  let timer: any;
  let running: any = null;
  let active = false;
  let version = 0;
  let historyActionVersion = 0;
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
  const past = saved?.past || [];
  const future = saved?.future || [];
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
    else dirtyBoardIds.delete(id);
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
  const hasUnresolvedRecovery = () => dirty() || Boolean(flight) || status !== 'saved' || Boolean(error)
    || protocolBlocked;
  const queueRecoveryArchiveWork = <T,>(work: () => T | Promise<T>): Promise<T> => {
    const next = recoveryArchiveQueue.catch(() => {}).then(work);
    recoveryArchiveQueue = next.catch(() => {});
    recoveryArchiveWrite = next;
    return next;
  };
  const saveRecoveryArchive = (record: any, sessionSaved: any) => {
    recoveryArchiveMayExist = true;
    recoveryArchiveRecord = record;
    const pending = queueRecoveryArchiveWork(() => writeRecoveryArchive(record));
    pending.then(() => {
      if (record.generation === recoveryArchiveGeneration) {
        recoveryArchiveError = '';
        if (!sessionSaved) {
          storageWriteWarning = 'Session storage could not keep the latest recovery state. A browser recovery copy is available, but it may include a save that already reached the server.';
        }
      }
      recoveryArchiveRevision += 1;
      emit();
    }, cause => {
      if (record.generation === recoveryArchiveGeneration) {
        recoveryArchiveError = cause?.message || 'The browser recovery archive could not be saved.';
        if (!sessionSaved) {
          storageWriteWarning = 'Session storage could not keep the latest recovery state, and the browser archive could not be saved. Download a manual recovery copy before you leave.';
        }
      }
      recoveryArchiveRevision += 1;
      emit();
    });
    return pending;
  };
  const removeRecoveryArchiveAfterCleanState: any = () => {
    if (!recoveryArchiveMayExist || !recoveryArchiveRecord) return;
    const record: any = recoveryArchiveRecord;
    const pending = queueRecoveryArchiveWork(() => deleteRecoveryArchive(record));
    pending.then((deleted: any) => {
      if (deleted === true && recoveryArchiveRecord === record) {
        recoveryArchiveMayExist = false;
        recoveryArchiveRecord = null;
        recoveryArchiveError = '';
      }
      recoveryArchiveRevision += 1;
      emit();
    }, cause => {
      if (recoveryArchiveRecord === record) recoveryArchiveError = cause?.message || 'The old recovery archive could not be removed.';
      recoveryArchiveRevision += 1;
      emit();
    });
  };
  const waitForRecoveryArchive = async () => {
    const deadline = Date.now() + 500;
    while (storageWriteWarning) {
      const pending = recoveryArchiveWrite;
      const remaining = deadline - Date.now();
      if (remaining <= 0) return;
      let timeout;
      await Promise.race([
        pending.catch(() => {}),
        new Promise(resolve => { timeout = setTimeout(resolve, remaining); })
      ]);
      clearTimeout(timeout);
      if (pending === recoveryArchiveWrite) return;
    }
  };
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
    const generation = ++recoveryArchiveGeneration;
    const raw = JSON.stringify({
      version: RECOVERY_VERSION, protocolVersion: BOARD_OPERATION_PROTOCOL_VERSION, protocolBlocked,
      boards: [...boards], flight, status, error, past, future
    });
    let sessionSaved = false;
    try {
      sessionStorage.setItem(storageKey, raw);
      sessionSaved = true;
      storageWriteWarning = '';
    } catch {
      storageWriteWarning = 'Session storage could not keep the latest recovery state. Pending edits may be lost if you close or reload this tab. Download is manual, and the file may include a save already sent to the server.';
    }
    if (!sessionSaved || hasUnresolvedRecovery()) {
      const record = {
        actorId: actor,
        runtimeId: recoveryRuntimeId,
        generation,
        updatedAt: new Date().toISOString(),
        raw
      };
      saveRecoveryArchive(record, sessionSaved);
    } else removeRecoveryArchiveAfterCleanState();
  };
  const emit = () => { reconcileTaskCutSettlements(); version += 1; for (const listener of listeners) listener(); };
  const update = () => { persist(); emit(); };
  const pruneHistoryAtFloor = (payload: any) => {
    const boardId = payload?.boardId || payload?.sharedBoardId;
    const floor = payload?.historyFloor;
    if (typeof boardId !== 'string' || !Number.isSafeInteger(floor) || floor <= 0) return false;
    const pruned = pruneHistoryForFloors(past, future, { [boardId]: floor });
    if (!pruned.changed) return false;
    past.splice(0, past.length, ...pruned.past);
    future.splice(0, future.length, ...pruned.future);
    return true;
  };
  const pruneHistoryForBoardSet = (boardIds: any) => {
    if (!Array.isArray(boardIds) || boardIds.length === 0) return false;
    const targets = new Set<any>(boardIds.filter(id => typeof id === 'string' && id));
    for (const [key, board] of boards) {
      if (targets.has(key) || targets.has(board.requestId) || targets.has(board.stableId)) targets.add(board.stableId);
    }
    const keep = (entry: any) => !entry.boardIds.some((id: any) => targets.has(id));
    const nextPast = past.filter(keep);
    const nextFuture = future.filter(keep);
    if (nextPast.length === past.length && nextFuture.length === future.length) return false;
    past.splice(0, past.length, ...nextPast);
    future.splice(0, future.length, ...nextFuture);
    return true;
  };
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
    board.accessRole = role || null;
    const previousTrashed = Boolean(board.payload?.trashed);
    const previousReadOnly = Boolean(board.payload?.readOnly || previousTrashed);
    const trashed = metadata.trashed === undefined ? previousTrashed : Boolean(metadata.trashed);
    const readOnly = (metadata.readOnly === undefined ? previousReadOnly : Boolean(metadata.readOnly)) || trashed;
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
      accessRole: board.accessRole
    };
  };
  const markAccess = (id: any, role: any, metadata: Record<string, any> = {}) => {
    const key = boardKey(id);
    const board = boards.get(key);
    if (!board) return;
    const wasAllowed = boardAllowed(board);
    setAccess(board, role === undefined ? boardRole(board) : role, metadata);
    if (wasAllowed && !boardAllowed(board)) {
      for (const owner of interactionOwners.values()) {
        if (owner.boardKey === key) applyInteractionRollback(key, board, owner.interaction);
      }
      if (status !== 'conflict') status = dirty() || flight ? 'saving' : 'saved';
    }
    if (role === null) pruneHistoryForBoardSet([board.stableId]);
    if (!historyAllowed(board)) pruneHistoryForBoardSet([board.stableId]);
    const historyParticipant = (flight?.kind === 'undo' || flight?.kind === 'redo')
      && Object.hasOwn(flight.body.boardRevisions || {}, board.stableId) && historyAllowed(board);
    if (wasAllowed && !boardAllowed(board)
        && (dirtyBoardIds.has(key) || (flight?.captured?.[key] && !historyParticipant))) {
      status = 'conflict';
      error = 'Board access changed. Your pending edits are kept for recovery.';
    }
    update();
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
    if (!projection || source.revision > projection.revision) return { payload: source, projection };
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
    if (active && actor && storageReadable && !recoveryInvalid && !recovering && interactionTokens.size === 0 && status !== 'conflict') timer = setTimeout(() => store.flush(), 350);
  };
  const makeFlight = () => {
    const pending = [...boards.entries()].filter(([id]) => dirtyBoardIds.has(id));
    const allChanged = pending;
    if (!allChanged.length) return null;
    if (allChanged.some(([, board]) => !boardAllowed(board))) {
      throw Object.assign(new Error('You can no longer edit this board. Your pending edits are kept for recovery.'), { status: 403 });
    }
    // A single request must stay within one authorization namespace. This
    // avoids combining an owner board with a shared board (or boards from
    // different owners) into one atomic batch.
    const [, firstBoard] = allChanged[0];
    const ownerScope = firstBoard.shared
      ? (firstBoard.payload?.ownerUserId || firstBoard.payload?.ownerId || firstBoard.stableId)
      : actor;
    const changed = allChanged.filter(([, board]) => board.shared === firstBoard.shared
      && (board.shared
        ? (board.payload?.ownerUserId || board.payload?.ownerId || board.stableId)
        : actor) === ownerScope);
    const [root, rootBoard] = changed[0];
    if (!rootBoard.epoch) throw new Error('Versioned saves are unavailable. Keep your unsaved work.');
    const syncedGroups = collectSyncedNoteChanges(changed);
    const syncedOperations = buildSyncedNoteOperations(syncedGroups);
    const operations = compactMoves([
      ...[...syncedOperations.byBoard.values()].flat(),
      ...changed.flatMap(([id, board]) => diffBoard(id, board, syncedOperations.sharedChangesByGroup))
    ], boards)
      .map((operation: any) => {
        const next = { ...operation };
        const source = boards.get(operation.boardId);
        if (source) next.boardId = source.requestId || operation.boardId;
        if (operation.toBoardId) {
          const destination = boards.get(operation.toBoardId);
          next.toBoardId = destination?.requestId || operation.toBoardId;
        }
        return next;
      });
    for (const [, board] of changed) {
      for (const [targetItemId, intent] of Object.entries<any>(board.syncedNoteCopies || {})) {
        const targetPlacement = findNotePlacement(board.desired, targetItemId);
        const sourcePlacement = findNotePlacement(board.desired, intent.source.itemId);
        if (!targetPlacement || findNotePlacement(board.baseline, targetItemId)
            || !sourcePlacement || sourcePlacement.item.type !== targetPlacement.item.type) continue;
        const sourceBoard = boards.get(boardKey(intent.source.boardKey));
        if (!sourceBoard || sourceBoard.stableId !== intent.source.boardId) {
          throw new Error('The source note changed boards before the copy could be synced.');
        }
        operations.push({
          type: 'note.sync',
          source: {
            boardId: sourceBoard.requestId || sourceBoard.stableId,
            itemId: intent.source.itemId,
            ...(intent.source.containerId ? { containerId: intent.source.containerId } : {})
          },
          target: {
            boardId: board.requestId || board.stableId,
            itemId: targetItemId,
            ...(targetPlacement.containerId ? { containerId: targetPlacement.containerId } : {})
          },
          ...(Number.isSafeInteger(intent.expectedGroupRevision)
            ? { expectedGroupRevision: intent.expectedGroupRevision } : {})
        });
      }
    }
    if (operations.length > MAX_OPERATIONS) {
      throw new Error(`This edit needs ${operations.length} operations. The limit is ${MAX_OPERATIONS}. Your changes are kept for recovery.`);
    }
    const body = {
      mutationId: `${rootBoard.epoch}:${crypto.randomUUID()}`, baseRevision: rootBoard.revision,
      boardRevisions: Object.fromEntries(changed.map(([, board]) => [board.stableId, board.revision])), operations: clone(operations)
    };
    let requestBytes;
    try { requestBytes = new TextEncoder().encode(JSON.stringify(body)).byteLength; }
    catch { throw new Error('These changes cannot be encoded for saving. Your changes are kept for recovery.'); }
    if (requestBytes > MAX_BOARD_REQUEST_BYTES) {
      throw new Error(`This save is larger than ${Math.round(MAX_BOARD_REQUEST_BYTES / (1024 * 1024))} MiB. Your changes are kept for recovery.`);
    }
    const pendingCloneSources: any[] = [];
    const pendingMentionCloneSources: any[] = [];
    const pendingCommentCloneSources: any[] = [];
    const pendingLabelCloneSources: any[] = [];
    const pendingTaskAssignmentCloneSources: any[] = [];
    const pendingTodoSharedCloneSources: any[] = [];
    const destinationOwnerId = rootBoard.payload?.ownerUserId;
    for (const [destinationBoardKey, board] of changed) {
      board.cloneSources = pruneBoardCloneSources(board.cloneSources, board.desired, board.baseline);
      board.commentCloneSources = pruneCommentCloneSources(board.commentCloneSources, board.desired, board.baseline);
      board.todoSharedCloneSources = pruneTodoSharedCloneSources(board.todoSharedCloneSources, board.desired, board.baseline);
      board.mentionCloneSources = pruneMentionCloneSources(board.mentionCloneSources, board.desired, board.baseline);
      board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
      board.taskAssignmentCloneSources = pruneTaskAssignmentCloneSources(board.taskAssignmentCloneSources, board.desired, board.baseline);
      board.syncedNoteCopies = pruneSyncedNoteCopies(board.syncedNoteCopies, board.desired, board.baseline);
      const desiredCommentIds = collectNonemptyCommentIds(board.desired);
      const desiredMentionIds = collectMentionCloneIds(board.desired);
      const desiredLabelLinkIds = collectLabelCloneTargetIds(board.desired);
      const baselineCommentIds = collectNonemptyCommentIds(board.baseline);
      const baselineMentionIds = collectMentionCloneIds(board.baseline);
      const baselineLabelLinkIds = collectLabelCloneTargetIds(board.baseline);
      const baselineTodoIds = collectTodoTaskIds(board.baseline);
      const desiredTodoIds = collectTodoTaskIds(board.desired);
      const baselineBoardIds = collectBoardCardIds(board.baseline);
      const desiredBoardIds = collectBoardCardIds(board.desired);
      for (const [itemId, source] of Object.entries<any>(board.cloneSources)) {
        if (!desiredBoardIds.has(itemId) || baselineBoardIds.has(itemId)) continue;
        if (!isValidCloneEntityId(itemId) || typeof destinationOwnerId !== 'string'
            || !isValidBoardCloneSource(source, destinationOwnerId)) {
          throw new Error('A copied board has invalid source information. Your changes are kept for recovery.');
        }
        pendingCloneSources.push({ boardKey: destinationBoardKey, itemId, source: clone(source) });
      }
      for (const [threadId, source] of Object.entries<any>(board.commentCloneSources)) {
        if (!desiredCommentIds.has(threadId) || baselineCommentIds.has(threadId)) continue;
        if (!isValidCloneEntityId(threadId) || typeof destinationOwnerId !== 'string'
            || !isValidCommentCloneSource(source, destinationOwnerId)) {
          throw new Error('A copied comment has invalid source information. Your changes are kept for recovery.');
        }
        pendingCommentCloneSources.push({ boardKey: destinationBoardKey, itemId: threadId, source: clone(source) });
      }
      for (const [itemId, source] of Object.entries<any>(board.mentionCloneSources)) {
        if (!desiredMentionIds.has(itemId) || baselineMentionIds.has(itemId)) continue;
        if (!isValidCloneEntityId(itemId) || typeof destinationOwnerId !== 'string'
            || !isValidMentionCloneSource(source, destinationOwnerId)) {
          throw new Error('A copied mention has invalid source information. Your changes are kept for recovery.');
        }
        pendingMentionCloneSources.push({ boardKey: destinationBoardKey, itemId, source: clone(source) });
      }
      for (const [itemId, source] of Object.entries<any>(board.labelCloneSources)) {
        if (!desiredLabelLinkIds.has(itemId) || baselineLabelLinkIds.has(itemId)) continue;
        if (!isValidCloneEntityId(itemId) || typeof destinationOwnerId !== 'string'
            || !isValidLabelCloneSourceForDestination(source, destinationOwnerId)) {
          throw new Error('A copied item has invalid label source information. Your changes are kept for recovery.');
        }
        pendingLabelCloneSources.push({ boardKey: destinationBoardKey, itemId, source: clone(source) });
      }
      for (const [itemId, source] of Object.entries<any>(board.taskAssignmentCloneSources)) {
        if (!desiredTodoIds.has(itemId) || baselineTodoIds.has(itemId)) continue;
        if (!isValidCloneEntityId(itemId) || typeof destinationOwnerId !== 'string'
            || !isValidTaskAssignmentCloneSource(source, destinationOwnerId)) {
          throw new Error('A copied task has invalid assignment source information. Your changes are kept for recovery.');
        }
        pendingTaskAssignmentCloneSources.push({ boardKey: destinationBoardKey, itemId, source: clone(source) });
      }
      for (const [itemId, source] of Object.entries<any>(board.todoSharedCloneSources || {})) {
        if (!desiredTodoIds.has(itemId) || baselineTodoIds.has(itemId)) continue;
        if (!isValidCloneEntityId(itemId) || typeof destinationOwnerId !== 'string'
            || !isValidTodoSharedCloneSource(source, destinationOwnerId)) {
          throw new Error('A copied To-do has invalid source information. Your changes are kept for recovery.');
        }
        pendingTodoSharedCloneSources.push({ boardKey: destinationBoardKey, itemId, source: clone(source) });
      }
    }
    return {
      root, kind: 'edit', captured: Object.fromEntries(changed.map(([id, board]) => [id, clone(board.desired)])),
      accessGenerations: Object.fromEntries(changed.map(([id, board]) => [id, board.accessGeneration || 0])),
      body,
      ...(pendingCloneSources.length || pendingCommentCloneSources.length || pendingLabelCloneSources.length || pendingMentionCloneSources.length || pendingTaskAssignmentCloneSources.length || pendingTodoSharedCloneSources.length ? {
        cloneManifestPending: true,
        ...(pendingCloneSources.length ? { cloneSources: pendingCloneSources } : {}),
        ...(pendingCommentCloneSources.length ? { commentCloneSources: pendingCommentCloneSources } : {}),
        ...(pendingLabelCloneSources.length ? { labelCloneSources: pendingLabelCloneSources } : {}),
        ...(pendingMentionCloneSources.length ? { mentionCloneSources: pendingMentionCloneSources } : {}),
        ...(pendingTaskAssignmentCloneSources.length ? { taskAssignmentCloneSources: pendingTaskAssignmentCloneSources } : {}),
        ...(pendingTodoSharedCloneSources.length ? { todoSharedCloneSources: pendingTodoSharedCloneSources } : {})
      } : {})
    };
  };

  const cloneFlightIsCurrent = (sent: any) => {
    if (!active || !actor || recoveryInvalid || !storageReadable || recovering || status === 'conflict'
        || interactionTokens.size > 0 || flight !== sent) return false;
    for (const [id, captured] of Object.entries<any>(sent.captured || {})) {
      const board = boards.get(id);
      if (!board || !sameItems(captured, board.desired)
          || board.revision !== sent.body.boardRevisions?.[board.stableId]
          || (board.remotePayload && board.remotePayload.revision > board.revision)) return false;
    }
    for (const entry of sent.cloneSources || []) {
      const board = boards.get(entry.boardKey);
      if (!board || !sameBoardCloneSource(board.cloneSources?.[entry.itemId], entry.source)) return false;
      if (!collectBoardCardIds(board.desired).has(entry.itemId)
          || collectBoardCardIds(board.baseline).has(entry.itemId)) return false;
    }
    for (const entry of sent.commentCloneSources || []) {
      const board = boards.get(entry.boardKey);
      if (!board || !sameCommentCloneSource(board.commentCloneSources?.[entry.itemId], entry.source)) return false;
      if (!collectNonemptyCommentIds(board.desired).has(entry.itemId)
          || collectNonemptyCommentIds(board.baseline).has(entry.itemId)) return false;
    }
    for (const entry of sent.labelCloneSources || []) {
      const board = boards.get(entry.boardKey);
      if (!board || !sameLabelCloneSource(board.labelCloneSources?.[entry.itemId], entry.source)) return false;
      if (!collectLabelCloneTargetIds(board.desired).has(entry.itemId)
          || collectLabelCloneTargetIds(board.baseline).has(entry.itemId)) return false;
    }
    for (const entry of sent.mentionCloneSources || []) {
      const board = boards.get(entry.boardKey);
      if (!board || !sameMentionCloneSource(board.mentionCloneSources?.[entry.itemId], entry.source)) return false;
      if (!collectMentionCloneIds(board.desired).has(entry.itemId)
          || collectMentionCloneIds(board.baseline).has(entry.itemId)) return false;
    }
    for (const entry of sent.taskAssignmentCloneSources || []) {
      const board = boards.get(entry.boardKey);
      if (!board || !sameTaskAssignmentCloneSource(board.taskAssignmentCloneSources?.[entry.itemId], entry.source)) return false;
      const desiredTasks = collectTodoTaskIds(board.desired).get(entry.itemId);
      const baselineTasks = collectTodoTaskIds(board.baseline).get(entry.itemId);
      if (!desiredTasks || baselineTasks || entry.source.tasks.some((task: any) => !desiredTasks.has(task.targetTaskId))) return false;
    }
    for (const entry of sent.todoSharedCloneSources || []) {
      const board = boards.get(entry.boardKey);
      if (!board || !sameTodoSharedCloneSource(board.todoSharedCloneSources?.[entry.itemId], entry.source)
          || !isValidTodoSharedCloneSource(entry.source, board.payload?.ownerUserId)) return false;
      const desired = findTodoPlacement(board.desired, entry.itemId);
      const captured = findTodoPlacement(sent.captured?.[entry.boardKey], entry.itemId);
      const baseline = findTodoPlacement(board.baseline, entry.itemId);
      if (!desired || !captured || baseline
          || !isSafeCrossOwnerTodoCopyItem(desired.item)
          || !isSafeCrossOwnerTodoCopyItem(captured.item)
          || desired.containerId !== captured.containerId
          || entry.source.tasks.length !== desired.item.data.tasks.length
          || entry.source.tasks.some((task: any, index: any) => task.targetTaskId !== desired.item.data.tasks[index]?.id)) return false;
    }
    return true;
  };

  const cloneFlightHasNewerRemote = (sent: any) => Object.keys(sent.captured || {}).some(id => {
    const board = boards.get(id);
    return board?.remotePayload && board.remotePayload.revision > board.revision;
  });

  const completeCloneManifest = async (sent: any) => {
    if (!sent.cloneManifestPending) return true;
    if (!cloneFlightIsCurrent(sent)) {
      if (flight === sent && cloneFlightHasNewerRemote(sent)) {
        status = 'conflict';
        error = 'A board changed while preparing this copy. Your pending changes are kept for recovery.';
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
    const destination = boards.get(sent.root);
    const ownerUserId = destination?.payload?.ownerUserId;
    const hasBoardSources = Array.isArray(sent.cloneSources) && sent.cloneSources.length > 0;
    const hasCommentSources = Array.isArray(sent.commentCloneSources) && sent.commentCloneSources.length > 0;
    const hasLabelSources = Array.isArray(sent.labelCloneSources) && sent.labelCloneSources.length > 0;
    const hasMentionSources = Array.isArray(sent.mentionCloneSources) && sent.mentionCloneSources.length > 0;
    const hasTaskAssignmentSources = Array.isArray(sent.taskAssignmentCloneSources) && sent.taskAssignmentCloneSources.length > 0;
    const hasTodoSharedCloneSources = Array.isArray(sent.todoSharedCloneSources) && sent.todoSharedCloneSources.length > 0;
    if (!destination || typeof ownerUserId !== 'string' || (!hasBoardSources && !hasCommentSources && !hasLabelSources && !hasMentionSources && !hasTaskAssignmentSources && !hasTodoSharedCloneSources)) {
      throw Object.assign(new Error('The copied board source information is incomplete. Your changes are kept for recovery.'), { status: 409 });
    }
    const addedOperations: any[] = [];

    if (hasBoardSources) {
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
      const requestId = destination.requestId || sent.root;
      const manifest = await api.post(boardCloneManifestPath(destination.shared, requestId), {
        sources: [...sourceDescriptors.values()]
      });
      if (!cloneFlightIsCurrent(sent)) {
        if (flight === sent && cloneFlightHasNewerRemote(sent)) {
          status = 'conflict';
          error = 'A board changed while preparing this copy. Your pending changes are kept for recovery.';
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
      if (!manifest || manifest.ownerUserId !== ownerUserId || !Array.isArray(manifest.sources)
          || !manifest.revisions || typeof manifest.revisions !== 'object' || Array.isArray(manifest.revisions)) {
        throw Object.assign(new Error('The server returned an invalid copy manifest. Your changes are kept for recovery.'), { status: 409 });
      }
      const sourceByRequest = new Map<any, any>();
      for (const source of manifest.sources) {
        if (!source || typeof source.requestedBoardId !== 'string'
            || !['owner', 'shared'].includes(source.namespace) || !isValidCloneEntityId(source.boardId)) {
          throw Object.assign(new Error('The server returned an invalid copy manifest. Your changes are kept for recovery.'), { status: 409 });
        }
        const key = `${source.namespace}\u0000${source.requestedBoardId}`;
        if (sourceByRequest.has(key)) throw Object.assign(new Error('The server returned duplicate copy sources.'), { status: 409 });
        sourceByRequest.set(key, source.boardId);
      }
      if (sourceByRequest.size !== sourceDescriptors.size) {
        throw Object.assign(new Error('The server returned an incomplete copy manifest. Your changes are kept for recovery.'), { status: 409 });
      }
      const sourceRevisions = Object.create(null);
      for (const [id, value] of Object.entries<any>(manifest.revisions)) {
        if (!isValidCloneEntityId(id) || !Number.isSafeInteger(value) || value < 0) {
          throw Object.assign(new Error('The server returned invalid source revisions. Your changes are kept for recovery.'), { status: 409 });
        }
        sourceRevisions[id] = value;
      }
      const sources: any[] = [];
      for (const entry of sent.cloneSources) {
        const requestKey = `${entry.source.namespace}\u0000${entry.source.boardId}`;
        const sourceBoardId = sourceByRequest.get(requestKey);
        if (!sourceBoardId || !Object.hasOwn(sourceRevisions, sourceBoardId)) {
          throw Object.assign(new Error('The server returned an incomplete copy manifest. Your changes are kept for recovery.'), { status: 409 });
        }
        sources.push({ sourceBoardId, newBoardId: entry.itemId });
      }
      addedOperations.push({ type: 'boards.clone', sources, sourceRevisions });
    }

    if (hasCommentSources) {
      const sourceBoards = new Map<any, any>();
      for (const entry of sent.commentCloneSources) {
        if (!isValidCommentCloneSource(entry.source, ownerUserId)) {
          throw Object.assign(new Error('A copied comment belongs to another account or has invalid source data.'), { status: 403 });
        }
        const key = `${entry.source.namespace}\u0000${entry.source.boardId}`;
        if (!sourceBoards.has(key)) sourceBoards.set(key, entry.source);
      }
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

      if (!cloneFlightIsCurrent(sent)) {
        if (flight === sent && cloneFlightHasNewerRemote(sent)) {
          status = 'conflict';
          error = 'A board changed while preparing this comment copy. Your pending changes are kept for recovery.';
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
          throw Object.assign(new Error('The copied comment operation is invalid. Your changes are kept for recovery.'), { status: 409 });
        }
        addedOperations.push({ type: 'comments.clone', ...operation });
      }
    }

    if (hasLabelSources) {
      const sourceBoards = new Map<any, any>();
      for (const entry of sent.labelCloneSources) {
        if (!isValidLabelCloneSourceForDestination(entry.source, ownerUserId)) {
          throw Object.assign(new Error('A copied item has invalid label source information.'), { status: 403 });
        }
        const key = `${entry.source.namespace}\u0000${entry.source.boardId}`;
        if (!sourceBoards.has(key)) sourceBoards.set(key, entry.source);
      }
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

      if (!cloneFlightIsCurrent(sent)) {
        if (flight === sent && cloneFlightHasNewerRemote(sent)) {
          status = 'conflict';
          error = 'A board changed while preparing this Link copy. Your pending changes are kept for recovery.';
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
          throw Object.assign(new Error('The copied item label operation is invalid. Your changes are kept for recovery.'), { status: 409 });
        }
        addedOperations.push({ type: 'labels.clone', ...operation });
      }
    }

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
          throw Object.assign(new Error('The copied item is no longer available. Your changes are kept for recovery.'), { status: 409 });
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
        if (validationError) throw Object.assign(new Error(`${validationError} Your changes are kept for recovery.`), { status: 409 });
        addedOperations.push({ type: 'mentions.clone', ...operation });
      }
    }

    if (hasTaskAssignmentSources) {
      const operationsByDestination = new Map<any, any>();
      const cutOperationsByDestination = new Map<any, any>();
      for (const entry of sent.taskAssignmentCloneSources) {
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
      for (const operation of operationsByDestination.values()) {
        const cloneOperation = { type: 'tasks.cloneAssignments', ...operation };
        if (validateTaskAssignmentCloneOperation(cloneOperation)) {
          throw Object.assign(new Error('The copied task assignment operation is invalid. Your changes are kept for recovery.'), { status: 409 });
        }
        addedOperations.push(cloneOperation);
      }
      for (const operation of cutOperationsByDestination.values()) {
        const cutPasteOperation = { type: 'tasks.pasteCutAssignments', ...operation };
        if (validateTaskCutPasteOperation(cutPasteOperation)) {
          throw Object.assign(new Error('The copied cut task reference is invalid. Your changes are kept for recovery.'), { status: 409 });
        }
        addedOperations.push(cutPasteOperation);
      }
    }

    if (hasTodoSharedCloneSources) {
      const sourceBoards = new Map<any, any>();
      for (const entry of sent.todoSharedCloneSources) {
        const source = entry.source;
        if (!isValidTodoSharedCloneSource(source, ownerUserId)) {
          throw Object.assign(new Error('A copied To-do has invalid source information.'), { status: 403 });
        }
        sourceBoards.set(`${source.namespace}\u0000${source.boardId}`, source);
      }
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
      if (!cloneFlightIsCurrent(sent)) {
        if (flight === sent && cloneFlightHasNewerRemote(sent)) {
          status = 'conflict';
          error = 'A board changed while preparing this To-do copy. Your pending changes are kept for recovery.';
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
          throw Object.assign(new Error('The shared To-do copy operation is invalid. Your changes are kept for recovery.'), { status: 409 });
        }
        addedOperations.push(cloneOperation);
      }
    }

    if (!cloneFlightIsCurrent(sent)) {
      if (flight === sent && cloneFlightHasNewerRemote(sent)) {
        status = 'conflict';
        error = 'A board changed while preparing this copy. Your pending changes are kept for recovery.';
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
    const baseOperations = sent.body.operations.map(clone);
    const reorderOperations = baseOperations.filter((operation: any) => operation.type === 'item.reorder');
    const orderedBaseOperations = baseOperations.filter((operation: any) => operation.type !== 'item.reorder');
    const completedOperations = [...orderedBaseOperations, ...addedOperations, ...reorderOperations];
    if (completedOperations.length > MAX_OPERATIONS) {
      throw Object.assign(new Error(`This edit exceeds the ${MAX_OPERATIONS} operation limit. Your changes are kept for recovery.`), { status: 413 });
    }
    const completedBody = { ...sent.body, operations: completedOperations };
    let requestBytes;
    try { requestBytes = new TextEncoder().encode(JSON.stringify(completedBody)).byteLength; }
    catch { throw Object.assign(new Error('These changes cannot be encoded for saving. Your changes are kept for recovery.'), { status: 400 }); }
    if (requestBytes > MAX_BOARD_REQUEST_BYTES) {
      throw Object.assign(new Error(`This save is larger than ${Math.round(MAX_BOARD_REQUEST_BYTES / (1024 * 1024))} MiB. Your changes are kept for recovery.`), { status: 413 });
    }
    sent.body = completedBody;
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

  const makeDeferredPositionFlight = (sent: any, board: any) => {
    const marker = sent?.deferredPositionFollowup;
    const captured = sent?.captured?.[sent.root];
    if (!marker || !deferredPositionSourceIsEligible(sent, board, sent.root)
        || marker.sourceMutationId !== sent.body.mutationId || marker.rootBoardId !== board.stableId
        || !Array.isArray(marker.positions) || marker.positions.length === 0
        || !boardAllowed(board) || board.payload?.containerMode === 'column') return null;
    const applied = applyPositionList(board.baseline, marker.positions, board.stableId, { requireRevision: true });
    if (!applied || !captured) return null;
    const capturedById = new Map<any, any>(captured.map((item: any) => [item.id, item]));
    if (marker.positions.some((position: any) => {
      const item = capturedById.get(position.id);
      return !item || item.x !== position.expectedX || item.y !== position.expectedY;
    })) return null;
    const body = {
      mutationId: `${board.epoch}:${crypto.randomUUID()}`,
      baseRevision: board.revision,
      boardRevisions: { [board.stableId]: board.revision },
      operations: applied.operations
    };
    let requestBytes;
    try { requestBytes = new TextEncoder().encode(JSON.stringify(body)).byteLength; }
    catch { return null; }
    if (requestBytes > MAX_BOARD_REQUEST_BYTES) return null;

    const source = past.at(-1);
    const grouped = source?.inverseOperations?.[0];
    const sourceMutationId = source?.mutationId;
    const sourceIds = grouped?.type === 'mutation.undoGroup'
      ? grouped.targetMutationIds
      : [sourceMutationId];
    const canGroup = source && source.root === sent.root
      && sourceMutationId === (sent.positionFollowup?.sourceMutationId || sent.body.mutationId)
      && sourceIds.includes(sent.body.mutationId)
      && source.positionFollowupRevision === board.revision
      && source.boardIds.includes(board.stableId)
      && grouped && source.inverseOperations.length === 1
      && (grouped.type === 'mutation.undo'
        ? grouped.targetBoardId === board.stableId && grouped.targetMutationId === sourceMutationId
        : grouped.type === 'mutation.undoGroup' && isValidMutationUndoGroup(grouped)
          && grouped.targetBoardId === board.stableId)
      && !grouped.quickNoteEffects && sourceIds.length < 32
      && (!Number.isSafeInteger(board.payload?.historyFloor) || board.revision >= board.payload.historyFloor);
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

  const accept = (result: any, sent: any) => {
    // Calculate all overlays before changing any baseline. A failed overlay
    // must leave the complete local recovery state intact.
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
    const updates: any[] = [];
    const newBoards: any[] = [];
    const syncCanonicalAliases = sent.body?.operations?.some((operation: any) => operation.type === 'item.restoreTo')
      || sent.kind === 'undo' || sent.kind === 'redo';
    for (const sourcePayload of result.boards || []) {
      pruneHistoryAtFloor(sourcePayload);
      const rootBoard = boards.get(sent.root);
      const shared = Boolean(rootBoard?.shared);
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
        updates.push([alias, board, payload, desired, mayApplyAccess, projection]);
      }
    }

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
    const authoritativeMessages = collectAuthoritativeCommentMessages(result.boards);
    if (authoritativeMessages.size > 0) {
      for (const [alias, board] of boards) {
        const base = stagedDesired.has(alias) ? stagedDesired.get(alias) : board.desired;
        const repaired = applyAuthoritativeCommentMessages(base, authoritativeMessages);
        if (repaired !== base) stagedDesired.set(alias, repaired);
      }
      for (const [alias, board] of newBoards) {
        const base = stagedDesired.get(alias) || board.desired;
        const repaired = applyAuthoritativeCommentMessages(base, authoritativeMessages);
        if (repaired !== base) stagedDesired.set(alias, repaired);
      }
    }
    const authoritativeCommentCreators = collectAuthoritativeCommentCreators(result.boards);
    if (authoritativeCommentCreators.size > 0) {
      for (const [alias, board] of boards) {
        const base = stagedDesired.has(alias) ? stagedDesired.get(alias) : board.desired;
        const repaired = applyAuthoritativeCommentCreators(base, authoritativeCommentCreators);
        if (repaired !== base) stagedDesired.set(alias, repaired);
      }
      for (const [alias, board] of newBoards) {
        const base = stagedDesired.get(alias) || board.desired;
        const repaired = applyAuthoritativeCommentCreators(base, authoritativeCommentCreators);
        if (repaired !== base) stagedDesired.set(alias, repaired);
      }
    }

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
      const trashed = mayApplyAccess && payload.trashed !== undefined ? Boolean(payload.trashed) : Boolean(board.payload?.trashed);
      const readOnly = (mayApplyAccess && payload.readOnly !== undefined
        ? Boolean(payload.readOnly)
        : Boolean(board.payload?.readOnly)) || trashed;
      const containerMode = mayApplyAccess ? payload.containerMode : board.payload?.containerMode;
      const isTemplate = mayApplyAccess && payload.isTemplate !== undefined ? payload.isTemplate : board.payload?.isTemplate;
      board.payload = { ...board.payload, ...mergeBoardReferenceMetadata(board.payload, payload), accessRole: boardRole(board), trashed, readOnly, containerMode,
        ...(isTemplate === undefined ? {} : { isTemplate }) };
      if (projection) board.payload.referenceAccessProjection = projection;
      refreshDirty(alias, board);
    }
    for (const [alias, board] of newBoards) {
      board.desired = stagedDesired.get(alias) || board.desired;
      boards.set(alias, board);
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
    // Keep newer socket snapshots deferred. Reapplying them here would merge
    // same-field edits without server conflict checks.
    const history: any = compactHistory(sent.root, result);
    historyCommentScopeProofs.set(history, {
      complete: scopeProofComplete,
      undoRemovedScopes,
      redoRemovedScopes
    });
    if (Array.isArray(result.changedLabelIds) && result.changedLabelIds.length > 0) labelCatalogVersion += 1;
    if (sent.kind === 'undo' || sent.kind === 'redo') historyActionVersion += 1;
    if (sent.kind === 'undo') { past.pop(); future.push(history); }
    else if (sent.kind === 'redo') { future.pop(); past.push(history); }
    else if (sent.positionFollowup) {
      const source = past.at(-1);
      const rootBoard = boards.get(sent.root);
      const resultRoot = (result.boards || []).find((board: any) => board.boardId === rootBoard?.stableId);
      const operations = sent.body?.operations || [];
      const sourceIds = source?.inverseOperations?.[0]?.type === 'mutation.undoGroup'
        ? source.inverseOperations[0].targetMutationIds
        : [source?.mutationId];
      const mayMerge = source && source.root === sent.root
        && source.mutationId === sent.positionFollowup.sourceMutationId
        && source.positionFollowupRevision === sent.positionFollowup.sourceRootRevision
        && rootBoard && result.boards?.length === 1 && resultRoot
        && resultRoot.revision === sent.positionFollowup.sourceRootRevision + 1
        && result.revision === resultRoot.revision
        && result.mutationId === sent.body.mutationId
        && result.inverseOperations?.length === 1
        && result.inverseOperations[0]?.type === 'mutation.undo'
        && result.inverseOperations[0]?.targetBoardId === rootBoard.stableId
        && result.inverseOperations[0]?.targetMutationId === sent.body.mutationId
        && Array.isArray(result.operations) && result.operations.length === operations.length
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
      if (mayMerge) {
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
      future.length = 0;
    } else {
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
      past.push(history);
      future.length = 0;
    }
    if (sent.kind === 'quick-note-transfer' || sent.kind === 'undo' || sent.kind === 'redo') quickNotesVersion += 1;
    if (past.length > 100) past.shift();
    flight = null;
    if (sent.deferredPositionFollowup) {
      const positionFlight = makeDeferredPositionFlight(sent, boards.get(sent.root));
      if (positionFlight) flight = positionFlight;
    }
    const blockedPending = [...boards.entries()].some(([id, board]) => dirtyBoardIds.has(id) && !boardAllowed(board));
    if (blockedPending) {
      status = 'conflict';
      error = 'Board access changed. Your pending edits are kept for recovery.';
    } else error = '';
  };

  const recheckBlockedProtocol = async () => {
    const generation = ++protocolCheckGeneration;
    try {
      await operationTransport.check({ force: true });
      if (generation !== protocolCheckGeneration || !protocolBlocked) return;
      protocolBlocked = false;
      status = 'conflict';
      error = 'This app can save again. Retry the pending save to send the same saved request.';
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

  const drainRemote: any = () => {
    if (interactionTokens.size > 0 || flight || running || historyBusy || recovering || dirty() || status === 'conflict') return false;
    let changed = false;
    for (const [id, board] of boards) {
      const latest = board.remotePayload;
      if (!latest || !Number.isSafeInteger(latest.revision)) continue;
      if (pruneHistoryAtFloor(latest)) changed = true;
      if (latest.revision <= board.revision) {
        delete board.remotePayload;
        continue;
      }
      const projected = projectSharedPayload(board, latest);
      const payload = projected.payload;
      if (projected.projection) board.payload.referenceAccessProjection = projected.projection;
      board.baseline = clone(payload.items || []);
      board.desired = clone(payload.items || []);
      board.cloneSources = pruneBoardCloneSources(board.cloneSources, board.desired, board.baseline);
      board.commentCloneSources = pruneCommentCloneSources(board.commentCloneSources, board.desired, board.baseline);
      board.mentionCloneSources = pruneMentionCloneSources(board.mentionCloneSources, board.desired, board.baseline);
      board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
      board.taskAssignmentCloneSources = pruneTaskAssignmentCloneSources(board.taskAssignmentCloneSources, board.desired, board.baseline);
      board.todoSharedCloneSources = pruneTodoSharedCloneSources(board.todoSharedCloneSources, board.desired, board.baseline);
      board.revision = payload.revision;
      board.payload = { ...board.payload, ...mergeBoardReferenceMetadata(board.payload, payload), accessRole: boardRole(board) };
      delete board.remotePayload;
      refreshDirty(id, board);
      changed = true;
    }
    if (changed) update();
    return changed;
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
      flight = {
        root: entry.root, kind,
        captured: Object.fromEntries([...boards].map(([alias, board]) => [alias, clone(board.desired)])),
        accessGenerations: Object.fromEntries([...boards].map(([alias, board]) => [alias, board.accessGeneration || 0])),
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

  async function runItemCommand(id: string, command: Record<string, any>, { isCurrent, mutationId: requestedMutationId }: any = {}) {
    const currentView = () => {
      try { return typeof isCurrent === 'function' && isCurrent() === true; }
      catch { return false; }
    };
    if (!currentView()) throw new Error('The board changed before the change could be saved.');
    if (!actor || !active || recoveryInvalid || !storageReadable || recovering || protocolBlocked
        || interactionTokens.size > 0 || historyBusy) {
      throw new Error('This change is unavailable while board recovery or editing is active.');
    }
    if (status === 'conflict') throw new Error(error || 'Resolve the current board conflict before changing this item.');
    const prepared = prepareServerItemCommand(command);
    const commandSnapshot = prepared.snapshot;

    const key = boardKey(id);
    const initialActor = actor;
    const initialBoard = boards.get(key);
    const initialStableId = initialBoard?.stableId;
    const initialRequestId = initialBoard?.requestId;
    const initialBoardRevision = initialBoard?.revision;
    const initialBoardDesired = initialBoard ? clone(initialBoard.desired) : null;
    const initialBoardBaseline = initialBoard ? clone(initialBoard.baseline) : null;
    const initialShared = initialBoard?.shared;
    const initialAccessGeneration = initialBoard?.accessGeneration || 0;
    if (!initialBoard || !boardAllowed(initialBoard)) throw new Error('This board cannot accept changes.');
    if (!initialBoard.epoch) throw new Error('Board revision information is unavailable. Reload the board before saving.');
    const isBoardTemplateCommand = commandSnapshot.type === 'board.template';
    const isBoardApplyTemplateCommand = commandSnapshot.type === 'board.applyTemplate';
    const templateTargetKey = isBoardTemplateCommand ? boardKey(commandSnapshot.boardId) : null;
    const initialTemplateTarget = templateTargetKey ? boards.get(templateTargetKey) : null;
    const initialTemplateTargetRevision = initialTemplateTarget?.revision;
    const initialTemplateTargetAccessGeneration = initialTemplateTarget?.accessGeneration || 0;
    if (isBoardTemplateCommand && (!initialTemplateTarget || initialBoard.shared
        || initialBoard.accessRole !== 'owner' || typeof initialBoard.payload?.ownerUserId !== 'string'
        || !boardAllowed(initialTemplateTarget) || initialTemplateTarget.shared
        || initialTemplateTarget.accessRole !== 'owner'
        || initialTemplateTarget.payload?.ownerUserId !== initialBoard.payload?.ownerUserId
        || initialTemplateTarget.payload?.kind !== 'board'
        || (initialTemplateTarget.payload?.containerMode || 'board') !== 'board')) {
      throw new Error('Only an active board owned by this account can become a template.');
    }
    const applyTemplateSourceKey = isBoardApplyTemplateCommand ? boardKey(commandSnapshot.templateBoardId) : null;
    const initialApplyTemplateSource = applyTemplateSourceKey ? boards.get(applyTemplateSourceKey) : null;
    const initialApplyTemplateSourceRevision = initialApplyTemplateSource?.revision;
    const initialApplyTemplateSourceAccessGeneration = initialApplyTemplateSource?.accessGeneration || 0;
    if (isBoardApplyTemplateCommand && (!initialApplyTemplateSource || initialBoard.shared
        || initialBoard.accessRole !== 'owner' || typeof initialBoard.payload?.ownerUserId !== 'string'
        || !boardAllowed(initialApplyTemplateSource) || initialApplyTemplateSource.shared
        || initialApplyTemplateSource.accessRole !== 'owner'
        || initialApplyTemplateSource.payload?.ownerUserId !== initialBoard.payload?.ownerUserId
        || initialApplyTemplateSource.payload?.kind !== 'board'
        || (initialApplyTemplateSource.payload?.containerMode || 'board') !== 'board'
        || initialApplyTemplateSource.payload?.isTemplate !== true
        || commandSnapshot.sourceRevisions[initialApplyTemplateSource.stableId] !== initialApplyTemplateSource.revision)) {
      throw new Error('The custom template is not available to this account. Reload the template list and retry.');
    }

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
      const equivalentApplyBoardRefresh = isBoardApplyTemplateCommand && rootBoard && initialBoard
        && rootBoard.stableId === initialStableId && rootBoard.requestId === initialRequestId
        && rootBoard.shared === initialShared && rootBoard.revision === initialBoardRevision
        && sameItems(rootBoard.desired, initialBoardDesired) && sameItems(rootBoard.baseline, initialBoardBaseline)
        && (rootBoard.accessGeneration || 0) === initialAccessGeneration
        && !(rootBoard.remotePayload && rootBoard.remotePayload.revision > rootBoard.revision);
      const viewIsCurrent = currentView();
      if (!active || actor !== initialActor || !viewIsCurrent || recoveryInvalid || !storageReadable
          || recovering || protocolBlocked || interactionTokens.size > 0
          || (rootBoard !== initialBoard && !equivalentApplyBoardRefresh)
          || !rootBoard || rootBoard.stableId !== initialStableId || rootBoard.requestId !== initialRequestId
          || rootBoard.shared !== initialShared || (rootBoard.accessGeneration || 0) !== initialAccessGeneration) {
        throw new Error(isBoardApplyTemplateCommand && !viewIsCurrent
          ? 'The board view changed while preparing the template. Retry from the current board.'
          : isBoardApplyTemplateCommand && rootBoard !== initialBoard && !equivalentApplyBoardRefresh
            ? 'The destination board changed while preparing the template. Reload it and retry.'
            : 'The board changed while saving. Retry the change from the current board.');
      }
      if (flight || dirty() || status !== 'saved') {
        throw new Error(error || 'Finish saving board changes before sending this change. The request has not been sent.');
      }
      if (interactionTokens.size > 0 || !boardAllowed(rootBoard) || !rootBoard.epoch) {
        throw new Error('Board access changed before the change could be sent.');
      }
      const templateTarget = isBoardTemplateCommand ? boards.get(templateTargetKey) : null;
      if (isBoardTemplateCommand && (templateTarget !== initialTemplateTarget
          || !templateTarget || !boardAllowed(templateTarget) || templateTarget.shared
          || templateTarget.revision !== initialTemplateTargetRevision
          || (templateTarget.accessGeneration || 0) !== initialTemplateTargetAccessGeneration
          || (templateTarget.remotePayload && templateTarget.remotePayload.revision > templateTarget.revision)
          || templateTarget.accessRole !== 'owner'
          || templateTarget.payload?.ownerUserId !== rootBoard.payload?.ownerUserId
          || templateTarget.payload?.kind !== 'board'
          || (templateTarget.payload?.containerMode || 'board') !== 'board'
          || templateTarget.payload?.trashed || templateTarget.payload?.readOnly)) {
        throw new Error('The target board changed or is no longer available. Reload and retry.');
      }
      const applyTemplateSource = isBoardApplyTemplateCommand ? boards.get(applyTemplateSourceKey) : null;
      if (isBoardApplyTemplateCommand && (applyTemplateSource !== initialApplyTemplateSource
          || !applyTemplateSource || !boardAllowed(applyTemplateSource) || applyTemplateSource.shared
          || applyTemplateSource.revision !== initialApplyTemplateSourceRevision
          || (applyTemplateSource.accessGeneration || 0) !== initialApplyTemplateSourceAccessGeneration
          || (applyTemplateSource.remotePayload && applyTemplateSource.remotePayload.revision > applyTemplateSource.revision)
          || applyTemplateSource.accessRole !== 'owner'
          || applyTemplateSource.payload?.ownerUserId !== rootBoard.payload?.ownerUserId
          || applyTemplateSource.payload?.kind !== 'board'
          || (applyTemplateSource.payload?.containerMode || 'board') !== 'board'
          || applyTemplateSource.payload?.isTemplate !== true
          || commandSnapshot.sourceRevisions[applyTemplateSource.stableId] !== applyTemplateSource.revision)) {
        throw new Error('The custom template changed or is no longer available. Reload and retry.');
      }
      if (isBoardApplyTemplateCommand && (rootBoard.shared || rootBoard.accessRole !== 'owner'
          || rootBoard.payload?.ownerUserId !== applyTemplateSource.payload?.ownerUserId
          || rootBoard.payload?.kind !== 'board' || (rootBoard.payload?.containerMode || 'board') !== 'board'
          || rootBoard.payload?.isTemplate === true || rootBoard.payload?.trashed || rootBoard.payload?.readOnly
          || rootBoard.desired.length > 0 || rootBoard.baseline.length > 0)) {
        throw new Error('Apply a custom template only to an active, empty board owned by this account.');
      }

      const parent = prepared.target(rootBoard.desired, rootBoard.revision);
      const expectedItemRevision = parent?.revision;
      if (!isBoardTemplateCommand && (!Number.isSafeInteger(expectedItemRevision) || expectedItemRevision < 0)) {
        throw new Error('The item has no current revision. Reload the board and retry.');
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
      const mutationId = requestedMutationId || `${rootBoard.epoch}:${crypto.randomUUID()}`;
      if (typeof mutationId !== 'string' || mutationId.length > 200
          || !mutationId.startsWith(`${rootBoard.epoch}:`) || mutationId.length <= String(rootBoard.epoch).length + 1) {
        throw new Error('The reserved mutation ID is no longer valid. Retry the cut from the current board.');
      }
      flight = {
        root: key,
        kind: 'edit',
        captured: { [key]: clone(rootBoard.desired), ...(templateTarget && templateTargetKey !== key
          ? { [templateTargetKey]: clone(templateTarget.desired) } : {}), ...(applyTemplateSource && applyTemplateSourceKey !== key
          ? { [applyTemplateSourceKey]: clone(applyTemplateSource.desired) } : {}) },
        accessGenerations: Object.fromEntries([...boards].map(([alias, board]) => [alias, board.accessGeneration || 0])),
        body: {
          mutationId,
          baseRevision: rootBoard.revision,
          boardRevisions: { [rootBoard.stableId]: rootBoard.revision,
            ...(templateTarget ? { [templateTarget.stableId]: templateTarget.revision } : {}),
            ...(applyTemplateSource ? { [applyTemplateSource.stableId]: applyTemplateSource.revision } : {}) },
          operations: [operation]
        }
      };
      status = 'saving';
      error = '';
      update();
      await store.flush();
      if (past.some((entry: any) => entry.mutationId === mutationId)) {
        settleTaskCut(mutationId, true);
        return true;
      }
      throw new Error(error || 'The change request is saved for recovery and will retry with the same request ID.');
    } finally {
      historyBusy = false;
      preparingConversion = false;
      if (flight || dirty()) schedule();
      else drainRemote();
      emit();
    }
  }

  async function runTodoTaskDeleteCommand(id: string, { actorId, itemId, columnId, taskIds, expectedTasks, fallbackTask, showTitle = false, isCurrent }: any = {}) {
    const currentView = () => {
      try { return typeof isCurrent === 'function' && isCurrent() === true; }
      catch { return false; }
    };
    if (!currentView()) throw new Error('The board changed before the task could be deleted.');
    if (typeof actorId !== 'string' || !actorId) throw new Error('The current account is unavailable. Reload the board and retry.');
    if (!actor || !active || recoveryInvalid || !storageReadable || recovering || protocolBlocked
        || interactionTokens.size > 0 || historyBusy) {
      throw new Error('Task deletion is unavailable while board recovery or editing is active.');
    }
    if (status === 'conflict') throw new Error(error || 'Resolve the current board conflict before deleting this task.');
    if (typeof itemId !== 'string' || !Array.isArray(taskIds) || !taskIds.length
        || taskIds.some(taskId => typeof taskId !== 'string') || new Set<any>(taskIds).size !== taskIds.length
        || !Array.isArray(expectedTasks) || expectedTasks.length !== taskIds.length
        || (columnId !== undefined && typeof columnId !== 'string')) {
      throw new Error('The task deletion request is invalid.');
    }

    const key = boardKey(id);
    const initialActor = actor;
    const initialBoard = boards.get(key);
    const initialStableId = initialBoard?.stableId;
    const initialRequestId = initialBoard?.requestId;
    const initialShared = initialBoard?.shared;
    const initialAccessGeneration = initialBoard?.accessGeneration || 0;
    if (!initialBoard || !boardAllowed(initialBoard)) throw new Error('This board cannot accept changes.');
    if (!initialBoard.epoch) throw new Error('Board revision information is unavailable. Reload the board before saving.');

    historyBusy = true;
    update();
    try {
      await store.flush();
      const rootBoard = boards.get(key);
      if (!active || actor !== initialActor || !currentView() || recoveryInvalid || !storageReadable
          || recovering || protocolBlocked || interactionTokens.size > 0
          || rootBoard !== initialBoard
          || !rootBoard || rootBoard.stableId !== initialStableId || rootBoard.requestId !== initialRequestId
          || rootBoard.shared !== initialShared || (rootBoard.accessGeneration || 0) !== initialAccessGeneration) {
        throw new Error('The board changed while saving. Retry the task deletion from the current board.');
      }
      if (flight || dirty() || status !== 'saved') {
        throw new Error(error || 'Finish saving board changes before deleting this task. The request was not sent.');
      }
      if (!boardAllowed(rootBoard) || !rootBoard.epoch) throw new Error('Board access changed before the task deletion could be sent.');

      const hostId = columnId || itemId;
      const host = rootBoard.desired.find((item: any) => item.id === hostId);
      const target = columnId
        ? host?.type === 'column' ? host.data?.cards?.find((card: any) => card.id === itemId) : null
        : host;
      if (target?.type !== 'todo') throw new Error('The to-do list is no longer on this board.');
      const expectedItemRevision = host.revision;
      if (!Number.isSafeInteger(expectedItemRevision) || expectedItemRevision < 0) {
        throw new Error('The to-do list has no current revision. Reload the board and retry.');
      }
      const taskIdSet = new Set<any>(taskIds);
      const currentTasks = Array.isArray(target.data?.tasks) ? target.data.tasks : [];
      if (taskIds.some(taskId => !currentTasks.some((task: any) => task?.id === taskId))) {
        throw new Error('A task changed before deletion. Retry from the current board.');
      }
      if (taskIds.some(taskId => {
        const currentTask = currentTasks.find((task: any) => task.id === taskId);
        const expectedTask = expectedTasks.find(task => task?.id === taskId);
        return !expectedTask || !equal(currentTask, expectedTask);
      })) throw new Error('A task changed before deletion. Retry from the current board.');
      const currentComments = Array.isArray(target.data?.attachedComments) ? target.data.attachedComments : [];
      const commentsToDelete = currentComments.filter((thread: any) => taskIdSet.has(thread?.taskId));
      for (const thread of commentsToDelete) {
        const messages = Array.isArray(thread?.data?.messages) ? thread.data.messages : [];
        const canDeleteEmpty = messages.length === 0 && thread.data?.creatorId === actorId;
        const canDeleteAuthored = messages.length > 0 && messages.every((message: any) => message?.authorId === actorId);
        if (!canDeleteEmpty && !canDeleteAuthored) {
          throw new Error('This task has a comment thread that contains another person’s messages or belongs to another person. Keep the task or ask its author to remove the thread.');
        }
      }
      if (commentsToDelete.length + 1 > MAX_OPERATIONS) {
        throw new Error('This deletion includes too many comment threads. Delete fewer tasks at one time.');
      }

      let nextTasks = normalizeTodoDepths(currentTasks.filter((task: any) => !taskIdSet.has(task.id)));
      if (!nextTasks.length && fallbackTask) nextTasks = [fallbackTask];
      const nextComments = currentComments.filter((thread: any) => !taskIdSet.has(thread?.taskId));
      const nextData = {
        ...target.data,
        tasks: nextTasks,
        ...(Array.isArray(target.data?.attachedComments) ? { attachedComments: nextComments } : {}),
        ...(showTitle ? { showTitle: true } : {}),
        modifiedAt: Date.now()
      };
      const operations = commentsToDelete.map((thread: any) => ({
        type: 'comment.thread.delete',
        boardId: rootBoard.stableId,
        itemId: hostId,
        ...(columnId ? { cardId: itemId } : {}),
        threadId: thread.id,
        expectedItemRevision
      }));
      operations.push({
        type: columnId ? 'nested-card.patch' : 'item.patch',
        boardId: rootBoard.stableId,
        itemId: hostId,
        ...(columnId ? { cardId: itemId } : {}),
        expectedItemRevision,
        changes: { data: nextData }
      });
      const mutationId = `${rootBoard.epoch}:${crypto.randomUUID()}`;
      flight = {
        root: key,
        kind: 'edit',
        durableRequest: 'todo-task-delete',
        captured: { [key]: clone(rootBoard.desired) },
        accessGenerations: Object.fromEntries([...boards].map(([alias, board]) => [alias, board.accessGeneration || 0])),
        body: {
          mutationId,
          baseRevision: rootBoard.revision,
          boardRevisions: { [rootBoard.stableId]: rootBoard.revision },
          operations
        }
      };
      status = 'saving';
      error = '';
      update();
      await store.flush();
      if (past.some((entry: any) => entry.mutationId === mutationId)) return true;
      throw new Error(error || 'The task deletion is saved for recovery and will retry with the same request ID.');
    } finally {
      historyBusy = false;
      if (flight || dirty()) schedule();
      else drainRemote();
      emit();
    }
  }

  async function createAndAssignLinkLabel(rootId: string, label: {name:string,color:string}, targets: Array<{itemId:string,containerId?:string}>, { isCurrent }: any = {}) {
    const currentView = () => {
      try { return typeof isCurrent === 'function' && isCurrent() === true; }
      catch { return false; }
    };
    const cleanName = typeof label?.name === 'string' ? label.name.trim() : '';
    if (!currentView() || !cleanName || cleanName.length > 30 || !/^#[0-9a-fA-F]{6}$/.test(label?.color || '')
        || !Array.isArray(targets) || targets.length === 0 || targets.length > MAX_BOARD_ITEMS) {
      throw new Error('The new label details are invalid or no longer current.');
    }
    if (!actor || !active || recoveryInvalid || !storageReadable || storageWriteWarning || recovering || protocolBlocked
        || interactionTokens.size > 0 || historyBusy) {
      throw new Error('Label creation is unavailable while board recovery or editing is active.');
    }
    if (status === 'conflict') throw new Error(error || 'Resolve the current board conflict before creating a label.');
    const key = boardKey(rootId);
    const initialActor = actor;
    const initialBoard = boards.get(key);
    const initialStableId = initialBoard?.stableId;
    const initialRequestId = initialBoard?.requestId;
    const initialShared = initialBoard?.shared;
    const initialAccessGeneration = initialBoard?.accessGeneration || 0;
    const targetRefs = targets.map(target => ({
      itemId: target.itemId,
      ...(target.containerId ? { containerId: target.containerId } : {})
    }));
    const targetKeys = targetRefs.map(target => target.itemId);
    if (!initialBoard || !boardAllowed(initialBoard) || !initialBoard.epoch
        || targetRefs.some(target => typeof target.itemId !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(target.itemId)
          || (target.containerId !== undefined && (typeof target.containerId !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(target.containerId))))
        || new Set<any>(targetKeys).size !== targetKeys.length) {
      throw new Error('The selected items cannot accept a new label.');
    }
    const targetItemsMatch = (items: any) => targetRefs.every(target => {
      const item = target.containerId
        ? items.find((row: any) => row.type === 'column' && row.id === target.containerId)?.data?.cards?.find((card: any) => card.id === target.itemId)
        : items.find((row: any) => row.id === target.itemId);
      return isLabelableItemType(item);
    });
    if (!targetItemsMatch(initialBoard.desired)) throw new Error('The selected items changed. Try again.');

    historyBusy = true;
    update();
    try {
      await store.flush();
      const board = boards.get(key);
      if (!active || actor !== initialActor || !currentView() || recoveryInvalid || !storageReadable || storageWriteWarning
          || recovering || protocolBlocked || interactionTokens.size > 0 || board !== initialBoard
          || !board || board.stableId !== initialStableId || board.requestId !== initialRequestId
          || board.shared !== initialShared || (board.accessGeneration || 0) !== initialAccessGeneration) {
        throw new Error('The board changed while preparing the new label. Retry from the current board.');
      }
      if (flight || dirty() || status !== 'saved') {
        throw new Error(error || 'Finish saving board changes before creating a label.');
      }
      if (!boardAllowed(board) || !board.epoch || !targetItemsMatch(board.desired)) {
        throw new Error('Board access or item selection changed before the label could be created.');
      }
      const mutationId = `${board.epoch}:${crypto.randomUUID()}`;
      flight = {
        root: key,
        kind: 'edit',
        captured: { [key]: clone(board.desired) },
        accessGenerations: Object.fromEntries([...boards].map(([alias, value]) => [alias, value.accessGeneration || 0])),
        body: {
          mutationId,
          baseRevision: board.revision,
          boardRevisions: { [board.stableId]: board.revision },
          operations: [{ type: 'labels.createAndAssign', boardId: board.stableId,
            label: { name: cleanName, color: label.color.toLowerCase() }, targets: targetRefs }]
        }
      };
      status = 'saving';
      error = '';
      update();
      await store.flush();
      if (past.some((entry: any) => entry.mutationId === mutationId)) return true;
      throw new Error(error || 'The new label request is saved for recovery and will retry with the same request ID.');
    } finally {
      historyBusy = false;
      if (flight || dirty()) schedule();
      else drainRemote();
      emit();
    }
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
  async function savePositionFollowup(capture: any, positions: Array<{id:string,expectedX:number,expectedY:number,x:number,y:number}>, { isCurrent }: any = {}) {
    const currentView = () => {
      try { return typeof isCurrent === 'function' && isCurrent() === true; }
      catch { return false; }
    };
    const validCapture = capture && typeof capture.root === 'string'
      && typeof capture.rootBoardId === 'string' && typeof capture.sourceMutationId === 'string'
      && Number.isSafeInteger(capture.sourceRootRevision) && Array.isArray(capture.targetMutationIds);
    if (!validCapture || !Array.isArray(positions) || positions.length === 0
        || positions.length > MAX_OPERATIONS || !currentView()) {
      throw new Error('The position follow-up details are invalid or no longer current.');
    }
    const key = boardKey(capture.root);
    const board = boards.get(key);
    const latestCapture = capturePositionFollowup(key);
    if (!actor || !active || !board || !latestCapture || key !== capture.root
        || latestCapture.rootBoardId !== capture.rootBoardId
        || latestCapture.sourceMutationId !== capture.sourceMutationId
        || latestCapture.sourceRootRevision !== capture.sourceRootRevision
        || latestCapture.targetMutationIds.length !== capture.targetMutationIds.length
        || latestCapture.targetMutationIds.some((id: any, index: any) => id !== capture.targetMutationIds[index])
        || board.revision !== capture.sourceRootRevision || !boardAllowed(board) || !board.epoch
        || board.payload?.containerMode === 'column' || recoveryInvalid || !storageReadable
        || recovering || protocolBlocked || status !== 'saved' || flight || dirty()
        || running || historyBusy || interactionTokens.size > 0) {
      throw new Error('The source save or board state changed. Keep the items in their current positions and retry.');
    }
    const seen = new Set<any>();
    const operations: any[] = [];
    const nextDesired = clone(board.desired);
    for (const position of positions) {
      if (!position || !isValidCloneEntityId(position.id) || seen.has(position.id)
          || ![position.expectedX, position.expectedY, position.x, position.y].every(Number.isFinite)
          || (position.x === position.expectedX && position.y === position.expectedY)) {
        throw new Error('The position follow-up contains an invalid or unchanged item position.');
      }
      seen.add(position.id);
      const baseline = board.baseline.find((item: any) => item.id === position.id);
      const desired = nextDesired.find((item: any) => item.id === position.id);
      if (!baseline || !desired || baseline.x !== position.expectedX || baseline.y !== position.expectedY
          || desired.x !== position.expectedX || desired.y !== position.expectedY
          || itemSection(baseline) !== 'canvas'
          || baseline.data?.locked === true || desired.data?.locked === true
          || !Number.isSafeInteger(revision(baseline)) || revision(baseline) < 0) {
        throw new Error('An item changed before the position follow-up could be saved.');
      }
      if (baseline.type === 'arrow') {
        const dx = position.x - position.expectedX;
        const dy = position.y - position.expectedY;
        const translated = translateItemPosition({ ...baseline, section: itemSection(baseline) }, dx, dy);
        if (!translated) throw new Error('Only free canvas arrows can be translated by a position follow-up.');
        desired.x = translated.x;
        desired.y = translated.y;
        desired.data = translated.data;
        operations.push({
          type: 'item.translate', boardId: board.stableId, itemId: position.id,
          expectedItemRevision: revision(baseline), dx, dy
        });
        continue;
      }
      const changes: Record<string, any> = {};
      if (position.x !== position.expectedX) changes.x = position.x;
      if (position.y !== position.expectedY) changes.y = position.y;
      Object.assign(desired, changes);
      operations.push({
        type: 'item.patch', boardId: board.stableId, itemId: position.id, changes,
        expectedItemRevision: revision(baseline)
      });
    }
    if (!currentView()) throw new Error('The board changed before the position follow-up could be sent.');

    const mutationId = `${board.epoch}:${crypto.randomUUID()}`;
    const body = {
      mutationId,
      baseRevision: board.revision,
      boardRevisions: { [board.stableId]: board.revision },
      operations
    };
    let requestBytes;
    try { requestBytes = new TextEncoder().encode(JSON.stringify(body)).byteLength; }
    catch { throw new Error('The position follow-up cannot be encoded.'); }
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
      accessGenerations: Object.fromEntries([...boards].map(([alias, value]) => [alias, value.accessGeneration || 0])),
      body
    };
    status = 'saving';
    error = '';
    update();
    await store.flush();
    if (past.some((history: any) => history.mutationId === mutationId
        || history.inverseOperations?.some((operation: any) => operation.type === 'mutation.undoGroup'
          && operation.targetMutationIds.includes(mutationId)))) return true;
    throw new Error(error || 'The position follow-up is saved for recovery and will retry with the same request ID.');
  }

  async function transferQuickNote(targetBoardKey: string, sourceNoteId: string, sourceRevision: number, { x, y, section = 'canvas', isCurrent }: any) {
    const currentView = () => {
      try { return typeof isCurrent === 'function' && isCurrent() === true; }
      catch { return false; }
    };
    if (!currentView()) throw new Error('The Quick Notes view changed before transfer started.');
    if (typeof sourceNoteId !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(sourceNoteId)
        || !Number.isSafeInteger(sourceRevision) || sourceRevision < 1
        || !Number.isFinite(x) || !Number.isFinite(y)
        || !hasValidItemSection({ id: 'quick-note-transfer', type: 'note', x, y, section, data: {} })) {
      throw new Error('The Quick Note transfer details are invalid.');
    }
    if (!actor || !active || recoveryInvalid || !storageReadable || recovering || protocolBlocked
        || interactionTokens.size > 0 || historyBusy) {
      throw new Error('Quick Note transfer is unavailable while board recovery or editing is active.');
    }
    if (status === 'conflict') throw new Error(error || 'Resolve the current board conflict before transferring a Quick Note.');

    const key = boardKey(targetBoardKey);
    const initialActor = actor;
    const initialBoard = boards.get(key);
    const initialStableId = initialBoard?.stableId;
    const initialRequestId = initialBoard?.requestId;
    const initialShared = initialBoard?.shared;
    const initialAccessGeneration = initialBoard?.accessGeneration || 0;
    if (!initialBoard || !boardAllowed(initialBoard)) throw new Error('This board cannot accept a Quick Note.');
    if (!initialBoard.epoch) throw new Error('Board revision information is unavailable. Reload the board before transferring a Quick Note.');

    historyBusy = true;
    update();
    try {
      await store.flush();
      const target = boards.get(key);
      if (!active || actor !== initialActor || !currentView() || recoveryInvalid || !storageReadable
          || recovering || protocolBlocked || interactionTokens.size > 0
          || target !== initialBoard || !target || target.stableId !== initialStableId
          || target.requestId !== initialRequestId || target.shared !== initialShared
          || (target.accessGeneration || 0) !== initialAccessGeneration) {
        throw new Error('The board changed while preparing the Quick Note transfer. Retry from the current board.');
      }
      if (flight || dirty() || status !== 'saved') {
        throw new Error(error || 'Finish saving board changes before transferring this Quick Note.');
      }
      if (!boardAllowed(target) || !target.epoch || interactionTokens.size > 0) {
        throw new Error('Board access changed before the Quick Note could be transferred.');
      }

      const mutationId = `${target.epoch}:${crypto.randomUUID()}`;
      flight = {
        root: key,
        kind: 'quick-note-transfer',
        captured: { [key]: clone(target.desired) },
        accessGenerations: { [key]: target.accessGeneration || 0 },
        quickNoteSourceId: sourceNoteId,
        body: {
          sourceRevision,
          targetBoardId: target.stableId,
          baseRevision: target.revision,
          mutationId,
          x,
          y,
          section
        }
      };
      status = 'saving';
      error = '';
      update();
      await store.flush();
      if (past.some((entry: any) => entry.mutationId === mutationId)) return true;
      throw new Error(error || 'The Quick Note transfer is saved for recovery and will retry with the same request ID.');
    } finally {
      historyBusy = false;
      if (flight || dirty()) schedule();
      else drainRemote();
      emit();
    }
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
    get storageWriteWarning() { return storageWriteWarning; },
    get recoveryArchiveError() { return recoveryArchiveError; },
    get recoveryArchiveRevision() { return recoveryArchiveRevision; },
    get recoveryRuntimeId() { return recoveryRuntimeId; },
    listRecoveryArchives() { return listRecoveryArchives(actor); },
    get protocolBlocked() { return protocolBlocked; },
    get canReloadApp() {
      return storageReadable && !storageWriteWarning && !running && !historyBusy
        && interactionTokens.size === 0 && !recovering;
    },
    get contentLocked() { return conversionPending() || historyActionBusy || flight?.kind === 'undo' || flight?.kind === 'redo'; },
    get hasPending() { return Boolean(interactionTokens.size || flight || running || historyBusy || recovering || dirty()); },
    get changeVersion() { return version; },
    get historyActionVersion() { return historyActionVersion; },
    get labelCatalogVersion() { return labelCatalogVersion; },
    get canApplyPositionChanges() {
      return Boolean(active && actor && status !== 'conflict' && status !== 'error' && !flight && !running && !historyBusy
        && !recovering && !recoveryInvalid && storageReadable && !storageWriteWarning && !protocolBlocked
        && interactionTokens.size === 0);
    },
    get canApplyOptimisticPositionChanges() {
      return Boolean(active && actor && status !== 'conflict' && status !== 'error'
        && (!flight ? !running : flight.kind === 'edit' && flight.cloneManifestPending !== true
          && !flight.body?.operations?.some((operation: any) => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERT_TYPE_OPERATION].includes(operation.type)))
        && !recovering && !recoveryInvalid && storageReadable && !storageWriteWarning && !protocolBlocked
        && !historyBusy && !historyActionBusy && !preparingConversion && interactionTokens.size === 0);
    },
    get canRetryPending() {
      return Boolean(active && actor && flight && !recoveryInvalid && storageReadable && !recovering && !protocolBlocked
        && !running && !historyBusy && interactionTokens.size === 0
        && (status === 'conflict' || status === 'error') && !getPendingAccess(flight).accessDenied);
    },
    get retryBlockedMessage() {
      if (!active || !flight || (status !== 'conflict' && status !== 'error') || !getPendingAccess(flight).accessDenied) return '';
      return 'Board access changed. Restore edit access before you retry. Your pending edits are kept for recovery.';
    },
    get quickNotesVersion() { return quickNotesVersion; },
    capturePositionFollowup,
    savePositionFollowup,
    createAndAssignLinkLabel,
    applyPositionChanges(rootId: string, positions: Array<{id:string,expectedX:number,expectedY:number,x:number,y:number}>, { isCurrent }: any = {}) {
      const currentView = () => {
        try { return typeof isCurrent === 'function' && isCurrent() === true; }
        catch { return false; }
      };
      const key = boardKey(rootId);
      const board = boards.get(key);
      const sent = flight;
      if (!currentView() || !actor || !active || !board || !boardAllowed(board)
          || board.payload?.containerMode === 'column' || recoveryInvalid || !storageReadable
          || storageWriteWarning || recovering || protocolBlocked || status === 'conflict' || status === 'error'
          || historyBusy || historyActionBusy || preparingConversion || interactionTokens.size > 0
          || (sent ? sent.kind !== 'edit' || sent.cloneManifestPending === true
            || sent.body?.operations?.some((operation: any) => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERT_TYPE_OPERATION].includes(operation.type))
            : false) || (running && !sent)) {
        return { accepted: false, items: null, deferred: false };
      }
      const applied = applyPositionList(board.desired, positions, board.stableId);
      if (!applied || !currentView()) return { accepted: false, items: null, deferred: false };

      let deferred = false;
      let stagedMarker;
      if (sent && key === sent.root && deferredPositionSourceIsEligible(sent, board, key)) {
        const sourceCaptured = sent.captured?.[key];
        const existing = sent.deferredPositionFollowup;
        stagedMarker = existing ? clone(existing) : undefined;
        const priorProjection = existing && !existing.sealed
          ? applyPositionList(sourceCaptured, existing.positions, board.stableId)
          : null;
        const canAggregate = existing
          ? !existing.sealed && priorProjection && sameItems(board.desired, priorProjection.items)
          : sourceCaptured && sameItems(board.desired, sourceCaptured);
        if (existing && !canAggregate) stagedMarker.sealed = true;
        if (canAggregate) {
          const originalById = new Map<any, any>(sourceCaptured.map((item: any) => [item.id, item]));
          const markerById = new Map<any, any>((existing?.positions || []).map((position: any) => [position.id, { ...position }]));
          let markerValid = true;
          for (const position of positions) {
            const original = originalById.get(position.id);
            const current = board.desired.find((item: any) => item.id === position.id);
            if (!original || !current || current.x !== position.expectedX || current.y !== position.expectedY) {
              markerValid = false;
              break;
            }
            const expected = markerById.get(position.id);
            if (!expected && (original.x !== position.expectedX || original.y !== position.expectedY)) {
              markerValid = false;
              break;
            }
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
          const markerPositions = [...markerById.values()];
          if (markerValid && markerPositions.length <= MAX_OPERATIONS) {
            if (markerPositions.length) {
              stagedMarker = {
                rootBoardId: board.stableId,
                sourceMutationId: sent.body.mutationId,
                sealed: false,
                positions: markerPositions
              };
              deferred = true;
            } else {
              stagedMarker = undefined;
            }
          } else if (existing) stagedMarker.sealed = true;
        }
      }

      if (!currentView()) return { accepted: false, items: null, deferred: false };
      if (sent && key === sent.root && stagedMarker !== undefined) sent.deferredPositionFollowup = stagedMarker;
      else if (sent && key === sent.root && sent.deferredPositionFollowup && deferredPositionSourceIsEligible(sent, board, key)) {
        delete sent.deferredPositionFollowup;
      }
      board.desired = applied.items;
      board.cloneSources = pruneBoardCloneSources(board.cloneSources, board.desired, board.baseline);
      board.commentCloneSources = pruneCommentCloneSources(board.commentCloneSources, board.desired, board.baseline);
      board.mentionCloneSources = pruneMentionCloneSources(board.mentionCloneSources, board.desired, board.baseline);
      board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
      board.taskAssignmentCloneSources = pruneTaskAssignmentCloneSources(board.taskAssignmentCloneSources, board.desired, board.baseline);
      board.todoSharedCloneSources = pruneTodoSharedCloneSources(board.todoSharedCloneSources, board.desired, board.baseline);
      refreshDirty(key, board);
      if (status !== 'conflict') status = dirty() || flight ? 'saving' : 'saved';
      update();
      schedule();
      return { accepted: true, items: clone(board.desired), deferred };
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
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !boardAllowed(board)) throw new Error('The destination board cannot accept copied boards.');
      const ownerUserId = board.payload?.ownerUserId;
      if (typeof ownerUserId !== 'string') throw new Error('The destination board owner is unavailable. Reload the board before copying.');
      const records = Array.isArray(entries)
        ? entries.map(entry => [entry?.itemId, entry?.source || {
          boardId: entry?.boardId, namespace: entry?.namespace, ownerUserId: entry?.ownerUserId
        }])
        : entries && typeof entries === 'object' && !Array.isArray(entries) ? Object.entries<any>(entries) : null;
      if (!records?.length) throw new Error('The copied board source list is empty or invalid.');
      const next = Object.assign(Object.create(null), board.cloneSources);
      for (const [itemId, source] of records) {
        if (!isValidCloneEntityId(itemId) || !isValidBoardCloneSource(source, ownerUserId)) {
          throw new Error('The copied board source information is invalid or belongs to another account.');
        }
        if (next[itemId] && !sameBoardCloneSource(next[itemId], source)) {
          throw new Error('This copied board ID already has different source information.');
        }
        next[itemId] = clone(source);
      }
      const changed = Object.entries<any>(next).some(([itemId, source]) =>
        !sameBoardCloneSource(board.cloneSources?.[itemId], source))
        || Object.keys(board.cloneSources || {}).some(itemId => !Object.hasOwn(next, itemId));
      board.cloneSources = next;
      if (changed && flight?.cloneManifestPending && Object.hasOwn(flight.captured || {}, key)) {
        flight = null;
        if (status !== 'conflict') { status = dirty() ? 'saving' : 'saved'; error = ''; }
      }
      update();
      if (dirty()) schedule();
      return records.length;
    },
    getBoardCloneSource(id: any, itemId: any) {
      const source = boards.get(boardKey(id))?.cloneSources?.[itemId];
      return source ? clone(source) : null;
    },
    registerCommentCloneSources(id: any, entries: any) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !boardAllowed(board)) throw new Error('The destination board cannot accept copied comments.');
      const ownerUserId = board.payload?.ownerUserId;
      if (typeof ownerUserId !== 'string') throw new Error('The destination board owner is unavailable. Reload the board before copying comments.');
      const records = Array.isArray(entries)
        ? entries.map(entry => [entry?.itemId, entry?.source])
        : entries && typeof entries === 'object' && !Array.isArray(entries) ? Object.entries<any>(entries) : null;
      if (!records?.length) throw new Error('The copied comment source list is empty or invalid.');
      const next = Object.assign(Object.create(null), board.commentCloneSources || {});
      for (const [threadId, source] of records) {
        if (!isValidCloneEntityId(threadId) || !isValidCommentCloneSource(source, ownerUserId)) {
          throw new Error('The copied comment source information is invalid or belongs to another account.');
        }
        if (next[threadId] && !sameCommentCloneSource(next[threadId], source)) {
          throw new Error('This copied comment ID already has different source information.');
        }
        next[threadId] = clone(source);
      }
      const changed = Object.entries<any>(next).some(([threadId, source]) =>
        !sameCommentCloneSource(board.commentCloneSources?.[threadId], source))
        || Object.keys(board.commentCloneSources || {}).some(threadId => !Object.hasOwn(next, threadId));
      board.commentCloneSources = next;
      if (changed && flight?.cloneManifestPending && Object.hasOwn(flight.captured || {}, key)) {
        flight = null;
        if (status !== 'conflict') { status = dirty() ? 'saving' : 'saved'; error = ''; }
      }
      update();
      if (dirty()) schedule();
      return records.length;
    },
    getCommentCloneSource(id: any, threadId: any) {
      const source = boards.get(boardKey(id))?.commentCloneSources?.[threadId];
      return source ? clone(source) : null;
    },
    registerTaskAssignmentCloneSources(id: any, entries: any) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !boardAllowed(board)) throw new Error('The destination board cannot accept copied task assignments.');
      const ownerUserId = board.payload?.ownerUserId;
      if (typeof ownerUserId !== 'string') throw new Error('The destination board owner is unavailable. Reload the board before copying tasks.');
      const records = Array.isArray(entries)
        ? entries.map(entry => [entry?.itemId, entry?.source])
        : entries && typeof entries === 'object' && !Array.isArray(entries) ? Object.entries<any>(entries) : null;
      if (!records?.length) throw new Error('The copied task assignment source list is empty or invalid.');
      const next = Object.assign(Object.create(null), board.taskAssignmentCloneSources || {});
      for (const [itemId, source] of records) {
        if (!isValidCloneEntityId(itemId) || !isValidTaskAssignmentCloneSource(source, ownerUserId)) {
          throw new Error('The copied task assignment source information is invalid or belongs to another account.');
        }
        if (next[itemId] && !sameTaskAssignmentCloneSource(next[itemId], source)) {
          throw new Error('This copied task list already has different assignment source information.');
        }
        next[itemId] = clone(source);
      }
      const changed = Object.entries<any>(next).some(([itemId, source]) =>
        !sameTaskAssignmentCloneSource(board.taskAssignmentCloneSources?.[itemId], source))
        || Object.keys(board.taskAssignmentCloneSources || {}).some(itemId => !Object.hasOwn(next, itemId));
      board.taskAssignmentCloneSources = next;
      if (changed && flight?.cloneManifestPending && Object.hasOwn(flight.captured || {}, key)) {
        flight = null;
        if (status !== 'conflict') { status = dirty() ? 'saving' : 'saved'; error = ''; }
      }
      update();
      if (dirty()) schedule();
      return records.length;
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
      const next = Object.assign(Object.create(null), board.todoSharedCloneSources || {});
      for (const entry of entries) {
        const source = entry?.source;
        if (!isValidCloneEntityId(entry?.itemId) || !isValidTodoSharedCloneSource(source, ownerUserId)) {
          throw new Error('The copied To-do source information is invalid.');
        }
        if (next[entry.itemId] && !sameTodoSharedCloneSource(next[entry.itemId], source)) {
          throw new Error('This copied To-do ID already has different source information.');
        }
        next[entry.itemId] = clone(source);
      }
      const changed = Object.entries<any>(next).some(([itemId, source]) =>
        !sameTodoSharedCloneSource(board.todoSharedCloneSources?.[itemId], source))
        || Object.keys(board.todoSharedCloneSources || {}).some(itemId => !Object.hasOwn(next, itemId));
      board.todoSharedCloneSources = next;
      if (changed && flight?.cloneManifestPending && Object.hasOwn(flight.captured || {}, key)) {
        flight = null;
        if (status !== 'conflict') { status = dirty() ? 'saving' : 'saved'; error = ''; }
      }
      update();
      if (dirty()) schedule();
      return entries.length;
    },
    registerMentionCloneSources(id: any, entries: any) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !boardAllowed(board)) throw new Error('The destination board cannot accept copied mentions.');
      const ownerUserId = board.payload?.ownerUserId;
      if (typeof ownerUserId !== 'string') throw new Error('The destination board owner is unavailable. Reload the board before copying.');
      const records = Array.isArray(entries)
        ? entries.map(entry => [entry?.itemId, entry?.source])
        : entries && typeof entries === 'object' && !Array.isArray(entries) ? Object.entries<any>(entries) : null;
      if (!records?.length) throw new Error('The copied mention source list is empty or invalid.');
      const next = Object.assign(Object.create(null), board.mentionCloneSources || {});
      for (const [itemId, source] of records) {
        if (!isValidCloneEntityId(itemId) || !isValidMentionCloneSource(source, ownerUserId)) {
          throw new Error('The copied mention source information is invalid or belongs to another account.');
        }
        if (next[itemId] && !sameMentionCloneSource(next[itemId], source)) {
          throw new Error('This copied item ID already has different mention source information.');
        }
        next[itemId] = clone(source);
      }
      board.mentionCloneSources = next;
      if (flight?.cloneManifestPending && Object.hasOwn(flight.captured || {}, key)) {
        flight = null;
        if (status !== 'conflict') { status = dirty() ? 'saving' : 'saved'; error = ''; }
      }
      update();
      if (dirty()) schedule();
      return records.length;
    },
    getMentionCloneSource(id: any, itemId: any) {
      const source = boards.get(boardKey(id))?.mentionCloneSources?.[itemId];
      return source ? clone(source) : null;
    },
    registerLabelCloneSources(id: any, entries: any) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !boardAllowed(board)) throw new Error('The destination board cannot accept copied item labels.');
      const ownerUserId = board.payload?.ownerUserId;
      if (typeof ownerUserId !== 'string') throw new Error('The destination board owner is unavailable. Reload the board before copying labels.');
      const records = Array.isArray(entries)
        ? entries.map(entry => [entry?.itemId, entry?.source])
        : entries && typeof entries === 'object' && !Array.isArray(entries) ? Object.entries<any>(entries) : null;
      if (!records?.length) throw new Error('The copied item label source list is empty or invalid.');
      const next = Object.assign(Object.create(null), board.labelCloneSources || {});
      for (const [itemId, source] of records) {
      if (!isValidCloneEntityId(itemId) || source?.itemId === itemId
          || !isValidLabelCloneSourceForDestination(source, ownerUserId)) {
          throw new Error('The copied item label source information is invalid.');
        }
        if (next[itemId] && !sameLabelCloneSource(next[itemId], source)) {
          throw new Error('This copied item ID already has different label source information.');
        }
        next[itemId] = clone(source);
      }
      const changed = Object.entries<any>(next).some(([itemId, source]) =>
        !sameLabelCloneSource(board.labelCloneSources?.[itemId], source))
        || Object.keys(board.labelCloneSources || {}).some(itemId => !Object.hasOwn(next, itemId));
      board.labelCloneSources = next;
      if (changed && flight?.cloneManifestPending && Object.hasOwn(flight.captured || {}, key)) {
        flight = null;
        if (status !== 'conflict') { status = dirty() ? 'saving' : 'saved'; error = ''; }
      }
      update();
      if (dirty()) schedule();
      return records.length;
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
      if (!actor || !active || recoveryInvalid || !storageReadable || recovering || protocolBlocked
          || interactionTokens.size > 0 || historyBusy) {
        throw new Error('This change is unavailable while board recovery or editing is active.');
      }
      if (status === 'conflict') throw new Error(error || 'Resolve the current board conflict before syncing notes.');
      const key = boardKey(id);
      const initialActor = actor;
      const initialBoard = boards.get(key);
      const initialStableId = initialBoard?.stableId;
      const initialRequestId = initialBoard?.requestId;
      const initialAccessGeneration = initialBoard?.accessGeneration || 0;
      const isCurrent = typeof options.isCurrent === 'function' ? options.isCurrent : () => true;
      const validPlacement = (placement: any) => placement && isValidCloneEntityId(placement.itemId)
        && (placement.containerId == null || isValidCloneEntityId(placement.containerId));
      if (!initialBoard || !boardAllowed(initialBoard) || !validPlacement(source) || !validPlacement(target)
          || source.itemId === target.itemId
          || typeof initialBoard.payload?.ownerUserId !== 'string' || !isCurrent()) {
        throw new Error('The notes are not available to sync on this board.');
      }
      if (!initialBoard.epoch) throw new Error('Board revision information is unavailable. Reload the board before syncing notes.');
      historyBusy = true;
      update();
      try {
        await store.flush();
        const board = boards.get(key);
        if (!active || actor !== initialActor || !isCurrent()
            || board !== initialBoard || !board || board.stableId !== initialStableId
            || board.requestId !== initialRequestId || (board.accessGeneration || 0) !== initialAccessGeneration) {
          throw new Error('The board changed while preparing the synced copy. Retry from the current board.');
        }
        if (flight || dirty() || status !== 'saved' || interactionTokens.size > 0) {
          throw new Error(error || 'Finish saving board changes before syncing these notes.');
        }
        if (!boardAllowed(board) || board.payload?.ownerUserId !== initialBoard.payload?.ownerUserId) {
          throw new Error('The board is no longer available to sync these notes.');
        }
        const sourcePlacement = findNotePlacement(board.desired, source.itemId);
        const targetPlacement = findNotePlacement(board.desired, target.itemId);
        if (!sourcePlacement || !targetPlacement
            || sourcePlacement.containerId !== (source.containerId || null)
            || targetPlacement.containerId !== (target.containerId || null)
            || sourcePlacement.item.data?.syncedNote?.groupId !== options.expectedSourceData?.syncedNote?.groupId
            || !equal(sourcePlacement.item.data, options.expectedSourceData)
            || !equal(targetPlacement.item.data, options.expectedTargetData)
            || targetPlacement.item.data?.syncedNote) {
          throw new Error('A note changed while the sync prompt was open. The copy remains independent.');
        }
        if (sourcePlacement.item.type !== targetPlacement.item.type) {
          throw new Error('Synced copies must have the same note or document type.');
        }
        const groupRevision = sourcePlacement.item.data?.syncedNote?.revision;
        if (sourcePlacement.item.data?.syncedNote && (!Number.isSafeInteger(groupRevision) || groupRevision < 1)) {
          throw new Error('The source note has invalid sync data. Reload the board and retry.');
        }
        const mutationId = `${board.epoch}:${crypto.randomUUID()}`;
        flight = {
          root: key,
          kind: 'edit',
          captured: { [key]: clone(board.desired) },
          accessGenerations: Object.fromEntries([...boards].map(([alias, value]) => [alias, value.accessGeneration || 0])),
          body: {
            mutationId,
            baseRevision: board.revision,
            boardRevisions: { [board.stableId]: board.revision },
            operations: [{
              type: 'note.sync',
              source: {
                boardId: board.requestId || board.stableId,
                itemId: source.itemId,
                ...(sourcePlacement.containerId ? { containerId: sourcePlacement.containerId } : {})
              },
              target: {
                boardId: board.requestId || board.stableId,
                itemId: target.itemId,
                ...(targetPlacement.containerId ? { containerId: targetPlacement.containerId } : {})
              },
              ...(Number.isSafeInteger(groupRevision) ? { expectedGroupRevision: groupRevision } : {})
            }]
          }
        };
        status = 'saving';
        error = '';
        update();
        await store.flush();
        if (past.some((entry: any) => entry.mutationId === mutationId)) return true;
        throw new Error(error || 'The sync request is saved for recovery and will retry with the same request ID.');
      } finally {
        historyBusy = false;
        if (flight || dirty()) schedule();
        else drainRemote();
        emit();
      }
    },
    runCommentCommand(id: any, command: any, options: any) {
      if (!isCommentOperationType(command?.type)) return Promise.reject(new Error('Invalid comment command.'));
      return runItemCommand(id, command, options);
    },
    runTodoTaskDeleteCommand(id: any, command: any, options: any) {
      return runTodoTaskDeleteCommand(id, { ...command, ...options });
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
      if (!isCurrent()) throw new Error('The trash view changed before restore started.');
      if (!actor || !active || recoveryInvalid || !storageReadable || recovering || interactionTokens.size > 0 || historyBusy) {
        throw new Error('Trash restore is unavailable while board recovery or editing is active.');
      }
      if (status === 'conflict') throw new Error(error || 'Resolve the current board conflict before restoring an item.');
      if (typeof trashItemId !== 'string' || !trashItemId) throw new Error('The trash item ID is invalid.');
      const key = boardKey(id);
      const rootBoard = boards.get(key);
      const requestedDestination = options?.destination || null;
      const destinationKey = requestedDestination ? boardKey(requestedDestination.key) : key;
      const destinationBoard = boards.get(destinationKey);
      const initialActor = actor;
      const initialStableId = rootBoard?.stableId;
      if (!rootBoard || !boardAllowed(rootBoard)) throw new Error('This board cannot restore items from trash.');
      if (!rootBoard.epoch) throw new Error('Board revision information is unavailable. Reload the board before restoring an item.');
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
        if (!['canvas', 'unsorted'].includes(requestedDestination.section)
            || !Number.isFinite(requestedDestination.x) || !Number.isFinite(requestedDestination.y)
            || (requestedDestination.containerId !== undefined
              && (typeof requestedDestination.containerId !== 'string' || !requestedDestination.containerId))
            || (requestedDestination.position !== undefined
              && (!Number.isSafeInteger(requestedDestination.position) || requestedDestination.position < 0))) {
          throw new Error('The restore destination is invalid.');
        }
      }

      historyBusy = true;
      update();
      try {
        await store.flush();
        if (!isCurrent()) throw new Error('The trash view changed while restore was waiting.');
        if (!active || actor !== initialActor || boards.get(key) !== rootBoard || rootBoard.stableId !== initialStableId
            || (requestedDestination && boards.get(destinationKey) !== destinationBoard)) {
          throw new Error('The board changed while trash restore was waiting. Reload the trash list.');
        }
        if (flight || dirty() || status !== 'saved') {
          throw new Error(error || 'Finish saving board changes before restoring an item.');
        }
        if (!boardAllowed(rootBoard)) throw new Error('This board can no longer restore items from trash.');
        if (!rootBoard.epoch) throw new Error('Board revision information is unavailable. Reload the board before restoring an item.');
        if (requestedDestination && (!boardAllowed(destinationBoard)
            || destinationBoard.stableId !== requestedDestination.boardId
            || destinationBoard.shared !== (requestedDestination.namespace === 'shared')
            || typeof rootBoard.payload?.ownerUserId !== 'string'
            || destinationBoard.payload?.ownerUserId !== rootBoard.payload.ownerUserId)) {
          throw new Error('The restore destination is no longer available.');
        }
        if (!isCurrent()) throw new Error('The trash view changed before restore started.');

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

        flight = {
          root: key,
          kind: 'edit',
          captured,
          accessGenerations: Object.fromEntries([...boards].map(([alias, board]) => [alias, board.accessGeneration || 0])),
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
      const projected = projectSharedPayload(board, payload, { refreshEqual: true });
      payload = projected.payload;
      if (projected.projection) board.payload.referenceAccessProjection = projected.projection;
      const historyPruned = pruneHistoryAtFloor(payload);
      const mergedMetadata = mergeBoardReferenceMetadata(board.payload, payload);
      board.payload = { ...board.payload, childCounts: mergedMetadata.childCounts, childRevisions: mergedMetadata.childRevisions };
      if (payload?.accessRole !== undefined || payload?.readOnly !== undefined || payload?.trashed !== undefined) {
        markAccess(id, payload.accessRole, payload);
      }
      if (board.shared && payload.revision === board.revision) {
        store.applyReferenceAccessProjection(key, payload);
        return;
      }
      const needsFlush: any = interactionTokens.size > 0 || flight || running || dirty() || historyBusy || recovering || status === 'conflict';
      if (!Number.isSafeInteger(payload?.revision) || payload.revision <= board.revision) {
        if (flight && needsFlush && status !== 'conflict') await store.flush();
        if (historyPruned) update();
        return;
      }
      if (!board.remotePayload || payload.revision > board.remotePayload.revision) board.remotePayload = clone(payload);
      update();
      if (needsFlush) {
        if (status !== 'conflict') await store.flush();
        if (interactionTokens.size > 0 || flight || running || dirty() || historyBusy || recovering || status === 'conflict') return;
      }
      drainRemote();
    },
    registerBoard(id: any, payload: any) {
      const routeKey = boardKey(id);
      const shared = routeKey.startsWith('shared:');
      const stableId = payload.sharedBoardId || payload.boardId || id;
      const key = shared ? `shared:${stableId}` : stableId;
      const requestId = stableId;
      const existing = boards.get(key);
      if (existing) {
        const projected = projectSharedPayload(existing, payload);
        payload = projected.payload;
        if (projected.projection) existing.payload.referenceAccessProjection = projected.projection;
      }
      else if (shared) payload = { ...payload, referenceAccessProjection: createBoardReferenceAccessProjection(payload) };
      const historyPruned = pruneHistoryAtFloor(payload);
      if (existing && (payload.accessRole !== undefined || payload.readOnly !== undefined || payload.trashed !== undefined)) {
        markAccess(key, payload.accessRole, payload);
      }
      if (existing && payload.revision < existing.revision) {
        if (historyPruned) update();
        return existing.desired;
      }
      const pending: any = existing && (interactionTokens.size > 0 || flight || running || historyBusy || recovering || dirtyBoardIds.has(key));
      if (!pending) {
        const board = {
          baseline: clone(payload.items || []), desired: clone(payload.items || []), revision: payload.revision,
          stableId, requestId, shared, accessRole: payload.accessRole ?? (shared ? null : 'owner'), epoch: payload.operationEpoch,
          payload: shared ? { ...payload, referenceAccessProjection: createBoardReferenceAccessProjection(payload) } : payload,
          cloneSources: pruneBoardCloneSources(existing?.cloneSources, payload.items || [], payload.items || []),
          commentCloneSources: pruneCommentCloneSources(existing?.commentCloneSources, payload.items || [], payload.items || []),
          mentionCloneSources: pruneMentionCloneSources(existing?.mentionCloneSources, payload.items || [], payload.items || []),
          labelCloneSources: pruneLabelCloneSources(existing?.labelCloneSources, payload.items || [], payload.items || []),
          taskAssignmentCloneSources: pruneTaskAssignmentCloneSources(existing?.taskAssignmentCloneSources, payload.items || [], payload.items || []),
          todoSharedCloneSources: pruneTodoSharedCloneSources(existing?.todoSharedCloneSources, payload.items || [], payload.items || [])
        };
        boards.set(key, board);
        refreshDirty(key, board);
      }
      else if (payload.revision > existing.revision && (!existing.remotePayload || payload.revision > existing.remotePayload.revision)) existing.remotePayload = clone(payload);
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
      board.payload = { ...board.payload, items: payloadItems, childCounts: metadata.childCounts, childRevisions: metadata.childRevisions };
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
        board.remotePayload = projectedPayload;
      }
      update();
      if (!dirty() && !flight && !running) drainRemote();
      return true;
    },
    observeBoard(id: any, items: any) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !actor) return;
      if (!boardAllowed(board) || store.contentLocked) return;
      if (sameItems(board.desired, items)) return;
      if (flight?.root === key && flight.deferredPositionFollowup) {
        flight.deferredPositionFollowup.sealed = true;
      }
      board.desired = clone(items);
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
      running = (async () => {
        while (active && !recovering && interactionTokens.size === 0 && status !== 'conflict') {
          flight ||= makeFlight();
          if (!flight) {
            status = 'saved'; update(); break;
          }
          status = 'saving'; update();
          const sent = flight;
          try {
            if (sent.cloneManifestPending) {
              const complete = await completeCloneManifest(sent);
              if (!complete) {
                if (active && interactionTokens.size === 0 && status !== 'conflict') continue;
                break;
              }
            }
            if (flight !== sent) {
              if (active && interactionTokens.size === 0 && status !== 'conflict') continue;
              break;
            }
            const requestId = boards.get(sent.root)?.requestId || sent.root;
            const { requestBoard, operations, affectedEntries, allowCrossNamespace, rootOwnerId, accessDenied } = getPendingAccess(sent);
            const isQuickNoteTransfer = sent.kind === 'quick-note-transfer';
            if (accessDenied) throw Object.assign(new Error('Board access changed. Your pending edits are kept for recovery.'), { status: 403 });
            const requiresDurableRequest = isQuickNoteTransfer || sent.cloneManifestPending === true
              || Boolean(sent.positionFollowup)
              || Boolean(sent.deferredPositionFollowup) || sent.durablePositionOnly === true
              || sent.durableRequest === 'todo-task-delete'
              || operations.some(requiresDurableOperationStorage);
            const canSend = async () => {
              await waitForRecoveryArchive();
              if (!active || flight !== sent || status !== 'saving' || interactionTokens.size > 0) return false;
              if (requiresDurableRequest && storageWriteWarning) {
                throw Object.assign(new Error('Browser storage is full. Free space, then retry this change.'), {
                  status: 409,
                  code: 'ITEM_COMMAND_RECOVERY_STORAGE_BLOCKED'
                });
              }
              const accessIsCurrent = affectedEntries.every((entry) => {
                if (!entry) return false;
                const [key, board] = entry;
                if (sent.accessGenerations?.[key] !== undefined
                    && sent.accessGenerations[key] !== (board.accessGeneration || 0)) return false;
                if (allowCrossNamespace && board.payload?.ownerUserId !== rootOwnerId) return false;
                return sent.kind !== 'edit' && board !== requestBoard
                  ? ['owner', 'editor'].includes(boardRole(board)) : boardAllowed(board);
              });
              if (!accessIsCurrent) {
                throw Object.assign(new Error('Board access changed while preparing this save. Your changes are kept for recovery.'), { status: 403 });
              }
              if (isQuickNoteTransfer && (requestBoard !== boards.get(sent.root)
                  || typeof sent.quickNoteSourceId !== 'string'
                  || !/^[0-9A-Za-z_-]{1,128}$/.test(sent.quickNoteSourceId)
                  || !Number.isSafeInteger(sent.body.sourceRevision) || sent.body.sourceRevision < 1
                  || sent.body.targetBoardId !== requestBoard?.stableId
                  || !Number.isSafeInteger(sent.body.baseRevision) || sent.body.baseRevision < 0
                  || !sent.body.mutationId.startsWith(`${requestBoard?.epoch}:`)
                  || sent.body.mutationId.length <= String(requestBoard?.epoch || '').length + 1)) {
                throw Object.assign(new Error('The board changed before the Quick Note transfer could be sent. Retry from the current board.'), { status: 409 });
              }
              return true;
            };
            const result = await operationTransport.post(
              isQuickNoteTransfer
                ? quickNoteTransferPath(sent.quickNoteSourceId)
                : boardOperationsPath(Boolean(requestBoard?.shared), requestId),
              sent.body, canSend
            );
            if (!result) { rescheduleAfterFlight = true; break; }
            accept(result, sent);
            update();
          } catch (cause: any) {
            if (cause.status === 401) onUnauthorized?.();
            if (cause.code === 'ITEM_COMMAND_RECOVERY_STORAGE_BLOCKED') {
              status = 'conflict';
              error = cause.message;
              update();
              break;
            }
            if (cause.code === BOARD_OPERATION_PROTOCOL_MISMATCH) {
              protocolBlocked = true;
              status = 'conflict';
              error = cause.message || 'The app and server versions do not match. Your changes are kept for recovery.';
              update();
              break;
            }
            const retryable = !cause.status || cause.status >= 500;
            status = retryable ? 'error' : 'conflict';
            error = cause.message || 'The board could not be saved.';
            update();
            if (retryable && active) timer = setTimeout(() => store.flush(), 2000);
            break;
          }
        }
      })().catch(cause => { status = 'conflict'; error = cause.message; update(); })
        .finally(() => {
          running = null;
          if (!flight && status === 'saving') status = dirty() ? 'saving' : 'saved';
          drainRemote();
          emit();
          if (rescheduleAfterFlight && active && status !== 'conflict' && interactionTokens.size === 0 && (flight || dirty())) schedule();
        });
      return running;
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
        : JSON.stringify({
          version: RECOVERY_VERSION, protocolVersion: BOARD_OPERATION_PROTOCOL_VERSION, protocolBlocked,
          boards: [...boards], flight, status, error, past, future
        }, null, 2);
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
        error = 'Browser storage is unavailable. Recovery data could not be checked safely, so it was not changed.';
        status = 'conflict';
        update();
        return;
      }
      if (legacyRecoveryRecords.length > 0) {
        const legacyRecord = legacyRecoveryRecords[0];
        try {
          if (sessionStorage.getItem(legacyRecord.key) !== legacyRecord.raw) {
            error = `Legacy recovery data v${legacyRecord.version} changed in browser storage. Reload before discarding it.`;
            status = 'conflict';
            update();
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
          error = 'Browser storage is unavailable. Legacy recovery data could not be cleared.';
          status = 'conflict';
          update();
        }
        return;
      }
      if (protocolBlocked) {
        if (!storageReadable) {
          error = 'Browser storage is unavailable. These saved changes cannot be discarded or reloaded safely.';
          status = 'conflict';
          update();
          return;
        }
        recovering = true;
        const wasActive = active;
        clearTimeout(timer);
        if (!recoveryInvalid) persist(true);
        if (!recoveryInvalid && storageWriteWarning) {
          recovering = false;
          error = 'Local recovery is not durable. Keep this tab open; it cannot be cleared or reloaded safely.';
          status = 'conflict';
          update();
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
          error = 'Browser storage is unavailable. These saved changes could not be cleared.';
          status = 'conflict';
          update();
        } finally { recovering = false; }
        return;
      }
      if (recoveryInvalid || !storageReadable) {
        try {
          if (sessionStorage.getItem(storageKey) !== invalidRecoveryRaw) {
            error = 'Recovery data changed in browser storage. Reload before discarding it.';
            status = 'conflict';
            update();
            return;
          }
          sessionStorage.removeItem(storageKey);
          window.location.reload();
        } catch {
          error = 'Browser storage is unavailable. It could not be cleared.';
          status = 'conflict';
          update();
        }
        return;
      }
      recovering = true;
      clearTimeout(timer);
      if (running) await running;
      try {
        const recoveryVersion = version;
        // Read every affected board before discarding the unresolved mutation.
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
        if (version !== recoveryVersion) throw new Error('New local changes were made during reload. Download your work before reloading again.');
        flight = null; past.length = 0; future.length = 0; boards.clear(); dirtyBoardIds.clear();
        for (const [id, payload] of payloads) {
          const shared = id.startsWith('shared:');
          const stableId = payload.sharedBoardId || payload.boardId || id;
          const key = shared ? `shared:${stableId}` : stableId;
          const board = {
            baseline: clone(payload.items), desired: clone(payload.items), revision: payload.revision,
            stableId, requestId: stableId, shared, accessRole: payload.accessRole ?? (shared ? null : 'owner'), epoch: payload.operationEpoch, payload,
            cloneSources: {}, commentCloneSources: {}, labelCloneSources: {}, mentionCloneSources: {}, taskAssignmentCloneSources: {}, todoSharedCloneSources: {}, syncedNoteCopies: {}
          };
          boards.set(key, board);
          refreshDirty(key, board);
        }
        status = 'saved'; error = ''; update();
      } catch (cause: any) { status = 'conflict'; error = cause.message; update(); }
      finally { recovering = false; }
    },
    start() {
      if (!startupHistoryResetActors.has(actor)) {
        startupHistoryResetActors.add(actor);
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
      if (hasUnresolvedRecovery()) persist(true);
      active = true;
      if (protocolBlocked) recheckBlockedProtocol();
      else if (flight || dirty()) schedule();
    },
    stop() { active = false; protocolCheckGeneration += 1; clearTimeout(timer); persist(true); },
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
    window.addEventListener('beforeunload', coordinator.beforeUnload);
    return () => { coordinator.stop(); window.removeEventListener('beforeunload', coordinator.beforeUnload); };
  }, [coordinator]);
  return coordinator;
}
