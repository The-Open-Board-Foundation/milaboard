import { useCallback } from 'react';
import { useCommentCommands } from '../../cards/comment/useCommentCommands';
import { useCommentToolbarDrop } from '../../cards/comment/useCommentToolbarDrop';
import { useAttachedCommentTransfer } from '../../cards/comment/useAttachedCommentTransfer';
import { findAttachedThread } from './workspacePlacement';

interface WorkspaceCommentsOptions {
  stateRef: React.RefObject<any>;
  setAttachedThreadSelection: React.Dispatch<any>;
  boardIdentity: string;
  operationCoordinator: any;
  coordinatorBoardKey: string;
  authUserId: any;
  accountName: any;
  isReadOnly: boolean;
  boardLoaded: boolean;
  loadedBoardKey: any;
  accessRole: any;
  attachedThreadSelection: any;
  setAllItems: (updater: any, imported?: boolean) => any;
  setIsDraggingOverUnsorted: React.Dispatch<React.SetStateAction<boolean>>;
  setUnsortedItemDropPreview: React.Dispatch<React.SetStateAction<null>>;
  setItemActionNotice: React.Dispatch<any>;
}

export function useWorkspaceComments({
  stateRef, setAttachedThreadSelection, boardIdentity, operationCoordinator, coordinatorBoardKey, authUserId,
  accountName, isReadOnly, boardLoaded, loadedBoardKey, accessRole, attachedThreadSelection, setAllItems,
  setIsDraggingOverUnsorted, setUnsortedItemDropPreview, setItemActionNotice
}: WorkspaceCommentsOptions) {
  const selectAttachedThread = useCallback((target: any) => {
    const current: any = stateRef.current;
    if (!current?.boardLoaded || current.loadedBoardKey !== current.boardKey || !target?.threadId) return false;
    setAttachedThreadSelection({ ...target, boardKey: current.boardKey, actorIdentity: current.actorIdentity, scopeKey: boardIdentity });
    return true;
  }, [boardIdentity, setAttachedThreadSelection, stateRef]);
  const clearAttachedThreadSelection = useCallback(() => setAttachedThreadSelection(null), [setAttachedThreadSelection]);

  const baseCommentActions = useCommentCommands({
    operationCoordinator,
    boardKey: coordinatorBoardKey,
    actorId: authUserId,
    authorName: (() => accountName || 'Member')(),
    scopeKey: boardIdentity,
    canWrite: (() => !isReadOnly && boardLoaded && loadedBoardKey === coordinatorBoardKey && ['owner', 'editor'].includes(accessRole))(),
    liveStateRef: stateRef,
    selectAttachedThread,
    clearAttachedThreadSelection,
    attachedThreadSelection
  });
  const commentActions = useAttachedCommentTransfer({ stateRef, setAllItems, setIsDraggingOverUnsorted, setUnsortedItemDropPreview,
    commentActions: baseCommentActions, operationCoordinator, onNotice: setItemActionNotice });
  const commentToolbarDrop = useCommentToolbarDrop({ stateRef, setAllItems, commentActions });
  const deleteSelectedAttachedThread = useCallback(async () => {
    const current: any = stateRef.current;
    const target = current?.attachedThreadSelection;
    if (!current || !target || target.boardKey !== current.boardKey || target.actorIdentity !== current.actorIdentity
        || target.scopeKey !== boardIdentity || current.isReadOnly || !current.canWriteComments
        || !commentActions.isCurrent?.()) return false;
    const thread = findAttachedThread(current.allItems, target);
    if (!thread) return false;
    const messages = Array.isArray(thread.data?.messages) ? thread.data.messages : [];
    const canDelete = messages.length === 0
      ? thread.data?.creatorId === current.actorId
      : messages.every((message: any) => message?.authorId === current.actorId);
    if (!canDelete) {
      setItemActionNotice('You can delete an empty thread only if you created it. You can delete a thread with messages only if you wrote every message.');
      return false;
    }
    try {
      const accepted = await commentActions.deleteAttachedThread(target);
      if (accepted && stateRef.current?.attachedThreadSelection?.threadId === target.threadId) {
        setAttachedThreadSelection(null);
      }
      if (!accepted) setItemActionNotice('The comment thread could not be deleted. Retry after the board finishes saving.');
      return accepted === true;
    } catch (error: any) {
      setItemActionNotice(error?.message || 'The comment thread could not be deleted.');
      return false;
    }
  }, [boardIdentity, commentActions, setAttachedThreadSelection, setItemActionNotice, stateRef]);

  return {
    commentActions, clearAttachedThreadSelection, deleteSelectedAttachedThread, commentToolbarDrop
  };
}
