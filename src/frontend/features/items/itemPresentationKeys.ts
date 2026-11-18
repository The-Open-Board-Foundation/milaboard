export const itemPresentationKey = (scope: any, itemId: any) => JSON.stringify([scope, 'item', itemId]);
export const nestedItemPresentationKey = (scope: any, containerId: any, itemId: any) => JSON.stringify([scope, 'nested', containerId, itemId]);

export const itemPresentationKeyMatchesScope = (key: any, scope: any) => {
  if (typeof key !== 'string' || typeof scope !== 'string') return false;
  try {
    const parsed = JSON.parse(key);
    return Array.isArray(parsed) && parsed[0] === scope;
  } catch {
    return false;
  }
};
