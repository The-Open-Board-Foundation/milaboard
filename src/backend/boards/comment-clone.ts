import { stripCommentMessageReactions, validateCommentMessages } from '../../shared/domain/commentContent';
import { validateCommentCloneOperation } from '../../shared/domain/commentClone';
import { walkBoardItemTree } from '../../shared/domain/boardItems';
import { indexCommentThreads } from './comment-operations';

const fail = (message: any, status = 409) => { throw Object.assign(new Error(message), { status }); };

const findCommentThread = (items: any, threadId: any) => {
  return [...walkBoardItemTree(items)]
    .map(entry => entry.item)
    .filter(item => item?.type === 'comment' && item.id === threadId);
};

/** Copy trusted server snapshots into comment threads created in this batch. */
function validateCommentSourceBoards(ctx: any, operation: any, getBoardAccess: any) {
  const sourceBoards = new Set<any>(operation.sources.map((source: any) => source.sourceBoardId));
  for (const sourceBoardId of sourceBoards) {
    const access = getBoardAccess(ctx.actor, sourceBoardId);
    if (!access || access.ownerId !== ctx.owner || access.trashed) fail('A comment source board is not available.', 403);
    const sourceBoard = ctx.beforeBoards.get(sourceBoardId);
    const expectedRevision = operation.sourceRevisions[sourceBoardId];
    if (!sourceBoard || sourceBoard.revision !== expectedRevision) {
      fail('A comment source board has changed.', 409);
    }
  }
}

function prepareCommentClones(ctx: any, operation: any, rows: any) {
  const beforeThreads = indexCommentThreads(ctx.before);
  const prepared: any[] = [];
  for (const source of operation.sources) {
    if (ctx.commentCloneNewIds.has(source.newThreadId) || ctx.beforeBoards.has(source.newThreadId)
        || beforeThreads.has(source.newThreadId)
        || ctx.beforeGraphIndex.has(source.newThreadId)) {
      fail('A new comment thread id is already in use.', 409);
    }
    const sourceMatches = findCommentThread(ctx.before.get(source.sourceBoardId) || [], source.sourceThreadId);
    if (sourceMatches.length !== 1) {
      fail('A comment source was not found.', 404);
    }
    const sourceItem = sourceMatches[0];
    if (validateCommentMessages(sourceItem.data?.messages)) fail('A comment source is invalid.', 409);

    const targets = findCommentThread(rows, source.newThreadId);
    if (targets.length !== 1) fail('Create each copied comment thread before copying its messages.', 400);
    const target = targets[0];
    if (JSON.stringify(target.data?.messages) !== JSON.stringify(sourceItem.data.messages)) {
      fail('The copied comment does not match its source snapshot.', 409);
    }
    prepared.push({ source, sourceItem, target });
  }
  return prepared;
}

export const applyCommentCloneOperation = (ctx: any, operation: any, destinationBoardId: any, rows: any, { beforeIndex, getBoardAccess }: any) => {
  const validationError = validateCommentCloneOperation(operation);
  if (validationError) fail(validationError, 400);
  if (!ctx.touched.has(destinationBoardId)) fail('The comment destination board is not part of this operation.', 409);
  validateCommentSourceBoards(ctx, operation, getBoardAccess);
  ctx.commentCloneSourceBoardIds ||= new Set<any>();
  ctx.commentCloneNewIds ||= new Set<any>();
  ctx.beforeGraphIndex ||= beforeIndex;
  const prepared = prepareCommentClones(ctx, operation, rows);
  for (const { source, sourceItem, target } of prepared) {
    target.data = { ...target.data, messages: stripCommentMessageReactions(structuredClone(sourceItem.data.messages)) };
    ctx.trustedCloneSnapshots.set(source.newThreadId, structuredClone(target));
    ctx.commentCloneNewIds.add(source.newThreadId);
    ctx.commentCloneSourceBoardIds.add(source.sourceBoardId);
  }
};
