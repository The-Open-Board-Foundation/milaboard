import { useState, useRef, useLayoutEffect, useCallback } from 'react';
import { getSettingsTabFromPath } from '../lib/routes';
import { useNotifications } from '../features/notifications/useNotifications';
import { useQuickNotes } from '../features/quick-notes/useQuickNotes';

interface WorkspaceModalsOptions {
  notificationActorKey: any;
}

export function useWorkspaceModals({
  notificationActorKey
}: WorkspaceModalsOptions) {
  const [contextMenu, setContextMenu] = useState<any>({ visible: false, x: 0, y: 0, itemId: null, columnId: null });
  const [isMoreToolbarOpen, setIsMoreToolbarOpen] = useState(false);
  const [isMoreToolbarDragging, setIsMoreToolbarDragging] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isQuickNotesOpen, setIsQuickNotesOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchLaunch, setSearchLaunch] = useState<any>(null);
  const [isKeyboardShortcutsOpen, setIsKeyboardShortcutsOpen] = useState(false);
  const closeKeyboardShortcuts = useCallback(() => setIsKeyboardShortcutsOpen(false), []);
  const searchTriggerRef = useRef<any>(null);
  const sharingTriggerRef = useRef<HTMLElement | null>(null);
  const settingsTriggerRef = useRef<HTMLElement | null>(null);
  const notificationTriggerRef = useRef<any>(null);
  const quickNotesTriggerRef = useRef<any>(null);
  const accountTriggerRef = useRef<any>(null);
  const quickNotesOpenRef = useRef(false);
  const notifications = useNotifications(notificationActorKey);
  const quickNotes = useQuickNotes(notificationActorKey);
  const refreshQuickNotes = quickNotes.refresh;
  const markNotificationAsRead = notifications.markRead;
  const quickNotesStateRef = useRef(quickNotes);
  useLayoutEffect(() => { quickNotesOpenRef.current = isQuickNotesOpen; }, [isQuickNotesOpen]);
  useLayoutEffect(() => { quickNotesStateRef.current = quickNotes; }, [quickNotes]);
  const closeNotifications = useCallback(({ restoreFocus = false }: any = {}) => {
    setIsNotificationsOpen(false);
    if (restoreFocus) requestAnimationFrame(() => notificationTriggerRef.current?.focus({ preventScroll: true }));
  }, []);
  const closeQuickNotes = useCallback(({ restoreFocus = false }: any = {}) => {
    setIsQuickNotesOpen(false);
    if (restoreFocus) requestAnimationFrame(() => quickNotesTriggerRef.current?.focus({ preventScroll: true }));
  }, []);
  const closeAccountMenu = useCallback(({ restoreFocus = false }: any = {}) => {
    setIsAccountMenuOpen(false);
    if (restoreFocus) requestAnimationFrame(() => accountTriggerRef.current?.focus({ preventScroll: true }));
  }, []);
  const toggleAccountMenu = useCallback(() => {
    setIsNotificationsOpen(false);
    setIsQuickNotesOpen(false);
    setIsAccountMenuOpen(previous => !previous);
  }, []);
  const toggleNotifications = useCallback(() => {
    setIsQuickNotesOpen(false);
    setIsAccountMenuOpen(false);
    setIsNotificationsOpen(previous => !previous);
  }, []);
  const [itemActionNotice, setItemActionNotice] = useState<any>(('' as string | {message: string, url: string}));

  // Settings States
  const [isSettingsOpen, setIsSettingsOpen] = useState(() => Boolean(getSettingsTabFromPath()));
  const [boardBackgroundDraft, setBoardBackgroundDraft] = useState<any>(null);
  const [settingsTab, setSettingsTab] = useState(() => getSettingsTabFromPath() || 'account');
  const closeContextMenu = useCallback(() => setContextMenu({ visible: false, x: 0, y: 0, itemId: null, columnId: null }), []);

  return {
    setItemActionNotice, setContextMenu, isKeyboardShortcutsOpen, isNotificationsOpen, isSettingsOpen, isSearchOpen,
    isMoreToolbarOpen, isAccountMenuOpen, contextMenu, closeContextMenu, setSearchLaunch, setIsSearchOpen,
    setIsSettingsOpen, setSettingsTab, quickNotesOpenRef, quickNotesStateRef, refreshQuickNotes, isQuickNotesOpen,
    setIsNotificationsOpen, markNotificationAsRead, notifications, setIsQuickNotesOpen, searchLaunch,
    accountTriggerRef, settingsTriggerRef, setIsAccountMenuOpen, setBoardBackgroundDraft, boardBackgroundDraft,
    setIsKeyboardShortcutsOpen, toggleAccountMenu, toggleNotifications, notificationTriggerRef, searchTriggerRef,
    quickNotes, quickNotesTriggerRef, sharingTriggerRef, closeQuickNotes, closeKeyboardShortcuts, settingsTab,
    setIsMoreToolbarOpen, setIsMoreToolbarDragging, isMoreToolbarDragging, closeNotifications, closeAccountMenu,
    itemActionNotice
  };
}
