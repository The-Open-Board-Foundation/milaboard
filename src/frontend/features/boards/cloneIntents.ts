const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isValidCloneEntityId = (value: any) => typeof value === 'string' && /^[0-9A-Za-z_-]{1,128}$/.test(value);

export const isValidBoardCloneSource = (value: any, ownerUserId?: any) => isObject(value)
  && Object.keys(value).length === 3
  && isValidCloneEntityId(value.boardId)
  && (value.namespace === 'owner' || value.namespace === 'shared')
  && isValidCloneEntityId(value.ownerUserId)
  && (ownerUserId === undefined || value.ownerUserId === ownerUserId);

export const isValidBoardCloneSources = (value: any, ownerUserId: any) => isObject(value)
  && Object.entries<any>(value).every(([itemId, source]) => isValidCloneEntityId(itemId) && isValidBoardCloneSource(source, ownerUserId));

export const collectBoardCardIds = (items: any) => {
  const ids = new Set<any>();
  for (const item of Array.isArray(items) ? items : []) {
    if (item?.type === 'board' && isValidCloneEntityId(item.id)) ids.add(item.id);
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) {
      for (const card of item.data.cards) if (card?.type === 'board' && isValidCloneEntityId(card.id)) ids.add(card.id);
    }
  }
  return ids;
};

// Keep intents only while their new board card exists in desired state and
// has not yet appeared in a server-confirmed baseline.
export const pruneBoardCloneSources = (sources: any, desiredItems: any, baselineItems: any) => {
  const desired = collectBoardCardIds(desiredItems);
  const confirmed = collectBoardCardIds(baselineItems);
  const next = Object.create(null);
  for (const [itemId, source] of Object.entries<any>(sources || {})) {
    if (desired.has(itemId) && !confirmed.has(itemId)) next[itemId] = source;
  }
  return next;
};

export const sameBoardCloneSource = (left: any, right: any) => left?.boardId === right?.boardId
  && left?.namespace === right?.namespace && left?.ownerUserId === right?.ownerUserId;
