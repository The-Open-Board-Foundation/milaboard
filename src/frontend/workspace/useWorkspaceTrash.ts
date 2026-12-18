import { useCallback } from 'react';
import { hasActiveCommentEditor } from '../../cards/comment/commentReplyDraftScopes';
import { useBoardTrash } from '../features/trash/useBoardTrash';

interface WorkspaceTrashOptions {
  stateRef: React.RefObject<any>;
  trashIdentity: string;
  authState: any;
  currentBoardId: string;
  stableBoardId: string;
  sharedBoardMode: boolean;
  isTrashOpen: boolean;
  operationCoordinator: any;
  editorDraftRecovery: any;
  handleUnauthorized: () => any;
}

export function useWorkspaceTrash({
  stateRef, trashIdentity, authState, currentBoardId, stableBoardId, sharedBoardMode, isTrashOpen,
  operationCoordinator, editorDraftRecovery, handleUnauthorized
}: WorkspaceTrashOptions) {
  const isCommentEditorActive = useCallback(() => hasActiveCommentEditor(stateRef.current), [stateRef]);

  const trashPanel = useBoardTrash({
    identityKey: trashIdentity,
    commentDraftActor: (() => authState?.homeBoardId || authState?.email || authState?.username || '')(),
    previewActorId: (() => authState?.userId || '')(),
    boardId: currentBoardId,
    stableBoardId,
    shared: sharedBoardMode,
    enabled: isTrashOpen,
    operationCoordinator,
    editorDraftRecovery,
    isCommentEditorActive,
    onUnauthorized: handleUnauthorized
  });

  return {
    trashPanel
  };
}
