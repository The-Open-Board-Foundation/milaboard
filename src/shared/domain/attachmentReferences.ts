/** Return attachment references from a board item array. Column cards are the only nested item level. */
const collectItemAttachmentReferences = (item: any, containerId: string | null, references: any[]) => {
  if (typeof item?.id !== 'string') return;
  if (item.type === 'file' && typeof item.data?.attachmentId === 'string') {
    references.push({ attachmentId: item.data.attachmentId, itemId: item.id, containerId });
  }
  if ((item.type === 'board' || item.type === 'shortcut') && typeof item.data?.coverAttachmentId === 'string') {
    references.push({ attachmentId: item.data.coverAttachmentId, itemId: item.id, containerId });
  }
};

export function collectAttachmentReferences(items: any) {
  const references: any[] = [];
  for (const item of Array.isArray(items) ? items : []) {
    collectItemAttachmentReferences(item, null, references);
    if (item?.type !== 'column' || !Array.isArray(item.data?.cards)) continue;
    for (const card of item.data.cards) {
      collectItemAttachmentReferences(card, item.id, references);
    }
  }
  return references;
}

export const collectFileItemIds = (items: any) => [...new Set<any>(collectAttachmentReferences(items).map(reference => reference.itemId))];
export const collectFileAttachmentIds = (items: any) => new Set<any>(collectAttachmentReferences(items).map(reference => reference.attachmentId));
