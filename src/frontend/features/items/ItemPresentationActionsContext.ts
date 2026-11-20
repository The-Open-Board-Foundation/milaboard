import { createContext, useContext } from 'react';

/**
 * One registered presentation of an item. Each card type adds its own fields
 * (for example toggleCaption), so the extra fields stay an open record.
 */
export interface ItemPresentationEntry {
  type: string;
  itemId: string;
  containerId: string | null;
  [field: string]: any;
}

export interface ItemPresentationRegistry {
  registerItemPresentation: (key: string, entry: ItemPresentationEntry) => void;
  unregisterItemPresentation: (key: string, entry: ItemPresentationEntry) => void;
  setActiveItemPresentation: (key: string | null | undefined) => void;
  finishActiveEditor: () => unknown;
  getItemPresentation: (key: string) => ItemPresentationEntry | null;
  getActiveItemPresentationKey: () => string | null;
}

export const ItemPresentationRegistryContext = createContext<ItemPresentationRegistry | null>(null);
export const ItemPresentationRevisionContext = createContext<number>(0);

export function useItemPresentationActions(): ItemPresentationRegistry {
  const value = useContext(ItemPresentationRegistryContext);
  if (!value) throw new Error('useItemPresentationActions must be used inside ItemPresentationActionsProvider.');
  return value;
}

export function useOptionalItemPresentationActions(): ItemPresentationRegistry | null {
  return useContext(ItemPresentationRegistryContext);
}

export function useItemPresentationRevision(): number {
  return useContext(ItemPresentationRevisionContext);
}
