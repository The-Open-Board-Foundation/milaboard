import { isContainerItem } from '../../../shared/domain/itemTypes';
import type { ItemData, ToolItem } from '../../tools/toolContext';

interface CardPlacement {
  itemId: string;
  columnId?: string | null;
  expectedType?: string;
}

type CardMatch = (item: ToolItem) => boolean;
const anyCard: CardMatch = () => true;
const childrenOf = (item: ToolItem | undefined): ToolItem[] =>
  item && isContainerItem(item) && Array.isArray(item.data?.cards) ? item.data.cards : [];

export function resolveCardPlacement(items: ToolItem[], target: CardPlacement | null | undefined, matches = anyCard) {
  if (!target) return;
  const { itemId, columnId, expectedType } = target;
  const matchesTarget = (item: ToolItem) => item?.id === itemId && (!expectedType || item.type === expectedType) && matches(item);
  if (columnId) {
    const parent = items.find(item => item.id === columnId && isContainerItem(item));
    const card = childrenOf(parent).find(matchesTarget);
    return card ? { card, parent } : undefined;
  }
  const card = items.find(matchesTarget);
  return card ? { card, parent: undefined } : undefined;
}

export function findCardPlacement(items: ToolItem[], itemId: string, matches: CardMatch) {
  const root = resolveCardPlacement(items, { itemId }, matches);
  if (root) return root;
  for (const parent of items) {
    const card = childrenOf(parent).find(item => item?.id === itemId && matches(item));
    if (card) return { card, parent };
  }
}

export const placementData = (items: ToolItem[], target: CardPlacement | null | undefined, matches?: CardMatch) =>
  resolveCardPlacement(items, target, matches)?.card.data;

export function updateCardPlacements<T extends ToolItem>(
  items: T[], targets: readonly CardPlacement[], matches: CardMatch,
  update: (data: ItemData, card: ToolItem, parent?: ToolItem) => ItemData
): T[] {
  const targetsByParent = new Map<string | null, Map<string, CardPlacement>>();
  for (const target of targets) {
    const parentId = target.columnId ?? null;
    let cards = targetsByParent.get(parentId);
    if (!cards) targetsByParent.set(parentId, cards = new Map());
    cards.set(target.itemId, target);
  }
  const updateCard = <Card extends ToolItem>(card: Card, targets?: Map<string, CardPlacement>, parent?: T): Card => {
    const target = targets?.get(card?.id);
    if (!target || (target.expectedType && target.expectedType !== card.type) || !matches(card) || card.data?.locked) return card;
    const data = update(card.data || {}, card, parent);
    return data === card.data ? card : { ...card, data };
  };
  const next = items.map(root => {
    if (root.data?.locked) return root;
    const item = updateCard(root, targetsByParent.get(null));
    const nestedTargets = targetsByParent.get(item.id);
    if (!nestedTargets) return item;
    const children = childrenOf(item);
    const cards = children.map(card => updateCard(card, nestedTargets, item));
    return cards.some((card, index) => card !== children[index])
      ? { ...item, data: { ...item.data, cards } } : item;
  });
  return next.some((item, index) => item !== items[index]) ? next : items;
}

export function isCurrentCardBoard(
  state: { boardKey: string; loadedBoardKey: string; actorIdentity: string | null; isReadOnly: boolean; boardLoaded: boolean } | null,
  boardKey: string, actor: string | null
) {
  return Boolean(state?.boardLoaded && !state.isReadOnly && state.actorIdentity === actor
    && state.boardKey === boardKey && state.loadedBoardKey === boardKey);
}
