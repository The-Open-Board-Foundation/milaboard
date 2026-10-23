import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { api } from '../lib/api.js';
import { compactHistory, parseRecoveryEnvelope, pruneHistoryForFloors, RECOVERY_VERSION } from '../features/boards/recovery.js';
import { createOperationTransport } from '../features/boards/operationTransport.js';
import { BOARD_OPERATION_PROTOCOL_MISMATCH, BOARD_OPERATION_PROTOCOL_VERSION } from '../../shared/config/boardProtocol.js';
import {
  collectBoardCardIds, isValidBoardCloneSource, isValidCloneEntityId,
  pruneBoardCloneSources, sameBoardCloneSource
} from '../features/boards/cloneIntents.js';
import { MAX_BOARD_ITEMS, MAX_BOARD_REQUEST_BYTES, MAX_OPERATIONS } from '../../shared/domain/limits.js';
import { isValidMutationUndoGroup } from '../../shared/domain/undoGroup.js';
import { hasValidItemSection, itemSection } from '../../shared/domain/itemSections.js';
import { isItemTranslateOperation, translateItemPosition } from '../../shared/domain/itemTranslation.js';
import { isCommentOperationType } from '../../shared/domain/commentOperations.js';
import {
  applyAuthoritativeCommentCreators,
  applyAuthoritativeCommentMessages,
  collectAuthoritativeCommentCreators,
  collectAuthoritativeCommentMessages
} from '../features/comments/commentMessages.js';
import {
  collectNonemptyCommentIds, findCommentThread, isValidCommentCloneSource, pruneCommentCloneSources,
  sameCommentCloneSource
} from '../features/comments/commentCloneIntents.js';
import {
  collectLabeledLinkIds, findLink, isValidLabelCloneSource, pruneLabelCloneSources, sameLabelCloneSource
} from '../features/labels/labelCloneIntents.js';
import { validateCommentCloneOperation } from '../../shared/domain/commentClone.js';
import { validateLabelCloneOperation } from '../../shared/domain/labelClone.js';
import { validateTrashRestoreOperation } from '../../shared/domain/trashRestore.js';

import { COLUMN_CONVERSION_OPERATION } from '../../shared/domain/columnConversion.js';
const NOTE_CONVERSION_OPERATION = 'note.convertType';
import {
  applyBoardReferenceAccessProjection,
  createBoardReferenceAccessProjection,
  mergeBoardReferenceMetadata,
  mergeProjectedBoardReferenceMetadata
} from '../features/boards/boardReferenceMetadata.js';
import { prepareServerItemCommand } from '../features/boards/serverItemCommands.js';

const clone = (value) => structuredClone(value);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const content = ({ id, type, x, y, data, section }) => ({ id, type, x, y, section: itemSection({ section }), data });
const sameItems = (a, b) => equal(a.map(content), b.map(content));
const revision = (item) => item.revision;
const cloneSourceKey = source => `${source.namespace}\u0000${source.boardId}\u0000${source.ownerUserId}`;

// Apply only the fields changed after a request was sent. Server fields that
// the user did not change remain intact. Arrays (including cards) are atomic.
function overlay(base, desired, confirmed) {
  if (equal(base, desired)) return clone(confirmed);
  if (!base || !desired || !confirmed || Array.isArray(desired)
      || typeof desired !== 'object' || typeof confirmed !== 'object') return clone(desired);
  const result = { ...confirmed };
  for (const key of new Set([...Object.keys(base), ...Object.keys(desired)])) {
    if (key === 'revision' || equal(base[key], desired[key])) continue;
    if (!(key in desired)) delete result[key];
    else result[key] = overlay(base[key], desired[key], confirmed[key]);
  }
  return result;
}

function rebaseItems(captured, desired, confirmed) {
  const old = new Map(captured.map(item => [item.id, item]));
  const local = new Map(desired.map(item => [item.id, item]));
  const result = new Map(confirmed.map(item => [item.id, clone(item)]));
  for (const [id, previous] of old) {
    if (!local.has(id)) result.delete(id);
    else if (!equal(content(previous), content(local.get(id)))) {
      if (!result.has(id)) throw new Error('An edited item was deleted. Download your unsaved work.');
      result.set(id, overlay(previous, local.get(id), result.get(id)));
    }
  }
  for (const [id, item] of local) if (!old.has(id)) result.set(id, clone(item));
  const oldOrder = captured.map(item => item.id).filter(id => local.has(id));
  const newOrder = desired.map(item => item.id).filter(id => old.has(id));
  const order = equal(oldOrder, newOrder) ? confirmed.map(item => item.id) : desired.map(item => item.id);
  return [...new Set([...order, ...desired.map(item => item.id), ...result.keys()])]
    .filter(id => result.has(id)).map(id => result.get(id));
}

function diffBoard(boardId, board, sharedChangesByGroup = new Map()) {
  const old = new Map(board.baseline.map(item => [item.id, item]));
  const next = new Map(board.desired.map(item => [item.id, item]));
  const operations = [];
  board.desired.forEach((item, position) => {
    const previous = old.get(item.id);
    if (!previous) {
      operations.push({ type: 'item.create', boardId, itemId: item.id, item: {
        ...content(item), data: stripSyncedItemData(item.data)
      }, position });
      return;
    }
    const changes = {};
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
  if (!equal(board.baseline.map(item => item.id), board.desired.map(item => item.id))) operations.push({
    type: 'item.reorder', boardId, itemIds: board.desired.map(item => item.id), expectedBoardRevision: board.revision
  });
  return operations;
}

const NOTE_TYPES = new Set(['note', 'document']);
const SHARED_NOTE_FIELDS = ['content', 'color', 'backgroundColor'];
const hasSyncedNote = item => NOTE_TYPES.has(item?.type) && typeof item.data?.syncedNote?.groupId === 'string'
  && Number.isSafeInteger(item.data.syncedNote.revision) && item.data.syncedNote.revision > 0;

function stripSyncedItemData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return clone(data);
  const copy = clone(data);
  delete copy.syncedNote;
  if (Array.isArray(copy.cards)) copy.cards = copy.cards.map(stripSyncedItem);
  return copy;
}

function stripSyncedItem(item) {
  if (!item || typeof item !== 'object') return item;
  const copy = clone(item);
  if (NOTE_TYPES.has(copy.type) && copy.data) delete copy.data.syncedNote;
  if (Array.isArray(copy.data?.cards)) copy.data.cards = copy.data.cards.map(stripSyncedItem);
  return copy;
}

function localNoteData(data, type) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const copy = { ...data };
  delete copy.syncedNote;
  for (const field of SHARED_NOTE_FIELDS) delete copy[field];
  if (type === 'document') delete copy.title;
  return copy;
}

function notePlacements(items, containerId = null, parentRevision = null, result = []) {
  for (const item of items || []) {
    if (NOTE_TYPES.has(item?.type)) result.push({ item, containerId, parentRevision });
    if (item?.type === 'column') notePlacements(item.data?.cards, item.id, revision(item), result);
  }
  return result;
}

