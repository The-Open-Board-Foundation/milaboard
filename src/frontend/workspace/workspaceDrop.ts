import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections';
import { keepSectionRenderableArrows } from '../../shared/domain/boardItems';
import { COLOR_SWATCH_DRAG_MIME } from '../../shared/domain/clipboardTypes';

export function readToolbarDragData(event: DragEvent) {
  try {
    const serialized = event.dataTransfer?.getData(COLOR_SWATCH_DRAG_MIME);
    return serialized ? JSON.parse(serialized) : null;
  } catch {
    return null;
  }
};

export const findWorkspaceItem = (items: any, id: any) => {
  for (const item of items || []) {
    if (item?.id === id) return item;
    if (item?.type === 'column') {
      const nested = item.data?.cards?.find((card: any) => card?.id === id);
      if (nested) return nested;
    }
  }
  return null;
};

export const captureDropSourceScope = (state: any) => ({
  actorIdentity: state?.actorIdentity,
  boardKey: state?.boardKey,
  stableBoardId: state?.stableBoardId
});

export const isDropSourceScopeCurrent = (state: any, scope: any) => Boolean(state
  && state.actorIdentity === scope.actorIdentity
  && state.boardKey === scope.boardKey
  && state.stableBoardId === scope.stableBoardId
  && state.boardLoaded && state.loadedBoardKey === state.boardKey
  && !state.isReadOnly);

function isSameUnsortedOrder(prev: any[], orderedMoved: any[], remainingUnsortedIds: any[], beforeId: any) {
  const remainingBeforeIndex = beforeId == null
    ? -1
    : remainingUnsortedIds.indexOf(beforeId);
  const unsortedInsertIndex = remainingBeforeIndex >= 0 ? remainingBeforeIndex : remainingUnsortedIds.length;
  const nextUnsortedIds = [
    ...remainingUnsortedIds.slice(0, unsortedInsertIndex),
    ...orderedMoved.map((item: any) => item.id),
    ...remainingUnsortedIds.slice(unsortedInsertIndex)
  ];
  const currentUnsortedIds = prev.filter((item: any) => itemSection(item) === SECTION_UNSORTED).map((item: any) => item.id);
  return nextUnsortedIds.length === currentUnsortedIds.length
    && nextUnsortedIds.every((id, index) => id === currentUnsortedIds[index]);
}

export function insertUnsortedItems(prev: any[], liveMoved: any[], movedIds: Set<any>, beforeId: any) {
  if (beforeId !== null
      && !prev.some((item: any) => item.id === beforeId && itemSection(item) === SECTION_UNSORTED && !movedIds.has(item.id))) return prev;
  const orderedMoved = liveMoved.map((item: any) => itemSection(item) === SECTION_UNSORTED
    ? item
    : { ...item, section: SECTION_UNSORTED });
  const remaining = prev.filter((item: any) => !movedIds.has(item.id));
  const beforeIndex = beforeId == null
    ? -1
    : remaining.findIndex((item: any) => item.id === beforeId && itemSection(item) === SECTION_UNSORTED);
  const unsortedIndexes: any[] = [];
  const remainingUnsortedIds: any[] = [];
  remaining.forEach((item: any, index: any) => {
    if (itemSection(item) === SECTION_UNSORTED) {
      unsortedIndexes.push(index);
      remainingUnsortedIds.push(item.id);
    }
  });
  if (liveMoved.every((item: any) => itemSection(item) === SECTION_UNSORTED)
      && isSameUnsortedOrder(prev, orderedMoved, remainingUnsortedIds, beforeId)) return prev;
  const insertAt = beforeIndex >= 0
    ? beforeIndex
    : unsortedIndexes.length ? unsortedIndexes[unsortedIndexes.length - 1] + 1 : 0;
  const next = [...remaining.slice(0, insertAt), ...orderedMoved, ...remaining.slice(insertAt)];
  if (next.every((item, index) => item === prev[index])) return prev;
  return liveMoved.some((item: any) => itemSection(item) === SECTION_CANVAS)
    ? keepSectionRenderableArrows(next)
    : next;
}
