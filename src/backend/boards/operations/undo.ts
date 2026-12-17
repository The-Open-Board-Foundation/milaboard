import { stageDisjointNoteEdits } from '../../../shared/domain/disjointNoteEdits';

export function createUndoHandlers({ MAX_ITEM_DATA_BYTES, MAX_OPERATION_RESULT_BYTES, addSyncedNoteMember, applyLabelEffects, applySyncedSharedFields, assertEntityIdsOwned, assertHistoryRevisionAvailable, assertNoRetiredHistoryReferences, collectAttachmentReferences, containerMode, db, equal, fail, getBoardAccess, getSyncedNoteGroup, indexGraph, integer, isBoardActive, isItemTranslateOperation, isValidBoardBackground, isValidMutationUndoGroup, listSyncedNoteMembers, object, parseBoardColorPalette, recordSyncedRevisionLinks, removeSyncedNoteMember, revisionLinksReach, syncedRevisionLinksReach, touch, touchSyncedFanout, translateItemPosition, updateSyncedNoteGroup, validLabelCatalogRow, validateNoteContent, validateSyncedNoteSharedData }: any) {

function hasValidQuickNoteEffects(inverse: any) {
  return inverse?.quickNoteEffects === undefined
    || (Array.isArray(inverse.quickNoteEffects) && inverse.quickNoteEffects.length <= 1
      && inverse.quickNoteEffects.every((effect: any) => object(effect) && typeof effect.noteId === 'string'
        && /^[0-9A-Za-z_-]{1,128}$/.test(effect.noteId)
        && integer(effect.expectedRevision) && effect.expectedRevision >= 1 && ['active', 'moved'].includes(effect.state)
        && (effect.state === 'active'
          ? object(effect.content) && !validateNoteContent(effect.content)
            && Buffer.byteLength(JSON.stringify(effect.content), 'utf8') <= MAX_ITEM_DATA_BYTES && effect.restoreContent === undefined
          : effect.content === null && object(effect.restoreContent) && !validateNoteContent(effect.restoreContent)
            && Buffer.byteLength(JSON.stringify(effect.restoreContent), 'utf8') <= MAX_ITEM_DATA_BYTES)));
}

function validateUndoInverse(inverse: any) {
  const validQuickNoteEffects = hasValidQuickNoteEffects(inverse);
  if (!object(inverse) || !object(inverse.items) || !object(inverse.titles) || !object(inverse.revisions)
      || !object(inverse.beforeRevisions) || !object(inverse.trashRecords) || !object(inverse.boardTrash)
      || !['containerModes', 'templates', 'backgrounds', 'defaultColorPalettes']
        .every(key => inverse[key] === undefined || object(inverse[key]))
      || !validQuickNoteEffects) {
    fail('The saved undo record is invalid.', 409);
  }
}

function linkUndoSourceRevisions(ctx: any, body: any, inverse: any) {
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
  return linkableSourceRevisions;
}

function restoreUndoItemsAndTitles(ctx: any, inverse: any) {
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
}

function restoreUndoContainerModes(ctx: any, inverse: any) {
  for (const [boardId, mode] of Object.entries<any>(inverse.containerModes || {})) {
    const board = ctx.boards.get(boardId);
    if (!board || !ctx.touched.has(boardId) || !['board', 'column'].includes(mode)
        || (mode === 'column' && board.kind !== 'board')) fail('The saved container mode is invalid.');
    board.container_mode = mode;
  }
}

function undoMetadataBoard(ctx: any, inverse: any, boardId: string) {
  const board = ctx.boards.get(boardId);
  return board && ctx.touched.has(boardId) && Object.hasOwn(inverse.revisions, boardId) ? board : null;
}

function restoreUndoTemplates(ctx: any, inverse: any) {
  for (const [boardId, isTemplate] of Object.entries<any>(inverse.templates || {})) {
    const board = undoMetadataBoard(ctx, inverse, boardId);
    if (!board
        || typeof isTemplate !== 'boolean' || (isTemplate && (board.kind !== 'board' || containerMode(board) !== 'board'))) {
      fail('The saved board template status is invalid.', 409);
    }
    board.is_template = isTemplate ? 1 : 0;
  }
  if (inverse.templates !== undefined) ctx.restoredTemplates = true;
}

function restoreUndoBoardAppearance(ctx: any, inverse: any) {
  for (const [boardId, background] of Object.entries<any>(inverse.backgrounds || {})) {
    const board = undoMetadataBoard(ctx, inverse, boardId);
    if (!board
        || !isValidBoardBackground(background)) fail('The saved board background is invalid.', 409);
    board.background_json = background === null ? null : JSON.stringify(background);
  }
  if (inverse.backgrounds !== undefined) ctx.restoredBackgrounds = true;
  for (const [boardId, paletteJson] of Object.entries<any>(inverse.defaultColorPalettes || {})) {
    const board = undoMetadataBoard(ctx, inverse, boardId);
    if (!board
        || (paletteJson !== null && !parseBoardColorPalette(paletteJson))) fail('The saved board color palette is invalid.', 409);
    board.default_color_palette_json = paletteJson;
  }
}

function hasValidUndoConversionTitle(effect: any) {
  const title = effect.conversionTitle;
  return title === undefined || (object(title) && typeof title.afterTitle === 'string'
    && Array.isArray(title.beforeTitles) && title.beforeTitles.length <= 100
    && title.beforeTitles.every((row: any) => object(row) && typeof row.id === 'string'
      && typeof row.titlePresent === 'boolean' && (!row.titlePresent || typeof row.title === 'string')));
}

function validateUndoSyncedEffect(effect: any) {
  if (!object(effect) || typeof effect.groupId !== 'string' || !integer(effect.revision)
      || !Array.isArray(effect.previousMembers) || !Array.isArray(effect.afterMembers)
      || !effect.previousMembers.every((id: any): boolean => typeof id === 'string')
      || !effect.afterMembers.every((id: any): boolean => typeof id === 'string')
      || typeof effect.initiatingBoardId !== 'string' || typeof effect.initiatingNoteId !== 'string'
      || (effect.previousGroup?.itemType !== undefined && !['note', 'document'].includes(effect.previousGroup.itemType))
      || !hasValidUndoConversionTitle(effect)) {
    fail('The saved synced note undo record is invalid.', 409);
  }
}

function restoreUndoSyncedTitles(ctx: any, effect: any, desiredType: any) {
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
}

function getUndoSyncedGroup(ctx: any, effect: any) {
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
  return { group, currentMembers };
}

function restoreUndoSyncedEffect(ctx: any, effect: any) {
  validateUndoSyncedEffect(effect);
  const { group, currentMembers } = getUndoSyncedGroup(ctx, effect);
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
  restoreUndoSyncedTitles(ctx, effect, desiredType);
  // Keep an inverse of this inverse so the normal undo link can redo the group change.
  const redoData = JSON.parse(group.shared_data);
  ctx.syncedEffects ||= [];
  ctx.syncedEffects.push({ groupId: effect.groupId, revision: nextGroupRevision,
    previousGroup: { sharedData: redoData, revision: group.revision, itemType: group.item_type },
    previousMembers: currentMembers, afterMembers: desiredMembers,
    initiatingBoardId: effect.initiatingBoardId, initiatingNoteId: effect.initiatingNoteId, sharedData: desiredData,
    ...(effect.conversionTitle ? { conversionTitle: structuredClone(effect.conversionTitle) } : {}) });
}

function restoreUndoSyncedEffects(ctx: any, inverse: any) {
  if (inverse.syncedEffects !== undefined) {
    if (!Array.isArray(inverse.syncedEffects) || inverse.syncedEffects.length > 100) fail('The saved synced note undo record is invalid.', 409);
    for (const effect of [...inverse.syncedEffects].reverse()) {
      restoreUndoSyncedEffect(ctx, effect);
    }
  }
}

function applyUndoInverse(ctx: any, body: any, inverse: any) {
  validateUndoInverse(inverse);
  assertNoRetiredHistoryReferences(db, ctx.owner, {
    boards: [...Object.keys(inverse.revisions), ...Object.keys(inverse.titles), ...Object.keys(inverse.boardTrash)],
    items: inverse.items,
    trashRecords: inverse.trashRecords,
    structures: [inverse]
  });
  ctx.undoBoardIds = new Set<any>(Object.keys(inverse.boardTrash));
  const linkableSourceRevisions = linkUndoSourceRevisions(ctx, body, inverse);
  restoreUndoItemsAndTitles(ctx, inverse);
  restoreUndoContainerModes(ctx, inverse);
  restoreUndoTemplates(ctx, inverse);
  restoreUndoBoardAppearance(ctx, inverse);
  ctx.restoreTrashRecords = new Map<any, any>(Object.entries(inverse.trashRecords));
  for (const [boardId, trashedAt] of Object.entries<any>(inverse.boardTrash)) {
    if (!ctx.boards.has(boardId) || (trashedAt !== null && typeof trashedAt !== 'string')) fail('The saved undo record is invalid.', 409);
    ctx.boards.get(boardId).trashed_at = trashedAt;
  }
  ctx.restore = true;
  if (Object.keys(linkableSourceRevisions).length) ctx.restoreSourceRevisions = linkableSourceRevisions;
  if (inverse.quickNoteEffects?.length) ctx.quickNoteEffects = structuredClone(inverse.quickNoteEffects);
  restoreUndoSyncedEffects(ctx, inverse);
  if (inverse.labelEffects !== undefined) applyLabelEffects(ctx, inverse.labelEffects);
}

// A full restore needs a continuous undo history. Across an unrelated
// revision, restore only the notes whose accepted rows still match.
function restoreDisjointNotes(ctx: any, body: any, inverse: any, storedResult: string, mutationId: string) {
  const boardId = ctx.root;
  const expected = inverse?.revisions?.[boardId];
  const board = ctx.boards.get(boardId);
  if (!integer(expected) || board.revision <= expected || Object.keys(inverse.revisions).length !== 1
      || revisionLinksReach(db, ctx.actor, boardId, expected, board.revision)
      || !Array.isArray(inverse.items?.[boardId]) || !object(inverse.trashRecords)
      || Object.keys(inverse.trashRecords).length !== 0 || inverse.syncedEffects || inverse.syncedOnlyBoardIds
      || inverse.labelEffects || inverse.quickNoteEffects || inverse.templates || inverse.backgrounds) return false;
  let result;
  try { result = JSON.parse(storedResult); } catch { return false; }
  const saved = result?.boards?.[0];
  if (result?.mutationId !== mutationId || result.boardId !== boardId || result.revision !== expected
      || result.ownerUserId !== ctx.owner || result.operationNamespace !== (ctx.shared ? 'shared' : 'owner')
      || result.boards?.length !== 1 || saved?.boardId !== boardId || saved.revision !== expected
      || !Array.isArray(saved.items) || result.cancelledSyncPrompts
      || !Array.isArray(result.operations) || !result.operations.length
      || result.operations.some((op: any) => op?.type !== 'item.patch' || op.boardId !== boardId
        || !object(op.changes) || Object.keys(op.changes).length !== 1 || !object(op.changes.data))) return false;
  const restored = stageDisjointNoteEdits(saved.items, inverse.items[boardId], ctx.before.get(boardId));
  if (!restored) return false;
  touch(ctx, boardId, body);
  validateGroupedUndoSnapshot(ctx, result, inverse);
  ctx.items.set(boardId, restored);
  return true;
}

function applyUndo(ctx: any, body: any) {
  if (body.operations.length !== 1) fail('Undo must be a separate batch.', 400);
  const op = body.operations[0];
  if (op.targetBoardId !== ctx.root || typeof op.targetMutationId !== 'string') fail('Invalid undo target.', 400);
  const stored = db.query("SELECT inverse_json, result_json FROM mutation_dedup WHERE actor_user_id = ? AND board_id = ? AND mutation_id = ? AND datetime(expires_at) > datetime('now')")
    .get(ctx.actor, ctx.root, op.targetMutationId);
  if (!stored?.inverse_json) fail('This undo record has expired. Reload the saved boards.', 410);
  let inverse;
  try { inverse = JSON.parse(stored.inverse_json); }
  catch { fail('The saved undo record is invalid.', 409); }
  ctx.undoing = true;
  if (!restoreDisjointNotes(ctx, body, inverse, stored.result_json, op.targetMutationId)) {
    applyUndoInverse(ctx, body, inverse);
  }
}

const keysEqual = (value: any, expected: any) => object(value)
  && Object.keys(value).length === expected.length
  && expected.every((key: any) => Object.hasOwn(value, key));

function isInvalidGroupedLabelEffect(ctx: any, effect: any) {
  return !object(effect) || Object.keys(effect).some(key => !['expectedRow', 'restoreRow'].includes(key))
    || !validLabelCatalogRow(effect.expectedRow) || effect.expectedRow.creator_user_id !== ctx.actor
    || (effect.restoreRow === null && effect.expectedRow.deleted_at !== null)
    || (effect.restoreRow !== null && (!validLabelCatalogRow(effect.restoreRow)
      || effect.restoreRow.id !== effect.expectedRow.id || effect.restoreRow.creator_user_id !== ctx.actor
      || effect.restoreRow.deleted_at !== null || effect.expectedRow.deleted_at === null));
}

function validateGroupedSyncedUndoState(inverse: any, changedBoards: string[]) {
  if ((inverse.syncedOnlyBoardIds !== undefined && (!Array.isArray(inverse.syncedOnlyBoardIds)
        || inverse.syncedOnlyBoardIds.some((id: any) => typeof id !== 'string' || changedBoards.includes(id))
        || new Set<any>(inverse.syncedOnlyBoardIds).size !== inverse.syncedOnlyBoardIds.length))
      || (inverse.syncedEffects !== undefined && (!Array.isArray(inverse.syncedEffects) || inverse.syncedEffects.length > 100))) {
    fail('A grouped undo record is invalid.', 409);
  }
}

function validateOptionalUndoBoardState(inverse: any, changedBoards: string[], mapKeysAreBoards: (value: any) => boolean) {
  if ((inverse.templates !== undefined && (!object(inverse.templates) || !mapKeysAreBoards(inverse.templates)))
      || (inverse.backgrounds !== undefined && (!object(inverse.backgrounds) || !mapKeysAreBoards(inverse.backgrounds)
        || Object.values<any>(inverse.backgrounds).some(background => !isValidBoardBackground(background))))
      || (inverse.defaultColorPalettes !== undefined && (!object(inverse.defaultColorPalettes)
        || !mapKeysAreBoards(inverse.defaultColorPalettes)
        || Object.values<any>(inverse.defaultColorPalettes).some(palette => palette !== null && !parseBoardColorPalette(palette))))) {
    fail('A grouped undo record is invalid.', 409);
  }
  validateGroupedSyncedUndoState(inverse, changedBoards);

}

function validateGroupedUndoBoards(inverse: any) {
  const changedBoards = Object.keys(inverse.revisions);
  const mapKeysAreBoards = (value: any) => Object.keys(value).every(id => changedBoards.includes(id));
  if (!changedBoards.length || Object.keys(inverse.beforeRevisions).length !== changedBoards.length
      || !changedBoards.every(id => Number.isSafeInteger(inverse.revisions[id]) && inverse.revisions[id] >= 0
        && Number.isSafeInteger(inverse.beforeRevisions[id]) && inverse.beforeRevisions[id] >= 0
        && inverse.revisions[id] >= inverse.beforeRevisions[id])
      || !mapKeysAreBoards(inverse.items) || !mapKeysAreBoards(inverse.titles)
      || !mapKeysAreBoards(inverse.containerModes) || !mapKeysAreBoards(inverse.boardTrash)
      || !mapKeysAreBoards(inverse.defaultColorPalettes || {})) {
    fail('A grouped undo record is invalid.', 409);
  }
  validateOptionalUndoBoardState(inverse, changedBoards, mapKeysAreBoards);
  return changedBoards;
}

function validateGroupedUndoMetadata(ctx: any, inverse: any) {
  if ((inverse.labelEffects !== undefined && (!Array.isArray(inverse.labelEffects) || inverse.labelEffects.length !== 1
        || inverse.labelEffects.some((effect: any) => isInvalidGroupedLabelEffect(ctx, effect))))) {
    fail('A grouped undo record is invalid.', 409);
  }
  if (Object.entries<any>(inverse.items).some(([, items]) => !Array.isArray(items)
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
}

function validateGroupedUndoResult(ctx: any, result: any, inverse: any, changedBoards: string[]) {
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
}

function validateGroupedLabelUndoResult(result: any, inverse: any) {
  if (inverse.labelEffects !== undefined) {
    const changedIds = inverse.labelEffects.map((effect: any) => effect.expectedRow.id);
    if (!Array.isArray(result.changedLabelIds) || !equal([...result.changedLabelIds].sort(), [...changedIds].sort())) {
      fail('A grouped label undo record is invalid.', 409);
    }
  } else if (result.changedLabelIds !== undefined || result.createdLabel !== undefined) {
    fail('A grouped label undo record is invalid.', 409);
  }
}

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
  const changedBoards = validateGroupedUndoBoards(inverse);
  validateGroupedUndoMetadata(ctx, inverse);
  validateGroupedUndoResult(ctx, result, inverse, changedBoards);
  validateGroupedLabelUndoResult(result, inverse);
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
return { applyUndo, applyUndoGroup };
}
