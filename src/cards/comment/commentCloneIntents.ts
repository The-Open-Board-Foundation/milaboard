import { isValidCloneEntityId } from '../../frontend/features/boards/cloneIntents';
import { walkBoardItemTree } from '../../shared/domain/boardItems';
import { supportsAttachedComments } from '../../shared/domain/itemTypes';

const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isValidCommentCloneSource = (value: any, ownerUserId?: any) => isObject(value)
  && Object.keys(value).length === 4
  && isValidCloneEntityId(value.boardId)
  && isValidCloneEntityId(value.threadId)
  && (value.namespace === 'owner' || value.namespace === 'shared')
  && isValidCloneEntityId(value.ownerUserId)
  && (ownerUserId === undefined || value.ownerUserId === ownerUserId);

export const isValidCommentCloneSources = (value: any, ownerUserId: any) => isObject(value)
  && Object.entries<any>(value).every(([threadId, source]) => isValidCloneEntityId(threadId)
    && isValidCommentCloneSource(source, ownerUserId));

export const collectNonemptyCommentIds = (items: any) => {
  const ids = new Set<any>();
  for (const { item } of walkBoardItemTree(items)) {
    if (item?.type === 'comment' && Array.isArray(item.data?.messages) && item.data.messages.length > 0
      && isValidCloneEntityId(item.id)) ids.add(item.id);
  }
  return ids;
};

export const pruneCommentCloneSources = (sources: any, desiredItems: any, baselineItems: any) => {
  const desired = collectNonemptyCommentIds(desiredItems);
  const confirmed = collectNonemptyCommentIds(baselineItems);
  const next = Object.create(null);
  for (const [threadId, source] of Object.entries<any>(sources || {})) {
    if (desired.has(threadId) && !confirmed.has(threadId)) next[threadId] = source;
  }
  return next;
};

export const sameCommentCloneSource = (left: any, right: any) => left?.boardId === right?.boardId
  && left?.threadId === right?.threadId
  && left?.namespace === right?.namespace
  && left?.ownerUserId === right?.ownerUserId;

export const pairNonemptyCommentClones = (sources: any, copies: any, pairs: any[] = []) => {
  for (let index = 0; index < Math.min(sources?.length || 0, copies?.length || 0); index += 1) {
    const source = sources[index];
    const copy = copies[index];
    if (source?.type === 'comment' && copy?.type === 'comment'
        && Array.isArray(source.data?.messages) && source.data.messages.length > 0) {
      pairs.push([source, copy]);
    } else if (source?.type === copy?.type && supportsAttachedComments(source) && supportsAttachedComments(copy)) {
      pairNonemptyCommentClones(source.data?.attachedComments || [], copy.data?.attachedComments || [], pairs);
    }
    if (source?.type === 'column' && copy?.type === 'column') {
      pairNonemptyCommentClones(source.data?.cards || [], copy.data?.cards || [], pairs);
    }
  }
  return pairs;
};

export const findCommentThread = (items: any, threadId: any) => {
  return [...walkBoardItemTree(items)].map(entry => entry.item)
    .find(item => item?.type === 'comment' && item.id === threadId) || null;
};
