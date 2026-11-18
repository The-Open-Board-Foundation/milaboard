import { createContext, useContext } from 'react';

export const ItemPresentationRegistryContext = createContext(null);
export const ItemPresentationRevisionContext = createContext(0);

export function useItemPresentationActions() {
  const value = useContext(ItemPresentationRegistryContext);
  if (!value) throw new Error('useItemPresentationActions must be used inside ItemPresentationActionsProvider.');
  return value;
}

export function useOptionalItemPresentationActions() {
  return useContext(ItemPresentationRegistryContext);
}

export function useItemPresentationRevision() {
  return useContext(ItemPresentationRevisionContext);
}
