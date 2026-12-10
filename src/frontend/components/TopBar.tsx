import React, { useLayoutEffect, useRef } from 'react';
import {
  Bell, CircleHelp, Smartphone, RefreshCw, RotateCcw, RotateCw, Search, Settings
} from 'lucide-react';
import { DEFAULT_BOARD_COLOR } from '../../shared/domain/containerContent';
import { getBoardIcon } from '../lib/boardOptions';
import { useNoteEditing, useEditorRevision } from '../features/notes/useNoteEditing';
import { ICON_SIZE } from '../lib/uiScale';
import { Badge, Button, TopBarButton } from '@the-open-board-foundation/milaboard-design/react';

const isHomeBreadcrumb = (crumb: any, homeBoardId: any) => Boolean(crumb && (crumb.id === 'home' || (homeBoardId && crumb.id === homeBoardId)));

const getBreadcrumbTrail = (breadcrumbs: any, firstCrumb: any, homeBoardId: any) => (
  isHomeBreadcrumb(firstCrumb, homeBoardId)
    ? breadcrumbs
    : [{ id: 'home', title: 'Home', icon: 'home' }, ...(breadcrumbs || [])]
);

const isSyntheticHomeTrail = (firstCrumb: any, homeBoardId: any) => !firstCrumb || (firstCrumb.id !== 'home' && firstCrumb.id !== homeBoardId);

const canEditorRun = (activeEditor: any, command: 'undo' | 'redo') => activeEditor?.can?.().chain?.()[command]?.().run?.() === true;

