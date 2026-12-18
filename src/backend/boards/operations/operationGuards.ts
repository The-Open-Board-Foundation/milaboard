import { createLogger } from '../../utils/logger';
import { getBoardAccess, resolveBoardForUser } from '../access.service';
import { isCommentOperationType } from '../../../shared/domain/commentOperations';
import { isItemReactionOperationType } from '../../../shared/domain/itemReactions';
import { isTaskAssignmentOperationType } from '../../../shared/domain/taskAssignments';
import { db } from '../../database/connection';
import { STALE_BOARD_REVISION } from '../../../shared/config/boardProtocol';
import { MAX_OPERATIONS } from '../../../shared/domain/limits';
import { isValidMutationUndoGroup } from '../../../shared/domain/undoGroup';
import { validateOwnerPreviewFeedbackContext, validatePreviewFeedbackRequest } from './preview-feedback';
import { supportsItemReactions } from '../../../shared/domain/itemTypes';
import { resolveCommentOperationTarget } from '../comment-operations';
import { ownerPreviewCommentContentIsLossless } from '../public-links.service';

export const logger = createLogger('operations');

export const fail: (message: string, status?: number, code?: string) => never = (message, status = 409, code = undefined) => {
  throw Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
};
export const object = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const entityIdPattern = /^[0-9A-Za-z_-]{1,128}$/;
export const integer = (value: any) => Number.isSafeInteger(value) && value >= 0;
export function requireEditor(actor: any, boardId: any, { allowReadOnly = false }: any = {}) {
  const access: any = getBoardAccess(actor, boardId);
  if (!access || !['owner', 'editor'].includes(access.role)) fail('You cannot change this board.', 403);
  if (access.readOnly && !allowReadOnly) fail('This container is read-only.', 403);
  return access;
}

export function resolveRoot(actor: any, requested: any, shared = false) {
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

export function isLocalSingleBoardBatch(body: any, root: any, transfer: any) {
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

export function operationBoardId(ctx: any, requested: any) {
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

export function touch(ctx: any, boardId: any, body: any, { allowReadOnly = false }: any = {}) {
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

export function originalItem(ctx: any, boardId: any, id: any, expected: any) {
  const item = ctx.before.get(boardId)?.find((row: any) => row.id === id);
  if (!item) fail('The item was deleted or moved. Reload the saved boards.');
  if (!integer(expected)) fail('An expected item revision is required.', 400);
  if (item.revision !== expected) {
    logger.warn('Item revision conflict', { boardId, expectedRevision: expected, revision: item.revision });
    fail('The item has changed. Reload the saved boards.');
  }
  return item;
}

export function validateOperationBatch(body: any) {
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

export function validatePreviewBatch(actor: any, requested: any, body: any, shared: boolean, preview: any) {
  if (preview) {
    if (shared) fail('Preview feedback is available only to the board owner.', 403);
    validateOwnerPreviewFeedbackContext(actor, requested, preview, false);
    validatePreviewFeedbackRequest(body, requested);
  }
}

export function validateMutationEpoch(mutationId: string) {
  const epoch = db.query('SELECT value FROM operation_epoch WHERE id=1').get().value;
  if (!mutationId.startsWith(`${epoch}:`) || mutationId.length <= epoch.length + 1) fail('The mutation epoch has expired.', 410);
  return epoch;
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

export function validatePreviewTargets(ctx: any, actor: any, requested: any, root: any, body: any, preview: any) {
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
