import { collectItemMentionOccurrences } from './mentionOccurrences';
import { isValidItemLabelIds } from './itemLabels';

const hasBoardLinkNode = (value: any) => {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(hasBoardLinkNode);
  return value.type === 'boardLink' || Object.values<any>(value).some(hasBoardLinkNode);
};

/** Limit cross-owner copies to direct text and Link cards without linked or collaborative state. */
export const isSafeCrossOwnerLabelCopyItem = (item: any) => {
  if (!['note', 'document', 'link'].includes(item?.type) || !item.data || typeof item.data !== 'object'
      || (item.data.labels !== undefined && !isValidItemLabelIds(item.data.labels))) return false;
  if (item.data.attachedComments !== undefined
      && (!Array.isArray(item.data.attachedComments) || item.data.attachedComments.length > 0)) return false;
  if (Object.keys(item.data).some(key => /clone|sync/i.test(key))) return false;
  if (collectItemMentionOccurrences(item).length > 0) return false;
  return !hasBoardLinkNode({ content: item.data.content, caption: item.data.caption });
};

export const matchesCrossOwnerLabelCopySnapshot = (source: any, target: any) => {
  if (!isSafeCrossOwnerLabelCopyItem(source) || !isSafeCrossOwnerLabelCopyItem(target)
      || source.type !== target.type) return false;
  const sourceData = { ...source.data };
  const targetData = { ...target.data };
  delete sourceData.createdAt;
  delete targetData.createdAt;
  return JSON.stringify(sourceData) === JSON.stringify(targetData);
};