function collectSyncedNoteChanges(changed) {
  const groups = new Map();
  for (const [boardId, board] of changed) {
    const desiredNotes = new Map(notePlacements(board.desired).map(placement => [placement.item.id, placement]));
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
      const changedFields = {};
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

function projectSyncedData(item, sharedChangesByGroup) {
  const copy = clone(item.data || {});
  if (NOTE_TYPES.has(item.type)) {
    const shared = sharedChangesByGroup.get(item.data?.syncedNote?.groupId);
    if (shared) Object.assign(copy, clone(shared));
  }
  if (item.type === 'column' && Array.isArray(copy.cards)) {
    copy.cards = copy.cards.map(card => {
      const projected = clone(card);
      const shared = sharedChangesByGroup.get(card.data?.syncedNote?.groupId);
      if (shared) projected.data = { ...projected.data, ...clone(shared) };
      return projected;
    });
  }
  return copy;
}

function buildSyncedNoteOperations(groups) {
  const byBoard = new Map();
  const sharedChangesByGroup = new Map();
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

function findNotePlacement(items, itemId) {
  for (const item of items || []) {
    if (item?.id === itemId && NOTE_TYPES.has(item.type)) return { item, containerId: null };
    if (item?.type !== 'column') continue;
    const card = (item.data?.cards || []).find(candidate => candidate?.id === itemId && NOTE_TYPES.has(candidate.type));
    if (card) return { item: card, containerId: item.id };
  }
  return null;
}

function pruneSyncedNoteCopies(value, desired, baseline) {
  const next = Object.create(null);
  for (const [itemId, intent] of Object.entries(value || {})) {
    const source = findNotePlacement(desired, intent?.source?.itemId);
    if (findNotePlacement(desired, itemId) && !findNotePlacement(baseline, itemId)
        && source && source.containerId === (intent.source.containerId || null)) next[itemId] = intent;
  }
  return next;
}

function compactMoves(operations, boards) {
  const deletes = new Map(operations.filter(op => op.type === 'item.delete').map(op => [op.itemId, op]));
  const consumed = new Set();
  const moves = new Map();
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
  return operations.filter(op => !consumed.has(op)).map(op => moves.get(op) || op)
    .sort((a, b) => Number(a.type === 'item.reorder') - Number(b.type === 'item.reorder'));
}

function createCoordinator(actor, onUnauthorized) {
  const storageKey = `milaboard.operations.v${RECOVERY_VERSION}:${actor}`;
  let rawSaved = null;
  let storageReadError = '';
  try { rawSaved = actor ? sessionStorage.getItem(storageKey) : null; }
  catch { storageReadError = 'Browser storage is unavailable. Unsaved changes cannot be kept for recovery.'; }
  const parsedSaved = storageReadError
    ? { envelope: null, error: storageReadError }
    : parseRecoveryEnvelope(rawSaved);
  const saved = parsedSaved.envelope;
  const invalidRecoveryRaw = parsedSaved.error ? rawSaved : null;
  let recoveryInvalid = Boolean(parsedSaved.error && rawSaved !== null);
  const storageReadable = !storageReadError;
  let storageWriteWarning = '';
  let protocolBlocked = Boolean(saved?.protocolBlocked);
  const operationTransport = createOperationTransport();
  const boards = new Map(saved?.boards || []);
  for (const board of boards.values()) {
    board.commentCloneSources ||= Object.create(null);
    board.labelCloneSources ||= Object.create(null);
    board.syncedNoteCopies ||= Object.create(null);
  }
  const dirtyBoardIds = new Set();
  const listeners = new Set();
  let flight = saved?.flight || null;
  let status = parsedSaved.error || saved?.status === 'conflict' || protocolBlocked ? 'conflict' : 'saved';
  let error = parsedSaved.error || saved?.error || (protocolBlocked ? 'The app and server versions do not match. Your changes are kept for recovery.' : '');
  let timer;
  let running = null;
  let active = false;
  let version = 0;
  let historyActionVersion = 0;
  let quickNotesVersion = 0;
  let labelCatalogVersion = 0;
  let historyBusy = false;
  let historyActionBusy = false;
  let preparingConversion = false;
  const conversionPending = () => preparingConversion || Boolean(flight?.body?.operations?.some(operation => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERSION_OPERATION].includes(operation.type)));
  let recovering = false;
  let discardingForReload = false;
  let protocolCheckGeneration = 0;
  const interactionTokens = new Set();
  let checkpointTimer = null;
  let lastCheckpointAt = 0;
  const past = saved?.past || [];
  const future = saved?.future || [];

  const boardKey = (id) => {
    if (!actor || String(id).startsWith('shared:')) return id;
    if (id === 'home') return actor;
    return id;
  };

  const refreshDirty = (id, board = boards.get(id)) => {
    if (board && !sameItems(board.baseline, board.desired)) dirtyBoardIds.add(id);
    else dirtyBoardIds.delete(id);
  };
  for (const [id, board] of boards) refreshDirty(id, board);
  const dirty = () => dirtyBoardIds.size > 0;
  const persist = (force = false) => {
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
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({
        version: RECOVERY_VERSION, protocolVersion: BOARD_OPERATION_PROTOCOL_VERSION, protocolBlocked,
        boards: [...boards], flight, status, error, past, future
      }));
      storageWriteWarning = '';
    } catch {
      storageWriteWarning = 'Browser storage is full. Local recovery is not durable; keep this tab open while board changes are pending.';
    }
  };
  const emit = () => { version += 1; for (const listener of listeners) listener(); };
  const update = () => { persist(); emit(); };
  const pruneHistoryAtFloor = payload => {
    const boardId = payload?.boardId || payload?.sharedBoardId;
    const floor = payload?.historyFloor;
    if (typeof boardId !== 'string' || !Number.isSafeInteger(floor) || floor <= 0) return false;
    const pruned = pruneHistoryForFloors(past, future, { [boardId]: floor });
    if (!pruned.changed) return false;
    past.splice(0, past.length, ...pruned.past);
    future.splice(0, future.length, ...pruned.future);
    return true;
  };
  const pruneHistoryForBoardSet = boardIds => {
    if (!Array.isArray(boardIds) || boardIds.length === 0) return false;
    const targets = new Set(boardIds.filter(id => typeof id === 'string' && id));
    for (const [key, board] of boards) {
      if (targets.has(key) || targets.has(board.requestId) || targets.has(board.stableId)) targets.add(board.stableId);
    }
    const keep = entry => !entry.boardIds.some(id => targets.has(id));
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
  const byStableId = (id, shared) => [...boards.entries()].find(([, board]) => board.stableId === id && (shared === undefined || board.shared === shared));
  const boardRole = (board) => {
    if (!board) return null;
    if (Object.prototype.hasOwnProperty.call(board, 'accessRole')) return board.accessRole;
    if (Object.prototype.hasOwnProperty.call(board.payload || {}, 'accessRole')) return board.payload.accessRole;
    return board.shared ? null : 'owner';
  };
  const boardAllowed = (board) => ['owner', 'editor'].includes(boardRole(board))
    && !board.payload?.readOnly && !board.payload?.trashed;
  const historyAllowed = board => ['owner', 'editor'].includes(boardRole(board))
    && !board.payload?.trashed && (!board.payload?.readOnly || board.payload?.containerMode === 'column');
  const setAccess = (board, role, metadata = {}) => {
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
  const markAccess = (id, role, metadata = {}) => {
    const key = boardKey(id);
    const board = boards.get(key);
    if (!board) return;
    const wasAllowed = boardAllowed(board);
    setAccess(board, role === undefined ? boardRole(board) : role, metadata);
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
  const projectSharedPayload = (board, source, { refreshEqual = false } = {}) => {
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
  const schedule = () => {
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
      .map((operation) => {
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
      for (const [targetItemId, intent] of Object.entries(board.syncedNoteCopies || {})) {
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
    const pendingCloneSources = [];
    const pendingCommentCloneSources = [];
    const pendingLabelCloneSources = [];
    const destinationOwnerId = rootBoard.payload?.ownerUserId;
    for (const [destinationBoardKey, board] of changed) {
      board.cloneSources = pruneBoardCloneSources(board.cloneSources, board.desired, board.baseline);
      board.commentCloneSources = pruneCommentCloneSources(board.commentCloneSources, board.desired, board.baseline);
      board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
      board.syncedNoteCopies = pruneSyncedNoteCopies(board.syncedNoteCopies, board.desired, board.baseline);
      const desiredCommentIds = collectNonemptyCommentIds(board.desired);
      const desiredLabelLinkIds = collectLabeledLinkIds(board.desired);
      const baselineCommentIds = collectNonemptyCommentIds(board.baseline);
      const baselineLabelLinkIds = collectLabeledLinkIds(board.baseline);
      const baselineBoardIds = collectBoardCardIds(board.baseline);
      const desiredBoardIds = collectBoardCardIds(board.desired);
      for (const [itemId, source] of Object.entries(board.cloneSources)) {
        if (!desiredBoardIds.has(itemId) || baselineBoardIds.has(itemId)) continue;
        if (!isValidCloneEntityId(itemId) || typeof destinationOwnerId !== 'string'
            || !isValidBoardCloneSource(source, destinationOwnerId)) {
          throw new Error('A copied board has invalid source information. Your changes are kept for recovery.');
        }
        pendingCloneSources.push({ boardKey: destinationBoardKey, itemId, source: clone(source) });
      }
      for (const [threadId, source] of Object.entries(board.commentCloneSources)) {
        if (!desiredCommentIds.has(threadId) || baselineCommentIds.has(threadId)) continue;
        if (!isValidCloneEntityId(threadId) || typeof destinationOwnerId !== 'string'
            || !isValidCommentCloneSource(source, destinationOwnerId)) {
          throw new Error('A copied comment has invalid source information. Your changes are kept for recovery.');
        }
        pendingCommentCloneSources.push({ boardKey: destinationBoardKey, itemId: threadId, source: clone(source) });
      }
      for (const [itemId, source] of Object.entries(board.labelCloneSources)) {
        if (!desiredLabelLinkIds.has(itemId) || baselineLabelLinkIds.has(itemId)) continue;
        if (!isValidCloneEntityId(itemId) || typeof destinationOwnerId !== 'string'
            || !isValidLabelCloneSource(source, destinationOwnerId)) {
          throw new Error('A copied Link has invalid label source information. Your changes are kept for recovery.');
        }
        pendingLabelCloneSources.push({ boardKey: destinationBoardKey, itemId, source: clone(source) });
      }
    }
    return {
      root, kind: 'edit', captured: Object.fromEntries(changed.map(([id, board]) => [id, clone(board.desired)])),
      accessGenerations: Object.fromEntries(changed.map(([id, board]) => [id, board.accessGeneration || 0])),
      body,
      ...(pendingCloneSources.length || pendingCommentCloneSources.length || pendingLabelCloneSources.length ? {
        cloneManifestPending: true,
        ...(pendingCloneSources.length ? { cloneSources: pendingCloneSources } : {}),
        ...(pendingCommentCloneSources.length ? { commentCloneSources: pendingCommentCloneSources } : {}),
        ...(pendingLabelCloneSources.length ? { labelCloneSources: pendingLabelCloneSources } : {})
      } : {})
    };
  };

  const cloneFlightIsCurrent = sent => {
    if (!active || !actor || recoveryInvalid || !storageReadable || recovering || status === 'conflict'
        || interactionTokens.size > 0 || flight !== sent) return false;
    for (const [id, captured] of Object.entries(sent.captured || {})) {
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
      if (!collectLabeledLinkIds(board.desired).has(entry.itemId)
          || collectLabeledLinkIds(board.baseline).has(entry.itemId)) return false;
    }
    return true;
  };

  const cloneFlightHasNewerRemote = sent => Object.keys(sent.captured || {}).some(id => {
    const board = boards.get(id);
    return board?.remotePayload && board.remotePayload.revision > board.revision;
  });

  const completeCloneManifest = async sent => {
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
    if (!destination || typeof ownerUserId !== 'string' || (!hasBoardSources && !hasCommentSources && !hasLabelSources)) {
      throw Object.assign(new Error('The copied board source information is incomplete. Your changes are kept for recovery.'), { status: 409 });
    }
    const addedOperations = [];

    if (hasBoardSources) {
      const sourceDescriptors = new Map();
      for (const entry of sent.cloneSources) {
        if (entry.source.ownerUserId !== ownerUserId) {
          throw Object.assign(new Error('A copied board belongs to another account.'), { status: 403 });
        }
        sourceDescriptors.set(cloneSourceKey(entry.source), {
          boardId: entry.source.boardId,
          namespace: entry.source.namespace
        });
      }
      const namespace = destination.shared ? 'shared-boards' : 'boards';
      const requestId = destination.requestId || sent.root;
      const manifest = await api.post(`/api/${namespace}/${encodeURIComponent(requestId)}/clone-manifest`, {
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
      const sourceByRequest = new Map();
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
      for (const [id, value] of Object.entries(manifest.revisions)) {
        if (!isValidCloneEntityId(id) || !Number.isSafeInteger(value) || value < 0) {
          throw Object.assign(new Error('The server returned invalid source revisions. Your changes are kept for recovery.'), { status: 409 });
        }
        sourceRevisions[id] = value;
      }
      const sources = [];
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
      const sourceBoards = new Map();
      for (const entry of sent.commentCloneSources) {
        if (!isValidCommentCloneSource(entry.source, ownerUserId)) {
          throw Object.assign(new Error('A copied comment belongs to another account or has invalid source data.'), { status: 403 });
        }
        const key = `${entry.source.namespace}\u0000${entry.source.boardId}`;
        if (!sourceBoards.has(key)) sourceBoards.set(key, entry.source);
      }
      const loadedSources = new Map();
      await Promise.all([...sourceBoards].map(async ([key, source]) => {
        const route = source.namespace === 'shared' ? 'shared-boards' : 'boards';
        const payload = await api.get(`/api/${route}/${encodeURIComponent(source.boardId)}`);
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

      const operationsByDestination = new Map();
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
      const sourceBoards = new Map();
      for (const entry of sent.labelCloneSources) {
        if (!isValidLabelCloneSource(entry.source, ownerUserId)) {
          throw Object.assign(new Error('A copied Link has invalid label source information.'), { status: 403 });
        }
        const key = `${entry.source.namespace}\u0000${entry.source.boardId}`;
        if (!sourceBoards.has(key)) sourceBoards.set(key, entry.source);
      }
      const loadedSources = new Map();
      await Promise.all([...sourceBoards].map(async ([key, source]) => {
        const route = source.namespace === 'shared' ? 'shared-boards' : 'boards';
        const payload = await api.get(`/api/${route}/${encodeURIComponent(source.boardId)}`);
        const sourceBoardId = payload?.sharedBoardId || payload?.boardId;
        if (!payload || sourceBoardId !== source.boardId || payload.ownerUserId !== ownerUserId
            || payload.trashed === true || !Number.isSafeInteger(payload.revision) || payload.revision < 0
            || !Array.isArray(payload.items)) {
          throw Object.assign(new Error('The source Link is no longer available to copy.'), { status: 409 });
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

      const operationsByDestination = new Map();
      for (const entry of sent.labelCloneSources) {
        const sourceKey = `${entry.source.namespace}\u0000${entry.source.boardId}`;
        const sourcePayload = loadedSources.get(sourceKey);
        const sourceLink = findLink(sourcePayload?.items, entry.source.itemId);
        const destinationBoard = boards.get(entry.boardKey);
        const capturedLink = findLink(sent.captured?.[entry.boardKey], entry.itemId);
        if (!sourceLink || !Array.isArray(sourceLink.data?.labels) || sourceLink.data.labels.length === 0
            || !capturedLink || !equal(capturedLink.data?.labels, sourceLink.data.labels)
            || !destinationBoard || !isValidCloneEntityId(entry.itemId)) {
          throw Object.assign(new Error('The original Link labels changed. Copy the Link again.'), { status: 409 });
        }
        const destinationId = destinationBoard.stableId;
        let group = operationsByDestination.get(destinationId);
        if (!group) {
          group = { boardId: destinationId, sources: [], sourceRevisions: Object.create(null) };
          operationsByDestination.set(destinationId, group);
        }
        group.sources.push({ sourceBoardId: entry.source.boardId, sourceItemId: entry.source.itemId, newItemId: entry.itemId });
        group.sourceRevisions[entry.source.boardId] = sourcePayload.revision;
      }
      for (const operation of operationsByDestination.values()) {
        if (validateLabelCloneOperation({ type: 'labels.clone', ...operation })) {
          throw Object.assign(new Error('The copied Link label operation is invalid. Your changes are kept for recovery.'), { status: 409 });
        }
        addedOperations.push({ type: 'labels.clone', ...operation });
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
    if (sent.body.operations.length + addedOperations.length > MAX_OPERATIONS) {
      throw Object.assign(new Error(`This edit exceeds the ${MAX_OPERATIONS} operation limit. Your changes are kept for recovery.`), { status: 413 });
    }
    const completedBody = { ...sent.body, operations: [...sent.body.operations, ...addedOperations] };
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
    update();
    return true;
  };

  const applyPositionList = (items, positions, boardId, { requireRevision = false } = {}) => {
    if (!Array.isArray(items) || !Array.isArray(positions) || positions.length === 0
        || positions.length > MAX_OPERATIONS) return null;
    const nextItems = clone(items);
    const byId = new Map(nextItems.map(item => [item.id, item]));
    const seen = new Set();
    const operations = [];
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
        const changes = {};
        if (position.x !== position.expectedX) changes.x = position.x;
        if (position.y !== position.expectedY) changes.y = position.y;
        Object.assign(item, changes);
        operations.push({ type: 'item.patch', boardId, itemId: item.id, changes, expectedItemRevision: revision(item) });
      }
    }
    return { items: nextItems, operations };
  };

  const deferredPositionSourceIsEligible = (sent, board, root) => Boolean(sent && board
    && sent.kind === 'edit' && !sent.cloneManifestPending
    && !sent.cloneSources?.length && !sent.commentCloneSources?.length && !sent.labelCloneSources?.length
    && sent.root === root && board.stableId
    && !sent.body?.operations?.some(operation => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERSION_OPERATION, 'boards.clone', 'comments.clone', 'labels.clone', 'labels.createAndAssign'].includes(operation.type))
    && sent.body.boardRevisions[board.stableId] !== undefined
    && sent.body.operations?.length > 0
    && sent.body.operations.some(operation => operation.boardId === board.stableId));

  const makeDeferredPositionFlight = (sent, board) => {
    const marker = sent?.deferredPositionFollowup;
    const captured = sent?.captured?.[sent.root];
    if (!marker || !deferredPositionSourceIsEligible(sent, board, sent.root)
        || marker.sourceMutationId !== sent.body.mutationId || marker.rootBoardId !== board.stableId
        || !Array.isArray(marker.positions) || marker.positions.length === 0
        || !boardAllowed(board) || board.payload?.containerMode === 'column') return null;
    const applied = applyPositionList(board.baseline, marker.positions, board.stableId, { requireRevision: true });
    if (!applied || !captured) return null;
    const capturedById = new Map(captured.map(item => [item.id, item]));
    if (marker.positions.some(position => {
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

  const accept = (result, sent) => {
    // Calculate all overlays before changing any baseline. A failed overlay
    // must leave the complete local recovery state intact.
    const updates = [];
    const newBoards = [];
    const syncCanonicalAliases = sent.body?.operations?.some(operation => operation.type === 'item.restoreTo')
      || sent.kind === 'undo' || sent.kind === 'redo';
    for (const sourcePayload of result.boards || []) {
      pruneHistoryAtFloor(sourcePayload);
      const rootBoard = boards.get(sent.root);
      const shared = Boolean(rootBoard?.shared);
      const entries = [];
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
          cloneSources: {}, commentCloneSources: {}, labelCloneSources: {}, syncedNoteCopies: {}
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
    const stagedDesired = new Map(updates.map(([alias, , , desired]) => [alias, desired]));
    for (const [alias, board] of newBoards) stagedDesired.set(alias, board.desired);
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

    for (const [alias, board, payload, desired, mayApplyAccess, projection] of updates) {
      board.baseline = clone(payload.items);
      board.desired = stagedDesired.get(alias) || desired;
      board.cloneSources = pruneBoardCloneSources(board.cloneSources, board.desired, board.baseline);
      board.commentCloneSources = pruneCommentCloneSources(board.commentCloneSources, board.desired, board.baseline);
      board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
      board.syncedNoteCopies = pruneSyncedNoteCopies(board.syncedNoteCopies, board.desired, board.baseline);
      board.revision = payload.revision;
      const trashed = mayApplyAccess && payload.trashed !== undefined ? Boolean(payload.trashed) : Boolean(board.payload?.trashed);
      const readOnly = (mayApplyAccess && payload.readOnly !== undefined
        ? Boolean(payload.readOnly)
        : Boolean(board.payload?.readOnly)) || trashed;
      const containerMode = mayApplyAccess ? payload.containerMode : board.payload?.containerMode;
      board.payload = { ...board.payload, ...mergeBoardReferenceMetadata(board.payload, payload), accessRole: boardRole(board), trashed, readOnly, containerMode };
      if (projection) board.payload.referenceAccessProjection = projection;
      refreshDirty(alias, board);
    }
    for (const [alias, board] of newBoards) {
      board.desired = stagedDesired.get(alias) || board.desired;
      boards.set(alias, board);
      refreshDirty(alias, board);
    }
    const updatedAliases = new Set([...updates.map(([alias]) => alias), ...newBoards.map(([alias]) => alias)]);
    for (const [alias, desired] of stagedDesired) {
      if (updatedAliases.has(alias)) continue;
      const board = boards.get(alias);
      if (!board || desired === board.desired) continue;
      board.desired = desired;
      refreshDirty(alias, board);
    }
    // Keep newer socket snapshots deferred. Reapplying them here would merge
    // same-field edits without server conflict checks.
    const history = compactHistory(sent.root, result);
    if (Array.isArray(result.changedLabelIds) && result.changedLabelIds.length > 0) labelCatalogVersion += 1;
    if (sent.kind === 'undo' || sent.kind === 'redo') historyActionVersion += 1;
    if (sent.kind === 'undo') { past.pop(); future.push(history); }
    else if (sent.kind === 'redo') { future.pop(); past.push(history); }
    else if (sent.positionFollowup) {
      const source = past.at(-1);
      const rootBoard = boards.get(sent.root);
      const resultRoot = (result.boards || []).find(board => board.boardId === rootBoard?.stableId);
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
        && operations.every(operation => operation.boardId === rootBoard.stableId
          && (operation.type === 'item.patch'
            ? operation.itemId && operation.changes && Object.keys(operation.changes).length > 0
              && Object.keys(operation.changes).every(key => key === 'x' || key === 'y')
              && Object.values(operation.changes).every(Number.isFinite)
            : isItemTranslateOperation(operation)))
        && result.operations.every((operation, index) => equal(operation, operations[index]));
      if (mayMerge) {
        past[past.length - 1] = {
          ...source,
          boardIds: [...new Set([...source.boardIds, ...history.boardIds])],
          inverseOperations: [{
            type: 'mutation.undoGroup', targetBoardId: rootBoard.stableId,
            targetMutationIds: [sent.body.mutationId, ...sourceIds]
          }],
          positionFollowupRevision: resultRoot.revision
        };
      } else past.push(history);
      future.length = 0;
    } else {
      const rootBoard = boards.get(sent.root);
      const rootResult = (result.boards || []).find(board => board.boardId === rootBoard?.stableId);
      const hasQuickNoteEffect = result.quickNoteTransfer
        || result.inverseOperations?.some(operation => Array.isArray(operation.quickNoteEffects)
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
    } catch (cause) {
      if (generation !== protocolCheckGeneration || !protocolBlocked) return;
      status = 'conflict';
      error = cause.code === BOARD_OPERATION_PROTOCOL_MISMATCH
        ? cause.message
        : 'Could not check whether this app can save. Your unsaved work is kept for recovery.';
      update();
    }
  };

  const drainRemote = () => {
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
      board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
      board.revision = payload.revision;
      board.payload = { ...board.payload, ...mergeBoardReferenceMetadata(board.payload, payload), accessRole: boardRole(board) };
      delete board.remotePayload;
      refreshDirty(id, board);
      changed = true;
    }
    if (changed) update();
    return changed;
  };

  const startHistory = (kind) => {
    if (historyBusy || interactionTokens.size > 0 || status === 'conflict' || !(kind === 'undo' ? past.length || dirty() : future.length)) return false;
    historyBusy = true;
    historyActionBusy = true;
    emit();
    (async () => {
      await store.flush();
      if (interactionTokens.size > 0 || flight || dirty() || status === 'conflict' || !active) return;
      const entry = (kind === 'undo' ? past : future).at(-1);
      if (!entry?.inverseOperations?.length) return;
      const rootBoard = boards.get(entry.root);
      if (!rootBoard) throw new Error('A board needed for this undo is no longer available locally. Download your unsaved work.');
      const currentCanonicalBoard = boardId => {
        const matches = [...boards.values()].filter(board => board.stableId === boardId);
        if (!matches.length) throw new Error('A board needed for this undo is no longer available locally. Download your unsaved work.');
        const current = matches.reduce((latest, board) => board.revision > latest.revision ? board : latest);
        if (matches.some(board => board.revision === current.revision && !sameItems(board.baseline, current.baseline))) {
          throw new Error('A board alias has conflicting saved content. Reload the boards before undo or redo.');
        }
        return current;
      };
      const boardRevisions = Object.fromEntries(entry.boardIds.map(boardId => [boardId, currentCanonicalBoard(boardId).revision]));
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

  /** @param {string} id @param {Record<string, any>} command @param {{isCurrent?: () => boolean}} [options] */
  async function runItemCommand(id, command, { isCurrent } = {}) {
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
    const initialShared = initialBoard?.shared;
    const initialAccessGeneration = initialBoard?.accessGeneration || 0;
    if (!initialBoard || !boardAllowed(initialBoard)) throw new Error('This board cannot accept changes.');
    if (!initialBoard.epoch) throw new Error('Board revision information is unavailable. Reload the board before saving.');

    historyBusy = true;
    preparingConversion = prepared.locksBoard;
    update();
    try {
      await store.flush();
      const rootBoard = boards.get(key);
      if (!active || actor !== initialActor || !currentView() || recoveryInvalid || !storageReadable
          || recovering || protocolBlocked || interactionTokens.size > 0
          || rootBoard !== initialBoard
          || !rootBoard || rootBoard.stableId !== initialStableId || rootBoard.requestId !== initialRequestId
          || rootBoard.shared !== initialShared || (rootBoard.accessGeneration || 0) !== initialAccessGeneration) {
        throw new Error('The board changed while saving. Retry the change from the current board.');
      }
      if (flight || dirty() || status !== 'saved') {
        throw new Error(error || 'Finish saving board changes before sending this change. The request has not been sent.');
      }
      if (interactionTokens.size > 0 || !boardAllowed(rootBoard) || !rootBoard.epoch) {
        throw new Error('Board access changed before the change could be sent.');
      }

      const parent = prepared.target(rootBoard.desired);
      const expectedItemRevision = parent?.revision;
      if (!Number.isSafeInteger(expectedItemRevision) || expectedItemRevision < 0) {
        throw new Error('The item has no current revision. Reload the board and retry.');
      }

      const isNoteConversion = commandSnapshot.type === 'note.convertType';
      const targetPlacement = isNoteConversion ? findNotePlacement(rootBoard.desired, commandSnapshot.itemId) : null;
      if (isNoteConversion && (!targetPlacement || targetPlacement.containerId !== (commandSnapshot.containerId || null))) {
        throw new Error('The note changed before conversion. Reload the board and retry.');
      }
      const operation = isNoteConversion ? {
        type: 'note.convertType', boardId: rootBoard.stableId, id: commandSnapshot.itemId,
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
      const mutationId = `${rootBoard.epoch}:${crypto.randomUUID()}`;
      flight = {
        root: key,
        kind: 'edit',
        captured: { [key]: clone(rootBoard.desired) },
        accessGenerations: Object.fromEntries([...boards].map(([alias, board]) => [alias, board.accessGeneration || 0])),
        body: {
          mutationId,
          baseRevision: rootBoard.revision,
          boardRevisions: { [rootBoard.stableId]: rootBoard.revision },
          operations: [operation]
        }
      };
      status = 'saving';
      error = '';
      update();
      await store.flush();
      if (past.some(entry => entry.mutationId === mutationId)) return true;
      throw new Error(error || 'The change request is saved for recovery and will retry with the same request ID.');
    } finally {
      historyBusy = false;
      preparingConversion = false;
      if (flight || dirty()) schedule();
      else drainRemote();
      emit();
    }
  }

  /** @param {string} rootId @param {{name:string,color:string}} label @param {Array<{itemId:string,containerId?:string}>} targets @param {{isCurrent?:()=>boolean}} [options] */
  async function createAndAssignLinkLabel(rootId, label, targets, { isCurrent } = {}) {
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
        || new Set(targetKeys).size !== targetKeys.length) {
      throw new Error('The selected Links cannot accept a new label.');
    }
    const targetItemsMatch = items => targetRefs.every(target => {
      const item = target.containerId
        ? items.find(row => row.type === 'column' && row.id === target.containerId)?.data?.cards?.find(card => card.id === target.itemId)
        : items.find(row => row.id === target.itemId);
      return item?.type === 'link';
    });
    if (!targetItemsMatch(initialBoard.desired)) throw new Error('The selected Links changed. Try again.');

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
        throw new Error('Board access or Link selection changed before the label could be created.');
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
      if (past.some(entry => entry.mutationId === mutationId)) return true;
      throw new Error(error || 'The new label request is saved for recovery and will retry with the same request ID.');
    } finally {
      historyBusy = false;
      if (flight || dirty()) schedule();
      else drainRemote();
      emit();
    }
  }

  /** @param {string} rootId */
  const capturePositionFollowup = rootId => {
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
        || new Set(targetMutationIds).size !== targetMutationIds.length) return null;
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
   * @param {any} capture
   * @param {Array<{id:string,expectedX:number,expectedY:number,x:number,y:number}>} positions
   * @param {{isCurrent?: () => boolean}} [options]
   */
  async function savePositionFollowup(capture, positions, { isCurrent } = {}) {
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
        || latestCapture.targetMutationIds.some((id, index) => id !== capture.targetMutationIds[index])
        || board.revision !== capture.sourceRootRevision || !boardAllowed(board) || !board.epoch
        || board.payload?.containerMode === 'column' || recoveryInvalid || !storageReadable
        || recovering || protocolBlocked || status !== 'saved' || flight || dirty()
        || running || historyBusy || interactionTokens.size > 0) {
      throw new Error('The source save or board state changed. Keep the items in their current positions and retry.');
    }
    const seen = new Set();
    const operations = [];
    const nextDesired = clone(board.desired);
    for (const position of positions) {
      if (!position || !isValidCloneEntityId(position.id) || seen.has(position.id)
          || ![position.expectedX, position.expectedY, position.x, position.y].every(Number.isFinite)
          || (position.x === position.expectedX && position.y === position.expectedY)) {
        throw new Error('The position follow-up contains an invalid or unchanged item position.');
      }
      seen.add(position.id);
      const baseline = board.baseline.find(item => item.id === position.id);
      const desired = nextDesired.find(item => item.id === position.id);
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
      const changes = {};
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
    if (past.some(history => history.mutationId === mutationId
        || history.inverseOperations?.some(operation => operation.type === 'mutation.undoGroup'
          && operation.targetMutationIds.includes(mutationId)))) return true;
    throw new Error(error || 'The position follow-up is saved for recovery and will retry with the same request ID.');
  }

  /** @param {string} targetBoardKey @param {string} sourceNoteId @param {number} sourceRevision @param {{x:number,y:number,section?:string,isCurrent:()=>boolean}} options */
  async function transferQuickNote(targetBoardKey, sourceNoteId, sourceRevision, { x, y, section = 'canvas', isCurrent }) {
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
      if (past.some(entry => entry.mutationId === mutationId)) return true;
      throw new Error(error || 'The Quick Note transfer is saved for recovery and will retry with the same request ID.');
    } finally {
      historyBusy = false;
      if (flight || dirty()) schedule();
      else drainRemote();
      emit();
    }
  }

  const store = {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => version,
    get status() { return status; },
    get error() { return error; },
    get recoveryInvalid() { return recoveryInvalid; },
    get recoveryUnavailable() { return !storageReadable; },
    get storageWriteWarning() { return storageWriteWarning; },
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
          && !flight.body?.operations?.some(operation => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERSION_OPERATION].includes(operation.type)))
        && !recovering && !recoveryInvalid && storageReadable && !storageWriteWarning && !protocolBlocked
        && !historyBusy && !historyActionBusy && !preparingConversion && interactionTokens.size === 0);
    },
    get canRetryPending() {
      return Boolean(active && actor && flight && !recoveryInvalid && storageReadable && !recovering && !protocolBlocked
        && !running && !historyBusy && interactionTokens.size === 0
        && (status === 'conflict' || status === 'error'));
    },
    get quickNotesVersion() { return quickNotesVersion; },
    capturePositionFollowup,
    savePositionFollowup,
    createAndAssignLinkLabel,
    /** @param {string} rootId @param {Array<{id:string,expectedX:number,expectedY:number,x:number,y:number}>} positions @param {{isCurrent?: () => boolean}} [options] */
    applyPositionChanges(rootId, positions, { isCurrent } = {}) {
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
            || sent.body?.operations?.some(operation => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERSION_OPERATION].includes(operation.type))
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
          const originalById = new Map(sourceCaptured.map(item => [item.id, item]));
          const markerById = new Map((existing?.positions || []).map(position => [position.id, { ...position }]));
          let markerValid = true;
          for (const position of positions) {
            const original = originalById.get(position.id);
            const current = board.desired.find(item => item.id === position.id);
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
      board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
      refreshDirty(key, board);
      if (status !== 'conflict') status = dirty() || flight ? 'saving' : 'saved';
      update();
      schedule();
      return { accepted: true, items: clone(board.desired), deferred };
    },
    get canUndo() { return interactionTokens.size === 0 && !historyBusy && status !== 'conflict' && (past.length > 0 || dirty()); },
    get canRedo() { return interactionTokens.size === 0 && !historyBusy && status !== 'conflict' && future.length > 0 && !dirty(); },
    invalidateHistoryForBoards(ids) {
      const changed = pruneHistoryForBoardSet(ids);
      if (changed) update();
      return changed;
    },
    get hasActiveInteraction() { return interactionTokens.size > 0; },
    beginInteraction() {
      const token = Symbol('board-content-interaction');
      interactionTokens.add(token);
      clearTimeout(timer);
      emit();
      return token;
    },
    endInteraction(token) {
      if (!interactionTokens.delete(token)) return false;
      if (interactionTokens.size === 0) {
        persist(true);
        emit();
        if (flight || dirty()) schedule();
        else drainRemote();
      } else emit();
      return true;
    },
    setBoardAccess(id, role, metadata) { markAccess(id, role, metadata); },
    registerBoardCloneSources(id, entries) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !boardAllowed(board)) throw new Error('The destination board cannot accept copied boards.');
      const ownerUserId = board.payload?.ownerUserId;
      if (typeof ownerUserId !== 'string') throw new Error('The destination board owner is unavailable. Reload the board before copying.');
      const records = Array.isArray(entries)
        ? entries.map(entry => [entry?.itemId, entry?.source || {
          boardId: entry?.boardId, namespace: entry?.namespace, ownerUserId: entry?.ownerUserId
        }])
        : entries && typeof entries === 'object' && !Array.isArray(entries) ? Object.entries(entries) : null;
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
      const changed = Object.entries(next).some(([itemId, source]) =>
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
    getBoardCloneSource(id, itemId) {
      const source = boards.get(boardKey(id))?.cloneSources?.[itemId];
      return source ? clone(source) : null;
    },
    registerCommentCloneSources(id, entries) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !boardAllowed(board)) throw new Error('The destination board cannot accept copied comments.');
      const ownerUserId = board.payload?.ownerUserId;
      if (typeof ownerUserId !== 'string') throw new Error('The destination board owner is unavailable. Reload the board before copying comments.');
      const records = Array.isArray(entries)
        ? entries.map(entry => [entry?.itemId, entry?.source])
        : entries && typeof entries === 'object' && !Array.isArray(entries) ? Object.entries(entries) : null;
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
      const changed = Object.entries(next).some(([threadId, source]) =>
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
    getCommentCloneSource(id, threadId) {
      const source = boards.get(boardKey(id))?.commentCloneSources?.[threadId];
      return source ? clone(source) : null;
    },
    registerLabelCloneSources(id, entries) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board || !boardAllowed(board)) throw new Error('The destination board cannot accept copied Link labels.');
      const ownerUserId = board.payload?.ownerUserId;
      if (typeof ownerUserId !== 'string') throw new Error('The destination board owner is unavailable. Reload the board before copying labels.');
      const records = Array.isArray(entries)
        ? entries.map(entry => [entry?.itemId, entry?.source])
        : entries && typeof entries === 'object' && !Array.isArray(entries) ? Object.entries(entries) : null;
      if (!records?.length) throw new Error('The copied Link label source list is empty or invalid.');
      const next = Object.assign(Object.create(null), board.labelCloneSources || {});
      for (const [itemId, source] of records) {
        if (!isValidCloneEntityId(itemId) || source?.itemId === itemId || !isValidLabelCloneSource(source, ownerUserId)) {
          throw new Error('The copied Link label source information is invalid or belongs to another account.');
        }
        if (next[itemId] && !sameLabelCloneSource(next[itemId], source)) {
          throw new Error('This copied Link ID already has different label source information.');
        }
        next[itemId] = clone(source);
      }
      const changed = Object.entries(next).some(([itemId, source]) =>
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
    getLabelCloneSource(id, itemId) {
      const source = boards.get(boardKey(id))?.labelCloneSources?.[itemId];
      return source ? clone(source) : null;
    },
    registerSyncedNoteCopies(id, entries) {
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
    async runNoteSync(id, source, target, options = {}) {
      const key = boardKey(id);
      const initialActor = actor;
      const initialBoard = boards.get(key);
      const initialStableId = initialBoard?.stableId;
      const initialRequestId = initialBoard?.requestId;
      const initialAccessGeneration = initialBoard?.accessGeneration || 0;
      const isCurrent = typeof options.isCurrent === 'function' ? options.isCurrent : () => true;
      const validPlacement = placement => placement && isValidCloneEntityId(placement.itemId)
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
        if (past.some(entry => entry.mutationId === mutationId)) return true;
        throw new Error(error || 'The sync request is saved for recovery and will retry with the same request ID.');
      } finally {
        historyBusy = false;
        if (flight || dirty()) schedule();
        else drainRemote();
        emit();
      }
    },
    runCommentCommand(id, command, options) {
      if (!isCommentOperationType(command?.type)) return Promise.reject(new Error('Invalid comment command.'));
      return runItemCommand(id, command, options);
    },
    transferQuickNote(targetBoardKey, sourceNoteId, sourceRevision, options) {
      return transferQuickNote(targetBoardKey, sourceNoteId, sourceRevision, options);
    },
    convertColumn(id, itemId, options) {
      return runItemCommand(id, { type: COLUMN_CONVERSION_OPERATION, itemId }, options);
    },
    convertNote(id, itemId, targetType, options = {}) {
      const key = boardKey(id);
      const placement = findNotePlacement(boards.get(key)?.desired, itemId);
      return runItemCommand(id, {
        type: 'note.convertType', itemId,
        ...(placement?.containerId ? { containerId: placement.containerId } : {}), targetType
      }, options);
    },
    async restoreTrash(id, trashItemId, options = {}) {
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
            && !destinationBoard.desired.some(item => item?.id === requestedDestination.containerId && item.type === 'column')) {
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
    getBoard(id) {
      const key = boardKey(id);
      const board = boards.get(key);
      return board ? {
        items: board.desired, revision: board.revision, payload: board.payload,
        hasLocalChanges: dirtyBoardIds.has(key) || Boolean(flight?.captured?.[key])
      } : null;
    },
    // Queue remote state behind local durable work. This prevents a socket
    // snapshot from replacing edits that are still waiting for confirmation.
    async applyRemotePayload(id, payload) {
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
      const needsFlush = interactionTokens.size > 0 || flight || running || dirty() || historyBusy || recovering || status === 'conflict';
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
    registerBoard(id, payload) {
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
      const pending = existing && (interactionTokens.size > 0 || flight || running || historyBusy || recovering || dirtyBoardIds.has(key));
      if (!pending) {
        const board = {
          baseline: clone(payload.items || []), desired: clone(payload.items || []), revision: payload.revision,
          stableId, requestId, shared, accessRole: payload.accessRole ?? (shared ? null : 'owner'), epoch: payload.operationEpoch,
          payload: shared ? { ...payload, referenceAccessProjection: createBoardReferenceAccessProjection(payload) } : payload,
          cloneSources: pruneBoardCloneSources(existing?.cloneSources, payload.items || [], payload.items || []),
          commentCloneSources: pruneCommentCloneSources(existing?.commentCloneSources, payload.items || [], payload.items || []),
          labelCloneSources: pruneLabelCloneSources(existing?.labelCloneSources, payload.items || [], payload.items || [])
        };
        boards.set(key, board);
        refreshDirty(key, board);
      }
      else if (payload.revision > existing.revision && (!existing.remotePayload || payload.revision > existing.remotePayload.revision)) existing.remotePayload = clone(payload);
      if (dirty() || flight) { if (status !== 'conflict') status = 'saving'; schedule(); }
      update();
      return boards.get(key).desired;
    },
    updateBoardMetadata(id, payload) {
      const board = boards.get(boardKey(id));
      if (!board) return;
      if (payload.accessRole !== undefined || payload.readOnly !== undefined || payload.trashed !== undefined) {
        markAccess(id, payload.accessRole, payload);
      }
    },
    updateBoardReferenceCounts(id, childCounts, childRevisions) {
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
    applyReferenceAccessProjection(id, payload) {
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
    observeBoard(id, items) {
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
      board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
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
        while (active && !recovering && interactionTokens.size === 0) {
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
            const requestBoard = boards.get(sent.root);
            const revisionKeys = Object.keys(sent.body.boardRevisions || {});
            const capturedKeys = sent.kind === 'edit' ? Object.keys(sent.captured || {}) : [];
            const operations = Array.isArray(sent.body.operations) ? sent.body.operations : [];
            const isQuickNoteTransfer = sent.kind === 'quick-note-transfer';
            const affected = new Set([
              sent.root,
              ...capturedKeys,
              ...revisionKeys,
              ...operations.flatMap((operation) => [operation.boardId, operation.toBoardId].filter(Boolean))
            ]);
            const allowCrossNamespace = operations.some(operation => operation.type === 'item.restoreTo')
              || sent.kind === 'undo' || sent.kind === 'redo';
            const rootOwnerId = requestBoard?.payload?.ownerUserId;
            const affectedEntries = [...affected].map(key => {
              const matches = [...boards.entries()].filter(([id, board]) => (
                id === key || board.requestId === key || board.stableId === key
              ));
              if (!allowCrossNamespace) {
                return matches.find(([, board]) => !requestBoard || board.shared === requestBoard.shared);
              }
              const eligible = matches.filter(([, board]) => typeof rootOwnerId === 'string'
                && board.payload?.ownerUserId === rootOwnerId
                && ['owner', 'editor'].includes(boardRole(board)));
              return eligible.find(([id]) => id === key)
                || eligible.find(([, board]) => !requestBoard || board.shared === requestBoard.shared)
                || eligible[0];
            });
            const accessDenied = affectedEntries.some((entry) => {
              const board = entry?.[1];
              if (!board) return true;
              if (sent.kind === 'edit' || board === requestBoard) return !boardAllowed(board);
              return !['owner', 'editor'].includes(boardRole(board));
            });
            if (accessDenied) throw Object.assign(new Error('Board access changed. Your pending edits are kept for recovery.'), { status: 403 });
            const namespace = requestBoard?.shared ? 'shared-boards' : 'boards';
            const requiresDurableRequest = isQuickNoteTransfer || Boolean(sent.positionFollowup)
              || Boolean(sent.deferredPositionFollowup) || sent.durablePositionOnly === true
              || operations.some(operation => isCommentOperationType(operation.type)
                || [COLUMN_CONVERSION_OPERATION, NOTE_CONVERSION_OPERATION, 'labels.createAndAssign'].includes(operation.type));
            const canSend = () => {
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
                ? `/api/account/quick-notes/${encodeURIComponent(sent.quickNoteSourceId)}/transfer`
                : `/api/${namespace}/${encodeURIComponent(requestId)}/operations`,
              sent.body, canSend
            );
            if (!result) { rescheduleAfterFlight = true; break; }
            accept(result, sent);
            update();
          } catch (cause) {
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
          drainRemote();
          emit();
          if (rescheduleAfterFlight && active && status !== 'conflict' && interactionTokens.size === 0 && (flight || dirty())) schedule();
        });
      return running;
    },
    retryPending() {
      if (!store.canRetryPending || protocolBlocked) return Promise.resolve(false);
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
      const recovery = recoveryInvalid
        ? invalidRecoveryRaw || ''
        : JSON.stringify({
          version: RECOVERY_VERSION, protocolVersion: BOARD_OPERATION_PROTOCOL_VERSION, protocolBlocked,
          boards: [...boards], flight, status, error, past, future
        }, null, 2);
      const blob = new Blob([recovery], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = 'milaboard-unsaved-work.json'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    async discardAndReload() {
      if (recovering || running || historyBusy || interactionTokens.size > 0) return;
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
        const payloads = [];
        const fetchedKeys = new Set();
        for (const [id, board] of boards) {
          const key = boardKey(id);
          if (fetchedKeys.has(key)) continue;
          fetchedKeys.add(key);
          try {
            const payload = await api.get(`/api/${id.startsWith('shared:') ? 'shared-boards' : 'boards'}/${encodeURIComponent(board.requestId || id)}`);
            payloads.push([key, payload]);
          } catch (cause) {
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
            cloneSources: {}, commentCloneSources: {}, labelCloneSources: {}, syncedNoteCopies: {}
          };
          boards.set(key, board);
          refreshDirty(key, board);
        }
        status = 'saved'; error = ''; update();
      } catch (cause) { status = 'conflict'; error = cause.message; update(); }
      finally { recovering = false; }
    },
    start() {
      active = true;
      if (protocolBlocked) recheckBlockedProtocol();
      else if (flight || dirty()) schedule();
    },
    stop() { active = false; protocolCheckGeneration += 1; clearTimeout(timer); persist(true); },
    beforeUnload(event) {
      if (discardingForReload) return;
      if (!flight && !dirty() && interactionTokens.size === 0) return;
      persist(true); event.preventDefault(); event.returnValue = '';
    }
  };
  return store;
}

export function useOperationCoordinator({ authState, onUnauthorized }) {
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
