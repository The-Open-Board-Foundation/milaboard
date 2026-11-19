import { useCallback, useEffect, useRef, useState } from 'react';
import { createId } from '../../../shared/id';
import { api } from '../../lib/api';
import { quickNotesPath } from '../../../shared/api/routes';

const collectionPath = quickNotesPath;
const messageFor = (error: any) => error?.message || 'Quick Notes could not be saved.';
const accountChanged = () => Object.assign(new Error('Account changed before the request finished.'), { name: 'AbortError' });
const emptyCollection = (userId: any) => ({ userId, items: [] as any, totalCount: 0, nextCursor: null as any, loading: Boolean(userId), loadingMore: false, error: '' });

export function useQuickNotes(userId: any) {
  const [snapshot, setSnapshot] = useState(() => emptyCollection(userId));
  const view = snapshot.userId === userId ? snapshot : emptyCollection(userId);
  const { items, totalCount, nextCursor, loading, loadingMore, error } = view;
  const itemsRef = useRef<any>([]);
  const setForUser = useCallback((update: any) => setSnapshot(current => {
    const base = current.userId === userId ? current : emptyCollection(userId);
    return typeof update === 'function' ? update(base) : { ...base, ...update };
  }), [userId]);
  const epochRef = useRef(0);
  const listRequestRef = useRef(0);
  const moreRequestRef = useRef(false);
  const mutationLockRef = useRef(false);
  const mutationTokenRef = useRef(0);
  const pendingCreateRef = useRef(null);

  const isCurrent = useCallback((epoch: any) => epoch === epochRef.current, []);

  useEffect(() => { itemsRef.current = items; }, [items]);

  const refresh = useCallback(async () => {
    const epoch = epochRef.current;
    if (!userId || !isCurrent(epoch) || mutationLockRef.current) return;
    const requestId = ++listRequestRef.current;
    moreRequestRef.current = false;
    setForUser({ loading: true, loadingMore: false, error: '' });
    try {
      const page = await api.get(collectionPath);
      if (!isCurrent(epoch) || requestId !== listRequestRef.current) return;
      itemsRef.current = page.items || [];
      setForUser({ items: itemsRef.current, totalCount: page.totalCount || 0, nextCursor: page.nextCursor || null });
    } catch (requestError: any) {
      if (isCurrent(epoch) && requestId === listRequestRef.current) setForUser({ error: messageFor(requestError), loading: false });
    } finally {
      if (isCurrent(epoch) && requestId === listRequestRef.current) setForUser({ loading: false });
    }
  }, [isCurrent, setForUser, userId]);

  useEffect(() => {
    const epoch = ++epochRef.current;
    listRequestRef.current += 1;
    moreRequestRef.current = false;
    pendingCreateRef.current = null;
    mutationLockRef.current = false;
    mutationTokenRef.current += 1;
    itemsRef.current = [];

    if (userId) {
      const requestId = listRequestRef.current;
      api.get(collectionPath).then(page => {
        if (!isCurrent(epoch) || requestId !== listRequestRef.current) return;
        itemsRef.current = page.items || [];
        setForUser({ items: itemsRef.current, totalCount: page.totalCount || 0, nextCursor: page.nextCursor || null, loading: false });
      }).catch(requestError => {
        if (isCurrent(epoch) && requestId === listRequestRef.current) setForUser({ error: messageFor(requestError), loading: false });
      }).finally(() => {
        if (isCurrent(epoch) && requestId === listRequestRef.current) setForUser({ loading: false });
      });
    }
    return () => {
      if (epochRef.current === epoch) epochRef.current += 1;
    };
  }, [isCurrent, setForUser, userId]);

  const loadMore = useCallback(async () => {
    const epoch = epochRef.current;
    if (!userId || !nextCursor || moreRequestRef.current || mutationLockRef.current) return;
    const listRequestId = listRequestRef.current;
    moreRequestRef.current = true;
    setForUser({ loadingMore: true, error: '' });
    try {
      const page = await api.get(`${collectionPath}?cursor=${encodeURIComponent(nextCursor)}`);
      if (!isCurrent(epoch) || listRequestId !== listRequestRef.current) return;
      const nextItems = (() => {
        const current = itemsRef.current;
        const byId = new Map<any, any>(current.map((item: any) => [item.id, item]));
        for (const item of page.items || []) byId.set(item.id, item);
        return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
      })();
      itemsRef.current = nextItems;
      setForUser({ items: nextItems, totalCount: page.totalCount || 0, nextCursor: page.nextCursor || null });
    } catch (requestError: any) {
      if (isCurrent(epoch) && listRequestId === listRequestRef.current) setForUser({ error: messageFor(requestError) });
    } finally {
      if (isCurrent(epoch) && listRequestId === listRequestRef.current) {
        moreRequestRef.current = false;
        setForUser({ loadingMore: false });
      }
    }
  }, [isCurrent, nextCursor, setForUser, userId]);

  const rememberItem = useCallback((item: any, { incrementCount = false }: any = {}) => {
    const existed = itemsRef.current.some((current: any) => current.id === item.id);
    const nextItems = [...itemsRef.current.filter((current: any) => current.id !== item.id), item]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    itemsRef.current = nextItems;
    setForUser((current: any) => ({ ...current, items: nextItems,
      totalCount: current.totalCount + (incrementCount && !existed ? 1 : 0) }));
  }, [setForUser]);

  const invalidateListRequests = useCallback(() => {
    listRequestRef.current += 1;
    moreRequestRef.current = false;
    setForUser({ loading: false, loadingMore: false });
  }, [setForUser]);

  const create = useCallback(async (content: any, draftKey: any) => {
    const epoch = epochRef.current;
    if (!userId) throw new Error('Sign in to use Quick Notes.');
    if (mutationLockRef.current) throw new Error('A Quick Note save is already in progress.');
    mutationLockRef.current = true;
    const mutationToken = ++mutationTokenRef.current;
    invalidateListRequests();
    const signature = JSON.stringify(content);
    let createdSuccessfully = false;
    let pending: any = pendingCreateRef.current;
    const resolvePending = async (unresolved: any) => {
      const resolved = await api.post(collectionPath, {
        createKey: unresolved.key, contentType: 'note', content: unresolved.content
      });
      if (!isCurrent(epoch)) throw accountChanged();
      if (pendingCreateRef.current === unresolved) pendingCreateRef.current = null;
      createdSuccessfully = true;
      rememberItem(resolved.item, { incrementCount: true });
      return resolved.item;
    };
    if (pending && (pending.draftKey !== draftKey || pending.signature !== signature)) {
      try {
        const resolved = await resolvePending(pending);
        if (pending.draftKey === draftKey) return resolved;
        pending = null;
      } catch (error: any) {
        if (!isCurrent(epoch)) throw accountChanged();
        if (error?.status >= 400 && error.status < 500) pendingCreateRef.current = null;
        throw error;
      } finally {
        if (mutationTokenRef.current === mutationToken) {
          mutationLockRef.current = false;
          if (createdSuccessfully && isCurrent(epoch)) void refresh();
        }
      }
      if (pending === null && mutationTokenRef.current === mutationToken) {
        mutationLockRef.current = true;
        invalidateListRequests();
      }
    }
    if (!pending) {
      pending = { signature, content, key: createId(32), draftKey };
      pendingCreateRef.current = pending;
    }
    try {
      const result = await api.post(collectionPath, { createKey: pending.key, contentType: 'note', content: pending.content });
      if (!isCurrent(epoch)) throw accountChanged();
      pendingCreateRef.current = null;
      createdSuccessfully = true;
      rememberItem(result.item, { incrementCount: true });
      return result.item;
    } catch (error: any) {
      if (!isCurrent(epoch)) throw accountChanged();
      if (error?.status >= 400 && error.status < 500) pendingCreateRef.current = null;
      throw error;
    } finally {
      if (mutationTokenRef.current === mutationToken) {
        mutationLockRef.current = false;
        if (createdSuccessfully && isCurrent(epoch)) void refresh();
      }
    }
  }, [invalidateListRequests, isCurrent, refresh, rememberItem, userId]);

  const update = useCallback(async (id: any, expectedRevision: any, content: any) => {
    const epoch = epochRef.current;
    if (!userId) throw new Error('Sign in to use Quick Notes.');
    if (mutationLockRef.current) throw new Error('A Quick Note save is already in progress.');
    mutationLockRef.current = true;
    const mutationToken = ++mutationTokenRef.current;
    invalidateListRequests();
    try {
      const result = await api.put(`${collectionPath}/${encodeURIComponent(id)}`, { expectedRevision, content });
      if (!isCurrent(epoch)) throw accountChanged();
      rememberItem(result.item);
      return result.item;
    } catch (error: any) {
      if (!isCurrent(epoch)) throw accountChanged();
      throw error;
    } finally { if (mutationTokenRef.current === mutationToken) mutationLockRef.current = false; }
  }, [invalidateListRequests, isCurrent, rememberItem, userId]);

  const get = useCallback(async (id: any) => {
    const epoch = epochRef.current;
    try {
      const result = await api.get(`${collectionPath}/${encodeURIComponent(id)}`);
      if (!isCurrent(epoch)) throw accountChanged();
      return result.item;
    } catch (error: any) {
      if (!isCurrent(epoch)) throw accountChanged();
      throw error;
    }
  }, [isCurrent]);

  const remove = useCallback(async (id: any, expectedRevision: any) => {
    const epoch = epochRef.current;
    if (!userId) throw new Error('Sign in to use Quick Notes.');
    if (mutationLockRef.current) throw new Error('A Quick Note save is already in progress.');
    mutationLockRef.current = true;
    const mutationToken = ++mutationTokenRef.current;
    invalidateListRequests();
    try {
      const result = await api.delete(`${collectionPath}/${encodeURIComponent(id)}`, { expectedRevision });
      if (!isCurrent(epoch)) throw accountChanged();
      const existed = itemsRef.current.some((item: any) => item.id === id);
      const nextItems = itemsRef.current.filter((item: any) => item.id !== id);
      itemsRef.current = nextItems;
      if (!existed) setForUser((current: any) => ({ ...current, items: nextItems }));
      if (existed) setForUser((current: any) => ({ ...current, items: nextItems, totalCount: Math.max(0, current.totalCount - 1) }));
      return result;
    } catch (error: any) {
      if (!isCurrent(epoch)) throw accountChanged();
      throw error;
    } finally { if (mutationTokenRef.current === mutationToken) mutationLockRef.current = false; }
  }, [invalidateListRequests, isCurrent, setForUser, userId]);

  return { items, totalCount, nextCursor, loading, loadingMore, error, refresh, loadMore, create, update, get, remove };
}
