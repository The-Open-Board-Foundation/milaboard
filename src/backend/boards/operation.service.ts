import { STALE_BOARD_REVISION } from '../../shared/config/boardProtocol';
import { listAdditionalLabelReferences } from '../labels/additional-label-references';
import { MAX_BOARD_DELTA_BYTES, MAX_BOARD_DELTA_REPLACEMENTS, type BoardDeltaMessage, type BoardRevisionDelta } from '../../shared/domain/boardDelta';
import { deepEqual } from '../../shared/domain/deepEqual';
import { createLogger, formatError } from '../utils/logger';
import { createUndoHandlers } from './operations/undo';
import { createItemHandlers, createOperationHandler } from './operations/handlers/item.handlers';
import { createBoardHandlers } from './operations/handlers/board.handlers';
import { storedContainerTitle } from '../../shared/domain/containerContent';
import { randomUUID } from 'node:crypto';
import { getSyncedNoteGroupForNote, listSyncedNoteMembers, createSyncedNoteGroup, addSyncedNoteMember,
  updateSyncedNoteGroup, getSyncedNoteGroup, removeSyncedNoteMember, stripSyncedNoteProjection, projectSyncedNoteItems } from './synced-notes.repository';
import { validateSyncedNoteSharedData, projectSyncedNoteData, isSyncedNoteMetadata } from '../../shared/domain/syncedNote';
import { db } from '../database/connection';
import { currentUtcTimestamp } from '../database/timestamp';
import { getBoardAccess, getSharedBoardPayload, resolveBoardForUser, sanitizeSharedPayload } from './access.service';
import { ownerPreviewCommentContentIsLossless } from './public-links.service';
import { sameOperationJson, sameOperationList } from './operations/dedup';
import { createSyncedNoteOperations, isBoardActive } from './operations/synced-notes-sync';
import { validateOwnerPreviewFeedbackContext, validatePreviewFeedbackRequest } from './operations/preview-feedback';
import { getBoardReferenceMetadata } from './content-counts.repository';
import { collectBoardReferenceIds } from '../../shared/domain/boardReferences';
import { getBoardPayload } from './board.service';
import { loadOwnerBoardGraph } from './board-graph.repository';
import { validateBoardItems } from '../validation';
import { isValidSyncDuplicatePrompt, validateItemData } from '../../shared/domain/itemValidation';
import { normalizeItemContent } from '../../shared/domain/itemContent';
import { collectAttachmentReferences } from '../../shared/domain/attachmentReferences';
import { matchesCrossOwnerLabelCopySnapshot } from '../../shared/domain/crossOwnerLabelCopy';
import { collectItemLabelReferences, isLabelableItemType } from '../../shared/domain/itemLabels';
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
import { isCommentOperationType } from '../../shared/domain/commentOperations';
import { isItemReactionOperationType, stripItemReactions } from '../../shared/domain/itemReactions';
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
import { reconcileChangedTaskReminders, retargetDeliveredTaskReminderNotifications } from './task-reminder-notifications';
import { validateNoteContent } from '../../shared/domain/noteContent';
import { getNoteWidthFromGridUnits, NOTE_DEFAULT_WIDTH_GU } from '../../shared/domain/itemGeometry';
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

const logger = createLogger('operations');

const fail: (message: string, status?: number, code?: string) => never = (message, status = 409, code = undefined) => {
  throw Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
};
const object = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const entityIdPattern = /^[0-9A-Za-z_-]{1,128}$/;
const equal = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
const content = (item: any, { topLevel = true }: any = {}) => ({ id: item.id, type: item.type, x: item.x, y: item.y,
  ...(topLevel ? { section: itemSection(item) } : {}), data: item.data });
const canonicalItemContent = (item: any) => {
  const normalized = normalizeItemContent(item);
  if (!normalized) fail('Invalid card content.', 400);
  return normalized;
};
function restoreAttachedCommentCreator(item: any, snapshot: any) {
  const trustedCreatorId = snapshot.data?.creatorId;
  if (trustedCreatorId === undefined) {
    if (item.data && Object.hasOwn(item.data, 'creatorId')) {
      const data = { ...item.data };
      delete data.creatorId;
      item.data = data;
    }
  } else {
    item.data = { ...item.data, creatorId: trustedCreatorId };
  }
}

function preserveAttachedCommentCreator(item: any, previous: any) {
  const currentCreatorId = item.data?.creatorId;
  const previousCreatorId = previous.data?.creatorId;
  if (previousCreatorId === undefined) {
    if (currentCreatorId !== undefined) fail('A comment thread creator cannot be changed.', 403);
  } else if (currentCreatorId !== undefined && currentCreatorId !== previousCreatorId) {
    fail('A comment thread creator cannot be changed.', 403);
  } else if (currentCreatorId === undefined) {
    item.data = { ...item.data, creatorId: previousCreatorId };
  }
}

