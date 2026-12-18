import { useRef, useEffect, useCallback } from 'react';
import { getBoardPathForId, isFilePreviewPath } from '../lib/routes';
import type { useWorkspaceModals } from './useWorkspaceModals';

interface WorkspaceQuickNotesOptions {
  prepareEditorNavigationTicket: () => Promise<{ requestId: number; scope: any; } | null>;
  isEditorNavigationCurrent: (ticket: any) => boolean;
  stateRef: React.RefObject<any>;
  authUserId: any;
  operationCoordinator: any;
  workspaceMountedRef: React.RefObject<boolean>;
  setRefreshMessage: React.Dispatch<React.SetStateAction<string>>;
  lastBoardPathRef: React.RefObject<string | null>;
  homeBoardId: any;
  quickNotesOpenRef: React.RefObject<boolean>;
  quickNotesStateRef: ReturnType<typeof useWorkspaceModals>['quickNotesStateRef'];
  refreshQuickNotes: () => Promise<void>;
  isQuickNotesOpen: boolean;
}

export function useWorkspaceQuickNotes({
  prepareEditorNavigationTicket, isEditorNavigationCurrent, stateRef, authUserId, operationCoordinator,
  workspaceMountedRef, setRefreshMessage, lastBoardPathRef, homeBoardId, quickNotesOpenRef, quickNotesStateRef,
  refreshQuickNotes, isQuickNotesOpen
}: WorkspaceQuickNotesOptions) {
  const openQuickNotesCapture = useCallback(async () => {
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
    const initial: any = stateRef.current;
    if (!initial || initial.actorId !== authUserId || !initial.boardLoaded) return false;
    const actor = initial.actorId;
    const sourceBoardKey = initial.boardKey;
    const sourceStableId = initial.stableBoardId;
    const sourceRequestId = operationCoordinator.getBoard(sourceBoardKey)?.requestId;
    await operationCoordinator.flush();
    const current: any = stateRef.current;
    if (!workspaceMountedRef.current || !isEditorNavigationCurrent(ticket)
        || current?.actorId !== actor || current?.boardKey !== sourceBoardKey
        || current?.stableBoardId !== sourceStableId || !current?.boardLoaded || current?.loadedBoardKey !== sourceBoardKey
        || operationCoordinator.getBoard(sourceBoardKey)?.requestId !== sourceRequestId
        || operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
      setRefreshMessage(operationCoordinator.error || 'Finish saving board changes before opening Quick Notes.');
      return false;
    }
    const currentPath = isFilePreviewPath() ? (lastBoardPathRef.current || '') : `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const validBoardPath = currentPath === '/' || /^\/(?:shared\/[0-9A-Za-z_-]{1,128}|[0-9A-Za-z_-]{1,128}\/[a-z0-9-]+)(?:[?#].*)?$/.test(currentPath);
    const returnTo = validBoardPath ? currentPath : getBoardPathForId('home', undefined, homeBoardId);
    window.location.assign(`/quick-notes?returnTo=${encodeURIComponent(returnTo)}`);
    return true;
  }, [authUserId, homeBoardId, isEditorNavigationCurrent, lastBoardPathRef, operationCoordinator, prepareEditorNavigationTicket, setRefreshMessage, stateRef, workspaceMountedRef]);

  const transferQuickNote = useCallback(async (item: any, point: any) => {
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
    const initial: any = stateRef.current;
    if (!initial || initial.actorId !== authUserId || !initial.boardLoaded || !quickNotesOpenRef.current) return false;
    const actor = initial.actorId;
    const boardKey = initial.boardKey;
    const stableId = initial.stableBoardId;
    const requestId = operationCoordinator.getBoard(boardKey)?.requestId;
    const isCurrent = () => {
      const live: any = stateRef.current;
      const source = quickNotesStateRef.current.items.find((candidate: any) => candidate.id === item.id);
      return Boolean(workspaceMountedRef.current && quickNotesOpenRef.current && live?.actorId === actor
        && live?.boardKey === boardKey && live?.stableBoardId === stableId && live?.boardLoaded
        && live?.loadedBoardKey === boardKey && source?.revision === item.revision
        && operationCoordinator.getBoard(boardKey)?.requestId === requestId);
    };
    if (!isCurrent()) return false;
    setRefreshMessage('');
    await operationCoordinator.transferQuickNote(boardKey, item.id, item.revision, {
      x: point.x, y: point.y, section: 'canvas', isCurrent
    });
    await refreshQuickNotes();
    return true;
  }, [authUserId, isEditorNavigationCurrent, operationCoordinator, prepareEditorNavigationTicket, quickNotesOpenRef, quickNotesStateRef, refreshQuickNotes, setRefreshMessage, stateRef, workspaceMountedRef]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void refreshQuickNotes(); };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refreshQuickNotes]);

  useEffect(() => {
    if (!isQuickNotesOpen) return undefined;
    void refreshQuickNotes();
    const refresh = () => { if (document.visibilityState === 'visible') void refreshQuickNotes(); };
    const timer = window.setInterval(refresh, 30000);
    return () => {
      window.clearInterval(timer);
    };
  }, [isQuickNotesOpen, refreshQuickNotes]);

  const quickNotesVersionRef = useRef(operationCoordinator.quickNotesVersion);
  useEffect(() => {
    if (quickNotesVersionRef.current === operationCoordinator.quickNotesVersion) return;
    quickNotesVersionRef.current = operationCoordinator.quickNotesVersion;
    void refreshQuickNotes();
  }, [operationCoordinator.quickNotesVersion, refreshQuickNotes]);

  return {
    openQuickNotesCapture, transferQuickNote
  };
}
