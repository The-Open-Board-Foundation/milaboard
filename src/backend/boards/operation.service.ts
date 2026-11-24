import { storedContainerTitle } from '../../shared/domain/containerContent';
import { randomUUID } from 'node:crypto';
import { getSyncedNoteGroupForNote, listSyncedNoteMembers, createSyncedNoteGroup, addSyncedNoteMember,
  updateSyncedNoteGroup, getSyncedNoteGroup, removeSyncedNoteMember, stripSyncedNoteProjection, MAX_SYNCED_NOTE_MEMBERS } from './synced-notes.repository';
import { getSyncedNoteSharedData, validateSyncedNoteSharedData, projectSyncedNoteData, isSyncedNoteMetadata } from '../../shared/domain/syncedNote';
import { db } from '../database/connection';
import { currentUtcTimestamp } from '../database/timestamp';
import { getBoardAccess, getSharedBoardPayload, resolveBoardForUser, sanitizeSharedPayload } from './access.service';
import { getOwnerPreviewFeedbackWriteAccess, ownerPreviewCommentContentIsLossless } from './public-links.service';
import { getBoardReferenceMetadata } from './content-counts.repository';
import { collectBoardReferenceIds } from '../../shared/domain/boardReferences';
import { getBoardPayload } from './board.service';
import { loadOwnerBoardGraph } from './board-graph.repository';
import { validateBoardItems } from '../validation';
import { isValidSyncDuplicatePrompt, validateItemData } from '../../shared/domain/itemValidation';
import { normalizeItemContent } from '../../shared/domain/itemContent';
import { collectAttachmentReferences } from '../../shared/domain/attachmentReferences';
import { matchesCrossOwnerLabelCopySnapshot } from '../../shared/domain/crossOwnerLabelCopy';
import { collectItemLabelIds, collectItemLabelReferences, isLabelableItemType } from '../../shared/domain/itemLabels';
import { validateLabelCloneOperation } from '../../shared/domain/labelClone';
import { isSafeCrossOwnerTodoCopyItem, matchesCrossOwnerTodoCopySnapshot, validateTodoSharedCloneOperation } from '../../shared/domain/todoSharedClone';
import { LABEL_CREATE_AND_ASSIGN_OPERATION, validateLabelCreateAndAssignOperation } from '../../shared/domain/labelCreateAndAssign';
import { createId } from '../../shared/id';
import { hasValidItemSection, itemSection, normalizeNewItemSection } from '../../shared/domain/itemSections';
import {
  MAX_BOARD_ITEMS,
  MAX_CLONE_SUBTREE_BOARDS,
  MAX_CLONE_SUBTREE_DATA_BYTES,
  MAX_CLONE_SUBTREE_DEPTH,
  MAX_CLONE_SUBTREE_ITEMS,
  MAX_OPERATION_RESULT_BYTES,
  MAX_OPERATIONS
} from '../../shared/domain/limits';
import { revisionLinksReach, recordUndoRevisionLinks, syncedRevisionLinksReach, recordSyncedRevisionLinks } from './history-revisions';
import { validateOperationGraph } from './operation-graph';
import { publishBoardChanges, collectSearchAccessRecipientsForBoards, publishSearchAccessChangesForBoards } from './realtime';
import { hierarchyAccessImpact } from './hierarchy-access-impact';
import { getActiveTrashRoot, listActiveOwnerTrash, listOwnerTrashRecordsForItems } from './trash.repository';
import { buildTrashPlacements, deriveTrashLifecycle, inverseTrashRecords, mapTrashRows } from './trash-lifecycle';
import { cloneBoardSubtrees, inspectBoardSubtrees } from './board-clone';
import { isValidBoardBackground, isValidBoardBackgroundOperation, parseBoardBackground } from '../../shared/domain/boardBackground';
import { getRandomStoredBoardColorPalette, parseBoardColorPalette } from '../../shared/domain/boardDefaultColorPalette';
import { assertEntityIdsAvailable, assertEntityIdsOwned, reserveEntityIds, listRetiredBoardIds } from './entity-ids.repository';
import { assertHistoryRevisionAvailable, assertNoRetiredHistoryReferences } from './history-protection';
import { projectBoardSearchDocuments } from '../search/search.repository';
import { syncAttachmentReferences } from '../files/attachment.service';
import { processAttachmentCleanupQueue } from '../files/file-storage';
import { collectAttachmentIdsFromSavedJson, queueUnreferencedTrashAttachments } from '../files/trash-attachment-cleanup';
import { applyCommentOperation, indexCommentThreads, resolveCommentOperationTarget, validateCommentThreadIntegrity } from './comment-operations';
import { isCommentOperationType, validateCommentOperation } from '../../shared/domain/commentOperations';
import { isItemReactionOperationType, stripItemReactions } from '../../shared/domain/itemReactions';
import { validateItemReactionOperation } from '../../shared/domain/itemReactions';
import { applyItemReactionOperation, validateItemReactionIntegrity } from './item-reactions';
import { applyTaskAssignmentCloneOperation, applyTaskAssignmentOperation, applyTaskCutOperation, applyTaskCutPasteOperation, collectTaskAssignmentNotificationChanges, validateTaskAssignmentIntegrity } from './task-assignments';
import { isTaskAssignmentCloneOperationType, isTaskAssignmentOperationType, isTaskCutOperationType, isTaskCutPasteOperationType, validateTaskAssignmentCloneOperation, validateTaskCutOperation, validateTaskCutPasteOperation } from '../../shared/domain/taskAssignments';
import { applyCommentCloneOperation } from './comment-clone';
import { canBeColumnCard, supportsAttachedComments, supportsItemReactions } from '../../shared/domain/itemTypes';
import { walkBoardItemTree } from '../../shared/domain/boardItems';
import { validateTrashRestoreOperation } from '../../shared/domain/trashRestore';
import { COLUMN_CONVERSION_OPERATION } from '../../shared/domain/columnConversion';
import { isItemTranslateOperation, translateItemPosition } from '../../shared/domain/itemTranslation';
import { applyColumnConversion } from './column-conversion';
import { containerMode, isContainerPlacement } from './container-mode';
import { recordBoardChangeNotifications, recordMentionNotifications, recordTaskAssignmentNotifications, retargetAttachedCommentMentionNotifications, retargetMentionNotifications, retargetTaskAssignmentNotifications } from './board-notifications';
import { reconcileTaskReminderNotifications, retargetDeliveredTaskReminderNotifications } from './task-reminder-notifications';
import { validateNoteContent } from '../../shared/domain/noteContent';
import { getNoteWidthFromGridUnits, NOTE_DEFAULT_WIDTH_GU } from '../../shared/domain/itemGeometry';
import { createInitialDocumentTitle } from '../../shared/domain/documentContent';
import { isValidCommentCreatorId } from '../../shared/domain/commentContent';
import { validateMentionCloneOperation, validMentionContextMapEntries } from '../../shared/domain/mentionClone';
import { collectItemMentionOccurrences } from '../../shared/domain/mentionOccurrences';
import { MAX_ITEM_DATA_BYTES } from '../../shared/domain/limits';
import { isTablePasteOperationType, validateTablePasteOperation } from '../../shared/domain/tablePaste';
import { applyTablePasteOperation, applyTablePasteUndoSnapshots } from './table-paste';
import { isValidMutationUndoGroup, sameMutationUndoGroup } from '../../shared/domain/undoGroup';
import {
  getQuickNoteForTransfer,
  markQuickNoteMoved,
  applyQuickNoteTransferEffect
} from '../quick-notes/quick-notes.service';
import { NOTE_CONVERT_TYPE_OPERATION } from '../../shared/domain/operationTypes';

