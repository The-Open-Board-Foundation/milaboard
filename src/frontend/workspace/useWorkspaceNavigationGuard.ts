import { getWorkspaceHistoryMarker, initializeWorkspaceHistoryEntry } from '../lib/workspaceHistory';
import { useRef, useCallback } from 'react';
import { getSettingsTabFromPath } from '../lib/routes';
import { useEditorNavigationGuard } from '../features/navigation/useEditorNavigationGuard';

interface WorkspaceNavigationGuardOptions {
  stateRef: React.RefObject<any>;
  setRefreshMessage: React.Dispatch<React.SetStateAction<string>>;
  finishActiveEditor: any;
}

export function useWorkspaceNavigationGuard({
  stateRef, setRefreshMessage, finishActiveEditor
}: WorkspaceNavigationGuardOptions) {
  const filePreviewNavigationRef = useRef<any>(null);
  const popStateRequestRef = useRef(0);
  const pendingHistoryRollbackRef = useRef<any>(null);
  const workspaceHistoryInitializedRef = useRef<true | null>(null);
  if (workspaceHistoryInitializedRef.current === null) {
    initializeWorkspaceHistoryEntry();
    workspaceHistoryInitializedRef.current = true;
  }
  const lastBoardPathRef = useRef((() => getSettingsTabFromPath() ? null : window.location.pathname)());
  const committedLocationRef = useRef({
    url: `${window.location.pathname}${window.location.search}${window.location.hash}`,
    state: window.history.state,
    marker: getWorkspaceHistoryMarker()
  });
  const navigationScope = useCallback(() => {
    const current: any = stateRef.current;
    return `${current?.actorIdentity || ''}\u0000${current?.boardKey || ''}`;
  }, [stateRef]);
  const navigationEditorScope = useCallback(() => {
    const current: any = stateRef.current;
    if (!current?.stableBoardId) return null;
    return current.namespace === 'shared' ? `shared:${current.stableBoardId}` : current.stableBoardId;
  }, [stateRef]);
  const reportNavigationBlocked = useCallback((message: any) => setRefreshMessage(message), [setRefreshMessage]);
  const clearNavigationMessage = useCallback(() => setRefreshMessage(''), [setRefreshMessage]);
  const boardTitleEditRef = useRef<{ editing: boolean; pendingSave?: Promise<boolean> }>({ editing: false });
  const onBoardTitleEditingChange = useCallback((editing: boolean, pendingSave?: Promise<boolean>) => {
    boardTitleEditRef.current = { editing, pendingSave };
  }, []);
  const finishEditorForNavigation = useCallback(async (scope: string | null) => {
    const { pendingSave } = boardTitleEditRef.current;
    if (pendingSave) {
      const source = navigationScope();
      if (!(await pendingSave) || source !== navigationScope()) return false;
    }
    if (boardTitleEditRef.current.editing) return false;
    return finishActiveEditor(scope);
  }, [finishActiveEditor, navigationScope]);
  const editorNavigation = useEditorNavigationGuard({
    finishActiveEditor: finishEditorForNavigation,
    getScope: navigationScope,
    getFinishScope: navigationEditorScope,
    onBlocked: reportNavigationBlocked
  });
  const { prepare: prepareEditorNavigationTicket, isCurrent: isEditorNavigationCurrent } = editorNavigation;
  const recordCommittedLocation = useCallback((state = window.history.state) => {
    committedLocationRef.current = {
      url: `${window.location.pathname}${window.location.search}${window.location.hash}`,
      state,
      marker: getWorkspaceHistoryMarker(state)
    };
    window.dispatchEvent(new Event('milaboard:navigation-committed'));
  }, []);

  return {
    recordCommittedLocation, prepareEditorNavigationTicket, isEditorNavigationCurrent, clearNavigationMessage,
    filePreviewNavigationRef, lastBoardPathRef, pendingHistoryRollbackRef, navigationScope, popStateRequestRef,
    committedLocationRef, boardTitleEditRef, onBoardTitleEditingChange
  };
}
