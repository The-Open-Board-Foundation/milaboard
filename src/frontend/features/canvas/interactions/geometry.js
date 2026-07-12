export const clientToWorld = ({ clientX, clientY }, rect, transform) => ({
  x: (clientX - rect.left - transform.x) / transform.scale,
  y: (clientY - rect.top - transform.y) / transform.scale
});

export const getItemSize = (item, gridSize) => ({
  w: item.data.width || gridSize * 5,
  h: item.data.height || gridSize * 5
});

export const findTopItemAt = (items, worldX, worldY, gridSize, predicate = (_item) => true) => {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (!predicate(item)) continue;
    const { w, h } = getItemSize(item, gridSize);
    if (worldX >= item.x && worldX <= item.x + w && worldY >= item.y && worldY <= item.y + h) return item;
  }
  return undefined;
};
