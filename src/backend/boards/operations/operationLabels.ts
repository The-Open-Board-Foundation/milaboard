import { isLabelableItemType, collectItemLabelReferences } from '../../../shared/domain/itemLabels';
import { equal, indexGraph, canonicalItemContent } from './operationGraph';
import { db } from '../../database/connection';
import { getBoardAccess } from '../access.service';
import { listAdditionalLabelReferences } from '../../labels/additional-label-references';
import { fail, object } from './operationGuards';
import { walkBoardItemTree } from '../../../shared/domain/boardItems';
import { isSafeCrossOwnerTodoCopyItem, matchesCrossOwnerTodoCopySnapshot, validateTodoSharedCloneOperation } from '../../../shared/domain/todoSharedClone';
import { stripItemReactions } from '../../../shared/domain/itemReactions';
import { matchesCrossOwnerLabelCopySnapshot } from '../../../shared/domain/crossOwnerLabelCopy';
import { validateLabelCloneOperation } from '../../../shared/domain/labelClone';
import { validateLabelCreateAndAssignOperation } from '../../../shared/domain/labelCreateAndAssign';
import { createId } from '../../../shared/id';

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

export function validateLinkLabelReferences(ctx: any, beforeIndex: any, nextIndex: any) {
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

export function applyTodoSharedCloneOperation(ctx: any, op: any, destinationBoardId: any) {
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

export function applyLabelCloneOperation(ctx: any, op: any, destinationBoardId: any) {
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
export const validLabelCatalogRow = (row: any) => object(row)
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

export function applyLabelCreateAndAssign(ctx: any, op: any) {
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

export function applyLabelEffects(ctx: any, effects: any) {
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
