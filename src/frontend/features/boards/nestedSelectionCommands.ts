import { getNestedCardIds } from './nestedSelection';

type Selection = Parameters<typeof getNestedCardIds>[0];
type ColumnChild = { id: string; type: string; data?: Record<string, any> };
type Item = ColumnChild & { data?: ColumnChild['data'] & { cards?: ColumnChild[] } };

/** Resolve the complete selection in the column's current row order. */
export function resolveNestedCommandSelection(items: Item[] | undefined, selection: Selection) {
  if (!selection || !items) return null;
  const ids = new Set(getNestedCardIds(selection));
  if (!ids.size) return null;
  const column = items.find(item => item.id === selection.columnId && item.type === 'column');
  if (!column || !Array.isArray(column.data?.cards)) return null;
  const cards = column.data.cards.filter(card => ids.has(card.id));
  return cards.length === ids.size ? { column, cards, ids } : null;
}

export function sameNestedCommandSelection(left: Selection, right: Selection) {
  if (!left || !right || left.columnId !== right.columnId) return false;
  const leftIds = new Set(getNestedCardIds(left));
  const rightIds = getNestedCardIds(right);
  return leftIds.size === rightIds.length && rightIds.every(id => leftIds.has(id));
}
