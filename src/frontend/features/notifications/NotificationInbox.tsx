import { usePopupPosition } from '../../hooks/usePopupPosition';
import { useInterfaceScale } from '../../hooks/useInterfaceSize';
import BoardNotificationPreference from '../../components/BoardNotificationPreference';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useEffect, useRef } from 'react';
import './notifications.css';
import { Button } from '@the-open-board-foundation/milaboard-design/react';

const scale = 'var(--mila-ui-scale, 1)';

function relativeTime(value: any) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return '';
  const seconds = Math.round((timestamp - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  
  const unit: Intl.RelativeTimeFormatUnit = abs < 60 ? 'second'
    : abs < 3600 ? 'minute'
      : abs < 86400 ? 'hour'
        : 'day';
  const amount = unit === 'second' ? seconds
    : unit === 'minute' ? Math.round(seconds / 60)
      : unit === 'hour' ? Math.round(seconds / 3600)
        : Math.round(seconds / 86400);
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(amount, unit);
}

const scalePx = (value: any) => `calc(${value}px * ${scale})`;

const showNewLabel = (latestAvailable: any, newCount: any) => latestAvailable
  ? 'Show latest notifications'
  : `Show ${newCount} new notification${newCount === 1 ? '' : 's'}`;

const loadMoreLabel = (status: any) => status === 'loading-more' ? 'Loading…' : 'Load more';

const mentionContextLabel = (contextType: any) => {
  if (contextType === 'comment') return 'a comment';
  if (contextType === 'task') return 'a task';
  return 'an item';
};

function notificationTitle(item: any) {
  const actorName = item.actor?.displayName || 'Someone';
  if (item.type === 'task-reminder') return `Task reminder: ${item.taskText || 'Task'}${item.listTitle ? ` in ${item.listTitle}` : ''}`;
  if (item.type === 'task-assignment') return `${actorName} assigned you a task`;
  if (item.type === 'mention') return `${actorName} mentioned you in ${mentionContextLabel(item.contextType)}`;
  if (item.boardShare) return `${actorName} shared this board with you`;
  return `${actorName} changed ${item.boardTitle || 'a board'}`;
}

const BOARD_TITLE_TYPES = ['task-reminder', 'task-assignment', 'mention'];

function NotificationRow({ item, onChoose }: any) {
  return (
    <Button
      type="button"
      className="notification-row flex w-full items-start gap-3 px-4 py-3 text-left focus-visible:outline focus-visible:outline-2"
      style={{ borderBottom: '1px solid var(--mila-ctx-border)', fontSize: scalePx(12) }}
      onClick={() => { void onChoose(item); }}
    >
      <span aria-hidden="true" className="mt-1 shrink-0 rounded-full" style={{ width: scalePx(7), height: scalePx(7), backgroundColor: item.unread ? 'var(--mila-accent)' : 'transparent' }} />
      <span className="min-w-0 flex-1">
        <span className="block" style={{ fontWeight: item.unread ? 600 : 400 }}>
          {notificationTitle(item)}
        </span>
        {BOARD_TITLE_TYPES.includes(item.type) && item.boardTitle && <span className="mt-1 block" style={{ fontSize: scalePx(10), color: 'var(--mila-text-secondary)' }}>{item.boardTitle}</span>}
        <span className="mt-1 block" style={{ fontSize: scalePx(10), color: 'var(--mila-text-secondary)' }}>{relativeTime(item.updatedAt)}</span>
      </span>
    </Button>
  );
}

function NotificationEmptyState({ status, error, newCount, latestAvailable, notice, hasMore, maxHeight, onRetry, onShowNew, onLoadMore }: any) {
  const canShowNew = newCount > 0 || latestAvailable;
  if (status === 'loading') {
    return (
      <div role="status" aria-live="polite" className="flex min-h-0 items-center justify-center overflow-auto" style={{ minHeight: maxHeight, fontSize: scalePx(12), color: 'var(--mila-text-secondary)' }}>
        Loading notifications…
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex min-h-0 flex-col items-center justify-center gap-3 overflow-auto px-6 text-center" style={{ minHeight: maxHeight, fontSize: scalePx(12) }}>
        <p role="alert" className="m-0">{error}</p>
        <Button type="button" className="underline" onClick={onRetry}>Retry</Button>
      </div>
    );
  }
  if (canShowNew || notice || hasMore) {
    return (
      <div className="flex min-h-0 flex-col items-center justify-center gap-3 overflow-auto px-6 text-center" style={{ minHeight: maxHeight, fontSize: scalePx(12) }}>
        {notice && <p role="status" className="m-0">{notice}</p>}
        {canShowNew && <Button type="button" className="underline" onClick={onShowNew}>{showNewLabel(latestAvailable, newCount)}</Button>}
        {hasMore && <Button type="button" className="underline" onClick={onLoadMore} disabled={status === 'loading-more'}>{loadMoreLabel(status)}</Button>}
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-col items-center justify-end overflow-auto text-center" style={{ minHeight: maxHeight, padding: `0 ${scalePx(45)} ${scalePx(34)}` }}>
      <p className="m-0 max-w-full font-semibold" style={{ fontSize: scalePx(16), lineHeight: scalePx(20), color: 'var(--mila-text-primary)' }}>
        If you share a board, we’ll notify you when someone makes a change
      </p>
    </div>
  );
}

function NotificationFooter({ status, error, paginationWarning, newCount, latestAvailable, notice, hasMore, onRetry, onShowNew, onLoadMore }: any) {
  const canShowNew = newCount > 0 || latestAvailable;
  if (!(error || hasMore || paginationWarning || canShowNew || notice)) return null;
  return (
    <div className="flex shrink-0 flex-col gap-2 px-4 py-2" style={{ borderTop: '1px solid var(--mila-ctx-border)' }}>
      {notice && <p role="status" className="m-0" style={{ fontSize: scalePx(10), color: 'var(--mila-text-secondary)' }}>{notice}</p>}
      {paginationWarning && <p role="note" className="m-0" style={{ fontSize: scalePx(10), color: 'var(--mila-text-secondary)' }}>{paginationWarning}</p>}
      {canShowNew && <Button type="button" className="w-full px-3 py-2 text-center hover:bg-black/5" style={{ fontSize: scalePx(11) }} onClick={onShowNew}>{showNewLabel(latestAvailable, newCount)}</Button>}
      <div className="flex items-center justify-between gap-2">
        {error && <p role="alert" className="m-0 min-w-0" style={{ fontSize: scalePx(11) }}>{error}</p>}
        {error && <Button type="button" className="shrink-0 underline" onClick={onRetry} style={{ fontSize: scalePx(11) }}>Retry</Button>}
        {!error && hasMore && <Button type="button" className="w-full px-4 py-2 text-center hover:bg-black/5" style={{ fontSize: scalePx(12) }} onClick={onLoadMore} disabled={status === 'loading-more'}>{loadMoreLabel(status)}</Button>}
      </div>
    </div>
  );
}

export default function NotificationInbox({
  isOpen,
  items,
  unreadCount,
  status,
  error,
  paginationWarning,
  newCount,
  latestAvailable,
  notice,
  hasMore,
  onRetry,
  onShowNew,
  onLoadMore,
  onNavigate,
  onMarkRead,
  onClose,
  boardPreference,
  onUnauthorized,
  triggerRef
}: any) {
  const panelRef = useRef<any>(null);
  const selectionRef = useRef(false);
  const interfaceScale = useInterfaceScale();
  usePopupPosition({
    open: isOpen, anchorRef: triggerRef, popupRef: panelRef, placement: 'bottom-end', gap: 3, scaleGap: true,
    stayBelowAnchor: true, viewportEndOffset: 48 * interfaceScale, arrow: true, y: 47
  });

  const dialogFocus = useDialogFocus(panelRef, {
    enabled: isOpen,
    initialFocusRef: panelRef,
    returnFocusRef: triggerRef,
    onEscape: () => onClose({ restoreFocus: false })
  });

  useEffect(() => {
    if (!isOpen) return undefined;
    const onPointerDown = (event: any) => {
      if (panelRef.current?.contains(event.target) || triggerRef?.current?.contains(event.target)) return;
      onClose({ restoreFocus: false });
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [isOpen, onClose, triggerRef]);

  if (!isOpen) return null;

  const width = `min(${scalePx(416)}, var(--mila-popup-max-width, calc(100vw - 16px)))`;
  const emptyHeight = `min(${scalePx(296)}, var(--mila-popup-max-height, calc(100dvh - 60px)))`;

  const preference = boardPreference && (
    <section aria-label={`Board notifications for ${boardPreference.title}`}
      className="border-b border-menu-border px-4 py-3">
      <h3 className="m-0 truncate text-ui-sm font-semibold" title={boardPreference.title}>{boardPreference.title}</h3>
      <BoardNotificationPreference key={boardPreference.scope} boardId={boardPreference.id} onUnauthorized={onUnauthorized} compact />
    </section>
  );

  const emptyState = () => (
    <NotificationEmptyState
      status={status}
      error={error}
      newCount={newCount}
      latestAvailable={latestAvailable}
      notice={notice}
      hasMore={hasMore}
      maxHeight={preference ? scalePx(152) : emptyHeight}
      onRetry={onRetry}
      onShowNew={onShowNew}
      onLoadMore={onLoadMore}
    />
  );

  const choose = async (item: any) => {
    if (selectionRef.current) return;
    selectionRef.current = true;
    try {
      const accepted = await onNavigate?.(item);
      if (accepted) {
        onClose({ restoreFocus: false });
        await onMarkRead?.(item);
      }
    } finally {
      selectionRef.current = false;
    }
  };

  return (
    <>
      <div aria-hidden="true" className="fixed inset-0 z-scrim" />
      <section
        ref={panelRef}
        role="dialog"
        aria-label="Notifications"
        {...dialogFocus}
        tabIndex={-1}
        className="notification-inbox-panel fixed z-panel-top"
        style={{
          width,
          backgroundColor: 'var(--mila-surface)',
          color: 'var(--mila-text-primary)',
          borderRadius: scalePx(8),
          boxShadow: 'var(--mila-ctx-shadow)'
        }}
      >
        <div className="notification-inbox-content">
          {items.length > 0 && (
            <div className="flex shrink-0 items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--mila-ctx-border)' }}>
              <h2 className="m-0 font-semibold" style={{ fontSize: scalePx(15) }}>Notifications</h2>
              {unreadCount > 0 && <span className="rounded-full px-2 py-0.5" style={{ backgroundColor: 'var(--mila-surface-raised)', fontSize: scalePx(11) }}>{unreadCount}</span>}
            </div>
          )}
          <div className="notification-list">
            {preference}
            {items.length === 0 ? emptyState() : items.map((item: any) => (
              <NotificationRow key={`${item.type || 'board-change'}:${item.id}`} item={item} onChoose={choose} />
            ))}
          </div>
          {items.length > 0 && <>
            <NotificationFooter
              status={status}
              error={error}
              paginationWarning={paginationWarning}
              newCount={newCount}
              latestAvailable={latestAvailable}
              notice={notice}
              hasMore={hasMore}
              onRetry={onRetry}
              onShowNew={onShowNew}
              onLoadMore={onLoadMore}
            />
            {status === 'refreshing' && <span className="sr-only" role="status">Updating notifications</span>}
          </>}
        </div>
      </section>
    </>
  );
}
