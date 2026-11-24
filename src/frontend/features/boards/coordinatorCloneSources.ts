export const cloneSourceKey = (source: any) => `${source.namespace}\u0000${source.boardId}\u0000${source.ownerUserId}`;

export function findTodoPlacement(items: any, itemId: any) {
  for (const item of items || []) {
    if (item?.type === 'todo' && item.id === itemId) return { item, containerId: null };
    if (item?.type !== 'column') continue;
    const card = (item.data?.cards || []).find((candidate: any) => candidate?.type === 'todo' && candidate.id === itemId);
    if (card) return { item: card, containerId: item.id };
  }
  return null;
}

export function findClonePlacement(items: any, itemId: any) {
  for (let index = 0; index < (items || []).length; index += 1) {
    const item = items[index];
    if (item?.id === itemId) return { item, containerId: null, position: index };
    if (item?.type !== 'column') continue;
    const cardIndex = (item.data?.cards || []).findIndex((card: any) => card?.id === itemId);
    if (cardIndex >= 0) return { item: item.data.cards[cardIndex], containerId: item.id, position: cardIndex };
  }
  return null;
}

