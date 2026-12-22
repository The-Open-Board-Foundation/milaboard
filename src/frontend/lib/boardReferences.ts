import { isSharedBoardShortcut, remoteBoardUrl } from '../../shared/domain/sharedBoardShortcut';
import { getSharedBoardPath } from './routes';

export function sharedShortcutPath(item: any) {
  if (!isSharedBoardShortcut(item)) return null;
  if (item.data.remoteUrl) return remoteBoardUrl(item.data.remoteUrl, (import.meta.env?.DEV as boolean | undefined) === true);
  return item.data.targetBoardId ? getSharedBoardPath(item.data.targetBoardId) : null;
}

/** A shortcut always refers to its destination, never to the alias ID. */
export function getBoardReferenceId(item: any) {
  const id = item?.type === 'board' ? item.id : item?.type === 'shortcut' ? item.data?.targetBoardId : null;
  return typeof id === 'string' && id ? id : null;
}

export function getAvailableBoardReferenceId(item: any, childCounts: Record<string, any> = {}) {
  const id = getBoardReferenceId(item);
  // A new board card can be opened before its first save. Navigation saves it first.
  // Shortcuts require the server's current, access-filtered destination metadata.
  return id && (item.type === 'board' || Object.hasOwn(childCounts || {}, id)) ? id : null;
}

export function findBoardReference(items: any, itemId: any) {
  for (const item of items || []) {
    if (item.id === itemId && getBoardReferenceId(item)) return item;
    if (item.type === 'column') {
      const card = (item.data?.cards || []).find((card: any) => card.id === itemId && getBoardReferenceId(card));
      if (card) return card;
    }
  }
  return null;
}
