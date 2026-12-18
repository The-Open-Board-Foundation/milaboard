import type { OperationPublication } from './operationTypes';
import { containerMode } from '../container-mode';
import { equal, content, cards } from './operationGraph';
import { hierarchyAccessImpact } from '../hierarchy-access-impact';
import { publishBoardChanges, publishSearchAccessChangesForBoards, collectSearchAccessRecipientsForBoards } from '../realtime';
import { itemSection } from '../../../shared/domain/itemSections';
import { deepEqual } from '../../../shared/domain/deepEqual';
import { type BoardRevisionDelta, MAX_BOARD_DELTA_REPLACEMENTS, type BoardDeltaMessage, MAX_BOARD_DELTA_BYTES } from '../../../shared/domain/boardDelta';
import { boardMetadataChanged } from './operationPersistence';
import { stripSyncedNoteProjection, projectSyncedNoteItems } from '../synced-notes.repository';
import { getBoardAccess, getSharedBoardPayload } from '../access.service';
import { getBoardPayload } from '../board.service';
import { MAX_OPERATION_RESULT_BYTES } from '../../../shared/domain/limits';
import { fail, object } from './operationGuards';
import { walkBoardItemTree } from '../../../shared/domain/boardItems';
import { inverseTrashRecords } from '../trash-lifecycle';
import { parseBoardBackground } from '../../../shared/domain/boardBackground';
import { applyTablePasteUndoSnapshots } from '../table-paste';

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

export function captureSearchAccessChanges(ctx: any, publication: OperationPublication): asserts publication is OperationPublication & { referenceAccessChangedBoardIds: string[] } {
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

export function collectSemanticBoardChanges(ctx: any) {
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

export function collectBoardDeltas(ctx: any, body: any, epoch: string, changedBoards: Set<string>) {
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

export function buildMutationBoardPayloads(ctx: any, actor: any, body: any, shared: boolean, epoch: string, changedBoards: Set<string>) {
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
export function compactNotePatchResult(ctx: any, body: any, result: any) {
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

export function buildMutationInverse(ctx: any, body: any, changedBoards: Set<string>) {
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

export function buildMutationResult(ctx: any, body: any, root: any, shared: boolean, payloads: any[], transfer: any) {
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

export function publishOperationChanges(publication: OperationPublication, result: any) {
  publishBoardChanges(publication.changedBoardIds || (result.boards || []).map((board: any) => board.sharedBoardId || board.boardId),
    publication.referenceAccessChangedBoardIds || [], publication.deltas);
  publishSearchAccessChangesForBoards(publication.searchAccessChangedBoardIds || [],
    publication.searchAccessChangedUserIds || [], publication.searchAccessRecipientLookupFailed === true);
}
