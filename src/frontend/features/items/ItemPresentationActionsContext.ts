import { createContext, useContext } from 'react';

export const ItemPresentationRegistryContext = createContext<any>(null);
export const ItemPresentationRevisionContext = createContext<any>(0);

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
