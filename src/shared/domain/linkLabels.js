import { ITEM_TYPES } from './itemTypes.js';
import { walkBoardItemTree } from './boardItems.js';

const LABEL_ID_PATTERN = /^lbl_[0-9A-Za-z_-]{1,128}$/;

export const isValidLabelId = value => typeof value === 'string' && LABEL_ID_PATTERN.test(value);

export const isValidLinkLabelIds = value => Array.isArray(value)
  && value.every(isValidLabelId)
  && new Set(value).size === value.length;

// Links can be top-level items or direct cards in Columns. Return their
// references with enough location data for board-level authorization checks.
export const collectLinkLabelReferences = items => {
  const references = [];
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

export const collectLinkLabelIds = items => new Set(
  collectLinkLabelReferences(items).map(reference => reference.labelId)
);
