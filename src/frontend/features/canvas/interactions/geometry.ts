import { getItemDimensions } from '../../../../shared/domain/itemGeometry';

export const clientToWorld = ({ clientX, clientY }: any, rect: any, transform: any) => ({
  x: (clientX - rect.left - transform.x) / transform.scale,
  y: (clientY - rect.top - transform.y) / transform.scale
});

/** Copy the pointer fields a delayed touch pickup needs, with no-op event methods. */
export const pointerEventSnapshot = (e: any, extra: Record<string, unknown> = {}) => ({
  button: e.button,
  clientX: e.clientX,
  clientY: e.clientY,
  pointerId: e.pointerId,
  pointerType: e.pointerType,
  target: e.target,
  ...extra,
  preventDefault() {},
  stopPropagation() {}
});

export const getItemSize = (item: any, gridSize: any, resolveDimensions = getItemDimensions) => {
  const { width, height } = resolveDimensions(item, gridSize * 5);
  return { w: width, h: height };
};

export const findTopItemAt = (items: any, worldX: any, worldY: any, gridSize: any, predicate = (item: any) => { void item; return true; }, resolveDimensions = getItemDimensions) => {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (!predicate(item)) continue;
    const { w, h } = getItemSize(item, gridSize, resolveDimensions);
    if (worldX >= item.x && worldX <= item.x + w && worldY >= item.y && worldY <= item.y + h) return item;
  }
  return undefined;
};

function getVerticalInsertionIndex(rows: readonly Element[], clientY: number) {
  // Both drop lists render their rows in vertical DOM order.
  for (const [index, row] of rows.entries()) {
    const { top, height } = row.getBoundingClientRect();
    if (clientY < top + height / 2) return index;
  }
  return rows.length;
}

export function getTodoDropSlot(board: HTMLElement | null, todoId: string, clientY: number) {
  const list = board?.querySelector(`[data-todo-drop-list="${CSS.escape(todoId)}"]`);
  const rows = [...(list?.querySelectorAll(':scope > [data-todo-task-id]') ?? [])];
  const slot = getVerticalInsertionIndex(rows, clientY);
  const index = rows.slice(0, slot).filter(row => !row.hasAttribute('data-todo-task-ghost')).length;
  return { index, beforeRow: rows[slot], afterRow: slot === rows.length ? rows.at(-1) : undefined };
}

export const COLLAPSED_COLUMN_DROP_SLOT = { index: 0, prepend: true, beforeCardId: null, afterCardId: null };

export function getColumnDropSlot(board: HTMLElement | null, columnId: string, clientY: number, excludedIds?: ReadonlySet<string>) {
  const id = CSS.escape(columnId);
  const list = board?.querySelector(`#column-cards-${id}`) ?? null;
  if (!list && board?.querySelector(`[data-column-render-id="${id}"][data-column-collapsed="true"]`)) {
    return COLLAPSED_COLUMN_DROP_SLOT;
  }
  return getColumnListDropSlot(list, clientY, excludedIds);
}

export function getColumnListDropSlot(list: Element | null, clientY: number, excludedIds?: ReadonlySet<string>) {
  const rows = list
    ? [...list.querySelectorAll(':scope > [data-column-card-id]')]
      .filter(row => !excludedIds?.has(row.getAttribute('data-column-card-id') || ''))
    : [];
  const index = getVerticalInsertionIndex(rows, clientY);
  return {
    index,
    prepend: false,
    beforeCardId: rows[index]?.getAttribute('data-column-card-id'),
    afterCardId: index === rows.length ? rows.at(-1)?.getAttribute('data-column-card-id') : null
  };
}

export type ColumnDropSlot = ReturnType<typeof getColumnDropSlot>;

export function insertAtColumnDropSlot<T extends { id: string }>(cards: T[], inserted: T[], slot?: ColumnDropSlot) {
  if (slot?.prepend) return [...inserted, ...cards];
  const beforeIndex = slot?.beforeCardId ? cards.findIndex(card => card.id === slot.beforeCardId) : -1;
  const afterIndex = slot?.afterCardId ? cards.findIndex(card => card.id === slot.afterCardId) : -1;
  const index = beforeIndex >= 0 ? beforeIndex : afterIndex >= 0 ? afterIndex + 1 : cards.length;
  return [...cards.slice(0, index), ...inserted, ...cards.slice(index)];
}
