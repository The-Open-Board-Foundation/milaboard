import { createId } from '../id';
import { canBeColumnCard, ITEM_TYPES, supportsAttachedComments } from './itemTypes';
import { SECTION_CANVAS, SECTION_UNSORTED, selectSectionItems } from './itemSections';

export const keepRenderableArrows = (items: any) => {
  const itemIds = new Set<any>(items.flatMap((item: any) => [item.id, ...(item.type === ITEM_TYPES.COLUMN ? (item.data?.cards || []).map((card: any) => card.id) : [])]));
  return items.filter((item: any) => {
    if (item.type !== ITEM_TYPES.ARROW) return true;
    const hasStart = item.data.startId ? itemIds.has(item.data.startId) : Boolean(item.data.startPoint);
    const hasEnd = item.data.endId ? itemIds.has(item.data.endId) : Boolean(item.data.endPoint);
    return hasStart && hasEnd;
  });
};

export const keepSectionRenderableArrows = (items: any) => {
  const renderableIds = new Set<any>([
    ...keepRenderableArrows(selectSectionItems(items, SECTION_CANVAS)).map((item: any) => item.id),
    ...keepRenderableArrows(selectSectionItems(items, SECTION_UNSORTED)).map((item: any) => item.id)
  ]);
  return items.filter((item: any) => item.type !== ITEM_TYPES.ARROW || renderableIds.has(item.id));
};

export const removeItems = (items: any, ids: any) => {
  const removedIds = ids instanceof Set ? ids : new Set<any>(ids);
  return keepRenderableArrows(items.filter((item: any) => !removedIds.has(item.id)));
};

const cloneNestedEntity = (entity: any, boardIdMap: any, itemIdMap = new Map<any, any>()) => {
  if (!entity || typeof entity !== 'object') return entity;
  const id = entity.id ? createId() : entity.id;
  if (entity.id) itemIdMap.set(entity.id, id);
  if (entity.id && entity.type === ITEM_TYPES.BOARD) boardIdMap.set(entity.id, id);
  const copy = structuredClone(entity);
  if (entity.id) copy.id = id;
  if (copy.type === ITEM_TYPES.NOTE && copy.data) delete copy.data.syncedNote;
  if (Array.isArray(entity.data?.cards)) {
    copy.data.cards = entity.data.cards.map((card: any) => cloneNestedEntity(card, boardIdMap, itemIdMap));
  }
  if (Array.isArray(entity.data?.attachedComments)) {
    copy.data.attachedComments = entity.data.attachedComments.map((thread: any) => cloneNestedEntity(thread, boardIdMap, itemIdMap));
  }
  if (Array.isArray(entity.data?.tasks)) {
    copy.data.tasks = entity.data.tasks.map((task: any) => cloneNestedEntity(task, boardIdMap, itemIdMap));
    for (const task of copy.data.tasks) if (task && typeof task === 'object') delete task.assigneeIds;
    if (Array.isArray(copy.data.attachedComments)) {
      const taskIds = new Map<any, any>(entity.data.tasks.map((task: any, index: any) => [task.id, copy.data.tasks[index]?.id]));
      copy.data.attachedComments = copy.data.attachedComments.map((thread: any) => thread.taskId
        ? { ...thread, taskId: taskIds.get(thread.taskId) || thread.taskId } : thread);
    }
  }
  if (Array.isArray(entity.cards)) {
    copy.cards = entity.cards.map((card: any) => cloneNestedEntity(card, boardIdMap, itemIdMap));
  }
  if (Array.isArray(entity.tasks)) {
    copy.tasks = entity.tasks.map((task: any) => cloneNestedEntity(task, boardIdMap, itemIdMap));
  }
  return copy;
};

const remapClonedShortcuts = (entity: any, boardIdMap: any) => {
  if (!entity || typeof entity !== 'object') return;
  if (entity.type === ITEM_TYPES.SHORTCUT && boardIdMap.has(entity.data?.targetBoardId)) {
    entity.data.targetBoardId = boardIdMap.get(entity.data.targetBoardId);
  }
  for (const child of [...(entity.data?.cards || []), ...(entity.cards || [])]) remapClonedShortcuts(child, boardIdMap);
};

export const cloneBoardItems = (items: any, offset = 0) => {
  const itemIdMap = new Map<any, any>();
  const boardIdMap = new Map<any, any>();
  const clones = items.map((item: any) => {
    const clone = cloneNestedEntity(item, boardIdMap, itemIdMap);
    return { ...clone, x: typeof item.x === 'number' ? item.x + offset : item.x, y: typeof item.y === 'number' ? item.y + offset : item.y,
      data: { ...clone.data, createdAt: Date.now() } };
  });
  clones.forEach((item: any) => remapClonedShortcuts(item, boardIdMap));
  return clones.map((item: any) => item.type === ITEM_TYPES.ARROW ? {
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

export const cloneColumnCard = (card: any) => {
  const boardIdMap = new Map<any, any>();
  const clone = cloneNestedEntity(card, boardIdMap);
  remapClonedShortcuts(clone, boardIdMap);
  return clone;
};

export const duplicateItems = (items: any, ids: any, offset = 24) => {
  const selectedIds = ids instanceof Set ? ids : new Set<any>(ids);
  return cloneBoardItems(items.filter((item: any) => selectedIds.has(item.id)), offset);
};

export const moveSelectionToColumn = (items: any, ids: any, columnId: any) => {
  const selectedIds = ids instanceof Set ? ids : new Set<any>(ids);
  const destination = items.find((item: any) => item.id === columnId && item.type === ITEM_TYPES.COLUMN);
  if (!destination) return items;
  const cards = items.filter((item: any) => selectedIds.has(item.id) && canBeColumnCard(item));
  if (!cards.length) return items;
  const movedIds = new Set<any>(cards.map((item: any) => item.id));
  const nestedCards = cards.map((item: any) => {
    const copy = { ...item };
    delete copy.x;
    delete copy.y;
    delete copy.section;
    return copy;
  });
  return keepRenderableArrows(items
    .filter((item: any) => !movedIds.has(item.id))
    .map((item: any) => item.id === columnId
      ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), ...nestedCards] } }
      : item));
};

export const groupItemsIntoColumn = (items: any, ids: any, column: any) => {
  if (!column || column.type !== ITEM_TYPES.COLUMN || items.some((item: any) => item.id === column.id)) return items;
  const selectedIds = ids instanceof Set ? ids : new Set<any>(ids);
  const cards = items
    .filter((item: any) => selectedIds.has(item.id) && canBeColumnCard(item))
    .sort((a: any, b: any) => (a.y - b.y) || (a.x - b.x))
    .map((item: any) => {
      const card = { ...item };
      delete card.x;
      delete card.y;
      delete card.section;
      return card;
    });
  if (!cards.length) return items;
  const movedIds = new Set<any>(cards.map((card: any) => card.id));
  return keepRenderableArrows([
    ...items.filter((item: any) => !movedIds.has(item.id)),
    { ...column, data: { ...column.data, cards: [...(column.data.cards || []), ...cards] } }
  ]);
};

export const buildItemIndex = (items: any) => new Map<any, any>(items.map((item: any) => [item.id, item]));

/**
 * Walk known board item children without treating arbitrary nested data as items.
 * Attached comment threads are entities, but are not board placements.
 */
export function* walkBoardItemTree(items: any): any {
  const seen = new WeakSet();
  const visit = function* (item: any, rootItem: any, parentItem: any, path: any, containerId: any, kind: any): any {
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
