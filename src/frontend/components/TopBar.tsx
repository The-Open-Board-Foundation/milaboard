import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Bell, Ellipsis, Smartphone, RefreshCw, RotateCcw, RotateCw, Search, Settings
} from 'lucide-react';
import { DEFAULT_BOARD_COLOR } from '../../shared/domain/containerContent';
import { getBoardIcon } from '../lib/boardOptions';
import { useNoteEditing, useEditorRevision } from '../features/notes/useNoteEditing';
import { ICON_SIZE } from '../lib/uiScale';
import { Badge, Popover, TopBarButton } from '@the-open-board-foundation/milaboard-design/react';

import TopBarHelp from './TopBarHelp';

const isHomeBreadcrumb = (crumb: any, homeBoardId: any) => Boolean(crumb && (crumb.id === 'home' || (homeBoardId && crumb.id === homeBoardId)));

const getBreadcrumbTrail = (breadcrumbs: any, firstCrumb: any, homeBoardId: any) => (
  isHomeBreadcrumb(firstCrumb, homeBoardId)
    ? breadcrumbs
    : [{ id: 'home', title: 'Home', icon: 'home' }, ...(breadcrumbs || [])]
);

const isSyntheticHomeTrail = (firstCrumb: any, homeBoardId: any) => !firstCrumb || (firstCrumb.id !== 'home' && firstCrumb.id !== homeBoardId);

const COMPACT_TOPBAR_QUERY = '(max-width: 639px)';

function positionBreadcrumbTrail(container: HTMLDivElement) {
  const compact = window.matchMedia(COMPACT_TOPBAR_QUERY).matches;
  container.scrollLeft = compact && container.dataset.dragging !== 'true' ? 0 : container.scrollWidth;
}

const canEditorRun = (activeEditor: any, command: 'undo' | 'redo') => activeEditor?.can?.().chain?.()[command]?.().run?.() === true;

const getBreadcrumbDropClass = (isDropHovered: boolean, isDropCandidate: boolean) => {
  if (isDropHovered) return 'mila-breadcrumb-drop-target';
  return isDropCandidate ? 'mila-breadcrumb-drop-candidate' : '';
};

