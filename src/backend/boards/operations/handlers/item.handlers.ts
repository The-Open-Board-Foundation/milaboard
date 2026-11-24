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
return { preserveShortcutTarget, insertAt, loadTrashRestorePayload, trustRestoredAttachmentRefs };
}

export function createOperationHandler({ COLUMN_CONVERSION_OPERATION, LABEL_CREATE_AND_ASSIGN_OPERATION, NOTE_CONVERT_TYPE_OPERATION, applyBoardClone, applyBoardTemplate, applyColumnConversion, applyCommentCloneOperation, applyCommentOperation, applyItemReactionOperation, applyLabelCloneOperation, applyLabelCreateAndAssign, applyNoteConvertType, applyNoteSharedPatch, applyNoteSync, applyTablePasteOperation, applyTaskAssignmentCloneOperation, applyTaskAssignmentOperation, applyTaskCutOperation, applyTaskCutPasteOperation, applyTodoSharedCloneOperation, canBeColumnCard, canonicalItemContent, cards, containerMode, content, db, fail, getBoardAccess, getSyncedNoteGroupForNote, hasSyncedMetadata, indexGraph, insertAt, isCommentOperationType, isItemReactionOperationType, isItemTranslateOperation, isTablePasteOperationType, isTaskAssignmentCloneOperationType, isTaskAssignmentOperationType, isTaskCutOperationType, isTaskCutPasteOperationType, isValidBoardBackgroundOperation, itemSection, loadTrashRestorePayload, normalizeNewItemSection, object, operationBoardId, originalItem, patchItem, preserveShortcutTarget, touch, translateItemPosition, trustRestoredAttachmentRefs, validateGroupedSharedPatch, validateLabelCloneOperation, validateLabelCreateAndAssignOperation, validateMentionCloneOperation, validatePatchSyncedMetadata, validateTablePasteOperation, validateTaskAssignmentCloneOperation, validateTaskCutOperation, validateTaskCutPasteOperation, validateTodoSharedCloneOperation, validateTrashRestoreOperation }: any) {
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
return applyOperations;
}
