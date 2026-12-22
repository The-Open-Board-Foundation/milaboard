import { findBoardReference, sharedShortcutPath } from '../lib/boardReferences';
import { isSharedBoardShortcut } from '../../shared/domain/sharedBoardShortcut';
import { getWorkspaceHistoryMarker, pushWorkspaceHistoryEntry, replaceWorkspaceHistoryEntry, startWorkspaceHistorySession } from '../lib/workspaceHistory';
import { useEffect, useCallback } from 'react';
import { getBoardIdFromPath, getBoardPathForId, getInvitationFromPath, getSharedBoardIdFromPath, getSharedBoardPath, isFilePreviewPath, getSettingsTabFromPath } from '../lib/routes';
import { usePrepareBoardNavigation } from '../features/navigation/usePrepareBoardNavigation';

interface WorkspaceNavigationOptions {
  homeBoardId: any;
  lastBoardPathRef: React.RefObject<string | null>;
  recordCommittedLocation: (state?: any) => void;
  pendingHistoryRollbackRef: React.RefObject<any>;
  navigationScope: () => string;
  popStateRequestRef: React.RefObject<number>;
  committedLocationRef: React.RefObject<{ url: string; state: any; marker: any; }>;
  prepareEditorNavigationTicket: () => Promise<{ requestId: number; scope: any; } | null>;
  isEditorNavigationCurrent: (ticket: any) => boolean;
  filePreviewNavigationRef: React.RefObject<any>;
  setIsSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setRefreshMessage: React.Dispatch<React.SetStateAction<string>>;
  setSettingsTab: React.Dispatch<React.SetStateAction<string>>;
  setSharedBoardMode: React.Dispatch<React.SetStateAction<boolean>>;
  setCurrentBoardId: React.Dispatch<React.SetStateAction<string>>;
  stateRef: React.RefObject<any>;
  operationCoordinator: any;
  sharedBoardMode: boolean;
  dismissFilePreviewForNavigation: () => void;
}

