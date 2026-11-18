import { useEffect, useRef } from 'react';
import './notifications.css';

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
  triggerRef
}: any) {
  const panelRef = useRef<any>(null);
  const selectionRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return undefined;
    panelRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: any) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      onClose({ restoreFocus: true });
    };
    const onPointerDown = (event: any) => {
      if (panelRef.current?.contains(event.target) || triggerRef?.current?.contains(event.target)) return;
      onClose({ restoreFocus: false });
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [isOpen, onClose, triggerRef]);

  if (!isOpen) return null;

  const scalePx = (value: any) => `calc(${value}px * ${scale})`;
  const width = `min(${scalePx(416)}, calc(100vw - ${scalePx(16)}))`;
  const maxHeight = `min(${scalePx(329)}, calc(100vh - ${scalePx(60)}))`;
  const right = `max(${scalePx(8)}, min(${scalePx(59)}, calc(100vw - ${width} - ${scalePx(8)})))`;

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
      <div aria-hidden="true" className="fixed inset-0 z-[39]" />
      <section
        ref={panelRef}
        role="dialog"
        aria-label="Notifications"
        aria-modal="false"
        tabIndex={-1}
        className="notification-inbox-panel fixed z-[41]"
        style={{
          top: scalePx(58.75),
          right,
          width,
          height: maxHeight,
          maxHeight,
          ...(items.length > 0 ? { display: 'flex', flexDirection: 'column' } : {}),
          backgroundColor: 'var(--mila-surface)',
          color: 'var(--mila-text-primary)',
          borderRadius: scalePx(8),
          boxShadow: '0 8px 22px -6px rgba(27, 37, 54, 0.12), 0 14px 32px -4px rgba(27, 37, 54, 0.14), 0 2px 20px 4px rgba(27, 37, 54, 0.06)'
        }}
      >
        {status === 'loading' && items.length === 0 ? (
          <div role="status" aria-live="polite" className="flex min-h-0 items-center justify-center overflow-auto" style={{ minHeight: maxHeight, fontSize: scalePx(12), color: 'var(--mila-text-secondary)' }}>
            Loading notifications…
          </div>
        ) : error && items.length === 0 ? (
          <div className="flex min-h-0 flex-col items-center justify-center gap-3 overflow-auto px-6 text-center" style={{ minHeight: maxHeight, fontSize: scalePx(12) }}>
            <p role="alert" className="m-0">{error}</p>
            <button type="button" className="underline" onClick={onRetry}>Retry</button>
          </div>
        ) : (newCount > 0 || latestAvailable || notice || hasMore) && items.length === 0 ? (
          <div className="flex min-h-0 flex-col items-center justify-center gap-3 overflow-auto px-6 text-center" style={{ minHeight: maxHeight, fontSize: scalePx(12) }}>
            {notice && <p role="status" className="m-0">{notice}</p>}
            {(newCount > 0 || latestAvailable) && <button type="button" className="underline" onClick={onShowNew}>{latestAvailable ? 'Show latest notifications' : `Show ${newCount} new notification${newCount === 1 ? '' : 's'}`}</button>}
            {hasMore && <button type="button" className="underline" onClick={onLoadMore} disabled={status === 'loading-more'}>{status === 'loading-more' ? 'Loading…' : 'Load more'}</button>}
          </div>
        ) : items.length === 0 ? (
          <div className="flex min-h-0 flex-col items-center justify-end overflow-auto text-center" style={{ minHeight: maxHeight, padding: `0 ${scalePx(45)} ${scalePx(34)}` }}>
            <p className="m-0 max-w-full font-semibold" style={{ fontSize: scalePx(16), lineHeight: scalePx(20), color: 'var(--mila-text-primary)' }}>
              If you share a board, we’ll notify you when someone makes a change
            </p>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--mila-ctx-border)' }}>
              <h2 className="m-0 font-semibold" style={{ fontSize: scalePx(15) }}>Notifications</h2>
              {unreadCount > 0 && <span className="rounded-full px-2 py-0.5" style={{ backgroundColor: 'var(--mila-surface-raised)', fontSize: scalePx(11) }}>{unreadCount}</span>}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {items.map((item: any) => (
                <button
                  key={`${item.type || 'board-change'}:${item.id}`}
                  type="button"
                  className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-black/5 focus-visible:outline focus-visible:outline-2"
                  style={{ borderBottom: '1px solid var(--mila-ctx-border)', fontSize: scalePx(12) }}
                  onClick={() => { void choose(item); }}
                >
                  <span aria-hidden="true" className="mt-1 shrink-0 rounded-full" style={{ width: scalePx(7), height: scalePx(7), backgroundColor: item.unread ? '#4b9ce2' : 'transparent' }} />
                  <span className="min-w-0 flex-1">
                    <span className="block" style={{ fontWeight: item.unread ? 600 : 400 }}>
                      {item.type === 'task-reminder'
                        ? `Task reminder: ${item.taskText || 'Task'}${item.listTitle ? ` in ${item.listTitle}` : ''}`
                        : item.type === 'task-assignment'
                          ? `${item.actor?.displayName || 'Someone'} assigned you a task`
                        : item.type === 'mention'
                          ? `${item.actor?.displayName || 'Someone'} mentioned you in ${item.contextType === 'comment' ? 'a comment' : item.contextType === 'task' ? 'a task' : 'an item'}`
                          : `${item.actor?.displayName || 'Someone'} changed ${item.boardTitle || 'a board'}`}
                    </span>
                    {(item.type === 'task-reminder' || item.type === 'task-assignment' || item.type === 'mention') && item.boardTitle && <span className="mt-1 block" style={{ fontSize: scalePx(10), color: 'var(--mila-text-secondary)' }}>{item.boardTitle}</span>}
                    <span className="mt-1 block" style={{ fontSize: scalePx(10), color: 'var(--mila-text-secondary)' }}>{relativeTime(item.updatedAt)}</span>
                  </span>
                </button>
              ))}
            </div>
            {(error || hasMore || paginationWarning || newCount > 0 || latestAvailable || notice) && <div className="flex shrink-0 flex-col gap-2 px-4 py-2" style={{ borderTop: '1px solid var(--mila-ctx-border)' }}>
              {notice && <p role="status" className="m-0" style={{ fontSize: scalePx(10), color: 'var(--mila-text-secondary)' }}>{notice}</p>}
              {paginationWarning && <p role="note" className="m-0" style={{ fontSize: scalePx(10), color: 'var(--mila-text-secondary)' }}>{paginationWarning}</p>}
              {(newCount > 0 || latestAvailable) && <button type="button" className="w-full px-3 py-2 text-center hover:bg-black/5" style={{ fontSize: scalePx(11) }} onClick={onShowNew}>{latestAvailable ? 'Show latest notifications' : `Show ${newCount} new notification${newCount === 1 ? '' : 's'}`}</button>}
              <div className="flex items-center justify-between gap-2">
                {error && <p role="alert" className="m-0 min-w-0" style={{ fontSize: scalePx(11) }}>{error}</p>}
                {error && <button type="button" className="shrink-0 underline" onClick={onRetry} style={{ fontSize: scalePx(11) }}>Retry</button>}
                {!error && hasMore && <button type="button" className="w-full px-4 py-2 text-center hover:bg-black/5" style={{ fontSize: scalePx(12) }} onClick={onLoadMore} disabled={status === 'loading-more'}>{status === 'loading-more' ? 'Loading…' : 'Load more'}</button>}
              </div>
            </div>}
            {status === 'refreshing' && <span className="sr-only" role="status">Updating notifications</span>}
          </div>
        )}
      </section>
    </>
  );
}
