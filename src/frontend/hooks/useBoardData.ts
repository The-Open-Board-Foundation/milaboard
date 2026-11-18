import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api';
import {
  LIVE_DRAWING_CHUNK_BYTES,
  validateLiveDrawingPathRemove,
  validateLiveDrawingPathSet,
  validateLiveDrawingSnapshot,
  validateLiveDrawingSnapshotChunk,
  validateLiveDrawingSnapshotCommit,
  validateLiveDrawingSnapshotStart,
  validateLiveDrawingSession
} from '../../shared/domain/liveDrawing';

const HOME_CRUMB = { id: 'home', title: 'Home', color: null as any, icon: 'home' };
const coordinatorKey = (shared: any, id: any) => shared ? `shared:${id}` : id;
const drawingBody = (payload: any) => {
  if (!payload || typeof payload !== 'object') return null;
  const { connectionId, userId, name, ...body } = payload;
  return { connectionId, userId, name, body };
};

// Owns the current board's server-backed state. Saves are serialized across
// boards, so a slow, older snapshot can never overwrite a newer one.
export function useBoardData({ boardId = 'home', enabled = true, authState, onUnauthorized, onBoardWillLoad, readOnly = false, shared = false, operationCoordinator }: any) {
  const currentBoardId = boardId || 'home';
  const [items, setItems] = useState([]);
  const [breadcrumbs, setBreadcrumbs] = useState([HOME_CRUMB]);
  const [breadcrumbDetached, setBreadcrumbDetached] = useState(false);
  const [childCounts, setChildCounts] = useState<Record<string, any>>({});
  const [saveStatus, setSaveStatus] = useState('saved');
  const [loadErrorState, setLoadErrorState] = useState<any>(null);
  const [loadGeneration, setLoadGeneration] = useState(0);
  const [isLoaded, setIsLoaded] = useState(false);
  const [accessRole, setAccessRole] = useState(shared ? null : 'owner');
  const [serverReadOnly, setServerReadOnly] = useState(false);
  const [trashed, setTrashed] = useState(false);
  const [loadedIdentity, setLoadedIdentity] = useState(null);
  const [realtimeAttempt, setRealtimeAttempt] = useState(0);
  const [presence, setPresence] = useState<Record<string, any>>({});
  const [liveDrawings, setLiveDrawings] = useState<Record<string, any>>({});
  const [liveDrawingReady, setLiveDrawingReady] = useState(false);
  const [liveDrawingErrorRevision, setLiveDrawingErrorRevision] = useState(0);

  const hasLoadedBoardRef = useRef(false);
  const currentBoardIdRef = useRef(currentBoardId);
  const enabledRef = useRef(enabled);
  const accessRoleRef = useRef(accessRole);
  const canEditRef = useRef(false);
  const serverReadOnlyRef = useRef(false);
  const trashedRef = useRef(false);
  const loadedIdentityRef = useRef(null);
  const loadedPayloadRef = useRef<any>(null);
  const loadGenerationRef = useRef(0);
  const activeLoadScopeRef = useRef<any>(null);
  const loadAbortRef = useRef<any>(null);
  const realtimeRef = useRef<any>(null);
  const realtimeRevisionRef = useRef(0);
  const presenceQueueRef = useRef<any>(null);
  const presenceTimerRef = useRef<any>(null);
  const selfConnectionIdRef = useRef(null);
  const reconnectTimerRef = useRef<any>(null);
  const presenceSentAtRef = useRef(0);
  const liveDrawingSnapshotsRef = useRef(new Map<any, any>());
  const liveDrawingErrorAtRef = useRef(0);
  const localChangeVersionRef = useRef(0);
  const coordinatorRef = useRef(operationCoordinator);
  const itemsRef = useRef(items);
  const mountedRef = useRef(true);
  const actorKey = authState && authState !== false
    ? (authState.homeBoardId || authState.email || authState.username || '')
    : '';
  const coordinatorActorIdentity = authState && authState !== false
    ? (authState.homeBoardId || authState.email || '')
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
  const reportLoadError = useCallback((message: any, generation = loadGenerationRef.current, scope = activeLoadScope) => {
    setLoadErrorState({ message, generation, scope });
  }, [activeLoadScope]);
  const loadErrorIsCurrent = Boolean(enabled && loadErrorState
    && loadErrorState.generation === loadGeneration
    && loadErrorState.scope === activeLoadScope);
  const loadError = loadErrorIsCurrent ? loadErrorState.message : null;
  const loadErrorBoardId = loadErrorIsCurrent ? currentBoardId : null;
  useEffect(() => { itemsRef.current = items; }, [items]);
  useLayoutEffect(() => { coordinatorRef.current = operationCoordinator; }, [operationCoordinator]);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  useEffect(() => {
    const timer = setInterval(() => {
      const cutoff = Date.now() - 5000;
      liveDrawingSnapshotsRef.current.forEach((snapshot, key) => {
        if (snapshot.lastAt <= cutoff) liveDrawingSnapshotsRef.current.delete(key);
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);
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
  const updateAccess = useCallback((role: any, metadata: Record<string, any> = {}) => {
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
    setLiveDrawings({});
    liveDrawingSnapshotsRef.current.clear();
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
    return coordinator.subscribe((event: any) => {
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
        setBreadcrumbDetached(current.payload?.breadcrumbDetached === true);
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
    setLiveDrawingReady(false);
    realtimeRevisionRef.current = 0;
    const generation = loadGenerationRef.current;
    let closed = false;
    const isCurrent = () => enabledRef.current && !closed && coordinatorRef.current === coordinator
      && generation === loadGenerationRef.current && loadedIdentityRef.current === boardKey;
    const invalidateWorkspaceSearch = () => window.dispatchEvent(new CustomEvent('milaboard:search-access-changed', { detail: { actorKey } }));
    socket.onopen = () => {
      if (!isCurrent()) return;
      setLiveDrawingReady(true);
      invalidateWorkspaceSearch();
    };
    const setRole = (role: any, metadata: Record<string, any> = {}) => {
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
      setBreadcrumbDetached(false);
      setChildCounts({});
      setPresence({});
      setLiveDrawings({});
      liveDrawingSnapshotsRef.current.clear();
      reportLoadError('This board is no longer available.');
    };
    socket.onmessage = ({ data }: any) => {
      if (!isCurrent()) return;
      let message;
      try { message = JSON.parse(data); } catch { return; }
      if (message.type === 'search.accessChanged') {
        window.dispatchEvent(new CustomEvent('milaboard:search-access-changed', { detail: { actorKey } }));
        return;
      }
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
        coordinator?.applyRemotePayload(boardKey, message.payload).catch((error: any) => {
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
          .filter((entry: any) => entry.connectionId !== message.selfConnectionId)
          .map((entry: any) => [entry.connectionId, { ...entry, ...entry.payload }])));
      } else if (message.type === 'presence.leave') {
        liveDrawingSnapshotsRef.current.forEach((snapshot, key) => {
          if (snapshot.connectionId === message.connectionId) liveDrawingSnapshotsRef.current.delete(key);
        });
        setPresence(current => {
          const next: Record<string, any> = { ...current }; delete next[message.connectionId]; return next;
        });
        setLiveDrawings(current => { const next: Record<string, any> = { ...current }; delete next[message.connectionId]; return next; });
      } else if (message.type === 'presence.join' || message.type === 'presence.update') {
        const id = message.connectionId;
        if (id && id !== selfConnectionIdRef.current) setPresence(current => ({
          ...current, [id]: { ...current[id], ...message, ...message.payload }
        }));
      } else if (message.type?.startsWith('drawing.') && message.payload) {
        if (message.type === 'drawing.error') {
          const now = Date.now();
          if (now - liveDrawingErrorAtRef.current > 750) {
            liveDrawingErrorAtRef.current = now;
            setLiveDrawingErrorRevision(value => value + 1);
          }
          return;
        }
        const payload = message.payload;
        const identity = drawingBody(payload);
        const connectionId = identity?.connectionId;
        if (!connectionId || connectionId === selfConnectionIdRef.current) return;
        const body = identity.body;
        const key = `${connectionId}\u0000${body.sessionId || ''}\u0000${body.snapshotId || ''}`;
        if (message.type === 'drawing.snapshot.start') {
          if (validateLiveDrawingSnapshotStart(body)) return;
          liveDrawingSnapshotsRef.current.forEach((snapshot, oldKey) => {
            if (snapshot.connectionId === connectionId) liveDrawingSnapshotsRef.current.delete(oldKey);
          });
          while (liveDrawingSnapshotsRef.current.size >= 16) {
            liveDrawingSnapshotsRef.current.delete(liveDrawingSnapshotsRef.current.keys().next().value);
          }
          liveDrawingSnapshotsRef.current.set(key, {
            ...body,
            connectionId,
            userId: identity.userId,
            name: identity.name,
            chunks: new Array(payload.chunkCount),
            received: 0,
            lastAt: Date.now()
          });
        } else if (message.type === 'drawing.snapshot.chunk') {
          const pending = liveDrawingSnapshotsRef.current.get(key);
          if (!pending || validateLiveDrawingSnapshotChunk(body) || body.index >= pending.chunkCount
            || pending.chunks[body.index] !== undefined) return;
          try {
            const binary = atob(body.data);
            const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
            const expected = body.index === pending.chunkCount - 1
              ? pending.byteLength - LIVE_DRAWING_CHUNK_BYTES * (pending.chunkCount - 1)
              : LIVE_DRAWING_CHUNK_BYTES;
            if (bytes.byteLength !== expected) { liveDrawingSnapshotsRef.current.delete(key); return; }
            pending.chunks[body.index] = bytes;
            pending.received += bytes.byteLength;
            pending.lastAt = Date.now();
          } catch { liveDrawingSnapshotsRef.current.delete(key); }
        } else if (message.type === 'drawing.snapshot.commit') {
          const pending = liveDrawingSnapshotsRef.current.get(key);
          if (!pending || validateLiveDrawingSnapshotCommit(body)
            || body.sessionId !== pending.sessionId || body.snapshotId !== pending.snapshotId
            || pending.received !== pending.byteLength || pending.chunks.some((chunk: any) => !chunk)) {
            liveDrawingSnapshotsRef.current.delete(key);
            return;
          }
          const bytes = new Uint8Array(pending.byteLength);
          let offset = 0;
          pending.chunks.forEach((chunk: any) => { bytes.set(chunk, offset); offset += chunk.byteLength; });
          try {
            const snapshot = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
            if (validateLiveDrawingSnapshot(snapshot) || snapshot.editedDrawingId !== pending.targetItemId) return;
            setLiveDrawings(current => ({
              ...current,
              [connectionId]: {
                connectionId, userId: pending.userId, name: pending.name,
                sessionId: pending.sessionId, snapshotId: pending.snapshotId,
                targetItemId: pending.targetItemId, targetContainerId: pending.targetContainerId,
                baseRevision: pending.baseRevision, sequence: pending.sequence,
                paths: snapshot.paths
              }
            }));
          } catch { /* Ignore malformed remote drafts. */ }
          finally { liveDrawingSnapshotsRef.current.delete(key); }
        } else if (message.type === 'drawing.path.set') {
          if (validateLiveDrawingPathSet(body)) return;
          setLiveDrawings(current => {
            const draft = current[connectionId];
            if (!draft || draft.sessionId !== body.sessionId || body.sequence !== draft.sequence + 1) return current;
            return { ...current, [connectionId]: {
              ...draft, sequence: body.sequence,
              paths: draft.paths.some((path: any) => path.id === body.path.id)
                ? draft.paths.map((path: any) => path.id === body.path.id ? body.path : path)
                : [...draft.paths, body.path]
            } };
          });
        } else if (message.type === 'drawing.path.remove') {
          if (validateLiveDrawingPathRemove(body)) return;
          setLiveDrawings(current => {
            const draft = current[connectionId];
            if (!draft || draft.sessionId !== body.sessionId || body.sequence !== draft.sequence + 1) return current;
            return { ...current, [connectionId]: {
              ...draft, sequence: body.sequence, paths: draft.paths.filter((path: any) => path.id !== body.pathId)
            } };
          });
        } else if (message.type === 'drawing.end') {
          if (validateLiveDrawingSession(body)) return;
          setLiveDrawings(current => {
            if (current[connectionId]?.sessionId !== body.sessionId) return current;
            const next: Record<string, any> = { ...current }; delete next[connectionId]; return next;
          });
          liveDrawingSnapshotsRef.current.forEach((snapshot, oldKey) => {
            if (snapshot.connectionId === connectionId && snapshot.sessionId === body.sessionId) liveDrawingSnapshotsRef.current.delete(oldKey);
          });
        }
      }
    };
    socket.onclose = async (event) => {
      if (realtimeRef.current === socket) realtimeRef.current = null;
      setLiveDrawingReady(false);
      if (!isCurrent()) return;
      invalidateWorkspaceSearch();
      setPresence({});
      setLiveDrawings({});
      liveDrawingSnapshotsRef.current.clear();
      if (event.code === 4403) { revoke(); return; }
      // A rejected upgrade has no readable HTTP status in the browser. Check
      // access through HTTP so revocation during a disconnect cannot leave an
      // endless reconnect loop with editing controls still enabled.
      try {
        await api.get(`/api/${shared ? 'shared-boards' : 'boards'}/${encodeURIComponent(currentBoardId)}`);
      } catch (error: any) {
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
      setLiveDrawingReady(false);
      clearTimeout(presenceTimerRef.current);
      clearTimeout(reconnectTimerRef.current);
      presenceTimerRef.current = null;
      reconnectTimerRef.current = null;
      presenceQueueRef.current = null;
      if (realtimeRef.current === socket) realtimeRef.current = null;
      socket.close();
    };
  }, [actorKey, authState, currentBoardId, enabled, isLoaded, loadedIdentity, operationCoordinator, onUnauthorized, readOnly, realtimeAttempt, reportLoadError, shared, updateAccess]);

  const sendPresence = useCallback((payload: any) => {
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
  const sendLiveDrawing = useCallback((type: any, payload: any) => {
    const socket: any = realtimeRef.current;
    if (!enabledRef.current || socket?.readyState !== WebSocket.OPEN || typeof type !== 'string'
      || !type.startsWith('drawing.')) return false;
    try {
      socket.send(JSON.stringify({ type, payload }));
      return true;
    } catch { return false; }
  }, []);

  const loadBoard = useCallback(async (boardId: any) => {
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
      setBreadcrumbDetached(payload.breadcrumbDetached === true);
      setChildCounts(payload.childCounts || {});
      // The effect caused by setItems sees the exact last-saved array and is a
      // no-op; enabling autosave immediately avoids losing an edit made before
      // the next animation frame.
      hasLoadedBoardRef.current = true;
      setLoadedIdentity(key);
      loadedIdentityRef.current = key;
      setIsLoaded(true);
      syncCanEditRef();
    } catch (error: any) {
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
      if (!local) { setBreadcrumbs([]); setBreadcrumbDetached(false); setChildCounts({}); }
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

  const coordinatedSetItems = useCallback((updater: any) => {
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

  const restoreInteractionItems = useCallback((boardKey: any, token: any) => {
    if (!boardKey) return false;
    const coordinator = operationCoordinator;
    const result = coordinator?.restoreInteractionItems?.(boardKey, token, coordinatorActorIdentity);
    if (!result?.accepted || !Array.isArray(result.items)) return false;
    if (mountedRef.current && coordinatorRef.current === coordinator && enabledRef.current
        && coordinatorKey(shared, currentBoardIdRef.current) === boardKey && hasLoadedBoardRef.current
        && loadedIdentityRef.current === boardKey) {
      itemsRef.current = result.items;
      localChangeVersionRef.current += 1;
      setItems(result.items);
    }
    return true;
  }, [coordinatorActorIdentity, operationCoordinator, shared]);

  const extendInteractionRollbackItems = useCallback((boardKey: any, token: any, itemIds: any) => {
    if (!enabledRef.current || !hasLoadedBoardRef.current || !boardKey
        || loadedIdentityRef.current !== boardKey) return false;
    return coordinatorRef.current?.extendInteractionRollbackItems?.(boardKey, token, coordinatorActorIdentity, itemIds) === true;
  }, [coordinatorActorIdentity]);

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
    } catch (error: any) {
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
    setBreadcrumbDetached(payload.breadcrumbDetached === true);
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
    restoreInteractionItems,
    extendInteractionRollbackItems,
    breadcrumbs: enabled ? breadcrumbs : [HOME_CRUMB],
    breadcrumbDetached: Boolean(enabled && breadcrumbDetached),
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
    sendPresence,
    liveDrawings: enabled ? liveDrawings : {},
    liveDrawingReady: Boolean(enabled && liveDrawingReady),
    liveDrawingErrorRevision,
    sendLiveDrawing
  };
}
