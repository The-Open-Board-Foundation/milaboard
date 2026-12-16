import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, LoaderCircle, RefreshCw, RotateCcw, Trash2, X } from 'lucide-react';
import ContextMenuSurface from '../../components/ContextMenuSurface';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import { groupTrashEntriesByDate } from './trashDateGroups';
import TrashItemPreview from './TrashItemPreview';
import TrashItemContextMenu, { TRASH_ITEM_CONTEXT_MENU_ID, type TrashItemMenuRequest } from './TrashItemContextMenu';
import { isContextMenuInput } from '../../components/contextMenuKeyboard';
import {
  clearTrashDragGesture, closeTrashDragSession, createTrashDragGesture, createTrashDragSession,
  rotateTrashDragSession, TRASH_DRAG_TYPE
} from './trashDragGesture';
import { ICON_SIZE } from '../../lib/uiScale';
import { Button } from '@the-open-board-foundation/milaboard-design/react';

const getTrashAnchor = () => typeof document === 'undefined' ? null : document.getElementById('sidebar-trash');
const getActiveElement = () => typeof document === 'undefined' ? null : document.activeElement;

function getEntryActions(entry: any, busyId: any) {
  const item = entry?.item && typeof entry.item === 'object' ? entry.item : {};
  const type = typeof item.type === 'string' ? item.type : 'item';
  const summary = typeof entry.summary === 'string' && entry.summary ? entry.summary : type;
  const canRestore = entry.canRestore === true;
  const canDragRestore = entry.canDragRestore === true && entry?.item?.type !== 'arrow' && busyId === null;
  return { summary: summary || type, canRestore, canDragRestore,
    restoreBlocked: !canRestore && entry.restoreBlockedReason,
    dragBlocked: !entry.canDragRestore && entry.dragRestoreBlockedReason };
}

function withPanelDefaults({
  entries = [],
  isLoading = false,
  error = '',
  busyId = null,
  purgePlan = null,
  isPurging = false,
  purgeError = '',
  purgeLocked = false,
  totalCount = entries.length,
  hasMore = false,
  isLoadingMore = false,
  tab = 'mine',
  theme = 'dark',
}: any) {
  return { entries, isLoading, error, busyId, purgePlan, isPurging, purgeError, purgeLocked, totalCount, hasMore, isLoadingMore, tab, theme };
}

const formatTrashCount = (totalCount: number | null, loadedCount: number, hasMore: boolean) =>
  totalCount === null ? `${loadedCount}${hasMore ? '+' : ''}` : totalCount;

function getTrashShortcut(event: KeyboardEvent, state: any) {
  const key = event.key.toLowerCase();
  if (key === 'z' && event.shiftKey && state.canRedo) return { action: state.onRedo };
  if (key === 'y' && state.canRedo) return { action: state.onRedo };
  if (key === 'z' && !event.shiftKey && state.canUndo) return { action: state.onUndo };
  return null;
}

