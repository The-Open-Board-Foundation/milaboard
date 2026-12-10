export function createItemHandlers({ MAX_BOARD_ITEMS, canonicalItemContent, cards, collectAttachmentReferences, collectEntityEntries, content, db, fail, getActiveTrashRoot, integer, object, walkBoardItemTree }: any) {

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

function loadTrashGroupSnapshots(ctx: any, boardId: any, rootId: any) {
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
  loadTrashGroupSnapshots(ctx, boardId, rootId);
  return { record, payload };
}

function trustRestoredAttachmentRefs(ctx: any, destinationBoardId: any, destinationContainerId: any, payload: any) {
  ctx.trustedRestoreAttachmentRefs ||= new Set<any>();
  for (const ref of collectAttachmentReferences([payload])) {
    const containerId = destinationContainerId || ref.containerId || '';
    ctx.trustedRestoreAttachmentRefs.add(`${destinationBoardId}\u0000${ref.itemId}\u0000${containerId}\u0000${ref.attachmentId}`);
  }
}
return { preserveShortcutTarget, insertAt, loadTrashRestorePayload, trustRestoredAttachmentRefs };
}

export function createOperationHandler({ COLUMN_CONVERSION_OPERATION, LABEL_CREATE_AND_ASSIGN_OPERATION, NOTE_CONVERT_TYPE_OPERATION, applyBoardClone, applyBoardTemplate, applyColumnConversion, applyCommentCloneOperation, applyCommentOperation, applyItemReactionOperation, applyLabelCloneOperation, applyLabelCreateAndAssign, applyNoteConvertType, applyNoteSharedPatch, applyNoteSync, applyTablePasteOperation, applyTaskAssignmentCloneOperation, applyTaskAssignmentOperation, applyTaskCutOperation, applyTaskCutPasteOperation, applyTodoSharedCloneOperation, canBeColumnCard, canonicalItemContent, cards, containerMode, content, db, fail, getBoardAccess, getSyncedNoteGroupForNote, hasSyncedMetadata, indexGraph, insertAt, isCommentOperationType, isItemReactionOperationType, isItemTranslateOperation, isTablePasteOperationType, isTaskAssignmentCloneOperationType, isTaskAssignmentOperationType, isTaskCutOperationType, isTaskCutPasteOperationType, isValidBoardBackgroundOperation, itemSection, loadTrashRestorePayload, normalizeNewItemSection, object, operationBoardId, originalItem, patchItem, preserveShortcutTarget, touch, translateItemPosition, trustRestoredAttachmentRefs, validateGroupedSharedPatch, validateLabelCloneOperation, validateLabelCreateAndAssignOperation, validateMentionCloneOperation, validatePatchSyncedMetadata, validateTablePasteOperation, validateTaskAssignmentCloneOperation, validateTaskCutOperation, validateTaskCutPasteOperation, validateTodoSharedCloneOperation, validateTrashRestoreOperation }: any) {
function validateOperation(op: any) {
  const validate = (error: string | null) => { if (error) fail(error, 400); };
  if (!object(op) || typeof op.type !== 'string') fail('Invalid operation.', 400);
  if (op.type === 'labels.clone') {
    validate(validateLabelCloneOperation(op));
  }
  if (op.type === 'todos.cloneShared') {
    validate(validateTodoSharedCloneOperation(op));
  }
  if (isTaskAssignmentCloneOperationType(op.type)) {
    validate(validateTaskAssignmentCloneOperation(op));
  }
  if (isTaskCutOperationType(op.type)) {
    validate(validateTaskCutOperation(op));
  }
  if (isTaskCutPasteOperationType(op.type)) {
    validate(validateTaskCutPasteOperation(op));
  }
  if (op.type === 'mentions.clone') {
    validate(validateMentionCloneOperation(op));
  }
  if (op.type === LABEL_CREATE_AND_ASSIGN_OPERATION) {
    validate(validateLabelCreateAndAssignOperation(op));
  }
  if (op.type === 'item.translate' && !isItemTranslateOperation(op)) fail('Invalid item translation.', 400);
  if (isTablePasteOperationType(op.type)) {
    validate(validateTablePasteOperation(op));
  }
  if (op.type === 'item.restoreTo') {
    validate(validateTrashRestoreOperation(op));
  }
}

function createItem(op: any, rows: any) {
  if (!object(op.item) || typeof op.item.id !== 'string' || (op.itemId && op.itemId !== op.item.id)) fail('A complete item is required.', 400);
  if (hasSyncedMetadata(op.item)) fail('Synced note metadata is read-only.', 400);
  const incoming = normalizeNewItemSection(canonicalItemContent(structuredClone(op.item)));
  if (!incoming) fail('Invalid item section.', 400);
  if (rows.some((row: any) => row.id === incoming.id)) fail('Item ID is already in use.');
  insertAt(rows, content(incoming), op.position);
}

function validateItemTypeChange(originalType: string, nextType: any, patchGroup: any) {
  if (nextType === undefined) return;
  if (['note', 'document'].includes(originalType)
      && ['note', 'document'].includes(nextType) && nextType !== originalType) {
    fail('Use note.convertType to change a note or document type.', 400);
  }
  if (patchGroup && nextType !== patchGroup.item_type) fail('A synced note cannot change type.');
}

function validateItemPatch(ctx: any, op: any, id: any, item: any) {
  const nested = op.type === 'nested-card.patch';
  const patchTargetId = nested ? op.cardId : id;
  const patchEntity = nested ? indexGraph(ctx.items).get(op.cardId)?.item : item;
  if (hasSyncedMetadata({ id, type: op.changes?.type || (nested ? 'note' : item.type), data: op.changes?.data })) {
    validatePatchSyncedMetadata({ ...patchEntity, ...op.changes });
  }
  const patchGroup = getSyncedNoteGroupForNote(patchTargetId);
  const originalType = patchEntity?.type || item.type;
  validateItemTypeChange(originalType, op.changes?.type, patchGroup);
  validateGroupedSharedPatch({ ...patchEntity, ...op.changes });
}

function patchItemOperation(ctx: any, op: any, boardId: any, rows: any, id: any, index: number) {
  originalItem(ctx, boardId, id, op.expectedItemRevision);
  if (index < 0) fail('Item is missing from this batch.');
  validateItemPatch(ctx, op, id, rows[index]);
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
}

function translateItem(ctx: any, op: any, boardId: any, rows: any, id: any, index: number) {
  originalItem(ctx, boardId, id, op.expectedItemRevision);
  if (index < 0) fail('Item is missing from this batch.');
  const translated = translateItemPosition(rows[index], op.dx, op.dy);
  if (!translated) fail('This item cannot be translated.', 400);
  rows[index] = canonicalItemContent(translated);
}

function deleteItem(ctx: any, op: any, boardId: any, rows: any, id: any, index: number) {
  originalItem(ctx, boardId, id, op.expectedItemRevision);
  if (index < 0) fail('Item is missing from this batch.');
  rows.splice(index, 1);
}

function restoreItem(ctx: any, op: any, boardId: any, rows: any) {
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
}

function restoreItemTo(ctx: any, op: any, body: any, boardId: any) {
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
}

function moveItem(ctx: any, op: any, body: any, boardId: any, rows: any, id: any, index: number) {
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
}

function reorderItems(ctx: any, op: any, boardId: any, board: any, rows: any) {
  if (op.expectedBoardRevision !== board.revision || !Array.isArray(op.itemIds)) fail('The board order has changed.');
  const ids = op.itemIds;
  const existingIds = new Set<any>(rows.map((row: any) => row.id));
  if (ids.length !== rows.length || new Set<any>(ids).size !== rows.length || ids.some((value: any) => !existingIds.has(value))) {
    fail('The order must contain every item exactly once.', 400);
  }
  const byId = new Map<any, any>(rows.map((row: any) => [row.id, row]));
  ctx.items.set(boardId, ids.map((value: any) => byId.get(value)));
}

function changeBoardBackground(op: any, board: any) {
  if (!isValidBoardBackgroundOperation(op) || op.expectedBoardRevision !== board.revision) {
    fail('Invalid board background or revision.', 400);
  }
  board.background_json = op.background === null ? null : JSON.stringify(op.background);
}

function changeBoardTitle(ctx: any, op: any, body: any, boardId: any, board: any) {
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
}

function changeBoardTemplate(ctx: any, op: any, boardId: any, board: any) {
  if (ctx.shared || ctx.actor !== ctx.owner) fail('Only the board owner can change template status.', 403);
  if (Object.keys(op).some(key => !['type', 'boardId', 'expectedBoardRevision', 'isTemplate'].includes(key))
      || (op.boardId !== undefined && typeof op.boardId !== 'string')
      || op.expectedBoardRevision !== board.revision || typeof op.isTemplate !== 'boolean'
      || board.kind !== 'board' || containerMode(board) !== 'board' || board.trashed_at) {
    fail('Invalid board template status or revision.', 400);
  }
  board.is_template = op.isTemplate ? 1 : 0;
}

function validateStandaloneOperations(body: any) {
  if (body.operations.length === 1) return;
  if (body.operations.some((operation: any) => isTaskCutOperationType(operation?.type))) {
    fail('Task cuts must be a separate operation.', 400);
  }
  if (body.operations.some((operation: any) => isTablePasteOperationType(operation?.type))) {
    fail('Table paste must be a separate operation.', 400);
  }
  if (body.operations.some((operation: any) => operation?.type === 'board.background')) {
    fail('Board background changes must be a separate batch.', 400);
  }
  if (body.operations.some((operation: any) => operation?.type === 'board.template')) {
    fail('Board template changes must be a separate batch.', 400);
  }
  if (body.operations.some((operation: any) => operation?.type === 'board.applyTemplate')) {
    fail('Custom template application must be a separate batch.', 400);
  }
  if (body.operations.some((operation: any) => operation?.type === LABEL_CREATE_AND_ASSIGN_OPERATION)) {
    fail('Create-and-assign label operations must be a separate batch.', 400);
  }
  if (body.operations.some((operation: any) => operation?.type === COLUMN_CONVERSION_OPERATION)) {
    fail('Column conversion must be a separate batch.', 400);
  }
  if (body.operations.some((operation: any) => operation?.type === NOTE_CONVERT_TYPE_OPERATION)) fail('Note conversion must be a separate batch.', 400);
}

function applyItemOrBoardOperation(ctx: any, op: any, body: any, boardId: any, board: any, rows: any, id: any, index: number) {
  switch (op.type) {
    case 'item.create': return createItem(op, rows);
    case 'item.patch':
    case 'nested-card.patch': return patchItemOperation(ctx, op, boardId, rows, id, index);
    case 'item.translate': return translateItem(ctx, op, boardId, rows, id, index);
    case 'item.delete': return deleteItem(ctx, op, boardId, rows, id, index);
    case 'item.restore': return restoreItem(ctx, op, boardId, rows);
    case 'item.restoreTo': return restoreItemTo(ctx, op, body, boardId);
    case 'item.move': return moveItem(ctx, op, body, boardId, rows, id, index);
    case 'item.reorder': return reorderItems(ctx, op, boardId, board, rows);
    case 'boards.clone': return applyBoardClone(ctx, op);
    case 'board.background': return changeBoardBackground(op, board);
    case 'board.metadata': return changeBoardTitle(ctx, op, body, boardId, board);
    case 'board.template': return changeBoardTemplate(ctx, op, boardId, board);
    default: fail(`Unsupported operation: ${op.type}`, 400);
  }
}

function applyOperation(ctx: any, op: any, body: any) {
  if (op.type === 'note.sync') { applyNoteSync(ctx, op, body); return; }
  if (op.type === 'board.applyTemplate') { applyBoardTemplate(ctx, op); return; }
  const boardId = op.boardId === undefined ? ctx.root : operationBoardId(ctx, op.boardId);
  if (op.type === 'note.sharedPatch') { applyNoteSharedPatch(ctx, op, body, boardId); return; }
  if (op.type === NOTE_CONVERT_TYPE_OPERATION) { applyNoteConvertType(ctx, op, body, boardId); return; }
  const board = touch(ctx, boardId, body);
  const rows = ctx.items.get(boardId);
  const id = op.itemId;
  const index = rows.findIndex((row: any) => row.id === id);
  applyBoardScopedOperation(ctx, op, body, boardId, board, rows, id, index);
}

function applyBoardScopedOperation(ctx: any, op: any, body: any, boardId: any, board: any, rows: any, id: any, index: number) {
  switch (op.type) {
    case 'mentions.clone': return;
    case LABEL_CREATE_AND_ASSIGN_OPERATION: return applyLabelCreateAndAssign(ctx, op);
    case 'labels.clone': return applyLabelCloneOperation(ctx, op, boardId);
    case 'todos.cloneShared': return applyTodoSharedCloneOperation(ctx, op, boardId);
  }
  if (op.type === COLUMN_CONVERSION_OPERATION) {
    applyColumnConversion(db, ctx, op, boardId, rows, { originalItem, getAccess: getBoardAccess });
    return;
  }
  if (isCommentOperationType(op.type)) {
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
    return;
  }
  if (isItemReactionOperationType(op.type)) {
    applyItemReactionOperation(ctx, op, boardId, rows, { originalItem });
    return;
  }
  if (isTaskAssignmentOperationType(op.type)) {
    applyTaskAssignmentOperation(ctx, op, boardId, rows, { originalItem });
    return;
  }
  if (isTaskCutOperationType(op.type)) {
    applyTaskCutOperation(ctx, op, boardId, rows, { originalItem });
    return;
  }
  if (isTaskAssignmentCloneOperationType(op.type)) {
    applyTaskAssignmentCloneOperation(ctx, op, boardId, rows);
    return;
  }
  if (isTaskCutPasteOperationType(op.type)) {
    applyTaskCutPasteOperation(ctx, op, boardId, rows);
    return;
  }
  if (isTablePasteOperationType(op.type)) {
    applyTablePasteOperation(ctx, op, boardId, rows, { originalItem });
    return;
  }
  if (op.type === 'comments.clone') {
    ctx.beforeGraphIndex ||= indexGraph(ctx.before);
    applyCommentCloneOperation(ctx, op, boardId, rows, {
      beforeIndex: ctx.beforeGraphIndex,
      getBoardAccess
    });
    return;
  }
  applyItemOrBoardOperation(ctx, op, body, boardId, board, rows, id, index);
}

function applyOperations(ctx: any, body: any) {
  validateStandaloneOperations(body);
  touch(ctx, ctx.root, body);
  for (const op of body.operations) {
    validateOperation(op);
    applyOperation(ctx, op, body);
  }
}
return applyOperations;
}