const getBreadcrumbDropClass = (isDropHovered: boolean, isDropCandidate: boolean) => {
  if (isDropHovered) return 'mila-breadcrumb-drop-target';
  return isDropCandidate ? 'mila-breadcrumb-drop-candidate' : '';
};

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
  onOpenShared,
  showBottomBorder = true,
  isDraggingItems = false,
  dropTargetBreadcrumbBoardId = null,
  sharedBoardMode = false
}: any) {
  const renderStatusActions = () => (
    <div className="mila-topbar-secondary-actions ml-auto flex shrink-0 items-center gap-2" style={{ color: 'var(--mila-topbar-icon)' }}>
      {onOpenShared && <Button variant="ghost" size="small" onClick={onOpenShared} className="shrink-0 rounded px-2 py-1 text-xs font-normal text-topbar-icon hover:bg-white/10">Shared</Button>}
      {(saveStatus === 'error' || saveStatus === 'conflict') && (
        <span
          className="shrink-0 text-ui-xs font-medium text-danger-text"
          role="status"
        >
          {saveStatus === 'conflict' ? 'Unsaved changes: conflict' : 'Save failed, retrying'}
        </span>
      )}
      {onRefresh && <TopBarButton type="button" onClick={onRefresh} disabled={refreshBusy} className="shrink-0 rounded p-0.5 text-topbar-icon enabled:hover:bg-white/10 disabled:opacity-30" aria-label="Refresh saved board"><RefreshCw size={ICON_SIZE.lg} className={refreshBusy ? 'animate-spin' : ''} /></TopBarButton>}
      {refreshMessage && <span className="shrink-0 text-ui-xs text-danger-text" role="status">{refreshMessage}</span>}
      {showUndoRedo && (
        <span data-note-toolbar className="flex h-[44px] items-center">
          <TopBarButton type="button" onPointerDown={event => { if (activeEditor) event.preventDefault(); }} onClick={handleUndo} disabled={!undoAvailable} className="flex h-[44px] w-[34px] items-center justify-center rounded text-topbar-icon enabled:hover:bg-white/10 disabled:opacity-30" aria-label="Undo">
            <RotateCcw size={ICON_SIZE.lg} />
          </TopBarButton>
          <TopBarButton type="button" onPointerDown={event => { if (activeEditor) event.preventDefault(); }} onClick={handleRedo} disabled={!redoAvailable} className="flex h-[44px] w-[34px] items-center justify-center rounded text-topbar-icon enabled:hover:bg-white/10 disabled:opacity-30" aria-label="Redo">
            <RotateCw size={ICON_SIZE.lg} />
          </TopBarButton>
          <span className="flex h-[44px] w-[11px] items-center justify-center" aria-hidden="true"><span className="h-5 w-px" style={{ backgroundColor: 'var(--mila-topbar-divider)' }} /></span>
        </span>
      )}
    </div>
  );
  const renderNavigationActions = () => (
    <div className="flex shrink-0 items-center gap-0" style={{ color: 'var(--mila-topbar-icon)' }}>
        <TopBarButton
          ref={quickNotesTriggerRef}
          type="button"
          onClick={onToggleQuickNotes}
          className={`relative flex h-[44px] w-[51px] items-center justify-center rounded text-topbar-icon ${isQuickNotesOpen ? 'bg-white/10' : 'hover:bg-white/10'}`}
          aria-label={`Quick Notes, ${quickNotesCount} saved`}
          aria-haspopup="dialog"
          aria-expanded={Boolean(isQuickNotesOpen)}
        >
          <Smartphone size={ICON_SIZE.xl} strokeWidth={1.8} />
          <span className="QuickNotesContentCount text-ui-sm font-medium opacity-80" aria-hidden="true">{quickNotesCount}</span>
        </TopBarButton>
        <TopBarButton
          type="button"
          onClick={onOpenKeyboardShortcuts}
          className="flex h-[44px] w-[40px] items-center justify-center rounded text-topbar-icon hover:bg-white/10"
          aria-label="Keyboard shortcuts"
        >
          <CircleHelp size={24} strokeWidth={1.8} />
        </TopBarButton>
        <TopBarButton type="button" ref={searchTriggerRef} onClick={onOpenSearch} className="flex h-[44px] w-[40px] items-center justify-center rounded text-topbar-icon hover:bg-white/10" aria-label="Search all boards">
          <Search size={ICON_SIZE.lg} />
        </TopBarButton>
        <TopBarButton
          ref={notificationTriggerRef}
          type="button"
          onClick={onToggleNotifications}
          className={`relative flex h-[44px] w-[40px] items-center justify-center rounded text-topbar-icon ${isNotificationsOpen ? 'bg-white/10' : 'hover:bg-white/10'}`}
          aria-label={notificationUnreadCount > 0 ? `Notifications, ${notificationUnreadCount} unread` : 'Notifications'}
          aria-haspopup="dialog"
          aria-expanded={Boolean(isNotificationsOpen)}
        >
          <Bell size={24} strokeWidth={1.8} />
          {notificationUnreadCount > 0 && (
            <Badge className="absolute right-0.5 top-0.5 flex min-h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent px-1 text-ui-2xs font-semibold leading-none text-white" aria-hidden="true">
              {notificationUnreadCount > 99 ? '99+' : notificationUnreadCount}
            </Badge>
          )}
        </TopBarButton>
        <TopBarButton
          ref={accountTriggerRef}
          type="button"
          onClick={onToggleAccountMenu}
          className={`flex h-[44px] w-[32px] items-center justify-center rounded text-topbar-icon hover:bg-white/10 transition-all duration-normal active:scale-95 ${isAccountMenuOpen ? 'bg-white/10' : ''}`}
          aria-label="Account menu"
          aria-haspopup="dialog"
          aria-expanded={Boolean(isAccountMenuOpen)}
        >
          <Settings size={ICON_SIZE.lg} />
        </TopBarButton>
    </div>
  );

  const { activeEditor }: any = useNoteEditing();
  const firstCrumb = breadcrumbs?.[0];
  const breadcrumbTrail = getBreadcrumbTrail(breadcrumbs, firstCrumb, homeBoardId);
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
  const handleUndo = () => activeEditor ? activeEditor.chain().focus().undo().run() : onUndo?.();
  const handleRedo = () => activeEditor ? activeEditor.chain().focus().redo().run() : onRedo?.();
  const undoAvailable = activeEditor ? canEditorRun(activeEditor, 'undo') : canUndo;
  const redoAvailable = activeEditor ? canEditorRun(activeEditor, 'redo') : canRedo;
  return (
    <div
      data-presentation-topbar
      className="relative z-bar flex h-[40px] w-full shrink-0 select-none items-center justify-between pl-[5px] pr-[14px]"
      style={{
        backgroundColor: 'var(--mila-topbar-bg)',
        color: 'var(--mila-topbar-text)',
        boxShadow: showBottomBorder ? '0 1px 0 var(--mila-topbar-shadow)' : 'none'
      }}
    >
      <div
        ref={breadcrumbsRef}
        role="navigation"
        aria-label="Board breadcrumbs"
        className="mila-topbar-breadcrumbs flex min-w-[40px] max-w-[45vw] flex-1 items-center overflow-x-auto overflow-y-hidden overscroll-x-contain focus-visible:outline focus-visible:outline-2 focus-visible:outline-current [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {breadcrumbTrail.map((crumb: any, index: any) => {
          const renderBreadcrumbButton = () => (
            <TopBarButton
              type="button"
              data-breadcrumb-board-id={isDropEligibleCrumb ? resolvedBoardId : undefined}
              data-breadcrumb-board-title={isDropEligibleCrumb ? crumb.title : undefined}
              className={`mx-[4px] flex h-[28px] shrink-0 items-center gap-2 rounded px-[6px] py-[5px] text-ui-sm font-semibold transition-[background-color,box-shadow] duration-fast hover:opacity-80 ${getBreadcrumbDropClass(isDropHoveredCrumb, isDraggingItems && isDropEligibleCrumb)}`}
              style={{ color: 'var(--mila-topbar-crumb)' }}
              onClick={() => onOpenBoard(isHomeCrumb ? 'home' : crumb.id)}
            >
              <span
                className={`flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded ${isHomeCrumb ? 'bg-n-150 text-n-800' : 'text-black/70'}`}
                style={isHomeCrumb ? undefined : { backgroundColor: crumb.color || DEFAULT_BOARD_COLOR }}
              >
                <Icon size={ICON_SIZE.sm} fill="currentColor" />
              </span>
              <span className="truncate max-w-[calc(11rem*var(--mila-ui-scale))]">{crumb.title}</span>
            </TopBarButton>
          );

          const isHomeCrumb = isHomeBreadcrumb(crumb, homeBoardId);
          const resolvedBoardId = isHomeCrumb && homeBoardId ? homeBoardId : crumb.id;
          const isCurrentCrumb = index === breadcrumbTrail.length - 1;
          const isSyntheticSharedHome = sharedBoardMode && isHomeCrumb && crumb.id === 'home' && isSyntheticHomeTrail(firstCrumb, homeBoardId);
          const isDropEligibleCrumb = !isCurrentCrumb && !isSyntheticSharedHome && Boolean(resolvedBoardId) && resolvedBoardId !== 'home';
          const isDropHoveredCrumb = isDropEligibleCrumb && dropTargetBreadcrumbBoardId === resolvedBoardId;
          const Icon = getBoardIcon(isHomeCrumb ? 'home' : crumb.icon);
          return (
            <React.Fragment key={crumb.id}>
              {index > 0 && <span className="text-sm shrink-0" style={{ opacity: 0.25, color: 'var(--mila-topbar-crumb)' }}>/</span>}
              {renderBreadcrumbButton()}
            </React.Fragment>
          );
        })}
      </div>

      {renderStatusActions()}
      {renderNavigationActions()}
    </div>
  );
}
