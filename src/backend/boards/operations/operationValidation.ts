import { isSharedBoardShortcut } from '../../../shared/domain/sharedBoardShortcut';
import { fail, object, requireEditor } from './operationGuards';
import { indexCommentThreads, validateCommentThreadIntegrity } from '../comment-operations';
import { isValidCommentCreatorId } from '../../../shared/domain/commentContent';
import { canonicalItemContent, cards, equal, content, collectEntityEntries, indexGraph } from './operationGraph';
import { listOwnerTrashRecordsForItems } from '../trash.repository';
import { db } from '../../database/connection';
import { mapTrashRows, buildTrashPlacements, deriveTrashLifecycle } from '../trash-lifecycle';
import { isValidSyncDuplicatePrompt, validateItemData } from '../../../shared/domain/itemValidation';
import { getBoardAccess } from '../access.service';
import { hasValidItemSection } from '../../../shared/domain/itemSections';
import { validateBoardItems } from '../../validation';
import { getSyncedNoteGroupForNote } from '../synced-notes.repository';
import { projectSyncedNoteData } from '../../../shared/domain/syncedNote';
import { isBoardActive } from './synced-notes-sync';
import { validateItemReactionIntegrity } from '../item-reactions';
import { validateTaskAssignmentIntegrity } from '../task-assignments';
import { storedContainerTitle } from '../../../shared/domain/containerContent';
import { isContainerPlacement } from '../container-mode';
import { assertEntityIdsOwned, assertEntityIdsAvailable, reserveEntityIds, listRetiredBoardIds } from '../entity-ids.repository';
import { sameOperationJson } from './dedup';
import { validateLinkLabelReferences } from './operationLabels';
import { collectAttachmentReferences } from '../../../shared/domain/attachmentReferences';
import { validateOperationGraph } from '../operation-graph';
import { projectReactivatedSyncedNotes } from './operationHandlers';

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
    if (entry.item.type === 'board' && !isSharedBoardShortcut(entry.item) && !ctx.boards.has(id)) {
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

export function validateFinal(ctx: any) {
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
