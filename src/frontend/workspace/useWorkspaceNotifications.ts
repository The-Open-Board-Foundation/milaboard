import { remoteBoardUrl } from '../../shared/domain/sharedBoardShortcut';
import type { useColumnDisplay } from '../../cards/column/useColumnDisplay';
import { findCardPlacement } from '../features/boards/cardPlacements';
import type { NestedSelection } from '../tools/toolContext';
import { pushWorkspaceHistoryEntry } from '../lib/workspaceHistory';
import { useEffect, useCallback } from 'react';
import { getBoardPathForId, getSharedBoardPath } from '../lib/routes';
import { useDesktopNotifications } from '../features/notifications/useDesktopNotifications';
import { escapeNotificationSelector, resolveMentionTarget } from './workspaceMentions';
import type { useWorkspaceModals } from './useWorkspaceModals';
import type { useWorkspacePreferences } from './useWorkspacePreferences';

interface WorkspaceNotificationsOptions {
  setPendingTaskNotification: React.Dispatch<any>;
  taskNotificationNavigationRef: React.RefObject<number>;
  setPendingMentionNotification: React.Dispatch<React.SetStateAction<null>>;
  mentionNotificationNavigationRef: React.RefObject<number>;
  prepareBoardNavigation: (boardId: any) => Promise<any>;
  dismissFilePreviewForNavigation: () => void;
  lastBoardPathRef: React.RefObject<string | null>;
  setRefreshMessage: React.Dispatch<React.SetStateAction<string>>;
  recordCommittedLocation: (state?: any) => void;
  setSharedBoardMode: React.Dispatch<React.SetStateAction<boolean>>;
  setIsSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsNotificationsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setCurrentBoardId: React.Dispatch<React.SetStateAction<string>>;
  pendingTaskNotification: any;
  handledTaskNotificationRef: React.RefObject<number>;
  boardLoaded: boolean;
  loadedBoardKey: any;
  coordinatorBoardKey: string;
  stableBoardId: string;
  allItems: any;
  setEditingItemId: React.Dispatch<any>;
  setIsUnsortedOpen: (value: boolean) => void;
  setSelectedItemIds: React.Dispatch<any>;
  setNestedSelection: React.Dispatch<React.SetStateAction<NestedSelection | null>>;
  columnDisplay: ReturnType<typeof useColumnDisplay>;
  centerOnItem: (item: any, gridSize: any, point?: any) => void;
  gridSize: number;
  pendingMentionNotification: null;
  handledMentionNotificationRef: React.RefObject<number>;
  markNotificationAsRead: (item: any) => Promise<boolean>;
  notificationActorKey: any;
  notifications: ReturnType<typeof useWorkspaceModals>['notifications'];
  authState: any;
  userSettings: ReturnType<typeof useWorkspacePreferences>['userSettings'];
  isSettingsOpen: boolean;
  sharedModalOpen: boolean;
  isSearchOpen: boolean;
  isTrashOpen: boolean;
  isKeyboardShortcutsOpen: boolean;
  isAccountMenuOpen: boolean;
  drawingMode: any;
  presentationActive: boolean;
  presentationFocusItem: { item: any; containerId: any; } | null;
  isNotificationsOpen: boolean;
  setIsQuickNotesOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useWorkspaceNotifications({
  setPendingTaskNotification, taskNotificationNavigationRef, setPendingMentionNotification,
  mentionNotificationNavigationRef, prepareBoardNavigation, dismissFilePreviewForNavigation, lastBoardPathRef,
  setRefreshMessage, recordCommittedLocation, setSharedBoardMode, setIsSettingsOpen, setIsNotificationsOpen,
  setCurrentBoardId, pendingTaskNotification, handledTaskNotificationRef, boardLoaded, loadedBoardKey,
  coordinatorBoardKey, stableBoardId, allItems, setEditingItemId, setIsUnsortedOpen, setSelectedItemIds,
  setNestedSelection, columnDisplay, centerOnItem, gridSize, pendingMentionNotification,
  handledMentionNotificationRef, markNotificationAsRead, notificationActorKey, notifications, authState,
  userSettings, isSettingsOpen, sharedModalOpen, isSearchOpen, isTrashOpen, isKeyboardShortcutsOpen,
  isAccountMenuOpen, drawingMode, presentationActive, presentationFocusItem, isNotificationsOpen,
  setIsQuickNotesOpen
}: WorkspaceNotificationsOptions) {
  function isValidMentionNotification(notification: any) {
    const { itemId, contextType, contextId, threadId } = notification;
    if (typeof itemId !== 'string' || !itemId || !['item', 'task', 'comment'].includes(contextType)) return false;
    if (contextType === 'item') return true;
    if (typeof contextId !== 'string' || !contextId) return false;
    return contextType === 'task' || (typeof threadId === 'string' && Boolean(threadId));
  }

  const openNotificationBoard = useCallback(async (notification: any) => {
    if (notification?.remoteUrl) {
      const url = remoteBoardUrl(notification.remoteUrl, (import.meta.env?.DEV as boolean | undefined) === true);
      if (!url) return false;
      window.open(url, '_blank', 'noopener,noreferrer');
      return true;
    }
    function queueNotificationTarget(boardId: string) {
      if ((notification?.type === 'task-reminder' || notification?.type === 'task-assignment')
          && typeof notification.itemId === 'string' && notification.itemId
          && typeof notification.taskId === 'string' && notification.taskId) {
        setPendingTaskNotification({ requestId: ++taskNotificationNavigationRef.current, boardId, itemId: notification.itemId, taskId: notification.taskId });
      }
      if (notification?.type === 'mention') {
        setPendingMentionNotification({
          ...notification,
          requestId: ++mentionNotificationNavigationRef.current
        });
      }
    }

    const boardId = notification?.boardId;
    if (typeof boardId !== 'string' || !boardId) return false;
    if (notification.type === 'mention' && !isValidMentionNotification(notification)) return false;
    const current = await prepareBoardNavigation(boardId);
    if (!current) return false;
    const targetIsShared = notification.shared === true;
    const nextPath = targetIsShared
      ? getSharedBoardPath(boardId)
      : getBoardPathForId(boardId, notification.boardTitle || 'Board', current.homeBoardId);
    dismissFilePreviewForNavigation();
    lastBoardPathRef.current = nextPath;
    setRefreshMessage('');
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setSharedBoardMode(targetIsShared);
    setIsSettingsOpen(false);
    setIsNotificationsOpen(false);
    setCurrentBoardId(boardId);
    queueNotificationTarget(boardId);
    return true;
  }, [dismissFilePreviewForNavigation, lastBoardPathRef, mentionNotificationNavigationRef, prepareBoardNavigation, recordCommittedLocation, setCurrentBoardId, setIsNotificationsOpen, setIsSettingsOpen, setPendingMentionNotification, setPendingTaskNotification, setRefreshMessage, setSharedBoardMode, taskNotificationNavigationRef]);

  useEffect(() => {
    const target: any = pendingTaskNotification;
    if (!target || handledTaskNotificationRef.current === target.requestId
        || !boardLoaded || loadedBoardKey !== coordinatorBoardKey || stableBoardId !== target.boardId) return;
    // A missing todo or task is terminal only after this board's data has loaded.
    // Until then, keep the request pending so the next committed board snapshot can retry it.
    handledTaskNotificationRef.current = target.requestId;
    const placement = findCardPlacement(allItems, target.itemId, card => card.type === 'todo');
    const todo = placement?.card;
    const containingColumn = placement?.parent;
    const task = todo?.data?.tasks?.find((entry: any) => entry?.id === target.taskId);
    if (!todo || !task) return;
    const section = containingColumn?.section || todo.section;
    requestAnimationFrame(() => {
      setEditingItemId(null);
      if (section === 'unsorted') {
        setIsUnsortedOpen(true);
        setSelectedItemIds([containingColumn?.id || todo.id]);
        setNestedSelection(containingColumn ? { columnId: containingColumn.id, cardId: todo.id } : null);
      } else if (containingColumn) {
        columnDisplay.revealColumn(containingColumn.id);
        setSelectedItemIds([containingColumn.id]);
        setNestedSelection({ columnId: containingColumn.id, cardId: todo.id });
        centerOnItem(containingColumn, gridSize);
      } else {
        setNestedSelection(null);
        setSelectedItemIds([todo.id]);
        centerOnItem(todo, gridSize);
      }
      requestAnimationFrame(() => {
        const row = document.querySelector(`[data-todo-owner-id="${escapeNotificationSelector(todo.id)}"][data-todo-task-id="${escapeNotificationSelector(task.id)}"]`);
        row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
    });
  }, [allItems, boardLoaded, centerOnItem, columnDisplay, coordinatorBoardKey, gridSize, handledTaskNotificationRef, loadedBoardKey, pendingTaskNotification, setEditingItemId, setIsUnsortedOpen, setNestedSelection, setSelectedItemIds, stableBoardId]);

  useEffect(() => {
    const target: any = pendingMentionNotification;
    if (!target || handledMentionNotificationRef.current === target.requestId
        || !boardLoaded || loadedBoardKey !== coordinatorBoardKey || stableBoardId !== target.boardId) return;
    handledMentionNotificationRef.current = target.requestId;
    const mention = resolveMentionTarget(allItems, target);
    if (!mention) return;
    const { host, containingColumn, task } = mention;
    const section = containingColumn?.section || host.section;
    requestAnimationFrame(() => {
      setEditingItemId(null);
      if (containingColumn) {
        if (section === 'unsorted') setIsUnsortedOpen(true);
        else columnDisplay.revealColumn(containingColumn.id);
        setSelectedItemIds([containingColumn.id]);
        setNestedSelection({ columnId: containingColumn.id, cardId: host.id });
        if (section !== 'unsorted') centerOnItem(containingColumn, gridSize);
      } else {
        if (section === 'unsorted') setIsUnsortedOpen(true);
        setSelectedItemIds([host.id]);
        setNestedSelection(null);
        if (section !== 'unsorted') centerOnItem(host, gridSize);
      }

      requestAnimationFrame(() => {
        if (task) {
          document.querySelector(`[data-todo-owner-id="${escapeNotificationSelector(host.id)}"][data-todo-task-id="${escapeNotificationSelector(task.id)}"]`)
            ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
        if (target.contextType !== 'comment') return;
        const thread = document.querySelector(`[data-comment-thread-id="${escapeNotificationSelector(target.threadId)}"]`);
        const trigger = thread?.querySelector('[data-comment-pin-trigger]');
        if (trigger instanceof HTMLElement && trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
        requestAnimationFrame(() => {
          document.querySelector(`[data-comment-thread-id="${escapeNotificationSelector(target.threadId)}"][data-comment-message-id="${escapeNotificationSelector(target.contextId)}"]`)
            ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        });
      });
    });
  }, [allItems, boardLoaded, centerOnItem, columnDisplay, coordinatorBoardKey, gridSize, handledMentionNotificationRef, loadedBoardKey, pendingMentionNotification, setEditingItemId, setIsUnsortedOpen, setNestedSelection, setSelectedItemIds, stableBoardId]);

  const markNotificationRead = useCallback(async (item: any) => {
    const marked = await markNotificationAsRead(item);
    if (!marked && notificationActorKey) setRefreshMessage('The notification could not be marked as read.');
    return marked;
  }, [markNotificationAsRead, notificationActorKey, setRefreshMessage]);

  function getDesktopNotificationOptions(): Parameters<typeof useDesktopNotifications>[0] {
    return {
      actorKey: notificationActorKey,
      items: notifications.desktopItems,
      status: notifications.status,
      settingsLoaded: Boolean(authState?.settings),
      preferences: userSettings.notifications,
      onNavigate: openNotificationBoard,
      onMarkRead: markNotificationRead
    };
  }

  useDesktopNotifications(getDesktopNotificationOptions());

  useEffect(() => {
    const closeNotifications = isSettingsOpen || sharedModalOpen || isSearchOpen || isTrashOpen || isKeyboardShortcutsOpen
      || isAccountMenuOpen || drawingMode || presentationActive || presentationFocusItem;
    const closeQuickNotes = isNotificationsOpen || isSettingsOpen || sharedModalOpen || isSearchOpen || isTrashOpen
      || isKeyboardShortcutsOpen || isAccountMenuOpen || drawingMode || presentationActive || presentationFocusItem;
    if (!closeNotifications && !closeQuickNotes) return undefined;
    const frame = requestAnimationFrame(() => {
      if (closeNotifications) setIsNotificationsOpen(false);
      if (closeQuickNotes) setIsQuickNotesOpen(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [drawingMode, isAccountMenuOpen, isKeyboardShortcutsOpen, isNotificationsOpen, isSearchOpen, isSettingsOpen, isTrashOpen, presentationActive, presentationFocusItem, setIsNotificationsOpen, setIsQuickNotesOpen, sharedModalOpen]);

  return {
    openNotificationBoard, markNotificationRead
  };
}
