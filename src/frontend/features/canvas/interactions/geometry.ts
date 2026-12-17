import { COLUMN_CARD_GAP, getItemDimensions } from '../../../../shared/domain/itemGeometry';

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

export interface InteractionBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const CELL_SIZE = 512;
const MAX_QUERY_CELLS = 64;

function getCellRange({ minX, minY, maxX, maxY }: InteractionBounds) {
  return [minX, minY, maxX, maxY].map(value => Math.floor(value / CELL_SIZE));
}

export function buildInteractionBoundsIndex<T extends { x: number; y: number }>(
  items: readonly T[], measure: (item: T) => { w: number; h: number }
) {
  const cells = new Map<string, number[]>();
  const largeItems: number[] = [];
  const bounds = items.map((item, index) => {
    const { w, h } = measure(item);
    const rect = { minX: item.x, minY: item.y, maxX: item.x + w, maxY: item.y + h };
    const [left, top, right, bottom] = getCellRange(rect);
    if (!Number.isSafeInteger((right - left + 1) * (bottom - top + 1))
        || (right - left + 1) * (bottom - top + 1) > MAX_QUERY_CELLS
        || ![left, top, right, bottom].every(Number.isSafeInteger)) {
      largeItems.push(index);
      return rect;
    }
    for (let x = left; x <= right; x++) {
      for (let y = top; y <= bottom; y++) {
        const key = `${x}:${y}`;
        const cell = cells.get(key);
        if (cell) cell.push(index);
        else cells.set(key, [index]);
      }
    }
    return rect;
  });

  const intersects = (index: number, rect: InteractionBounds) => {
    const item = bounds[index];
    return !(item.minX > rect.maxX || item.maxX < rect.minX
      || item.minY > rect.maxY || item.maxY < rect.minY);
  };

  return {
    query(rect: InteractionBounds) {
      const [left, top, right, bottom] = getCellRange(rect);
      const area = (right - left + 1) * (bottom - top + 1);
      if (!Number.isSafeInteger(area) || area > MAX_QUERY_CELLS
          || ![left, top, right, bottom].every(Number.isSafeInteger)) {
        return items.filter((_, index) => intersects(index, rect));
      }
      const hits = new Set(largeItems.filter(index => intersects(index, rect)));
      for (let x = left; x <= right; x++) {
        for (let y = top; y <= bottom; y++) {
          for (const index of cells.get(`${x}:${y}`) ?? []) {
            if (intersects(index, rect)) hits.add(index);
          }
        }
      }
      // Preserve board order for the selection and topmost hit.
      return [...hits].sort((a, b) => a - b).map(index => items[index]);
    }
  };
}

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
  let index = 0;
  for (const row of rows) {
    const { top, height } = row.getBoundingClientRect();
    const scale = row instanceof HTMLElement && row.offsetHeight ? height / row.offsetHeight : 1;
    if (clientY <= top + (height + COLUMN_CARD_GAP * scale) / 2) break;
    index++;
  }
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
