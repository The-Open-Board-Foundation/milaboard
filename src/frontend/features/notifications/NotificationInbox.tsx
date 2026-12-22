import { usePopupPosition } from '../../hooks/usePopupPosition';
import { useInterfaceScale } from '../../hooks/useInterfaceSize';
import BoardNotificationPreference from '../../components/BoardNotificationPreference';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { Check, MoreHorizontal, UserRound } from 'lucide-react';
import { getBoardIcon } from '../../lib/boardOptions';
import chroma from 'chroma-js';
import { getNoteForegroundColor } from '../../../shared/domain/itemColor';
import { DEFAULT_BOARD_COLOR } from '../../../shared/domain/containerContent';
import { boardNotificationPreferencePath } from '../../../shared/api/routes';
import { api } from '../../lib/api';
import type { DesktopFeedItem } from './desktopNotificationTypes';
import { createElement, useEffect, useRef, useState } from 'react';
import './notifications.css';
import { Button } from '@the-open-board-foundation/milaboard-design/react';

const scale = 'var(--mila-ui-scale, 1)';

function relativeTime(value: any) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return '';
  const seconds = Math.max(0, (Date.now() - timestamp) / 1000);
  const units = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]] as const;
  for (const [unit, duration] of units) {
    if (seconds >= duration) {
      const count = Math.floor(seconds / duration);
      return `${count} ${unit}${count === 1 ? '' : 's'}`;
    }
  }
  return 'Just now';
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
  return `${actorName} changed this board`;
}

