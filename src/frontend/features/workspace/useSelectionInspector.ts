import { useMemo } from 'react';
import { isDocumentDetailView } from '../../../shared/domain/documentContent';
import { isLabelableItemType } from '../../../shared/domain/itemLabels';
import { useItemPresentationRevision } from '../items/ItemPresentationActionsContext';
import { itemPresentationKeyMatchesScope } from '../items/itemPresentationKeys';

export const getSelectedColorTargets = (items: any, selectedIds: any, nestedSelection: any) => {
  if (nestedSelection) {
    const column = items.find((item: any) => item.id === nestedSelection.columnId && item.type === 'column');
    const card = (Array.isArray(column?.data?.cards) ? column.data.cards : [])
      .find((entry: any) => entry?.id === nestedSelection.cardId && entry.type === 'color');
    return card ? [{ type: 'nested', columnId: column.id, itemId: card.id }] : [];
  }
  if (selectedIds.length === 0) return [];
  const selectedItems = selectedIds.map((id: any) => items.find((entry: any) => entry.id === id));
  if (selectedItems.some((item: any) => item?.type !== 'color')) return [];
  return selectedItems.filter(Boolean).map((item: any) => ({ type: 'top-level', itemId: item.id }));
};
export const getSelectedLinkTargets = (items: any, selectedIds: any, nestedSelection: any) => {
  if (nestedSelection) {
    const column = items.find((item: any) => item.id === nestedSelection.columnId && item.type === 'column');
    const card = (Array.isArray(column?.data?.cards) ? column.data.cards : [])
      .find((entry: any) => entry?.id === nestedSelection.cardId && entry.type === 'link');
    return card ? [{ type: 'nested', columnId: column.id, itemId: card.id }] : [];
  }
  if (selectedIds.length === 0) return [];
  const selectedItems = selectedIds.map((id: any) => items.find((entry: any) => entry.id === id));
  if (selectedItems.some((item: any) => item?.type !== 'link')) return [];
  return selectedItems.filter(Boolean).map((item: any) => ({ type: 'top-level', itemId: item.id }));
};
const getSelectedLabelTargets = (items: any, selectedIds: any, nestedSelection: any, activePresentation: any = null) => {
  const canLabel = (item: any) => isLabelableItemType(item)
    && (item.type !== 'document' || isDocumentDetailView(item.data));
  if (nestedSelection) {
    const column = items.find((item: any) => item.id === nestedSelection.columnId && item.type === 'column');
    const card = (Array.isArray(column?.data?.cards) ? column.data.cards : [])
      .find((entry: any) => entry?.id === nestedSelection.cardId && canLabel(entry));
    return card ? [{ type: 'nested', columnId: column.id, itemId: card.id }] : [];
  }
  if (selectedIds.length === 0 && activePresentation) {
    if (activePresentation.containerId) {
      const column = items.find((item: any) => item.id === activePresentation.containerId && item.type === 'column');
      const card = column?.data?.cards?.find((entry: any) => entry?.id === activePresentation.itemId
        && entry.type === activePresentation.type && canLabel(entry));
      return card ? [{ type: 'nested', columnId: column.id, itemId: card.id }] : [];
    }
    const item = items.find((entry: any) => entry.id === activePresentation.itemId
      && entry.type === activePresentation.type && canLabel(entry));
    return item ? [{ type: 'top-level', itemId: item.id }] : [];
  }
  if (selectedIds.length === 0) return [];
  const selectedItems = selectedIds.map((id: any) => items.find((entry: any) => entry.id === id));
  if (selectedItems.some((item: any) => !canLabel(item))) return [];
  return selectedItems.filter(Boolean).map((item: any) => ({ type: 'top-level', itemId: item.id }));
};
const getActiveItemPresentation = (actions: any, boardIdentity: any) => {
  const key = actions?.getActiveItemPresentationKey?.();
  if (!key || !itemPresentationKeyMatchesScope(key, boardIdentity)) return null;
  return actions.getItemPresentation?.(key) ?? null;
};
export const getCurrentSelectedLabelTargets = (current: any) => getSelectedLabelTargets(current?.allItems,
  current?.selectedItemIds, current?.nestedSelection,
  getActiveItemPresentation(current?.itemPresentationActions, current?.boardIdentity));

export function useSelectionInspector({ allItems, selectedItemIds, nestedSelection, itemPresentationActions, boardIdentity }: any) {
  useItemPresentationRevision();
  const selectedIdSet = useMemo(() => new Set<any>(selectedItemIds), [selectedItemIds]);
  const selectedBoard = !nestedSelection && selectedItemIds.length === 1
    ? allItems.find((item: any) => item.id === selectedItemIds[0] && item.type === 'board') : null;
  const selectedColorTargets: Array<{type: 'top-level', itemId: string} | {type: 'nested', columnId: string, itemId: string}> = useMemo(() => getSelectedColorTargets(allItems, selectedItemIds, nestedSelection), [allItems, nestedSelection, selectedItemIds]);
  const selectedLinkCaptionTargets = useMemo(() => getSelectedLinkTargets(allItems, selectedItemIds, nestedSelection), [allItems, nestedSelection, selectedItemIds]);
  const activePresentation = getActiveItemPresentation(itemPresentationActions, boardIdentity);
  const selectedItemLabelTargets = useMemo(
    () => getSelectedLabelTargets(allItems, selectedItemIds, nestedSelection, activePresentation),
    [activePresentation, allItems, nestedSelection, selectedItemIds]
  );
  return { selectedIdSet, selectedBoard, selectedColorTargets, selectedLinkCaptionTargets, selectedItemLabelTargets };
}
