import React, { useLayoutEffect, useRef } from 'react';
import {
  Bell, CircleHelp, Smartphone, RefreshCw, RotateCcw, RotateCw, Search, Settings
} from 'lucide-react';
import { DEFAULT_BOARD_COLOR } from '../../shared/domain/containerContent';
import { getBoardIcon } from '../lib/boardOptions';
import { useNoteEditing, useEditorRevision } from '../features/notes/useNoteEditing';

export default function TopBar({
  breadcrumbs,
  homeBoardId,
  saveStatus,
  onOpenBoard,
  isAccountMenuOpen,
  onToggleAccountMenu,
  accountTriggerRef,
  showUndoRedo,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onRefresh,
  refreshBusy,
  refreshMessage,
  onOpenSearch,
  onOpenKeyboardShortcuts,
  isNotificationsOpen,
  notificationUnreadCount = 0,
  onToggleNotifications,
  notificationTriggerRef,
  searchTriggerRef,
  quickNotesCount = 0,
  isQuickNotesOpen,
  onToggleQuickNotes,
  quickNotesTriggerRef,
  onOpenShared
}: any) {
  const { activeEditor }: any = useNoteEditing();
  const firstCrumb = breadcrumbs?.[0];
  const breadcrumbTrail = firstCrumb && (firstCrumb.id === 'home' || (homeBoardId && firstCrumb.id === homeBoardId))
    ? breadcrumbs
    : [{ id: 'home', title: 'Home', icon: 'home' }, ...(breadcrumbs || [])];
  const breadcrumbsRef = useRef(null);
  const breadcrumbPathKey = JSON.stringify(breadcrumbTrail.map((crumb: any) => [crumb.id, crumb.title]));
  useLayoutEffect(() => {
    const container: any = breadcrumbsRef.current;
    if (container) container.scrollLeft = container.scrollWidth;
  }, [breadcrumbPathKey]);
  useLayoutEffect(() => {
    const container: any = breadcrumbsRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return undefined;
    let previousWidth = container.getBoundingClientRect().width;
    const observer = new ResizeObserver(([entry]) => {
      const nextWidth = entry?.contentRect.width;
      if (!Number.isFinite(nextWidth)) return;
      if (nextWidth !== previousWidth) container.scrollLeft = container.scrollWidth;
      previousWidth = nextWidth;
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
  useEditorRevision(activeEditor);
  const localCanUndo = activeEditor?.can?.().chain?.().undo?.().run?.() === true;
  const localCanRedo = activeEditor?.can?.().chain?.().redo?.().run?.() === true;
  const handleUndo = () => activeEditor ? activeEditor.chain().focus().undo().run() : onUndo?.();
  const handleRedo = () => activeEditor ? activeEditor.chain().focus().redo().run() : onRedo?.();
  const undoAvailable = activeEditor ? localCanUndo : canUndo;
  const redoAvailable = activeEditor ? localCanRedo : canRedo;
  return (
    <div data-presentation-topbar className="relative z-30 flex h-[44px] w-full shrink-0 select-none items-center justify-between pl-[5px] pr-[14px]" style={{ backgroundColor: 'var(--mila-topbar-bg)', color: 'var(--mila-topbar-text)', boxShadow: '0 1px 0 var(--mila-topbar-shadow)' }}>
      <div
        ref={breadcrumbsRef}
        role="navigation"
        aria-label="Board breadcrumbs"
        className="mila-topbar-breadcrumbs flex min-w-[40px] max-w-[45vw] flex-1 items-center overflow-x-auto overflow-y-hidden overscroll-x-contain focus-visible:outline focus-visible:outline-2 focus-visible:outline-current [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {breadcrumbTrail.map((crumb: any, index: any) => {
          const isHomeCrumb = crumb.id === 'home' || (homeBoardId && crumb.id === homeBoardId);
          const Icon = getBoardIcon(isHomeCrumb ? 'home' : crumb.icon);
          return (
            <React.Fragment key={crumb.id}>
              {index > 0 && <span className="text-sm shrink-0" style={{ opacity: 0.25, color: 'var(--mila-topbar-crumb)' }}>/</span>}
              <button
                className="mx-[4px] flex h-[28px] shrink-0 items-center gap-2 rounded px-[6px] py-[5px] text-[12px] font-semibold hover:opacity-80"
                style={{ color: 'var(--mila-topbar-crumb)' }}
                onClick={() => onOpenBoard(isHomeCrumb ? 'home' : crumb.id)}
                title={crumb.title}
              >
                <span
                  className={`flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded ${isHomeCrumb ? 'bg-[#e5e5e5] text-[#303030]' : 'text-black/70'}`}
                  style={isHomeCrumb ? undefined : { backgroundColor: crumb.color || DEFAULT_BOARD_COLOR }}
                >
                  <Icon size={13} fill="currentColor" />
                </span>
                <span className="truncate max-w-[calc(11rem*var(--mila-ui-scale))]">{crumb.title}</span>
              </button>
            </React.Fragment>
          );
        })}
      </div>

      <div className="mila-topbar-secondary-actions ml-auto flex shrink-0 items-center gap-2" style={{ color: 'var(--mila-topbar-icon)' }}>
        {onOpenShared && <button onClick={onOpenShared} className="shrink-0 rounded px-2 py-1 text-xs hover:bg-white/10" title="Shared with me">Shared</button>}
        {saveStatus !== 'saved' && (
          <span
            className={`shrink-0 text-[calc(11px*var(--mila-ui-scale))] font-medium ${saveStatus === 'error' || saveStatus === 'conflict' ? 'text-red-400' : 'opacity-60'}`}
            role="status"
            title={saveStatus === 'conflict' ? 'Changes are kept for recovery. Use the recovery bar below to retry or download them.' : saveStatus === 'error' ? 'Changes could not be saved. Milaboard will retry automatically.' : 'Saving changes'}
          >
            {saveStatus === 'conflict' ? 'Unsaved changes — conflict' : saveStatus === 'error' ? 'Save failed — retrying' : 'Saving…'}
          </span>
        )}
        {onRefresh && <button onClick={onRefresh} disabled={refreshBusy} className="shrink-0 rounded p-0.5 enabled:hover:bg-white/10 disabled:opacity-30" title="Refresh saved board" aria-label="Refresh saved board"><RefreshCw size={17} className={refreshBusy ? 'animate-spin' : ''} /></button>}
        {refreshMessage && <span className="shrink-0 text-[calc(11px*var(--mila-ui-scale))] text-red-400" role="status">{refreshMessage}</span>}
        {showUndoRedo && (
          <span data-note-toolbar className="flex h-[44px] items-center">
            <button onPointerDown={event => { if (activeEditor) event.preventDefault(); }} onClick={handleUndo} disabled={!undoAvailable} className="flex h-[44px] w-[34px] items-center justify-center rounded enabled:hover:bg-white/10 disabled:opacity-30" title="Undo (Ctrl/Cmd+Z)" aria-label="Undo">
              <RotateCcw size={17} />
            </button>
            <button onPointerDown={event => { if (activeEditor) event.preventDefault(); }} onClick={handleRedo} disabled={!redoAvailable} className="flex h-[44px] w-[34px] items-center justify-center rounded enabled:hover:bg-white/10 disabled:opacity-30" title="Redo (Ctrl/Cmd+Shift+Z or Ctrl+Y)" aria-label="Redo">
              <RotateCw size={17} />
            </button>
            <span className="flex h-[44px] w-[11px] items-center justify-center" aria-hidden="true"><span className="h-5 w-px" style={{ backgroundColor: 'var(--mila-topbar-divider)' }} /></span>
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-0" style={{ color: 'var(--mila-topbar-icon)' }}>
          <button
            ref={quickNotesTriggerRef}
            type="button"
            onClick={onToggleQuickNotes}
            className={`relative flex h-[44px] w-[51px] items-center justify-center rounded ${isQuickNotesOpen ? 'bg-white/10' : 'opacity-70 hover:bg-white/10 hover:opacity-100'}`}
            title="Quick Notes"
            aria-label={`Quick Notes, ${quickNotesCount} saved`}
            aria-haspopup="dialog"
            aria-expanded={Boolean(isQuickNotesOpen)}
          >
            <Smartphone size={20} strokeWidth={1.8} />
            <span className="QuickNotesContentCount text-[calc(12px*var(--mila-ui-scale))] font-medium opacity-80" aria-hidden="true">{quickNotesCount}</span>
          </button>
          <button
            type="button"
            onClick={onOpenKeyboardShortcuts}
            className="flex h-[44px] w-[40px] items-center justify-center rounded opacity-75 hover:bg-white/10 hover:opacity-100"
            title="Keyboard shortcuts (/)"
            aria-label="Keyboard shortcuts"
          >
            <CircleHelp size={24} strokeWidth={1.8} />
          </button>
          <button ref={searchTriggerRef} onClick={onOpenSearch} className="flex h-[44px] w-[40px] items-center justify-center rounded opacity-70 hover:bg-white/10 hover:opacity-100" title="Search all boards (Ctrl/Cmd+F)" aria-label="Search all boards">
            <Search size={18} />
          </button>
          <button
            ref={notificationTriggerRef}
            type="button"
            onClick={onToggleNotifications}
            className={`relative flex h-[44px] w-[40px] items-center justify-center rounded ${isNotificationsOpen ? 'bg-white/10' : 'opacity-70 hover:bg-white/10 hover:opacity-100'}`}
            title="Notifications"
            aria-label={notificationUnreadCount > 0 ? `Notifications, ${notificationUnreadCount} unread` : 'Notifications'}
            aria-haspopup="dialog"
            aria-expanded={Boolean(isNotificationsOpen)}
          >
            <Bell size={24} strokeWidth={1.8} />
            {notificationUnreadCount > 0 && (
              <span className="absolute right-0.5 top-0.5 flex min-h-[calc(14px*var(--mila-ui-scale))] min-w-[calc(14px*var(--mila-ui-scale))] items-center justify-center rounded-full bg-red-500 px-1 text-[calc(9px*var(--mila-ui-scale))] font-semibold leading-none text-white" aria-hidden="true">
                {notificationUnreadCount > 99 ? '99+' : notificationUnreadCount}
              </span>
            )}
          </button>
          <button
            ref={accountTriggerRef}
            type="button"
            onClick={onToggleAccountMenu}
            className={`flex h-[44px] w-[32px] items-center justify-center rounded hover:bg-white/10 transition-all duration-200 active:scale-95 ${isAccountMenuOpen ? 'text-white bg-white/10' : 'text-[#858585] hover:text-white'}`}
            title="Account menu"
            aria-label="Account menu"
            aria-haspopup="dialog"
            aria-expanded={Boolean(isAccountMenuOpen)}
          >
            <Settings size={18} />
          </button>
      </div>
    </div>
  );
}
