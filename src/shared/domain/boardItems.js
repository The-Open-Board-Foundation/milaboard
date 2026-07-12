import { createId } from '../id.js';
import { canBeColumnCard, ITEM_TYPES } from './itemTypes.js';

export const createBoardItem = (type, { id = createId(), x = 0, y = 0, data = {} } = {}) => ({
  id,
  type,
  x,
  y,
  data
});

export const keepRenderableArrows = (items) => {
  const itemIds = new Set(items.map((item) => item.id));
  return items.filter((item) => {
    if (item.type !== ITEM_TYPES.ARROW) return true;
    const hasStart = item.data.startId ? itemIds.has(item.data.startId) : Boolean(item.data.startPoint);
    const hasEnd = item.data.endId ? itemIds.has(item.data.endId) : Boolean(item.data.endPoint);
    return hasStart && hasEnd;
  });
};

export const removeItems = (items, ids) => {
  const removedIds = ids instanceof Set ? ids : new Set(ids);
  return keepRenderableArrows(items.filter((item) => !removedIds.has(item.id)));
};

export const duplicateItems = (items, ids, offset = 24) => {
  const selectedIds = ids instanceof Set ? ids : new Set(ids);
  return items.filter((item) => selectedIds.has(item.id)).map((item) => ({
    ...item,
    id: createId(),
    x: item.x + offset,
    y: item.y + offset,
    data: { ...item.data, createdAt: Date.now() }
  }));
};

export const moveSelectionToColumn = (items, ids, columnId) => {
  const selectedIds = ids instanceof Set ? ids : new Set(ids);
  const cards = items.filter((item) => selectedIds.has(item.id) && canBeColumnCard(item));
  if (!cards.length) return items;
  const movedIds = new Set(cards.map((item) => item.id));
  const nestedCards = cards.map(({ x, y, ...item }) => item);
  return keepRenderableArrows(items
    .filter((item) => !movedIds.has(item.id))
    .map((item) => item.id === columnId
      ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), ...nestedCards] } }
      : item));
};

export const buildItemIndex = (items) => new Map(items.map((item) => [item.id, item]));