const stampAttachedCommentCreators = (ctx: any) => {
  if (ctx.restore) return;
  const previousThreads = indexCommentThreads(ctx.before);
  for (const [id, entry] of indexCommentThreads(ctx.items)) {
    if (entry.kind !== 'attached-comment') continue;
    const restoredSnapshot = ctx.restoredItemSnapshots.get(id);
    if (restoredSnapshot) {
      restoreAttachedCommentCreator(entry.item, restoredSnapshot);
      continue;
    }
    const previous = previousThreads.get(id)?.item;
    if (!previous && ctx.restoredItemIds.has(id)) continue;
    if (previous) {
      preserveAttachedCommentCreator(entry.item, previous);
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

function isLocalItemOperation(op: any, root: any, types: Map<any, any>) {
  if (['item.patch', 'item.delete', 'item.move'].includes(op.type)) {
    if (op.type === 'item.move') return op.toBoardId === root && op.changes?.type === undefined
      && !['board', 'column'].includes(types.get(op.itemId));
    return !['board', 'column'].includes(types.get(op.itemId)) && op.changes?.type === undefined;
  }
  return op.type === 'item.translate' || op.type === 'item.reorder'
    || isCommentOperationType(op.type) || isItemReactionOperationType(op.type)
    || isTaskAssignmentOperationType(op.type);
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
    } else if (!isLocalItemOperation(op, root, types)) return false;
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
  const visible = ({ board_id: boardId }: { board_id: string }) => {
    const access = getBoardAccess(actorId, boardId);
    return Boolean(access && !access.trashed);
  };
  const indexed = db.query('SELECT DISTINCT board_id FROM item_label_refs WHERE label_id = ?').all(labelId);
  if (indexed.some(visible) || listAdditionalLabelReferences(db, labelId).some(visible)) {
    cache.set(labelId, true);
    return true;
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
  if (!source || !source.item) fail('The copied item source is not available.', 404);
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
  if (!source || !source.item) fail('The copied To-do source is not available.', 404);
  return { ...source, ownerId: access.ownerId };
}

function validateCopiedTodoAssignees(ctx: any, source: any, sourcePlacement: any, target: any, destinationBoardId: any) {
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
}

function validateSharedTodoSource(ctx: any, op: any, source: any, target: any) {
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
  return sourcePlacement;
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
    const sourcePlacement = validateSharedTodoSource(ctx, op, source, target);
    validateCopiedTodoAssignees(ctx, source, sourcePlacement, target, destinationBoardId);
    const reactionFreeTarget = stripItemReactions(target.item);
    target.item.data = reactionFreeTarget.data;
    ctx.trustedCloneSnapshots.set(target.item.id, canonicalItemContent(structuredClone(target.item)));
    ctx.todoCloneTargets.add(source.newItemId);
    ctx.todoCloneSourceBoardIds.add(source.sourceBoardId);
  }
}

function validateCopiedLabelSource(ctx: any, op: any, source: any, target: any) {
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
    validateCopiedLabelSource(ctx, op, source, target);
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

function validateSavedLabelEffect(ctx: any, effect: any) {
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
}

function applyLabelEffects(ctx: any, effects: any) {
  if (!Array.isArray(effects) || effects.length > 1) fail('The saved label undo record is invalid.', 409);
  const inverseEffects: any[] = [];
  for (const effect of effects) {
    validateSavedLabelEffect(ctx, effect);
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
  if (board.revision !== expected) {
    logger.warn('Board revision conflict', { boardId: board.id, expectedRevision: expected, revision: board.revision });
    fail('The board has changed. Download your work, then reload the saved boards.', 409, STALE_BOARD_REVISION);
  }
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
  if (item.revision !== expected) {
    logger.warn('Item revision conflict', { boardId, expectedRevision: expected, revision: item.revision });
    fail('The item has changed. Reload the saved boards.');
  }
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

function consumeMovedCommentMention(counts: Map<any, any>, itemId: any, occurrence: any) {
  if (occurrence.contextType !== 'comment' || !occurrence.threadId) return false;
  const key = [itemId, occurrence.userId, occurrence.contextId, occurrence.threadId,
    occurrence.taskId || ''].join('\u0000');
  const count = counts.get(key) || 0;
  if (count <= 0) return false;
  counts.set(key, count - 1);
  return true;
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
      if (consumeMovedCommentMention(movedCommentMentionCounts, itemId, occurrence)) continue;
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

// Shared reads redact targets outside the actor's access. Preserve that
// server-side value when an editor changes another field on the shortcut.

const { touchSyncedFanout, applySyncedSharedFields, projectReactivatedSyncedNotes, applyNoteSync, applyNoteSharedPatch, applyNoteConvertType } = createSyncedNoteOperations({
  fail, object, operationBoardId, requireEditor, indexGraph, equal, integer, touch, originalItem
});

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

const { applyBoardClone, applyBoardTemplate } = createBoardHandlers({ MAX_CLONE_SUBTREE_BOARDS, MAX_CLONE_SUBTREE_DATA_BYTES, MAX_CLONE_SUBTREE_DEPTH, MAX_CLONE_SUBTREE_ITEMS, boardItemPlacements, canonicalItemContent, cloneBoardSubtrees, containerMode, createId, entityIdPattern, fail, getBoardAccess, indexGraph, inspectBoardSubtrees, integer, object, storedContainerTitle, walkBoardItemTree });

const { preserveShortcutTarget, insertAt, loadTrashRestorePayload, trustRestoredAttachmentRefs } = createItemHandlers({ MAX_BOARD_ITEMS, canonicalItemContent, cards, collectAttachmentReferences, collectEntityEntries, content, db, fail, getActiveTrashRoot, integer, object, walkBoardItemTree });

const { applyUndo, applyUndoGroup } = createUndoHandlers({ MAX_ITEM_DATA_BYTES, MAX_OPERATION_RESULT_BYTES, addSyncedNoteMember, applyLabelEffects, applySyncedSharedFields, assertEntityIdsOwned, assertHistoryRevisionAvailable, assertNoRetiredHistoryReferences, collectAttachmentReferences, containerMode, db, equal, fail, getBoardAccess, getSyncedNoteGroup, indexGraph, integer, isBoardActive, isItemTranslateOperation, isValidBoardBackground, isValidMutationUndoGroup, listSyncedNoteMembers, object, parseBoardColorPalette, recordSyncedRevisionLinks, removeSyncedNoteMember, revisionLinksReach, syncedRevisionLinksReach, touch, touchSyncedFanout, translateItemPosition, updateSyncedNoteGroup, validLabelCatalogRow, validateNoteContent, validateSyncedNoteSharedData });

const applyOperations = createOperationHandler({ COLUMN_CONVERSION_OPERATION, LABEL_CREATE_AND_ASSIGN_OPERATION, NOTE_CONVERT_TYPE_OPERATION, applyBoardClone, applyBoardTemplate, applyColumnConversion, applyCommentCloneOperation, applyCommentOperation, applyItemReactionOperation, applyLabelCloneOperation, applyLabelCreateAndAssign, applyNoteConvertType, applyNoteSharedPatch, applyNoteSync, applyTablePasteOperation, applyTaskAssignmentCloneOperation, applyTaskAssignmentOperation, applyTaskCutOperation, applyTaskCutPasteOperation, applyTodoSharedCloneOperation, canBeColumnCard, canonicalItemContent, cards, containerMode, content, db, fail, getBoardAccess, getSyncedNoteGroupForNote, hasSyncedMetadata, indexGraph, insertAt, isCommentOperationType, isItemReactionOperationType, isItemTranslateOperation, isTablePasteOperationType, isTaskAssignmentCloneOperationType, isTaskAssignmentOperationType, isTaskCutOperationType, isTaskCutPasteOperationType, isValidBoardBackgroundOperation, itemSection, loadTrashRestorePayload, normalizeNewItemSection, object, operationBoardId, originalItem, patchItem, preserveShortcutTarget, touch, translateItemPosition, trustRestoredAttachmentRefs, validateGroupedSharedPatch, validateLabelCloneOperation, validateLabelCreateAndAssignOperation, validateMentionCloneOperation, validatePatchSyncedMetadata, validateTablePasteOperation, validateTaskAssignmentCloneOperation, validateTaskCutOperation, validateTaskCutPasteOperation, validateTodoSharedCloneOperation, validateTrashRestoreOperation });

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

function validateNewDuplicateSyncPrompt(beforeIndex: any, id: any, entry: any, marker: any) {
  if (!marker || marker.state !== 'pending') fail('A duplicate prompt must start in the pending state.', 400);
  const source = beforeIndex.get(marker.sourceItemId);
  if (!source || source.boardId !== entry.boardId || marker.sourceBoardId !== source.boardId || source.item.id === id
      || source.item.type !== entry.item.type) {
    fail('A duplicate prompt must name an existing note on the same board.', 409);
  }
  if (source.item.data?.syncDuplicatePrompt?.state === 'pending') {
    fail('Resolve the source note sync choice before duplicating it.', 409);
  }
}

function validateExistingDuplicateSyncPrompt(ctx: any, id: any, marker: any, priorMarker: any) {
  if (ctx.undoing) return;
  if (marker === undefined) {
    if (!ctx.syncedNoteIds.has(id) && !ctx.cancelledSyncPromptIds?.has(id)) {
      fail('A duplicate prompt can only be cleared by linking or undo.', 409);
    }
    return;
  }
  if (priorMarker === undefined) {
    fail('A duplicate prompt can only be added when the copy is created.', 409);
  }
  if (priorMarker && (marker.sourceBoardId !== priorMarker.sourceBoardId
      || marker.sourceItemId !== priorMarker.sourceItemId)) {
    fail('The copied note source cannot be changed.', 409);
  }
  if (priorMarker && marker.state !== priorMarker.state
      && !(priorMarker.state === 'pending' && marker.state === 'dismissed')) {
    fail('The duplicate prompt state cannot be changed.', 409);
  }
}

function duplicateSyncPrompt(entry: any) {
  return ['note', 'document'].includes(entry?.item?.type) ? entry.item.data?.syncDuplicatePrompt : undefined;
}

function validateDuplicateSyncPromptChanges(ctx: any, beforeIndex: any, nextIndex: any) {
  if (ctx.restore) return;
  for (const [id, entry] of nextIndex) {
    const marker = duplicateSyncPrompt(entry);
    const previous = beforeIndex.get(id);
    const priorMarker = duplicateSyncPrompt(previous);
    if (marker === undefined && priorMarker === undefined) continue;
    if (marker !== undefined && !isValidSyncDuplicatePrompt(marker)) {
      fail('Invalid duplicate prompt data.', 400);
    }
    if (marker?.state === 'pending' && entry.item.data?.syncedNote) {
      fail('A synced note cannot have a pending duplicate prompt.', 400);
    }
    if (!previous) {
      if (ctx.undoing) continue;
      validateNewDuplicateSyncPrompt(beforeIndex, id, entry, marker);
      continue;
    }
    validateExistingDuplicateSyncPrompt(ctx, id, marker, priorMarker);
  }
}

function isFileAttachment(item: any, attachmentId: any) {
  return item?.type === 'file' && item.data?.attachmentId === attachmentId;
}

function trashSnapshotContainsAttachment(record: any, ref: any) {
  const snapshot = JSON.parse(record.payload_json || 'null');
  if (record.item_id === ref.itemId && isFileAttachment(snapshot, ref.attachmentId)
      && (record.container_item_id || null) === (ref.containerId || null)) return true;
  if (snapshot?.type === 'column' && ref.containerId === record.item_id) {
    const nested = (snapshot.data?.cards || []).find((card: any) => card?.id === ref.itemId);
    if (isFileAttachment(nested, ref.attachmentId)) return true;
  }
  return false;
}

function matchesLiveAttachmentReference(previous: any, boardId: any, ref: any) {
  return previous?.boardId === boardId && (previous.containerId || null) === (ref.containerId || null)
    && isFileAttachment(previous.item, ref.attachmentId);
}

function attachmentReferenceWasPreviouslyValid(ctx: any, boardId: any, ref: any, beforeIndex: any) {
  const previous = beforeIndex.get(ref.itemId);
  if (matchesLiveAttachmentReference(previous, boardId, ref)) return true;
  for (const record of [...ctx.trashRecords.values(), ...(ctx.restoreTrashRecords?.values() || [])]) {
    if (record.board_id !== boardId) continue;
    try {
      if (trashSnapshotContainsAttachment(record, ref)) return true;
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

function validateFinalBoardItems(rows: any[], itemDataBytes: (item: any) => number) {
  if (rows.some((item: any) => !hasValidItemSection(item) || cards(item).some((card: any) => object(card) && Object.hasOwn(card, 'section')))) {
    fail('Invalid item section.', 400);
  }
  const invalid = validateBoardItems(rows, itemDataBytes);
  if (invalid) fail(invalid, 400);
}

function parseTrashItemSnapshot(record: any) {
  try { return JSON.parse(record.payload_json || 'null'); }
  catch { fail('The saved trash item is invalid.', 409); }
}

function prepareFinalItems(ctx: any, itemDataBytes: (item: any) => number) {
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
    validateFinalBoardItems(rows, itemDataBytes);
  }
  for (const boardId of ctx.touched) {
    ctx.items.set(boardId, ctx.items.get(boardId).map(canonicalItemContent));
  }
}

function validateFinalItemIntegrity(ctx: any, nextIndex: any) {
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
}

function validateChangedArrow(id: any, entry: any, nextIndex: any) {
  if (entry.item.type === 'arrow') {
    for (const endpoint of ['startId', 'endId']) {
      const targetId = entry.item.data?.[endpoint];
      if (targetId === null || targetId === undefined) continue;
      if (nextIndex.get(targetId)?.item.type === 'arrow') fail(`Arrow ${id} cannot point to another arrow.`, 400);
    }
  }
}

function validateChangedItemData(ctx: any, beforeIndex: any, nextIndex: any) {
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
      validateChangedArrow(id, entry, nextIndex);
    }
  }
}

function applyFinalItemPlacements(ctx: any, beforeIndex: any, nextIndex: any) {
  for (const [id, entry] of nextIndex) {
    const previous = beforeIndex.get(id);
    if (previous && previous.boardId !== entry.boardId) {
      if (!ctx.touched.has(previous.boardId) || !ctx.touched.has(entry.boardId)) fail('A move requires both board revisions.');
      if (ctx.actor !== ctx.owner && !ctx.restore) {
        requireEditor(ctx.actor, previous.boardId);
        requireEditor(ctx.actor, entry.boardId);
      }
    }
    if (entry.item.type === 'board' && !ctx.boards.has(id)) {
      ctx.boards.set(id, { id, owner_user_id: ctx.owner, kind: 'board', container_mode: 'board',
        title: storedContainerTitle(entry.item.data.label), parentBoardId: null, revision: 0 });
      ctx.items.set(id, []);
    } else if (ctx.boards.has(id) && !isContainerPlacement(entry.item, ctx.boards.get(id))) {
      fail('An item cannot change its container type through this operation.');
    }
  }
}

function previousShortcutTarget(ctx: any, id: any, beforeIndex: any, trashSnapshots: Map<any, any>) {
  const previous = beforeIndex.get(id);
  const restoredTrashItem = ctx.restoredItemIds.has(id) ? trashSnapshots.get(id) : null;
  const restoredItem = restoredTrashItem ? parseTrashItemSnapshot(restoredTrashItem) : null;
  if (previous?.item?.type === 'shortcut') return previous.item.data?.targetBoardId;
  return restoredItem?.type === 'shortcut' ? restoredItem.data?.targetBoardId : null;
}

function isExactTrustedClone(ctx: any, id: any, entry: any) {
  const trustedClone = ctx.trustedCloneSnapshots.get(id);
  return trustedClone && equal(trustedClone, content(entry.item, { topLevel: !entry.containerId }));
}

function collectFinalShortcutTargets(ctx: any, beforeIndex: any, nextIndex: any, trashSnapshots: Map<any, any>) {
  const externalShortcutTargets = new Set<any>();
  const unavailableShortcutItemIds = new Set<any>();
  for (const [id, entry] of nextIndex) {
    if (entry.item.type !== 'shortcut') continue;
    const target = entry.item.data?.targetBoardId;
    if (typeof target !== 'string' || !target || ctx.boards.has(target)) continue;

    if (target === previousShortcutTarget(ctx, id, beforeIndex, trashSnapshots) || isExactTrustedClone(ctx, id, entry)) {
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
  return { externalShortcutTargets, unavailableShortcutItemIds };
}

function validateFinalShortcutAccess(ctx: any, beforeIndex: any, nextIndex: any, trashSnapshots: Map<any, any>) {
  // Validate shortcut targets only after the final graph is built. This lets
  // one atomic batch create a board and a shortcut to it, while still
  // rejecting a newly introduced target outside the actor's access. Redacted
  // targets from shared reads are unchanged and remain valid.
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
    const previous = beforeIndex.get(id);
    const trashSnapshot = ctx.restoredItemIds.has(id) ? trashSnapshots.get(id) : null;
    const old = previous || (trashSnapshot ? { item: parseTrashItemSnapshot(trashSnapshot) } : null);
    checkShortcut(entry.item, old, entry);
  }
}

function applyFinalBoardTrashFlags(ctx: any, boards: Map<any, any>, trashPlacements: ReturnType<typeof buildTrashPlacements>) {
  ctx.boards = boards;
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
}

function applyFinalBoardPlacements(ctx: any, boards: Map<any, any>, trashPlacements: ReturnType<typeof buildTrashPlacements>) {
  for (const [id, next] of boards) {
    const previous = ctx.beforeBoards.get(id);
    if (previous && previous.parentBoardId !== next.parentBoardId && ctx.actor !== ctx.owner) {
      if (!previous.parentBoardId || !next.parentBoardId
          || !ctx.touched.has(previous.parentBoardId) || !ctx.touched.has(next.parentBoardId)) {
        fail('Only the owner can move or remove a nested board.', 403);
      }
      requireEditor(ctx.actor, id);
      requireEditor(ctx.actor, previous.parentBoardId);
      requireEditor(ctx.actor, next.parentBoardId);
    }
  }
  applyFinalBoardTrashFlags(ctx, boards, trashPlacements);
}

function reserveFinalEntities(ctx: any) {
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
}

function validateFinal(ctx: any) {
  const beforeIndex = ctx.beforeGraphIndex ||= indexGraph(ctx.before);
  const itemDataBytes = (item: any) => {
    const old = beforeIndex.get(item.id)?.item;
    return old && typeof old.data_bytes === 'number' && sameOperationJson(old.data, item.data)
      ? old.data_bytes : Buffer.byteLength(JSON.stringify(item.data), 'utf8');
  };
  prepareFinalItems(ctx, itemDataBytes);
  stampAttachedCommentCreators(ctx);
  let nextIndex = indexGraph(ctx.items);
  cancelInvalidSyncDuplicatePrompts(ctx, beforeIndex, nextIndex);
  validateDuplicateSyncPromptChanges(ctx, beforeIndex, nextIndex);
  validateFinalItemIntegrity(ctx, nextIndex);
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
  validateChangedItemData(ctx, beforeIndex, nextIndex);
  applyFinalItemPlacements(ctx, beforeIndex, nextIndex);
  // Callers include arrow deletion in the batch. The inverse then restores
  // each arrow together with its endpoint items.
  const trashPlacements = buildTrashPlacements(ctx.desiredTrashRecords, ctx.boards);
  const trashSnapshots = new Map<any, any>([...ctx.trashRecords.values()].map(record => [record.item_id, record]));
  const { externalShortcutTargets, unavailableShortcutItemIds } = collectFinalShortcutTargets(ctx, beforeIndex, nextIndex, trashSnapshots);
  const graph = validateOperationGraph({ itemsByBoard: ctx.items, boards: ctx.boards, trashPlacements, scoped: ctx.scoped,
    itemDataBytes,
    externalShortcutTargets, unavailableShortcutItemIds,
    unavailableShortcutTargets: listRetiredBoardIds(db, ctx.owner) });
  validateFinalShortcutAccess(ctx, beforeIndex, nextIndex, trashSnapshots);
  applyFinalBoardPlacements(ctx, graph.boards, trashPlacements);
  const reprojectedBoards = projectReactivatedSyncedNotes(ctx);
  for (const boardId of reprojectedBoards) {
    const rows = ctx.items.get(boardId) || [];
    validateFinalBoardItems(rows, itemDataBytes);
  }
  if (reprojectedBoards.size) nextIndex = indexGraph(ctx.items);
  reserveFinalEntities(ctx);
  return { beforeIndex, nextIndex };
}

function persistTrashRecords(ctx: any) {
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
}

function boardMetadataChanged(old: any, board: any) {
  return old.parentBoardId !== board.parentBoardId || old.title !== board.title || old.trashed_at !== board.trashed_at
        || containerMode(old) !== containerMode(board) || old.background_json !== board.background_json
        || old.default_color_palette_json !== board.default_color_palette_json
        || (old.is_template || 0) !== (board.is_template || 0);
}

function persistBoardMetadata(ctx: any) {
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
    } else if (boardMetadataChanged(old, board)) {
      db.query('UPDATE boards_v2 SET parent_board_id=?, title=?, trashed_at=?, container_mode=?, is_template=?, background_json=?, default_color_palette_json=? WHERE id=?')
        .run(parent, board.title, board.trashed_at || null, containerMode(board), board.is_template || 0,
          board.background_json ?? null, board.default_color_palette_json ?? null, boardId);
      changedBoards.add(boardId);
    }
  }
  return changedBoards;
}

function persistContext(ctx: any, beforeIndex: any) {
  for (const write of ctx.pendingSyncedWrites || []) {
    if (write.kind === 'create') createSyncedNoteGroup(write.groupId, write.ownerId, write.sharedData, write.itemType || 'note');
    else if (write.kind === 'member') addSyncedNoteMember(write.noteId, write.groupId);
    else if (write.kind === 'update') updateSyncedNoteGroup(write.groupId, write.sharedData, write.revision);
  }
  const changedBoards = persistBoardMetadata(ctx);
  persistTrashRecords(ctx);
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

function validateOperationBatch(body: any) {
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
  return undoGroupOperation;
}

function validatePreviewBatch(actor: any, requested: any, body: any, shared: boolean, preview: any) {
  if (preview) {
    if (shared) fail('Preview feedback is available only to the board owner.', 403);
    validateOwnerPreviewFeedbackContext(actor, requested, preview, false);
    validatePreviewFeedbackRequest(body, requested);
  }
}

function validateSavedOperations(operations: any[], storedOperations: unknown, undoGroupOperation: any, transfer: any) {
  const savedOperations = Array.isArray(storedOperations) ? storedOperations : [];
  if (!transfer && !sameOperationList(operations, savedOperations)) {
    fail('This mutation ID was already used for another request.', 409);
  }
  const storedUndoGroupOperation = savedOperations.find((operation: any) => operation?.type === 'mutation.undoGroup');
  const storedUndoGroup = savedOperations.length === 1 && isValidMutationUndoGroup(savedOperations[0])
    ? savedOperations[0] : null;
  if ((undoGroupOperation && !sameMutationUndoGroup(storedUndoGroup, undoGroupOperation))
      || (storedUndoGroupOperation && !sameMutationUndoGroup(storedUndoGroup, undoGroupOperation))) {
    fail('This mutation ID was already used for another undo request.', 409);
  }
}

function validateSavedMutationRequest(result: any, body: any, requested: any, shared: boolean, undoGroupOperation: any, transfer: any, preview: any) {
  if (!object(result) || !Array.isArray(result.boards)
      || result.operationNamespace !== (shared ? 'shared' : 'owner')) fail('The saved mutation result is invalid.', 409);
  validateSavedOperations(body.operations, result.operations, undoGroupOperation, transfer);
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
}

function visibleSavedMutationBoards(actor: any, boards: any[], inverseJson: string) {
  let storedInverse: Record<string, any> = {};
  try { storedInverse = JSON.parse(inverseJson || '{}'); } catch { fail('The saved mutation inverse is invalid.', 409); }
  const passiveBoardIds = new Set<any>(Array.isArray(storedInverse.syncedOnlyBoardIds) ? storedInverse.syncedOnlyBoardIds : []);
  const visibleBoards: any[] = [];
  for (const board of boards) {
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
  return visibleBoards;
}

function validateSavedEntityCloneSources(actor: any, sourceIds: unknown, kind: 'Link' | 'To-do', ownDestination: boolean) {
  if (sourceIds === undefined) return;
  if (!Array.isArray(sourceIds)
      || sourceIds.some((id: any) => typeof id !== 'string' || !entityIdPattern.test(id))
      || new Set(sourceIds).size !== sourceIds.length) {
    fail(`The saved ${kind} copy result is invalid.`, 409);
  }
  if (ownDestination) return;
  for (const sourceBoardId of sourceIds) {
    const sourceAccess = getBoardAccess(actor, sourceBoardId);
    if (!sourceAccess || sourceAccess.trashed) fail(`A ${kind} source board is no longer available.`, 403);
  }
}

function validateSavedCommentCloneSources(actor: any, result: any, ownerId: any) {
  if (result.commentCloneSourceBoardIds !== undefined) {
    if (!Array.isArray(result.commentCloneSourceBoardIds)
        || result.commentCloneSourceBoardIds.some((id: any) => typeof id !== 'string')
        || new Set<any>(result.commentCloneSourceBoardIds).size !== result.commentCloneSourceBoardIds.length) {
      fail('The saved comment copy result is invalid.', 409);
    }
    for (const sourceBoardId of result.commentCloneSourceBoardIds) {
      const sourceAccess = getBoardAccess(actor, sourceBoardId);
      if (!sourceAccess || sourceAccess.ownerId !== ownerId || sourceAccess.trashed) {
        fail('A comment source board is no longer available.', 403);
      }
    }
  }
}

function replaySavedMutation(actor: any, requested: any, body: any, shared: boolean, access: any, duplicate: any, undoGroupOperation: any, transfer: any, preview: any) {
  const result = JSON.parse(duplicate.result_json);
  validateSavedMutationRequest(result, body, requested, shared, undoGroupOperation, transfer, preview);
  result.boards = visibleSavedMutationBoards(actor, result.boards, duplicate.inverse_json);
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
  const ownDestination = !shared && access.ownerId === actor && result.ownerUserId === actor;
  validateSavedEntityCloneSources(actor, result.labelCloneSourceBoardIds, 'Link', ownDestination);
  validateSavedEntityCloneSources(actor, result.todoCloneSourceBoardIds, 'To-do', ownDestination);
  validateSavedCommentCloneSources(actor, result, access.ownerId);
  if (shared) result.boards = result.boards.map((board: any) => sanitizeSharedPayload(actor, board));
  return result;
}

function validateMutationEpoch(mutationId: string) {
  const epoch = db.query('SELECT value FROM operation_epoch WHERE id=1').get().value;
  if (!mutationId.startsWith(`${epoch}:`) || mutationId.length <= epoch.length + 1) fail('The mutation epoch has expired.', 410);
  return epoch;
}

function prepareQuickNoteTransfer(actor: any, body: any, transfer: any) {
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

function validatePreviewReactionTarget(ctx: any, root: any, operation: any) {
  const rows = ctx.items.get(root) || [];
  const parent = rows.find((item: any) => item?.id === operation.itemId);
  const target = operation.cardId === undefined ? parent
    : parent?.type === 'column' ? parent.data?.cards?.find((card: any) => card?.id === operation.cardId) : null;
  if (!supportsItemReactions(target)) {
    fail('The Preview reaction target is no longer available.', 404, 'OWNER_PREVIEW_REACTION_TARGET_GONE');
  }
}

function validatePreviewTargets(ctx: any, actor: any, requested: any, root: any, body: any, preview: any) {
  if (ctx.boards.get(root)?.revision !== body.baseRevision) {
    fail('The board has changed. Download your work, then reload the saved boards.');
  }
  if (body.operations.length === 1 && body.operations[0]?.type === 'item.react') {
    validatePreviewReactionTarget(ctx, root, body.operations[0]);
  }
  if (body.operations.length === 1 && ['comment.post', 'comment.edit'].includes(body.operations[0]?.type)) {
    validatePreviewComment(ctx, actor, requested, preview.rootBoardId, root, body.operations[0]);
  }
}

function previewCommentTargetGone(): never {
  return fail('The Preview Comment target is no longer available.', 404, 'OWNER_PREVIEW_COMMENT_TARGET_GONE');
}

function validatePreviewCommentTask(target: any, requestedTaskId: any) {
  const isTaskAttached = target.thread.taskId !== undefined;
  if (isTaskAttached) {
    if (requestedTaskId !== target.thread.taskId || target.host?.type !== 'todo'
        || !target.host.data?.tasks?.some((task: any) => task?.id === target.thread.taskId)) {
      previewCommentTargetGone();
    }
  } else if (requestedTaskId !== undefined) {
    previewCommentTargetGone();
  }
}

function validatePreviewComment(ctx: any, actor: any, requested: any, previewRoot: any, root: any, commentOperation: any) {
  const { taskId: requestedTaskId, ...commentLocator } = commentOperation;
  let target;
  try {
    target = resolveCommentOperationTarget(ctx.items.get(root) || [], commentLocator);
  } catch (error: any) {
    if (error?.status === 404) {
      previewCommentTargetGone();
    }
    throw error;
  }
  if (!target || target.thread?.type !== 'comment') {
    previewCommentTargetGone();
  }
  originalItem(ctx, root, target.parent.id, commentOperation.expectedItemRevision);
  validatePreviewCommentTask(target, requestedTaskId);
  if (commentOperation.type === 'comment.edit') {
    const existingMessage = target.thread.data?.messages?.find((message: any) => message?.id === commentOperation.messageId);
    if (!existingMessage) {
      previewCommentTargetGone();
    }
    if (!ownerPreviewCommentContentIsLossless(actor, previewRoot, requested, existingMessage.content)
        || !ownerPreviewCommentContentIsLossless(actor, previewRoot, requested, commentOperation.content)) {
      fail('This Comment has rich content that cannot be edited in Preview.', 403);
    }
  } else if (!ownerPreviewCommentContentIsLossless(actor, previewRoot, requested, commentOperation.content)) {
    fail('This Comment content cannot be saved in Preview.', 403);
  }
}

function mentionOccurrenceKey(occurrence: ReturnType<typeof collectItemMentionOccurrences>[number]) {
  return [occurrence.userId, occurrence.contextType, occurrence.contextId,
    occurrence.threadId || '', occurrence.taskId || ''].join('\u0000');
}

function collectMovedItemMentions(itemId: any, previous: any, next: any, movedMentionLinks: any[]) {
  const oldMentionCounts = new Map<any, any>();
  for (const occurrence of collectItemMentionOccurrences(previous.item)) {
    const key = mentionOccurrenceKey(occurrence);
    oldMentionCounts.set(key, { occurrence, count: (oldMentionCounts.get(key)?.count || 0) + 1 });
  }
  const newMentionCounts = new Map<any, any>();
  for (const occurrence of collectItemMentionOccurrences(next.item)) {
    const key = mentionOccurrenceKey(occurrence);
    newMentionCounts.set(key, (newMentionCounts.get(key) || 0) + 1);
  }
  for (const [key, { occurrence, count }] of oldMentionCounts) {
    const survivingCount = Math.min(count, newMentionCounts.get(key) || 0);
    if (survivingCount > 0) movedMentionLinks.push({ itemId, fromBoardId: previous.boardId,
      toBoardId: next.boardId, containerId: next.containerId, userId: occurrence.userId,
      contextType: occurrence.contextType, contextId: occurrence.contextId,
      threadId: occurrence.threadId || null, taskId: occurrence.taskId || null });
  }
}

function collectMovedNotificationLinks(beforeIndex: any, nextIndex: any) {
  const movedTaskReminderLinks: any[] = [];
  const movedTaskAssignmentLinks: any[] = [];
  const movedMentionLinks: any[] = [];
  for (const [itemId, previous] of beforeIndex) {
    const next = nextIndex.get(itemId);
    if (!next || previous.boardId === next.boardId) continue;
    collectMovedItemMentions(itemId, previous, next, movedMentionLinks);
    if (previous.item.type !== 'todo' || next.item.type !== 'todo') continue;
    const survivingTaskIds = new Set<any>((next.item.data?.tasks || []).map((task: any) => task?.id).filter((id: any): boolean => typeof id === 'string'));
    for (const task of previous.item.data?.tasks || []) {
      if (typeof task?.id === 'string' && survivingTaskIds.has(task.id)) {
        movedTaskReminderLinks.push({ itemId, taskId: task.id, fromBoardId: previous.boardId, toBoardId: next.boardId });
        movedTaskAssignmentLinks.push({ itemId, taskId: task.id, fromBoardId: previous.boardId, toBoardId: next.boardId });
      }
    }
  }
  return { movedTaskReminderLinks, movedTaskAssignmentLinks, movedMentionLinks };
}

function applyQuickNoteEffects(ctx: any, actor: any, transfer: any) {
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
}

function captureSearchAccessChanges(ctx: any, publication: Record<string, any>) {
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
}

function collectSemanticBoardChanges(ctx: any) {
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
  return semanticChanges;
}

// These edits preserve placements and the references and attachments derived
// from them. A column can carry unchanged siblings, including shortcuts.
function isDeltaItemChange(before: any, after: any): boolean {
  if (before.id !== after.id || before.type !== after.type || before.x !== after.x
      || before.y !== after.y || itemSection(before) !== itemSection(after)) return false;
  if (before.type === 'note' || before.type === 'document') return true;
  if (before.type !== 'column') return deepEqual(before.data, after.data);
  const { cards: previous, ...previousData } = before.data;
  const { cards: next, ...nextData } = after.data;
  return Array.isArray(previous) && Array.isArray(next) && previous.length === next.length
    && deepEqual(previousData, nextData)
    && next.every((card, index) => isDeltaItemChange(previous[index], card));
}

function collectBoardDeltas(ctx: any, body: any, epoch: string, changedBoards: Set<string>) {
  const deltas = new Map<string, BoardRevisionDelta>();
  if (body.source || !body.operations.every((op: any) => op.type === 'item.patch'
      || op.type === 'nested-card.patch' || op.type === 'note.sharedPatch')) return deltas;
  const syncedMembers = new Set(ctx.syncedEffects.flatMap((effect: any) => effect.afterMembers));
  for (const boardId of changedBoards) {
    const before = ctx.beforeBoards.get(boardId);
    const board = ctx.boards.get(boardId);
    const previous = ctx.before.get(boardId);
    const next = ctx.items.get(boardId);
    if (!before || !board || boardMetadataChanged(before, board) || board.revision !== before.revision + 1
        || !previous || !next || previous.length !== next.length) continue;
    const replacements = [];
    let valid = true;
    for (let index = 0; index < next.length; index += 1) {
      const old = previous[index];
      const item = next[index];
      if (old.id !== item.id || (index > 0 && previous[index - 1].position >= old.position)) {
        valid = false;
        break;
      }
      if (old.revision === item.revision) {
        // A no-op shared write can advance the group revision without
        // changing the stored item revision.
        if (syncedMembers.size && (syncedMembers.has(item.id)
            || cards(item).some((card: any) => syncedMembers.has(card.id)))) {
          valid = false;
          break;
        }
        continue;
      }
      if (replacements.length === MAX_BOARD_DELTA_REPLACEMENTS || !isDeltaItemChange(old, item)) {
        valid = false;
        break;
      }
      replacements.push(stripSyncedNoteProjection({ ...content(item), revision: item.revision }));
    }
    if (!valid || !replacements.length) continue;
    const delta: BoardRevisionDelta = {
      boardId, operationEpoch: epoch, baseRevision: before.revision, revision: board.revision,
      replacements: projectSyncedNoteItems(replacements)
    };
    const envelope: BoardDeltaMessage = { type: 'board.delta', namespace: 'shared', ...delta };
    if (Buffer.byteLength(JSON.stringify(envelope)) <= MAX_BOARD_DELTA_BYTES) deltas.set(boardId, delta);
  }
  return deltas;
}

function buildMutationBoardPayloads(ctx: any, actor: any, body: any, shared: boolean, epoch: string, changedBoards: Set<string>) {
  const payloads: any[] = [];
  // Multi-board results can stop building payloads as soon as they exceed the
  // limit. A single payload gets the same limit check when the result is stored.
  const checkWhileBuilding = changedBoards.size > 1;
  let resultBytes = checkWhileBuilding ? Buffer.byteLength(JSON.stringify(body.operations), 'utf8') : 0;
  for (const boardId of changedBoards) {
    const boardAccess = getBoardAccess(actor, boardId);
    if (!boardAccess) continue;
    const payload = actor === ctx.owner && !ctx.shared ? getBoardPayload(boardId, ctx.owner)
      : getSharedBoardPayload(actor, boardAccess);
    const operationPayload = { ...payload, boardId, sharedBoardId: boardId, revision: ctx.boards.get(boardId).revision,
      operationEpoch: epoch, ownerUserId: ctx.owner, operationNamespace: shared ? 'shared' : 'owner' };
    if (checkWhileBuilding) {
      resultBytes += Buffer.byteLength(JSON.stringify(operationPayload), 'utf8');
      if (resultBytes > MAX_OPERATION_RESULT_BYTES) fail('The operation result is too large.', 413);
    }
    payloads.push(operationPayload);
  }
  return payloads;
}

// A fresh owner result can use the client's exact base revision when the
// stored board projection differs only at the patched note.
function compactNotePatchResult(ctx: any, body: any, result: any) {
  const operation = body.operations[0];
  const payload = result.boards[0];
  if (ctx.shared || body.source || body.operations.length !== 1 || result.boards.length !== 1
      || operation.type !== 'item.patch' || operation.boardId !== ctx.root || payload.boardId !== ctx.root
      || !object(operation.changes) || Object.keys(operation.changes).length !== 1 || !object(operation.changes.data)
      || ctx.beforeBoards.get(ctx.root)?.revision !== body.baseRevision || payload.revision !== body.baseRevision + 1
      || result.cancelledSyncPrompts) return null;
  const before = ctx.before.get(ctx.root);
  const { items, ...metadata } = payload;
  if (before.length !== items.length) return null;
  const index = before.findIndex((item: any) => item.id === operation.itemId);
  if (index < 0) return null;
  const previous = before[index];
  const note = items[index];
  if (previous.type !== 'note' || previous.revision !== operation.expectedItemRevision
      || !deepEqual(note, { ...content(previous), data: operation.changes.data, revision: previous.revision + 1 })) return null;
  for (let i = 0; i < items.length; i += 1) {
    // Older rows can have tied positions. Their original public order may
    // differ from the order used to load the mutation graph.
    if (i > 0 && before[i - 1].position >= before[i].position) return null;
    if (i !== index && !deepEqual(items[i], { ...content(before[i]), revision: before[i].revision })) return null;
  }
  let hasComments = false;
  // Include threads removed by this patch so history can account for them.
  for (const { item } of walkBoardItemTree([...items, previous])) {
    if (item.type === 'comment') { hasComments = true; break; }
  }
  return {
    ...result,
    boards: [],
    notePatch: { board: metadata, baseRevision: body.baseRevision, index, item: note, hasComments }
  };
}

function buildMutationInverse(ctx: any, body: any, changedBoards: Set<string>) {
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
  return inverse;
}

function buildMutationResult(ctx: any, body: any, root: any, shared: boolean, payloads: any[], transfer: any) {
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
  return result;
}

function storeMutationResult(actor: any, root: any, requested: any, body: any, result: any, inverse: any, transfer: any, preview: any) {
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
}

function applyRequestedOperations(ctx: any, body: any, shared: boolean) {
  if (body.operations[0]?.type === 'mutation.undoGroup') applyUndoGroup(ctx, body, shared);
  else if (body.operations[0]?.type === 'mutation.undo') applyUndo(ctx, body);
  else applyOperations(ctx, body);
}

function apply(actor: any, requested: any, body: any, shared = false, publication: Record<string, any> = {}, transfer: any = null, preview: any = null, compactNotePatch = false) {
  const undoGroupOperation = validateOperationBatch(body);
  const root = resolveRoot(actor, requested, shared);
  const access: any = requireEditor(actor, root, { allowReadOnly: true });
  if (!shared && access.ownerId !== actor) fail('Use the shared board operation route.', 403);
  validatePreviewBatch(actor, requested, body, shared, preview);
  const epoch = validateMutationEpoch(body.mutationId);
  const duplicate = db.query("SELECT result_json, inverse_json FROM mutation_dedup WHERE actor_user_id=? AND board_id=? AND mutation_id=? AND datetime(expires_at) > datetime('now')").get(actor, root, body.mutationId);
  if (duplicate) return replaySavedMutation(actor, requested, body, shared, access, duplicate, undoGroupOperation, transfer, preview);
  if (db.query("SELECT 1 FROM mutation_expired WHERE actor_user_id=? AND board_id=? AND mutation_id=? UNION ALL SELECT 1 FROM mutation_dedup WHERE actor_user_id=? AND board_id=? AND mutation_id=? AND datetime(expires_at) <= datetime('now')").get(actor, root, body.mutationId, actor, root, body.mutationId)) {
    fail('The mutation result has expired. Reload saved boards before making another change.', 410);
  }
  if (preview) validateOwnerPreviewFeedbackContext(actor, requested, preview, true);
  if (access.readOnly) fail('This container is read-only.', 403);
  if (transfer) prepareQuickNoteTransfer(actor, body, transfer);
  const ctx: any = loadContext(actor, root, access.ownerId, shared, isLocalSingleBoardBatch(body, root, transfer));
  if (preview) validatePreviewTargets(ctx, actor, requested, root, body, preview);
  applyRequestedOperations(ctx, body, shared);
  const { beforeIndex, nextIndex } = validateFinal(ctx);
  validateMentionCloneIntents(ctx, body.operations, beforeIndex, nextIndex);
  const attachedCommentMoves = attachedCommentMentionMoves(beforeIndex, nextIndex);
  const attachedCommentMessageChangesList = attachedCommentMessageChanges(beforeIndex, nextIndex);
  const mentionOccurrences = newMentionOccurrences(ctx, beforeIndex, nextIndex, attachedCommentMoves.suppressCounts);
  const taskAssignmentNotificationChanges = collectTaskAssignmentNotificationChanges(ctx);
  const { movedTaskReminderLinks, movedTaskAssignmentLinks, movedMentionLinks } = collectMovedNotificationLinks(beforeIndex, nextIndex);
  applyQuickNoteEffects(ctx, actor, transfer);
  captureSearchAccessChanges(ctx, publication);
  const semanticChanges = collectSemanticBoardChanges(ctx);
  const changedBoards = persistContext(ctx, beforeIndex);
  recordMentionNotifications(actor, body.mutationId, mentionOccurrences.filter(occurrence => changedBoards.has(occurrence.boardId)));
  recordTaskAssignmentNotifications(actor, body.mutationId, taskAssignmentNotificationChanges);
  retargetMentionNotifications(movedMentionLinks);
  retargetAttachedCommentMentionNotifications(attachedCommentMessageChangesList);
  retargetDeliveredTaskReminderNotifications(movedTaskReminderLinks);
  retargetTaskAssignmentNotifications(movedTaskAssignmentLinks);
  const reminderBoards = new Set<string>([...changedBoards, ...publication.referenceAccessChangedBoardIds]);
  // Trash inherited through a parent can change without a child revision.
  if (ctx.trashFlagChangedBoards.size) {
    for (const [boardId, board] of ctx.boards) {
      const visited = new Set<string>();
      for (let current = board; current && !visited.has(current.id); current = ctx.boards.get(current.parentBoardId)) {
        if (ctx.trashFlagChangedBoards.has(current.id)) { reminderBoards.add(boardId); break; }
        visited.add(current.id);
      }
    }
  }
  for (const boardId of reminderBoards) {
    reconcileChangedTaskReminders(boardId, ctx.beforeBoards, ctx.boards, ctx.before.get(boardId), ctx.items.get(boardId));
  }
  recordBoardChangeNotifications(actor, semanticChanges.filter(boardId => changedBoards.has(boardId)));
  publication.changedBoardIds = [...changedBoards];
  if (!publication.referenceAccessChangedBoardIds.length && !preview && !transfer) {
    publication.deltas = collectBoardDeltas(ctx, body, epoch, changedBoards);
  }
  publication.boardEvents = [...changedBoards].flatMap(boardId => {
    const before = ctx.beforeBoards.get(boardId);
    const board = ctx.boards.get(boardId);
    if (!board) return [];
    if (!before) return [{ boardId, message: ctx.cloneSourceBoardIds ? 'Board cloned' : 'Board created' }];
    if (Boolean(before.trashed_at) !== Boolean(board.trashed_at)) {
      return [{ boardId, message: board.trashed_at ? 'Board trashed' : 'Board restored' }];
    }
    return [];
  });
  const payloads = buildMutationBoardPayloads(ctx, actor, body, shared, epoch, changedBoards);
  const inverse = buildMutationInverse(ctx, body, changedBoards);
  const result = buildMutationResult(ctx, body, root, shared, payloads, transfer);
  storeMutationResult(actor, root, requested, body, result, inverse, transfer, preview);
  return compactNotePatch ? compactNotePatchResult(ctx, body, result) || result : result;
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
      logger.warn('Attachment cleanup queue rejected mutation retention changes');
      queuedCount = 0;
    }
    return queuedCount;
  }).immediate();
  if (cleanup > 0) void processAttachmentCleanupQueue(db).catch(error => {
    logger.warn('Mutation attachment cleanup failed', formatError(error, 'Could not process cleanup queue'));
  });
}

export function startMutationRetention() {
  const timer = setInterval(() => {
    try { cleanupExpiredMutations(); }
    catch (error) { logger.warn('Mutation retention failed', formatError(error, 'Could not expire old mutations')); }
  }, 60 * 60 * 1000);
  timer.unref?.();
  return () => clearInterval(timer);
}

function commitOperationBatch(commit: () => any, publication: Record<string, any>, imported = false) {
  let result;
  try {
    result = db.transaction(commit).immediate();
  } catch (error: any) {
    if (Number.isInteger(error?.status) && error.status >= 400 && error.status < 500) {
      logger.warn('Operation batch rejected', { status: error.status });
    }
    throw error;
  }
  if (publication.changedBoardIds) {
    for (const { boardId, message } of publication.boardEvents) logger.info(message, { boardId });
    if (imported) logger.info('Board archive changes imported', { boardId: result.boardId });
    logger.debug('Operation batch committed', {
      boardId: result.boardId, revision: result.revision, changedBoards: publication.changedBoardIds.length,
      operations: result.operations.length
    });
  }
  return result;
}

export function applyBoardOperations(actor: any, boardId: any, body: any, { shared = false, compactNotePatch = false }: any = {}) {
  const publication: Record<string, any> = {};
  const result = commitOperationBatch(() => apply(actor, boardId, body, shared, publication, null, null, compactNotePatch), publication,
    body?.source === 'board-archive-import');
  publishBoardChanges(publication.changedBoardIds || (result.boards || []).map((board: any) => board.sharedBoardId || board.boardId),
    publication.referenceAccessChangedBoardIds || [], publication.deltas);
  publishSearchAccessChangesForBoards(publication.searchAccessChangedBoardIds || [],
    publication.searchAccessChangedUserIds || [], publication.searchAccessRecipientLookupFailed === true);
  return result;
}

export function applyOwnerPreviewFeedbackOperations(actor: any, rootBoardId: any, targetBoardId: any, body: any, currentSession: any) {
  const publication: Record<string, any> = {};
  const preview = { rootBoardId, targetBoardId, currentSession };
  const result = commitOperationBatch(() => apply(actor, targetBoardId, body, false, publication, null, preview), publication);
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
  const result = commitOperationBatch(() => apply(actor, body.targetBoardId, operationBody, shared, publication, transfer), publication);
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
