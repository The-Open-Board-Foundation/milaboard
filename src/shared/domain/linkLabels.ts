import { ITEM_TYPES } from './itemTypes';
import { walkBoardItemTree } from './boardItems';

const LABEL_ID_PATTERN = /^lbl_[0-9A-Za-z_-]{1,128}$/;

export const isValidLabelId = (value: any) => typeof value === 'string' && LABEL_ID_PATTERN.test(value);

export const isValidLinkLabelIds = (value: any) => Array.isArray(value)
  && value.every(isValidLabelId)
  && new Set<any>(value).size === value.length;

// Links can be top-level items or direct cards in Columns. Return their
// references with enough location data for board-level authorization checks.
export const collectLinkLabelReferences = (items: any) => {
  const references: any[] = [];
  for (const entry of walkBoardItemTree(Array.isArray(items) ? items : [])) {
    const item = entry.item;
    if (item.type === ITEM_TYPES.LINK && Array.isArray(item.data?.labels)) {
      for (const labelId of item.data.labels) {
        references.push({ itemId: item.id, containerId: entry.containerId, labelId });
      }
    }
  }
  return references;
};

export const collectLinkLabelIds = (items: any) => new Set<any>(
  collectLinkLabelReferences(items).map(reference => reference.labelId)
);