const fail = (message: any, status = 409, code: any = undefined) => {
  throw Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
};
const object = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const entityIdPattern = /^[0-9A-Za-z_-]{1,128}$/;
const equal = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
const sameOperationJson = (left: any, right: any): any => {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((value, index) => sameOperationJson(value, right[index]));
  }
  if (!object(left) || !object(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every(key => Object.hasOwn(right, key) && sameOperationJson(left[key], right[key]));
};
const sameOperationList = (left: any, right: any) => Array.isArray(left) && Array.isArray(right)
  && sameOperationJson(left, right);
const content = (item: any, { topLevel = true }: any = {}) => ({ id: item.id, type: item.type, x: item.x, y: item.y,
  ...(topLevel ? { section: itemSection(item) } : {}), data: item.data });
const canonicalItemContent = (item: any) => {
  const normalized = normalizeItemContent(item);
  if (!normalized) fail('Invalid card content.', 400);
  return normalized;
};
const stampAttachedCommentCreators = (ctx: any) => {
  if (ctx.restore) return;
  const previousThreads = indexCommentThreads(ctx.before);
  for (const [id, entry] of indexCommentThreads(ctx.items)) {
    if (entry.kind !== 'attached-comment') continue;
    const restoredSnapshot = ctx.restoredItemSnapshots.get(id);
    if (restoredSnapshot) {
      const trustedCreatorId = restoredSnapshot.data?.creatorId;
      if (trustedCreatorId === undefined) {
        if (entry.item.data && Object.hasOwn(entry.item.data, 'creatorId')) {
          const data = { ...entry.item.data };
          delete data.creatorId;
          entry.item.data = data;
        }
      } else {
        entry.item.data = { ...entry.item.data, creatorId: trustedCreatorId };
      }
      continue;
    }
    const previous = previousThreads.get(id)?.item;
    if (!previous && ctx.restoredItemIds.has(id)) continue;
    const currentCreatorId = entry.item.data?.creatorId;
    if (previous) {
      const previousCreatorId = previous.data?.creatorId;
      if (previousCreatorId === undefined) {
        if (currentCreatorId !== undefined) fail('A comment thread creator cannot be changed.', 403);
      } else if (currentCreatorId !== undefined && currentCreatorId !== previousCreatorId) {
        fail('A comment thread creator cannot be changed.', 403);
      } else if (currentCreatorId === undefined) {
        entry.item.data = { ...entry.item.data, creatorId: previousCreatorId };
      }
      continue;
    }

    if (!isValidCommentCreatorId(ctx.actor)) fail('The authenticated actor has an invalid id.', 403);
    entry.item.data = { ...entry.item.data, creatorId: ctx.actor };
    const snapshot = ctx.trustedCloneSnapshots.get(id);
    if (snapshot?.type === 'comment') {
      const trustedSnapshot = canonicalItemContent({
        ...snapshot,
        data: { ...snapshot.data, creatorId: ctx.actor }
      });
      ctx.trustedCloneSnapshots.set(id, trustedSnapshot);
    }
  }
};
const integer = (value: any) => Number.isSafeInteger(value) && value >= 0;
const cards = (item: any) => item.type === 'column' && Array.isArray(item.data?.cards) ? item.data.cards : [];
function requireEditor(actor: any, boardId: any, { allowReadOnly = false }: any = {}) {
  const access: any = getBoardAccess(actor, boardId);
  if (!access || !['owner', 'editor'].includes(access.role)) fail('You cannot change this board.', 403);
  if (access.readOnly && !allowReadOnly) fail('This container is read-only.', 403);
  return access;
}

function resolveRoot(actor: any, requested: any, shared = false) {
  if (shared) return requested;
  const access: any = resolveBoardForUser(actor, requested);
  if (!access || access.role !== 'owner') fail('Board was not found.', 404);
  return access.boardId;
}

function isLocalSingleBoardBatch(body: any, root: any, transfer: any) {
  if (transfer || !Array.isArray(body.operations)) return false;
  const types = new Map<any, any>(db.query('SELECT id, type FROM board_items_v2 WHERE board_id = ?').all(root)
    .map((row: any) => [row.id, row.type]));
  for (const op of body.operations) {
    if (!object(op) || (op.boardId !== undefined && op.boardId !== root)) return false;
    if (op.type === 'item.create') {
      if (!op.item || ['board', 'column'].includes(op.item.type)) return false;
      types.set(op.item.id, op.item.type);
    } else if (op.type === 'item.patch' || op.type === 'item.delete') {
      if (['board', 'column'].includes(types.get(op.itemId)) || op.changes?.type !== undefined) return false;
    } else if (op.type === 'item.move') {
      if (op.toBoardId !== root || op.changes?.type !== undefined || ['board', 'column'].includes(types.get(op.itemId))) return false;
    } else if (op.type !== 'item.translate' && op.type !== 'item.reorder'
        && !isCommentOperationType(op.type) && !isItemReactionOperationType(op.type)
        && !isTaskAssignmentOperationType(op.type)) return false;
  }
  return true;
}

function loadContext(actor: any, root: any, owner: any, shared = false, scoped = false) {
  const { boards, items } = loadOwnerBoardGraph(db, owner, scoped ? [root] : undefined);
  if (scoped) {
    const ids = [...indexGraph(items).keys()];
    for (const id of ids) {
      const group = getSyncedNoteGroupForNote(id);
      if (!group) continue;
      const partners = db.query(`SELECT DISTINCT i.board_id FROM board_items_v2 i
        JOIN boards_v2 b ON b.id = i.board_id
        WHERE b.owner_user_id = ? AND (i.id IN (SELECT note_id FROM synced_note_members WHERE group_id = ?)
          OR (i.type = 'column' AND EXISTS (SELECT 1 FROM json_each(i.data, '$.cards') card
            JOIN synced_note_members m ON m.note_id = json_extract(card.value, '$.id') WHERE m.group_id = ?)))`)
        .all(owner, group.id, group.id).map((row: any) => row.board_id)
        .filter((id: any) => !items.has(id));
      if (partners.length) {
        const loaded = loadOwnerBoardGraph(db, owner, partners);
        for (const [boardId, rows] of loaded.items) items.set(boardId, rows);
      }
    }
  }
  const trashRecords = scoped ? new Map<any, any>() : mapTrashRows(listActiveOwnerTrash(db, owner));
  return { actor, root, owner, shared, scoped, boards, items, trashRecords,
    // Keep immutable before snapshots as references to the original rows. touch()
    // gives each mutated board its own rows and board record on first access.
    before: new Map<any, any>(items), beforeBoards: new Map<any, any>(boards), writableItems: new Set<any>(), writableBoards: new Set<any>(),
    touched: new Set<any>(), syncedOnlyBoards: new Set<any>(), syncedEffects: [] as any, pendingSyncedWrites: [] as any, syncedGroupIds: new Set<any>(), syncedNoteIds: new Set<any>(), restoredItemIds: new Set<any>(), restoredItemSnapshots: new Map<any, any>(), restoredTrashRoots: new Set<any>(),
    trustedCloneSnapshots: new Map<any, any>(), trustedCloneMentionSources: new Map<any, any>(), createdBoardIds: new Set<any>(), promotedContainerIds: new Set<any>(), attachmentRows: new Map<any, any>(),
    authorizedAttachmentSources: new Map<any, any>(), authorizedCommentMessages: new Map<any, any>(), authorizedAttachedCommentDeletes: new Set<any>(), authorizedAttachedCommentDetaches: new Set<any>(), authorizedItemReactions: new Map<any, any>(),
    authorizedTaskAssignments: new Map<any, any>(), authorizedTaskAssignmentVisibility: new Map<any, any>(), trustedCloneAccessBoards: new Map<any, any>(), restore: false };
}

function loadRelevantTrashRecords(ctx: any, beforeIndex: any, nextIndex: any) {
  const itemIds = new Set<any>();
  for (const id of beforeIndex.keys()) if (!nextIndex.has(id)) itemIds.add(id);
  for (const id of nextIndex.keys()) if (!beforeIndex.has(id)) itemIds.add(id);
  for (const key of ctx.restoreTrashRecords?.keys() || []) {
    const itemId = key.split('\u0000')[1];
    if (itemId) itemIds.add(itemId);
  }
  if (!itemIds.size) return;
  const rows = listOwnerTrashRecordsForItems(db, ctx.owner, [...itemIds]);
  for (const [key, record] of mapTrashRows(rows)) {
    if (!ctx.trashRecords.has(key)) ctx.trashRecords.set(key, record);
  }
}

const labelIdsOf = (item: any) => isLabelableItemType(item) && Array.isArray(item.data?.labels)
  ? item.data.labels : [];

function trustedLabelSnapshotFor(ctx: any, itemId: any, labelId: any, currentLabels: any) {
  const candidates = [ctx.trustedCloneSnapshots.get(itemId), ctx.trustedLabelCloneSnapshots?.get(itemId),
    ctx.restoredItemSnapshots.get(itemId)];
  const records = ctx.restoredItemIds.has(itemId)
    ? [...(ctx.trashRecords?.values?.() || []), ...(ctx.restoreTrashRecords?.values?.() || [])]
    : [];
  for (const record of records) {
    if (record?.item_id !== itemId || !record.payload_json) continue;
    try { candidates.push(JSON.parse(record.payload_json)); } catch { /* Ignore malformed, untrusted trash data. */ }
  }
  return candidates.some(candidate => isLabelableItemType(candidate)
    && Array.isArray(candidate.data?.labels)
    && equal(candidate.data.labels, currentLabels)
    && candidate.data.labels.includes(labelId)
    && currentLabels.includes(labelId));
}

function canReuseVisibleLabelReference(actorId: any, labelId: any, cache: any) {
  if (cache.has(labelId)) return cache.get(labelId);
  const active = db.query('SELECT 1 FROM label_catalog WHERE id = ? AND deleted_at IS NULL').get(labelId);
  if (!active) { cache.set(labelId, false); return false; }
  const candidates = db.query(`SELECT DISTINCT board_id FROM board_items_v2
    WHERE instr(data, ?) > 0`).all(JSON.stringify(labelId));
  for (const { board_id: boardId } of candidates) {
    const access = getBoardAccess(actorId, boardId);
    if (!access || access.trashed) continue;
    const rows = db.query('SELECT id, type, data FROM board_items_v2 WHERE board_id = ? ORDER BY position').all(boardId);
    const items = rows.flatMap(row => {
      try { return [{ id: row.id, type: row.type, data: JSON.parse(row.data) }]; }
      catch { return []; }
    });
    if (collectItemLabelIds(items).has(labelId)) { cache.set(labelId, true); return true; }
  }
  cache.set(labelId, false);
  return false;
}

function validateLinkLabelReferences(ctx: any, beforeIndex: any, nextIndex: any) {
  if (ctx.restore) return;
  const refs = [...ctx.touched].flatMap(boardId =>
    collectItemLabelReferences(ctx.items.get(boardId) || []));
  const added: any[] = [];
  for (const ref of refs) {
    const next = nextIndex.get(ref.itemId)?.item;
    const previous = beforeIndex.get(ref.itemId)?.item;
    if (labelIdsOf(previous).includes(ref.labelId)) continue;
    if (trustedLabelSnapshotFor(ctx, ref.itemId, ref.labelId, labelIdsOf(next))) continue;
    added.push(ref.labelId);
  }
  const ids = [...new Set<any>(added)];
  const activeOwned = new Set<any>();
  const visibleReferenceCache = new Map<any, any>();
  for (let start = 0; start < ids.length; start += 400) {
    const batch = ids.slice(start, start + 400);
    if (!batch.length) continue;
    const rows = db.query(`SELECT id FROM label_catalog
      WHERE creator_user_id = ? AND deleted_at IS NULL AND id IN (${batch.map(() => '?').join(',')})`)
      .all(ctx.actor, ...batch);
    for (const row of rows) activeOwned.add(row.id);
  }
  if (ids.some(id => !activeOwned.has(id)
      && !canReuseVisibleLabelReference(ctx.actor, id, visibleReferenceCache))) {
    fail('The label is not available for this item.', 403);
  }
}

function getSavedSourceLabelItem(ctx: any, sourceBoardId: any, sourceItemId: any, expectedRevision: any) {
  const access = getBoardAccess(ctx.actor, sourceBoardId);
  if (!access || access.trashed) fail('The copied item source is not available.', 403);
  let revision;
  let rows;
  if (ctx.before.has(sourceBoardId)) {
    revision = ctx.beforeBoards.get(sourceBoardId)?.revision;
    rows = ctx.before.get(sourceBoardId) || [];
  } else {
    const board = db.query('SELECT revision FROM boards_v2 WHERE id = ?').get(sourceBoardId);
    revision = board?.revision;
    rows = db.query(`SELECT id, type, x, y, section, data, revision FROM board_items_v2
      WHERE board_id = ? ORDER BY position`).all(sourceBoardId).flatMap(row => {
      try { return [{ ...row, data: JSON.parse(row.data) }]; }
      catch { return []; }
    });
  }
  if (!Number.isSafeInteger(revision) || revision !== expectedRevision) {
    fail('The copied item source changed. Reload the source before copying it.', 409);
  }
  const source = [...walkBoardItemTree(rows)].find(entry => entry.item?.id === sourceItemId
    && isLabelableItemType(entry.item));
  if (!source) fail('The copied item source is not available.', 404);
  return source;
}

function getSavedSourceTodoItem(ctx: any, sourceBoardId: any, sourceItemId: any, expectedRevision: any) {
  const access: any = getBoardAccess(ctx.actor, sourceBoardId);
  if (!access || access.trashed) fail('The copied To-do source is not available.', 403);
  const board = db.query('SELECT revision FROM boards_v2 WHERE id = ?').get(sourceBoardId);
  if (!Number.isSafeInteger(board?.revision) || board.revision !== expectedRevision) {
    fail('The copied To-do source changed. Copy it again.', 409);
  }
  const rows = db.query(`SELECT id, type, x, y, section, data, revision FROM board_items_v2
    WHERE board_id = ? ORDER BY position`).all(sourceBoardId).flatMap(row => {
    try { return [{ ...row, data: JSON.parse(row.data) }]; }
    catch { return []; }
  });
  const source = [...walkBoardItemTree(rows)].find(entry => entry.item?.id === sourceItemId
    && entry.item?.type === 'todo');
  if (!source) fail('The copied To-do source is not available.', 404);
  return { ...source, ownerId: access.ownerId };
}

function applyTodoSharedCloneOperation(ctx: any, op: any, destinationBoardId: any) {
  const validationError = validateTodoSharedCloneOperation(op);
  if (validationError) fail(validationError, 400);
  if (op.boardId !== destinationBoardId || ctx.actor !== ctx.owner) {
    fail('Cross-owner To-do copies are available only on a Board owned by your account.', 403);
  }
  const beforeIndex = ctx.beforeGraphIndex ||= indexGraph(ctx.before);
  const currentIndex = indexGraph(ctx.items);
  ctx.todoCloneSourceBoardIds ||= new Set<any>();
  ctx.todoCloneTargets ||= new Set<any>();
  for (const source of op.sources) {
    if (ctx.todoCloneTargets.has(source.newItemId) || beforeIndex.has(source.newItemId)) {
      fail('A copied To-do target must be new.', 409);
    }
    const target = currentIndex.get(source.newItemId);
    if (!target || target.boardId !== destinationBoardId || target.item.type !== 'todo') {
      fail('The copied To-do target is missing.', 409);
    }
    const sourceAccess: any = getBoardAccess(ctx.actor, source.sourceBoardId);
    if (!sourceAccess || sourceAccess.trashed || sourceAccess.ownerId === ctx.owner) {
      fail('The shared To-do source is not available.', 403);
    }
    const sourcePlacement = getSavedSourceTodoItem(ctx, source.sourceBoardId, source.sourceItemId,
      op.sourceRevisions[source.sourceBoardId]);
    if (sourcePlacement.ownerId !== sourceAccess.ownerId
        || sourcePlacement.containerId !== (source.sourceContainerId ?? null)) {
      fail('The copied To-do moved from its source Column. Copy it again.', 409);
    }
    if (!isSafeCrossOwnerTodoCopyItem(sourcePlacement.item)
        || !isSafeCrossOwnerTodoCopyItem(target.item)
        || !matchesCrossOwnerTodoCopySnapshot(sourcePlacement.item, target.item, source.tasks)) {
      fail('The copied To-do changed or contains linked or collaborative content.', 403);
    }
    const sourceTasks = new Map<any, any>((sourcePlacement.item.data.tasks || []).map((task: any) => [task.id, task]));
    const targetTasks = new Map<any, any>((target.item.data.tasks || []).map((task: any) => [task.id, task]));
    for (const taskMapping of source.tasks) {
      const sourceTask = sourceTasks.get(taskMapping.sourceTaskId);
      const targetTask = targetTasks.get(taskMapping.targetTaskId);
      if (!sourceTask || !targetTask) fail('A copied To-do task changed. Copy it again.', 409);
      for (const userId of sourceTask.assigneeIds || []) {
        const assigneeAccess = getBoardAccess(userId, destinationBoardId);
        if (!assigneeAccess || assigneeAccess.ownerId !== ctx.owner || assigneeAccess.trashed) {
          fail('A task assignee cannot access this Board. Invite the assignee or remove the assignment before copying.', 403);
        }
      }
    }
    const reactionFreeTarget = stripItemReactions(target.item);
    target.item.data = reactionFreeTarget.data;
    ctx.trustedCloneSnapshots.set(target.item.id, canonicalItemContent(structuredClone(target.item)));
    ctx.todoCloneTargets.add(source.newItemId);
    ctx.todoCloneSourceBoardIds.add(source.sourceBoardId);
  }
}

function applyLabelCloneOperation(ctx: any, op: any, destinationBoardId: any) {
  const validationError = validateLabelCloneOperation(op);
  if (validationError) fail(validationError, 400);
  if (op.boardId !== destinationBoardId) fail('The label-copy destination is invalid.', 400);
  const beforeIndex = ctx.beforeGraphIndex ||= indexGraph(ctx.before);
  const currentIndex = indexGraph(ctx.items);
  ctx.labelCloneSourceBoardIds ||= new Set<any>();
  ctx.labelCloneTargets ||= new Set<any>();
  for (const source of op.sources) {
    if (ctx.labelCloneTargets.has(source.newItemId) || beforeIndex.has(source.newItemId)) {
      fail('A copied label target must be new.', 409);
    }
    const target = currentIndex.get(source.newItemId);
    if (!target || target.boardId !== destinationBoardId || !isLabelableItemType(target.item)) {
      fail('A copied label target is missing.', 409);
    }
    const sourceAccess: any = getBoardAccess(ctx.actor, source.sourceBoardId);
    if (!sourceAccess || sourceAccess.trashed) fail('The copied item source is not available.', 403);
    const isCrossOwner = sourceAccess.ownerId !== ctx.owner;
    if (isCrossOwner && ctx.actor !== ctx.owner) {
      fail('Cross-owner label copies are available only in a Board owned by your account.', 403);
    }
    const sourcePlacement = getSavedSourceLabelItem(ctx, source.sourceBoardId, source.sourceItemId,
      op.sourceRevisions[source.sourceBoardId]);
    if (isCrossOwner && sourcePlacement.containerId !== (source.sourceContainerId ?? null)) {
      fail('The copied item moved from its source Column. Copy it again.', 409);
    }
    const sourceItem = sourcePlacement.item;
    const sourceLabels = Array.isArray(sourceItem.data?.labels) ? sourceItem.data.labels : [];
    const targetLabels = Array.isArray(target.item.data?.labels) ? target.item.data.labels : [];
    if (!equal(sourceLabels, targetLabels)) fail('The copied item labels do not match the saved source.', 403);
    if (isCrossOwner && !matchesCrossOwnerLabelCopySnapshot(sourceItem, target.item)) {
      fail('The copied item changed or contains linked or collaborative content.', 403);
    }
    ctx.labelCloneTargets.add(source.newItemId);
    ctx.trustedLabelCloneSnapshots ||= new Map<any, any>();
    ctx.trustedLabelCloneSnapshots.set(source.newItemId, structuredClone(target.item));
    ctx.labelCloneSourceBoardIds.add(source.sourceBoardId);
  }
}

const labelCatalogColumns = ['id', 'creator_user_id', 'name', 'color', 'created_at', 'updated_at', 'deleted_at'];
const validLabelCatalogRow = (row: any) => object(row)
  && Object.keys(row).length === labelCatalogColumns.length
  && labelCatalogColumns.every(key => Object.hasOwn(row, key))
  && typeof row.id === 'string' && /^lbl_[0-9A-Za-z_-]{1,128}$/.test(row.id)
  && typeof row.creator_user_id === 'string' && typeof row.name === 'string'
  && row.name.length >= 1 && row.name.length <= 30
  && typeof row.color === 'string' && /^#[\da-f]{6}$/i.test(row.color)
  && typeof row.created_at === 'string' && typeof row.updated_at === 'string'
  && (row.deleted_at === null || typeof row.deleted_at === 'string');

const labelRow = (row: any) => ({
  id: row.id,
  creator_user_id: row.creator_user_id,
  name: row.name,
  color: row.color,
  created_at: row.created_at,
  updated_at: row.updated_at,
  deleted_at: row.deleted_at
});

const labelDto = (row: any) => ({ id: row.id, name: row.name, color: row.color,
  creatorId: row.creator_user_id, createdAt: row.created_at, updatedAt: row.updated_at, readOnly: false });

function applyLabelCreateAndAssign(ctx: any, op: any) {
  const error = validateLabelCreateAndAssignOperation(op);
  if (error) fail(error, 400);
  if (op.boardId !== ctx.root) fail('The new label must be assigned on the root board.', 400);
  const index = indexGraph(ctx.items);
  const targets = op.targets.map((target: any) => {
    const place = index.get(target.itemId);
    if (!place || place.boardId !== ctx.root || !isLabelableItemType(place.item)
        || (place.containerId || undefined) !== target.containerId) {
      fail('Every label target must be a current labelable item on the root board.', 400);
    }
    return place.item;
  });

  let id;
  do { id = `lbl_${createId(24)}`; }
  while (db.query('SELECT 1 FROM label_catalog WHERE id = ?').get(id));
  const timestamp = new Date().toISOString();
  const created = { id, creator_user_id: ctx.actor, name: op.label.name.trim(),
    color: op.label.color.toLowerCase(), created_at: timestamp, updated_at: timestamp, deleted_at: null as any };
  db.query(`INSERT INTO label_catalog (id, creator_user_id, name, color, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(created.id, created.creator_user_id, created.name,
    created.color, created.created_at, created.updated_at);
  for (const item of targets) {
    const labels = Array.isArray(item.data?.labels) ? item.data.labels : [];
    item.data = { ...item.data, labels: [...labels, id] };
  }
  ctx.labelEffects ||= [];
  ctx.labelEffects.push({ expectedRow: labelRow(created), restoreRow: null });
  ctx.createdLabel = labelDto(created);
  ctx.changedLabelIds = [id];
}

function applyLabelEffects(ctx: any, effects: any) {
  if (!Array.isArray(effects) || effects.length > 1) fail('The saved label undo record is invalid.', 409);
  const inverseEffects: any[] = [];
  for (const effect of effects) {
    if (!object(effect) || Object.keys(effect).some(key => !['expectedRow', 'restoreRow'].includes(key))
        || !validLabelCatalogRow(effect.expectedRow)
        || (effect.restoreRow !== null && !validLabelCatalogRow(effect.restoreRow))
        || effect.expectedRow.creator_user_id !== ctx.actor
        || (effect.restoreRow === null && effect.expectedRow.deleted_at !== null)
        || (effect.restoreRow !== null && (effect.restoreRow.id !== effect.expectedRow.id
          || effect.restoreRow.creator_user_id !== ctx.actor
          || effect.restoreRow.deleted_at !== null || effect.expectedRow.deleted_at === null))) {
      fail('The saved label undo record is invalid.', 409);
    }
    const expected = labelRow(effect.expectedRow);
    const currentRow = db.query(`SELECT id, creator_user_id, name, color, created_at, updated_at, deleted_at
      FROM label_catalog WHERE id = ?`).get(expected.id);
    if (!currentRow || !equal(labelRow(currentRow), expected)) fail('The label changed after this operation.', 409);

    let next;
    if (effect.restoreRow === null) {
      const timestamp = new Date().toISOString();
      next = { ...expected, updated_at: timestamp, deleted_at: timestamp };
    } else {
      next = labelRow(effect.restoreRow);
    }
    const updated = db.query(`UPDATE label_catalog SET name = ?, color = ?, created_at = ?, updated_at = ?, deleted_at = ?
      WHERE id = ? AND creator_user_id = ? AND name = ? AND color = ? AND created_at = ? AND updated_at = ?
        AND deleted_at IS ?`)
      .run(next.name, next.color, next.created_at, next.updated_at, next.deleted_at,
        expected.id, expected.creator_user_id, expected.name, expected.color, expected.created_at,
        expected.updated_at, expected.deleted_at);
    if (updated.changes !== 1) fail('The label changed after this operation.', 409);
    inverseEffects.push({ expectedRow: next, restoreRow: expected.deleted_at === null ? expected : null });
    ctx.changedLabelIds ||= [];
    if (!ctx.changedLabelIds.includes(expected.id)) ctx.changedLabelIds.push(expected.id);
  }
  ctx.labelEffects = inverseEffects;
}

function operationBoardId(ctx: any, requested: any) {
  if (ctx.shared) {
    if (ctx.boards.has(requested)) return requested;
    fail('Board was not found.', 404);
  }
  const access: any = resolveBoardForUser(ctx.actor, requested);
  if (!access || access.ownerId !== ctx.owner || access.role !== 'owner' || !ctx.boards.has(access.boardId)) {
    fail('Board was not found.', 404);
  }
  return access.boardId;
}

function touch(ctx: any, boardId: any, body: any, { allowReadOnly = false }: any = {}) {
  let board = ctx.boards.get(boardId);
  if (!board) fail('Board was not found.', 404);
  const access: any = requireEditor(ctx.actor, board.id, { allowReadOnly });
  if (access.ownerId !== ctx.owner) fail('Moves between different owners are not supported.');
  const expected = board.id === ctx.root ? body.baseRevision : body.boardRevisions?.[board.id];
  if (!integer(expected)) fail('An expected revision is required for every board.', 400);
  if (board.revision !== expected) fail('The board has changed. Download your work, then reload the saved boards.');
  if (!ctx.writableBoards.has(boardId)) {
    board = { ...board };
    ctx.boards.set(boardId, board);
    ctx.writableBoards.add(boardId);
  }
  if (!ctx.writableItems.has(boardId)) {
    ctx.items.set(boardId, structuredClone(ctx.items.get(boardId)));
    ctx.writableItems.add(boardId);
  }
  ctx.touched.add(boardId);
  ctx.syncedOnlyBoards.delete(boardId);
  return board;
}

function originalItem(ctx: any, boardId: any, id: any, expected: any) {
  const item = ctx.before.get(boardId)?.find((row: any) => row.id === id);
  if (!item) fail('The item was deleted or moved. Reload the saved boards.');
  if (!integer(expected)) fail('An expected item revision is required.', 400);
  if (item.revision !== expected) fail('The item has changed. Reload the saved boards.');
  return item;
}

function hasSyncedMetadata(item: any) {
  if (!object(item)) return false;
  const data = object(item.data) ? item.data : {};
  if (Object.hasOwn(data, 'syncedNote')) return true;
  return item.type === 'column' && Array.isArray(data.cards) && data.cards.some(hasSyncedMetadata);
}

function validatePatchSyncedMetadata(item: any) {
  if (!object(item)) return;
  const group = ['note', 'document'].includes(item.type) ? getSyncedNoteGroupForNote(item.id) : null;
  const metadata = item.data?.syncedNote;
  if (metadata !== undefined) {
    if (!group || !isSyncedNoteMetadata(metadata) || metadata.groupId !== group.id || metadata.revision > group.revision) {
      fail('Synced note metadata is read-only.', 400);
    }
  }
  if (item.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(validatePatchSyncedMetadata);
}

function validateGroupedSharedPatch(item: any) {
  if (!object(item)) return;
  const group = typeof item.id === 'string' ? getSyncedNoteGroupForNote(item.id) : null;
  if (group && item.type !== group.item_type) fail('A synced note cannot change type.');
  if (['note', 'document'].includes(item.type)) {
    const data = object(item.data) ? item.data : {};
    if (group) {
      const canonical = JSON.parse(group.shared_data);
      for (const key of ['content', 'color', 'backgroundColor', ...(item.type === 'document' ? ['title'] : [])]) {
        if (Object.hasOwn(data, key) && !equal(data[key], canonical[key])) fail('Use note.sharedPatch to edit synced note content.');
      }
      if (Object.hasOwn(data, 'text')) fail('Use note.sharedPatch to edit synced note content.');
    }
  }
  if (item.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(validateGroupedSharedPatch);
}

function patchItem(item: any, changes: any) {
  if (!object(changes) || Object.keys(changes).some(key => !['type', 'x', 'y', 'section', 'data'].includes(key))) {
    fail('Invalid item changes.', 400);
  }
  return { ...item, ...structuredClone(changes) };
}

function indexGraph(items: any) {
  const result = new Map<any, any>();
  for (const [boardId, rows] of items) for (const row of rows) {
    result.set(row.id, { item: row, boardId, containerId: null, revision: row.revision });
    for (const card of cards(row)) {
      if (!object(card) || typeof card.id !== 'string' || !object(card.data)) fail('Invalid column card.', 400);
      result.set(card.id, { item: card, boardId, containerId: row.id, revision: row.revision });
    }
  }
  return result;
}

function attachedCommentMentionMoves(beforeIndex: any, nextIndex: any) {
  const beforeByKey = new Map<any, any>();
  const afterByKey = new Map<any, any>();
  const collect = (index: any, result: any) => {
    for (const [itemId, placement] of index) {
      for (const occurrence of collectItemMentionOccurrences(placement.item)) {
        if (occurrence.contextType !== 'comment' || !occurrence.threadId) continue;
        const key = [occurrence.userId, occurrence.contextId, occurrence.threadId].join('\u0000');
        const entries = result.get(key) || [];
        entries.push({ itemId, placement, occurrence });
        result.set(key, entries);
      }
    }
  };
  collect(beforeIndex, beforeByKey);
  collect(nextIndex, afterByKey);

  const moves: any[] = [];
  const suppressCounts = new Map<any, any>();
  for (const [key, beforeEntries] of beforeByKey) {
    const afterEntries = afterByKey.get(key) || [];
    const used = new Set<any>();
    for (const previous of beforeEntries) {
      const targetIndex = afterEntries.findIndex((entry: any, index: any) => !used.has(index));
      if (targetIndex < 0) continue;
      used.add(targetIndex);
      const next = afterEntries[targetIndex];
      if (previous.itemId === next.itemId && previous.occurrence.taskId === next.occurrence.taskId
          && previous.placement.boardId === next.placement.boardId
          && previous.placement.containerId === next.placement.containerId) continue;
      moves.push({ userId: previous.occurrence.userId,
        contextId: previous.occurrence.contextId, threadId: previous.occurrence.threadId,
        fromBoardId: previous.placement.boardId, fromItemId: previous.itemId,
        fromTaskId: previous.occurrence.taskId || null,
        toBoardId: next.placement.boardId, toItemId: next.itemId,
        toContainerId: next.placement.containerId, toTaskId: next.occurrence.taskId || null });
      const suppressKey = [next.itemId, next.occurrence.userId, next.occurrence.contextId,
        next.occurrence.threadId, next.occurrence.taskId || ''].join('\u0000');
      suppressCounts.set(suppressKey, (suppressCounts.get(suppressKey) || 0) + 1);
    }
  }
  return { moves, suppressCounts };
}

function attachedCommentMessageChanges(beforeIndex: any, nextIndex: any) {
  const collect = (index: any) => {
    const messages = new Map<any, any>();
    for (const [itemId, placement] of index) {
      const addThread = (thread: any, location: any) => {
        if (thread?.type !== 'comment' || typeof thread.id !== 'string'
            || !Array.isArray(thread.data?.messages)) return;
        for (const message of thread.data.messages) {
          if (typeof message?.id !== 'string') continue;
          const key = `${thread.id}\u0000${message.id}`;
          messages.set(key, { threadId: thread.id, contextId: message.id,
            boardId: placement.boardId, ...location,
            taskId: location.taskId || null });
        }
      };
      if (placement.item.type === 'comment') {
        addThread(placement.item, { itemId: placement.item.id,
          containerId: placement.containerId, taskId: null });
      }
      for (const thread of placement.item.data?.attachedComments || []) {
        addThread(thread, { itemId, containerId: placement.containerId, taskId: thread.taskId });
      }
    }
    return messages;
  };
  const before = collect(beforeIndex);
  const after = collect(nextIndex);
  const changes: any[] = [];
  for (const [key, previous] of before) {
    const next = after.get(key);
    if (!next) {
      changes.push({ fromBoardId: previous.boardId, fromItemId: previous.itemId,
        fromTaskId: previous.taskId, contextId: previous.contextId, threadId: previous.threadId,
        deleted: true });
      continue;
    }
    if (previous.boardId === next.boardId && previous.itemId === next.itemId
        && previous.containerId === next.containerId && previous.taskId === next.taskId) continue;
    changes.push({ fromBoardId: previous.boardId, fromItemId: previous.itemId,
      fromTaskId: previous.taskId, contextId: previous.contextId, threadId: previous.threadId,
      toBoardId: next.boardId, toItemId: next.itemId,
      toContainerId: next.containerId, toTaskId: next.taskId });
  }
  return changes;
}

function newMentionOccurrences(ctx: any, beforeIndex: any, nextIndex: any, movedCommentMentionCounts = new Map<any, any>()) {
  if (ctx.restore) return [];
  const added: any[] = [];
  for (const [itemId, placement] of nextIndex) {
    const previous = beforeIndex.get(itemId);
    const oldOccurrences = previous ? collectItemMentionOccurrences(previous.item) : [];
    const trustedClone = ctx.trustedCloneMentionSources?.get(itemId);
    const sourcePlacement = trustedClone ? { item: trustedClone.snapshot } : null;
    const copiedOccurrences = sourcePlacement ? collectItemMentionOccurrences(sourcePlacement.item) : [];
    const countByKey = (occurrences: any) => {
      const counts = new Map<any, any>();
      for (const occurrence of occurrences) {
        const key = [occurrence.userId, occurrence.contextType, occurrence.contextId].join('\u0000');
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      return counts;
    };
    const oldCounts = countByKey(oldOccurrences);
    const mappedCopiedOccurrences = copiedOccurrences.map(occurrence => {
      const mapId = (id: any) => trustedClone.sourceToNewIds.get(id) || id;
      return { ...occurrence, contextId: mapId(occurrence.contextId),
        ...(occurrence.threadId ? { threadId: mapId(occurrence.threadId) } : {}),
        ...(occurrence.taskId ? { taskId: mapId(occurrence.taskId) } : {}) };
    }).filter(Boolean);
    const copiedCounts = countByKey(mappedCopiedOccurrences);
    const seenCounts = new Map<any, any>();
    for (const occurrence of collectItemMentionOccurrences(placement.item)) {
      const key = [occurrence.userId, occurrence.contextType, occurrence.contextId].join('\u0000');
      const index = seenCounts.get(key) || 0;
      seenCounts.set(key, index + 1);
      if (index < (oldCounts.get(key) || 0) || index < (copiedCounts.get(key) || 0)) continue;
      if (occurrence.contextType === 'comment' && occurrence.threadId) {
        const moveKey = [itemId, occurrence.userId, occurrence.contextId, occurrence.threadId,
          occurrence.taskId || ''].join('\u0000');
        const movedCount = movedCommentMentionCounts.get(moveKey) || 0;
        if (movedCount > 0) {
          movedCommentMentionCounts.set(moveKey, movedCount - 1);
          continue;
        }
      }
      added.push({ boardId: placement.boardId, itemId, containerId: placement.containerId,
        ...occurrence });
    }
  }
  return added;
}

function collectEntityEntries(itemsByBoard: any, boards: any) {
  const entries = new Map<any, any>();
  const add = (id: any, kind: any) => {
    if (typeof id !== 'string' || !id) fail('An entity ID is invalid.', 400);
    const previous = entries.get(id);
    if (previous && (kind !== 'board' || previous !== 'board')) fail('Entity IDs must be unique.', 409);
    entries.set(id, kind);
  };
  for (const board of boards.values()) add(board.id, 'board');
  const seen = new WeakSet();
  const visit = (entity: any, kindOverride: any = null) => {
    if (!object(entity) || seen.has(entity)) return;
    seen.add(entity);
    const kind = kindOverride || (entity.type === 'board' || isContainerPlacement(entity, boards.get(entity.id)) ? 'board' : 'item');
    if (entity.id !== undefined) add(entity.id, kind);
    const data = object(entity.data) ? entity.data : null;
    const childCards = Array.isArray(data?.cards) ? data.cards : Array.isArray(entity.cards) ? entity.cards : [];
    for (const card of childCards) visit(card);
    if (supportsAttachedComments(entity) && Array.isArray(data?.attachedComments)) {
      for (const thread of data.attachedComments) visit(thread);
    }
  };
  for (const rows of itemsByBoard.values()) for (const item of rows || []) visit(item);
  return entries;
}

function boardItemPlacements(itemsByBoard: any) {
  const placements = new Map<any, any>();
  const add = (item: any, boardId: any, containerId: any = null) => {
    if (item.type !== 'board') return;
    const rows = placements.get(item.id) || [];
    rows.push({ boardId, containerId, item });
    placements.set(item.id, rows);
  };
  for (const [boardId, rows] of itemsByBoard) for (const row of rows) {
    add(row, boardId);
    for (const card of cards(row)) add(card, boardId, row.id);
  }
  return placements;
}

function applyBoardClone(ctx: any, op: any) {
  if (!Array.isArray(op.sources) || !op.sources.length || op.sources.length > MAX_CLONE_SUBTREE_BOARDS
      || !object(op.sourceRevisions) || Object.keys(op.sourceRevisions).length > MAX_CLONE_SUBTREE_BOARDS
      || Object.values<any>(op.sourceRevisions).some(revision => !integer(revision))) {
    fail('Invalid board clone request.', 400);
  }
  const requestedSources: any[] = [];
  const uniqueSources = new Map<any, any>();
  const seenNewIds = new Set<any>();
  const beforeIndex = ctx.beforeGraphIndex ||= indexGraph(ctx.before);
  const newPlacements = boardItemPlacements(ctx.items);
  for (const entry of op.sources) {
    if (!object(entry) || typeof entry.sourceBoardId !== 'string' || typeof entry.newBoardId !== 'string'
        || !entry.sourceBoardId || entry.sourceBoardId.length > 128 || !entry.newBoardId || entry.newBoardId.length > 128
        || seenNewIds.has(entry.newBoardId)) {
      fail('Invalid or duplicate board clone source.', 400);
    }
    seenNewIds.add(entry.newBoardId);
    if (ctx.beforeBoards.has(entry.newBoardId) || beforeIndex.has(entry.newBoardId)) fail('A new board ID is already in use.', 409);
    const placements = newPlacements.get(entry.newBoardId) || [];
    if (placements.length !== 1 || placements[0].item.type !== 'board' || beforeIndex.has(entry.newBoardId)) {
      fail('Create each new board card before cloning its contents.', 400);
    }
    const destination = placements[0].boardId;
    if (!ctx.touched.has(destination)) fail('A destination board must be edited in this batch before cloning.', 409);
    const target = ctx.boards.get(destination);
    const targetAccess = target && getBoardAccess(ctx.actor, target.id);
    if (!target || target.owner_user_id && target.owner_user_id !== ctx.owner || !targetAccess
        || targetAccess.ownerId !== ctx.owner || !['owner', 'editor'].includes(targetAccess.role) || targetAccess.readOnly) {
      fail('You cannot add a copied board to this destination.', 403);
    }
    let source = uniqueSources.get(entry.sourceBoardId);
    if (!source) {
      const sourceBoard = ctx.beforeBoards.get(entry.sourceBoardId);
      const access = sourceBoard && getBoardAccess(ctx.actor, sourceBoard.id);
      if (!sourceBoard || sourceBoard.kind !== 'board'
          || !access || access.ownerId !== ctx.owner || access.readOnly || access.trashed) {
        fail('A source board is not available for copying.', 403);
      }
      source = { sourceBoardId: entry.sourceBoardId };
      uniqueSources.set(entry.sourceBoardId, source);
    }
    requestedSources.push({ ...source, newBoardId: entry.newBoardId });
  }

  const traversal = inspectBoardSubtrees({
    rootBoardIds: [...uniqueSources.values()].map(source => source.sourceBoardId),
    boards: ctx.beforeBoards,
    itemsByBoard: ctx.before,
    readAccess: (boardId: any) => getBoardAccess(ctx.actor, boardId)
  });
  const revisionKeys = Object.keys(op.sourceRevisions);
  if (revisionKeys.length !== traversal.sourceRevisions.size
      || [...traversal.sourceRevisions].some(([stableId, revision]) => !Object.hasOwn(op.sourceRevisions, stableId)
        || op.sourceRevisions[stableId] !== revision)) {
    fail('A source board changed after the copy list was prepared.', 409);
  }
  const rootById = new Map<any, any>(traversal.roots.map(root => [root.boardId, root]));
  const occurrenceCounts = new Map<any, any>();
  const groups: any[] = [];
  for (const source of requestedSources) {
    const occurrence = occurrenceCounts.get(source.sourceBoardId) || 0;
    occurrenceCounts.set(source.sourceBoardId, occurrence + 1);
    groups[occurrence] ||= [];
    groups[occurrence].push(source);
  }
  const totalCounts = { boards: 0, items: 0, dataBytes: 0, maxDepth: 0 };
  for (const [sourceBoardId, occurrences] of occurrenceCounts) {
    const source = uniqueSources.get(sourceBoardId);
    const root = rootById.get(source.sourceBoardId);
    if (!root) fail('A selected source board is missing from the inspected graph.');
    totalCounts.boards += root.counts.boards * occurrences;
    totalCounts.items += root.counts.items * occurrences;
    totalCounts.dataBytes += root.counts.dataBytes * occurrences;
    totalCounts.maxDepth = Math.max(totalCounts.maxDepth, root.counts.maxDepth);
  }
  if (totalCounts.boards > MAX_CLONE_SUBTREE_BOARDS || totalCounts.items > MAX_CLONE_SUBTREE_ITEMS
      || totalCounts.dataBytes > MAX_CLONE_SUBTREE_DATA_BYTES || totalCounts.maxDepth > MAX_CLONE_SUBTREE_DEPTH) {
    fail('The selected copies exceed the board subtree limits.', 413);
  }

  let fallbackBoardMapping = new Map<any, any>();
  for (const group of groups) {
    const rootIds = new Set<any>(group.map((source: any) => source.sourceBoardId));
    const groupRoots = traversal.roots.filter(root => rootIds.has(root.boardId));
    const groupIds = groupRoots.flatMap(root => root.boardIds);
    const groupTraversal = {
      roots: groupRoots,
      boardIds: groupIds,
      sourceRevisions: new Map<any, any>(groupIds.map(boardId => {
        const sourceBoardId = ctx.beforeBoards.get(boardId)?.id;
        return [sourceBoardId, traversal.sourceRevisions.get(sourceBoardId)];
      })),
      counts: groupRoots.reduce((total, root) => ({
        boards: total.boards + root.counts.boards,
        items: total.items + root.counts.items,
        dataBytes: total.dataBytes + root.counts.dataBytes,
        maxDepth: Math.max(total.maxDepth, root.counts.maxDepth)
      }), { boards: 0, items: 0, dataBytes: 0, maxDepth: 0 })
    };
    const rootMapping = new Map<any, any>(group.map((source: any) => [source.sourceBoardId, source.newBoardId]));
    const destinationBoardBySourceBoard = new Map<any, any>();
    for (const root of groupTraversal.roots) {
      const clonedRootId = rootMapping.get(root.boardId);
      const rootPlacement = requestedSources.find(source => source.sourceBoardId === root.boardId
        && source.newBoardId === clonedRootId);
      const destinationBoardId = rootPlacement && newPlacements.get(rootPlacement.newBoardId)?.[0]?.boardId;
      if (!destinationBoardId) fail('A copied board has no valid destination.');
      for (const sourceBoardId of root.boardIds) destinationBoardBySourceBoard.set(sourceBoardId, destinationBoardId);
    }
    const assigneeAccessCache = new Map<any, any>();
    const cloned = cloneBoardSubtrees({
      traversal: groupTraversal,
      rootMapping,
      boards: ctx.beforeBoards,
      itemsByBoard: ctx.before,
      fallbackBoardMapping,
      filterTaskAssignees: (assigneeIds: any, sourceBoardId: any) => {
        const destinationBoardId = destinationBoardBySourceBoard.get(sourceBoardId);
        if (!destinationBoardId || !Array.isArray(assigneeIds)) return [];
        return assigneeIds.filter(userId => {
          const key = `${destinationBoardId}\u0000${userId}`;
          if (!assigneeAccessCache.has(key)) assigneeAccessCache.set(key, getBoardAccess(userId, destinationBoardId));
          const access = assigneeAccessCache.get(key);
          return Boolean(access && access.ownerId === ctx.owner && !access.trashed);
        });
      },
      freshId: () => {
        let id;
        do { id = createId(); } while (seenNewIds.has(id));
        return id;
      }
    });
    for (const [sourceBoardId, clonedBoardId] of cloned.sourceToNewBoards) {
      const destinationBoardId = destinationBoardBySourceBoard.get(sourceBoardId);
      if (!destinationBoardId) fail('A copied board has no valid destination.');
      ctx.trustedCloneAccessBoards.set(clonedBoardId, destinationBoardId);
    }
    for (const [boardId, board] of cloned.boards) {
      if (ctx.boards.has(boardId) || ctx.items.has(boardId)) fail('A generated board ID is already in use.', 409);
      const placement = newPlacements.get(boardId)?.[0];
      if (placement) {
        board.parentBoardId = placement.boardId;
        board.title = storedContainerTitle(placement.item.data?.label);
      }
      ctx.boards.set(boardId, board);
      ctx.items.set(boardId, cloned.items.get(boardId).map(canonicalItemContent));
      ctx.writableBoards.add(boardId);
      ctx.writableItems.add(boardId);
      ctx.touched.add(boardId);
    }
    for (const boardId of cloned.createdBoardIds) ctx.createdBoardIds.add(boardId);
    for (const [id, snapshot] of cloned.trustedItemSnapshots) ctx.trustedCloneSnapshots.set(id, canonicalItemContent(snapshot));
    // Keep the authorized source snapshot and regenerated entity IDs on the
    // server. The client clone request does not supply trusted mention counts.
    for (const sourceBoardId of groupIds) for (const sourceItem of ctx.before.get(sourceBoardId) || []) {
      for (const entry of walkBoardItemTree([sourceItem])) {
        const sourceItemId = entry.item?.id;
        const targetItemId = cloned.sourceToNewItems.get(sourceItemId);
        if (typeof sourceItemId !== 'string' || typeof targetItemId !== 'string' || !entry.item?.type) continue;
        ctx.trustedCloneMentionSources.set(targetItemId, {
          snapshot: canonicalItemContent(structuredClone(entry.item)), sourceToNewIds: cloned.sourceToNewItems
        });
      }
    }
    if (fallbackBoardMapping.size === 0) fallbackBoardMapping = cloned.sourceToNewBoards;
  }
  ctx.cloneSourceBoardIds = [...traversal.sourceRevisions.keys()];
}

function assertLiveOwnedBoardChain(ctx: any, boardId: any) {
  const placements = boardItemPlacements(ctx.before);
  const visited = new Set<any>();
  let current = ctx.beforeBoards.get(boardId);
  while (current) {
    if (visited.has(current.id) || current.owner_user_id !== ctx.owner || current.trashed_at) {
      fail('The template is not available.', 403);
    }
    visited.add(current.id);
    if (current.kind === 'home') {
      if (current.parentBoardId !== null) fail('The template is not available.', 403);
      return;
    }
    if (current.kind !== 'board' || !current.parentBoardId) fail('The template is not available.', 403);
    const parent = ctx.beforeBoards.get(current.parentBoardId);
    const found = placements.get(current.id) || [];
    if (!parent || found.length !== 1 || found[0].boardId !== parent.id) {
      fail('The template is not available.', 403);
    }
    current = parent;
  }
  fail('The template is not available.', 403);
}

function applyBoardTemplate(ctx: any, op: any) {
  if (ctx.shared || ctx.actor !== ctx.owner) fail('Only the board owner can apply a custom template.', 403);
  if (Object.keys(op).some(key => !['type', 'templateBoardId', 'sourceRevisions'].includes(key))
      || typeof op.templateBoardId !== 'string' || !entityIdPattern.test(op.templateBoardId)
      || !object(op.sourceRevisions) || !Object.keys(op.sourceRevisions).length
      || Object.keys(op.sourceRevisions).length > MAX_CLONE_SUBTREE_BOARDS
      || Object.entries<any>(op.sourceRevisions).some(([id, revision]) => !entityIdPattern.test(id) || !integer(revision))) {
    fail('Invalid template application.', 400);
  }

  const destinationId = ctx.root;
  const destination = ctx.boards.get(destinationId);
  const destinationAccess = destination && getBoardAccess(ctx.actor, destinationId);
  if (!destination || destination.kind !== 'board' || containerMode(destination) !== 'board'
      || destination.is_template || destination.trashed_at || !destinationAccess
      || destinationAccess.ownerId !== ctx.owner || destinationAccess.role !== 'owner'
      || destinationAccess.readOnly || destinationAccess.trashed) {
    fail('A custom template can only be applied to an active owner board.', 403);
  }
  if (op.templateBoardId === destinationId || (ctx.before.get(destinationId) || []).length !== 0) {
    fail('A custom template can only be applied to an empty board.', 409);
  }

  const template = ctx.beforeBoards.get(op.templateBoardId);
  const sourceAccess = template && getBoardAccess(ctx.actor, template.id);
  if (!template || template.kind !== 'board' || template.is_template !== 1
      || containerMode(template) !== 'board' || template.trashed_at || !sourceAccess
      || sourceAccess.ownerId !== ctx.owner || sourceAccess.role !== 'owner'
      || sourceAccess.readOnly || sourceAccess.trashed) {
    fail('The selected custom template is not available.', 403);
  }
  assertLiveOwnedBoardChain(ctx, template.id);

  const traversal = inspectBoardSubtrees({
    rootBoardIds: [template.id],
    boards: ctx.beforeBoards,
    itemsByBoard: ctx.before,
    readAccess: (id: any) => {
      const access = getBoardAccess(ctx.actor, id);
      return Boolean(access && access.ownerId === ctx.owner && access.role === 'owner'
        && !access.readOnly && !access.trashed);
    }
  });
  const revisionEntries = Object.entries<any>(op.sourceRevisions);
  if (revisionEntries.length !== traversal.sourceRevisions.size
      || [...traversal.sourceRevisions].some(([id, revision]) => op.sourceRevisions[id] !== revision)) {
    fail('The custom template changed. Reload the template list and try again.', 409);
  }

  const cloned = cloneBoardSubtrees({
    traversal,
    rootMapping: new Map<any, any>([[template.id, destinationId]]),
    allowExistingRootIds: new Set<any>([destinationId]),
    boards: ctx.beforeBoards,
    itemsByBoard: ctx.before,
    filterTaskAssignees: (assigneeIds: any) => Array.isArray(assigneeIds)
      ? assigneeIds.filter(userId => {
        const access = getBoardAccess(userId, destinationId);
        return Boolean(access && access.ownerId === ctx.owner && !access.trashed);
      }) : [],
    freshId: () => createId()
  });
  const clonedRoot = cloned.boards.get(destinationId);
  if (!clonedRoot || !Array.isArray(cloned.items.get(destinationId))) fail('The custom template could not be copied.');

  destination.background_json = clonedRoot.background_json;
  destination.default_color_palette_json = clonedRoot.default_color_palette_json ?? null;
  ctx.items.set(destinationId, cloned.items.get(destinationId).map(canonicalItemContent));
  ctx.writableItems.add(destinationId);
  ctx.touched.add(destinationId);
  for (const [boardId, board] of cloned.boards) {
    if (boardId === destinationId) continue;
    if (ctx.boards.has(boardId) || ctx.items.has(boardId)) fail('A generated board ID is already in use.', 409);
    ctx.boards.set(boardId, board);
    ctx.items.set(boardId, cloned.items.get(boardId).map(canonicalItemContent));
    ctx.writableBoards.add(boardId);
    ctx.writableItems.add(boardId);
    ctx.touched.add(boardId);
    ctx.createdBoardIds.add(boardId);
    ctx.trustedCloneAccessBoards.set(boardId, destinationId);
  }
  for (const [id, snapshot] of cloned.trustedItemSnapshots) {
    ctx.trustedCloneSnapshots.set(id, canonicalItemContent(snapshot));
  }
  for (const sourceBoardId of traversal.boardIds) {
    for (const sourceItem of ctx.before.get(sourceBoardId) || []) {
      for (const entry of walkBoardItemTree([sourceItem])) {
        const sourceItemId = entry.item?.id;
        const targetItemId = cloned.sourceToNewItems.get(sourceItemId);
        if (typeof sourceItemId !== 'string' || typeof targetItemId !== 'string' || !entry.item?.type) continue;
        ctx.trustedCloneMentionSources.set(targetItemId, {
          snapshot: canonicalItemContent(structuredClone(entry.item)), sourceToNewIds: cloned.sourceToNewItems
        });
      }
    }
  }
  ctx.cloneSourceBoardIds = [...traversal.sourceRevisions.keys()];
}

// Shared reads redact targets outside the actor's access. Preserve that
// server-side value when an editor changes another field on the shortcut.
function preserveShortcutTarget(previous: any, next: any) {
  if (previous?.type === 'shortcut' && next?.type === 'shortcut'
      && typeof previous.data?.targetBoardId === 'string'
      && !next.data?.targetBoardId) {
    next.data = { ...next.data, targetBoardId: previous.data.targetBoardId };
  }
  if (previous?.type === 'column' && next?.type === 'column') {
    const oldCards = new Map<any, any>(cards(previous).map((card: any) => [card.id, card]));
    next.data = { ...next.data, cards: cards(next).map((card: any) => preserveShortcutTarget(oldCards.get(card.id), card)) };
  }
  return next;
}

function insertAt(rows: any, item: any, position: any) {
  if (position !== undefined && (!integer(position) || position > MAX_BOARD_ITEMS)) fail('Invalid item position.', 400);
  rows.splice(Math.min(position ?? rows.length, rows.length), 0, item);
}

function loadTrashRestorePayload(ctx: any, boardId: any, itemId: any) {
  const record = getActiveTrashRoot(db, boardId, itemId);
  if (!record) fail('This item is no longer in trash.', 404);
  let payload;
  try { payload = JSON.parse(record.payload_json || 'null'); } catch { fail('The saved trash item is invalid.', 409); }
  if (!object(payload) || payload.id !== itemId) fail('The saved trash item is invalid.', 409);
  payload = canonicalItemContent(payload);
  const rootId = record.deletion_root_id || record.item_id;
  const groupKey = `${boardId}\u0000${rootId}`;
  if (ctx.restoredTrashRoots.has(groupKey)) fail('This item is already present.', 409);
  for (const restoredId of collectEntityEntries(new Map<any, any>([[boardId, [payload]]]), new Map<any, any>()).keys()) {
    ctx.restoredItemIds.add(restoredId);
  }
  for (const entry of walkBoardItemTree([payload])) {
    if (entry.kind === 'attached-comment') {
      ctx.restoredItemSnapshots.set(entry.item.id, content(entry.item, { topLevel: false }));
    }
  }
  ctx.restoredTrashRoots.add(groupKey);
  for (const member of ctx.trashRecords.values()) {
    const memberRootId = member.deletion_root_id || member.item_id;
    if (member.board_id !== boardId || member.trash_state !== 'active'
        || (memberRootId !== rootId && member.item_id !== rootId)) continue;
    ctx.restoredItemIds.add(member.item_id);
    try {
      const memberPayload = JSON.parse(member.payload_json || 'null');
      if (object(memberPayload)) ctx.restoredItemSnapshots.set(member.item_id,
        content(canonicalItemContent(memberPayload), { topLevel: !member.container_item_id }));
    } catch { fail('The saved trash item is invalid.', 409); }
  }
  return { record, payload };
}

function trustRestoredAttachmentRefs(ctx: any, destinationBoardId: any, destinationContainerId: any, payload: any) {
  ctx.trustedRestoreAttachmentRefs ||= new Set<any>();
  for (const ref of collectAttachmentReferences([payload])) {
    const containerId = destinationContainerId || ref.containerId || '';
    ctx.trustedRestoreAttachmentRefs.add(`${destinationBoardId}\u0000${ref.itemId}\u0000${containerId}\u0000${ref.attachmentId}`);
  }
}

function touchSyncedFanout(ctx: any, boardId: any) {
  if (!ctx.boards.has(boardId)) return fail('A synced note placement is no longer available.', 409);
  if (!ctx.writableBoards.has(boardId)) {
    ctx.boards.set(boardId, { ...ctx.boards.get(boardId) });
    ctx.writableBoards.add(boardId);
  }
  if (!ctx.writableItems.has(boardId)) {
    ctx.items.set(boardId, structuredClone(ctx.items.get(boardId)));
    ctx.writableItems.add(boardId);
  }
  if (!ctx.touched.has(boardId)) ctx.syncedOnlyBoards.add(boardId);
  ctx.touched.add(boardId);
}

function resolveSyncedPlacement(ctx: any, ref: any) {
  if (!object(ref) || Object.keys(ref).some(key => !['boardId', 'itemId', 'containerId'].includes(key)) || typeof ref.boardId !== 'string' || typeof ref.itemId !== 'string'
      || (ref.containerId !== undefined && typeof ref.containerId !== 'string')) fail('Invalid synced note placement.', 400);
  const boardId = operationBoardId(ctx, ref.boardId);
  const access: any = requireEditor(ctx.actor, boardId);
  if (access.ownerId !== ctx.owner) fail('Synced notes must belong to the same owner.');
  const entry = indexGraph(ctx.items).get(ref.itemId);
  if (!entry || entry.boardId !== boardId || (ref.containerId || null) !== entry.containerId || !['note', 'document'].includes(entry.item.type)) {
    fail('A synced note placement was not found.', 404);
  }
  return { ...entry, boardId };
}

function isBoardActive(boards: any, boardId: any) {
  const visited = new Set<any>();
  let currentId = boardId;
  while (currentId) {
    if (visited.has(currentId)) return false;
    visited.add(currentId);
    const board = boards.get(currentId);
    if (!board || board.trashed_at) return false;
    currentId = board.parentBoardId || board.parent_board_id || null;
  }
  return true;
}

function applySyncedSharedFields(ctx: any, groupId: any, sharedData: any, members: any) {
  const graph = indexGraph(ctx.items);
  const active: any[] = [];
  for (const noteId of members) {
    const placement = graph.get(noteId);
    if (!placement || !['note', 'document'].includes(placement.item.type) || !isBoardActive(ctx.boards, placement.boardId)) continue; // Retained Trash memberships remain linked.
    active.push({ noteId, ...placement });
  }
  for (const placement of active) {
    touchSyncedFanout(ctx, placement.boardId);
    const currentItem = indexGraph(ctx.items).get(placement.noteId)?.item;
    if (!currentItem) continue;
    const local = currentItem.data;
    const projected = projectSyncedNoteData(local, sharedData);
    if (!projected) fail('Synced note data is invalid.', 400);
    currentItem.data = projected;
    const group = getSyncedNoteGroupForNote(placement.noteId);
    if (group?.item_type) currentItem.type = group.item_type;
  }
  return active;
}

function projectReactivatedSyncedNotes(ctx: any) {
  const reactivated = new Set<any>([...ctx.boards.keys()].filter(boardId =>
    isBoardActive(ctx.boards, boardId) && !isBoardActive(ctx.beforeBoards, boardId)));
  const changedBoards = new Set<any>();
  if (!reactivated.size) return changedBoards;
  for (const [noteId, placement] of indexGraph(ctx.items)) {
    if (!reactivated.has(placement.boardId) || !['note', 'document'].includes(placement.item.type)) continue;
    const group = getSyncedNoteGroupForNote(noteId);
    if (!group) continue;
    const projected = projectSyncedNoteData(placement.item.data, JSON.parse(group.shared_data));
    if (!projected) fail('Synced note data is invalid.');
    if (equal(projected, placement.item.data) && placement.item.type === group.item_type) continue;
    touchSyncedFanout(ctx, placement.boardId);
    const current = indexGraph(ctx.items).get(noteId)?.item;
    if (!current) continue;
    current.data = projected;
    current.type = group.item_type;
    changedBoards.add(placement.boardId);
  }
  return changedBoards;
}

function applyNoteSync(ctx: any, op: any, body: any) {
  if (Object.keys(op).some(key => !['type', 'source', 'target', 'expectedGroupRevision'].includes(key))) fail('Invalid synced note operation.', 400);
  const source = resolveSyncedPlacement(ctx, op.source);
  const target = resolveSyncedPlacement(ctx, op.target);
  if (source.item.id === target.item.id) fail('A note cannot be synced to itself.', 400);
  if (source.item.type !== target.item.type) fail('Items must have the same type to sync.', 400);
  const prompt = target.item.data?.syncDuplicatePrompt;
  if (prompt !== undefined && (prompt.state !== 'pending'
      || prompt.sourceBoardId !== source.boardId || prompt.sourceItemId !== source.item.id)) {
    fail('This copied note is no longer waiting for this sync choice.', 409);
  }
  if (source.item.data?.syncDuplicatePrompt?.state === 'pending') {
    fail('Finish the sync choice for the source note before linking another copy.', 409);
  }
  if (ctx.syncedNoteIds.has(source.item.id) || ctx.syncedNoteIds.has(target.item.id)) fail('A note can be linked only once per operation batch.', 409);
  ctx.syncedNoteIds.add(source.item.id);
  ctx.syncedNoteIds.add(target.item.id);
  touch(ctx, source.boardId, body);
  touch(ctx, target.boardId, body);
  const sourceGroup = getSyncedNoteGroupForNote(source.item.id);
  const targetGroup = getSyncedNoteGroupForNote(target.item.id);
  const priorMembers = sourceGroup ? listSyncedNoteMembers(sourceGroup.id) : [];
  if (priorMembers.length + (sourceGroup ? 1 : 2) > MAX_SYNCED_NOTE_MEMBERS) fail('This sync group has reached its size limit.', 413);
  if ((sourceGroup && sourceGroup.owner_user_id !== ctx.owner) || (targetGroup && targetGroup.owner_user_id !== ctx.owner)) fail('Synced notes must belong to the same owner.');
  if (sourceGroup && ctx.syncedGroupIds.has(sourceGroup.id)) fail('A sync group can change only once per operation batch.', 409);
  if (sourceGroup) ctx.syncedGroupIds.add(sourceGroup.id);
  if (sourceGroup && (!integer(op.expectedGroupRevision) || op.expectedGroupRevision !== sourceGroup.revision)) {
    fail('The synced note changed. Reload the saved board.');
  }
  if (targetGroup && (!sourceGroup || targetGroup.id !== sourceGroup.id)) fail('Notes in different sync groups cannot be joined.');
  if (sourceGroup && targetGroup) fail('These notes are already synced.');
  if (!sourceGroup && targetGroup) fail('The target note already belongs to a sync group.');
  const shared = sourceGroup ? JSON.parse(sourceGroup.shared_data) : getSyncedNoteSharedData(source.item.data, source.item.type);
  const validationError = validateSyncedNoteSharedData(shared);
  if (validationError) fail(validationError, 400);
  let groupId; let revision;
  if (sourceGroup) {
    groupId = sourceGroup.id;
    revision = sourceGroup.revision + 1;
    ctx.pendingSyncedWrites.push({ kind: 'member', noteId: target.item.id, groupId });
    ctx.pendingSyncedWrites.push({ kind: 'update', groupId, sharedData: shared, revision });
  } else {
    groupId = randomUUID();
    revision = 1;
    ctx.pendingSyncedWrites.push({ kind: 'create', groupId, ownerId: ctx.owner, sharedData: shared, itemType: source.item.type });
    ctx.pendingSyncedWrites.push({ kind: 'member', noteId: source.item.id, groupId });
    ctx.pendingSyncedWrites.push({ kind: 'member', noteId: target.item.id, groupId });
  }
  const members = [...new Set<any>([...listSyncedNoteMembers(groupId), ...(sourceGroup ? [] : [source.item.id]), target.item.id])];
  applySyncedSharedFields(ctx, groupId, shared, members);
  if (prompt) {
    const linkedTarget = indexGraph(ctx.items).get(target.item.id)?.item;
    if (!linkedTarget) fail('The copied note is no longer available.', 409);
    const data = { ...linkedTarget.data };
    delete data.syncDuplicatePrompt;
    linkedTarget.data = data;
  }
  ctx.syncedEffects.push({ groupId, revision, previousGroup: sourceGroup ? { sharedData: JSON.parse(sourceGroup.shared_data), revision: sourceGroup.revision, itemType: sourceGroup.item_type } : null,
    previousMembers: priorMembers, afterMembers: members, initiatingBoardId: source.boardId, initiatingNoteId: source.item.id, sharedData: shared });
}

function applyNoteSharedPatch(ctx: any, op: any, body: any, boardId: any) {
  if (Object.keys(op).some(key => !['type', 'boardId', 'id', 'containerId', 'expectedItemRevision', 'expectedGroupRevision', 'changes'].includes(key))) fail('Invalid shared note operation.', 400);
  if (!object(op.changes) || Object.keys(op.changes).length === 0
      || Object.keys(op.changes).some(key => !['content', 'color', 'backgroundColor', 'title'].includes(key))) {
    fail('Invalid shared note changes.', 400);
  }
  const placement = resolveSyncedPlacement(ctx, { boardId, itemId: op.id, containerId: op.containerId });
  const current = originalItem(ctx, boardId, op.containerId || op.id, op.expectedItemRevision);
  if (placement.revision !== current.revision) fail('The item has changed. Reload the saved board.');
  touch(ctx, boardId, body);
  const group = getSyncedNoteGroupForNote(op.id);
  if (!group || group.owner_user_id !== ctx.owner) fail('This note is not synced.');
  if (Object.hasOwn(op.changes, 'title') && group.item_type !== 'document') fail('Only synced documents have a shared title.', 400);
  if (ctx.syncedGroupIds.has(group.id)) fail('A sync group can change only once per operation batch.', 409);
  ctx.syncedGroupIds.add(group.id);
  if (!integer(op.expectedGroupRevision) || op.expectedGroupRevision !== group.revision) fail('The synced note changed. Reload the saved board.');
  const previous = JSON.parse(group.shared_data);
  const previousMembers = listSyncedNoteMembers(group.id);
  const shared = { ...previous, ...structuredClone(op.changes) };
  const validationError = validateSyncedNoteSharedData(shared);
  if (validationError) fail(validationError, 400);
  const revision = group.revision + 1;
  updateSyncedNoteGroup(group.id, shared, revision);
  const members = listSyncedNoteMembers(group.id);
  if (members.length > MAX_SYNCED_NOTE_MEMBERS) fail('This sync group has reached its size limit.', 413);
  applySyncedSharedFields(ctx, group.id, shared, members);
  ctx.syncedEffects.push({ groupId: group.id, revision, previousGroup: { sharedData: previous, revision: group.revision, itemType: group.item_type },
    previousMembers, afterMembers: members, initiatingBoardId: boardId, initiatingNoteId: op.id, sharedData: shared });
}

function applyNoteConvertType(ctx: any, op: any, body: any, boardId: any) {
  if (Object.keys(op).some(key => !['type', 'boardId', 'id', 'containerId', 'expectedItemRevision', 'expectedGroupRevision', 'targetType'].includes(key))
      || typeof op.id !== 'string' || !['note', 'document'].includes(op.targetType)
      || (op.containerId !== undefined && typeof op.containerId !== 'string')) fail('Invalid note conversion.', 400);
  const entry = indexGraph(ctx.items).get(op.id);
  if (!entry || entry.boardId !== boardId || (entry.containerId || null) !== (op.containerId || null)
      || !['note', 'document'].includes(entry.item.type)) fail('The note was not found.', 404);
  const current = originalItem(ctx, boardId, op.containerId || op.id, op.expectedItemRevision);
  if (entry.revision !== current.revision) fail('The item has changed. Reload the saved board.');
  const group = getSyncedNoteGroupForNote(op.id);
  const priorType = group?.item_type || entry.item.type;
  if (entry.item.type !== priorType) fail('Synced note type is inconsistent.');
  if (priorType === op.targetType) fail('The item already has this type.', 400);
  if (group && (group.owner_user_id !== ctx.owner || !integer(op.expectedGroupRevision)
      || op.expectedGroupRevision !== group.revision)) fail('The synced note changed. Reload the saved board.');
  touch(ctx, boardId, body);
  const members = group ? listSyncedNoteMembers(group.id) : [op.id];
  if (members.length > MAX_SYNCED_NOTE_MEMBERS) fail('This sync group has reached its size limit.', 413);
  const revision = group ? group.revision + 1 : null;
  const sharedData = group ? JSON.parse(group.shared_data) : null;
  let conversionTitle = null;
  if (op.targetType === 'document') {
    const initialTitle = createInitialDocumentTitle(entry.item.data);
    if (sharedData) sharedData.title = initialTitle;
    if (group && !Object.hasOwn(JSON.parse(group.shared_data), 'title')) {
      conversionTitle = { afterTitle: initialTitle, beforeTitles: members.map(id => {
        const item = indexGraph(ctx.items).get(id)?.item;
        return item && isBoardActive(ctx.boards, indexGraph(ctx.items).get(id).boardId)
          ? { id, titlePresent: Object.hasOwn(item.data || {}, 'title'), ...(Object.hasOwn(item.data || {}, 'title') ? { title: item.data.title } : {}) }
          : null;
      }).filter(Boolean) };
    }
  }
  if (sharedData && validateSyncedNoteSharedData(sharedData)) fail('Synced document data is invalid.', 400);
  if (group) updateSyncedNoteGroup(group.id, sharedData, revision, op.targetType);
  for (const memberId of members) {
    const place = indexGraph(ctx.items).get(memberId);
    if (!place || !['note', 'document'].includes(place.item.type) || !isBoardActive(ctx.boards, place.boardId)) continue;
    touchSyncedFanout(ctx, place.boardId);
    const target = indexGraph(ctx.items).get(memberId)?.item;
    if (!target) continue;
    if (op.targetType === 'document') {
      target.data.title = sharedData?.title ?? createInitialDocumentTitle(target.data);
    }
    target.type = op.targetType;
  }
  if (group) ctx.syncedEffects.push({ groupId: group.id, revision, previousGroup: {
    sharedData: JSON.parse(group.shared_data), revision: group.revision, itemType: priorType },
    previousMembers: members, afterMembers: members, initiatingBoardId: boardId,
    ...(conversionTitle ? { conversionTitle } : {}),
    initiatingNoteId: op.id, sharedData: sharedData || JSON.parse(group.shared_data) });
}

function validateMentionCloneIntents(ctx: any, operations: any, beforeIndex: any, nextIndex: any) {
  for (const operation of operations) {
    if (operation?.type !== 'mentions.clone') continue;
    if (validateMentionCloneOperation(operation)) continue;
    const destinationBoardId = operation.boardId === undefined ? ctx.root : operation.boardId;
    for (const source of operation.sources) {
      const sourceBoard = ctx.beforeBoards.get(source.sourceBoardId);
      const sourceAccess = sourceBoard && getBoardAccess(ctx.actor, source.sourceBoardId);
      const currentSourceEntry = nextIndex.get(source.sourceItemId);
      const sourceEntry = currentSourceEntry?.boardId === source.sourceBoardId
        ? currentSourceEntry
        : beforeIndex.get(source.sourceItemId);
      const targetEntry = nextIndex.get(source.targetItemId);
      if (!sourceBoard || !['board', 'home'].includes(sourceBoard.kind)
          || sourceBoard.revision !== source.sourceRevision || !sourceAccess
          || sourceAccess.ownerId !== ctx.owner || sourceAccess.readOnly || sourceAccess.trashed
          || !sourceEntry || sourceEntry.boardId !== source.sourceBoardId
          || !targetEntry || targetEntry.boardId !== destinationBoardId
          || beforeIndex.has(source.targetItemId)) continue;
      const contexts = validMentionContextMapEntries(source.contextMap, sourceEntry.item, targetEntry.item);
      if (!contexts.length) continue;
      const sourceToNewIds = new Map<any, any>();
      for (const context of contexts) {
        sourceToNewIds.set(context.sourceId, context.targetId);
        if (context.sourceThreadId && context.targetThreadId) sourceToNewIds.set(context.sourceThreadId, context.targetThreadId);
        if (context.sourceTaskId && context.targetTaskId) sourceToNewIds.set(context.sourceTaskId, context.targetTaskId);
      }
      ctx.trustedCloneMentionSources.set(source.targetItemId, {
        snapshot: canonicalItemContent(structuredClone(sourceEntry.item)), sourceToNewIds
      });
    }
  }
}

function applyOperations(ctx: any, body: any) {
  if (body.operations.some((operation: any) => isTaskCutOperationType(operation?.type)) && body.operations.length !== 1) {
    fail('Task cuts must be a separate operation.', 400);
  }
  if (body.operations.some((operation: any) => isTablePasteOperationType(operation?.type)) && body.operations.length !== 1) {
    fail('Table paste must be a separate operation.', 400);
  }
  if (body.operations.some((operation: any) => operation?.type === 'board.background') && body.operations.length !== 1) {
    fail('Board background changes must be a separate batch.', 400);
  }
  if (body.operations.some((operation: any) => operation?.type === 'board.template') && body.operations.length !== 1) {
    fail('Board template changes must be a separate batch.', 400);
  }
  if (body.operations.some((operation: any) => operation?.type === 'board.applyTemplate') && body.operations.length !== 1) {
    fail('Custom template application must be a separate batch.', 400);
  }
  const createAndAssignOperations = body.operations.filter((operation: any) => operation?.type === LABEL_CREATE_AND_ASSIGN_OPERATION);
  if (createAndAssignOperations.length && body.operations.length !== 1) {
    fail('Create-and-assign label operations must be a separate batch.', 400);
  }
  if (body.operations.some((operation: any) => operation?.type === COLUMN_CONVERSION_OPERATION) && body.operations.length !== 1) {
    fail('Column conversion must be a separate batch.', 400);
  }
  if (body.operations.some((operation: any) => operation?.type === NOTE_CONVERT_TYPE_OPERATION) && body.operations.length !== 1) fail('Note conversion must be a separate batch.', 400);
  touch(ctx, ctx.root, body);
  for (const op of body.operations) {
    if (!object(op) || typeof op.type !== 'string') fail('Invalid operation.', 400);
    if (op.type === 'labels.clone') {
      const validationError = validateLabelCloneOperation(op);
      if (validationError) fail(validationError, 400);
    }
    if (op.type === 'todos.cloneShared') {
      const validationError = validateTodoSharedCloneOperation(op);
      if (validationError) fail(validationError, 400);
    }
    if (isTaskAssignmentCloneOperationType(op.type)) {
      const validationError = validateTaskAssignmentCloneOperation(op);
      if (validationError) fail(validationError, 400);
    }
    if (isTaskCutOperationType(op.type)) {
      const validationError = validateTaskCutOperation(op);
      if (validationError) fail(validationError, 400);
    }
    if (isTaskCutPasteOperationType(op.type)) {
      const validationError = validateTaskCutPasteOperation(op);
      if (validationError) fail(validationError, 400);
    }
    if (op.type === 'mentions.clone') {
      const validationError = validateMentionCloneOperation(op);
      if (validationError) fail(validationError, 400);
    }
    if (op.type === LABEL_CREATE_AND_ASSIGN_OPERATION) {
      const validationError = validateLabelCreateAndAssignOperation(op);
      if (validationError) fail(validationError, 400);
    }
    if (op.type === 'item.translate' && !isItemTranslateOperation(op)) fail('Invalid item translation.', 400);
    if (isTablePasteOperationType(op.type)) {
      const validationError = validateTablePasteOperation(op);
      if (validationError) fail(validationError, 400);
    }
    if (op.type === 'item.restoreTo') {
      const validationError = validateTrashRestoreOperation(op);
      if (validationError) fail(validationError, 400);
    }
    if (op.type === 'note.sync') { applyNoteSync(ctx, op, body); continue; }
    if (op.type === 'board.applyTemplate') { applyBoardTemplate(ctx, op); continue; }
    const boardId = op.boardId === undefined ? ctx.root : operationBoardId(ctx, op.boardId);
    if (op.type === 'note.sharedPatch') { applyNoteSharedPatch(ctx, op, body, boardId); continue; }
    if (op.type === NOTE_CONVERT_TYPE_OPERATION) { applyNoteConvertType(ctx, op, body, boardId); continue; }
    const board = touch(ctx, boardId, body);
    const rows = ctx.items.get(boardId);
    const id = op.itemId;
    const index = rows.findIndex((row: any) => row.id === id);
    if (op.type === 'mentions.clone') {
      continue;
    }
    if (op.type === LABEL_CREATE_AND_ASSIGN_OPERATION) {
      applyLabelCreateAndAssign(ctx, op);
      continue;
    }
    if (op.type === 'labels.clone') {
      applyLabelCloneOperation(ctx, op, boardId);
      continue;
    }
    if (op.type === 'todos.cloneShared') {
      applyTodoSharedCloneOperation(ctx, op, boardId);
      continue;
    }
    if (op.type === COLUMN_CONVERSION_OPERATION) {
      applyColumnConversion(db, ctx, op, boardId, rows, { originalItem, getAccess: getBoardAccess });
    } else if (isCommentOperationType(op.type)) {
      applyCommentOperation(ctx, op, boardId, rows, {
        originalItem,
        getAuthorName: (userId: any) => {
          if (ctx.commentAuthorName === undefined) {
            const user = db.query('SELECT first_name, last_name FROM users WHERE id = ?').get(userId);
            ctx.commentAuthorName = [user?.first_name, user?.last_name].filter(part => typeof part === 'string' && part.trim())
              .map(part => part.trim()).join(' ');
          }
          return ctx.commentAuthorName;
        }
      });
    } else if (isItemReactionOperationType(op.type)) {
      applyItemReactionOperation(ctx, op, boardId, rows, { originalItem });
    } else if (isTaskAssignmentOperationType(op.type)) {
      applyTaskAssignmentOperation(ctx, op, boardId, rows, { originalItem });
    } else if (isTaskCutOperationType(op.type)) {
      applyTaskCutOperation(ctx, op, boardId, rows, { originalItem });
    } else if (isTaskAssignmentCloneOperationType(op.type)) {
      applyTaskAssignmentCloneOperation(ctx, op, boardId, rows);
    } else if (isTaskCutPasteOperationType(op.type)) {
      applyTaskCutPasteOperation(ctx, op, boardId, rows);
    } else if (isTablePasteOperationType(op.type)) {
      applyTablePasteOperation(ctx, op, boardId, rows, { originalItem });
    } else if (op.type === 'comments.clone') {
      ctx.beforeGraphIndex ||= indexGraph(ctx.before);
      applyCommentCloneOperation(ctx, op, boardId, rows, {
        beforeIndex: ctx.beforeGraphIndex,
        getBoardAccess
      });
    } else if (op.type === 'item.create') {
      if (!object(op.item) || typeof op.item.id !== 'string' || (op.itemId && op.itemId !== op.item.id)) fail('A complete item is required.', 400);
      if (hasSyncedMetadata(op.item)) fail('Synced note metadata is read-only.', 400);
      const incoming = normalizeNewItemSection(canonicalItemContent(structuredClone(op.item)));
      if (!incoming) fail('Invalid item section.', 400);
      if (rows.some((row: any) => row.id === incoming.id)) fail('Item ID is already in use.');
      insertAt(rows, content(incoming), op.position);
    } else if (op.type === 'item.patch' || op.type === 'nested-card.patch') {
      originalItem(ctx, boardId, id, op.expectedItemRevision);
      if (index < 0) fail('Item is missing from this batch.');
      const patchTargetId = op.type === 'nested-card.patch' ? op.cardId : id;
      const patchEntity = op.type === 'nested-card.patch' ? indexGraph(ctx.items).get(op.cardId)?.item : rows[index];
      if (hasSyncedMetadata({ id, type: op.changes?.type || (op.type === 'nested-card.patch' ? 'note' : rows[index].type), data: op.changes?.data })) {
        validatePatchSyncedMetadata({ ...patchEntity, ...op.changes });
      }
      const patchGroup = getSyncedNoteGroupForNote(patchTargetId);
      const originalType = patchEntity?.type || rows[index].type;
      if (op.changes?.type !== undefined && ['note', 'document'].includes(originalType)
          && ['note', 'document'].includes(op.changes.type) && op.changes.type !== originalType) {
        fail('Use note.convertType to change a note or document type.', 400);
      }
      if (patchGroup && op.changes?.type !== undefined && op.changes.type !== patchGroup.item_type) fail('A synced note cannot change type.');
      validateGroupedSharedPatch({ ...patchEntity, ...op.changes });
      if (op.type === 'item.patch') {
        const next = canonicalItemContent(preserveShortcutTarget(rows[index], patchItem(rows[index], op.changes)));
        rows[index] = next;
      } else {
        if (rows[index].type !== 'column') fail('The item is not a column.', 400);
        if (object(op.changes) && Object.hasOwn(op.changes, 'section')) fail('Column cards do not have a section.', 400);
        const cardId = op.cardId;
        const nested = cards(rows[index]);
        const cardIndex = nested.findIndex((card: any) => card.id === cardId);
        if (cardIndex < 0) fail('The card was deleted.');
        nested[cardIndex] = canonicalItemContent(preserveShortcutTarget(nested[cardIndex], patchItem(nested[cardIndex], op.changes)));
      }
    } else if (op.type === 'item.translate') {
      originalItem(ctx, boardId, id, op.expectedItemRevision);
      if (index < 0) fail('Item is missing from this batch.');
      const translated = translateItemPosition(rows[index], op.dx, op.dy);
      if (!translated) fail('This item cannot be translated.', 400);
      rows[index] = canonicalItemContent(translated);
    } else if (op.type === 'item.delete') {
      originalItem(ctx, boardId, id, op.expectedItemRevision);
      if (index < 0) fail('Item is missing from this batch.');
      rows.splice(index, 1);
    } else if (op.type === 'item.restore') {
      const itemId = typeof op.trashItemId === 'string' ? op.trashItemId : '';
      const { record, payload } = loadTrashRestorePayload(ctx, boardId, itemId);
      const destinationId = record.container_item_id || null;
      if (destinationId) {
        const container = rows.find((row: any) => row.id === destinationId && row.type === 'column');
        if (!container) fail('The original column must be restored first.', 409);
        const nested = cards(container);
        if (nested.some((card: any) => card.id === payload.id)) fail('This item is already present.', 409);
        insertAt(nested, content(payload, { topLevel: false }), record.position);
      } else {
        if (rows.some((row: any) => row.id === payload.id)) fail('This item is already present.', 409);
        insertAt(rows, content(payload), record.position);
      }
    } else if (op.type === 'item.restoreTo') {
      if (op.boardId !== undefined && op.boardId !== boardId) fail('The source board id must be canonical.', 400);
      const { payload } = loadTrashRestorePayload(ctx, boardId, op.trashItemId);
      if (payload.type === 'arrow') fail('Arrows cannot be dragged from trash.', 400);
      const destinationBoardId = operationBoardId(ctx, op.destination.boardId);
      if (destinationBoardId !== op.destination.boardId) fail('The destination board id must be canonical.', 400);
      touch(ctx, destinationBoardId, body);
      const destinationRows = ctx.items.get(destinationBoardId);
      const destinationContainerId = op.destination.containerId || null;
      let placed;
      if (destinationContainerId) {
        if (!canBeColumnCard(payload)) fail('This item cannot be placed in a column.', 400);
        const container = destinationRows.find((row: any) => row.id === destinationContainerId && row.type === 'column');
        if (!container) fail('The destination column was not found.', 404);
        if (itemSection(container) !== op.destination.section) fail('The destination column is in a different section.', 400);
        if (destinationRows.some((row: any) => row.id === payload.id)
            || destinationRows.some((row: any) => cards(row).some((card: any) => card.id === payload.id))) fail('This item is already present.', 409);
        placed = { ...payload, x: op.destination.x, y: op.destination.y };
        delete placed.section;
        const nested = cards(container);
        insertAt(nested, content(placed, { topLevel: false }), op.destination.position);
      } else {
        if (destinationRows.some((row: any) => row.id === payload.id)
            || destinationRows.some((row: any) => cards(row).some((card: any) => card.id === payload.id))) fail('This item is already present.', 409);
        placed = { ...payload, x: op.destination.x, y: op.destination.y, section: op.destination.section };
        insertAt(destinationRows, content(placed), op.destination.position);
      }
      ctx.restoredItemSnapshots.set(payload.id, content(placed, { topLevel: !destinationContainerId }));
      trustRestoredAttachmentRefs(ctx, destinationBoardId, destinationContainerId, placed);
    } else if (op.type === 'item.move') {
      originalItem(ctx, boardId, id, op.expectedItemRevision);
      if (index < 0) fail('Item is missing from this batch.');
      const destination = operationBoardId(ctx, op.toBoardId);
      const targetBoard = touch(ctx, destination, body);
      if (targetBoard.revision !== op.expectedDestinationRevision) fail('The destination board has changed.');
      const moved = rows.splice(index, 1)[0];
      if (op.changes) {
        if (hasSyncedMetadata({ ...moved, ...op.changes })) validatePatchSyncedMetadata({ ...moved, ...op.changes });
        validateGroupedSharedPatch({ ...moved, ...op.changes });
      }
      const next = canonicalItemContent(op.changes ? preserveShortcutTarget(moved, patchItem(moved, op.changes)) : moved);
      insertAt(ctx.items.get(destination), next, op.position);
    } else if (op.type === 'item.reorder') {
      if (op.expectedBoardRevision !== board.revision || !Array.isArray(op.itemIds)) fail('The board order has changed.');
      const ids = op.itemIds;
      const existingIds = new Set<any>(rows.map((row: any) => row.id));
      if (ids.length !== rows.length || new Set<any>(ids).size !== rows.length || ids.some((value: any) => !existingIds.has(value))) {
        fail('The order must contain every item exactly once.', 400);
      }
      const byId = new Map<any, any>(rows.map((row: any) => [row.id, row]));
      ctx.items.set(boardId, ids.map((value: any) => byId.get(value)));
    } else if (op.type === 'boards.clone') {
      applyBoardClone(ctx, op);
    } else if (op.type === 'board.background') {
      if (!isValidBoardBackgroundOperation(op) || op.expectedBoardRevision !== board.revision) {
        fail('Invalid board background or revision.', 400);
      }
      board.background_json = op.background === null ? null : JSON.stringify(op.background);
    } else if (op.type === 'board.metadata') {
      if (op.expectedBoardRevision !== board.revision || typeof op.title !== 'string' || op.title.length > 500
          || (board.kind !== 'board' && !op.title.trim())) {
        fail('Invalid board title or revision.', 400);
      }
      board.title = op.title;
      let placement = indexGraph(ctx.items).get(boardId);
      if (placement) {
        touch(ctx, placement.boardId, body);
        // touch() may replace that board's rows with a writable copy.
        placement = indexGraph(ctx.items).get(boardId);
        if (!placement) fail('The board placement changed during this operation.');
        placement.item.data = { ...placement.item.data, [placement.item.type === 'column' ? 'title' : 'label']: op.title };
      }
    } else if (op.type === 'board.template') {
      if (ctx.shared || ctx.actor !== ctx.owner) fail('Only the board owner can change template status.', 403);
      if (Object.keys(op).some(key => !['type', 'boardId', 'expectedBoardRevision', 'isTemplate'].includes(key))
          || (op.boardId !== undefined && typeof op.boardId !== 'string')
          || op.expectedBoardRevision !== board.revision || typeof op.isTemplate !== 'boolean'
          || board.kind !== 'board' || containerMode(board) !== 'board' || board.trashed_at) {
        fail('Invalid board template status or revision.', 400);
      }
      board.is_template = op.isTemplate ? 1 : 0;
    } else fail(`Unsupported operation: ${op.type}`, 400);
  }
}

function applyUndoInverse(ctx: any, body: any, inverse: any) {
  const validQuickNoteEffects = inverse?.quickNoteEffects === undefined
    || (Array.isArray(inverse.quickNoteEffects) && inverse.quickNoteEffects.length <= 1
      && inverse.quickNoteEffects.every((effect: any) => object(effect) && typeof effect.noteId === 'string'
        && /^[0-9A-Za-z_-]{1,128}$/.test(effect.noteId)
        && integer(effect.expectedRevision) && effect.expectedRevision >= 1 && ['active', 'moved'].includes(effect.state)
        && (effect.state === 'active'
          ? object(effect.content) && !validateNoteContent(effect.content)
            && Buffer.byteLength(JSON.stringify(effect.content), 'utf8') <= MAX_ITEM_DATA_BYTES && effect.restoreContent === undefined
          : effect.content === null && object(effect.restoreContent) && !validateNoteContent(effect.restoreContent)
            && Buffer.byteLength(JSON.stringify(effect.restoreContent), 'utf8') <= MAX_ITEM_DATA_BYTES)));
  if (!object(inverse) || !object(inverse.items) || !object(inverse.titles) || !object(inverse.revisions)
      || !object(inverse.beforeRevisions) || !object(inverse.trashRecords) || !object(inverse.boardTrash)
      || (inverse.containerModes !== undefined && !object(inverse.containerModes))
      || (inverse.templates !== undefined && !object(inverse.templates))
      || (inverse.backgrounds !== undefined && !object(inverse.backgrounds))
      || (inverse.defaultColorPalettes !== undefined && !object(inverse.defaultColorPalettes))
      || !validQuickNoteEffects) {
    fail('The saved undo record is invalid.', 409);
  }
  assertNoRetiredHistoryReferences(db, ctx.owner, {
    boards: [...Object.keys(inverse.revisions), ...Object.keys(inverse.titles), ...Object.keys(inverse.boardTrash)],
    items: inverse.items,
    trashRecords: inverse.trashRecords,
    structures: [inverse]
  });
  ctx.undoBoardIds = new Set<any>(Object.keys(inverse.boardTrash));
  const sourceRevisions = inverse.beforeRevisions;
  const linkableSourceRevisions: Record<string, any> = {};
  for (const [boardId, expected] of Object.entries<any>(inverse.revisions)) {
    if (!integer(expected) || !integer(sourceRevisions[boardId])) fail('The saved undo record is invalid.', 409);
    const board = touch(ctx, boardId, body, { allowReadOnly: ctx.undoBoardIds.has(boardId) });
    const sourceRevision = sourceRevisions[boardId];
    assertHistoryRevisionAvailable(db, ctx.owner, board.id, expected);
    const matches = revisionLinksReach(db, ctx.actor, board.id, expected, board.revision);
    if (!matches) fail('Undo conflicts with a later board change.');
    linkableSourceRevisions[boardId] = sourceRevision;
  }
  for (const [boardId, items] of Object.entries<any>(inverse.items)) {
    if (!Array.isArray(items) || !ctx.boards.has(boardId)) fail('The saved undo record is invalid.', 409);
    ctx.items.set(boardId, structuredClone(items));
  }
  ctx.trustedRestoreAttachmentRefs = new Set<any>();
  for (const [boardId, items] of Object.entries<any>(inverse.items)) {
    for (const ref of collectAttachmentReferences(items)) {
      ctx.trustedRestoreAttachmentRefs.add(`${boardId}\u0000${ref.itemId}\u0000${ref.containerId || ''}\u0000${ref.attachmentId}`);
    }
  }
  for (const [boardId, title] of Object.entries<any>(inverse.titles)) {
    if (typeof title !== 'string' || !ctx.boards.has(boardId)) fail('The saved undo record is invalid.', 409);
    ctx.boards.get(boardId).title = title;
  }
  for (const [boardId, mode] of Object.entries<any>(inverse.containerModes || {})) {
    const board = ctx.boards.get(boardId);
    if (!board || !ctx.touched.has(boardId) || !['board', 'column'].includes(mode)
        || (mode === 'column' && board.kind !== 'board')) fail('The saved container mode is invalid.');
    board.container_mode = mode;
  }
  for (const [boardId, isTemplate] of Object.entries<any>(inverse.templates || {})) {
    const board = ctx.boards.get(boardId);
    if (!board || !ctx.touched.has(boardId) || !Object.hasOwn(inverse.revisions, boardId)
        || typeof isTemplate !== 'boolean' || (isTemplate && (board.kind !== 'board' || containerMode(board) !== 'board'))) {
      fail('The saved board template status is invalid.', 409);
    }
    board.is_template = isTemplate ? 1 : 0;
  }
  if (inverse.templates !== undefined) ctx.restoredTemplates = true;
  for (const [boardId, background] of Object.entries<any>(inverse.backgrounds || {})) {
    const board = ctx.boards.get(boardId);
    if (!board || !ctx.touched.has(boardId) || !Object.hasOwn(inverse.revisions, boardId)
        || !isValidBoardBackground(background)) fail('The saved board background is invalid.', 409);
    board.background_json = background === null ? null : JSON.stringify(background);
  }
  if (inverse.backgrounds !== undefined) ctx.restoredBackgrounds = true;
  for (const [boardId, paletteJson] of Object.entries<any>(inverse.defaultColorPalettes || {})) {
    const board = ctx.boards.get(boardId);
    if (!board || !ctx.touched.has(boardId) || !Object.hasOwn(inverse.revisions, boardId)
        || (paletteJson !== null && !parseBoardColorPalette(paletteJson))) fail('The saved board color palette is invalid.', 409);
    board.default_color_palette_json = paletteJson;
  }
  ctx.restoreTrashRecords = new Map<any, any>(Object.entries(inverse.trashRecords));
  for (const [boardId, trashedAt] of Object.entries<any>(inverse.boardTrash)) {
    if (!ctx.boards.has(boardId) || (trashedAt !== null && typeof trashedAt !== 'string')) fail('The saved undo record is invalid.', 409);
    ctx.boards.get(boardId).trashed_at = trashedAt;
  }
  ctx.restore = true;
  if (Object.keys(linkableSourceRevisions).length) ctx.restoreSourceRevisions = linkableSourceRevisions;
  if (inverse.quickNoteEffects?.length) ctx.quickNoteEffects = structuredClone(inverse.quickNoteEffects);
  if (inverse.syncedEffects !== undefined) {
    if (!Array.isArray(inverse.syncedEffects) || inverse.syncedEffects.length > 100) fail('The saved synced note undo record is invalid.', 409);
    for (const effect of [...inverse.syncedEffects].reverse()) {
      if (!object(effect) || typeof effect.groupId !== 'string' || !integer(effect.revision)
          || !Array.isArray(effect.previousMembers) || !Array.isArray(effect.afterMembers)
          || !effect.previousMembers.every((id: any): boolean => typeof id === 'string')
          || !effect.afterMembers.every((id: any): boolean => typeof id === 'string')
          || typeof effect.initiatingBoardId !== 'string' || typeof effect.initiatingNoteId !== 'string'
          || (effect.previousGroup?.itemType !== undefined && !['note', 'document'].includes(effect.previousGroup.itemType))
          || (effect.conversionTitle !== undefined && (!object(effect.conversionTitle)
            || typeof effect.conversionTitle.afterTitle !== 'string'
            || !Array.isArray(effect.conversionTitle.beforeTitles) || effect.conversionTitle.beforeTitles.length > 100
            || effect.conversionTitle.beforeTitles.some((row: any) => !object(row) || typeof row.id !== 'string'
              || typeof row.titlePresent !== 'boolean' || (row.titlePresent && typeof row.title !== 'string'))))) {
        fail('The saved synced note undo record is invalid.', 409);
      }
      assertEntityIdsOwned(db, ctx.owner, [...new Set<any>([...effect.previousMembers, ...effect.afterMembers, effect.initiatingNoteId])]
        .map(id => ({ id, kind: 'item' })));
      const access = getBoardAccess(ctx.actor, effect.initiatingBoardId);
      if (!access || access.ownerId !== ctx.owner || !['owner', 'editor'].includes(access.role)) {
        fail('You cannot undo this synced note change.', 403);
      }
      const group = getSyncedNoteGroup(effect.groupId);
      if (!group || group.owner_user_id !== ctx.owner
          || (group.revision !== effect.revision && !syncedRevisionLinksReach(db, ctx.actor, effect.groupId, effect.revision, group.revision))) {
        fail('The synced note changed after this operation.');
      }
      const currentMembers = listSyncedNoteMembers(effect.groupId);
      if (!equal([...currentMembers].sort(), [...effect.afterMembers].sort())) fail('Synced note membership changed after this operation.');
      const desiredData = effect.previousGroup?.sharedData || JSON.parse(group.shared_data);
      const desiredType = effect.previousGroup
        ? (effect.previousGroup.itemType || 'note')
        : (group.item_type || 'note');
      if (validateSyncedNoteSharedData(desiredData)) fail('The saved synced note undo data is invalid.', 409);
      for (const noteId of currentMembers) removeSyncedNoteMember(noteId, effect.groupId);
      const desiredMembers = [...new Set<any>(effect.previousMembers)];
      for (const noteId of desiredMembers) addSyncedNoteMember(noteId, effect.groupId);
      const nextGroupRevision = group.revision + 1;
      updateSyncedNoteGroup(effect.groupId, desiredData, nextGroupRevision, desiredType);
      const restoredFromRevision = effect.previousGroup?.revision ?? 0;
      if (nextGroupRevision > restoredFromRevision) recordSyncedRevisionLinks(db, ctx.actor, [{ groupId: effect.groupId, fromRevision: restoredFromRevision, toRevision: nextGroupRevision }]);
      applySyncedSharedFields(ctx, effect.groupId, desiredData, desiredMembers);
      if (effect.conversionTitle && desiredType === 'note') {
        for (const saved of effect.conversionTitle.beforeTitles) {
          const place = indexGraph(ctx.items).get(saved.id);
          if (!place || !['note', 'document'].includes(place.item.type) || !isBoardActive(ctx.boards, place.boardId)) continue;
          touchSyncedFanout(ctx, place.boardId);
          const target = indexGraph(ctx.items).get(saved.id)?.item;
          if (target.data?.title !== effect.conversionTitle.afterTitle) continue;
          if (saved.titlePresent) target.data.title = saved.title;
          else delete target.data.title;
        }
      }
      // Keep an inverse of this inverse so the normal undo link can redo the group change.
      const redoData = JSON.parse(group.shared_data);
      ctx.syncedEffects ||= [];
      ctx.syncedEffects.push({ groupId: effect.groupId, revision: nextGroupRevision,
        previousGroup: { sharedData: redoData, revision: group.revision, itemType: group.item_type },
        previousMembers: currentMembers, afterMembers: desiredMembers,
        initiatingBoardId: effect.initiatingBoardId, initiatingNoteId: effect.initiatingNoteId, sharedData: desiredData,
        ...(effect.conversionTitle ? { conversionTitle: structuredClone(effect.conversionTitle) } : {}) });
    }
  }
  if (inverse.labelEffects !== undefined) applyLabelEffects(ctx, inverse.labelEffects);
}

function applyUndo(ctx: any, body: any) {
  if (body.operations.length !== 1) fail('Undo must be a separate batch.', 400);
  const op = body.operations[0];
  if (op.targetBoardId !== ctx.root || typeof op.targetMutationId !== 'string') fail('Invalid undo target.', 400);
  const stored = db.query("SELECT inverse_json FROM mutation_dedup WHERE actor_user_id = ? AND board_id = ? AND mutation_id = ? AND datetime(expires_at) > datetime('now')")
    .get(ctx.actor, ctx.root, op.targetMutationId);
  if (!stored?.inverse_json) fail('This undo record has expired. Reload the saved boards.', 410);
  let inverse;
  try { inverse = JSON.parse(stored.inverse_json); }
  catch { fail('The saved undo record is invalid.', 409); }
  ctx.undoing = true;
  applyUndoInverse(ctx, body, inverse);
}

const keysEqual = (value: any, expected: any) => object(value)
  && Object.keys(value).length === expected.length
  && expected.every((key: any) => Object.hasOwn(value, key));

function validateGroupedUndoSnapshot(ctx: any, result: any, inverse: any) {
  if (!object(inverse.items) || !object(inverse.titles) || !object(inverse.containerModes)
      || !object(inverse.revisions) || !object(inverse.beforeRevisions)
      || !object(inverse.trashRecords) || !object(inverse.boardTrash)
      || Object.keys(inverse).some(key => ![
        'items', 'titles', 'containerModes', 'revisions', 'beforeRevisions',
        'trashRecords', 'boardTrash', 'backgrounds', 'quickNoteEffects', 'syncedEffects', 'syncedOnlyBoardIds', 'labelEffects',
        'templates', 'defaultColorPalettes'].includes(key))) {
    fail('A grouped undo record is invalid.', 409);
  }
  const changedBoards = Object.keys(inverse.revisions);
  const mapKeysAreBoards = (value: any) => Object.keys(value).every(id => changedBoards.includes(id));
  if (!changedBoards.length || Object.keys(inverse.beforeRevisions).length !== changedBoards.length
      || !changedBoards.every(id => Number.isSafeInteger(inverse.revisions[id]) && inverse.revisions[id] >= 0
        && Number.isSafeInteger(inverse.beforeRevisions[id]) && inverse.beforeRevisions[id] >= 0
        && inverse.revisions[id] >= inverse.beforeRevisions[id])
      || !mapKeysAreBoards(inverse.items) || !mapKeysAreBoards(inverse.titles)
      || !mapKeysAreBoards(inverse.containerModes) || !mapKeysAreBoards(inverse.boardTrash)
      || !mapKeysAreBoards(inverse.defaultColorPalettes || {})
      || (inverse.templates !== undefined && (!object(inverse.templates) || !mapKeysAreBoards(inverse.templates)))
      || (inverse.backgrounds !== undefined && (!object(inverse.backgrounds) || !mapKeysAreBoards(inverse.backgrounds)
        || Object.values<any>(inverse.backgrounds).some(background => !isValidBoardBackground(background))))
      || (inverse.defaultColorPalettes !== undefined && (!object(inverse.defaultColorPalettes)
        || !mapKeysAreBoards(inverse.defaultColorPalettes)
        || Object.values<any>(inverse.defaultColorPalettes).some(palette => palette !== null && !parseBoardColorPalette(palette))))
      || (inverse.syncedOnlyBoardIds !== undefined && (!Array.isArray(inverse.syncedOnlyBoardIds)
        || inverse.syncedOnlyBoardIds.some((id: any) => typeof id !== 'string' || changedBoards.includes(id))
        || new Set<any>(inverse.syncedOnlyBoardIds).size !== inverse.syncedOnlyBoardIds.length))
      || (inverse.syncedEffects !== undefined && (!Array.isArray(inverse.syncedEffects) || inverse.syncedEffects.length > 100))
      || (inverse.labelEffects !== undefined && (!Array.isArray(inverse.labelEffects) || inverse.labelEffects.length !== 1
        || inverse.labelEffects.some((effect: any) => !object(effect) || Object.keys(effect).some(key => !['expectedRow', 'restoreRow'].includes(key))
          || !validLabelCatalogRow(effect.expectedRow) || effect.expectedRow.creator_user_id !== ctx.actor
          || (effect.restoreRow === null && effect.expectedRow.deleted_at !== null)
          || (effect.restoreRow !== null && (!validLabelCatalogRow(effect.restoreRow)
            || effect.restoreRow.id !== effect.expectedRow.id || effect.restoreRow.creator_user_id !== ctx.actor
            || effect.restoreRow.deleted_at !== null || effect.expectedRow.deleted_at === null)))))
      || Object.entries<any>(inverse.items).some(([, items]) => !Array.isArray(items)
        || items.some(item => !object(item) || typeof item.id !== 'string'
          || typeof item.type !== 'string' || !Number.isFinite(item.x) || !Number.isFinite(item.y)
          || !object(item.data)))
      || Object.values<any>(inverse.titles).some(title => typeof title !== 'string')
      || Object.values<any>(inverse.containerModes).some(mode => !['board', 'column'].includes(mode))
      || Object.entries<any>(inverse.templates || {}).some(([boardId, isTemplate]) => typeof isTemplate !== 'boolean'
        || (isTemplate && (ctx.boards.get(boardId)?.kind !== 'board'
          || containerMode(ctx.boards.get(boardId)) !== 'board')))
      || Object.values<any>(inverse.boardTrash).some(trashedAt => trashedAt !== null && typeof trashedAt !== 'string')
      || Object.entries<any>(inverse.trashRecords).some(([key, record]) => {
        if (record === null) return false;
        return !object(record) || typeof record.board_id !== 'string' || typeof record.item_id !== 'string'
          || key !== `${record.board_id}\u0000${record.item_id}`
          || !Number.isSafeInteger(record.deleted_revision) || record.deleted_revision < 0
          || (record.deleted_by !== null && typeof record.deleted_by !== 'string')
          || (record.payload_json !== null && typeof record.payload_json !== 'string')
          || !['active', 'inactive', 'restored'].includes(record.trash_state)
          || (record.container_item_id !== null && typeof record.container_item_id !== 'string')
          || !Number.isSafeInteger(record.position) || record.position < 0
          || (record.deletion_root_id !== null && typeof record.deletion_root_id !== 'string')
          || typeof record.deleted_at !== 'string';
      })) {
    fail('A grouped undo record is invalid.', 409);
  }
  const resultBoardIds = result.boards.map((board: any) => board?.boardId);
  if (resultBoardIds.some((id: any) => typeof id !== 'string')
      || new Set<any>(resultBoardIds).size !== resultBoardIds.length
      || changedBoards.some(id => !resultBoardIds.includes(id))
      || resultBoardIds.some((id: any) => {
        const board = result.boards.find((value: any) => value.boardId === id);
        return (!Object.hasOwn(inverse.revisions, id) && !inverse.syncedOnlyBoardIds?.includes(id))
          || !Number.isSafeInteger(board?.revision)
          || (Object.hasOwn(inverse.revisions, id) && board.revision !== inverse.revisions[id]);
      })) {
    fail('A grouped undo record is invalid.', 409);
  }
  const rootResult = result.boards.find((board: any) => board.boardId === ctx.root);
  if (!Number.isSafeInteger(result.revision) || result.revision !== rootResult?.revision) {
    fail('A grouped undo record is invalid.', 409);
  }
  if (inverse.labelEffects !== undefined) {
    const changedIds = inverse.labelEffects.map((effect: any) => effect.expectedRow.id);
    if (!Array.isArray(result.changedLabelIds) || !equal([...result.changedLabelIds].sort(), [...changedIds].sort())) {
      fail('A grouped label undo record is invalid.', 409);
    }
  } else if (result.changedLabelIds !== undefined || result.createdLabel !== undefined) {
    fail('A grouped label undo record is invalid.', 409);
  }
  for (const [boardId, expectedRevision] of Object.entries<any>(inverse.revisions)) {
    assertHistoryRevisionAvailable(db, ctx.owner, boardId, expectedRevision);
  }
  assertNoRetiredHistoryReferences(db, ctx.owner, {
    boards: [...Object.keys(inverse.revisions), ...Object.keys(inverse.titles), ...Object.keys(inverse.boardTrash)],
    items: inverse.items,
    trashRecords: inverse.trashRecords,
    structures: [result, inverse]
  });
}

function loadUndoGroupTarget(ctx: any, mutationId: any, shared: any) {
  const stored = db.query(`SELECT result_json, inverse_json FROM mutation_dedup
    WHERE actor_user_id = ? AND board_id = ? AND mutation_id = ? AND datetime(expires_at) > datetime('now')`)
    .get(ctx.actor, ctx.root, mutationId);
  if (!stored) {
    const expired = db.query(`SELECT 1 FROM mutation_expired
      WHERE actor_user_id = ? AND board_id = ? AND mutation_id = ?`).get(ctx.actor, ctx.root, mutationId);
    fail(expired ? 'A grouped undo record has expired. Reload the saved boards.'
      : 'A grouped undo record is unavailable.', 410);
  }
  if (typeof stored.result_json !== 'string' || typeof stored.inverse_json !== 'string') {
    fail('A grouped undo record is invalid.', 409);
  }
  if (Buffer.byteLength(stored.result_json, 'utf8') > MAX_OPERATION_RESULT_BYTES
      || Buffer.byteLength(stored.inverse_json, 'utf8') > MAX_OPERATION_RESULT_BYTES) {
    fail('A grouped undo record is too large.', 409);
  }
  let result;
  let inverse: any;
  try {
    result = JSON.parse(stored.result_json);
    inverse = JSON.parse(stored.inverse_json);
  } catch { fail('A grouped undo record is invalid.', 409); }
  const namespace = shared ? 'shared' : 'owner';
  if (!object(result) || result.mutationId !== mutationId || result.boardId !== ctx.root
      || result.ownerUserId !== ctx.owner || result.operationNamespace !== namespace
      || !Array.isArray(result.boards) || !Array.isArray(result.operations) || result.operations.length === 0
      || !Array.isArray(result.inverseOperations) || result.inverseOperations.length !== 1
      || result.inverseOperations[0]?.type !== 'mutation.undo'
      || result.inverseOperations[0]?.targetBoardId !== ctx.root
      || result.inverseOperations[0]?.targetMutationId !== mutationId
      || !object(inverse) || !object(inverse.revisions) || !object(inverse.beforeRevisions)
      || Object.keys(inverse.revisions).length === 0
      || Object.keys(inverse.beforeRevisions).length !== Object.keys(inverse.revisions).length
      || !Object.keys(inverse.revisions).every(id => Number.isSafeInteger(inverse.beforeRevisions[id]))) {
    fail('A grouped undo record is invalid.', 409);
  }
  if (!Object.hasOwn(inverse.revisions, ctx.root)) fail('A grouped undo record is invalid.', 409);
  validateGroupedUndoSnapshot(ctx, result, inverse);
  if (result.quickNoteTransfer || inverse.quickNoteEffects !== undefined) {
    fail('Quick Note transfers cannot be grouped with another undo.', 409);
  }
  return { result, inverse };
}

function validatePositionOnlyFollowup(ctx: any, target: any, shared: any) {
  const { result, inverse } = target;
  const expectedResultKeys = [
    'mutationId', 'boardId', 'revision', 'ownerUserId', 'operationNamespace',
    'operations', 'boards', 'inverseOperations'
  ];
  if (!keysEqual(result, expectedResultKeys)
      || result.boards.length !== 1 || result.boards[0]?.boardId !== ctx.root
      || !Number.isSafeInteger(result.boards[0]?.revision)
      || result.revision !== result.boards[0].revision
      || result.boards[0].revision !== inverse.revisions[ctx.root]
      || !keysEqual(inverse.items, [ctx.root])
      || !keysEqual(inverse.revisions, [ctx.root])
      || !keysEqual(inverse.beforeRevisions, [ctx.root])
      || !keysEqual(inverse.titles, [ctx.root])
      || !keysEqual(inverse.containerModes, [ctx.root])
      || !keysEqual(inverse.boardTrash, [ctx.root])
      || !object(inverse.trashRecords) || Object.keys(inverse.trashRecords).length !== 0
      || inverse.labelEffects !== undefined
      || result.operations.length === 0) {
    fail('A grouped undo follow-up must contain only saved position changes on the same board.', 409);
  }
  // Replay only the saved position operations against the inverse snapshot.
  // This verifies each arrow translation against the canonical free endpoints
  // while preserving the legacy behavior for repeated x/y patches.
  const initialItems = inverse.items[ctx.root];
  if (!Array.isArray(initialItems)) fail('A grouped undo follow-up is invalid.', 409);
  const initialItemsById = new Map<any, any>(initialItems.map((item: any) => [item.id, item]));
  const workingItems = new Map<any, any>(initialItemsById);
  for (const operation of result.operations) {
    if (!object(operation) || operation.boardId !== ctx.root
        || typeof operation.itemId !== 'string' || !Number.isSafeInteger(operation.expectedItemRevision)) {
      fail('A grouped undo follow-up must contain only saved position changes on the same board.', 409);
    }
    const current = workingItems.get(operation.itemId);
    const initial = initialItemsById.get(operation.itemId);
    if (!current || !initial || initial.revision !== operation.expectedItemRevision) {
      fail('A grouped undo follow-up is invalid.', 409);
    }
    if (operation.type === 'item.translate') {
      if (!isItemTranslateOperation(operation)) fail('A grouped undo follow-up is invalid.', 409);
      const translated = translateItemPosition(current, operation.dx, operation.dy);
      if (!translated) fail('A grouped undo follow-up is invalid.', 409);
      workingItems.set(operation.itemId, translated);
      continue;
    }
    if (operation.type !== 'item.patch' || !object(operation.changes)
        || Object.keys(operation.changes).length === 0
        || Object.keys(operation.changes).some(key => key !== 'x' && key !== 'y')
        || Object.values<any>(operation.changes).some(value => !Number.isFinite(value))) {
      fail('A grouped undo follow-up must contain only saved position changes on the same board.', 409);
    }
    workingItems.set(operation.itemId, { ...current, ...operation.changes });
  }
  // The record loader already checks its saved namespace, access history
  // floor, and retired-ID references before this operation is accepted.
  if (result.operationNamespace !== (shared ? 'shared' : 'owner')) fail('A grouped undo record is invalid.', 409);
}

function cancelInvalidSyncDuplicatePrompts(ctx: any, beforeIndex: any, nextIndex: any) {
  if (ctx.undoing) return;
  const cancelled = ctx.cancelledSyncPromptIds || (ctx.cancelledSyncPromptIds = new Set<any>());
  const cancellations = ctx.cancelledSyncPrompts || (ctx.cancelledSyncPrompts = new Map<any, any>());
  for (const [id, entry] of nextIndex) {
    const marker = ['note', 'document'].includes(entry.item.type)
      ? entry.item.data?.syncDuplicatePrompt : undefined;
    if (marker?.state !== 'pending') continue;
    const previous = beforeIndex.get(id);
    const source = nextIndex.get(marker.sourceItemId);
    const sourceBefore = beforeIndex.get(marker.sourceItemId);
    const targetMoved = previous && previous.boardId !== entry.boardId;
    const sourceMovedOrChanged = source
      ? source.boardId !== marker.sourceBoardId || source.item.type !== entry.item.type
      : sourceBefore?.boardId === marker.sourceBoardId;
    if (!targetMoved && !sourceMovedOrChanged) continue;
    if (!ctx.touched.has(entry.boardId)) {
      fail('The sync choice is on another board. Open that board and resolve the choice before continuing.', 409);
    }
    const data = { ...entry.item.data };
    delete data.syncDuplicatePrompt;
    data.modifiedAt = Date.now();
    entry.item.data = data;
    cancelled.add(id);
    cancellations.set(id, { itemId: id, sourceBoardId: marker.sourceBoardId, sourceItemId: marker.sourceItemId });
  }
}

function validateDuplicateSyncPromptChanges(ctx: any, beforeIndex: any, nextIndex: any) {
  if (ctx.restore) return;
  for (const [id, entry] of nextIndex) {
    const marker = ['note', 'document'].includes(entry.item.type)
      ? entry.item.data?.syncDuplicatePrompt : undefined;
    const previous = beforeIndex.get(id);
    const priorMarker = ['note', 'document'].includes(previous?.item?.type)
      ? previous.item.data?.syncDuplicatePrompt : undefined;
    if (marker === undefined && priorMarker === undefined) continue;
    if (marker !== undefined && !isValidSyncDuplicatePrompt(marker)) {
      fail('Invalid duplicate prompt data.', 400);
    }
    if (marker?.state === 'pending' && entry.item.data?.syncedNote) {
      fail('A synced note cannot have a pending duplicate prompt.', 400);
    }
    if (!previous) {
      if (ctx.undoing) continue;
      if (!marker || marker.state !== 'pending') fail('A duplicate prompt must start in the pending state.', 400);
      const source = beforeIndex.get(marker.sourceItemId);
      if (!source || source.boardId !== entry.boardId || marker.sourceBoardId !== source.boardId || source.item.id === id
          || source.item.type !== entry.item.type) {
        fail('A duplicate prompt must name an existing note on the same board.', 409);
      }
      if (source.item.data?.syncDuplicatePrompt?.state === 'pending') {
        fail('Resolve the source note sync choice before duplicating it.', 409);
      }
      continue;
    }
    if (marker === undefined) {
      if (!ctx.undoing && !ctx.syncedNoteIds.has(id) && !ctx.cancelledSyncPromptIds?.has(id)) {
        fail('A duplicate prompt can only be cleared by linking or undo.', 409);
      }
      continue;
    }
    if (priorMarker === undefined) {
      if (!ctx.undoing) fail('A duplicate prompt can only be added when the copy is created.', 409);
    }
    if (priorMarker && (marker.sourceBoardId !== priorMarker.sourceBoardId
        || marker.sourceItemId !== priorMarker.sourceItemId)) {
      if (!ctx.undoing) fail('The copied note source cannot be changed.', 409);
    }
    if (priorMarker && marker.state !== priorMarker.state
        && !(priorMarker.state === 'pending' && marker.state === 'dismissed')
        && !ctx.undoing) {
      fail('The duplicate prompt state cannot be changed.', 409);
    }
  }
}

function applyUndoGroup(ctx: any, body: any, shared: any) {
  if (body.operations.length !== 1 || !isValidMutationUndoGroup(body.operations[0])) {
    fail('Invalid grouped undo request.', 400);
  }
  const op = body.operations[0];
  ctx.undoing = true;
  if (op.targetBoardId !== ctx.root) fail('Invalid grouped undo target.', 400);
  const epoch = db.query('SELECT value FROM operation_epoch WHERE id=1').get().value;
  if (op.targetMutationIds.some((id: any) => !id.startsWith(`${epoch}:`))) {
    fail('A grouped undo record belongs to an expired operation epoch.', 410);
  }
  let newestRootRevision = null;
  let expectedOlderRootRevision = null;
  let oldestInverse = null;
  const combinedSyncedEffects: any[] = [];
  for (let index = 0; index < op.targetMutationIds.length; index += 1) {
    const target = loadUndoGroupTarget(ctx, op.targetMutationIds[index], shared);
    if (index < op.targetMutationIds.length - 1) validatePositionOnlyFollowup(ctx, target, shared);
    const inverse = target.inverse;
    if (inverse.syncedEffects?.length) combinedSyncedEffects.unshift(...structuredClone(inverse.syncedEffects));
    if (index === 0) {
      newestRootRevision = inverse.revisions[ctx.root];
      expectedOlderRootRevision = inverse.beforeRevisions[ctx.root];
    } else if (inverse.revisions[ctx.root] !== expectedOlderRootRevision) {
      fail('Grouped undo records are not a continuous board history.', 409);
    }
    if (index === op.targetMutationIds.length - 1) {
      oldestInverse = structuredClone(inverse);
    } else {
      expectedOlderRootRevision = inverse.beforeRevisions[ctx.root];
    }
  }
  if (!oldestInverse || !Number.isSafeInteger(oldestInverse.beforeRevisions[ctx.root])
      || !Number.isSafeInteger(newestRootRevision)) {
    fail('A grouped undo record is invalid.', 409);
  }
  // Keep the oldest origin snapshot intact for every board it affected. Only
  // the root's expected current revision comes from the newest layout save.
  oldestInverse.revisions[ctx.root] = newestRootRevision;
  if (combinedSyncedEffects.length) oldestInverse.syncedEffects = combinedSyncedEffects;
  // Use the common single-inverse restore path. It checks all board access,
  // revision floors, graph integrity, attachment references, and side effects
  // before the enclosing immediate transaction can commit.
  applyUndoInverse(ctx, body, oldestInverse);
}

function attachmentReferenceWasPreviouslyValid(ctx: any, boardId: any, ref: any, beforeIndex: any) {
  const previous = beforeIndex.get(ref.itemId);
  if (previous?.boardId === boardId && (previous.containerId || null) === (ref.containerId || null)
      && previous.item?.type === 'file' && previous.item.data?.attachmentId === ref.attachmentId) return true;
  for (const record of [...ctx.trashRecords.values(), ...(ctx.restoreTrashRecords?.values() || [])]) {
    if (record.board_id !== boardId) continue;
    try {
      const snapshot = JSON.parse(record.payload_json || 'null');
      if (record.item_id === ref.itemId && snapshot?.type === 'file' && snapshot.data?.attachmentId === ref.attachmentId
          && (record.container_item_id || null) === (ref.containerId || null)) return true;
      if (snapshot?.type === 'column' && ref.containerId === record.item_id) {
        const nested = (snapshot.data?.cards || []).find((card: any) => card?.id === ref.itemId);
        if (nested?.type === 'file' && nested.data?.attachmentId === ref.attachmentId) return true;
      }
    } catch { /* Invalid trash payloads are rejected by restore processing. */ }
  }
  return false;
}

function validateAttachmentReferenceUse(ctx: any, boardId: any, ref: any, beforeIndex: any) {
  if (!ctx.attachmentRows.has(ref.attachmentId)) {
    ctx.attachmentRows.set(ref.attachmentId, db.query(`SELECT owner_user_id, created_by, origin_board_id, claimed_at
      FROM attachments WHERE id = ?`).get(ref.attachmentId) || null);
  }
  const attachment = ctx.attachmentRows.get(ref.attachmentId);
  if (!attachment || attachment.owner_user_id !== ctx.owner) fail('This file is not available to this board.', 403);
  if (ctx.trustedRestoreAttachmentRefs?.has(`${boardId}\u0000${ref.itemId}\u0000${ref.containerId || ''}\u0000${ref.attachmentId}`)) return;
  if (attachmentReferenceWasPreviouslyValid(ctx, boardId, ref, beforeIndex)) return;

  // The account owner may reuse any of the account's own immutable files.
  if (ctx.actor === ctx.owner) return;

  // An editor may claim their own pending upload only on the board for which
  // the server issued that upload. A client-supplied ID is not authorization.
  if (!attachment.claimed_at && attachment.created_by === ctx.actor && attachment.origin_board_id === boardId) return;

  // Otherwise the actor must still be able to read a live board that already
  // references this file. This supports same-owner copy without allowing an
  // editor to guess another attachment ID from the owner account.
  if (!ctx.authorizedAttachmentSources.has(ref.attachmentId)) {
    const sourceBoards = db.query('SELECT DISTINCT board_id FROM attachment_refs WHERE attachment_id = ?').all(ref.attachmentId);
    const authorized = sourceBoards.some(source => {
      const access: any = getBoardAccess(ctx.actor, source.board_id);
      return access?.ownerId === ctx.owner && !access.trashed;
    });
    ctx.authorizedAttachmentSources.set(ref.attachmentId, authorized);
  }
  if (ctx.authorizedAttachmentSources.get(ref.attachmentId)) return;
  fail('This file is not available to this board.', 403);
}

function validateFinal(ctx: any) {
  const beforeIndex = ctx.beforeGraphIndex ||= indexGraph(ctx.before);
  const itemDataBytes = (item: any) => {
    const old = beforeIndex.get(item.id)?.item;
    return old && typeof old.data_bytes === 'number' && sameOperationJson(old.data, item.data)
      ? old.data_bytes : Buffer.byteLength(JSON.stringify(item.data), 'utf8');
  };
  for (const boardId of ctx.touched) {
    const rows = ctx.items.get(boardId) || [];
    for (const row of rows) {
      const project = (item: any) => {
        if (item.type === 'note' || item.type === 'document') {
          const group = getSyncedNoteGroupForNote(item.id);
          if (group) {
            const projected = projectSyncedNoteData(item.data, JSON.parse(group.shared_data));
            if (!projected) fail('Stored synced note data is invalid.');
            item.data = projected;
            if (ctx.restoredItemIds.has(item.id)) item.type = group.item_type;
          }
        } else if (item.type === 'column') for (const card of cards(item)) project(card);
      };
      project(row);
    }
    if (rows.some((item: any) => !hasValidItemSection(item) || cards(item).some((card: any) => object(card) && Object.hasOwn(card, 'section')))) {
      fail('Invalid item section.', 400);
    }
    const invalid = validateBoardItems(rows, itemDataBytes);
    if (invalid) fail(invalid, 400);
  }
  for (const boardId of ctx.touched) {
    ctx.items.set(boardId, ctx.items.get(boardId).map(canonicalItemContent));
  }
  stampAttachedCommentCreators(ctx);
  let nextIndex = indexGraph(ctx.items);
  cancelInvalidSyncDuplicatePrompts(ctx, beforeIndex, nextIndex);
  validateDuplicateSyncPromptChanges(ctx, beforeIndex, nextIndex);
  const memberships = db.query(`SELECT m.note_id FROM synced_note_members m
    JOIN synced_note_groups g ON g.id = m.group_id WHERE g.owner_user_id = ?`).all(ctx.owner);
  for (const { note_id: noteId } of memberships) {
    const placement = nextIndex.get(noteId);
    if (placement && isBoardActive(ctx.boards, placement.boardId)
        && placement.item.type !== (getSyncedNoteGroupForNote(noteId)?.item_type || 'note')) {
      fail('A synced note cannot change type.');
    }
  }
  const commentError = validateCommentThreadIntegrity(ctx, nextIndex,
    indexCommentThreads(ctx.before), indexCommentThreads(ctx.items));
  if (commentError) fail(commentError, 403);
  const itemReactionError = validateItemReactionIntegrity(ctx, nextIndex);
  if (itemReactionError) fail(itemReactionError, 403);
  const taskAssignmentError = validateTaskAssignmentIntegrity(ctx);
  if (taskAssignmentError) fail(taskAssignmentError, 403);
  loadRelevantTrashRecords(ctx, beforeIndex, nextIndex);
  validateLinkLabelReferences(ctx, beforeIndex, nextIndex);
  for (const boardId of ctx.touched) {
    for (const ref of collectAttachmentReferences(ctx.items.get(boardId))) {
      validateAttachmentReferenceUse(ctx, boardId, ref, beforeIndex);
    }
  }
  const lifecycle = deriveTrashLifecycle(ctx, beforeIndex, nextIndex);
  ctx.desiredTrashRecords = lifecycle.desired;
  ctx.changedTrashRecords = lifecycle.changed;
  if (!ctx.restore) {
    for (const [id, entry] of nextIndex) {
      const previous = beforeIndex.get(id);
      if (previous && previous.item.type === entry.item.type && equal(previous.item.data, entry.item.data)) continue;
      let candidate = entry.item;
      if (entry.item.type === 'column' && Array.isArray(entry.item.data.cards)) {
        const oldCards = new Map<any, any>(cards(previous?.item || {}).map((card: any) => [card.id, card]));
        const changedCards = entry.item.data.cards.filter((card: any) => {
          const old = oldCards.get(card.id);
          return !old || old.type !== card.type || !equal(old.data, card.data);
        });
        candidate = { ...entry.item, data: { ...entry.item.data, cards: changedCards } };
      }
      const restoredSnapshot = ctx.restoredItemSnapshots.get(id);
      const isExactRestoredSnapshot = restoredSnapshot && equal(restoredSnapshot, content(entry.item, { topLevel: !entry.containerId }));
      const dataError = isExactRestoredSnapshot ? null : validateItemData(candidate, { nested: Boolean(entry.containerId) });
      if (dataError) fail(dataError, 400);
      if (entry.item.type === 'arrow') {
        for (const endpoint of ['startId', 'endId']) {
          const targetId = entry.item.data?.[endpoint];
          if (targetId === null || targetId === undefined) continue;
          if (nextIndex.get(targetId)?.item.type === 'arrow') fail(`Arrow ${id} cannot point to another arrow.`, 400);
        }
      }
    }
  }
  for (const [id, entry] of nextIndex) {
    const previous = beforeIndex.get(id);
    if (previous && previous.boardId !== entry.boardId) {
      if (ctx.actor !== ctx.owner && !ctx.restore) {
        fail('Only the board owner can move an active item between boards.', 403);
      }
      if (!ctx.touched.has(previous.boardId) || !ctx.touched.has(entry.boardId)) fail('A move requires both board revisions.');
    }
    if (entry.item.type === 'board' && !ctx.boards.has(id)) {
      ctx.boards.set(id, { id, kind: 'board', title: storedContainerTitle(entry.item.data.label), parentBoardId: null, revision: 0 });
      ctx.items.set(id, []);
    } else if (ctx.boards.has(id) && !isContainerPlacement(entry.item, ctx.boards.get(id))) {
      fail('An item cannot change its container type through this operation.');
    }
  }
  // Callers include arrow deletion in the batch. The inverse then restores
  // each arrow together with its endpoint items.
  const trashPlacements = buildTrashPlacements(ctx.desiredTrashRecords, ctx.boards);
  const trashSnapshots = new Map<any, any>([...ctx.trashRecords.values()].map(record => [record.item_id, record]));
  const restoredSnapshot = (record: any) => {
    try { return JSON.parse(record.payload_json || 'null'); }
    catch { fail('The saved trash item is invalid.', 409); }
  };
  const externalShortcutTargets = new Set<any>();
  const unavailableShortcutItemIds = new Set<any>();
  for (const [id, entry] of nextIndex) {
    if (entry.item.type !== 'shortcut') continue;
    const target = entry.item.data?.targetBoardId;
    if (typeof target !== 'string' || !target || ctx.boards.has(target)) continue;

    const previous = beforeIndex.get(id);
    const restoredTrashItem = ctx.restoredItemIds.has(id) ? trashSnapshots.get(id) : null;
    const restoredItem = restoredTrashItem ? restoredSnapshot(restoredTrashItem) : null;
    const oldTarget = previous?.item?.type === 'shortcut' ? previous.item.data?.targetBoardId
      : restoredItem?.type === 'shortcut' ? restoredItem.data?.targetBoardId : null;
    const trustedClone = ctx.trustedCloneSnapshots.get(id);
    const isExactTrustedClone = trustedClone && equal(trustedClone, content(entry.item, { topLevel: !entry.containerId }));
    if (target === oldTarget || isExactTrustedClone) {
      // Keep an existing or trusted shortcut stable when its target is no
      // longer visible to this actor. This allowance is tied to this item ID.
      unavailableShortcutItemIds.add(id);
      continue;
    }

    // Shared targets are outside the actor's owner graph. Add only accessible
    // board references to graph validation; never add foreign records to the
    // graph that the operation may persist.
    const access = getBoardAccess(ctx.actor, target);
    if (access && access.containerMode !== 'column') externalShortcutTargets.add(target);
  }
  const graph = validateOperationGraph({ itemsByBoard: ctx.items, boards: ctx.boards, trashPlacements, scoped: ctx.scoped,
    itemDataBytes,
    externalShortcutTargets, unavailableShortcutItemIds,
    unavailableShortcutTargets: listRetiredBoardIds(db, ctx.owner) });
  // Validate shortcut targets only after the final graph is built. This lets
  // one atomic batch create a board and a shortcut to it, while still
  // rejecting a newly introduced target outside the actor's access. Redacted
  // targets from shared reads are unchanged and remain valid.
  const previousItems = beforeIndex;
  const checkShortcut = (item: any, old: any, entry: any) => {
    if (item?.type === 'shortcut') {
      const target = item.data?.targetBoardId;
      const oldTarget = old?.item?.data?.targetBoardId;
      if (typeof target !== 'string' || !target) fail('A shortcut target is required.', 400);
      const stableTarget = target;
      const isNewLocalBoard = ctx.boards.has(target) && !ctx.beforeBoards.has(target);
      const trustedClone = ctx.trustedCloneSnapshots.get(item.id);
      const isExactTrustedClone = trustedClone && equal(trustedClone, content(item, { topLevel: !entry.containerId }));
      if (target !== oldTarget && !isNewLocalBoard && !isExactTrustedClone) {
        const access = getBoardAccess(ctx.actor, stableTarget);
        if (!access || (access.containerMode === 'column' && !ctx.restore)) {
          fail('The shortcut target is not accessible.', 403);
        }
      }
    }
  };
  for (const [id, entry] of nextIndex) {
    const previous = previousItems.get(id);
    const trashSnapshot = ctx.restoredItemIds.has(id) ? trashSnapshots.get(id) : null;
    const old = previous || (trashSnapshot ? { item: restoredSnapshot(trashSnapshot) } : null);
    checkShortcut(entry.item, old, entry);
  }
  for (const [id, next] of graph.boards) {
    const previous = ctx.beforeBoards.get(id);
    if (previous && previous.parentBoardId !== next.parentBoardId && ctx.actor !== ctx.owner) {
      fail('Only the owner can move or remove a nested board.', 403);
    }
  }
  ctx.boards = graph.boards;
  ctx.trashFlagChangedBoards = new Set<any>();
  for (const [boardId, anchor] of trashPlacements) {
    const board = ctx.boards.get(boardId);
    const timestamp = anchor.deletedAt || new Date().toISOString();
    if (board && board.trashed_at !== timestamp) {
      board.trashed_at = timestamp;
      ctx.trashFlagChangedBoards.add(boardId);
    }
  }
  for (const id of ctx.restoredItemIds) {
    const board = ctx.boards.get(id);
    if (board?.trashed_at) {
      board.trashed_at = null;
      ctx.trashFlagChangedBoards.add(id);
    }
  }
  for (const [id, board] of ctx.boards) {
    if (!ctx.scoped && board.parentBoardId && board.trashed_at && !trashPlacements.has(id)) {
      board.trashed_at = null;
      ctx.trashFlagChangedBoards.add(id);
    }
  }
  const reprojectedBoards = projectReactivatedSyncedNotes(ctx);
  for (const boardId of reprojectedBoards) {
    const rows = ctx.items.get(boardId) || [];
    if (rows.some((item: any) => !hasValidItemSection(item) || cards(item).some((card: any) => object(card) && Object.hasOwn(card, 'section')))) {
      fail('Invalid item section.', 400);
    }
    const invalid = validateBoardItems(rows, itemDataBytes);
    if (invalid) fail(invalid, 400);
  }
  if (reprojectedBoards.size) nextIndex = indexGraph(ctx.items);
  const beforeEntities = collectEntityEntries(ctx.before, ctx.beforeBoards);
  const nextEntities = collectEntityEntries(ctx.items, ctx.boards);
  const newEntities: any[] = [];
  const restoredEntities: any[] = [];
  for (const [id, kind] of nextEntities) {
    const previousKind = beforeEntities.get(id);
    if (previousKind) {
      if (previousKind !== kind && !(previousKind === 'item' && kind === 'board' && ctx.promotedContainerIds.has(id))) {
        fail('An entity ID cannot change its type.', 409);
      }
      continue;
    }
    const entry = { id, kind };
    if (ctx.restore || ctx.restoredItemIds.has(id)) restoredEntities.push(entry);
    else newEntities.push(entry);
  }
  assertEntityIdsOwned(db, ctx.owner, restoredEntities);
  assertEntityIdsAvailable(db, newEntities);
  reserveEntityIds(db, ctx.owner, newEntities);
  return { beforeIndex, nextIndex };
}

function persistContext(ctx: any, beforeIndex: any) {
  for (const write of ctx.pendingSyncedWrites || []) {
    if (write.kind === 'create') createSyncedNoteGroup(write.groupId, write.ownerId, write.sharedData, write.itemType || 'note');
    else if (write.kind === 'member') addSyncedNoteMember(write.noteId, write.groupId);
    else if (write.kind === 'update') updateSyncedNoteGroup(write.groupId, write.sharedData, write.revision);
  }
  const changedBoards = new Set<any>(ctx.touched);
  for (const boardId of ctx.trashFlagChangedBoards || []) changedBoards.add(boardId);
  for (const [boardId, board] of ctx.boards) {
    const old = ctx.beforeBoards.get(boardId);
    const parent = board.parentBoardId || null;
    if (!old) {
      const createdAt = currentUtcTimestamp();
      const paletteJson = board.default_color_palette_json === undefined
        ? getRandomStoredBoardColorPalette() : board.default_color_palette_json;
      board.created_at = createdAt;
      board.default_color_palette_json = paletteJson;
      db.query("INSERT INTO boards_v2(id,owner_user_id,parent_board_id,kind,title,container_mode,is_template,background_json,default_color_palette_json,created_at) VALUES(?,?,?,'board',?,?,?,?,?,?)")
        .run(boardId, ctx.owner, parent, board.title, containerMode(board), board.is_template || 0,
          board.background_json ?? null, paletteJson, createdAt);
      changedBoards.add(boardId);
    } else if (old.parentBoardId !== board.parentBoardId || old.title !== board.title || old.trashed_at !== board.trashed_at
        || containerMode(old) !== containerMode(board) || old.background_json !== board.background_json
        || old.default_color_palette_json !== board.default_color_palette_json
        || (old.is_template || 0) !== (board.is_template || 0)) {
      db.query('UPDATE boards_v2 SET parent_board_id=?, title=?, trashed_at=?, container_mode=?, is_template=?, background_json=?, default_color_palette_json=? WHERE id=?')
        .run(parent, board.title, board.trashed_at || null, containerMode(board), board.is_template || 0,
          board.background_json ?? null, board.default_color_palette_json ?? null, boardId);
      changedBoards.add(boardId);
    }
  }
  const saveTrash = db.query(`INSERT INTO item_tombstones(
      board_id,item_id,deleted_revision,deleted_by,payload_json,trash_state,container_item_id,position,deletion_root_id,deleted_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(board_id,item_id) DO UPDATE SET
      deleted_revision=excluded.deleted_revision,deleted_by=excluded.deleted_by,payload_json=excluded.payload_json,
      trash_state=excluded.trash_state,container_item_id=excluded.container_item_id,position=excluded.position,
      deletion_root_id=excluded.deletion_root_id,deleted_at=excluded.deleted_at`);
  for (const key of ctx.changedTrashRecords || []) {
    const record = ctx.desiredTrashRecords.get(key);
    if (!record) continue;
    saveTrash.run(record.board_id, record.item_id, record.deleted_revision || 0, record.deleted_by || ctx.actor,
      record.payload_json || null, record.trash_state, record.container_item_id || null,
      record.position || 0, record.deletion_root_id || record.item_id,
      record.deleted_at || new Date().toISOString());
  }
  // Delete touched rows only after the final account graph passes validation.
  // Removing all touched rows first permits an atomic move across containers.
  for (const boardId of ctx.touched) db.query('DELETE FROM board_items_v2 WHERE board_id=?').run(boardId);
  const insert = db.query(`INSERT INTO board_items_v2(id,board_id,type,x,y,section,data,position,revision,updated_by)
    VALUES(?,?,?,?,?,?,?,?,?,?)`);
  for (const boardId of ctx.touched) {
    ctx.items.get(boardId).forEach((item: any, position: any) => {
      const previous = beforeIndex.get(item.id);
      const unchanged = previous && previous.boardId === boardId && !previous.containerId && equal(content(previous.item), content(item));
      const tombstone = db.query('SELECT MAX(deleted_revision) AS revision FROM item_tombstones WHERE item_id=?').get(item.id);
      item.revision = unchanged ? previous.revision : Math.max(previous?.revision || 0, tombstone?.revision || 0) + 1;
      const data = JSON.stringify(stripSyncedNoteProjection(item).data);
      insert.run(item.id, boardId, item.type, item.x, item.y, itemSection(item), data, position, item.revision, ctx.actor);
      if (!unchanged) {
        const fields = ['type', 'x', 'y', 'section', 'data'].filter(key => !previous || !equal(previous.item[key], item[key]));
        for (const card of cards(item)) fields.push(`data.cards.${card.id}`);
        for (const field of fields) db.query(`INSERT INTO field_versions(board_id,item_id,field_path,revision,updated_by)
          VALUES(?,?,?,?,?) ON CONFLICT(board_id,item_id,field_path) DO UPDATE SET revision=excluded.revision,updated_by=excluded.updated_by`)
          .run(boardId, item.id, field, item.revision, ctx.actor);
      }
    });
    const attachmentRefs = collectAttachmentReferences(ctx.items.get(boardId));
    syncAttachmentReferences(db, boardId, ctx.owner, attachmentRefs, ctx.items.get(boardId));
    projectBoardSearchDocuments(db, boardId, ctx.items.get(boardId));
  }
  for (const boardId of changedBoards) {
    db.query('UPDATE boards_v2 SET revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(boardId);
    ctx.boards.get(boardId).revision = (ctx.beforeBoards.get(boardId)?.revision || 0) + 1;
  }
  if (ctx.restoreSourceRevisions) {
    recordUndoRevisionLinks(db, ctx.actor, Object.entries<any>(ctx.restoreSourceRevisions).map(([boardId, fromRevision]) => ({
      boardId,
      fromRevision,
      toRevision: ctx.boards.get(boardId)?.revision
    })));
  }
  return changedBoards;
}

function semanticallyChangedBoardIds(ctx: any, candidates: any) {
  const changed: any[] = [];
  for (const boardId of new Set<any>(candidates)) {
    const beforeBoard = ctx.beforeBoards.get(boardId);
    const nextBoard = ctx.boards.get(boardId);
    const boardChanged = !beforeBoard || !nextBoard
      || beforeBoard.title !== nextBoard.title
      || beforeBoard.parentBoardId !== nextBoard.parentBoardId
      || beforeBoard.trashed_at !== nextBoard.trashed_at
      || containerMode(beforeBoard) !== containerMode(nextBoard)
      || beforeBoard.background_json !== nextBoard.background_json
      || beforeBoard.default_color_palette_json !== nextBoard.default_color_palette_json
      || (beforeBoard.is_template || 0) !== (nextBoard.is_template || 0);
    const beforeItems = ctx.before.get(boardId) || [];
    const nextItems = ctx.items.get(boardId) || [];
    const itemsChanged = beforeItems.length !== nextItems.length
      || beforeItems.some((item: any, index: any) => !nextItems[index] || !equal(content(item), content(nextItems[index])));
    if (boardChanged || itemsChanged) changed.push(boardId);
  }
  return changed;
}

const hasOnlyKeys = (value: any, required: any, optional: any[] = []) => object(value)
  && required.every((key: any) => Object.hasOwn(value, key))
  && Object.keys(value).every(key => required.includes(key) || optional.includes(key));

const validatePreviewItemCreate = (operation: any, type: any) => {
  if (!hasOnlyKeys(operation, ['type', 'item']) || operation.type !== 'item.create') return false;
  const itemKeys = ['id', 'type', 'x', 'y', 'data'];
  if (!hasOnlyKeys(operation.item, itemKeys, ['section']) || operation.item.type !== type
      || !entityIdPattern.test(operation.item.id || '')
      || !Number.isFinite(operation.item.x) || !Number.isFinite(operation.item.y)
      || (operation.item.section !== undefined && operation.item.section !== 'canvas')) return false;

  const dataKeys = type === 'comment'
    ? ['messages', 'width', 'height']
    : ['strokes', 'width', 'height', 'originalWidth', 'originalHeight', 'scaleStrokes'];
  if (!hasOnlyKeys(operation.item.data, dataKeys, type === 'draw' ? ['createdAt'] : [])
      || Buffer.byteLength(JSON.stringify(operation.item.data), 'utf8') > MAX_ITEM_DATA_BYTES
      || validateItemData(operation.item)) return false;
  if (type === 'comment') return operation.item.data.messages.length === 0;
  return operation.item.data.scaleStrokes === true
    && (operation.item.data.createdAt === undefined
      || (Number.isSafeInteger(operation.item.data.createdAt) && operation.item.data.createdAt >= 0));
};

const validatePreviewFeedbackRequest = (body: any, targetBoardId: any) => {
  if (!hasOnlyKeys(body, ['mutationId', 'baseRevision', 'operations'])
      || !Array.isArray(body.operations) || !body.operations.length || body.operations.length > MAX_OPERATIONS) {
    fail('Invalid Preview feedback request.', 400);
  }
  const operations = body.operations;
  const drawingBatch = operations.every((operation: any) => validatePreviewItemCreate(operation, 'draw'));
  if (drawingBatch) return;
  if (operations.length === 1 && operations[0]?.type === 'item.react') {
    const reaction = operations[0];
    if (validateItemReactionOperation(reaction)
        || (reaction.boardId !== undefined && reaction.boardId !== targetBoardId)) {
      fail('Preview item reaction request is invalid.', 400);
    }
    return;
  }
  if (operations.length === 1 && ['comment.post', 'comment.edit'].includes(operations[0]?.type)) {
    const message = operations[0];
    if (!hasOnlyKeys(message, ['type', 'itemId', 'messageId', 'content', 'expectedItemRevision'], ['cardId', 'threadId', 'taskId'])
        || !integer(message.expectedItemRevision) || validateCommentOperation(message)) {
      fail('Preview supports only a reply to or edit of an existing Comment.', 400);
    }
    return;
  }
  if (operations.length !== 2 || !validatePreviewItemCreate(operations[0], 'comment')) {
    fail('Preview supports only new Comments and Drawings.', 400);
  }
    const threadId = operations[0].item.id;
  const message = operations[1];
  if (!hasOnlyKeys(message, ['type', 'itemId', 'messageId', 'content'])
      || message.type !== 'comment.post' || message.itemId !== threadId
      || validateCommentOperation(message)) {
    fail('Preview supports only a new Comment with its first message.', 400);
  }
};

const validateOwnerPreviewFeedbackContext = (actor: any, requested: any, preview: any, requireEnabled: any) => {
  if (!preview || preview.targetBoardId !== requested || preview.currentSession?.() !== true) {
    fail('The Preview session is no longer available.', 401);
  }
  const access: any = getOwnerPreviewFeedbackWriteAccess(actor, preview.rootBoardId, requested);
  if (!access || access.ownerId !== actor || access.boardId !== requested) {
    fail('The Preview board is no longer available.', 404);
  }
  if (requireEnabled && !access.publishedFeedbackEnabled) {
    fail('Preview feedback is disabled for this board.', 403, 'OWNER_PREVIEW_FEEDBACK_DISABLED');
  }
  return access;
};

function apply(actor: any, requested: any, body: any, shared = false, publication: Record<string, any> = {}, transfer: any = null, preview: any = null) {
  if (!object(body) || typeof body.mutationId !== 'string' || body.mutationId.length > 200
      || !integer(body.baseRevision) || !Array.isArray(body.operations) || !body.operations.length || body.operations.length > MAX_OPERATIONS) {
    fail('Invalid operation batch.', 400);
  }
  const undoGroupOperation = body.operations.find((operation: any) => operation?.type === 'mutation.undoGroup');
  const containsUndo = body.operations.some((operation: any) => operation?.type === 'mutation.undo');
  if ((undoGroupOperation && (body.operations.length !== 1 || !isValidMutationUndoGroup(undoGroupOperation)))
      || (containsUndo && body.operations.length !== 1)) {
    fail('Undo must be a separate batch.', 400);
  }
  const root = resolveRoot(actor, requested, shared);
  const access: any = requireEditor(actor, root, { allowReadOnly: true });
  if (!shared && access.ownerId !== actor) fail('Use the shared board operation route.', 403);
  if (preview) {
    if (shared) fail('Preview feedback is available only to the board owner.', 403);
    validateOwnerPreviewFeedbackContext(actor, requested, preview, false);
    validatePreviewFeedbackRequest(body, requested);
  }
  const epoch = db.query('SELECT value FROM operation_epoch WHERE id=1').get().value;
  if (!body.mutationId.startsWith(`${epoch}:`) || body.mutationId.length <= epoch.length + 1) fail('The mutation epoch has expired.', 410);
  const duplicate = db.query("SELECT result_json, inverse_json FROM mutation_dedup WHERE actor_user_id=? AND board_id=? AND mutation_id=? AND datetime(expires_at) > datetime('now')").get(actor, root, body.mutationId);
  if (duplicate) {
    const result = JSON.parse(duplicate.result_json);
    if (!object(result) || !Array.isArray(result.boards)
        || result.operationNamespace !== (shared ? 'shared' : 'owner')) fail('The saved mutation result is invalid.', 409);
    const savedOperations = Array.isArray(result.operations) ? result.operations : [];
    if (!transfer && !sameOperationList(body.operations, savedOperations)) {
      fail('This mutation ID was already used for another request.', 409);
    }
    const storedUndoGroupOperation = savedOperations.find((operation: any) => operation?.type === 'mutation.undoGroup');
    const storedUndoGroup = savedOperations.length === 1 && isValidMutationUndoGroup(savedOperations[0])
      ? savedOperations[0] : null;
    if ((undoGroupOperation && !sameMutationUndoGroup(storedUndoGroup, undoGroupOperation))
        || (storedUndoGroupOperation && !sameMutationUndoGroup(storedUndoGroup, undoGroupOperation))) {
      fail('This mutation ID was already used for another undo request.', 409);
    }
    if (transfer) {
      if (result._quickNoteTransferIdentity !== transfer.identity
          || result.quickNoteTransfer?.sourceNoteId !== transfer.noteId) fail('This mutation ID was already used for another request.', 409);
    }
    if (preview && (!object(result._ownerPreviewFeedbackIdentity)
        || result._ownerPreviewFeedbackIdentity.rootBoardId !== preview.rootBoardId
        || result._ownerPreviewFeedbackIdentity.targetBoardId !== requested
        || result._ownerPreviewFeedbackIdentity.baseRevision !== body.baseRevision)) {
      fail('This mutation ID was already used for another request.', 409);
    }
    if (preview) delete result._ownerPreviewFeedbackIdentity;
    delete result._quickNoteTransferIdentity;
    let storedInverse: Record<string, any> = {};
    try { storedInverse = JSON.parse(duplicate.inverse_json || '{}'); } catch { fail('The saved mutation inverse is invalid.', 409); }
    const passiveBoardIds = new Set<any>(Array.isArray(storedInverse.syncedOnlyBoardIds) ? storedInverse.syncedOnlyBoardIds : []);
    const visibleBoards: any[] = [];
    for (const board of result.boards) {
      if (typeof board?.boardId !== 'string') fail('The saved mutation result is invalid.', 409);
      const currentAccess = getBoardAccess(actor, board.boardId);
      if (!currentAccess) continue;
      if (!passiveBoardIds.has(board.boardId)) requireEditor(actor, board.boardId, { allowReadOnly: true });
      if ((board.containerMode ?? 'board') !== currentAccess.containerMode) {
        fail('The container type changed after this operation. Reload the saved board.');
      }
      board.trashed = Boolean(currentAccess.trashed);
      board.readOnly = Boolean(currentAccess.readOnly);
      board.containerMode = currentAccess.containerMode;
      if (Object.prototype.hasOwnProperty.call(board, 'accessRole')) board.accessRole = currentAccess.role;
      Object.assign(board, getBoardReferenceMetadata(db, collectBoardReferenceIds(board.items), currentAccess.ownerId));
      visibleBoards.push(board);
    }
    result.boards = visibleBoards;
    assertNoRetiredHistoryReferences(db, access.ownerId, {
      boards: result.boards.map((board: any) => board.boardId),
      items: Object.fromEntries(result.boards.map((board: any) => [board.boardId, board.items])),
      structures: [result]
    });
    for (const board of result.boards) assertHistoryRevisionAvailable(db, access.ownerId, board.boardId, board.revision);
    for (const sourceBoardId of result.cloneSourceBoardIds || []) {
      const sourceAccess = getBoardAccess(actor, sourceBoardId);
      if (!sourceAccess || sourceAccess.readOnly || sourceAccess.trashed) fail('A source board is no longer available.', 403);
    }
    if (result.labelCloneSourceBoardIds !== undefined) {
      if (!Array.isArray(result.labelCloneSourceBoardIds)
          || result.labelCloneSourceBoardIds.some((id: any) => typeof id !== 'string' || !entityIdPattern.test(id))
          || new Set<any>(result.labelCloneSourceBoardIds).size !== result.labelCloneSourceBoardIds.length) {
        fail('The saved Link copy result is invalid.', 409);
      }
      const actorOwnedDestinationResult = !shared && access.ownerId === actor
        && result.ownerUserId === actor;
      if (!actorOwnedDestinationResult) {
        for (const sourceBoardId of result.labelCloneSourceBoardIds) {
          const sourceAccess = getBoardAccess(actor, sourceBoardId);
          if (!sourceAccess || sourceAccess.trashed) fail('A Link source board is no longer available.', 403);
        }
      }
    }
    if (result.todoCloneSourceBoardIds !== undefined) {
      if (!Array.isArray(result.todoCloneSourceBoardIds)
          || result.todoCloneSourceBoardIds.some((id: any) => typeof id !== 'string' || !entityIdPattern.test(id))
          || new Set<any>(result.todoCloneSourceBoardIds).size !== result.todoCloneSourceBoardIds.length) {
        fail('The saved To-do copy result is invalid.', 409);
      }
      const actorOwnedDestinationResult = !shared && access.ownerId === actor
        && result.ownerUserId === actor;
      if (!actorOwnedDestinationResult) {
        for (const sourceBoardId of result.todoCloneSourceBoardIds) {
          const sourceAccess = getBoardAccess(actor, sourceBoardId);
          if (!sourceAccess || sourceAccess.trashed) fail('A To-do source board is no longer available.', 403);
        }
      }
    }
    if (result.commentCloneSourceBoardIds !== undefined) {
      if (!Array.isArray(result.commentCloneSourceBoardIds)
          || result.commentCloneSourceBoardIds.some((id: any) => typeof id !== 'string')
          || new Set<any>(result.commentCloneSourceBoardIds).size !== result.commentCloneSourceBoardIds.length) {
        fail('The saved comment copy result is invalid.', 409);
      }
      for (const sourceBoardId of result.commentCloneSourceBoardIds) {
        const sourceAccess = getBoardAccess(actor, sourceBoardId);
        if (!sourceAccess || sourceAccess.ownerId !== access.ownerId || sourceAccess.trashed) {
          fail('A comment source board is no longer available.', 403);
        }
      }
    }
    if (shared) result.boards = result.boards.map((board: any) => sanitizeSharedPayload(actor, board));
    return result;
  }
  if (db.query("SELECT 1 FROM mutation_expired WHERE actor_user_id=? AND board_id=? AND mutation_id=? UNION ALL SELECT 1 FROM mutation_dedup WHERE actor_user_id=? AND board_id=? AND mutation_id=? AND datetime(expires_at) <= datetime('now')").get(actor, root, body.mutationId, actor, root, body.mutationId)) {
    fail('The mutation result has expired. Reload saved boards before making another change.', 410);
  }
  if (preview) validateOwnerPreviewFeedbackContext(actor, requested, preview, true);
  if (access.readOnly) fail('This container is read-only.', 403);
  if (transfer) {
    const source = getQuickNoteForTransfer(actor, transfer.noteId);
    if (!source || source.state !== 'active' || source.revision !== transfer.sourceRevision) {
      fail('This Quick Note changed or is no longer available.', 409);
    }
    if (!Array.isArray(body.operations) || body.operations.length !== 1
        || body.operations[0]?.type !== 'item.create' || body.operations[0]?.item?.type !== 'note') {
      fail('Invalid Quick Note transfer.', 400);
    }
    body.operations[0].item.data = {
      content: source.content,
      widthGU: NOTE_DEFAULT_WIDTH_GU,
      width: getNoteWidthFromGridUnits(NOTE_DEFAULT_WIDTH_GU),
      autoHeight: true
    };
    transfer.source = source;
  }
  const ctx: any = loadContext(actor, root, access.ownerId, shared, isLocalSingleBoardBatch(body, root, transfer));
  if (preview && ctx.boards.get(root)?.revision !== body.baseRevision) {
    fail('The board has changed. Download your work, then reload the saved boards.');
  }
  if (preview && body.operations.length === 1 && body.operations[0]?.type === 'item.react') {
    const operation = body.operations[0];
    const rows = ctx.items.get(root) || [];
    const parent = rows.find((item: any) => item?.id === operation.itemId);
    const target = operation.cardId === undefined ? parent
      : parent?.type === 'column' ? parent.data?.cards?.find((card: any) => card?.id === operation.cardId) : null;
    if (!supportsItemReactions(target)) {
      fail('The Preview reaction target is no longer available.', 404, 'OWNER_PREVIEW_REACTION_TARGET_GONE');
    }
  }
  if (preview && body.operations.length === 1 && ['comment.post', 'comment.edit'].includes(body.operations[0]?.type)) {
    const commentOperation = body.operations[0];
    const { taskId: requestedTaskId, ...commentLocator } = commentOperation;
    let target;
    try {
      target = resolveCommentOperationTarget(ctx.items.get(root) || [], commentLocator);
    } catch (error: any) {
      if (error?.status === 404) {
        fail('The Preview Comment target is no longer available.', 404, 'OWNER_PREVIEW_COMMENT_TARGET_GONE');
      }
      throw error;
    }
    if (!target || target.thread?.type !== 'comment') {
      fail('The Preview Comment target is no longer available.', 404, 'OWNER_PREVIEW_COMMENT_TARGET_GONE');
    }
    originalItem(ctx, root, target.parent.id, commentOperation.expectedItemRevision);
    const isTaskAttached = target.thread.taskId !== undefined;
    if (isTaskAttached) {
      if (requestedTaskId !== target.thread.taskId || target.host?.type !== 'todo'
          || !target.host.data?.tasks?.some((task: any) => task?.id === target.thread.taskId)) {
        fail('The Preview Comment target is no longer available.', 404, 'OWNER_PREVIEW_COMMENT_TARGET_GONE');
      }
    } else if (requestedTaskId !== undefined) {
      fail('The Preview Comment target is no longer available.', 404, 'OWNER_PREVIEW_COMMENT_TARGET_GONE');
    }
    if (commentOperation.type === 'comment.edit') {
      const existingMessage = target.thread.data?.messages?.find((message: any) => message?.id === commentOperation.messageId);
      if (!existingMessage) {
        fail('The Preview Comment target is no longer available.', 404, 'OWNER_PREVIEW_COMMENT_TARGET_GONE');
      }
      if (!ownerPreviewCommentContentIsLossless(actor, preview.rootBoardId, requested, existingMessage.content)
          || !ownerPreviewCommentContentIsLossless(actor, preview.rootBoardId, requested, commentOperation.content)) {
        fail('This Comment has rich content that cannot be edited in Preview.', 403);
      }
    } else if (!ownerPreviewCommentContentIsLossless(actor, preview.rootBoardId, requested, commentOperation.content)) {
      fail('This Comment content cannot be saved in Preview.', 403);
    }
  }
  if (body.operations[0]?.type === 'mutation.undoGroup') applyUndoGroup(ctx, body, shared);
  else if (body.operations[0]?.type === 'mutation.undo') applyUndo(ctx, body);
  else applyOperations(ctx, body);
  const { beforeIndex, nextIndex } = validateFinal(ctx);
  validateMentionCloneIntents(ctx, body.operations, beforeIndex, nextIndex);
  const attachedCommentMoves = attachedCommentMentionMoves(beforeIndex, nextIndex);
  const attachedCommentMessageChangesList = attachedCommentMessageChanges(beforeIndex, nextIndex);
  const mentionOccurrences = newMentionOccurrences(ctx, beforeIndex, nextIndex, attachedCommentMoves.suppressCounts);
  const taskAssignmentNotificationChanges = collectTaskAssignmentNotificationChanges(ctx);
  const movedTaskReminderLinks: any[] = [];
  const movedTaskAssignmentLinks: any[] = [];
  const movedMentionLinks: any[] = [];
  for (const [itemId, previous] of beforeIndex) {
    const next = nextIndex.get(itemId);
    if (!next || previous.boardId === next.boardId) continue;
    const oldMentionCounts = new Map<any, any>();
    for (const occurrence of collectItemMentionOccurrences(previous.item)) {
      const key = [occurrence.userId, occurrence.contextType, occurrence.contextId,
        occurrence.threadId || '', occurrence.taskId || ''].join('\u0000');
      oldMentionCounts.set(key, { occurrence, count: (oldMentionCounts.get(key)?.count || 0) + 1 });
    }
    const newMentionCounts = new Map<any, any>();
    for (const occurrence of collectItemMentionOccurrences(next.item)) {
      const key = [occurrence.userId, occurrence.contextType, occurrence.contextId,
        occurrence.threadId || '', occurrence.taskId || ''].join('\u0000');
      newMentionCounts.set(key, (newMentionCounts.get(key) || 0) + 1);
    }
    for (const [key, { occurrence, count }] of oldMentionCounts) {
      const survivingCount = Math.min(count, newMentionCounts.get(key) || 0);
      if (survivingCount > 0) movedMentionLinks.push({ itemId, fromBoardId: previous.boardId,
        toBoardId: next.boardId, containerId: next.containerId, userId: occurrence.userId,
        contextType: occurrence.contextType, contextId: occurrence.contextId,
        threadId: occurrence.threadId || null, taskId: occurrence.taskId || null });
    }
    if (previous.item.type !== 'todo' || next.item.type !== 'todo') continue;
    const survivingTaskIds = new Set<any>((next.item.data?.tasks || []).map((task: any) => task?.id).filter((id: any): boolean => typeof id === 'string'));
    for (const task of previous.item.data?.tasks || []) {
      if (typeof task?.id === 'string' && survivingTaskIds.has(task.id)) {
        movedTaskReminderLinks.push({ itemId, taskId: task.id, fromBoardId: previous.boardId, toBoardId: next.boardId });
        movedTaskAssignmentLinks.push({ itemId, taskId: task.id, fromBoardId: previous.boardId, toBoardId: next.boardId });
      }
    }
  }
  if (transfer) {
    const moved = markQuickNoteMoved(actor, transfer.noteId, transfer.sourceRevision);
    ctx.quickNoteInverseEffects = [{ noteId: transfer.noteId, expectedRevision: moved.revision,
      state: 'active', content: transfer.source.content }];
  }
  if (ctx.quickNoteEffects?.length) {
    ctx.quickNoteInverseEffects = ctx.quickNoteEffects.map((effect: any) => {
      const current = applyQuickNoteTransferEffect(actor, effect.noteId, effect.expectedRevision, effect.state, effect.content);
      return { noteId: effect.noteId, expectedRevision: current.revision,
        state: effect.state === 'active' ? 'moved' : 'active',
        content: effect.state === 'active' ? null : effect.restoreContent,
        ...(effect.state === 'active' ? { restoreContent: effect.content } : {}) };
    });
  }
  publication.referenceAccessChangedBoardIds = hierarchyAccessImpact(ctx.beforeBoards, ctx.boards);
  publication.searchAccessChangedBoardIds = [...new Set<any>([
    ...publication.referenceAccessChangedBoardIds,
    ...(ctx.trashFlagChangedBoards || [])
  ])];
  // Capture users who can search these boards before parent links change.
  // The post-commit pass adds users who gain access through the new hierarchy.
  const searchAccessRecipients = collectSearchAccessRecipientsForBoards(publication.searchAccessChangedBoardIds);
  publication.searchAccessChangedUserIds = searchAccessRecipients || [];
  publication.searchAccessRecipientLookupFailed = searchAccessRecipients === null;
  const boardStructureChanges: any[] = [];
  for (const [boardId, board] of ctx.boards) {
    const beforeBoard = ctx.beforeBoards.get(boardId);
    if (!beforeBoard || beforeBoard.title !== board.title
        || beforeBoard.parentBoardId !== board.parentBoardId
        || beforeBoard.trashed_at !== board.trashed_at
        || containerMode(beforeBoard) !== containerMode(board)
        || beforeBoard.background_json !== board.background_json
        || beforeBoard.default_color_palette_json !== board.default_color_palette_json
        || (beforeBoard.is_template || 0) !== (board.is_template || 0)) boardStructureChanges.push(boardId);
  }
  for (const boardId of ctx.beforeBoards.keys()) {
    if (!ctx.boards.has(boardId)) boardStructureChanges.push(boardId);
  }
  const semanticChanges = semanticallyChangedBoardIds(ctx, [
    ...ctx.touched,
    ...(ctx.trashFlagChangedBoards || []),
    ...boardStructureChanges
  ]);
  const changedBoards = persistContext(ctx, beforeIndex);
  recordMentionNotifications(actor, body.mutationId, mentionOccurrences.filter(occurrence => changedBoards.has(occurrence.boardId)));
  recordTaskAssignmentNotifications(actor, body.mutationId, taskAssignmentNotificationChanges);
  retargetMentionNotifications(movedMentionLinks);
  retargetAttachedCommentMentionNotifications(attachedCommentMessageChangesList);
  retargetDeliveredTaskReminderNotifications(movedTaskReminderLinks);
  retargetTaskAssignmentNotifications(movedTaskAssignmentLinks);
  for (const changedBoardId of changedBoards) reconcileTaskReminderNotifications(changedBoardId);
  recordBoardChangeNotifications(actor, semanticChanges.filter(boardId => changedBoards.has(boardId)));
  publication.changedBoardIds = [...changedBoards];
  const payloads: any[] = [];
  let resultBytes = Buffer.byteLength(JSON.stringify(body.operations), 'utf8');
  for (const boardId of changedBoards) {
    const boardAccess = getBoardAccess(actor, boardId);
    if (!boardAccess) continue;
    const payload = actor === ctx.owner && !ctx.shared ? getBoardPayload(boardId, ctx.owner)
      : getSharedBoardPayload(actor, boardAccess);
    const operationPayload = { ...payload, boardId, sharedBoardId: boardId, revision: ctx.boards.get(boardId).revision,
      operationEpoch: epoch, ownerUserId: ctx.owner, operationNamespace: shared ? 'shared' : 'owner' };
    resultBytes += Buffer.byteLength(JSON.stringify(operationPayload), 'utf8');
    if (resultBytes > MAX_OPERATION_RESULT_BYTES) fail('The operation result is too large.', 413);
    payloads.push(operationPayload);
  }
  const inverseBoards = [...changedBoards].filter(boardId => !ctx.createdBoardIds.has(boardId) && !ctx.syncedOnlyBoards.has(boardId));
  const revisionBoards = [...changedBoards].filter(boardId => !ctx.syncedOnlyBoards.has(boardId));
  const inverse = {
    items: Object.fromEntries(inverseBoards.map(boardId => [boardId, ctx.before.get(boardId) || []])),
    titles: Object.fromEntries(inverseBoards.map(boardId => [boardId, ctx.beforeBoards.get(boardId)?.title ?? ctx.boards.get(boardId).title])),
    containerModes: Object.fromEntries(inverseBoards.map(boardId => [boardId,
      ctx.promotedContainerIds.has(boardId) ? 'column' : containerMode(ctx.beforeBoards.get(boardId))])),
    ...(body.operations.some((operation: any) => operation.type === 'board.template') || ctx.restoredTemplates
      ? { templates: Object.fromEntries(inverseBoards.map(boardId => [boardId, Boolean(ctx.beforeBoards.get(boardId)?.is_template)])) } : {}),
    revisions: Object.fromEntries(revisionBoards.map(boardId => [boardId, ctx.boards.get(boardId).revision])),
    beforeRevisions: Object.fromEntries(revisionBoards.map(boardId => [boardId, ctx.beforeBoards.get(boardId)?.revision ?? 0])),
    trashRecords: inverseTrashRecords(ctx.trashRecords, ctx.changedTrashRecords || new Set<any>()),
    boardTrash: Object.fromEntries(inverseBoards.map(boardId => [boardId, ctx.beforeBoards.get(boardId)?.trashed_at || null])),
    defaultColorPalettes: Object.fromEntries(inverseBoards.map(boardId => [boardId,
      ctx.beforeBoards.get(boardId)?.default_color_palette_json ?? null])),
    ...(body.operations.some((operation: any) => ['board.background', 'board.applyTemplate'].includes(operation.type)) || ctx.restoredBackgrounds
      ? { backgrounds: Object.fromEntries(inverseBoards.map(boardId => [boardId, parseBoardBackground(ctx.beforeBoards.get(boardId)?.background_json)])) } : {}),
    ...(ctx.labelEffects?.length ? { labelEffects: structuredClone(ctx.labelEffects) } : {}),
    ...(ctx.quickNoteInverseEffects?.length ? { quickNoteEffects: ctx.quickNoteInverseEffects } : {}),
    ...(ctx.syncedEffects?.length ? { syncedEffects: structuredClone(ctx.syncedEffects) } : {}),
    ...(ctx.syncedOnlyBoards?.size ? { syncedOnlyBoardIds: [...ctx.syncedOnlyBoards] } : {})
  };
  applyTablePasteUndoSnapshots(ctx, inverse.items);
  const result = {
    mutationId: body.mutationId, boardId: root, revision: ctx.boards.get(root).revision,
    ownerUserId: ctx.owner,
    operationNamespace: shared ? 'shared' : 'owner',
    operations: body.operations, boards: payloads,
    ...(ctx.cancelledSyncPrompts?.size ? { cancelledSyncPrompts: [...ctx.cancelledSyncPrompts.values()] } : {}),
    ...(transfer ? { quickNoteTransfer: { sourceNoteId: transfer.noteId, sourceRevision: transfer.sourceRevision,
      destinationBoardId: root, destinationItemId: body.operations[0].item.id } } : {}),
    ...(ctx.cloneSourceBoardIds ? { cloneSourceBoardIds: ctx.cloneSourceBoardIds } : {}),
    ...(ctx.labelCloneSourceBoardIds?.size ? { labelCloneSourceBoardIds: [...ctx.labelCloneSourceBoardIds] } : {}),
    ...(ctx.todoCloneSourceBoardIds?.size ? { todoCloneSourceBoardIds: [...ctx.todoCloneSourceBoardIds] } : {}),
    ...(ctx.createdLabel ? { createdLabel: ctx.createdLabel } : {}),
    ...(ctx.changedLabelIds?.length ? { changedLabelIds: [...new Set<any>(ctx.changedLabelIds)] } : {}),
    ...(ctx.commentCloneSourceBoardIds?.size ? { commentCloneSourceBoardIds: [...ctx.commentCloneSourceBoardIds] } : {}),
    inverseOperations: [{ type: 'mutation.undo', targetBoardId: root, targetMutationId: body.mutationId }]
  };
  const storedResult = {
    ...result,
    ...(transfer ? { _quickNoteTransferIdentity: transfer.identity } : {}),
    ...(preview ? { _ownerPreviewFeedbackIdentity: {
      rootBoardId: preview.rootBoardId,
      targetBoardId: requested,
      baseRevision: body.baseRevision
    } } : {})
  };
  const resultJson = JSON.stringify(storedResult);
  if (Buffer.byteLength(resultJson, 'utf8') > MAX_OPERATION_RESULT_BYTES) fail('The operation result is too large.', 413);
  db.query(`INSERT INTO mutation_dedup(actor_user_id,board_id,mutation_id,result_json,inverse_json,expires_at)
    VALUES(?,?,?,?,?,datetime('now','+7 days'))`).run(actor, root, body.mutationId, resultJson, JSON.stringify(inverse));
  return result;
}

// Cleanup has its own transaction so a rejected old retry cannot roll back its
// expiry marker. Markers are retained for the lifetime of the actor and board.
function cleanupExpiredMutations() {
  const cleanup = db.transaction(() => {
    const expired = db.query(`SELECT m.actor_user_id, m.board_id, m.mutation_id,
        m.result_json, m.inverse_json, b.owner_user_id
      FROM mutation_dedup m JOIN boards_v2 b ON b.id = m.board_id
      WHERE datetime(m.expires_at)<=datetime('now')`).all();
    const candidatesByOwner = new Map<any, any>();
    const unsafeOwners = new Set<any>();
    for (const row of expired) {
      if (!candidatesByOwner.has(row.owner_user_id)) candidatesByOwner.set(row.owner_user_id, new Set<any>());
      for (const raw of [row.result_json, row.inverse_json]) {
        if (raw === null) continue;
        const collected = collectAttachmentIdsFromSavedJson(raw);
        if (collected.malformed) {
          unsafeOwners.add(row.owner_user_id);
          continue;
        }
        for (const id of collected.ids) candidatesByOwner.get(row.owner_user_id).add(id);
      }
    }
    db.exec(`INSERT OR IGNORE INTO mutation_expired(actor_user_id,board_id,mutation_id)
      SELECT actor_user_id,board_id,mutation_id FROM mutation_dedup WHERE datetime(expires_at)<=datetime('now');
      DELETE FROM mutation_dedup WHERE datetime(expires_at)<=datetime('now');`);
    let queuedCount = 0;
    db.exec('SAVEPOINT attachment_gc');
    try {
      for (const [ownerId, attachmentIds] of candidatesByOwner) {
        if (unsafeOwners.has(ownerId) || attachmentIds.size === 0) continue;
        queuedCount += queueUnreferencedTrashAttachments(db, ownerId, attachmentIds).queuedCount;
      }
      db.exec('RELEASE SAVEPOINT attachment_gc');
    } catch (error: any) {
      // Keep expiry markers durable even if attachment collection fails.
      db.exec('ROLLBACK TO SAVEPOINT attachment_gc; RELEASE SAVEPOINT attachment_gc');
      if (typeof error?.code !== 'string' || !error.code.startsWith('SQLITE_CONSTRAINT')) throw error;
      console.warn('Attachment cleanup skipped after a cleanup queue constraint error.');
      queuedCount = 0;
    }
    return queuedCount;
  }).immediate();
  if (cleanup > 0) void processAttachmentCleanupQueue(db).catch(() => {});
}

export function startMutationRetention() {
  const timer = setInterval(() => {
    try { cleanupExpiredMutations(); }
    catch { console.warn('Mutation retention failed.'); }
  }, 60 * 60 * 1000);
  timer.unref?.();
  return () => clearInterval(timer);
}

export function applyBoardOperations(actor: any, boardId: any, body: any, { shared = false }: any = {}) {
  const publication: Record<string, any> = {};
  const result = db.transaction(() => apply(actor, boardId, body, shared, publication)).immediate();
  publishBoardChanges(publication.changedBoardIds || (result.boards || []).map((board: any) => board.sharedBoardId || board.boardId),
    publication.referenceAccessChangedBoardIds || []);
  publishSearchAccessChangesForBoards(publication.searchAccessChangedBoardIds || [],
    publication.searchAccessChangedUserIds || [], publication.searchAccessRecipientLookupFailed === true);
  return result;
}

export function applyOwnerPreviewFeedbackOperations(actor: any, rootBoardId: any, targetBoardId: any, body: any, currentSession: any) {
  const publication: Record<string, any> = {};
  const preview = { rootBoardId, targetBoardId, currentSession };
  const result = db.transaction(() => apply(actor, targetBoardId, body, false, publication, null, preview)).immediate();
  publishBoardChanges(publication.changedBoardIds || (result.boards || []).map((board: any) => board.sharedBoardId || board.boardId),
    publication.referenceAccessChangedBoardIds || []);
  publishSearchAccessChangesForBoards(publication.searchAccessChangedBoardIds || [],
    publication.searchAccessChangedUserIds || [], publication.searchAccessRecipientLookupFailed === true);
  return result;
}

export function transferQuickNoteToBoard(actor: any, sourceNoteId: any, body: any) {
  const section = body?.section ?? 'canvas';
  const safeId = (value: any) => typeof value === 'string' && /^[0-9A-Za-z_-]{1,128}$/.test(value);
  if (typeof actor !== 'string' || typeof sourceNoteId !== 'string' || !object(body)
      || Object.keys(body).some(key => !['sourceRevision', 'targetBoardId', 'baseRevision', 'mutationId', 'x', 'y', 'section'].includes(key))
      || !safeId(sourceNoteId) || !integer(body.sourceRevision) || body.sourceRevision < 1 || !safeId(body.targetBoardId)
      || !integer(body.baseRevision) || typeof body.mutationId !== 'string'
      || !Number.isFinite(body.x) || !Number.isFinite(body.y)
      || !hasValidItemSection({ id: 'quick-note-transfer', type: 'note', x: body.x, y: body.y, section, data: {} })) {
    fail('Invalid Quick Note transfer.', 400);
  }
  const ownerAccess = resolveBoardForUser(actor, body.targetBoardId);
  const ownerTarget = ownerAccess?.role === 'owner' ? ownerAccess.boardId : body.targetBoardId;
  const access: any = ownerAccess?.role === 'owner' ? ownerAccess : getBoardAccess(actor, body.targetBoardId);
  if (!access || !['owner', 'editor'].includes(access.role)) fail('You cannot change this board.', access ? 403 : 404);
  const shared = access.role !== 'owner';
  const destinationItemId = randomUUID();
  const transfer = {
    noteId: sourceNoteId,
    sourceRevision: body.sourceRevision,
    identity: JSON.stringify([sourceNoteId, body.sourceRevision, body.targetBoardId, body.baseRevision,
      body.x, body.y, section, shared])
  };
  const operationBody = {
    mutationId: body.mutationId,
    baseRevision: body.baseRevision,
    operations: [{ type: 'item.create', boardId: ownerTarget,
      item: { id: destinationItemId, type: 'note', x: body.x, y: body.y,
        section, data: { content: { type: 'doc', content: [{ type: 'paragraph' }] } } } }]
  };
  const publication: Record<string, any> = {};
  const result = db.transaction(() => apply(actor, body.targetBoardId, operationBody, shared, publication, transfer)).immediate();
  publishBoardChanges(publication.changedBoardIds || (result.boards || []).map((board: any) => board.sharedBoardId || board.boardId),
    publication.referenceAccessChangedBoardIds || []);
  publishSearchAccessChangesForBoards(publication.searchAccessChangedBoardIds || [],
    publication.searchAccessChangedUserIds || [], publication.searchAccessRecipientLookupFailed === true);
  return result;
}

export function ensureOperationEpoch() {
  const epoch = db.query('SELECT value FROM operation_epoch WHERE id=1').get()?.value;
  if (typeof epoch !== 'string' || !epoch) throw new Error('The current database has no operation epoch.');
  return epoch;
}
