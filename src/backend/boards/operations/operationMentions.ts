import { collectItemMentionOccurrences } from '../../../shared/domain/mentionOccurrences';
import { validateMentionCloneOperation, validMentionContextMapEntries } from '../../../shared/domain/mentionClone';
import { getBoardAccess } from '../access.service';
import { canonicalItemContent } from './operationGraph';

export function attachedCommentMentionMoves(beforeIndex: any, nextIndex: any) {
  const beforeByKey = new Map<any, any>();
  const afterByKey = new Map<any, any>();
  const collect = (index: any, result: any) => {
    for (const [itemId, placement] of index) {
      for (const occurrence of collectItemMentionOccurrences(placement.item)) {
        if (occurrence.contextType !== 'comment' || !occurrence.threadId) continue;
        const key = [occurrence.userId, occurrence.contextId, occurrence.threadId].join('\u0000');
        const entries = result.get(key) || [];
        entries.push({ itemId, placement, occurrence });
        result.set(key, entries);
      }
    }
  };
  collect(beforeIndex, beforeByKey);
  collect(nextIndex, afterByKey);

  const moves: any[] = [];
  const suppressCounts = new Map<any, any>();
  for (const [key, beforeEntries] of beforeByKey) {
    const afterEntries = afterByKey.get(key) || [];
    const used = new Set<any>();
    for (const previous of beforeEntries) {
      const targetIndex = afterEntries.findIndex((entry: any, index: any) => !used.has(index));
      if (targetIndex < 0) continue;
      used.add(targetIndex);
      const next = afterEntries[targetIndex];
      if (previous.itemId === next.itemId && previous.occurrence.taskId === next.occurrence.taskId
          && previous.placement.boardId === next.placement.boardId
          && previous.placement.containerId === next.placement.containerId) continue;
      moves.push({ userId: previous.occurrence.userId,
        contextId: previous.occurrence.contextId, threadId: previous.occurrence.threadId,
        fromBoardId: previous.placement.boardId, fromItemId: previous.itemId,
        fromTaskId: previous.occurrence.taskId || null,
        toBoardId: next.placement.boardId, toItemId: next.itemId,
        toContainerId: next.placement.containerId, toTaskId: next.occurrence.taskId || null });
      const suppressKey = [next.itemId, next.occurrence.userId, next.occurrence.contextId,
        next.occurrence.threadId, next.occurrence.taskId || ''].join('\u0000');
      suppressCounts.set(suppressKey, (suppressCounts.get(suppressKey) || 0) + 1);
    }
  }
  return { moves, suppressCounts };
}

export function attachedCommentMessageChanges(beforeIndex: any, nextIndex: any) {
  const collect = (index: any) => {
    const messages = new Map<any, any>();
    for (const [itemId, placement] of index) {
      const addThread = (thread: any, location: any) => {
        if (thread?.type !== 'comment' || typeof thread.id !== 'string'
            || !Array.isArray(thread.data?.messages)) return;
        for (const message of thread.data.messages) {
          if (typeof message?.id !== 'string') continue;
          const key = `${thread.id}\u0000${message.id}`;
          messages.set(key, { threadId: thread.id, contextId: message.id,
            boardId: placement.boardId, ...location,
            taskId: location.taskId || null });
        }
      };
      if (placement.item.type === 'comment') {
        addThread(placement.item, { itemId: placement.item.id,
          containerId: placement.containerId, taskId: null });
      }
      for (const thread of placement.item.data?.attachedComments || []) {
        addThread(thread, { itemId, containerId: placement.containerId, taskId: thread.taskId });
      }
    }
    return messages;
  };
  const before = collect(beforeIndex);
  const after = collect(nextIndex);
  const changes: any[] = [];
  for (const [key, previous] of before) {
    const next = after.get(key);
    if (!next) {
      changes.push({ fromBoardId: previous.boardId, fromItemId: previous.itemId,
        fromTaskId: previous.taskId, contextId: previous.contextId, threadId: previous.threadId,
        deleted: true });
      continue;
    }
    if (previous.boardId === next.boardId && previous.itemId === next.itemId
        && previous.containerId === next.containerId && previous.taskId === next.taskId) continue;
    changes.push({ fromBoardId: previous.boardId, fromItemId: previous.itemId,
      fromTaskId: previous.taskId, contextId: previous.contextId, threadId: previous.threadId,
      toBoardId: next.boardId, toItemId: next.itemId,
      toContainerId: next.containerId, toTaskId: next.taskId });
  }
  return changes;
}

