import { getSelectionTargets } from './nestedSelection';

type Selection = Parameters<typeof getSelectionTargets>[0];
type ColumnChild = { id: string; type: string; data?: Record<string, any> };
type Item = ColumnChild & { data?: ColumnChild['data'] & { cards?: ColumnChild[] } };

/** Resolve every placement in board order, with children in their current row order. */
export function resolveNestedCommandSelection(items: Item[] | undefined, selection: Selection) {
  if (!selection || !items) return null;
  const targets = getSelectionTargets(selection);
  const placements = new Map(targets.map(({ cardId, columnId }) => [cardId, columnId]));
  if (!placements.size || placements.size !== targets.length
      || targets.some(({ columnId }) => columnId !== null && placements.get(columnId) === null)) return null;
  const entries: { item: ColumnChild; containerId: string | null }[] = [];
  const childrenByColumn = new Map<string, Set<string>>();
  for (const { columnId, cardId } of targets) {
    if (columnId === null) continue;
    const ids = childrenByColumn.get(columnId) ?? new Set<string>();
    ids.add(cardId);
    childrenByColumn.set(columnId, ids);
  }
  let hasLockedContainer = false;
  for (const item of items) {
    if (placements.get(item.id) === null) entries.push({ item, containerId: null });
    const children = childrenByColumn.get(item.id);
    if (!children || item.type !== 'column' || !Array.isArray(item.data?.cards)) continue;
    hasLockedContainer ||= item.data.locked === true;
    for (const card of item.data.cards) {
      if (children.has(card.id)) entries.push({ item: card, containerId: item.id });
    }
  }
  return entries.length === targets.length ? { entries, cards: entries.map(entry => entry.item), placements, childrenByColumn, hasLockedContainer } : null;
}

type ResolvedSelection = NonNullable<ReturnType<typeof resolveNestedCommandSelection>>;

export function mapNestedCommandSelection<T extends Item>(items: T[], selection: ResolvedSelection, patch: (item: ColumnChild) => ColumnChild | null): T[] {
  let changed = false;
  const next = items.flatMap(item => {
    if (selection.placements.get(item.id) === null) {
      const updated = patch(item);
      changed ||= updated !== item;
      return updated ? [updated as T] : [];
    }
    const ids = selection.childrenByColumn.get(item.id);
    if (!ids || !item.data?.cards) return [item];
    const cards = item.data.cards.flatMap(card => {
      const updated = ids.has(card.id) ? patch(card) : card;
      return updated ? [updated] : [];
    });
    if (cards.length === item.data.cards.length && cards.every((card, index) => card === item.data?.cards?.[index])) return [item];
    changed = true;
    return [{ ...item, data: { ...item.data, cards } }];
  });
  return changed ? next : items;
}

export function sameNestedCommandSelection(left: Selection, right: Selection) {
  if (!left || !right) return false;
  const placements = new Map(getSelectionTargets(left).map(({ cardId, columnId }) => [cardId, columnId]));
  const targets = getSelectionTargets(right);
  return placements.size === targets.length && targets.every(({ cardId, columnId }) => placements.get(cardId) === columnId);
}