function groupNotifications(items: DesktopFeedItem[]) {
  const groups = new Map<string, DesktopFeedItem[]>();
  for (const item of [...items].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))) {
    const key = item.remoteUrl ? `remote:${item.remoteUrl}` : `local:${item.boardId}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups];
}

function ActorAvatar({ item }: { item: DesktopFeedItem }) {
  const [failed, setFailed] = useState('');
  const name = item.actor?.displayName?.trim() || (item.type === 'task-reminder' ? 'Task reminder' : '?');
  const initials = name.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  const colors = ['blue', 'green', 'pink', 'yellow', 'sky'];
  const hash = [...(item.actor?.userId || name)].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0);
  const photo = item.actor?.avatarUrl;
  return <span aria-hidden="true" className="notification-avatar"
    style={{ backgroundColor: `color-mix(in srgb, var(--mila-tool-${colors[hash % colors.length]}) 32%, var(--mila-surface))` }}>
    {photo && failed !== photo ? <img src={photo} alt="" loading="lazy" onError={() => setFailed(photo)} /> : initials}
    <span className={item.boardShare ? 'notification-badge share' : 'notification-badge'}>
      {item.boardShare ? <UserRound size="75%" /> : <Check size="75%" strokeWidth={3} />}
    </span>
  </span>;
}

function BoardActions({ boardId, onUnauthorized, onMuted }: any) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(''), 3500);
    return () => window.clearTimeout(timeout);
  }, [message]);
  const mute = async () => {
    setSaving(true);
    try {
      const result = await api.put(boardNotificationPreferencePath(boardId), { enabled: false });
      if (result?.enabled !== false) throw new Error();
      setMessage('Board notifications are off.');
      onMuted(boardId);
    } catch (error: any) {
      if (error.status === 401) onUnauthorized?.();
      setMessage('Could not stop board notifications.');
    } finally {
      setSaving(false);
      setOpen(false);
    }
  };
  return <div className="notification-actions" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    if (open && event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }
  }}>
    <button type="button" ref={trigger} aria-label="Board notification options" aria-expanded={open}
      onClick={event => { event.currentTarget.focus(); setOpen(!open); }}><MoreHorizontal size="1.4em" /></button>
    {open && <button type="button" className="notification-mute" disabled={saving}
      onClick={() => void mute()}>Stop following this board</button>}
    {message && <span role="status" className="notification-feedback">{message}</span>}
  </div>;
}

function NotificationGroup({ group, onChoose, onUnauthorized, onMuted }: {
  group: DesktopFeedItem[];
  onChoose: (item: DesktopFeedItem, board?: boolean) => void;
  onUnauthorized?: () => void;
  onMuted: (id: string) => void;
}) {
  const first = group[0];
  const icon = getBoardIcon(first.boardIcon);
  const tint = first.boardColor && /^#[\da-f]{6}$/i.test(first.boardColor) ? first.boardColor : DEFAULT_BOARD_COLOR;
  const secondary = first.boardSecondaryColor;
  const color = secondary && /^#[\da-f]{6}$/i.test(secondary) && chroma.contrast(tint, secondary) > 4.5
    ? secondary
    : getNoteForegroundColor(tint) ?? undefined;
  return <section className="notification-group">
    <div className="notification-heading">
      <button type="button" className="notification-board" onClick={() => onChoose(first, true)}>
        <span className="notification-icon" aria-hidden="true" style={{ backgroundColor: tint, color }}>
          {createElement(icon, { size: '56%', fill: 'currentColor' })}
        </span>
        <strong className="truncate">{first.boardTitle || 'Board'}</strong>
      </button>
      {!first.remoteUrl && <BoardActions boardId={first.boardId} onUnauthorized={onUnauthorized} onMuted={onMuted} />}
      {group.some(item => item.unread) && <span className="notification-unread"><span className="sr-only">Unread</span></span>}
    </div>
    {group.map(item => <button type="button" key={`${item.type || 'board-change'}:${item.id}`}
      data-notification={`${item.type || 'board-change'}:${item.id}`} className="notification-row" onClick={() => onChoose(item)}>
      <ActorAvatar item={item} />
      <span>{notificationTitle(item)}</span>
      <time dateTime={item.updatedAt}>{relativeTime(item.updatedAt)}</time>
    </button>)}
  </section>;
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
    <div className="flex shrink-0 flex-col items-center gap-2 px-4 py-2" style={{ borderTop: '1px solid var(--mila-ctx-border)' }}>
      {notice && <p role="status" className="m-0" style={{ fontSize: scalePx(10), color: 'var(--mila-text-secondary)' }}>{notice}</p>}
      {paginationWarning && <p role="note" className="m-0" style={{ fontSize: scalePx(10), color: 'var(--mila-text-secondary)' }}>{paginationWarning}</p>}
      {canShowNew && <Button type="button" className="w-full px-3 py-2 text-center hover:bg-surface-raised" style={{ fontSize: scalePx(11) }} onClick={onShowNew}>{showNewLabel(latestAvailable, newCount)}</Button>}
      <div className="flex items-center justify-between gap-2">
        {error && <p role="alert" className="m-0 min-w-0" style={{ fontSize: scalePx(11) }}>{error}</p>}
        {error && <Button type="button" className="shrink-0 underline" onClick={onRetry} style={{ fontSize: scalePx(11) }}>Retry</Button>}
        {!error && hasMore && <Button type="button" className="w-full px-4 py-2 text-center hover:bg-surface-raised" style={{ fontSize: scalePx(12) }} onClick={onLoadMore} disabled={status === 'loading-more'}>{loadMoreLabel(status)}</Button>}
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
  const [mutedBoard, setMutedBoard] = useState('');
  const panelRef = useRef<any>(null);
  const selectionRef = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const loaded = useRef<Set<string> | null>(null);
  const loadMore = () => {
    loaded.current = new Set(items.map((item: DesktopFeedItem) => `${item.type || 'board-change'}:${item.id}`));
    void onLoadMore();
  };
  useEffect(() => {
    if (!isOpen || error || status === 'loading') loaded.current = null;
    const previous = loaded.current;
    const list = listRef.current;
    if (!previous || !list || status !== 'ready') return;
    loaded.current = null;
    const next = Array.from(list.querySelectorAll<HTMLElement>('[data-notification]'))
      .find(row => !previous.has(row.dataset.notification!));
    if (next) list.scrollBy({ top: next.getBoundingClientRect().top - list.getBoundingClientRect().top - 60 });
  }, [isOpen, items, status, error]);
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
      <BoardNotificationPreference key={`${boardPreference.scope}:${mutedBoard}`} boardId={boardPreference.id} onUnauthorized={onUnauthorized} compact />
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
      onLoadMore={loadMore}
    />
  );

  const choose = async (item: DesktopFeedItem, board = false) => {
    if (selectionRef.current) return;
    selectionRef.current = true;
    try {
      const accepted = await onNavigate?.(board ? { ...item, type: 'board-change' } : item);
      if (accepted) {
        onClose({ restoreFocus: false });
        if (board) await onMarkRead?.({ scope: item.remoteUrl ? { remoteUrl: item.remoteUrl } : { boardId: item.boardId } });
        else if (item.unread) await onMarkRead?.(item);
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
          <div className="flex shrink-0 items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--mila-ctx-border)' }}>
            <h2 className="m-0 font-semibold" style={{ fontSize: scalePx(15) }}>Notifications</h2>
            {unreadCount > 0 && <span className="rounded-full px-2 py-0.5" style={{ backgroundColor: 'var(--mila-surface-raised)', fontSize: scalePx(11) }}>{unreadCount}</span>}
          </div>
          <div ref={listRef} className="notification-list">
            {items.length === 0 ? emptyState() : groupNotifications(items).map(([key, group]) => (
              <NotificationGroup key={key} group={group} onChoose={choose} onUnauthorized={onUnauthorized} onMuted={setMutedBoard} />
            ))}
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
                onLoadMore={loadMore}
              />
              {status === 'refreshing' && <span className="sr-only" role="status">Updating notifications</span>}
            </>}
            {unreadCount > 0 && <button className="notification-mark" type="button"
              disabled={status === 'refreshing' || status === 'loading-more'}
              onClick={() => void onMarkRead({ all: true })}>Mark all as seen</button>}
            {preference}
          </div>
        </div>
      </section>
    </>
  );
}
