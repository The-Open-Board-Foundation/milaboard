import { createId } from '../id.js';
import { canBeColumnCard, ITEM_TYPES, supportsAttachedComments } from './itemTypes.js';
import { SECTION_CANVAS, SECTION_UNSORTED, selectSectionItems } from './itemSections.js';

export const keepRenderableArrows = (items) => {
  const itemIds = new Set(items.flatMap(item => [item.id, ...(item.type === ITEM_TYPES.COLUMN ? (item.data?.cards || []).map(card => card.id) : [])]));
  return items.filter((item) => {
    if (item.type !== ITEM_TYPES.ARROW) return true;
    const hasStart = item.data.startId ? itemIds.has(item.data.startId) : Boolean(item.data.startPoint);
    const hasEnd = item.data.endId ? itemIds.has(item.data.endId) : Boolean(item.data.endPoint);
    return hasStart && hasEnd;
  });
};

export const keepSectionRenderableArrows = (items) => {
  const renderableIds = new Set([
    ...keepRenderableArrows(selectSectionItems(items, SECTION_CANVAS)).map(item => item.id),
    ...keepRenderableArrows(selectSectionItems(items, SECTION_UNSORTED)).map(item => item.id)
  ]);
  return items.filter(item => item.type !== ITEM_TYPES.ARROW || renderableIds.has(item.id));
};

export const removeItems = (items, ids) => {
  const removedIds = ids instanceof Set ? ids : new Set(ids);
  return keepRenderableArrows(items.filter((item) => !removedIds.has(item.id)));
};

const cloneNestedEntity = (entity, boardIdMap, itemIdMap = new Map()) => {
  if (!entity || typeof entity !== 'object') return entity;
  const id = entity.id ? createId() : entity.id;
  if (entity.id) itemIdMap.set(entity.id, id);
  if (entity.id && entity.type === ITEM_TYPES.BOARD) boardIdMap.set(entity.id, id);
  const copy = structuredClone(entity);
  if (entity.id) copy.id = id;
  if (copy.type === ITEM_TYPES.NOTE && copy.data) delete copy.data.syncedNote;
  if (Array.isArray(entity.data?.cards)) {
    copy.data.cards = entity.data.cards.map(card => cloneNestedEntity(card, boardIdMap, itemIdMap));
  }
  if (Array.isArray(entity.data?.attachedComments)) {
    copy.data.attachedComments = entity.data.attachedComments.map(thread => cloneNestedEntity(thread, boardIdMap, itemIdMap));
  }
  if (Array.isArray(entity.data?.tasks)) {
    copy.data.tasks = entity.data.tasks.map(task => cloneNestedEntity(task, boardIdMap, itemIdMap));
    for (const task of copy.data.tasks) if (task && typeof task === 'object') delete task.assigneeIds;
    if (Array.isArray(copy.data.attachedComments)) {
      const taskIds = new Map(entity.data.tasks.map((task, index) => [task.id, copy.data.tasks[index]?.id]));
      copy.data.attachedComments = copy.data.attachedComments.map(thread => thread.taskId
        ? { ...thread, taskId: taskIds.get(thread.taskId) || thread.taskId } : thread);
    }
  }
  if (Array.isArray(entity.cards)) {
    copy.cards = entity.cards.map(card => cloneNestedEntity(card, boardIdMap, itemIdMap));
  }
  if (Array.isArray(entity.tasks)) {
    copy.tasks = entity.tasks.map(task => cloneNestedEntity(task, boardIdMap, itemIdMap));
  }
  return copy;
};

const remapClonedShortcuts = (entity, boardIdMap) => {
  if (!entity || typeof entity !== 'object') return;
  if (entity.type === ITEM_TYPES.SHORTCUT && boardIdMap.has(entity.data?.targetBoardId)) {
    entity.data.targetBoardId = boardIdMap.get(entity.data.targetBoardId);
  }
  for (const child of [...(entity.data?.cards || []), ...(entity.cards || [])]) remapClonedShortcuts(child, boardIdMap);
};

