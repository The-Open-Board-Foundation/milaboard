import { itemPresentationKey, nestedItemPresentationKey } from '../features/items/itemPresentationKeys';

export function isEditableUploadScope(current: any, boardKey: any, actorIdentity: any) {
  return Boolean(current) && current.boardKey === boardKey && current.loadedBoardKey === boardKey
    && current.actorIdentity === actorIdentity && !current.isReadOnly && Boolean(current.boardLoaded);
}

export function canCheckCommentReplyDrafts(recovery: any, expectedActor: any) {
  return recovery?.actor === expectedActor
    && typeof recovery?.hasUnresolvedCommentReplyDraft === 'function'
    && typeof recovery?.canReadCommentReplyDraftStorage === 'function'
    && recovery.canReadCommentReplyDraftStorage()
    && !recovery.storageError;
}

export function getColorTargetPresentationKey(boardIdentity: any, target: any) {
  if (target?.type === 'nested') return nestedItemPresentationKey(boardIdentity, target.columnId, target.itemId);
  if (target?.type === 'top-level') return itemPresentationKey(boardIdentity, target.itemId);
  return null;
}

export function canFindOriginalBoard(source: any, currentShortcut: any, targetBoardId: any) {
  return Boolean(source?.boardLoaded) && ['owner', 'editor', 'viewer'].includes(source.accessRole)
    && currentShortcut?.type === 'shortcut' && Boolean(targetBoardId)
    && currentShortcut.data?.targetBoardId === targetBoardId;
}

export function isSameLoadedBoardSource(current: any, source: any) {
  return Boolean(current && source
    && current.actorIdentity === source.actorIdentity
    && current.boardKey === source.boardKey
    && current.stableBoardId === source.stableBoardId
    && current.namespace === source.namespace
    && current.boardLoaded && current.loadedBoardKey === source.loadedBoardKey);
}
