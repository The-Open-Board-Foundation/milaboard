import { replaceWorkspaceHistoryEntry } from '../lib/workspaceHistory';
import { useEffect, useCallback } from 'react';
import { api } from '../lib/api';
import { clearEditorLinkInvitation } from '../lib/editorLinkInvitation';
import { getSharedBoardPath } from '../lib/routes';
import { editorLinksAcceptPath, invitesAcceptPath } from '../../shared/api/routes';

interface WorkspaceHistoryOptions {
  refreshBusy: boolean;
  setRefreshBusy: React.Dispatch<React.SetStateAction<boolean>>;
  setRefreshMessage: React.Dispatch<React.SetStateAction<string>>;
  refreshBoard: any;
  authState: any;
  inviteTokenRef: React.RefObject<string | undefined>;
  inviteHandledRef: React.RefObject<boolean>;
  recordCommittedLocation: (state?: any) => void;
  invitationRef: React.RefObject<{ capturedAt: any; boardId: string; token: string; pathname: any; } | { boardId: string; token: string; } | null>;
  setInviteNotice: React.Dispatch<React.SetStateAction<string>>;
  setSharingModalMode: React.Dispatch<React.SetStateAction<string>>;
  setSharedModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setCurrentBoardId: React.Dispatch<React.SetStateAction<string>>;
  drawingMode: any;
  historyReadOnly: boolean;
  coordinatorUndo: any;
  operationCoordinator: any;
  setItemActionNotice: React.Dispatch<any>;
  coordinatorRedo: any;
  coordinatorBoardKey: string;
  operationActorIdentity: any;
}

export function useWorkspaceHistory({
  refreshBusy, setRefreshBusy, setRefreshMessage, refreshBoard, authState, inviteTokenRef, inviteHandledRef,
  recordCommittedLocation, invitationRef, setInviteNotice, setSharingModalMode, setSharedModalOpen,
  setCurrentBoardId, drawingMode, historyReadOnly, coordinatorUndo, operationCoordinator, setItemActionNotice,
  coordinatorRedo, coordinatorBoardKey, operationActorIdentity
}: WorkspaceHistoryOptions) {
  const handleRefresh = useCallback(async () => {
    if (refreshBusy) return;
    setRefreshBusy(true);
    setRefreshMessage('');
    try {
      await refreshBoard();
    } catch (error: any) {
      setRefreshMessage(error?.message || 'Refresh failed.');
    } finally {
      setRefreshBusy(false);
    }
  }, [refreshBoard, refreshBusy, setRefreshBusy, setRefreshMessage]);

  useEffect(() => {
    if (!authState || authState === false) return;
    const token = inviteTokenRef.current;
    if (!token || inviteHandledRef.current) return;
    inviteHandledRef.current = true;
    const standaloneEditorLink = token.startsWith('ed1_');
    const acceptPath = standaloneEditorLink ? editorLinksAcceptPath : invitesAcceptPath;
    const cleanInvitationQuery = () => {
      const url = new URL(window.location.href);
      url.searchParams.delete('p');
      url.searchParams.delete('invite');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      replaceWorkspaceHistoryEntry(nextUrl);
      recordCommittedLocation();
    };
    cleanInvitationQuery();
    api.post(acceptPath, { token, ...(invitationRef.current?.boardId ? { boardId: invitationRef.current.boardId } : {}) }).then((result) => {
      const acceptedId = result?.boardId;
      if (acceptedId) {
        clearEditorLinkInvitation();
        // Reload after acceptance so the shared read starts after membership
        // exists. This also removes the one-time token from the URL.
        window.location.replace(getSharedBoardPath(acceptedId));
        return;
      }
      clearEditorLinkInvitation();
      setInviteNotice('Invitation accepted.');
      setSharingModalMode('shared'); setSharedModalOpen(true);
    }).catch((error) => {
      clearEditorLinkInvitation();
      setInviteNotice(error.message || 'Invitation is invalid or expired.');
      setSharingModalMode('shared'); setSharedModalOpen(true);
    });
  }, [authState, recordCommittedLocation, setCurrentBoardId, invitationRef, inviteHandledRef, inviteTokenRef, setInviteNotice, setSharingModalMode, setSharedModalOpen]);
  const undo = useCallback(() => {
    if (drawingMode || historyReadOnly) return false;
    const started = coordinatorUndo?.() === true;
    if (!started && operationCoordinator.historyBlockMessage) setItemActionNotice(operationCoordinator.historyBlockMessage);
    return started;
  }, [coordinatorUndo, drawingMode, historyReadOnly, operationCoordinator, setItemActionNotice]);
  const redo = useCallback(() => {
    if (drawingMode || historyReadOnly) return false;
    const started = coordinatorRedo?.() === true;
    if (!started && operationCoordinator.historyBlockMessage) setItemActionNotice(operationCoordinator.historyBlockMessage);
    return started;
  }, [coordinatorRedo, drawingMode, historyReadOnly, operationCoordinator, setItemActionNotice]);
  const beginContentInteraction = useCallback((interaction: any) => operationCoordinator.beginInteraction({
    boardKey: coordinatorBoardKey, actorIdentity: operationActorIdentity, interaction
  }), [coordinatorBoardKey, operationActorIdentity, operationCoordinator]);
  const endContentInteraction = useCallback((token: any) => operationCoordinator.endInteraction(token), [operationCoordinator]);

  return {
    beginContentInteraction, endContentInteraction, undo, redo, handleRefresh
  };
}
