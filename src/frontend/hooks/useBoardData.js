import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api.js';

const HOME_CRUMB = { id: 'home', title: 'Home', color: null, icon: 'home' };
const coordinatorKey = (shared, id) => shared ? `shared:${id}` : id;

// Owns the current board's server-backed state. Saves are serialized across
// boards, so a slow, older snapshot can never overwrite a newer one.
export function useBoardData({ boardId = 'home', enabled = true, authState, onUnauthorized, onBoardWillLoad, readOnly = false, shared = false, operationCoordinator }) {
  const currentBoardId = boardId || 'home';
  const [items, setItems] = useState([]);
  const [breadcrumbs, setBreadcrumbs] = useState([HOME_CRUMB]);
  const [childCounts, setChildCounts] = useState({});
  const [saveStatus, setSaveStatus] = useState('saved');
  const [loadErrorState, setLoadErrorState] = useState(null);
  const [loadGeneration, setLoadGeneration] = useState(0);
  const [isLoaded, setIsLoaded] = useState(false);
  const [accessRole, setAccessRole] = useState(shared ? null : 'owner');
  const [serverReadOnly, setServerReadOnly] = useState(false);
  const [trashed, setTrashed] = useState(false);
  const [loadedIdentity, setLoadedIdentity] = useState(null);
  const [realtimeAttempt, setRealtimeAttempt] = useState(0);
  const [presence, setPresence] = useState({});

  const hasLoadedBoardRef = useRef(false);
  const currentBoardIdRef = useRef(currentBoardId);
  const enabledRef = useRef(enabled);
  const accessRoleRef = useRef(accessRole);
  const canEditRef = useRef(false);
  const serverReadOnlyRef = useRef(false);
  const trashedRef = useRef(false);
  const loadedIdentityRef = useRef(null);
  const loadedPayloadRef = useRef(null);
  const loadGenerationRef = useRef(0);
  const activeLoadScopeRef = useRef(null);
  const loadAbortRef = useRef(null);
  const realtimeRef = useRef(null);
  const realtimeRevisionRef = useRef(0);
  const presenceQueueRef = useRef(null);
  const presenceTimerRef = useRef(null);
  const selfConnectionIdRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const presenceSentAtRef = useRef(0);
  const localChangeVersionRef = useRef(0);
  const coordinatorRef = useRef(operationCoordinator);
  const itemsRef = useRef(items);
  const actorKey = authState && authState !== false
    ? (authState.homeBoardId || authState.email || authState.username || '')
    : '';
  const activeLoadScope = enabled
    ? `${actorKey}\u0000${shared ? 'shared' : 'owner'}\u0000${currentBoardId}`
    : null;
  const advanceLoadGeneration = useCallback(() => {
    const next = loadGenerationRef.current + 1;
    loadGenerationRef.current = next;
    setLoadGeneration(next);
    return next;
  }, []);
  const reportLoadError = useCallback((message, generation = loadGenerationRef.current, scope = activeLoadScope) => {
    setLoadErrorState({ message, generation, scope });
  }, [activeLoadScope]);
  const loadErrorIsCurrent = Boolean(enabled && loadErrorState
    && loadErrorState.generation === loadGeneration
    && loadErrorState.scope === activeLoadScope);
  const loadError = loadErrorIsCurrent ? loadErrorState.message : null;
  const loadErrorBoardId = loadErrorIsCurrent ? currentBoardId : null;
  useEffect(() => { itemsRef.current = items; }, [items]);
  useEffect(() => { coordinatorRef.current = operationCoordinator; }, [operationCoordinator]);
  useLayoutEffect(() => {
    currentBoardIdRef.current = currentBoardId;
    enabledRef.current = enabled;
    if (activeLoadScopeRef.current !== activeLoadScope) {
      // Invalidate old request errors before passive effects start the next
      // load. This also fences a retry of the same board after disable/enable.
      advanceLoadGeneration();
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
      activeLoadScopeRef.current = activeLoadScope;
    }
  }, [activeLoadScope, advanceLoadGeneration, currentBoardId, enabled]);
  useEffect(() => { accessRoleRef.current = accessRole; }, [accessRole]);
  const syncCanEditRef = useCallback(() => {
    canEditRef.current = enabledRef.current && hasLoadedBoardRef.current
      && loadedIdentityRef.current === coordinatorKey(shared, currentBoardIdRef.current)
      && !readOnly && !serverReadOnlyRef.current
      && (accessRoleRef.current === 'editor' || accessRoleRef.current === 'owner');
  }, [readOnly, shared]);
  const updateAccess = useCallback((role, metadata = {}) => {
    accessRoleRef.current = role;
    setAccessRole(role);
    if (metadata.readOnly !== undefined) {
      serverReadOnlyRef.current = Boolean(metadata.readOnly || metadata.trashed);
      setServerReadOnly(serverReadOnlyRef.current);
    } else if (metadata.trashed !== undefined) {
      serverReadOnlyRef.current = Boolean(metadata.trashed);
      setServerReadOnly(serverReadOnlyRef.current);
    }
    if (metadata.trashed !== undefined) {
      trashedRef.current = Boolean(metadata.trashed);
      setTrashed(trashedRef.current);
    }
    syncCanEditRef();
  }, [syncCanEditRef]);
  useEffect(() => {
    // Board identity and permission must reset before a new external fetch.
    if (!enabled) {
      advanceLoadGeneration();
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
      hasLoadedBoardRef.current = false;
      canEditRef.current = false;
      loadedIdentityRef.current = null;
      // Pausing board loading is a route transition. Keep coordinator data;
      // clear only the active view state.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoadedIdentity(null);
      setIsLoaded(false);
      setLoadErrorState(null);
      return;
    }
    setIsLoaded(false);
    setLoadedIdentity(null);
    loadedIdentityRef.current = null;
    hasLoadedBoardRef.current = false;
    canEditRef.current = false;
    serverReadOnlyRef.current = false;
    trashedRef.current = false;
    setServerReadOnly(false);
    setTrashed(false);
    if (shared) {
      setAccessRole(null);
      accessRoleRef.current = null;
    } else {
      setAccessRole('owner');
      accessRoleRef.current = 'owner';
    }
  }, [advanceLoadGeneration, currentBoardId, enabled, shared]);
  useEffect(() => {
    // Presence is scoped to the active subscription.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPresence({});
    selfConnectionIdRef.current = null;
    presenceQueueRef.current = null;
    clearTimeout(presenceTimerRef.current);
    presenceTimerRef.current = null;
  }, [currentBoardId, enabled, shared]);

  const canEdit = enabled && isLoaded && loadedIdentity === coordinatorKey(shared, currentBoardId)
    && !readOnly && !serverReadOnly
    && (accessRole === 'editor' || accessRole === 'owner');
  useEffect(() => { canEditRef.current = canEdit; }, [canEdit]);

  useEffect(() => {
    const coordinator = coordinatorRef.current;
    if (!enabled || !coordinator?.subscribe) return undefined;
    return coordinator.subscribe((event) => {
      if (!enabledRef.current) return;
      if (event?.boardId && event.boardId !== currentBoardIdRef.current) return;
      const key = coordinatorKey(shared, currentBoardIdRef.current);
      if (!hasLoadedBoardRef.current || loadedIdentityRef.current !== key) return;
      const current = coordinator.getBoard?.(key);
      if (!current && shared) {
        if (accessRoleRef.current === 'editor' || accessRoleRef.current === 'owner') {
          setAccessRole(null);
          accessRoleRef.current = null;
          canEditRef.current = false;
          reportLoadError('This shared board is no longer available.');
        }
        return;
      }
      const role = shared ? current?.payload?.accessRole || null : 'owner';
      if (current) {
        updateAccess(role, current.payload || {});
        itemsRef.current = current.items || [];
        setItems(itemsRef.current);
        if (current.payload?.breadcrumbs) setBreadcrumbs(current.payload.breadcrumbs);
        if (current.payload?.childCounts) setChildCounts(current.payload.childCounts);
      }
      if (!canEditRef.current) return;
      setSaveStatus(coordinator.status || 'saved');
    });
  }, [enabled, operationCoordinator, reportLoadError, shared, updateAccess]);

  // Persistent messages carry a complete, access-filtered confirmed board.
  // The coordinator decides when local pending work permits its use.
  useEffect(() => {
    if (!enabled || !authState || !isLoaded || loadedIdentity !== coordinatorKey(shared, currentBoardId)) return undefined;
    const boardKey = loadedIdentity;
    const coordinator = operationCoordinator;
    const boardState = coordinator?.getBoard(boardKey);
    const stableId = boardState?.payload?.sharedBoardId || loadedPayloadRef.current?.sharedBoardId;
    if (!stableId) return undefined;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const namespace = shared ? 'shared' : 'owner';
    const socket = new WebSocket(`${protocol}//${window.location.host}/api/boards/subscribe?board=${encodeURIComponent(stableId)}&namespace=${namespace}&requestId=${encodeURIComponent(currentBoardId)}`);
    realtimeRef.current = socket;
    realtimeRevisionRef.current = 0;
    const generation = loadGenerationRef.current;
    let closed = false;
    const isCurrent = () => enabledRef.current && !closed && coordinatorRef.current === coordinator
      && generation === loadGenerationRef.current && loadedIdentityRef.current === boardKey;
    const setRole = (role, metadata = {}) => {
      updateAccess(role, metadata);
      coordinator?.setBoardAccess(boardKey, role, metadata);
    };
    const revoke = () => {
      setRole(null, { readOnly: false, trashed: false });
      hasLoadedBoardRef.current = false;
      loadedIdentityRef.current = null;
      setLoadedIdentity(null);
      setIsLoaded(false);
      itemsRef.current = [];
      setItems([]);
      setBreadcrumbs([]);
      setChildCounts({});
      setPresence({});
      reportLoadError('This board is no longer available.');
    };
    socket.onmessage = ({ data }) => {
      if (!isCurrent()) return;
      let message;
      try { message = JSON.parse(data); } catch { return; }
      if (message.type === 'board.referencesChanged' && message.boardId === stableId) {
        coordinator?.updateBoardReferenceCounts(boardKey, message.childCounts, message.childRevisions);
        return;
      }
      if (message.type === 'board.referenceAccessChanged' && message.boardId === stableId && message.payload) {
        coordinator?.applyReferenceAccessProjection(boardKey, message.payload);
        return;
      }
      if (message.type === 'snapshot' || message.type === 'board.operation') {
        if (message.boardId !== stableId || !Number.isSafeInteger(message.revision) || !message.payload) return;
        const revision = message.revision;
        if (message.type === 'board.operation') {
          if (revision <= realtimeRevisionRef.current) return;
          if (revision !== realtimeRevisionRef.current + 1) {
            socket.send(JSON.stringify({ type: 'recover', revision: realtimeRevisionRef.current }));
            return;
          }
        } else if (revision < realtimeRevisionRef.current) return;
        realtimeRevisionRef.current = revision;
        setRole(message.payload.accessRole || (shared ? null : 'owner'), message.payload);
        coordinator?.applyRemotePayload(boardKey, message.payload).catch(error => {
          if (isCurrent()) reportLoadError(error.message || 'Live update failed. Refresh the board.');
        });
        return;
      }
      if (message.type === 'access.changed' && message.boardId === stableId) {
        if (!message.role) revoke();
        else setRole(message.role, message);
        return;
      }
      if (message.type === 'presence.roster') {
        selfConnectionIdRef.current = message.selfConnectionId;
        setPresence(Object.fromEntries((message.users || [])
          .filter(entry => entry.connectionId !== message.selfConnectionId)
          .map(entry => [entry.connectionId, { ...entry, ...entry.payload }])));
      } else if (message.type === 'presence.leave') {
        setPresence(current => {
          const next = { ...current }; delete next[message.connectionId]; return next;
        });
      } else if (message.type === 'presence.join' || message.type === 'presence.update') {
        const id = message.connectionId;
        if (id && id !== selfConnectionIdRef.current) setPresence(current => ({
          ...current, [id]: { ...current[id], ...message, ...message.payload }
        }));
      }
    };
    socket.onclose = async (event) => {
      if (realtimeRef.current === socket) realtimeRef.current = null;
      if (!isCurrent()) return;
      setPresence({});
      if (event.code === 4403) { revoke(); return; }
      // A rejected upgrade has no readable HTTP status in the browser. Check
      // access through HTTP so revocation during a disconnect cannot leave an
      // endless reconnect loop with editing controls still enabled.
      try {
        await api.get(`/api/${shared ? 'shared-boards' : 'boards'}/${encodeURIComponent(currentBoardId)}`);
      } catch (error) {
        if (!isCurrent()) return;
        if ([401, 403, 404].includes(error.status)) {
          revoke();
          if (error.status === 401) onUnauthorized?.();
          return;
        }
      }
      if (!isCurrent()) return;
      reconnectTimerRef.current = setTimeout(() => {
        if (isCurrent()) setRealtimeAttempt(value => value + 1);
      }, Math.min(10000, 500 * (realtimeAttempt + 1)));
    };
    return () => {
      closed = true;
      clearTimeout(presenceTimerRef.current);
      clearTimeout(reconnectTimerRef.current);
      presenceTimerRef.current = null;
      reconnectTimerRef.current = null;
      presenceQueueRef.current = null;
      if (realtimeRef.current === socket) realtimeRef.current = null;
      socket.close();
    };
  }, [authState, currentBoardId, enabled, isLoaded, loadedIdentity, operationCoordinator, onUnauthorized, readOnly, realtimeAttempt, reportLoadError, shared, updateAccess]);

  const sendPresence = useCallback((payload) => {
    if (!enabledRef.current || realtimeRef.current?.readyState !== WebSocket.OPEN) return;
    presenceQueueRef.current = { ...presenceQueueRef.current, ...payload };
    if (presenceTimerRef.current !== null) return;
    presenceTimerRef.current = setTimeout(() => {
      presenceTimerRef.current = null;
      const next = presenceQueueRef.current;
      presenceQueueRef.current = null;
      if (enabledRef.current && next && realtimeRef.current?.readyState === WebSocket.OPEN) {
        presenceSentAtRef.current = Date.now();
        realtimeRef.current.send(JSON.stringify({ type: 'presence', payload: next }));
      }
    }, Math.max(0, 110 - (Date.now() - presenceSentAtRef.current)));
  }, []);

  const loadBoard = useCallback(async (boardId) => {
    if (!enabledRef.current) return;
    hasLoadedBoardRef.current = false;
    canEditRef.current = false;
    setIsLoaded(false);
    serverReadOnlyRef.current = false;
    trashedRef.current = false;
    setServerReadOnly(false);
    setTrashed(false);

    const generation = advanceLoadGeneration();
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    setItems([]);
    setLoadErrorState(null);

    try {
      const endpoint = shared ? `/api/shared-boards/${encodeURIComponent(boardId)}` : `/api/boards/${encodeURIComponent(boardId)}`;
      const payload = await api.get(endpoint, { signal: controller.signal });
      if (!enabledRef.current || generation !== loadGenerationRef.current || boardId !== currentBoardIdRef.current) return;
      const loadedItems = payload.items || [];
      loadedPayloadRef.current = payload;
      onBoardWillLoad?.();
      const role = shared ? payload.accessRole || null : 'owner';
      updateAccess(role, payload);
      const key = coordinatorKey(shared, boardId);
      coordinatorRef.current?.updateBoardMetadata?.(key, payload);
      coordinatorRef.current?.registerBoard(key, payload);
      coordinatorRef.current?.setBoardAccess(key, role, payload);
      const coordinated = coordinatorRef.current?.getBoard?.(key);
      itemsRef.current = coordinated?.items || loadedItems;
      setItems(itemsRef.current);
      setLoadErrorState(null);
      setBreadcrumbs(payload.breadcrumbs || [HOME_CRUMB]);
      setChildCounts(payload.childCounts || {});
      // The effect caused by setItems sees the exact last-saved array and is a
      // no-op; enabling autosave immediately avoids losing an edit made before
      // the next animation frame.
      hasLoadedBoardRef.current = true;
      setLoadedIdentity(key);
      loadedIdentityRef.current = key;
      setIsLoaded(true);
      syncCanEditRef();
    } catch (error) {
      if (controller.signal.aborted || !enabledRef.current || generation !== loadGenerationRef.current) return;
      if (error instanceof ApiError && error.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (shared && (error.status === 403 || error.status === 404)) {
        const key = coordinatorKey(true, boardId);
        coordinatorRef.current?.updateBoardMetadata?.(key, { accessRole: null });
        updateAccess(null, { readOnly: false, trashed: false });
        canEditRef.current = false;
        setLoadedIdentity(null);
        loadedIdentityRef.current = null;
        setIsLoaded(false);
      }
      console.error(error);
      const local = canEditRef.current ? coordinatorRef.current?.getBoard?.(coordinatorKey(shared, currentBoardIdRef.current)) : null;
      if (local) { itemsRef.current = local.items || []; setItems(itemsRef.current); }
      else setItems([]);
      if (!local) { setBreadcrumbs([]); setChildCounts({}); }
      reportLoadError(error?.message || 'Board is no longer available.', generation);
      setIsLoaded(false);
    }
    }, [advanceLoadGeneration, onBoardWillLoad, onUnauthorized, reportLoadError, shared, updateAccess, syncCanEditRef]);

  useEffect(() => {
    if (!enabled || !authState) return undefined;
    // Board loading is an external fetch. It must start here so navigation
    // cannot render stale content while the request is in flight.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadBoard(currentBoardId);
    return () => loadAbortRef.current?.abort();
  }, [currentBoardId, enabled, loadBoard, authState]);

  const coordinatedSetItems = useCallback((updater) => {
    if (!enabledRef.current || !canEditRef.current || !hasLoadedBoardRef.current
        || coordinatorRef.current?.contentLocked
        || loadedIdentityRef.current !== coordinatorKey(shared, currentBoardIdRef.current)) return false;
    const next = typeof updater === 'function' ? updater(itemsRef.current) : updater;
    if (next === itemsRef.current) return false;
    itemsRef.current = next;
    localChangeVersionRef.current += 1;
    setItems(next);
    coordinatorRef.current?.observeBoard(coordinatorKey(shared, currentBoardIdRef.current), next);
    return true;
  }, [shared]);

  const refreshBoard = useCallback(async () => {
    if (!enabledRef.current) throw new Error('The board is not active. Try again.');
    const boardId = currentBoardIdRef.current;
    const generationAtEntry = loadGenerationRef.current;
    const coordinatorAtEntry = coordinatorRef.current;
    if (!hasLoadedBoardRef.current) throw new Error('The board is still loading. Try again.');
    if (canEditRef.current && coordinatorAtEntry?.flush) {
      await coordinatorAtEntry.flush();
      if (!enabledRef.current || generationAtEntry !== loadGenerationRef.current || boardId !== currentBoardIdRef.current || coordinatorRef.current !== coordinatorAtEntry || !hasLoadedBoardRef.current) {
        throw new Error('The board changed while it was refreshing. Try again.');
      }
      if (coordinatorAtEntry.status !== 'saved' || coordinatorAtEntry.hasPending) {
        throw new Error(coordinatorAtEntry.error || 'Save your pending changes before refreshing.');
      }
    }
    if (!enabledRef.current || generationAtEntry !== loadGenerationRef.current || boardId !== currentBoardIdRef.current || coordinatorRef.current !== coordinatorAtEntry || !hasLoadedBoardRef.current) {
      throw new Error('The board changed while it was refreshing. Try again.');
    }
    const generation = generationAtEntry;
    const localVersion = localChangeVersionRef.current;
    const coordinatorVersion = coordinatorAtEntry?.changeVersion;
    const endpoint = shared ? `/api/shared-boards/${encodeURIComponent(boardId)}` : `/api/boards/${encodeURIComponent(boardId)}`;
    let payload;
    try {
      payload = await api.get(endpoint);
    } catch (error) {
      if (!enabledRef.current) throw new Error('The board is not active. Try again.', { cause: error });
      if (generation !== loadGenerationRef.current || boardId !== currentBoardIdRef.current || coordinatorRef.current !== coordinatorAtEntry) {
        throw new Error('The board changed while it was refreshing. Try again.', { cause: error });
      }
      if (error instanceof ApiError && error.status === 401) onUnauthorized?.();
      if (shared && (error.status === 403 || error.status === 404)) {
        const key = coordinatorKey(true, boardId);
        coordinatorRef.current?.updateBoardMetadata?.(key, { accessRole: null });
        setAccessRole(null);
        accessRoleRef.current = null;
        canEditRef.current = false;
        setLoadedIdentity(null);
        loadedIdentityRef.current = null;
        setIsLoaded(false);
        reportLoadError(error.message || 'This shared board is no longer available.');
      }
      throw error;
    }
    if (!enabledRef.current || generation !== loadGenerationRef.current || boardId !== currentBoardIdRef.current || localVersion !== localChangeVersionRef.current) {
      throw new Error('The board changed while it was refreshing. Try again.');
    }
    if (coordinatorVersion !== undefined && (coordinatorRef.current !== coordinatorAtEntry || coordinatorVersion !== coordinatorAtEntry?.changeVersion)) {
      throw new Error('The board changed while it was refreshing. Try again.');
    }
    if (coordinatorAtEntry?.status !== 'saved' || coordinatorAtEntry?.hasPending) {
      throw new Error(coordinatorAtEntry?.error || 'Save your pending changes before refreshing.');
    }
    const loadedItems = payload.items || [];
    onBoardWillLoad?.();
    const role = shared ? payload.accessRole || null : 'owner';
    updateAccess(role, payload);
    const key = coordinatorKey(shared, boardId);
    coordinatorRef.current?.updateBoardMetadata?.(key, payload);
    coordinatorRef.current?.registerBoard(key, payload);
    coordinatorRef.current?.setBoardAccess(key, role, payload);
    const coordinated = coordinatorRef.current?.getBoard?.(key);
    itemsRef.current = coordinated?.items || loadedItems;
    setItems(itemsRef.current);
    setLoadErrorState(null);
    setBreadcrumbs(payload.breadcrumbs || [HOME_CRUMB]);
    setChildCounts(payload.childCounts || {});
    hasLoadedBoardRef.current = true;
    setLoadedIdentity(key);
    loadedIdentityRef.current = key;
    setIsLoaded(true);
    syncCanEditRef();
  }, [onBoardWillLoad, onUnauthorized, reportLoadError, shared, updateAccess, syncCanEditRef]);

  return {
    currentBoardId,
    items: enabled ? items : [],
    setItems: coordinatedSetItems,
    breadcrumbs: enabled ? breadcrumbs : [HOME_CRUMB],
    childCounts: enabled ? childCounts : {},
    saveStatus: operationCoordinator?.status || saveStatus,
    loadError: enabled ? loadError : null,
    loadErrorBoardId: enabled ? loadErrorBoardId : null,
    isLoaded: Boolean(enabled && isLoaded),
    loadedIdentity: enabled ? loadedIdentity : null,
    accessRole: enabled ? accessRole : null,
    canEdit: Boolean(canEdit),
    trashed: Boolean(enabled && trashed),
    refreshBoard,
    presence: enabled ? presence : {},
    sendPresence
  };
}
