import { isValidCloneEntityId } from '../boards/cloneIntents.js';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isValidLabelCloneSource = (value, ownerUserId) => isObject(value)
  && Object.keys(value).length === 4
  && isValidCloneEntityId(value.boardId)
  && isValidCloneEntityId(value.itemId)
  && (value.namespace === 'owner' || value.namespace === 'shared')
  && isValidCloneEntityId(value.ownerUserId)
  && (ownerUserId === undefined || value.ownerUserId === ownerUserId);

export const isValidLabelCloneSources = (value, ownerUserId) => isObject(value)
  && Object.entries(value).every(([itemId, source]) => isValidCloneEntityId(itemId)
    && source?.itemId !== itemId
    && isValidLabelCloneSource(source, ownerUserId));

export const collectLabeledLinkIds = items => {
  const ids = new Set();
  const visit = item => {
    if (item?.type === 'link' && Array.isArray(item.data?.labels) && item.data.labels.length > 0
      && isValidCloneEntityId(item.id)) ids.add(item.id);
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(visit);
  };
  (Array.isArray(items) ? items : []).forEach(visit);
  return ids;
};

export const pruneLabelCloneSources = (sources, desiredItems, baselineItems) => {
  const desired = collectLabeledLinkIds(desiredItems);
  const confirmed = collectLabeledLinkIds(baselineItems);
  const next = Object.create(null);
  for (const [itemId, source] of Object.entries(sources || {})) {
    if (desired.has(itemId) && !confirmed.has(itemId)) next[itemId] = source;
  }
  return next;
};

export const sameLabelCloneSource = (left, right) => left?.boardId === right?.boardId
  && left?.itemId === right?.itemId
  && left?.namespace === right?.namespace
  && left?.ownerUserId === right?.ownerUserId;

export const pairLabeledLinkClones = (sources, copies, pairs = []) => {
  for (let index = 0; index < Math.min(sources?.length || 0, copies?.length || 0); index += 1) {
    const source = sources[index];
    const copy = copies[index];
    if (source?.type === 'link' && copy?.type === 'link'
        && Array.isArray(source.data?.labels) && source.data.labels.length > 0) pairs.push([source, copy]);
    if (source?.type === 'column' && copy?.type === 'column') {
      pairLabeledLinkClones(source.data?.cards || [], copy.data?.cards || [], pairs);
    }
  }
  return pairs;
};

export const findLink = (items, itemId) => {
  for (const item of Array.isArray(items) ? items : []) {
    if (item?.type === 'link' && item.id === itemId) return item;
    if (item?.type === 'column') {
      const nested = findLink(item.data?.cards, itemId);
      if (nested) return nested;
    }
  }
  return null;
};
