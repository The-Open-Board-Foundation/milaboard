import { useLayoutEffect, useCallback } from 'react';
import { validCommentReplyDraftScope } from '../features/notes/editorDraftRecovery';
import { enumerateCommentReplyDraftScopes, hasActiveCommentEditor } from '../../cards/comment/commentReplyDraftScopes';
import { canCheckCommentReplyDrafts } from './workspaceScope';

interface WorkspaceDraftGuardOptions {
  setItemActionNotice: React.Dispatch<any>;
  editorDraftRecovery: any;
  homeBoardId: any;
  authEmail: any;
  stateRef: React.RefObject<any>;
  operationCoordinator: any;
}

export function useWorkspaceDraftGuard({
  setItemActionNotice, editorDraftRecovery, homeBoardId, authEmail, stateRef, operationCoordinator
}: WorkspaceDraftGuardOptions) {
  const historyDraftGuard = useCallback(({ kind, affectedBoards, scopeProof }: any) => {
    const block = (message: any) => { setItemActionNotice(message); return message; };
    function checkScopeProof() {
      if (scopeProof !== null && scopeProof !== undefined) {
        if (scopeProof.complete === true) {
          if (!Array.isArray(scopeProof.undoRemovedScopes) || !Array.isArray(scopeProof.redoRemovedScopes)) {
            return block('Comment reply scopes for this history action could not be checked safely. Resolve drafts or reload the board.');
          }
          const removedScopes = scopeProof[kind === 'undo' ? 'undoRemovedScopes' : 'redoRemovedScopes'];
          if (removedScopes.some((scope: any) => !validCommentReplyDraftScope(scope))) {
            return block('Comment reply scopes for this history action could not be checked safely. Reload the board before using Undo or Redo.');
          }
          try {
            if (removedScopes.some((scope: any) => editorDraftRecovery.hasUnresolvedCommentReplyDraft(scope))) {
              return block('Resolve the comment reply draft affected by this history action before using Undo or Redo.');
            }
          } catch {
            return block('Comment reply drafts could not be checked safely. Restore browser storage before using Undo or Redo.');
          }
          return true;
        }
        if (scopeProof.complete !== false) return block('Comment reply scopes for this history action could not be checked safely. Reload the board before using Undo or Redo.');
      }
    }

    const expectedActor = homeBoardId || authEmail || '';
    const live: any = stateRef.current;
    if (!expectedActor || live?.actorIdentity !== expectedActor || !Array.isArray(affectedBoards)
        || !canCheckCommentReplyDrafts(editorDraftRecovery, expectedActor)) {
      return block('Comment reply drafts could not be checked safely. Restore browser storage before using Undo or Redo.');
    }
    if (hasActiveCommentEditor(live)) return block('Finish or save the active comment reply before using Undo or Redo.');
    const proofResult = checkScopeProof();
    if (proofResult !== undefined) return proofResult;
    return checkAffectedBoards();

    function checkAffectedBoards() {
      for (const board of affectedBoards) {
        const scopes = enumerateCommentReplyDraftScopes(board?.items, { boardScope: board?.boardScope });
        if (!scopes) return block('Comment reply scopes on an affected board could not be checked safely. Reload the board before using Undo or Redo.');
        try {
          if (scopes.some(scope => editorDraftRecovery.hasUnresolvedCommentReplyDraft(scope))) {
            return block('Resolve comment reply drafts on the affected boards before using Undo or Redo.');
          }
        } catch {
          return block('Comment reply drafts could not be checked safely. Restore browser storage before using Undo or Redo.');
        }
      }
      return true;
    }
  }, [authEmail, homeBoardId, editorDraftRecovery, setItemActionNotice, stateRef]);
  useLayoutEffect(() => {
    operationCoordinator.setHistoryDraftGuard(historyDraftGuard);
  }, [historyDraftGuard, operationCoordinator]);
}
