// Place a copied or moved group around a world-space center while preserving
// the distance between positioned items and free arrow endpoints.
export function placeItemsAtCenter(items, centerX, centerY, gridSize, getSize, snapOffset = value => value) {
  if (!items.length) return items;
  const positioned = items.map((item, index) => {
    const size = getSize(item);
    return {
      item,
      index,
      x: Number.isFinite(item.x) ? item.x : index * gridSize,
      y: Number.isFinite(item.y) ? item.y : index * gridSize,
      width: size.w,
      height: size.h
    };
  });
  const minX = Math.min(...positioned.map(entry => entry.x));
  const minY = Math.min(...positioned.map(entry => entry.y));
  const maxX = Math.max(...positioned.map(entry => entry.x + entry.width));
  const maxY = Math.max(...positioned.map(entry => entry.y + entry.height));
  const dx = snapOffset(centerX - (minX + maxX) / 2);
  const dy = snapOffset(centerY - (minY + maxY) / 2);
  return positioned.map(({ item, x, y }) => ({
    ...item,
    x: x + dx,
    y: y + dy,
    ...(item.type === 'arrow' ? {
      data: {
        ...item.data,
        startPoint: item.data?.startPoint && { x: item.data.startPoint.x + dx, y: item.data.startPoint.y + dy },
        endPoint: item.data?.endPoint && { x: item.data.endPoint.x + dx, y: item.data.endPoint.y + dy }
      }
    } : {})
  }));
}
