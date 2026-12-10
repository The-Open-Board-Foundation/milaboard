import { randomUUID } from 'node:crypto';
import { getSyncedNoteGroupForNote, listSyncedNoteMembers, updateSyncedNoteGroup, MAX_SYNCED_NOTE_MEMBERS } from '../synced-notes.repository';
import { getSyncedNoteSharedData, validateSyncedNoteSharedData, projectSyncedNoteData } from '../../../shared/domain/syncedNote';
import { createInitialDocumentTitle } from '../../../shared/domain/documentContent';

export function isBoardActive(boards: any, boardId: any) {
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


export function createSyncedNoteOperations({ fail, object, operationBoardId, requireEditor, indexGraph, equal, integer, touch, originalItem }: any) {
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

  function validateNoteSyncPlacements(ctx: any, source: any, target: any) {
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
    return prompt;
  }

  function validateNoteSyncGroupRevision(op: any, sourceGroup: any, targetGroup: any) {
    if (sourceGroup && (!integer(op.expectedGroupRevision) || op.expectedGroupRevision !== sourceGroup.revision)) {
      fail('The synced note changed. Reload the saved board.');
    }
    if (targetGroup && (!sourceGroup || targetGroup.id !== sourceGroup.id)) fail('Notes in different sync groups cannot be joined.');
    if (sourceGroup && targetGroup) fail('These notes are already synced.');
    if (!sourceGroup && targetGroup) fail('The target note already belongs to a sync group.');
  }

  function validateNoteSyncGroups(ctx: any, op: any, sourceGroup: any, targetGroup: any) {
    const priorMembers = sourceGroup ? listSyncedNoteMembers(sourceGroup.id) : [];
    if (priorMembers.length + (sourceGroup ? 1 : 2) > MAX_SYNCED_NOTE_MEMBERS) fail('This sync group has reached its size limit.', 413);
    if ((sourceGroup && sourceGroup.owner_user_id !== ctx.owner) || (targetGroup && targetGroup.owner_user_id !== ctx.owner)) fail('Synced notes must belong to the same owner.');
    if (sourceGroup && ctx.syncedGroupIds.has(sourceGroup.id)) fail('A sync group can change only once per operation batch.', 409);
    if (sourceGroup) ctx.syncedGroupIds.add(sourceGroup.id);
    validateNoteSyncGroupRevision(op, sourceGroup, targetGroup);
    return priorMembers;
  }

  function projectLinkedNotes(ctx: any, groupId: any, shared: any, source: any, target: any, sourceGroup: any, prompt: any) {
    const members = [...new Set<any>([...listSyncedNoteMembers(groupId), ...(sourceGroup ? [] : [source.item.id]), target.item.id])];
    applySyncedSharedFields(ctx, groupId, shared, members);
    if (prompt) {
      const linkedTarget = indexGraph(ctx.items).get(target.item.id)?.item;
      if (!linkedTarget) fail('The copied note is no longer available.', 409);
      const data = { ...linkedTarget.data };
      delete data.syncDuplicatePrompt;
      linkedTarget.data = data;
    }
    return members;
  }

  function applyNoteSync(ctx: any, op: any, body: any) {
    if (Object.keys(op).some(key => !['type', 'source', 'target', 'expectedGroupRevision'].includes(key))) fail('Invalid synced note operation.', 400);
    const source = resolveSyncedPlacement(ctx, op.source);
    const target = resolveSyncedPlacement(ctx, op.target);
    const prompt = validateNoteSyncPlacements(ctx, source, target);
    ctx.syncedNoteIds.add(source.item.id);
    ctx.syncedNoteIds.add(target.item.id);
    touch(ctx, source.boardId, body);
    touch(ctx, target.boardId, body);
    const sourceGroup = getSyncedNoteGroupForNote(source.item.id);
    const targetGroup = getSyncedNoteGroupForNote(target.item.id);
    const priorMembers = validateNoteSyncGroups(ctx, op, sourceGroup, targetGroup);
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
    const members = projectLinkedNotes(ctx, groupId, shared, source, target, sourceGroup, prompt);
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

  function validateNoteConversionRequest(op: any) {
    if (Object.keys(op).some(key => !['type', 'boardId', 'id', 'containerId', 'expectedItemRevision', 'expectedGroupRevision', 'targetType'].includes(key))
        || typeof op.id !== 'string' || !['note', 'document'].includes(op.targetType)
        || (op.containerId !== undefined && typeof op.containerId !== 'string')) fail('Invalid note conversion.', 400);
  }

  function resolveConversionEntry(ctx: any, op: any, boardId: any) {
    validateNoteConversionRequest(op);
    const entry = indexGraph(ctx.items).get(op.id);
    if (!entry || entry.boardId !== boardId || (entry.containerId || null) !== (op.containerId || null)
        || !['note', 'document'].includes(entry.item.type)) fail('The note was not found.', 404);
    return entry;
  }

  function prepareConvertedNoteTitle(ctx: any, targetType: any, entry: any, sharedData: any, group: any, members: any[]) {
    let conversionTitle = null;
    if (targetType === 'document') {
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
    return conversionTitle;
  }

  function convertSyncedMemberTypes(ctx: any, members: any[], targetType: any, sharedData: any) {
    for (const memberId of members) {
      const place = indexGraph(ctx.items).get(memberId);
      if (!place || !['note', 'document'].includes(place.item.type) || !isBoardActive(ctx.boards, place.boardId)) continue;
      touchSyncedFanout(ctx, place.boardId);
      const target = indexGraph(ctx.items).get(memberId)?.item;
      if (!target) continue;
      if (targetType === 'document') {
        target.data.title = sharedData?.title ?? createInitialDocumentTitle(target.data);
      }
      target.type = targetType;
    }
  }

  function validateConversionRevision(ctx: any, op: any, boardId: any, entry: any) {
    const current = originalItem(ctx, boardId, op.containerId || op.id, op.expectedItemRevision);
    if (entry.revision !== current.revision) fail('The item has changed. Reload the saved board.');
    const group = getSyncedNoteGroupForNote(op.id);
    const priorType = group?.item_type || entry.item.type;
    if (entry.item.type !== priorType) fail('Synced note type is inconsistent.');
    if (priorType === op.targetType) fail('The item already has this type.', 400);
    if (group && (group.owner_user_id !== ctx.owner || !integer(op.expectedGroupRevision)
        || op.expectedGroupRevision !== group.revision)) fail('The synced note changed. Reload the saved board.');
    return { group, priorType };
  }

  function applyNoteConvertType(ctx: any, op: any, body: any, boardId: any) {
    const entry = resolveConversionEntry(ctx, op, boardId);
    const { group, priorType } = validateConversionRevision(ctx, op, boardId, entry);
    touch(ctx, boardId, body);
    const members = group ? listSyncedNoteMembers(group.id) : [op.id];
    if (members.length > MAX_SYNCED_NOTE_MEMBERS) fail('This sync group has reached its size limit.', 413);
    const revision = group ? group.revision + 1 : null;
    const sharedData = group ? JSON.parse(group.shared_data) : null;
    const conversionTitle = prepareConvertedNoteTitle(ctx, op.targetType, entry, sharedData, group, members);
    if (sharedData && validateSyncedNoteSharedData(sharedData)) fail('Synced document data is invalid.', 400);
    if (group) updateSyncedNoteGroup(group.id, sharedData, revision, op.targetType);
    convertSyncedMemberTypes(ctx, members, op.targetType, sharedData);
    if (group) ctx.syncedEffects.push({ groupId: group.id, revision, previousGroup: {
      sharedData: JSON.parse(group.shared_data), revision: group.revision, itemType: priorType },
      previousMembers: members, afterMembers: members, initiatingBoardId: boardId,
      ...(conversionTitle ? { conversionTitle } : {}),
      initiatingNoteId: op.id, sharedData: sharedData || JSON.parse(group.shared_data) });
  }

  return { touchSyncedFanout, applySyncedSharedFields, projectReactivatedSyncedNotes, applyNoteSync, applyNoteSharedPatch, applyNoteConvertType };
}
