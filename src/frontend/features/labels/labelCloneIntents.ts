import { isValidCloneEntityId } from '../boards/cloneIntents';
import { isLabelableItemType } from '../../../shared/domain/itemLabels';

const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isValidLabelCloneSource = (value: any, ownerUserId?: any) => isObject(value)
  && (Object.keys(value).length === 4 || Object.keys(value).length === 5)
  && Object.keys(value).every(key => ['boardId', 'itemId', 'namespace', 'ownerUserId', 'containerId'].includes(key))
  && isValidCloneEntityId(value.boardId)
  && isValidCloneEntityId(value.itemId)
  && (value.containerId === undefined || value.containerId === null || isValidCloneEntityId(value.containerId))
  && (value.namespace === 'owner' || value.namespace === 'shared')
  && isValidCloneEntityId(value.ownerUserId)
  && (ownerUserId === undefined || value.ownerUserId === ownerUserId);

export const isValidLabelCloneSourceForDestination = (value: any, ownerUserId: any) =>
  isValidLabelCloneSource(value)
  && (value.ownerUserId === ownerUserId || value.namespace === 'shared');

export const isValidLabelCloneSources = (value: any, ownerUserId: any) => isObject(value)
  && Object.entries<any>(value).every(([itemId, source]) => isValidCloneEntityId(itemId)
    && source?.itemId !== itemId
    && isValidLabelCloneSource(source, ownerUserId));

export const collectLabeledItemIds = (items: any) => {
  const ids = new Set<any>();
  const visit = (item: any) => {
    if (isLabelableItemType(item) && Array.isArray(item.data?.labels) && item.data.labels.length > 0
      && isValidCloneEntityId(item.id)) ids.add(item.id);
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(visit);
  };
  (Array.isArray(items) ? items : []).forEach(visit);
  return ids;
};

export const collectLabeledLinkIds = collectLabeledItemIds;

export const collectLabelCloneTargetIds = (items: any) => {
  const ids = new Set<any>();
  const visit = (item: any) => {
    if (isLabelableItemType(item) && isValidCloneEntityId(item.id)) ids.add(item.id);
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(visit);
  };
  (Array.isArray(items) ? items : []).forEach(visit);
  return ids;
};

export const pruneLabelCloneSources = (sources: any, desiredItems: any, baselineItems: any) => {
  const desired = collectLabelCloneTargetIds(desiredItems);
  const confirmed = collectLabelCloneTargetIds(baselineItems);
  const next = Object.create(null);
  for (const [itemId, source] of Object.entries<any>(sources || {})) {
    if (desired.has(itemId) && !confirmed.has(itemId)) next[itemId] = source;
  }
  return next;
};

export const sameLabelCloneSource = (left: any, right: any) => left?.boardId === right?.boardId
  && left?.itemId === right?.itemId
  && left?.namespace === right?.namespace
  && left?.ownerUserId === right?.ownerUserId
  && (left?.containerId ?? null) === (right?.containerId ?? null);

export const pairLabeledItemClones = (sources: any, copies: any, pairs: any[] = []) => {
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

export const findLabeledItem = (items: any, itemId: any) => {
  for (const item of Array.isArray(items) ? items : []) {
    if (isLabelableItemType(item) && item.id === itemId) return item;
    if (item?.type === 'column') {
      const nested: any = findLabeledItem(item.data?.cards, itemId);
      if (nested) return nested;
    }
  }
  return null;
};

export const findLabeledItemPlacement = (items: any, itemId: any, containerId: any = null) => {
  const roots = Array.isArray(items) ? items : [];
  if (containerId === null) {
    const matches = roots.filter(item => isLabelableItemType(item) && item.id === itemId);
    return matches.length === 1 ? { item: matches[0], containerId: null } : null;
  }
  const containers = roots.filter(item => item?.type === 'column' && item.id === containerId);
  if (containers.length !== 1) return null;
  const matches = (containers[0].data?.cards || []).filter((card: any) => isLabelableItemType(card) && card.id === itemId);
  return matches.length === 1 ? { item: matches[0], containerId } : null;
};

export const findLink = findLabeledItem;
