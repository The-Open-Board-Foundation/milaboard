import { createId } from '../id';
import { canBeColumnCard, ITEM_TYPES, supportsAttachedComments } from './itemTypes';
import { SECTION_CANVAS, SECTION_UNSORTED, selectSectionItems } from './itemSections';

type Entity = {id: string; type: string; x?: number; y?: number; section?: string; taskId?: string; assigneeIds?: unknown; cards?: Entity[]; tasks?: Entity[]; data: EntityData};
type EntityData = {cards?: Entity[]; attachedComments?: Entity[]; tasks?: Entity[]; syncedNote?: unknown; targetBoardId?: string; startId?: string; endId?: string; startPoint?: {x: number; y: number}; endPoint?: {x: number; y: number}; [key: string]: unknown};
type WalkEntry = {item: Entity; rootItem: Entity; parentItem: Entity | null; path: string[]; containerId: string | null; kind: string};

export const keepRenderableArrows = (items: Entity[]) => {
  const itemIds = new Set<string>(items.flatMap((item: Entity) => [item.id, ...(item.type === ITEM_TYPES.COLUMN ? (item.data?.cards || []).map((card: Entity) => card.id) : [])]));
  return items.filter((item: Entity) => {
    if (item.type !== ITEM_TYPES.ARROW) return true;
    const hasStart = item.data.startId ? itemIds.has(item.data.startId) : Boolean(item.data.startPoint);
    const hasEnd = item.data.endId ? itemIds.has(item.data.endId) : Boolean(item.data.endPoint);
    return hasStart && hasEnd;
  });
};

export const keepSectionRenderableArrows = (items: Entity[]) => {
  if (!items.some(item => item.type === ITEM_TYPES.ARROW)) return items;
  const renderableIds = new Set<string>([
    ...keepRenderableArrows(selectSectionItems(items, SECTION_CANVAS)).map((item: Entity) => item.id),
    ...keepRenderableArrows(selectSectionItems(items, SECTION_UNSORTED)).map((item: Entity) => item.id)
  ]);
  return items.filter((item: Entity) => item.type !== ITEM_TYPES.ARROW || renderableIds.has(item.id));
};

export const removeItems = (items: Entity[], ids: Iterable<string>) => {
  const removedIds = ids instanceof Set ? ids : new Set<string>(ids);
  return keepRenderableArrows(items.filter((item: Entity) => !removedIds.has(item.id)));
};

const cloneTaskData = (entity: Entity, copy: Entity, boardIdMap: Map<string, string>, itemIdMap: Map<string, string>) => {
  if (Array.isArray(entity.data?.tasks)) {
    copy.data.tasks = entity.data.tasks.map((task: Entity) => cloneNestedEntity(task, boardIdMap, itemIdMap));
    for (const task of copy.data.tasks) if (task && typeof task === 'object') delete task.assigneeIds;
    if (Array.isArray(copy.data.attachedComments)) {
      const taskIds = new Map<string, string>(entity.data.tasks.map((task: Entity, index: number) => [task.id, copy.data.tasks![index]?.id]));
      copy.data.attachedComments = copy.data.attachedComments.map((thread: Entity) => thread.taskId
        ? { ...thread, taskId: taskIds.get(thread.taskId) || thread.taskId } : thread);
    }
  }
};

const cloneNestedEntity = (entity: Entity, boardIdMap: Map<string, string>, itemIdMap = new Map<string, string>()) => {
  if (!entity || typeof entity !== 'object') return entity;
  const id = entity.id ? createId() : entity.id;
  if (entity.id) itemIdMap.set(entity.id, id);
  if (entity.id && entity.type === ITEM_TYPES.BOARD) boardIdMap.set(entity.id, id);
  const copy = structuredClone(entity);
  if (entity.id) copy.id = id;
  if (copy.type === ITEM_TYPES.NOTE && copy.data) delete copy.data.syncedNote;
  if (Array.isArray(entity.data?.cards)) {
    copy.data.cards = entity.data.cards.map((card: Entity) => cloneNestedEntity(card, boardIdMap, itemIdMap));
  }
  if (Array.isArray(entity.data?.attachedComments)) {
    copy.data.attachedComments = entity.data.attachedComments.map((thread: Entity) => cloneNestedEntity(thread, boardIdMap, itemIdMap));
  }
  cloneTaskData(entity, copy, boardIdMap, itemIdMap);
  if (Array.isArray(entity.cards)) {
    copy.cards = entity.cards.map((card: Entity) => cloneNestedEntity(card, boardIdMap, itemIdMap));
  }
  if (Array.isArray(entity.tasks)) {
    copy.tasks = entity.tasks.map((task: Entity) => cloneNestedEntity(task, boardIdMap, itemIdMap));
  }
  return copy;
};

