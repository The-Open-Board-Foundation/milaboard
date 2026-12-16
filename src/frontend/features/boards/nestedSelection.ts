export interface SelectionTarget {
  columnId: string | null;
  cardId: string;
}

export interface NestedSelection {
  columnId: string;
  cardId: string;
  cardIds?: string[];
  targets?: SelectionTarget[];
}

export function getNestedCardIds(selection: NestedSelection | null | undefined): string[] {
  if (!selection) return [];
  if (selection.targets) return selection.targets.map(target => target.cardId);
  return selection.cardIds?.length ? selection.cardIds : [selection.cardId];
}

export function getSelectionTargets(selection: NestedSelection | null | undefined): SelectionTarget[] {
  if (!selection) return [];
  return selection.targets ?? getNestedCardIds(selection).map(cardId => ({ columnId: selection.columnId, cardId }));
}

export function normalizeSelectionTargets(targets: SelectionTarget[]): SelectionTarget[] {
  const topIds = new Set(targets.filter(target => target.columnId === null).map(target => target.cardId));
  const seen = new Set<string>();
  return targets.filter(target => {
    if (seen.has(target.cardId) || (target.columnId !== null && topIds.has(target.columnId))) return false;
    seen.add(target.cardId);
    return true;
  });
}

export function makeTargetSelection(targets: SelectionTarget[]): NestedSelection | null {
  const normalized = normalizeSelectionTargets(targets);
  const primary = normalized.find(target => target.columnId !== null);
  if (!primary || primary.columnId === null) return null;
  if (normalized.every(target => target.columnId === primary.columnId)) {
    return makeNestedSelection(primary.columnId, normalized.map(target => target.cardId));
  }
  return { columnId: primary.columnId, cardId: primary.cardId, targets: normalized };
}

export function makeNestedSelection(columnId: string, ids: string[]): NestedSelection | null {
  const cardIds = [...new Set(ids)];
  const [cardId] = cardIds;
  if (!cardId) return null;
  return cardIds.length === 1 ? { columnId, cardId } : { columnId, cardId, cardIds };
}