function consumeMovedCommentMention(counts: Map<any, any>, itemId: any, occurrence: any) {
  if (occurrence.contextType !== 'comment' || !occurrence.threadId) return false;
  const key = [itemId, occurrence.userId, occurrence.contextId, occurrence.threadId,
    occurrence.taskId || ''].join('\u0000');
  const count = counts.get(key) || 0;
  if (count <= 0) return false;
  counts.set(key, count - 1);
  return true;
}

export function newMentionOccurrences(ctx: any, beforeIndex: any, nextIndex: any, movedCommentMentionCounts = new Map<any, any>()) {
  if (ctx.restore) return [];
  const added: any[] = [];
  for (const [itemId, placement] of nextIndex) {
    const previous = beforeIndex.get(itemId);
    const oldOccurrences = previous ? collectItemMentionOccurrences(previous.item) : [];
    const trustedClone = ctx.trustedCloneMentionSources?.get(itemId);
    const sourcePlacement = trustedClone ? { item: trustedClone.snapshot } : null;
    const copiedOccurrences = sourcePlacement ? collectItemMentionOccurrences(sourcePlacement.item) : [];
    const countByKey = (occurrences: any) => {
      const counts = new Map<any, any>();
      for (const occurrence of occurrences) {
        const key = [occurrence.userId, occurrence.contextType, occurrence.contextId].join('\u0000');
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      return counts;
    };
    const oldCounts = countByKey(oldOccurrences);
    const mappedCopiedOccurrences = copiedOccurrences.map(occurrence => {
      const mapId = (id: any) => trustedClone.sourceToNewIds.get(id) || id;
      return { ...occurrence, contextId: mapId(occurrence.contextId),
        ...(occurrence.threadId ? { threadId: mapId(occurrence.threadId) } : {}),
        ...(occurrence.taskId ? { taskId: mapId(occurrence.taskId) } : {}) };
    }).filter(Boolean);
    const copiedCounts = countByKey(mappedCopiedOccurrences);
    const seenCounts = new Map<any, any>();
    for (const occurrence of collectItemMentionOccurrences(placement.item)) {
      const key = [occurrence.userId, occurrence.contextType, occurrence.contextId].join('\u0000');
      const index = seenCounts.get(key) || 0;
      seenCounts.set(key, index + 1);
      if (index < (oldCounts.get(key) || 0) || index < (copiedCounts.get(key) || 0)) continue;
      if (consumeMovedCommentMention(movedCommentMentionCounts, itemId, occurrence)) continue;
      added.push({ boardId: placement.boardId, itemId, containerId: placement.containerId,
        ...occurrence });
    }
  }
  return added;
}

export function validateMentionCloneIntents(ctx: any, operations: any, beforeIndex: any, nextIndex: any) {
  for (const operation of operations) {
    if (operation?.type !== 'mentions.clone') continue;
    if (validateMentionCloneOperation(operation)) continue;
    const destinationBoardId = operation.boardId === undefined ? ctx.root : operation.boardId;
    for (const source of operation.sources) {
      const sourceBoard = ctx.beforeBoards.get(source.sourceBoardId);
      const sourceAccess = sourceBoard && getBoardAccess(ctx.actor, source.sourceBoardId);
      const currentSourceEntry = nextIndex.get(source.sourceItemId);
      const sourceEntry = currentSourceEntry?.boardId === source.sourceBoardId
        ? currentSourceEntry
        : beforeIndex.get(source.sourceItemId);
      const targetEntry = nextIndex.get(source.targetItemId);
      if (!sourceBoard || !['board', 'home'].includes(sourceBoard.kind)
          || sourceBoard.revision !== source.sourceRevision || !sourceAccess
          || sourceAccess.ownerId !== ctx.owner || sourceAccess.readOnly || sourceAccess.trashed
          || !sourceEntry || sourceEntry.boardId !== source.sourceBoardId
          || !targetEntry || targetEntry.boardId !== destinationBoardId
          || beforeIndex.has(source.targetItemId)) continue;
      const contexts = validMentionContextMapEntries(source.contextMap, sourceEntry.item, targetEntry.item);
      if (!contexts.length) continue;
      const sourceToNewIds = new Map<any, any>();
      for (const context of contexts) {
        sourceToNewIds.set(context.sourceId, context.targetId);
        if (context.sourceThreadId && context.targetThreadId) sourceToNewIds.set(context.sourceThreadId, context.targetThreadId);
        if (context.sourceTaskId && context.targetTaskId) sourceToNewIds.set(context.sourceTaskId, context.targetTaskId);
      }
      ctx.trustedCloneMentionSources.set(source.targetItemId, {
        snapshot: canonicalItemContent(structuredClone(sourceEntry.item)), sourceToNewIds
      });
    }
  }
}

function mentionOccurrenceKey(occurrence: ReturnType<typeof collectItemMentionOccurrences>[number]) {
  return [occurrence.userId, occurrence.contextType, occurrence.contextId,
    occurrence.threadId || '', occurrence.taskId || ''].join('\u0000');
}

function collectMovedItemMentions(itemId: any, previous: any, next: any, movedMentionLinks: any[]) {
  const oldMentionCounts = new Map<any, any>();
  for (const occurrence of collectItemMentionOccurrences(previous.item)) {
    const key = mentionOccurrenceKey(occurrence);
    oldMentionCounts.set(key, { occurrence, count: (oldMentionCounts.get(key)?.count || 0) + 1 });
  }
  const newMentionCounts = new Map<any, any>();
  for (const occurrence of collectItemMentionOccurrences(next.item)) {
    const key = mentionOccurrenceKey(occurrence);
    newMentionCounts.set(key, (newMentionCounts.get(key) || 0) + 1);
  }
  for (const [key, { occurrence, count }] of oldMentionCounts) {
    const survivingCount = Math.min(count, newMentionCounts.get(key) || 0);
    if (survivingCount > 0) movedMentionLinks.push({ itemId, fromBoardId: previous.boardId,
      toBoardId: next.boardId, containerId: next.containerId, userId: occurrence.userId,
      contextType: occurrence.contextType, contextId: occurrence.contextId,
      threadId: occurrence.threadId || null, taskId: occurrence.taskId || null });
  }
}

export function collectMovedNotificationLinks(beforeIndex: any, nextIndex: any) {
  const movedTaskReminderLinks: any[] = [];
  const movedTaskAssignmentLinks: any[] = [];
  const movedMentionLinks: any[] = [];
  for (const [itemId, previous] of beforeIndex) {
    const next = nextIndex.get(itemId);
    if (!next || previous.boardId === next.boardId) continue;
    collectMovedItemMentions(itemId, previous, next, movedMentionLinks);
    if (previous.item.type !== 'todo' || next.item.type !== 'todo') continue;
    const survivingTaskIds = new Set<any>((next.item.data?.tasks || []).map((task: any) => task?.id).filter((id: any): boolean => typeof id === 'string'));
    for (const task of previous.item.data?.tasks || []) {
      if (typeof task?.id === 'string' && survivingTaskIds.has(task.id)) {
        movedTaskReminderLinks.push({ itemId, taskId: task.id, fromBoardId: previous.boardId, toBoardId: next.boardId });
        movedTaskAssignmentLinks.push({ itemId, taskId: task.id, fromBoardId: previous.boardId, toBoardId: next.boardId });
      }
    }
  }
  return { movedTaskReminderLinks, movedTaskAssignmentLinks, movedMentionLinks };
}
