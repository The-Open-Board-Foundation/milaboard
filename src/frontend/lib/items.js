// Drops arrows whose endpoints no longer resolve to an item or fixed point,
// so deleting/absorbing items never leaves dangling connections behind.
export const keepRenderableArrows = (items) => {
  const itemIds = new Set(items.map((item) => item.id));
  return items.filter((item) => {
    if (item.type !== 'arrow') return true;
    const hasStart = item.data.startId ? itemIds.has(item.data.startId) : Boolean(item.data.startPoint);
    const hasEnd = item.data.endId ? itemIds.has(item.data.endId) : Boolean(item.data.endPoint);
    return hasStart && hasEnd;
  });
};
