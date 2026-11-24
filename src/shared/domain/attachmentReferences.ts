type ReferenceItem = { id?: string; type?: string; data?: {attachmentId?: unknown; coverAttachmentId?: unknown; targetBoardId?: unknown; cards?: ReferenceItem[]} };
type AttachmentReference = {attachmentId: string; itemId: string; containerId: string | null};

/** Return attachment references from a board item array. Column cards are the only nested item level. */
const collectItemAttachmentReferences = (item: ReferenceItem, containerId: string | null, references: AttachmentReference[]) => {
  if (typeof item?.id !== 'string') return;
  if (item.type === 'file' && typeof item.data?.attachmentId === 'string') {
    references.push({ attachmentId: item.data.attachmentId, itemId: item.id, containerId });
  }
  if ((item.type === 'board' || item.type === 'shortcut') && typeof item.data?.coverAttachmentId === 'string') {
    references.push({ attachmentId: item.data.coverAttachmentId, itemId: item.id, containerId });
  }
};

export function collectAttachmentReferences(items: ReferenceItem[]) {
  const references: AttachmentReference[] = [];
  for (const item of Array.isArray(items) ? items : []) {
    collectItemAttachmentReferences(item, null, references);
    if (item?.type !== 'column' || !Array.isArray(item.data?.cards)) continue;
    for (const card of item.data.cards) {
      collectItemAttachmentReferences(card, item.id ?? null, references);
    }
  }
  return references;
}

export const collectFileItemIds = (items: ReferenceItem[]) => [...new Set<string>(collectAttachmentReferences(items).map(reference => reference.itemId))];
export const collectFileAttachmentIds = (items: ReferenceItem[]) => new Set<string>(collectAttachmentReferences(items).map(reference => reference.attachmentId));
