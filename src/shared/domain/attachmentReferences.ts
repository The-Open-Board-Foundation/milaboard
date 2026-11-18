/** Return file-card references from a board item array. Column cards are the only nested item level. */
export function collectAttachmentReferences(items: any) {
  const references: any[] = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (item?.type === 'file' && typeof item.id === 'string' && typeof item.data?.attachmentId === 'string') {
      references.push({ attachmentId: item.data.attachmentId, itemId: item.id, containerId: null });
    }
    if (item?.type !== 'column' || !Array.isArray(item.data?.cards)) continue;
    for (const card of item.data.cards) {
      if (card?.type === 'file' && typeof card.id === 'string' && typeof card.data?.attachmentId === 'string') {
        references.push({ attachmentId: card.data.attachmentId, itemId: card.id, containerId: item.id });
      }
    }
  }
  return references;
}

export const collectFileItemIds = (items: any) => [...new Set<any>(collectAttachmentReferences(items).map(reference => reference.itemId))];
export const collectFileAttachmentIds = (items: any) => new Set<any>(collectAttachmentReferences(items).map(reference => reference.attachmentId));
