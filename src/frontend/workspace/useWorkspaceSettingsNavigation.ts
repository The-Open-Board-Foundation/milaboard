import { pushWorkspaceHistoryEntry } from '../lib/workspaceHistory';
import { useCallback } from 'react';
import { getBoardPathForId, getSharedBoardPath, isFilePreviewPath, getSettingsTabFromPath, settingsTabToPath } from '../lib/routes';

interface WorkspaceSettingsNavigationOptions {
  isAccountMenuOpen: boolean;
  accountTriggerRef: React.RefObject<any>;
  prepareEditorNavigationTicket: () => Promise<{ requestId: number; scope: any; } | null>;
  isEditorNavigationCurrent: (ticket: any) => boolean;
  lastBoardPathRef: React.RefObject<string | null>;
  filePreviewReturnPath: any;
  sharedBoardMode: boolean;
  currentBoardId: string;
  breadcrumbs: any;
  homeBoardId: any;
  dismissFilePreviewForNavigation: () => void;
  recordCommittedLocation: (state?: any) => void;
  setRefreshMessage: React.Dispatch<React.SetStateAction<string>>;
  setSettingsTab: React.Dispatch<React.SetStateAction<string>>;
  settingsTriggerRef: React.RefObject<HTMLElement | null>;
  setIsSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsAccountMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useWorkspaceSettingsNavigation({
  isAccountMenuOpen, accountTriggerRef, prepareEditorNavigationTicket, isEditorNavigationCurrent,
  lastBoardPathRef, filePreviewReturnPath, sharedBoardMode, currentBoardId, breadcrumbs, homeBoardId,
  dismissFilePreviewForNavigation, recordCommittedLocation, setRefreshMessage, setSettingsTab, settingsTriggerRef,
  setIsSettingsOpen, setIsAccountMenuOpen
}: WorkspaceSettingsNavigationOptions) {
  const openSettings = useCallback(async (tab = 'account') => {
    const active = document.activeElement;
    const trigger = isAccountMenuOpen ? accountTriggerRef.current : active;
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
    const currentSettingsTab = getSettingsTabFromPath();
    if (!currentSettingsTab) {
      const sourcePath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      lastBoardPathRef.current = filePreviewReturnPath || (isFilePreviewPath()
        ? (sharedBoardMode
          ? getSharedBoardPath(currentBoardId)
          : getBoardPathForId(currentBoardId, breadcrumbs[breadcrumbs.length - 1]?.title, homeBoardId))
        : window.location.pathname === '/'
          ? getBoardPathForId('home', undefined, homeBoardId)
          : sourcePath);
    }

    dismissFilePreviewForNavigation();
    const nextPath = (settingsTabToPath as any)[tab] || settingsTabToPath.account;
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setRefreshMessage('');
    setSettingsTab(tab);
    settingsTriggerRef.current = trigger instanceof HTMLElement && trigger !== document.body ? trigger : accountTriggerRef.current;
    setIsSettingsOpen(true);
    setIsAccountMenuOpen(false);
    return true;
  }, [accountTriggerRef, breadcrumbs, currentBoardId, dismissFilePreviewForNavigation, filePreviewReturnPath, homeBoardId, isAccountMenuOpen, isEditorNavigationCurrent, lastBoardPathRef, prepareEditorNavigationTicket, recordCommittedLocation, setIsAccountMenuOpen, setIsSettingsOpen, setRefreshMessage, setSettingsTab, settingsTriggerRef, sharedBoardMode]);

  const changeSettingsTab = useCallback(async (tab: any) => {
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
    const nextPath = (settingsTabToPath as any)[tab] || settingsTabToPath.account;
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setSettingsTab(tab);
    setRefreshMessage('');
    return true;
  }, [isEditorNavigationCurrent, prepareEditorNavigationTicket, recordCommittedLocation, setRefreshMessage, setSettingsTab]);

  const closeSettings = useCallback(async () => {
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
    pushWorkspaceHistoryEntry(lastBoardPathRef.current || getBoardPathForId(currentBoardId, undefined, homeBoardId));
    recordCommittedLocation();
    setIsSettingsOpen(false);
    setRefreshMessage('');
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        const opener = settingsTriggerRef.current;
        (opener?.isConnected ? opener : accountTriggerRef.current)?.focus({ preventScroll: true });
      }
    });
    return true;
  }, [accountTriggerRef, currentBoardId, homeBoardId, isEditorNavigationCurrent, lastBoardPathRef, prepareEditorNavigationTicket, recordCommittedLocation, setIsSettingsOpen, setRefreshMessage, settingsTriggerRef]);

  return {
    closeSettings, changeSettingsTab, openSettings
  };
}