export default function TrashPanel(props: any) {
  const {
    entries,
    isLoading,
    error,
    busyId,
    purgePlan,
    isPurging,
    purgeError,
    purgeLocked,
    totalCount,
    hasMore,
    isLoadingMore,
    tab,
    theme,
  } = withPanelDefaults(props);
  const {
    scopeKey = '',
    tableLocale = 'en-US',
    dragScope = null,
    canUndo = false,
    canRedo = false,
    onUndo,
    onRedo,
    onSelectTab,
    onRestore,
    prepareTrashClipboard,
    stageTrashClipboard,
    onReload,
    onLoadMore,
    onRequestPurgePlan,
    onCancelPurge,
    onConfirmPurge,
    onClose,
  } = props;
  const dialogRef = useRef<any>(null);
  const anchorRef = useRef(getTrashAnchor());
  const previousFocusRef = useRef(getActiveElement());
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const activeDragRef = useRef(false);
  const dragTokenRef = useRef<any>(null);
  const dragSessionRef = useRef<any>(null);
  const onCloseRef = useRef(onClose);
  const shortcutStateRef = useRef({ busyId, canUndo, canRedo, onUndo, onRedo, purgeLocked, isPurging });
  const [calendarNow, setCalendarNow] = useState(() => new Date());
  const [itemMenu, setItemMenu] = useState<TrashItemMenuRequest | null>(null);
  const closeItemMenu = useCallback(() => setItemMenu(null), []);

  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useLayoutEffect(() => {
    shortcutStateRef.current = { busyId, canUndo, canRedo, onUndo, onRedo, purgeLocked, isPurging };
  }, [busyId, canUndo, canRedo, onUndo, onRedo, purgeLocked, isPurging]);
  useLayoutEffect(() => {
    const button = restoreFocusRef.current;
    if (!button || button.isConnected) return;
    restoreFocusRef.current = null;
    if (!activeDragRef.current && document.activeElement === document.body) {
      dialogRef.current?.querySelector('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
    }
  }, [entries, tab]);

  usePopupPosition({ anchorRef, popupRef: dialogRef, x: 84, gap: 12, scaleGap: true, viewportBottomInset: 30 });

  useEffect(() => {
    let timer: any;
    const scheduleMidnightRefresh = () => {
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
      timer = window.setTimeout(() => {
        setCalendarNow(new Date());
        scheduleMidnightRefresh();
      }, Math.max(1000, next - now.getTime() + 100));
    };
    scheduleMidnightRefresh();
    return () => window.clearTimeout(timer);
  }, []);

  const clearActiveDrag = useCallback(() => {
    clearTrashDragGesture(dragTokenRef.current);
    dragTokenRef.current = null;
    activeDragRef.current = false;
  }, []);

  const restoreFocus = useCallback(() => {
    const anchor = anchorRef.current;
    const fallback = previousFocusRef.current;
    const target = anchor instanceof HTMLElement && anchor.isConnected
      ? anchor
      : fallback instanceof HTMLElement && fallback.isConnected ? fallback : null;
    target?.focus({ preventScroll: true });
  }, []);

  const handleClose = useCallback(() => {
    onClose?.();
    restoreFocus();
  }, [onClose, restoreFocus]);

  useEffect(() => {
    dragSessionRef.current = createTrashDragSession();
    document.getElementById(`trash-tab-${tab}`)?.focus({ preventScroll: true });
    const closeOnOutsidePointer = (event: any) => {
      if (activeDragRef.current || document.getElementById(TRASH_ITEM_CONTEXT_MENU_ID)?.contains(event.target)) return;
      closeItemMenu();
      if (dialogRef.current?.contains(event.target) || anchorRef.current?.contains(event.target)) return;
      restoreFocusRef.current = null;
      onCloseRef.current?.();
    };
    const closeOnEscape = (event: any) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229 || activeDragRef.current) return;
      const menu = document.getElementById(TRASH_ITEM_CONTEXT_MENU_ID);
      if (menu?.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (menu) {
        closeItemMenu();
        return;
      }
      onCloseRef.current?.();
      restoreFocus();
    };
    const handleDocumentShortcut = (event: any) => {
      const shortcutState = shortcutStateRef.current;
      if (!(event.ctrlKey || event.metaKey) || event.altKey || shortcutState.busyId !== null || shortcutState.purgeLocked || shortcutState.isPurging || activeDragRef.current) return;
      const target = event.target instanceof Element ? event.target : null;
      const active = document.activeElement instanceof Element ? document.activeElement : null;
      const isEditable = (element: any) => element?.matches('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]') || element?.isContentEditable;
      if (isEditable(target) || isEditable(active)
          || target?.closest(`#${TRASH_ITEM_CONTEXT_MENU_ID}`) || active?.closest(`#${TRASH_ITEM_CONTEXT_MENU_ID}`)) return;
      const shortcut = getTrashShortcut(event, shortcutState);
      if (!shortcut) return;
      event.preventDefault();
      event.stopPropagation();
      shortcut.action?.();
    };
    const clearOnBlur = () => clearActiveDrag();
    document.addEventListener('pointerdown', closeOnOutsidePointer, true);
    document.addEventListener('keydown', closeOnEscape, true);
    document.addEventListener('keydown', handleDocumentShortcut, true);
    window.addEventListener('blur', clearOnBlur);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
      document.removeEventListener('keydown', closeOnEscape, true);
      document.removeEventListener('keydown', handleDocumentShortcut, true);
      window.removeEventListener('blur', clearOnBlur);
      clearActiveDrag();
      closeTrashDragSession(dragSessionRef.current);
      dragSessionRef.current = null;
    };
  }, [clearActiveDrag, closeItemMenu, restoreFocus, tab]);

  const handleTabChange = useCallback((nextTab: any) => {
    closeItemMenu();
    clearActiveDrag();
    dragSessionRef.current = rotateTrashDragSession(dragSessionRef.current);
    onCancelPurge?.();
    onSelectTab?.(nextTab);
  }, [clearActiveDrag, closeItemMenu, onCancelPurge, onSelectTab]);

  const trashBusy = Boolean(isLoading || isLoadingMore || busyId !== null || isPurging);

  const handleRowDragStart = useCallback((event: any, entry: any) => {
    restoreFocusRef.current = null;
    const canDrag = entry?.canDragRestore === true && entry?.item?.type !== 'arrow'
      && dragScope?.actorIdentity && dragScope?.targetBoardKey && dragScope?.targetStableBoardId;
    if (!canDrag) {
      event.preventDefault();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const token = createTrashDragGesture({
      entryId: entry.id,
      scopeKey,
      sessionToken: dragSessionRef.current,
      ...dragScope,
      grabOffsetX: Math.max(0, event.clientX - rect.left),
      grabOffsetY: Math.max(0, event.clientY - rect.top)
    });
    if (!token) {
      event.preventDefault();
      return;
    }
    clearActiveDrag();
    dragTokenRef.current = token;
    activeDragRef.current = true;
    event.dataTransfer.setData(TRASH_DRAG_TYPE, token);
    event.dataTransfer.effectAllowed = 'move';
  }, [clearActiveDrag, dragScope, scopeKey]);

  const handleRowDragEnd = useCallback(() => clearActiveDrag(), [clearActiveDrag]);
  const dateGroups = groupTrashEntriesByDate(entries, calendarNow);

  const openItemMenu = (event: React.MouseEvent<HTMLLIElement> | React.KeyboardEvent<HTMLLIElement>, entry: any) => {
    if (event.defaultPrevented || isContextMenuInput(event.target) || activeDragRef.current || purgeLocked || isPurging) return;
    event.preventDefault();
    event.stopPropagation();
    const row = event.currentTarget;
    const rect = row.getBoundingClientRect();
    const pointerOpened = 'clientX' in event && event.button === 2;
    const active = row.ownerDocument.activeElement;
    setItemMenu({
      entryId: entry.id, boardId: entry.boardId, deletedAt: entry.deletedAt ?? null,
      opener: active instanceof HTMLElement && row.contains(active) ? active : row,
      x: pointerOpened ? event.clientX : rect.left,
      y: pointerOpened ? event.clientY : rect.bottom,
      pointerOpened
    });
  };

  const renderEntryDescription = (entry: any, restoreBlocked: boolean, dragBlocked: boolean) => (
    <>
      {tab === 'mine' && entry.boardTitle ? <span className="sr-only">From {entry.boardTitle}</span> : null}
      {restoreBlocked ? <span id={`trash-blocked-${entry.id}`} className="sr-only">{entry.restoreBlockedReason}</span> : null}
      {dragBlocked ? <span id={`trash-drag-blocked-${entry.id}`} className="sr-only">{entry.dragRestoreBlockedReason}</span> : null}
    </>
  );

  const renderEntry = (entry: any) => {
    const { summary, restoreBlocked, dragBlocked, canRestore, canDragRestore } = getEntryActions(entry, busyId);
    const blockedByPurge = purgeLocked || isPurging;
    const restoreDisabled = !canRestore || busyId !== null || blockedByPurge;
    const isBusy = busyId === entry.id;
    const restoreLabel = `Restore ${summary}`;
    const describedBy = [restoreBlocked && `trash-blocked-${entry.id}`, dragBlocked && `trash-drag-blocked-${entry.id}`].filter(Boolean).join(' ');
    return (
      <li key={entry.id} tabIndex={0} aria-haspopup="menu" aria-keyshortcuts="Shift+F10 ContextMenu"
        className="group relative rounded border focus-visible:outline focus-visible:outline-2 focus-visible:outline-current"
        style={{ backgroundColor: 'var(--mila-surface)', borderColor: 'var(--mila-ctx-border)' }}
        onContextMenu={event => openItemMenu(event, entry)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.repeat
              || event.ctrlKey || event.metaKey || event.altKey) return;
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) openItemMenu(event, entry);
        }}>
        <div
          draggable={canDragRestore && !blockedByPurge}
          onDragStart={event => handleRowDragStart(event, entry)}
          onDragEnd={handleRowDragEnd}
          className={`min-w-0 rounded ${canDragRestore ? 'cursor-grab active:cursor-grabbing' : ''}`}
          title={canDragRestore ? `Drag ${summary} onto this board or Unsorted to restore it there` : entry.dragRestoreBlockedReason || undefined}
        >
          <TrashItemPreview entry={entry} scopeKey={scopeKey} theme={theme} tableLocale={tableLocale} />
        </div>
        {renderEntryDescription(entry, restoreBlocked, dragBlocked)}
        <Button
          type="button"
          onClick={event => {
            event.currentTarget.focus({ preventScroll: true });
            restoreFocusRef.current = event.currentTarget;
            onRestore?.(entry.id);
          }}
          disabled={restoreDisabled}
          className="mila-trash-restore absolute right-1 top-1 inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2"
          style={{ backgroundColor: 'var(--mila-ctx-bg)', color: 'var(--mila-ctx-text)' }}
          aria-label={restoreLabel}
          title={!canRestore ? entry.restoreBlockedReason || 'Restore is unavailable' : restoreLabel}
          aria-describedby={describedBy || undefined}
        >
          {isBusy ? <LoaderCircle size={ICON_SIZE.md} className="animate-spin" aria-hidden="true" /> : <RotateCcw size={ICON_SIZE.md} aria-hidden="true" />}
        </Button>
        {restoreBlocked ? (
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-1 bottom-1 rounded px-2 py-1 text-ui-xs opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100" style={{ backgroundColor: 'var(--mila-ctx-bg)', color: 'var(--mila-text-muted)' }}>
            {entry.restoreBlockedReason}
          </span>
        ) : null}
      </li>
    );
  };

  const renderPurgeConfirmation = () => (
    purgePlan ? (
      <div className="min-h-0 overflow-y-auto px-3 py-2">
        <section role="alertdialog" aria-labelledby="trash-purge-title" aria-describedby="trash-purge-description" className="rounded-md border p-3" style={{ borderColor: 'var(--mila-ctx-border)', backgroundColor: 'var(--mila-ctx-bg)', color: 'var(--mila-ctx-text)' }}>
          <h3 id="trash-purge-title" className="text-sm font-semibold">Are you sure?</h3>
          <p id="trash-purge-description" className="mt-1 text-xs" style={{ color: 'var(--mila-text-muted)' }}>
            Permanently delete {purgePlan.count} {purgePlan.count === 1 ? 'entry' : 'entries'} and their contents from {tab === 'mine' ? 'Deleted by me' : 'Deleted by others'}? This cannot be undone.
          </p>
          {purgePlan.blockedCount > 0 ? <p className="mt-1 text-xs" role="note" style={{ color: 'var(--mila-text-muted)' }}>{purgePlan.blockedCount} read-only item{purgePlan.blockedCount === 1 ? ' is' : 's are'} blocked and will remain.</p> : null}
          {purgePlan.stale ? <p className="mt-1 text-xs" role="status" style={{ color: 'var(--mila-text-muted)' }}>The trash changed. Review the updated plan before you continue.</p> : null}
          <div className="mt-3 flex justify-end gap-2">
            <Button autoFocus type="button" onClick={onCancelPurge} disabled={isPurging} className="rounded px-2.5 py-1.5 text-xs hover:bg-[var(--mila-ctx-hover)] disabled:opacity-50">Cancel</Button>
            <Button type="button" onClick={onConfirmPurge} disabled={isPurging || purgePlan.count === 0} className="inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium disabled:opacity-50" style={{ backgroundColor: 'var(--mila-danger, var(--mila-danger-text))', color: 'white' }}>
              {isPurging ? <LoaderCircle size={ICON_SIZE.sm} className="animate-spin" aria-hidden="true" /> : <Trash2 size={ICON_SIZE.sm} aria-hidden="true" />}
              {isPurging ? 'Deleting…' : 'Continue'}
            </Button>
          </div>
        </section>
      </div>
    ) : null
  );

  const renderEntries = () => (
    isLoading && entries.length === 0 ? (
      <p className="flex items-center justify-center gap-2 py-12 text-sm" style={{ color: 'var(--mila-text-muted)' }} role="status">
        <LoaderCircle size={ICON_SIZE.lg} className="animate-spin" aria-hidden="true" />Loading trash…
      </p>
    ) : entries.length === 0 && hasMore ? (
      <p className="rounded px-3 py-10 text-center text-sm" style={{ color: 'var(--mila-text-muted)' }}>
        No items are available on this page. More results may be available.
      </p>
    ) : entries.length === 0 ? (
      <div className="mila-trash-empty">
        <p>{tab === 'others' ? 'No items deleted by others.' : 'Trash is empty.'}</p>
        {tab === 'others' && <p>Items other people delete from this board appear here when the board is shared.</p>}
      </div>
    ) : (
      <div className="mila-trash-date-groups space-y-3">
        {dateGroups.map(group => (
          <section key={group.key} aria-label={group.label}>
            <h3 className="mila-trash-date sticky top-0 z-[1]">{group.label}</h3>
            <ul className="space-y-2.5">
              {group.entries.map(renderEntry)}
            </ul>
          </section>
        ))}
      </div>
    )
  );

  const renderLoadMore = () => (
    hasMore ? (
      <Button
        type="button"
        onClick={onLoadMore}
        disabled={!onLoadMore || trashBusy || purgeLocked}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50"
        style={{ borderColor: 'var(--mila-divider)', color: 'var(--mila-text-secondary)' }}
      >
        {isLoadingMore ? <LoaderCircle size={ICON_SIZE.md} className="animate-spin" aria-hidden="true" /> : null}
        {isLoadingMore ? 'Loading…' : 'Load more'}
      </Button>
    ) : null
  );

  const menuEntry = itemMenu && !purgeLocked && !isPurging
    ? entries.find((entry: any) => entry.id === itemMenu.entryId && entry.boardId === itemMenu.boardId
      && (entry.deletedAt ?? null) === itemMenu.deletedAt)
    : null;
  const restoreFromMenu = itemMenu && menuEntry?.canRestore === true && busyId === null && onRestore
    ? () => {
      restoreFocusRef.current = itemMenu.opener;
      closeItemMenu();
      onRestore(menuEntry.id);
    } : undefined;

  if (typeof document === 'undefined') return null;
  return createPortal(
      <ContextMenuSurface
        ref={dialogRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby="trash-panel-title"
        aria-describedby="trash-panel-description"
        tabIndex={-1}
        className="mila-trash-panel fixed z-toast flex flex-col overflow-hidden rounded-md border p-0 outline-none"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <h2 id="trash-panel-title" className="sr-only">Trash</h2>
        <p id="trash-panel-description" className="sr-only">Deleted items grouped by date. Drag an item onto this board or Unsorted to restore it there. Restore returns it to its original board or column.</p>

        <div role="tablist" aria-label="Trash scope" className="mila-trash-tabs">
          {[
            { id: 'mine', label: 'Deleted by me' },
            { id: 'others', label: 'Deleted by others' },
          ].map((item, index, tabs) => (
            <button
              key={item.id}
              id={`trash-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-controls={`trash-panel-${item.id}`}
              tabIndex={tab === item.id ? 0 : -1}
              onClick={() => handleTabChange(item.id)}
              onKeyDown={(event) => {
                let next = null;
                if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length];
                if (event.key === 'ArrowLeft') next = tabs[(index - 1 + tabs.length) % tabs.length];
                if (event.key === 'Home') next = tabs[0];
                if (event.key === 'End') next = tabs[tabs.length - 1];
                if (next) {
                  event.preventDefault();
                  handleTabChange(next.id);
                  document.getElementById(`trash-tab-${next.id}`)?.focus();
                }
              }}
              aria-label={item.label}
              title={item.label}
              className="mila-trash-tab min-w-0 truncate focus-visible:outline focus-visible:outline-2 focus-visible:outline-current"
            >
              {item.label}
            </button>
          ))}
        </div>

        <div key={tab} id={`trash-panel-${tab}`} role="tabpanel" aria-labelledby={`trash-tab-${tab}`} tabIndex={0} className="mila-trash-list min-h-0 flex-1 overflow-y-auto" aria-busy={isLoading}>
          {error ? (
            <div className="mx-3 my-2 rounded border px-2.5 py-2 text-xs" style={{ borderColor: 'var(--mila-danger, var(--mila-danger-text))', color: 'var(--mila-danger, var(--mila-danger-text))' }} role="alert">
              <p className="flex items-center gap-2"><AlertCircle size={ICON_SIZE.md} aria-hidden="true" />{error}</p>
              <Button type="button" onClick={onReload} disabled={isLoading} className="mt-2 inline-flex items-center gap-2 rounded px-2 py-1 underline disabled:opacity-50">
                Try again
              </Button>
            </div>
          ) : null}
          {renderEntries()}
          {renderLoadMore()}
        </div>

        <footer className="mila-trash-footer">
          {purgeError ? <p className="mx-3 my-2 overflow-y-auto text-xs" role="status">{purgeError}</p> : null}
          {renderPurgeConfirmation()}
          <div className="mila-trash-footer-actions">
            {!purgePlan && (entries.length > 0 || hasMore) && (
              <Button type="button" onClick={onRequestPurgePlan} disabled={trashBusy || purgeLocked || !onRequestPurgePlan}
                className="inline-flex shrink-0 items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                style={{ borderColor: 'var(--mila-ctx-border)' }}>
                <Trash2 size={ICON_SIZE.sm} aria-hidden="true" />Empty trash
              </Button>
            )}
            <div className="ml-auto flex shrink-0 items-center gap-1.5 text-xs">
              <span aria-live="polite">{formatTrashCount(totalCount, entries.length, hasMore)}<span className="sr-only"> items in trash</span></span>
              <Button type="button" onClick={onReload} disabled={trashBusy || purgeLocked} className="inline-flex items-center justify-center rounded p-1.5 hover:bg-[var(--mila-ctx-hover)] disabled:opacity-50" aria-label="Reload trash" title="Reload trash">
                {isLoading ? <LoaderCircle size={ICON_SIZE.md} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={ICON_SIZE.sm} aria-hidden="true" />}
              </Button>
              <Button type="button" onClick={handleClose} className="rounded p-1.5 hover:bg-[var(--mila-ctx-hover)] focus-visible:outline focus-visible:outline-2" aria-label="Close trash" title="Close trash"><X size={ICON_SIZE.md} aria-hidden="true" /></Button>
            </div>
          </div>
        </footer>
        {itemMenu && menuEntry && <TrashItemContextMenu request={itemMenu}
          boardTitle={menuEntry.boardTitle} deletedBy={menuEntry.deletedBy?.name}
          restoreBlockedReason={menuEntry.restoreBlockedReason} onRestore={restoreFromMenu} onClose={closeItemMenu}
          clipboardEntry={busyId === null ? menuEntry : undefined} prepareClipboard={prepareTrashClipboard}
          stageClipboard={stageTrashClipboard} />}
      </ContextMenuSurface>,
    document.body
  );
}
