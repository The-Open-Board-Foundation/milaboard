import { isSharedBoardShortcut } from './sharedBoardShortcut';
type ReferenceItem = { id?: string; type?: string; data?: {attachmentId?: unknown; coverAttachmentId?: unknown; targetBoardId?: unknown; isSharedShortcut?: boolean; remoteUrl?: string; cards?: ReferenceItem[]} };
// Board cards and shortcuts share one target list across payloads and realtime.
export const collectBoardReferenceIds = (items: ReferenceItem[]) => {
  const ids = new Set<string>();
  const add = (item: ReferenceItem) => {
    const id = isSharedBoardShortcut(item) ? item.data?.targetBoardId : item?.type === 'board' ? item.id : item?.type === 'shortcut' ? item.data?.targetBoardId : null;
    if (typeof id === 'string' && id) ids.add(id);
  };
  for (const item of Array.isArray(items) ? items : []) {
    add(item);
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(add);
  }
  return [...ids];
};
