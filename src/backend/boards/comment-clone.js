import { validateCommentMessages } from '../../shared/domain/commentContent.js';
import { validateCommentCloneOperation } from '../../shared/domain/commentClone.js';

const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };

const findCommentThread = (items, threadId) => {
  const matches = [];
  for (const item of items) {
    if (item?.type === 'comment' && item.id === threadId) matches.push(item);
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) {
      for (const card of item.data.cards) if (card?.type === 'comment' && card.id === threadId) matches.push(card);
    }
  }
  return matches;
};

/** Copy trusted server snapshots into comment threads created in this batch. */
export const applyCommentCloneOperation = (ctx, operation, destinationBoardId, rows, { beforeIndex, getBoardAccess }) => {
  const validationError = validateCommentCloneOperation(operation);
  if (validationError) fail(validationError, 400);
  if (!ctx.touched.has(destinationBoardId)) fail('The comment destination board is not part of this operation.', 409);
  const sourceBoards = new Set(operation.sources.map(source => source.sourceBoardId));
  for (const sourceBoardId of sourceBoards) {
    const access = getBoardAccess(ctx.actor, sourceBoardId);
    if (!access || access.ownerId !== ctx.owner || access.trashed) fail('A comment source board is not available.', 403);
    const sourceBoard = ctx.beforeBoards.get(sourceBoardId);
    const expectedRevision = operation.sourceRevisions[sourceBoardId];
    if (!sourceBoard || sourceBoard.revision !== expectedRevision) {
      fail('A comment source board has changed.', 409);
    }
  }

  ctx.commentCloneSourceBoardIds ||= new Set();
  ctx.commentCloneNewIds ||= new Set();
  ctx.beforeGraphIndex ||= beforeIndex;
  const prepared = [];
  for (const source of operation.sources) {
    if (ctx.commentCloneNewIds.has(source.newThreadId) || ctx.beforeBoards.has(source.newThreadId)
        || ctx.beforeGraphIndex.has(source.newThreadId)) {
      fail('A new comment thread id is already in use.', 409);
    }
    const sourceEntry = ctx.beforeGraphIndex.get(source.sourceThreadId);
    if (!sourceEntry || sourceEntry.item.type !== 'comment' || sourceEntry.boardId !== source.sourceBoardId) {
      fail('A comment source was not found.', 404);
    }
    if (validateCommentMessages(sourceEntry.item.data?.messages)) fail('A comment source is invalid.', 409);

    const targets = findCommentThread(rows, source.newThreadId);
    if (targets.length !== 1) fail('Create each copied comment thread before copying its messages.', 400);
    const target = targets[0];
    if (JSON.stringify(target.data?.messages) !== JSON.stringify(sourceEntry.item.data.messages)) {
      fail('The copied comment does not match its source snapshot.', 409);
    }
    prepared.push({ source, sourceItem: sourceEntry.item, target });
  }

  for (const { source, sourceItem, target } of prepared) {
    target.data = { ...target.data, messages: structuredClone(sourceItem.data.messages) };
    ctx.trustedCloneSnapshots.set(source.newThreadId, structuredClone(target));
    ctx.commentCloneNewIds.add(source.newThreadId);
    ctx.commentCloneSourceBoardIds.add(source.sourceBoardId);
  }
};