const remapClonedShortcuts = (entity: Entity, boardIdMap: Map<string, string>) => {
  if (!entity || typeof entity !== 'object') return;
  if (entity.type === ITEM_TYPES.SHORTCUT && boardIdMap.has(entity.data?.targetBoardId ?? '')) {
    entity.data.targetBoardId = boardIdMap.get(entity.data.targetBoardId ?? '');
  }
  for (const child of [...(entity.data?.cards || []), ...(entity.cards || [])]) remapClonedShortcuts(child, boardIdMap);
};

export const cloneBoardItems = (items: Entity[], offset = 0) => {
  const itemIdMap = new Map<string, string>();
  const boardIdMap = new Map<string, string>();
  const clones = items.map((item: Entity) => {
    const clone = cloneNestedEntity(item, boardIdMap, itemIdMap);
    return { ...clone, x: typeof item.x === 'number' ? item.x + offset : item.x, y: typeof item.y === 'number' ? item.y + offset : item.y,
      data: { ...clone.data, createdAt: Date.now() } };
  });
  clones.forEach((item: Entity) => remapClonedShortcuts(item, boardIdMap));
  return clones.map((item: Entity) => item.type === ITEM_TYPES.ARROW ? {
    ...item,
    data: {
      ...item.data,
      startId: itemIdMap.get(item.data.startId ?? '') || item.data.startId,
      endId: itemIdMap.get(item.data.endId ?? '') || item.data.endId,
      startPoint: item.data.startPoint && { x: item.data.startPoint.x + offset, y: item.data.startPoint.y + offset },
      endPoint: item.data.endPoint && { x: item.data.endPoint.x + offset, y: item.data.endPoint.y + offset }
    }
  } : item);
};

export const cloneColumnCard = (card: Entity) => {
  const boardIdMap = new Map<string, string>();
  const clone = cloneNestedEntity(card, boardIdMap);
  remapClonedShortcuts(clone, boardIdMap);
  return clone;
};

export const duplicateItems = (items: Entity[], ids: Iterable<string>, offset = 24) => {
  const selectedIds = ids instanceof Set ? ids : new Set<string>(ids);
  return cloneBoardItems(items.filter((item: Entity) => selectedIds.has(item.id)), offset);
};

export const moveSelectionToColumn = (items: Entity[], ids: Iterable<string>, columnId: string) => {
  const selectedIds = ids instanceof Set ? ids : new Set<string>(ids);
  const destination = items.find((item: Entity) => item.id === columnId && item.type === ITEM_TYPES.COLUMN);
  if (!destination) return items;
  const cards = items.filter((item: Entity) => selectedIds.has(item.id) && canBeColumnCard(item));
  if (!cards.length) return items;
  const movedIds = new Set<string>(cards.map((item: Entity) => item.id));
  const nestedCards = cards.map((item: Entity) => {
    const copy = { ...item };
    delete copy.x;
    delete copy.y;
    delete copy.section;
    return copy;
  });
  return keepRenderableArrows(items
    .filter((item: Entity) => !movedIds.has(item.id))
    .map((item: Entity) => item.id === columnId
      ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), ...nestedCards] } }
      : item));
};

export const groupItemsIntoColumn = (items: Entity[], ids: Iterable<string>, column: Entity) => {
  if (!column || column.type !== ITEM_TYPES.COLUMN || items.some((item: Entity) => item.id === column.id)) return items;
  const selectedIds = ids instanceof Set ? ids : new Set<string>(ids);
  const cards = items
    .filter((item: Entity) => selectedIds.has(item.id) && canBeColumnCard(item))
    .sort((a: Entity, b: Entity) => (a.y! - b.y!) || (a.x! - b.x!))
    .map((item: Entity) => {
      const card = { ...item };
      delete card.x;
      delete card.y;
      delete card.section;
      return card;
    });
  if (!cards.length) return items;
  const movedIds = new Set<string>(cards.map((card: Entity) => card.id));
  return keepRenderableArrows([
    ...items.filter((item: Entity) => !movedIds.has(item.id)),
    { ...column, data: { ...column.data, cards: [...(column.data.cards || []), ...cards] } }
  ]);
};

export const buildItemIndex = (items: Entity[]) => new Map<string, Entity>(items.map((item: Entity) => [item.id, item]));

/**
 * Walk known board item children without treating arbitrary nested data as items.
 * Attached comment threads are entities, but are not board placements.
 */
export function* walkBoardItemTree(items: Entity[]): Generator<WalkEntry> {
  const seen = new WeakSet();
  const visit = function* (item: Entity, rootItem: Entity, parentItem: Entity | null, path: string[], containerId: string | null, kind: string): Generator<WalkEntry> {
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
