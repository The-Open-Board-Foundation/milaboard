import { sharedCards } from '../cards';
import type { CardCapabilities, CardType } from '../cards/types';
export type { CardCapabilities } from '../cards/types';

export type BoardItemType = CardType;
type ItemTypes = { readonly [T in CardType as Uppercase<T>]: T };

// The public type list predates the frontend tool order.
const domainCards = [...sharedCards].sort((a, b) => (a.domainOrder ?? Infinity) - (b.domainOrder ?? Infinity));

export const ITEM_TYPES = Object.freeze(Object.fromEntries(
  domainCards.map(({ type }) => [type.toUpperCase(), type])
)) as ItemTypes;
export const BOARD_ITEM_TYPES = Object.freeze(Object.values(ITEM_TYPES));
export const BOARD_ITEM_TYPE_SET = new Set<unknown>(BOARD_ITEM_TYPES);
export const ITEM_CAPABILITIES = Object.fromEntries(
  domainCards.map(card => [card.type, card.capabilities])
) as Readonly<Record<BoardItemType, CardCapabilities>>;

const itemType = (value: unknown) => (
  typeof value === 'string' ? value : value !== null && typeof value === 'object' && 'type' in value ? value.type : undefined
);

export const hasItemCapability = (itemOrType: unknown, capability: keyof CardCapabilities) => {
  const type = itemType(itemOrType);
  return BOARD_ITEM_TYPE_SET.has(type) && ITEM_CAPABILITIES[type as BoardItemType][capability] === true;
};

export const supportsAttachedComments = (itemOrType: unknown) => hasItemCapability(itemOrType, 'attachedComments');
export const supportsItemReactions = (itemOrType: unknown) => hasItemCapability(itemOrType, 'reactions');

export const isContainerItem = (item: unknown) => item !== null && typeof item === 'object' && hasItemCapability(item, 'container');
export const isArrowItem = (item: unknown) => item !== null && typeof item === 'object' && hasItemCapability(item, 'line');
export const canBeColumnCard = (item: unknown) => Boolean(item) && !isContainerItem(item) && !isArrowItem(item);

export const supportsGitAttachments = (itemOrType: unknown) => hasItemCapability(itemOrType, 'gitAttachments');