export const cloneBoardItems = (items, offset = 0) => {
  const itemIdMap = new Map();
  const boardIdMap = new Map();
  const clones = items.map(item => {
    const clone = cloneNestedEntity(item, boardIdMap, itemIdMap);
    return { ...clone, x: typeof item.x === 'number' ? item.x + offset : item.x, y: typeof item.y === 'number' ? item.y + offset : item.y,
      data: { ...clone.data, createdAt: Date.now() } };
  });
  clones.forEach(item => remapClonedShortcuts(item, boardIdMap));
  return clones.map(item => item.type === ITEM_TYPES.ARROW ? {
    ...item,
    data: {
      ...item.data,
      startId: itemIdMap.get(item.data.startId) || item.data.startId,
      endId: itemIdMap.get(item.data.endId) || item.data.endId,
      startPoint: item.data.startPoint && { x: item.data.startPoint.x + offset, y: item.data.startPoint.y + offset },
      endPoint: item.data.endPoint && { x: item.data.endPoint.x + offset, y: item.data.endPoint.y + offset }
    }
  } : item);
};

export const cloneColumnCard = (card) => {
  const boardIdMap = new Map();
  const clone = cloneNestedEntity(card, boardIdMap);
  remapClonedShortcuts(clone, boardIdMap);
  return clone;
};

export const duplicateItems = (items, ids, offset = 24) => {
  const selectedIds = ids instanceof Set ? ids : new Set(ids);
  return cloneBoardItems(items.filter((item) => selectedIds.has(item.id)), offset);
};

export const moveSelectionToColumn = (items, ids, columnId) => {
  const selectedIds = ids instanceof Set ? ids : new Set(ids);
  const destination = items.find(item => item.id === columnId && item.type === ITEM_TYPES.COLUMN);
  if (!destination) return items;
  const cards = items.filter((item) => selectedIds.has(item.id) && canBeColumnCard(item));
  if (!cards.length) return items;
  const movedIds = new Set(cards.map((item) => item.id));
  const nestedCards = cards.map((item) => {
    const copy = { ...item };
    delete copy.x;
    delete copy.y;
    delete copy.section;
    return copy;
  });
  return keepRenderableArrows(items
    .filter((item) => !movedIds.has(item.id))
    .map((item) => item.id === columnId
      ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), ...nestedCards] } }
      : item));
};

export const groupItemsIntoColumn = (items, ids, column) => {
  if (!column || column.type !== ITEM_TYPES.COLUMN || items.some(item => item.id === column.id)) return items;
  const selectedIds = ids instanceof Set ? ids : new Set(ids);
  const cards = items
    .filter(item => selectedIds.has(item.id) && canBeColumnCard(item))
    .sort((a, b) => (a.y - b.y) || (a.x - b.x))
    .map(item => {
      const card = { ...item };
      delete card.x;
      delete card.y;
      delete card.section;
      return card;
    });
  if (!cards.length) return items;
  const movedIds = new Set(cards.map(card => card.id));
  return keepRenderableArrows([
    ...items.filter(item => !movedIds.has(item.id)),
    { ...column, data: { ...column.data, cards: [...(column.data.cards || []), ...cards] } }
  ]);
};

export const buildItemIndex = (items) => new Map(items.map((item) => [item.id, item]));

/**
 * Walk known board item children without treating arbitrary nested data as items.
 * Attached comment threads are entities, but are not board placements.
 */
export function* walkBoardItemTree(items) {
  const seen = new WeakSet();
  const visit = function* (item, rootItem, parentItem, path, containerId, kind) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || seen.has(item)) return;
    seen.add(item);
    const nextPath = item.id ? [...path, item.id] : path;
    yield { item, rootItem, parentItem, path: nextPath, containerId, kind };

    if (kind === 'item' && item.type === ITEM_TYPES.COLUMN && Array.isArray(item.data?.cards)) {
      for (const card of item.data.cards) {
        yield* visit(card, rootItem, item, nextPath, item.id, 'column-card');
      }
    }
    if (kind !== 'attached-comment' && supportsAttachedComments(item) && Array.isArray(item.data?.attachedComments)) {
      for (const thread of item.data.attachedComments) {
        yield* visit(thread, rootItem || item, item, nextPath, containerId, 'attached-comment');
      }
    }
  };

  for (const item of Array.isArray(items) ? items : []) {
    yield* visit(item, item, null, [], null, 'item');
  }
}
