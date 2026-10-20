import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';

const emptySnapshot = (actorKey, status = 'idle') => ({
  actorKey,
  items: [],
  unreadCount: 0,
  nextOffset: null,
  hasMore: false,
  status,
  error: ''
});

/** Load the signed-in user's notification inbox without carrying data between accounts. */
export function useNotifications(actorKey) {
  const [snapshot, setSnapshot] = useState(() => emptySnapshot(actorKey));
  const actorRef = useRef(actorKey);
  const requestRef = useRef(null);
  const requestSerialRef = useRef(0);
  const snapshotRef = useRef(snapshot);

  actorRef.current = actorKey;
  snapshotRef.current = snapshot;

  const cancelRequest = useCallback(() => {
    requestSerialRef.current += 1;
    requestRef.current?.abort();
    requestRef.current = null;
  }, []);

  const refresh = useCallback(async () => {
    if (!actorKey) return;
    cancelRequest();
    const serial = requestSerialRef.current;
    const controller = new AbortController();
    requestRef.current = controller;
    setSnapshot(previous => previous.actorKey === actorKey
      ? { ...previous, status: previous.items.length ? 'refreshing' : 'loading', error: '' }
      : emptySnapshot(actorKey, 'loading'));
    try {
      const response = await api.get('/api/notifications?offset=0', { signal: controller.signal, cache: 'no-store' });
      if (controller.signal.aborted || requestSerialRef.current !== serial || actorRef.current !== actorKey) return;
      const items = Array.isArray(response?.items) ? response.items : [];
      setSnapshot({
        actorKey,
        items,
        unreadCount: Number.isFinite(response?.unreadCount) ? Math.max(0, response.unreadCount) : 0,
        nextOffset: Number.isFinite(response?.nextOffset) ? response.nextOffset : null,
        hasMore: response?.hasMore === true,
        status: 'ready',
        error: ''
      });
    } catch (error) {
      if (controller.signal.aborted || requestSerialRef.current !== serial || actorRef.current !== actorKey) return;
      setSnapshot(previous => previous.actorKey === actorKey
        ? { ...previous, status: 'error', error: error?.message || 'Notifications could not be loaded.' }
        : { ...emptySnapshot(actorKey, 'error'), error: error?.message || 'Notifications could not be loaded.' });
    } finally {
      if (requestSerialRef.current === serial) requestRef.current = null;
    }
  }, [actorKey, cancelRequest]);

  const loadMore = useCallback(async () => {
    const current = snapshotRef.current;
    if (!actorKey || current.actorKey !== actorKey || current.nextOffset == null || !current.hasMore) return;
    cancelRequest();
    const serial = requestSerialRef.current;
    const controller = new AbortController();
    requestRef.current = controller;
    setSnapshot(previous => previous.actorKey === actorKey ? { ...previous, status: 'loading-more', error: '' } : previous);
    try {
      const response = await api.get(`/api/notifications?offset=${encodeURIComponent(current.nextOffset)}`, { signal: controller.signal, cache: 'no-store' });
      if (controller.signal.aborted || requestSerialRef.current !== serial || actorRef.current !== actorKey) return;
      setSnapshot(previous => {
        if (previous.actorKey !== actorKey) return previous;
        const byId = new Map(previous.items.map(item => [item.id, item]));
        for (const item of Array.isArray(response?.items) ? response.items : []) byId.set(item.id, item);
        return {
          ...previous,
          items: [...byId.values()],
          unreadCount: Number.isFinite(response?.unreadCount) ? Math.max(0, response.unreadCount) : previous.unreadCount,
          nextOffset: Number.isFinite(response?.nextOffset) ? response.nextOffset : null,
          hasMore: response?.hasMore === true,
          status: 'ready',
          error: ''
        };
      });
    } catch (error) {
      if (controller.signal.aborted || requestSerialRef.current !== serial || actorRef.current !== actorKey) return;
      setSnapshot(previous => previous.actorKey === actorKey
        ? { ...previous, status: 'error', error: error?.message || 'More notifications could not be loaded.' }
        : previous);
    } finally {
      if (requestSerialRef.current === serial) requestRef.current = null;
    }
  }, [actorKey, cancelRequest]);

  const markRead = useCallback(async item => {
    if (!actorKey || actorRef.current !== actorKey || !item?.id || !Number.isFinite(item.version)) return false;
    try {
      await api.post('/api/notifications/read', { items: [{ id: item.id, version: item.version }] });
      if (actorRef.current !== actorKey) return false;
      await refresh();
      return true;
    } catch {
      if (actorRef.current === actorKey) void refresh();
      return false;
    }
  }, [actorKey, refresh]);

  useEffect(() => {
    cancelRequest();
    actorRef.current = actorKey;
    setSnapshot(emptySnapshot(actorKey, actorKey ? 'loading' : 'idle'));
    if (!actorKey) return () => cancelRequest();

    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 30_000);
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      cancelRequest();
    };
  }, [actorKey, cancelRequest, refresh]);

  const visible = snapshot.actorKey === actorKey ? snapshot : emptySnapshot(actorKey, actorKey ? 'loading' : 'idle');
  return { ...visible, refresh, loadMore, markRead };
}
