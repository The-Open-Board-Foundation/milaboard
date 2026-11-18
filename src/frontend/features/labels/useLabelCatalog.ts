import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';

export function useLabelCatalog({ actorId, boardId, boardKey, boardLoaded, canWrite, catalogVersion = 0, onUnauthorized }: any) {
  const scopeKey = `${actorId || ''}\u0000${boardKey || ''}\u0000${boardId || ''}\u0000${boardLoaded ? 'loaded' : 'loading'}`;
  const [state, setState] = useState({ scopeKey: '', labels: [], error: '', loading: false });
  const requestRef = useRef(0);
  const currentScopeRef = useRef(scopeKey);
  const controllerRef = useRef<any>(null);
  const mountedRef = useRef(false);
  const catalogVersionRef = useRef(catalogVersion);
  useLayoutEffect(() => { currentScopeRef.current = scopeKey; }, [scopeKey]);

  const refresh = useCallback(async () => {
    if (!mountedRef.current || currentScopeRef.current !== scopeKey) return [];
    if (!actorId || !boardId || !boardLoaded) {
      setState({ scopeKey, labels: [], error: '', loading: false });
      return [];
    }
    const requestId = ++requestRef.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState(current => ({ scopeKey, labels: current.scopeKey === scopeKey ? current.labels : [], error: '', loading: true }));
    try {
      const result = await api.get(`/api/labels?boardId=${encodeURIComponent(boardId)}`, { signal: controller.signal, cache: 'no-store' });
      if (!mountedRef.current || requestId !== requestRef.current || currentScopeRef.current !== scopeKey || !Array.isArray(result?.labels)) return [];
      setState({ scopeKey, labels: result.labels, error: '', loading: false });
      return result.labels;
    } catch (error: any) {
      if (!mountedRef.current || requestId !== requestRef.current || currentScopeRef.current !== scopeKey || error.status === 0 && controller.signal.aborted) return [];
      if (error.status === 401) onUnauthorized?.();
      setState({ scopeKey, labels: [], error: error.message || 'Could not load labels.', loading: false });
      return [];
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, [actorId, boardId, boardLoaded, onUnauthorized, scopeKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.abort();
    const requestId = ++requestRef.current;
    if (!actorId || !boardId || !boardLoaded) {
      return undefined;
    }
    const load = async () => {
      const controller = new AbortController();
      controllerRef.current = controller;
      try {
        const result = await api.get(`/api/labels?boardId=${encodeURIComponent(boardId)}`, { signal: controller.signal, cache: 'no-store' });
        if (!mountedRef.current || requestId !== requestRef.current || currentScopeRef.current !== scopeKey || !Array.isArray(result?.labels)) return;
        setState({ scopeKey, labels: result.labels, error: '', loading: false });
      } catch (error: any) {
        if (!mountedRef.current || controller.signal.aborted || requestId !== requestRef.current || currentScopeRef.current !== scopeKey) return;
        if (error.status === 401) onUnauthorized?.();
        setState({ scopeKey, labels: [], error: error.message || 'Could not load labels.', loading: false });
      } finally {
        if (controllerRef.current === controller) controllerRef.current = null;
      }
    };
    void load();
    return () => {
      controllerRef.current?.abort();
      if (requestId === requestRef.current) requestRef.current += 1;
    };
  }, [actorId, boardId, boardLoaded, onUnauthorized, scopeKey]);

  useEffect(() => {
    const handleFocus = () => { void refresh(); };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refresh]);

  useEffect(() => {
    if (catalogVersionRef.current === catalogVersion) return;
    catalogVersionRef.current = catalogVersion;
    void refresh();
  }, [catalogVersion, refresh]);

  const mutate = useCallback(async (operation: any, ...args: any[]) => {
    const initialScope = scopeKey;
    if (!mountedRef.current || currentScopeRef.current !== initialScope) throw new Error('Board changed. Try again.');
    if (!canWrite) throw new Error('Labels cannot be changed on this board.');
    let result;
    try { result = await operation(...args); }
    catch (error: any) {
      if (mountedRef.current && currentScopeRef.current === initialScope && error.status === 401) onUnauthorized?.();
      throw error;
    }
    if (mountedRef.current && currentScopeRef.current === initialScope) await refresh();
    return result;
  }, [canWrite, onUnauthorized, refresh, scopeKey]);

  const create = useCallback((input: any) => mutate(api.post, '/api/labels', input), [mutate]);
  const rename = useCallback((id: any, name: any) => mutate(api.patch, `/api/labels/${encodeURIComponent(id)}`, { name }), [mutate]);
  const recolor = useCallback((id: any, color: any) => mutate(api.patch, `/api/labels/${encodeURIComponent(id)}`, { color }), [mutate]);
  const remove = useCallback((id: any) => mutate(api.delete, `/api/labels/${encodeURIComponent(id)}`), [mutate]);

  return {
    labels: state.scopeKey === scopeKey ? state.labels : [],
    error: state.scopeKey === scopeKey ? state.error : '',
    loading: Boolean(actorId && boardId && boardLoaded && (state.scopeKey !== scopeKey || state.loading)),
    refresh,
    create,
    rename,
    recolor,
    remove
  };
}