export function useWorkspaceNavigation({
  homeBoardId, lastBoardPathRef, recordCommittedLocation, pendingHistoryRollbackRef, navigationScope,
  popStateRequestRef, committedLocationRef, prepareEditorNavigationTicket, isEditorNavigationCurrent,
  filePreviewNavigationRef, setIsSettingsOpen, setRefreshMessage, setSettingsTab, setSharedBoardMode,
  setCurrentBoardId, stateRef, operationCoordinator, sharedBoardMode, dismissFilePreviewForNavigation
}: WorkspaceNavigationOptions) {
  // Once the session is known, give the root route its account-specific home URL.
  useEffect(() => {
    if (!homeBoardId) return;
    if (getSettingsTabFromPath()) return;
    if (isFilePreviewPath()) return;
    if (getInvitationFromPath()) return;
    const currentPath = window.location.pathname;
    const isBoardSlugPath = /^\/[^/]+\/[^/]+/.test(currentPath) && !currentPath.startsWith('/account/');
    if (isBoardSlugPath) {
      lastBoardPathRef.current = currentPath;
      return;
    }

    const normalizedPath = getBoardPathForId(getBoardIdFromPath(), undefined, homeBoardId);
    lastBoardPathRef.current = normalizedPath;
    replaceWorkspaceHistoryEntry(normalizedPath);
    recordCommittedLocation();
  }, [homeBoardId, lastBoardPathRef, recordCommittedLocation]);

  useEffect(() => {
    const handlePopState = (event: any) => {
      const requested = {
        url: `${window.location.pathname}${window.location.search}${window.location.hash}`,
        state: event.state,
        marker: getWorkspaceHistoryMarker(event.state)
      };
      const isStillAtRequestedEntry = () => {
        if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== requested.url) return false;
        const currentMarker = getWorkspaceHistoryMarker(window.history.state);
        if (requested.marker) return currentMarker?.sessionId === requested.marker.sessionId
          && currentMarker.index === requested.marker.index;
        try { return JSON.stringify(window.history.state) === JSON.stringify(requested.state); }
        catch { return false; }
      };
      const pendingRollbacks = pendingHistoryRollbackRef.current || [];
      const rollbackIndex = pendingRollbacks.findIndex((rollback: any) => requested.url === rollback.url
        && requested.marker?.sessionId === rollback.marker?.sessionId
        && requested.marker?.index === rollback.marker?.index);
      if (rollbackIndex >= 0) {
        const [rollback] = pendingRollbacks.splice(rollbackIndex, 1);
        if (navigationScope() === rollback.sourceScope) return;
      }
      pendingHistoryRollbackRef.current = pendingRollbacks;
      const requestId = ++popStateRequestRef.current;
      const previous = committedLocationRef.current;
      const sourceScope = navigationScope();
      void (async () => {
        const ticket = await prepareEditorNavigationTicket();
        if (requestId !== popStateRequestRef.current) return;
        if (!ticket || !isEditorNavigationCurrent(ticket)) {
          if (!isStillAtRequestedEntry() || navigationScope() !== sourceScope) return;
          const sourceMarker = previous.marker;
          const destinationMarker = requested.marker;
          if (sourceMarker && destinationMarker
              && sourceMarker.sessionId === destinationMarker.sessionId
              && sourceMarker.index !== destinationMarker.index) {
            pendingHistoryRollbackRef.current = [...(pendingHistoryRollbackRef.current || []), {
              url: previous.url,
              marker: sourceMarker,
              sourceScope
            }];
            window.history.go(sourceMarker.index - destinationMarker.index);
          } else {
            // Legacy entries have no reliable traversal index. Keep the app URL
            // aligned with the board that remains mounted.
            window.history.replaceState(previous.state, '', previous.url);
          }
          return;
        }
        if (!isStillAtRequestedEntry()) return;
        if (!requested.marker) {
          const marker = startWorkspaceHistorySession(requested.url, requested.state);
          requested.state = window.history.state;
          requested.marker = marker;
        }
        if (filePreviewNavigationRef.current?.handlePopState(requested.state)) {
          setIsSettingsOpen(false);
          setRefreshMessage('');
          committedLocationRef.current = requested;
          window.dispatchEvent(new Event('milaboard:navigation-committed'));
          return;
        }
        const nextSettingsTab = getSettingsTabFromPath();
        if (nextSettingsTab) {
          setSettingsTab(nextSettingsTab);
          setIsSettingsOpen(true);
          setRefreshMessage('');
          committedLocationRef.current = requested;
          window.dispatchEvent(new Event('milaboard:navigation-committed'));
          return;
        }

        const nextBoardId = getBoardIdFromPath();
        setSharedBoardMode(Boolean(getSharedBoardIdFromPath() || getInvitationFromPath()));
        lastBoardPathRef.current = window.location.pathname === '/' ? getBoardPathForId('home', undefined, homeBoardId) : window.location.pathname;
        setIsSettingsOpen(false);
        setCurrentBoardId(nextBoardId);
        setRefreshMessage('');
        committedLocationRef.current = requested;
        window.dispatchEvent(new Event('milaboard:navigation-committed'));
      })();
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      popStateRequestRef.current += 1;
      window.removeEventListener('popstate', handlePopState);
    };
  }, [committedLocationRef, filePreviewNavigationRef, homeBoardId, isEditorNavigationCurrent, lastBoardPathRef, navigationScope, pendingHistoryRollbackRef, popStateRequestRef, prepareEditorNavigationTicket, setCurrentBoardId, setIsSettingsOpen, setRefreshMessage, setSettingsTab, setSharedBoardMode]);

  const prepareBoardNavigation = usePrepareBoardNavigation({
    stateRef, operationCoordinator, prepareEditorNavigationTicket, isEditorNavigationCurrent,
    onBlocked: setRefreshMessage
  });
  const openBoard = useCallback(async (boardId: any) => {
    const current = await prepareBoardNavigation(boardId);
    if (!current) return false;
    const reference = findBoardReference(current.allItems, boardId);
    if (isSharedBoardShortcut(reference)) {
      const path = sharedShortcutPath(reference);
      if (!path) {
        setRefreshMessage('Board is not available.');
        return false;
      }
      window.location.assign(path);
      return true;
    }
    const boardTitle = boardId === 'home'
      ? 'Home'
      : current.allItems.find((item: any) => item.id === boardId && item.type === 'board')?.data?.label
        || current.allItems.find((item: any) => item.type === 'shortcut' && item.data.targetBoardId === boardId)?.data?.label
        || current.breadcrumbs.find((crumb: any) => crumb.id === boardId)?.title
        || 'Board';
    const nextPath = sharedBoardMode ? getSharedBoardPath(boardId) : getBoardPathForId(boardId, boardTitle, current.homeBoardId);
    dismissFilePreviewForNavigation();
    lastBoardPathRef.current = nextPath;
    setRefreshMessage('');
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setIsSettingsOpen(false);
    setCurrentBoardId(boardId);
    return true;
  }, [dismissFilePreviewForNavigation, lastBoardPathRef, prepareBoardNavigation, recordCommittedLocation, setCurrentBoardId, setIsSettingsOpen, setRefreshMessage, sharedBoardMode]);

  const openHomeBoard = useCallback(async () => {
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
    dismissFilePreviewForNavigation();
    if (!homeBoardId) {
      window.location.assign('/');
      return true;
    }
    setSharedBoardMode(false);
    const nextPath = getBoardPathForId('home', undefined, homeBoardId);
    lastBoardPathRef.current = nextPath;
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setRefreshMessage('');
    setIsSettingsOpen(false);
    setCurrentBoardId('home');
    return true;
  }, [dismissFilePreviewForNavigation, homeBoardId, isEditorNavigationCurrent, lastBoardPathRef, prepareEditorNavigationTicket, recordCommittedLocation, setCurrentBoardId, setIsSettingsOpen, setRefreshMessage, setSharedBoardMode]);
  const openWorkspaceBoard = useCallback((boardId: any) => {
    if (sharedBoardMode && (boardId === 'home' || boardId === homeBoardId)) return openHomeBoard();
    return openBoard(boardId);
  }, [homeBoardId, openBoard, openHomeBoard, sharedBoardMode]);

  return {
    prepareBoardNavigation, openWorkspaceBoard, openHomeBoard, openBoard
  };
}
