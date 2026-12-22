import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { notificationsPath, notificationsReadPath, notificationsRevalidatePath } from '../../../shared/api/routes';
import type { DesktopFeedItem } from './desktopNotificationTypes';

const MAX_REVALIDATED_ITEMS = 1000;
const notificationKey = (item: any) => `${item.type || 'board-change'}:${item.id}`;
const arrayOrEmpty = (value: any) => Array.isArray(value) ? value : [];
const unreadCountFrom = (response: any, fallback: any) => Number.isFinite(response?.unreadCount) ? Math.max(0, response.unreadCount) : fallback;

const findUpdatedActivityKeys = (items: any[], byId: Map<any, any>, latestKeys: Set<any>) => items.filter((item: any) => {
  if ((item.type || 'board-change') !== 'board-change') return false;
  const latest = byId.get(notificationKey(item));
  return latest && latestKeys.has(notificationKey(item))
    && (latest.version !== item.version || latest.updatedAt !== item.updatedAt);
}).map(notificationKey);

function revalidatedNewActivity(previous: any, response: any, byId: Map<any, any>, latestKeys: Set<any>, loadedKeys: Set<any>, updatedActivityKeys: any[]) {
  if (!Array.isArray(response?.firstPageKeys)) {
    const pendingNewKeys = new Set<any>(previous.newActivityKeys);
    const responseNewCount = Number.isFinite(response?.newCount) ? Math.max(0, response.newCount) : 0;
    return { pendingNewKeys, newCount: Math.max(pendingNewKeys.size, responseNewCount, updatedActivityKeys.length) };
  }
  const pendingNewKeys = new Set<any>([
    ...previous.newActivityKeys.filter((key: any) => byId.has(key)),
    ...[...latestKeys].filter(key => !loadedKeys.has(key)),
    ...updatedActivityKeys
  ]);
  return { pendingNewKeys, newCount: pendingNewKeys.size };
}

function appendNotificationPage(previous: any, response: any) {
  const byId = new Map<any, any>(previous.items.map((item: any) => [notificationKey(item), item]));
  for (const item of arrayOrEmpty(response?.items)) byId.set(notificationKey(item), item);
  const orderedItems = [...byId.values()];
  const shifted = orderedItems.length > MAX_REVALIDATED_ITEMS;
  return {
    ...previous,
    items: shifted ? orderedItems.slice(-MAX_REVALIDATED_ITEMS) : orderedItems,
    unreadCount: unreadCountFrom(response, previous.unreadCount),
    nextCursor: typeof response?.nextCursor === 'string' ? response.nextCursor : null,
    nextOffset: Number.isFinite(response?.nextOffset) ? response.nextOffset : null,
    paginationMode: previous.paginationMode,
    paginationWarning: typeof response?.paginationWarning === 'string' ? response.paginationWarning : previous.paginationWarning,
    latestAvailable: previous.latestAvailable || shifted,
    notice: shifted
      ? 'Showing older alerts. The latest loaded alerts are hidden. Select Show latest notifications to return.'
      : previous.notice,
    hasMore: response?.hasMore === true,
    status: 'ready',
    error: ''
  };
}

const canLoadMorePage = (current: any) => current.hasMore && (current.paginationMode === 'offset'
  ? current.nextOffset != null
  : current.nextCursor != null);

const nextPagePath = (current: any) => current.paginationMode === 'offset'
  ? `${notificationsPath}?offset=${encodeURIComponent(current.nextOffset)}`
  : `${notificationsPath}?cursor=${encodeURIComponent(current.nextCursor)}`;
const emptySnapshot = (actorKey: any, status = 'idle') => ({
  actorKey,
  items: [] as any,
  desktopItems: [] as DesktopFeedItem[],
  unreadCount: 0,
  nextCursor: null as any,
  nextOffset: null as any,
  paginationMode: 'cursor',
  paginationWarning: '',
  newCount: 0,
  newActivityKeys: [] as any,
  latestAvailable: false,
  notice: '',
  hasMore: false,
  status,
  error: ''
});

