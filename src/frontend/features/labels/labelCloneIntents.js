import { isValidCloneEntityId } from '../boards/cloneIntents.js';
import { isLabelableItemType } from '../../../shared/domain/itemLabels.js';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isValidLabelCloneSource = (value, ownerUserId) => isObject(value)
  && (Object.keys(value).length === 4 || Object.keys(value).length === 5)
  && Object.keys(value).every(key => ['boardId', 'itemId', 'namespace', 'ownerUserId', 'containerId'].includes(key))
  && isValidCloneEntityId(value.boardId)
  && isValidCloneEntityId(value.itemId)
  && (value.containerId === undefined || value.containerId === null || isValidCloneEntityId(value.containerId))
  && (value.namespace === 'owner' || value.namespace === 'shared')
  && isValidCloneEntityId(value.ownerUserId)
  && (ownerUserId === undefined || value.ownerUserId === ownerUserId);

export const isValidLabelCloneSourceForDestination = (value, ownerUserId) =>
  isValidLabelCloneSource(value)
  && (value.ownerUserId === ownerUserId || value.namespace === 'shared');

export const isValidLabelCloneSources = (value, ownerUserId) => isObject(value)
  && Object.entries(value).every(([itemId, source]) => isValidCloneEntityId(itemId)
    && source?.itemId !== itemId
    && isValidLabelCloneSource(source, ownerUserId));

export const collectLabeledItemIds = items => {
  const ids = new Set();
  const visit = item => {
    if (isLabelableItemType(item) && Array.isArray(item.data?.labels) && item.data.labels.length > 0
      && isValidCloneEntityId(item.id)) ids.add(item.id);
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(visit);
  };
  (Array.isArray(items) ? items : []).forEach(visit);
  return ids;
};

export const collectLabeledLinkIds = collectLabeledItemIds;

export const collectLabelCloneTargetIds = items => {
  const ids = new Set();
  const visit = item => {
    if (isLabelableItemType(item) && isValidCloneEntityId(item.id)) ids.add(item.id);
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(visit);
  };
  (Array.isArray(items) ? items : []).forEach(visit);
  return ids;
};

export const pruneLabelCloneSources = (sources, desiredItems, baselineItems) => {
  const desired = collectLabelCloneTargetIds(desiredItems);
  const confirmed = collectLabelCloneTargetIds(baselineItems);
  const next = Object.create(null);
  for (const [itemId, source] of Object.entries(sources || {})) {
    if (desired.has(itemId) && !confirmed.has(itemId)) next[itemId] = source;
  }
  return next;
};

export const sameLabelCloneSource = (left, right) => left?.boardId === right?.boardId
  && left?.itemId === right?.itemId
  && left?.namespace === right?.namespace
  && left?.ownerUserId === right?.ownerUserId
  && (left?.containerId ?? null) === (right?.containerId ?? null);

export const pairLabeledItemClones = (sources, copies, pairs = []) => {
  for (let index = 0; index < Math.min(sources?.length || 0, copies?.length || 0); index += 1) {
    const source = sources[index];
    const copy = copies[index];
    if (isLabelableItemType(source) && copy?.type === source.type
        && Array.isArray(source.data?.labels) && source.data.labels.length > 0) pairs.push([source, copy]);
    if (source?.type === 'column' && copy?.type === 'column') {
      pairLabeledItemClones(source.data?.cards || [], copy.data?.cards || [], pairs);
    }
  }
  return pairs;
};

export const pairLabeledLinkClones = pairLabeledItemClones;

export const findLabeledItem = (items, itemId) => {
  for (const item of Array.isArray(items) ? items : []) {
    if (isLabelableItemType(item) && item.id === itemId) return item;
    if (item?.type === 'column') {
      const nested = findLabeledItem(item.data?.cards, itemId);
      if (nested) return nested;
    }
  }
  return null;
};

export const findLabeledItemPlacement = (items, itemId, containerId = null) => {
  const roots = Array.isArray(items) ? items : [];
  if (containerId === null) {
    const matches = roots.filter(item => isLabelableItemType(item) && item.id === itemId);
    return matches.length === 1 ? { item: matches[0], containerId: null } : null;
  }
  const containers = roots.filter(item => item?.type === 'column' && item.id === containerId);
  if (containers.length !== 1) return null;
  const matches = (containers[0].data?.cards || []).filter(card => isLabelableItemType(card) && card.id === itemId);
  return matches.length === 1 ? { item: matches[0], containerId } : null;
};

export const findLink = findLabeledItem;
