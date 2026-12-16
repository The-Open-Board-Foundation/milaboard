export interface NestedSelection {
  columnId: string;
  cardId: string;
  cardIds?: string[];
}

export function getNestedCardIds(selection: NestedSelection | null | undefined): string[] {
  if (!selection) return [];
  return selection.cardIds?.length ? selection.cardIds : [selection.cardId];
}

export function makeNestedSelection(columnId: string, ids: string[]): NestedSelection | null {
  const cardIds = [...new Set(ids)];
  const [cardId] = cardIds;
  if (!cardId) return null;
  return cardIds.length === 1 ? { columnId, cardId } : { columnId, cardId, cardIds };
}
