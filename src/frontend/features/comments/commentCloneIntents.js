import { isValidCloneEntityId } from '../boards/cloneIntents.js';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isValidCommentCloneSource = (value, ownerUserId) => isObject(value)
  && Object.keys(value).length === 4
  && isValidCloneEntityId(value.boardId)
  && isValidCloneEntityId(value.threadId)
  && (value.namespace === 'owner' || value.namespace === 'shared')
  && isValidCloneEntityId(value.ownerUserId)
  && (ownerUserId === undefined || value.ownerUserId === ownerUserId);

export const isValidCommentCloneSources = (value, ownerUserId) => isObject(value)
  && Object.entries(value).every(([threadId, source]) => isValidCloneEntityId(threadId)
    && isValidCommentCloneSource(source, ownerUserId));

export const collectNonemptyCommentIds = items => {
  const ids = new Set();
  for (const item of Array.isArray(items) ? items : []) {
    if (item?.type === 'comment' && Array.isArray(item.data?.messages) && item.data.messages.length > 0
      && isValidCloneEntityId(item.id)) ids.add(item.id);
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) {
      for (const card of item.data.cards) {
        if (card?.type === 'comment' && Array.isArray(card.data?.messages) && card.data.messages.length > 0
          && isValidCloneEntityId(card.id)) ids.add(card.id);
      }
    }
  }
  return ids;
};

export const pruneCommentCloneSources = (sources, desiredItems, baselineItems) => {
  const desired = collectNonemptyCommentIds(desiredItems);
  const confirmed = collectNonemptyCommentIds(baselineItems);
  const next = Object.create(null);
  for (const [threadId, source] of Object.entries(sources || {})) {
    if (desired.has(threadId) && !confirmed.has(threadId)) next[threadId] = source;
  }
  return next;
};

export const sameCommentCloneSource = (left, right) => left?.boardId === right?.boardId
  && left?.threadId === right?.threadId
  && left?.namespace === right?.namespace
  && left?.ownerUserId === right?.ownerUserId;

export const pairNonemptyCommentClones = (sources, copies, pairs = []) => {
  for (let index = 0; index < Math.min(sources?.length || 0, copies?.length || 0); index += 1) {
    const source = sources[index];
    const copy = copies[index];
    if (source?.type === 'comment' && copy?.type === 'comment'
        && Array.isArray(source.data?.messages) && source.data.messages.length > 0) pairs.push([source, copy]);
    if (source?.type === 'column' && copy?.type === 'column') {
      pairNonemptyCommentClones(source.data?.cards || [], copy.data?.cards || [], pairs);
    }
  }
  return pairs;
};

export const findCommentThread = (items, threadId) => {
  for (const item of Array.isArray(items) ? items : []) {
    if (item?.type === 'comment' && item.id === threadId) return item;
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) {
      const card = item.data.cards.find(candidate => candidate?.type === 'comment' && candidate.id === threadId);
      if (card) return card;
    }
  }
  return null;
};