export default function TopBar({
  breadcrumbs,
  onRenameCurrentBoard,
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
  const actionTriggerRef = useRef<HTMLButtonElement>(null);
  const actionPanelRef = useRef<HTMLDivElement>(null);
  const [actionsOpen, setActionsOpen] = useState(false);

  useEffect(() => {
    const wide = window.matchMedia('(min-width: 640px)');
    const closeOnWide = () => { if (wide.matches) setActionsOpen(false); };
    wide.addEventListener('change', closeOnWide);
    return () => wide.removeEventListener('change', closeOnWide);
  }, []);

  useLayoutEffect(() => {
    if (!actionsOpen) return;
    const panel = actionPanelRef.current;
    (panel?.querySelector<HTMLButtonElement>('button:enabled') ?? panel)?.focus({ preventScroll: true });
  }, [actionsOpen]);

  const runAction = (action: () => void, compact: boolean) => {
    if (compact) {
      setActionsOpen(false);
      actionTriggerRef.current?.focus({ preventScroll: true });
    }
    action();
  };

  const renderBoardActions = (compact: boolean) => (
    <>
      {onOpenShared && (
        <TopBarButton onClick={() => runAction(onOpenShared, compact)} className={actionClass(compact)}>
          Shared
        </TopBarButton>
      )}
      {onRefresh && (
        <TopBarButton onClick={() => runAction(onRefresh, compact)} disabled={refreshBusy} className={actionClass(compact)} aria-label="Refresh saved board">
          <RefreshCw size={ICON_SIZE.lg} className={refreshBusy ? 'animate-spin' : ''} />
          {compact && 'Refresh saved board'}
        </TopBarButton>
      )}
      {showUndoRedo && (
        <span data-note-toolbar className={compact ? 'grid' : 'flex'}>
          <TopBarButton onPointerDown={preserveEditorFocus} onClick={() => runAction(handleUndo, compact)} disabled={!undoAvailable} className={actionClass(compact)} aria-label="Undo">
            <RotateCcw size={ICON_SIZE.lg} />
            {compact && 'Undo'}
          </TopBarButton>
          <TopBarButton onPointerDown={preserveEditorFocus} onClick={() => runAction(handleRedo, compact)} disabled={!redoAvailable} className={actionClass(compact)} aria-label="Redo">
            <RotateCw size={ICON_SIZE.lg} />
            {compact && 'Redo'}
          </TopBarButton>
        </span>
      )}
    </>
  );
  const actionClass = (compact: boolean) => compact
    ? 'h-10 w-full justify-start gap-2 text-label disabled:opacity-40'
    : 'h-10 shrink-0 px-2 text-topbar-icon';

  const renderNavigationActions = () => (
    <div className="mila-topbar-navigation-actions flex shrink-0 items-center gap-0" style={{ color: 'var(--mila-topbar-icon)' }}>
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
        <TopBarHelp onOpenKeyboardShortcuts={onOpenKeyboardShortcuts} />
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
  const preserveEditorFocus = (event: React.PointerEvent) => { if (activeEditor) event.preventDefault(); };
  const hasBoardActions = Boolean(onOpenShared || onRefresh || showUndoRedo);
  const saveMessage = saveStatus === 'conflict' ? 'Unsaved changes: conflict' : saveStatus === 'error' ? 'Save failed, retrying' : '';
  const firstCrumb = breadcrumbs?.[0];
  const breadcrumbTrail = getBreadcrumbTrail(breadcrumbs, firstCrumb, homeBoardId);
  const ancestorBreadcrumbs = breadcrumbTrail.slice(0, -1);
  const breadcrumbsRef = useRef<HTMLDivElement>(null);
  const breadcrumbPathKey = JSON.stringify(breadcrumbTrail.map((crumb: any) => [crumb.id, crumb.title]));
  useLayoutEffect(() => {
    const container = breadcrumbsRef.current;
    if (container) positionBreadcrumbTrail(container);
  }, [breadcrumbPathKey]);
  useLayoutEffect(() => {
    const container = breadcrumbsRef.current;
    if (container && window.matchMedia(COMPACT_TOPBAR_QUERY).matches) positionBreadcrumbTrail(container);
  }, [isDraggingItems]);
  useLayoutEffect(() => {
    const container = breadcrumbsRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return undefined;
    let previousWidth = container.getBoundingClientRect().width;
    const observer = new ResizeObserver(([entry]) => {
      const nextWidth = entry?.contentRect.width;
      if (!Number.isFinite(nextWidth)) return;
      if (nextWidth !== previousWidth) positionBreadcrumbTrail(container);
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
      className="relative z-bar w-full min-w-0 shrink-0 select-none"
      style={{
        backgroundColor: 'var(--mila-topbar-bg)',
        color: 'var(--mila-topbar-text)',
        boxShadow: showBottomBorder ? '0 1px 0 var(--mila-topbar-shadow)' : 'none'
      }}
    >
      <div className="mila-topbar-row flex h-11 min-w-0 items-center pl-[5px] pr-[8px] sm:pr-[14px]">
        <div
          ref={breadcrumbsRef}
          role="navigation"
          aria-label="Board breadcrumbs"
          data-dragging={isDraggingItems}
          className="mila-topbar-breadcrumbs mr-auto flex min-w-0 max-w-[45vw] flex-1 items-center overflow-x-auto overflow-y-hidden overscroll-x-contain focus-visible:outline focus-visible:outline-2 focus-visible:outline-current [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {breadcrumbTrail.map((crumb: any, index: any) => {
            const renderBreadcrumbButton = () => (
              <TopBarButton
                type="button"
                aria-current={isCurrentCrumb ? 'page' : undefined}
                aria-label={isHomeCrumb ? 'Home' : undefined}
                title={isHomeCrumb ? 'Home' : isCurrentCrumb ? (onRenameCurrentBoard ? 'Rename board' : crumb.title) : undefined}
                aria-keyshortcuts={isCurrentCrumb && onRenameCurrentBoard ? 'F2' : undefined}
                data-breadcrumb-board-id={isDropEligibleCrumb ? resolvedBoardId : undefined}
                data-breadcrumb-board-title={isDropEligibleCrumb ? crumb.title : undefined}
                className={`mx-[4px] flex h-[28px] shrink-0 items-center gap-2 rounded px-[6px] focus-visible:outline-offset-[-2px] py-[5px] text-ui-sm font-semibold transition-[background-color,box-shadow] duration-fast hover:opacity-80 ${isCurrentCrumb ? 'mila-current-breadcrumb' : ''} ${isHomeCrumb ? 'mila-home-breadcrumb' : !isCurrentCrumb ? 'mila-ancestor-breadcrumb' : ''} ${getBreadcrumbDropClass(isDropHoveredCrumb, isDraggingItems && isDropEligibleCrumb)}`}
                style={{ color: 'var(--mila-topbar-crumb)' }}
                onClick={() => {
                  if (isCurrentCrumb && onRenameCurrentBoard) onRenameCurrentBoard();
                  else onOpenBoard(isHomeCrumb ? 'home' : crumb.id);
                }}
                onKeyDown={(event: React.KeyboardEvent) => {
                  if (!isCurrentCrumb || !onRenameCurrentBoard || event.key !== 'F2') return;
                  event.preventDefault();
                  onRenameCurrentBoard();
                }}
              >
                <span
                  aria-hidden="true"
                  className={`mila-breadcrumb-icon flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded ${isHomeCrumb ? 'bg-n-150 text-n-800' : 'text-black/70'}`}
                  style={isHomeCrumb ? undefined : { backgroundColor: crumb.color || DEFAULT_BOARD_COLOR }}
                >
                  <Icon size={ICON_SIZE.sm} fill="currentColor" />
                </span>
                <span className="mila-breadcrumb-title min-w-0 max-w-[calc(11rem*var(--mila-ui-scale))] truncate">{crumb.title}</span>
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
                {index > 0 && <span aria-hidden="true" className="mila-breadcrumb-separator text-sm shrink-0" style={{ opacity: 0.25, color: 'var(--mila-topbar-crumb)' }}>/</span>}
                {renderBreadcrumbButton()}
              </React.Fragment>
            );
          })}
        </div>

        {hasBoardActions && <div className="flex shrink-0 items-center max-sm:hidden">
          {renderBoardActions(false)}
          <span aria-hidden="true" className="pointer-events-none mr-[3px] h-[24px] w-[8px] shrink-0 border-r" style={{ borderColor: 'var(--mila-topbar-divider)' }} />
        </div>}
        {(hasBoardActions || ancestorBreadcrumbs.length > 0) && (
            <div
              className="shrink-0 sm:hidden"
              data-note-toolbar
              onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) setActionsOpen(false);
              }}
            >
              <TopBarButton
                ref={actionTriggerRef}
                className="h-11 w-10 px-0 text-label"
                aria-label="More board actions"
                aria-haspopup="dialog"
                aria-expanded={actionsOpen}
                onClick={event => { event.currentTarget.focus({ preventScroll: true }); setActionsOpen(open => !open); }}
              >
                <Ellipsis size={ICON_SIZE.xl} />
              </TopBarButton>
              <Popover
                open={actionsOpen}
                anchorRef={actionTriggerRef}
                ariaLabel="Board actions"
                placement="bottom-end"
                portal={false}
                className="w-64 max-w-[var(--mila-popup-max-width)] overflow-y-auto"
                style={{ maxHeight: 'var(--mila-popup-max-height)' }}
                onClose={() => {
                  if (actionPanelRef.current?.contains(document.activeElement)) {
                    actionTriggerRef.current?.focus({ preventScroll: true });
                  }
                  setActionsOpen(false);
                }}
              >
                <div ref={actionPanelRef} tabIndex={-1} className="grid p-1">
                  {ancestorBreadcrumbs.length > 0 && <div role="group" aria-label="Board ancestors">
                    <div className="px-2 pt-1 text-ui-xs font-semibold text-muted">Go to board</div>
                    {ancestorBreadcrumbs.map((crumb: any) => (
                      <TopBarButton key={crumb.id} type="button" className="h-auto min-h-10 w-full justify-start whitespace-normal text-left [overflow-wrap:anywhere]"
                        onClick={() => runAction(() => onOpenBoard(isHomeBreadcrumb(crumb, homeBoardId) ? 'home' : crumb.id), true)}>
                        {crumb.title}
                      </TopBarButton>
                    ))}
                  </div>}
                  {renderBoardActions(true)}
                </div>
              </Popover>
            </div>
        )}
        {renderNavigationActions()}
      </div>
      {(saveMessage || refreshMessage) && (
        <div className="px-3 pb-1 text-ui-xs text-danger-text" role="status">
          {[saveMessage, refreshMessage].filter(Boolean).join(' · ')}
        </div>
      )}
    </div>
  );
}
