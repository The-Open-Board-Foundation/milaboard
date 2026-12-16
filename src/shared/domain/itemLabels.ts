import { walkBoardItemTree } from './boardItems';

const LABEL_ID_PATTERN = /^lbl_[0-9A-Za-z_-]{1,128}$/;
export const LABELABLE_ITEM_TYPES = ['link', 'note', 'document', 'color', 'table', 'file', 'todo'] as const;
const labelableTypes = new Set<unknown>(LABELABLE_ITEM_TYPES);

export const isLabelableItemType = (value: unknown) => labelableTypes.has(
  typeof value === 'string' ? value : value && typeof value === 'object' && 'type' in value ? value.type : undefined
);

export const isValidLabelId = (value: unknown) => typeof value === 'string' && LABEL_ID_PATTERN.test(value);

export const isValidItemLabelIds = (value: unknown) => Array.isArray(value)
  && value.every(isValidLabelId)
  && new Set<unknown>(value).size === value.length;

/** Return label references on top-level and direct column items. */
export const collectItemLabelReferences = (items: unknown) => {
  const references: { itemId: string; containerId: string | null; labelId: string }[] = [];
  for (const entry of walkBoardItemTree(Array.isArray(items) ? items : [])) {
    const item = entry.item;
    if (!isLabelableItemType(item) || !Array.isArray(item.data?.labels)) continue;
    for (const labelId of item.data.labels) {
      references.push({ itemId: item.id, containerId: entry.containerId, labelId });
    }
  }
  return references;
};

export const collectItemLabelIds = (items: unknown) => new Set<string>(
  collectItemLabelReferences(items).map(reference => reference.labelId)
);