/** Load the signed-in user's notification inbox without carrying data between accounts. */
export function useNotifications(actorKey: any) {
  const [snapshot, setSnapshot] = useState(() => emptySnapshot(actorKey));
  const actorRef = useRef(actorKey);
  const requestRef = useRef<any>(null);
  const requestSerialRef = useRef(0);
  const snapshotRef = useRef(snapshot);

  actorRef.current = actorKey;
  snapshotRef.current = snapshot;

  const cancelRequest = useCallback(() => {
    requestSerialRef.current += 1;
    requestRef.current?.abort();
    requestRef.current = null;
  }, []);

  const refresh = useCallback(async (notice = '') => {
    if (typeof notice !== 'string') notice = '';
    if (!actorKey) return;
    cancelRequest();
    const serial = requestSerialRef.current;
    const controller = new AbortController();
    requestRef.current = controller;
    setSnapshot(previous => {
      if (requestSerialRef.current !== serial || actorRef.current !== actorKey) return previous;
      const base = previous.actorKey === actorKey ? previous : emptySnapshot(actorKey);
      return { ...base, items: [], status: 'loading', error: '', newCount: 0, newActivityKeys: [], latestAvailable: false, notice };
    });
    try {
      const response = await api.get(`${notificationsPath}?limit=100`, { signal: controller.signal, cache: 'no-store' });
      if (controller.signal.aborted || requestSerialRef.current !== serial || actorRef.current !== actorKey) return;
      const items = Array.isArray(response?.items) ? response.items : [];
      setSnapshot(previous => {
        if (requestSerialRef.current !== serial || actorRef.current !== actorKey) return previous;
        const base = previous.actorKey === actorKey ? previous : emptySnapshot(actorKey);
        return {
          ...base,
          items,
          desktopItems: items,
          unreadCount: Number.isFinite(response?.unreadCount) ? Math.max(0, response.unreadCount) : 0,
          nextCursor: typeof response?.nextCursor === 'string' ? response.nextCursor : null,
          nextOffset: Number.isFinite(response?.nextOffset) ? response.nextOffset : null,
          paginationMode: response?.paginationMode === 'offset' ? 'offset' : 'cursor',
          paginationWarning: typeof response?.paginationWarning === 'string' ? response.paginationWarning : '',
          newCount: 0,
          newActivityKeys: [],
          latestAvailable: false,
          notice,
          hasMore: response?.hasMore === true,
          status: 'ready',
          error: ''
        };
      });
    } catch (error: any) {
      if (controller.signal.aborted || requestSerialRef.current !== serial || actorRef.current !== actorKey) return;
      setSnapshot(previous => {
        if (requestSerialRef.current !== serial || actorRef.current !== actorKey) return previous;
        const base = previous.actorKey === actorKey ? previous : emptySnapshot(actorKey);
        return { ...base, items: [], desktopItems: [], nextCursor: null, nextOffset: null, hasMore: false, newCount: 0, newActivityKeys: [], latestAvailable: false, status: 'error', error: error?.message || 'Notifications could not be loaded.' };
      });
    } finally {
      if (requestSerialRef.current === serial) requestRef.current = null;
    }
  }, [actorKey, cancelRequest]);

  const revalidate = useCallback(async () => {
    const current = snapshotRef.current;
    if (!actorKey || current.actorKey !== actorKey || actorRef.current !== actorKey) return false;
    cancelRequest();
    const serial = requestSerialRef.current;
    const controller = new AbortController();
    requestRef.current = controller;
    setSnapshot(previous => previous.actorKey === actorKey && requestSerialRef.current === serial && actorRef.current === actorKey
      ? { ...previous, status: 'refreshing', error: '' }
      : previous);
    try {
      const items = current.items.map((item: any) => ({ id: item.id, type: item.type || 'board-change' }));
      const response = await api.post(notificationsRevalidatePath, { items }, { signal: controller.signal });
      if (controller.signal.aborted || requestSerialRef.current !== serial || actorRef.current !== actorKey) return false;
      const byId = new Map<any, any>(arrayOrEmpty(response?.items).map((item: any) => [notificationKey(item), item]));
      const latestKeys = new Set<any>(arrayOrEmpty(response?.firstPageKeys));
      const loadedKeys = new Set<any>(current.items.map(notificationKey));
      const updatedActivityKeys = findUpdatedActivityKeys(current.items, byId, latestKeys);
      const freshById = new Map<string, any>(arrayOrEmpty(response?.newFirstPageItems)
        .map((item: any) => [notificationKey(item), item]));
      const desktopItems = [...latestKeys].flatMap(key => {
        const item = byId.get(key) ?? freshById.get(key);
        return item ? [item] : [];
      });
      setSnapshot(previous => {
        if (previous.actorKey !== actorKey || requestSerialRef.current !== serial || actorRef.current !== actorKey) return previous;
        const { pendingNewKeys, newCount } = revalidatedNewActivity(previous, response, byId, latestKeys, loadedKeys, updatedActivityKeys);
        return {
          ...previous,
          items: current.items.map((item: any) => byId.get(notificationKey(item))).filter(Boolean),
          desktopItems,
          unreadCount: unreadCountFrom(response, previous.unreadCount),
          newActivityKeys: [...pendingNewKeys],
          newCount,
          status: 'ready',
          error: ''
        };
      });
      return true;
    } catch (error: any) {
      if (controller.signal.aborted || requestSerialRef.current !== serial || actorRef.current !== actorKey) return false;
      setSnapshot(previous => previous.actorKey === actorKey
        && requestSerialRef.current === serial && actorRef.current === actorKey
        ? { ...previous, items: [], desktopItems: [], nextCursor: null, nextOffset: null, hasMore: false, newCount: 0, newActivityKeys: [], status: 'error', error: error?.message || 'Notifications could not be revalidated.' }
        : previous);
      return false;
    } finally {
      if (requestSerialRef.current === serial) requestRef.current = null;
    }
  }, [actorKey, cancelRequest]);

  const loadMore = useCallback(async () => {
    const current = snapshotRef.current;
    if (!actorKey || current.actorKey !== actorKey || !canLoadMorePage(current)) return;
    cancelRequest();
    const serial = requestSerialRef.current;
    const controller = new AbortController();
    requestRef.current = controller;
    setSnapshot(previous => previous.actorKey === actorKey && requestSerialRef.current === serial && actorRef.current === actorKey
      ? { ...previous, status: 'loading-more', error: '' }
      : previous);
    try {
      const response = await api.get(nextPagePath(current), { signal: controller.signal, cache: 'no-store' });
      if (controller.signal.aborted || requestSerialRef.current !== serial || actorRef.current !== actorKey) return;
      setSnapshot(previous => {
        if (previous.actorKey !== actorKey || requestSerialRef.current !== serial || actorRef.current !== actorKey) return previous;
        return appendNotificationPage(previous, response);
      });
    } catch (error: any) {
      if (controller.signal.aborted || requestSerialRef.current !== serial || actorRef.current !== actorKey) return;
      if (error?.status === 410) {
        void refresh('This notification page expired. Showing the latest notifications.');
        return;
      }
      setSnapshot(previous => previous.actorKey === actorKey
        && requestSerialRef.current === serial && actorRef.current === actorKey
        ? { ...previous, items: [], desktopItems: [], nextCursor: null, nextOffset: null, hasMore: false, status: 'error', error: error?.message || 'More notifications could not be loaded.' }
        : previous);
    } finally {
      if (requestSerialRef.current === serial) requestRef.current = null;
    }
  }, [actorKey, cancelRequest, refresh]);

  const markRead = useCallback(async (item: any) => {
    if (!actorKey || actorRef.current !== actorKey || !item) return false;
    try {
      if (item.all || item.scope) {
        await api.post(notificationsReadPath, item.scope || { all: true });
      } else {
        if (!item.id || !Number.isFinite(item.version)) return false;
        const readItem: any = { id: item.id, version: item.version };
        if (item.type === 'task-reminder' || item.type === 'task-assignment' || item.type === 'mention') readItem.type = item.type;
        await api.post(notificationsReadPath, { items: [readItem] });
      }
      if (actorRef.current !== actorKey) return false;
      return await revalidate();
    } catch {
      if (actorRef.current === actorKey) void revalidate();
      return false;
    }
  }, [actorKey, revalidate]);

  useEffect(() => {
    cancelRequest();
    actorRef.current = actorKey;
    setSnapshot(emptySnapshot(actorKey, actorKey ? 'loading' : 'idle'));
    if (!actorKey) return () => cancelRequest();

    void refresh();
    const sync = () => {
      const current = snapshotRef.current;
      if (requestRef.current || current.actorKey !== actorKey || current.status === 'loading'
          || current.status === 'refreshing' || current.status === 'loading-more') return;
      if (current.status === 'ready') void revalidate();
      else void refresh();
    };
    const interval = window.setInterval(sync, 30_000);
    const onFocus = sync;
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      cancelRequest();
    };
  }, [actorKey, cancelRequest, refresh, revalidate]);

  const visible = snapshot.actorKey === actorKey ? snapshot : emptySnapshot(actorKey, actorKey ? 'loading' : 'idle');
  return { ...visible, refresh, revalidate, loadMore, markRead };
}
