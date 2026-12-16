import { resolveNestedCommandSelection } from '../boards/nestedSelectionCommands';
import { getNestedCardIds } from '../boards/nestedSelection';
import { useMemo } from 'react';
import { isDocumentDetailView } from '../../../shared/domain/documentContent';
import { isRasterImageMime } from '../files/rasterImageUtils';
import { isLabelableItemType } from '../../../shared/domain/itemLabels';
import { useItemPresentationRevision } from '../items/ItemPresentationActionsContext';
import { itemPresentationKeyMatchesScope } from '../items/itemPresentationKeys';

const getSelectedItems = (items: any[], selectedIds: any[]) => {
  if (selectedIds.length <= 1) return selectedIds.map(id => items.find(item => item.id === id));
  const itemsById = new Map();
  for (const item of items) {
    if (!itemsById.has(item.id)) itemsById.set(item.id, item);
  }
  return selectedIds.map(id => itemsById.get(id));
};

const getSelectedTypeTargets = (type: 'color' | 'link', items: any[], selectedIds: any[], nestedSelection: any,
  selectedItems?: any[]) => {
  if (nestedSelection) {
    if (getNestedCardIds(nestedSelection).length !== 1) return [];
    const column = items.find(item => item.id === nestedSelection.columnId && item.type === 'column');
    const card = (Array.isArray(column?.data?.cards) ? column.data.cards : [])
      .find((entry: any) => entry?.id === nestedSelection.cardId && entry.type === type);
    return card ? [{ type: 'nested' as const, columnId: column.id, itemId: card.id }] : [];
  }
  const selection = selectedItems ?? getSelectedItems(items, selectedIds);
  if (selection.some(item => item?.type !== type)) return [];
  return selection.map(item => ({ type: 'top-level' as const, itemId: item.id }));
};

export const getSelectedColorTargets = (items: any, selectedIds: any, nestedSelection: any) =>
  getSelectedTypeTargets('color', items, selectedIds, nestedSelection);
export const getSelectedLinkTargets = (items: any, selectedIds: any, nestedSelection: any) =>
  getSelectedTypeTargets('link', items, selectedIds, nestedSelection);

const getSelectedLabelTargets = (items: any, selectedIds: any, nestedSelection: any, activePresentation: any = null, selectedItems?: any[], attachments?: Record<string, { mimeType?: string }>) => {
  const canLabel = (item: any) => {
    if (!isLabelableItemType(item)) return false;
    if (item.type === 'document') return isDocumentDetailView(item.data);
    if (item.type !== 'file') return true;
    const id = item.data?.attachmentId;
    if (typeof id !== 'string' || !id) return false;
    const attachment = attachments?.[id];
    return attachment ? isRasterImageMime(attachment.mimeType)
      : Number.isFinite(item.data.imageAspectRatio) && item.data.imageAspectRatio > 0;
  };
  if (nestedSelection) {
    const selection = resolveNestedCommandSelection(items, nestedSelection);
    return selection?.cards.every(canLabel)
      ? selection.entries.map(({ item, containerId }) => containerId === null
        ? { type: 'top-level', itemId: item.id } : { type: 'nested', columnId: containerId, itemId: item.id }) : [];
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
  const selection = selectedItems ?? getSelectedItems(items, selectedIds);
  if (selection.some(item => !canLabel(item))) return [];
  return selection.map((item: any) => ({ type: 'top-level', itemId: item.id }));
};
const getActiveItemPresentation = (actions: any, boardIdentity: any) => {
  const key = actions?.getActiveItemPresentationKey?.();
  if (!key || !itemPresentationKeyMatchesScope(key, boardIdentity)) return null;
  return actions.getItemPresentation?.(key) ?? null;
};
export const getCurrentSelectedLabelTargets = (current: any) => getSelectedLabelTargets(current?.allItems,
  current?.selectedItemIds, current?.nestedSelection,
  getActiveItemPresentation(current?.itemPresentationActions, current?.boardIdentity), undefined, current?.attachments);

export function useSelectionInspector({ allItems, selectedItemIds, nestedSelection, itemPresentationActions, boardIdentity, attachments }: any) {
  useItemPresentationRevision();
  const selectedIdSet = useMemo(() => new Set<any>(selectedItemIds), [selectedItemIds]);
  const selectedBoard = !nestedSelection && selectedItemIds.length === 1
    ? allItems.find((item: any) => item.id === selectedItemIds[0] && item.type === 'board') : null;
  const selectedItems = useMemo(() => nestedSelection ? [] : getSelectedItems(allItems, selectedItemIds),
    [allItems, nestedSelection, selectedItemIds]);
  const selectedColorTargets: Array<{type: 'top-level', itemId: string} | {type: 'nested', columnId: string, itemId: string}> = useMemo(() => getSelectedTypeTargets('color', allItems, selectedItemIds, nestedSelection, selectedItems), [allItems, nestedSelection, selectedItemIds, selectedItems]);
  const selectedLinkCaptionTargets = useMemo(() => getSelectedTypeTargets('link', allItems, selectedItemIds, nestedSelection, selectedItems), [allItems, nestedSelection, selectedItemIds, selectedItems]);
  const activePresentation = getActiveItemPresentation(itemPresentationActions, boardIdentity);
  const selectedItemLabelTargets = useMemo(
    () => getSelectedLabelTargets(allItems, selectedItemIds, nestedSelection, activePresentation, selectedItems, attachments),
    [activePresentation, attachments, allItems, nestedSelection, selectedItemIds, selectedItems]
  );
  return { selectedIdSet, selectedItems, selectedBoard, selectedColorTargets, selectedLinkCaptionTargets, selectedItemLabelTargets };
}
