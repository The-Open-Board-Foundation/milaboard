import { walkBoardItemTree } from './boardItems';

const LABEL_ID_PATTERN = /^lbl_[0-9A-Za-z_-]{1,128}$/;
const LABELABLE_ITEM_TYPES = new Set<any>(['link', 'note', 'document']);

export const isLabelableItemType = (value: any) => LABELABLE_ITEM_TYPES.has(
  typeof value === 'string' ? value : value?.type
);

export const isValidLabelId = (value: any) => typeof value === 'string' && LABEL_ID_PATTERN.test(value);

export const isValidItemLabelIds = (value: any) => Array.isArray(value)
  && value.every(isValidLabelId)
  && new Set<any>(value).size === value.length;

/** Return label references on top-level and direct column items. */
export const collectItemLabelReferences = (items: any) => {
  const references: any[] = [];
  for (const entry of walkBoardItemTree(Array.isArray(items) ? items : [])) {
    const item = entry.item;
    if (!isLabelableItemType(item) || !Array.isArray(item.data?.labels)) continue;
    for (const labelId of item.data.labels) {
      references.push({ itemId: item.id, containerId: entry.containerId, labelId });
    }
  }
  return references;
};

export const collectItemLabelIds = (items: any) => new Set<any>(
  collectItemLabelReferences(items).map(reference => reference.labelId)
);
