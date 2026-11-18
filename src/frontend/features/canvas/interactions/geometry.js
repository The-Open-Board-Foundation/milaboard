import { getItemDimensions } from '../../../../shared/domain/itemGeometry.js';

export const clientToWorld = ({ clientX, clientY }, rect, transform) => ({
  x: (clientX - rect.left - transform.x) / transform.scale,
  y: (clientY - rect.top - transform.y) / transform.scale
});

export const getItemSize = (item, gridSize, resolveDimensions = getItemDimensions) => {
  const { width, height } = resolveDimensions(item, gridSize * 5);
  return { w: width, h: height };
};

export const findTopItemAt = (items, worldX, worldY, gridSize, predicate = (item) => { void item; return true; }, resolveDimensions = getItemDimensions) => {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (!predicate(item)) continue;
    const { w, h } = getItemSize(item, gridSize, resolveDimensions);
    if (worldX >= item.x && worldX <= item.x + w && worldY >= item.y && worldY <= item.y + h) return item;
  }
  return undefined;
};

export const getVerticalInsertionIndex = (elements, clientY) => {
  const rows = [...(elements || [])]
    .map(element => ({ element, rect: element.getBoundingClientRect() }))
    .filter(({ rect }) => Number.isFinite(rect.top) && Number.isFinite(rect.height))
    .sort((a, b) => a.rect.top - b.rect.top);
  const beforeIndex = rows.findIndex(({ rect }) => clientY < rect.top + rect.height / 2);
  return beforeIndex < 0 ? rows.length : beforeIndex;
};
