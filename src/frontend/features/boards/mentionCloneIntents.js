import { collectItemMentionOccurrences } from '../../../shared/domain/mentionOccurrences.js';
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isValidMentionCloneId = value => typeof value === 'string' && /^[0-9A-Za-z_-]{1,128}$/.test(value);

export const isValidMentionCloneSource = (value, ownerUserId) => isObject(value)
  && Object.keys(value).every(key => ['boardId', 'itemId', 'containerId', 'ownerUserId', 'revision', 'contextMap'].includes(key))
  && ['boardId', 'itemId', 'ownerUserId', 'revision', 'contextMap'].every(key => Object.hasOwn(value, key))
  && isValidMentionCloneId(value.boardId)
  && isValidMentionCloneId(value.itemId)
  && (value.containerId === null || isValidMentionCloneId(value.containerId))
  && isValidMentionCloneId(value.ownerUserId)
  && Number.isSafeInteger(value.revision) && value.revision >= 0
  && Array.isArray(value.contextMap) && value.contextMap.length <= 5000
  && value.contextMap.every(entry => isObject(entry)
    && Object.keys(entry).length === 7
    && Object.keys(entry).every(key => ['contextType', 'sourceId', 'targetId', 'sourceThreadId', 'targetThreadId', 'sourceTaskId', 'targetTaskId'].includes(key))
    && ['item', 'task', 'comment'].includes(entry.contextType)
    && isValidMentionCloneId(entry.sourceId) && isValidMentionCloneId(entry.targetId)
    && (entry.sourceThreadId === null || isValidMentionCloneId(entry.sourceThreadId))
    && (entry.targetThreadId === null || isValidMentionCloneId(entry.targetThreadId))
    && (entry.sourceTaskId === null || isValidMentionCloneId(entry.sourceTaskId))
    && (entry.targetTaskId === null || isValidMentionCloneId(entry.targetTaskId)))
  && (ownerUserId === undefined || value.ownerUserId === ownerUserId);

export const pruneMentionCloneSources = (sources, desiredItems, baselineItems) => {
  const desired = collectMentionCloneIds(desiredItems);
  const baseline = collectMentionCloneIds(baselineItems);
  const next = Object.create(null);
  for (const [itemId, source] of Object.entries(sources || {})) {
    if (desired.has(itemId) && !baseline.has(itemId)) next[itemId] = source;
  }
  return next;
};

export const sameMentionCloneSource = (left, right) => left?.boardId === right?.boardId
  && left?.itemId === right?.itemId && left?.containerId === right?.containerId
  && left?.ownerUserId === right?.ownerUserId && left?.revision === right?.revision
  && JSON.stringify(left?.contextMap) === JSON.stringify(right?.contextMap);

export const hasMentionOccurrencesInCloneTree = item => collectItemMentionOccurrences(item).length > 0
  || (item?.type === 'column' && Array.isArray(item.data?.cards)
    && item.data.cards.some(hasMentionOccurrencesInCloneTree));

export const pairMentionCloneItems = (sources, copies, sourceContainerId = null) => {
  const pairs = [];
  (sources || []).forEach((source, index) => {
    const copy = copies?.[index];
    if (!source || !copy || source.type !== copy.type) return;
    pairs.push([source, copy, sourceContainerId]);
    if (source.type === 'column') {
      pairMentionCloneItems(source.data?.cards, copy.data?.cards, source.id).forEach(pair => pairs.push(pair));
    }
  });
  return pairs;
};

export const collectMentionCloneIds = items => {
  const ids = new Set();
  for (const item of Array.isArray(items) ? items : []) {
    if (isValidMentionCloneId(item?.id) && hasMentionOccurrencesInCloneTree(item)) ids.add(item.id);
  }
  return ids;
};
