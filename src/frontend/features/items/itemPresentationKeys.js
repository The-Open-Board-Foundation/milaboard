export const itemPresentationKey = (scope, itemId) => JSON.stringify([scope, 'item', itemId]);
export const nestedItemPresentationKey = (scope, containerId, itemId) => JSON.stringify([scope, 'nested', containerId, itemId]);

export const itemPresentationKeyMatchesScope = (key, scope) => {
  if (typeof key !== 'string' || typeof scope !== 'string') return false;
  try {
    const parsed = JSON.parse(key);
    return Array.isArray(parsed) && parsed[0] === scope;
  } catch {
    return false;
  }
};
