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
import { boardPath, boardPathFor, boardsSubscribePath, sharedBoardPath } from '../../shared/api/routes';

const HOME_CRUMB = { id: 'home', title: 'Home', color: null as any, icon: 'home' };
const coordinatorKey = (shared: any, id: any) => shared ? `shared:${id}` : id;
const drawingBody = (payload: any) => {
  if (!payload || typeof payload !== 'object') return null;
  const { connectionId, userId, name, ...body } = payload;
  return { connectionId, userId, name, body };
};

const isEditorRole = (role: any) => role === 'editor' || role === 'owner';
const hasAuth = (authState: any) => Boolean(authState) && authState !== false;
const getActorKey = (authState: any) => hasAuth(authState)
  ? (authState.homeBoardId || authState.email || authState.username || '')
  : '';
const getCoordinatorActorIdentity = (authState: any) => hasAuth(authState)
  ? (authState.homeBoardId || authState.email || '')
  : '';
const payloadRole = (shared: any, payload: any) => shared ? payload?.accessRole || null : 'owner';
const isCurrentLoadError = (enabled: any, state: any, generation: any, scope: any) => Boolean(enabled && state
  && state.generation === generation
  && state.scope === scope);
const withoutKey = (record: Record<string, any>, key: any) => {
  const next: Record<string, any> = { ...record };
  delete next[key];
  return next;
};
const deleteSnapshotsWhere = (snapshots: Map<any, any>, predicate: (snapshot: any) => boolean) => {
  snapshots.forEach((snapshot, key) => {
    if (predicate(snapshot)) snapshots.delete(key);
  });
};

const startDrawingSnapshot = (snapshots: Map<any, any>, key: string, identity: any, payload: any) => {
  const body = identity.body;
  if (validateLiveDrawingSnapshotStart(body)) return;
  deleteSnapshotsWhere(snapshots, snapshot => snapshot.connectionId === identity.connectionId);
  while (snapshots.size >= 16) {
    snapshots.delete(snapshots.keys().next().value);
  }
  snapshots.set(key, {
    ...body,
    connectionId: identity.connectionId,
    userId: identity.userId,
    name: identity.name,
    chunks: new Array(payload.chunkCount),
    received: 0,
    lastAt: Date.now()
  });
};

const expectedChunkBytes = (pending: any, index: number) => index === pending.chunkCount - 1
  ? pending.byteLength - LIVE_DRAWING_CHUNK_BYTES * (pending.chunkCount - 1)
  : LIVE_DRAWING_CHUNK_BYTES;

const appendDrawingSnapshotChunk = (snapshots: Map<any, any>, key: string, body: any) => {
  const pending = snapshots.get(key);
  if (!pending || validateLiveDrawingSnapshotChunk(body) || body.index >= pending.chunkCount
    || pending.chunks[body.index] !== undefined) return;
  try {
    const binary = atob(body.data);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    if (bytes.byteLength !== expectedChunkBytes(pending, body.index)) { snapshots.delete(key); return; }
    pending.chunks[body.index] = bytes;
    pending.received += bytes.byteLength;
    pending.lastAt = Date.now();
  } catch { snapshots.delete(key); }
};

const isCompleteDrawingSnapshot = (pending: any, body: any) => Boolean(pending)
  && !validateLiveDrawingSnapshotCommit(body)
  && body.sessionId === pending.sessionId && body.snapshotId === pending.snapshotId
  && pending.received === pending.byteLength && !pending.chunks.some((chunk: any) => !chunk);

// Returns the committed remote draft, or null when the snapshot is invalid.
const commitDrawingSnapshot = (snapshots: Map<any, any>, key: string, body: any, connectionId: any) => {
  const pending = snapshots.get(key);
  if (!isCompleteDrawingSnapshot(pending, body)) {
    snapshots.delete(key);
    return null;
  }
  const bytes = new Uint8Array(pending.byteLength);
  let offset = 0;
  pending.chunks.forEach((chunk: any) => { bytes.set(chunk, offset); offset += chunk.byteLength; });
  try {
    const snapshot = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (validateLiveDrawingSnapshot(snapshot) || snapshot.editedDrawingId !== pending.targetItemId) return null;
    return {
      connectionId, userId: pending.userId, name: pending.name,
      sessionId: pending.sessionId, snapshotId: pending.snapshotId,
      targetItemId: pending.targetItemId, targetContainerId: pending.targetContainerId,
      baseRevision: pending.baseRevision, sequence: pending.sequence,
      paths: snapshot.paths
    };
  } catch { return null; /* Ignore malformed remote drafts. */ }
  finally { snapshots.delete(key); }
};

const isNextDraftStep = (draft: any, body: any) => Boolean(draft)
  && draft.sessionId === body.sessionId && body.sequence === draft.sequence + 1;

const setDraftPath = (current: Record<string, any>, connectionId: any, body: any) => {
  const draft = current[connectionId];
  if (!isNextDraftStep(draft, body)) return current;
  return { ...current, [connectionId]: {
    ...draft, sequence: body.sequence,
    paths: draft.paths.some((path: any) => path.id === body.path.id)
      ? draft.paths.map((path: any) => path.id === body.path.id ? body.path : path)
      : [...draft.paths, body.path]
  } };
};

const removeDraftPath = (current: Record<string, any>, connectionId: any, body: any) => {
  const draft = current[connectionId];
  if (!isNextDraftStep(draft, body)) return current;
  return { ...current, [connectionId]: {
    ...draft, sequence: body.sequence, paths: draft.paths.filter((path: any) => path.id !== body.pathId)
  } };
};

type PresenceUpdate = { cursor?: { x: number; y: number } | null; selection?: string[] };
const PRESENCE_INTERVAL_MS = 110;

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
  const localPresenceRef = useRef<PresenceUpdate>({});
  const queuePresenceRef = useRef<((payload: PresenceUpdate) => void) | null>(null);
  const selfConnectionIdRef = useRef(null);
  const reconnectTimerRef = useRef<any>(null);
  const liveDrawingSnapshotsRef = useRef(new Map<any, any>());
  const liveDrawingErrorAtRef = useRef(0);
  const localChangeVersionRef = useRef(0);
  const coordinatorRef = useRef(operationCoordinator);
  const itemsRef = useRef(items);
  const mountedRef = useRef(true);
  const actorKey = getActorKey(authState);
  const coordinatorActorIdentity = getCoordinatorActorIdentity(authState);
  const loadNamespace = shared ? 'shared' : 'owner';
  const activeLoadScope = enabled ? `${actorKey}\u0000${loadNamespace}\u0000${currentBoardId}` : null;
  const advanceLoadGeneration = useCallback(() => {
    const next = loadGenerationRef.current + 1;
    loadGenerationRef.current = next;
    setLoadGeneration(next);
    return next;
  }, []);
  const reportLoadError = useCallback((message: any, generation = loadGenerationRef.current, scope = activeLoadScope) => {
    setLoadErrorState({ message, generation, scope });
  }, [activeLoadScope]);
  const loadErrorIsCurrent = isCurrentLoadError(enabled, loadErrorState, loadGeneration, activeLoadScope);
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
      localPresenceRef.current = {};
      activeLoadScopeRef.current = activeLoadScope;
    }
  }, [activeLoadScope, advanceLoadGeneration, currentBoardId, enabled]);
  useEffect(() => { accessRoleRef.current = accessRole; }, [accessRole]);
  const syncCanEditRef = useCallback(() => {
    canEditRef.current = enabledRef.current && hasLoadedBoardRef.current
      && loadedIdentityRef.current === coordinatorKey(shared, currentBoardIdRef.current)
      && !readOnly && !serverReadOnlyRef.current
      && isEditorRole(accessRoleRef.current);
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
  }, [activeLoadScope]);

  const canEdit = [enabled, isLoaded, loadedIdentity === coordinatorKey(shared, currentBoardId),
    !readOnly, !serverReadOnly, isEditorRole(accessRole)].every(Boolean);
  useEffect(() => { canEditRef.current = canEdit; }, [canEdit]);

  useEffect(() => {
    const coordinator = coordinatorRef.current;
    if (!enabled || !coordinator?.subscribe) return undefined;
    const dropUnavailableSharedBoard = () => {
      if (!isEditorRole(accessRoleRef.current)) return;
      setAccessRole(null);
      accessRoleRef.current = null;
      canEditRef.current = false;
      reportLoadError('This shared board is no longer available.');
    };
    const applyCoordinatedBoard = (current: any) => {
      const payload = current.payload || {};
      updateAccess(payloadRole(shared, current.payload), payload);
      itemsRef.current = current.items || [];
      setItems(itemsRef.current);
      if (payload.breadcrumbs) setBreadcrumbs(payload.breadcrumbs);
      setBreadcrumbDetached(payload.breadcrumbDetached === true);
      if (payload.childCounts) setChildCounts(payload.childCounts);
    };
    const isOtherBoardEvent = (event: any) => !enabledRef.current
      || (event?.boardId && event.boardId !== currentBoardIdRef.current);
    return coordinator.subscribe((event: any) => {
      if (isOtherBoardEvent(event)) return;
      const key = coordinatorKey(shared, currentBoardIdRef.current);
      if (!hasLoadedBoardRef.current || loadedIdentityRef.current !== key) return;
      const current = coordinator.getBoard?.(key);
      if (!current && shared) {
        dropUnavailableSharedBoard();
        return;
      }
      if (current) applyCoordinatedBoard(current);
      if (!canEditRef.current) return;
      setSaveStatus(coordinator.status || 'saved');
    });
  }, [enabled, operationCoordinator, reportLoadError, shared, updateAccess]);

  useEffect(() => {
    if (!enabled || !authState || !isLoaded || loadedIdentity !== coordinatorKey(shared, currentBoardId)) return undefined;
    const boardKey = loadedIdentity;
    const coordinator = operationCoordinator;
    const boardState = coordinator?.getBoard(boardKey);
    const stableId = boardState?.payload?.sharedBoardId || loadedPayloadRef.current?.sharedBoardId;
    if (!stableId) return undefined;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const namespace = shared ? 'shared' : 'owner';
    const socket = new WebSocket(`${protocol}//${window.location.host}${boardsSubscribePath}?board=${encodeURIComponent(stableId)}&namespace=${namespace}&requestId=${encodeURIComponent(currentBoardId)}&delta=1`);
    realtimeRef.current = socket;
    setLiveDrawingReady(false);
    let receivedRevision = -1;
    let waitingForSnapshot = true;
    let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
    const generation = loadGenerationRef.current;
    let closed = false;
    let pendingPresence: PresenceUpdate | null = null;
    let presenceTimer: ReturnType<typeof setTimeout> | null = null;
    let presenceSentAt = 0;
    const isCurrent = () => enabledRef.current && !closed && coordinatorRef.current === coordinator
      && generation === loadGenerationRef.current && loadedIdentityRef.current === boardKey;
    const invalidateWorkspaceSearch = () => window.dispatchEvent(new CustomEvent('milaboard:search-access-changed', { detail: { actorKey } }));
    const clearPresenceQueue = () => {
      if (presenceTimer !== null) clearTimeout(presenceTimer);
      presenceTimer = null;
      pendingPresence = null;
    };
    const queuePresence = (payload: PresenceUpdate) => {
      if (!isCurrent() || realtimeRef.current !== socket || socket.readyState !== WebSocket.OPEN) return;
      pendingPresence = { ...pendingPresence, ...payload };
      if (presenceTimer !== null) return;
      presenceTimer = setTimeout(() => {
        presenceTimer = null;
        const next = pendingPresence;
        pendingPresence = null;
        if (!next || !isCurrent() || realtimeRef.current !== socket || socket.readyState !== WebSocket.OPEN) return;
        try {
          socket.send(JSON.stringify({ type: 'presence', payload: next }));
          presenceSentAt = Date.now();
        } catch { socket.close(); }
      }, Math.max(0, PRESENCE_INTERVAL_MS - (Date.now() - presenceSentAt)));
    };
    queuePresenceRef.current = queuePresence;
    socket.onopen = () => {
      if (!isCurrent()) return;
      setLiveDrawingReady(true);
      queuePresence(localPresenceRef.current);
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
    const requestSnapshot = () => {
      if (!isCurrent() || recoveryTimer !== undefined || socket.readyState !== WebSocket.OPEN) return;
      waitingForSnapshot = true;
      try {
        socket.send(JSON.stringify({ type: 'recover' }));
        recoveryTimer = setTimeout(() => socket.close(), 2000);
      } catch { socket.close(); }
    };
    const applyRevisionMessage = (message: any) => {
      if (message.type === 'board.delta') {
        if (waitingForSnapshot) return;
        try {
          if (coordinator?.applyRemoteDelta(boardKey, message, requestSnapshot)) {
            receivedRevision = Math.max(receivedRevision, message.revision);
            return;
          }
        } catch { /* Recover with a fresh projection. */ }
        requestSnapshot();
        return;
      }
      if (message.boardId !== stableId || !Number.isSafeInteger(message.revision)
          || !message.payload || message.revision < receivedRevision) return;
      const revision = message.revision;
      if (message.type === 'board.operation') {
        if (waitingForSnapshot || revision <= receivedRevision) return;
        if (revision !== receivedRevision + 1) { requestSnapshot(); return; }
      }
      setRole(message.payload.accessRole || (shared ? null : 'owner'), message.payload);
      coordinator?.applyRemotePayload(boardKey, message.payload).catch((error: any) => {
        if (isCurrent()) reportLoadError(error.message || 'Live update failed. Refresh the board.');
      });
      receivedRevision = revision;
      if (message.type === 'snapshot') {
        clearTimeout(recoveryTimer);
        recoveryTimer = undefined;
        waitingForSnapshot = false;
      }
    };
    // Returns true when the message is a board-level message.
    const handleBoardMessage = (message: any) => {
      const forBoard = message.boardId === stableId;
      if (message.type === 'search.accessChanged') {
        invalidateWorkspaceSearch();
      } else if (message.type === 'board.referencesChanged' && forBoard) {
        coordinator?.updateBoardReferenceCounts(boardKey, message.childCounts, message.childRevisions);
      } else if (message.type === 'board.referenceAccessChanged' && forBoard && message.payload) {
        coordinator?.applyReferenceAccessProjection(boardKey, message.payload);
      } else if (message.type === 'snapshot' || message.type === 'board.operation' || message.type === 'board.delta') {
        applyRevisionMessage(message);
      } else if (message.type === 'access.changed' && forBoard) {
        if (!message.role) revoke();
        else setRole(message.role, message);
      } else {
        return false;
      }
      return true;
    };
    const removeConnection = (connectionId: any) => {
      deleteSnapshotsWhere(liveDrawingSnapshotsRef.current, snapshot => snapshot.connectionId === connectionId);
      setPresence(current => withoutKey(current, connectionId));
      setLiveDrawings(current => withoutKey(current, connectionId));
    };
    const updatePresence = (message: any) => {
      const id = message.connectionId;
      if (id && id !== selfConnectionIdRef.current) setPresence(current => ({
        ...current, [id]: { ...current[id], ...message, ...message.payload }
      }));
    };
    // Returns true when the message is a presence message.
    const handlePresenceMessage = (message: any) => {
      if (message.type === 'presence.roster') {
        selfConnectionIdRef.current = message.selfConnectionId;
        setPresence(Object.fromEntries((message.users || [])
          .filter((entry: any) => entry.connectionId !== message.selfConnectionId)
          .map((entry: any) => [entry.connectionId, { ...entry, ...entry.payload }])));
      } else if (message.type === 'presence.leave') {
        removeConnection(message.connectionId);
      } else if (message.type === 'presence.join' || message.type === 'presence.update') {
        updatePresence(message);
      } else {
        return false;
      }
      return true;
    };
    const noteDrawingError = () => {
      const now = Date.now();
      if (now - liveDrawingErrorAtRef.current > 750) {
        liveDrawingErrorAtRef.current = now;
        setLiveDrawingErrorRevision(value => value + 1);
      }
    };
    const endRemoteDrawing = (connectionId: any, body: any) => {
      if (validateLiveDrawingSession(body)) return;
      setLiveDrawings(current => current[connectionId]?.sessionId !== body.sessionId ? current : withoutKey(current, connectionId));
      deleteSnapshotsWhere(liveDrawingSnapshotsRef.current, snapshot => snapshot.connectionId === connectionId
        && snapshot.sessionId === body.sessionId);
    };
    const handleDrawingMessage = (message: any) => {
      if (message.type === 'drawing.error') {
        noteDrawingError();
        return;
      }
      const payload = message.payload;
      const identity = drawingBody(payload);
      const connectionId = identity?.connectionId;
      if (!connectionId || connectionId === selfConnectionIdRef.current) return;
      const body = identity.body;
      const key = `${connectionId}\u0000${body.sessionId || ''}\u0000${body.snapshotId || ''}`;
      const snapshots = liveDrawingSnapshotsRef.current;
      const handlers: Record<string, () => void> = {
        'drawing.snapshot.start': () => startDrawingSnapshot(snapshots, key, identity, payload),
        'drawing.snapshot.chunk': () => appendDrawingSnapshotChunk(snapshots, key, body),
        'drawing.snapshot.commit': () => {
          const draft = commitDrawingSnapshot(snapshots, key, body, connectionId);
          if (draft) setLiveDrawings(current => ({ ...current, [connectionId]: draft }));
        },
        'drawing.path.set': () => {
          if (!validateLiveDrawingPathSet(body)) setLiveDrawings(current => setDraftPath(current, connectionId, body));
        },
        'drawing.path.remove': () => {
          if (!validateLiveDrawingPathRemove(body)) setLiveDrawings(current => removeDraftPath(current, connectionId, body));
        },
        'drawing.end': () => endRemoteDrawing(connectionId, body)
      };
      if (Object.hasOwn(handlers, message.type)) handlers[message.type]();
    };
    socket.onmessage = ({ data }: any) => {
      if (!isCurrent()) return;
      let message;
      try { message = JSON.parse(data); } catch { return; }
      if (handleBoardMessage(message) || handlePresenceMessage(message)) return;
      if (message.type?.startsWith('drawing.') && message.payload) handleDrawingMessage(message);
    };
    socket.onclose = async (event) => {
      clearTimeout(recoveryTimer);
      clearPresenceQueue();
      if (realtimeRef.current === socket) realtimeRef.current = null;
      if (!isCurrent()) return;
      setLiveDrawingReady(false);
      invalidateWorkspaceSearch();
      setPresence({});
      setLiveDrawings({});
      liveDrawingSnapshotsRef.current.clear();
      if (event.code === 4403) { revoke(); return; }
      // A rejected upgrade has no readable HTTP status in the browser. Check
      // access through HTTP so revocation during a disconnect cannot leave an
      // endless reconnect loop with editing controls still enabled.
      try {
        await api.get(boardPathFor(shared, currentBoardId));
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
      clearTimeout(recoveryTimer);
      setLiveDrawingReady(false);
      clearPresenceQueue();
      if (queuePresenceRef.current === queuePresence) queuePresenceRef.current = null;
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
      if (realtimeRef.current === socket) realtimeRef.current = null;
      socket.close();
    };
  }, [actorKey, authState, currentBoardId, enabled, isLoaded, loadedIdentity, operationCoordinator, onUnauthorized, readOnly, realtimeAttempt, reportLoadError, shared, updateAccess]);

  const sendPresence = useCallback((payload: PresenceUpdate) => {
    if (!activeLoadScope || activeLoadScopeRef.current !== activeLoadScope || !enabledRef.current) return;
    localPresenceRef.current = { ...localPresenceRef.current, ...payload };
    queuePresenceRef.current?.(payload);
  }, [activeLoadScope]);
  const sendLiveDrawing = useCallback((type: any, payload: any) => {
    const socket: any = realtimeRef.current;
    if (!enabledRef.current || socket?.readyState !== WebSocket.OPEN || typeof type !== 'string'
      || !type.startsWith('drawing.')) return false;
    try {
      socket.send(JSON.stringify({ type, payload }));
      return true;
    } catch { return false; }
  }, []);

  // Applies a fetched board payload and enables autosave for it.
  const applyBoardPayload = useCallback((boardId: any, payload: any) => {
    const loadedItems = payload.items || [];
    onBoardWillLoad?.();
    const role = payloadRole(shared, payload);
    updateAccess(role, payload);
    const key = coordinatorKey(shared, boardId);
    const coordinator = coordinatorRef.current;
    coordinator?.updateBoardMetadata?.(key, payload);
    coordinator?.registerBoard(key, payload, true);
    coordinator?.setBoardAccess(key, role, payload);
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
  }, [onBoardWillLoad, shared, updateAccess, syncCanEditRef]);

  const isSharedAccessLoss = useCallback((error: any) => shared && (error.status === 403 || error.status === 404), [shared]);

  // Clears the loaded identity after the server denies a shared board.
  const unloadDeniedSharedBoard = useCallback((boardId: any, revokeAccess: () => void) => {
    coordinatorRef.current?.updateBoardMetadata?.(coordinatorKey(true, boardId), { accessRole: null });
    revokeAccess();
    canEditRef.current = false;
    setLoadedIdentity(null);
    loadedIdentityRef.current = null;
    setIsLoaded(false);
  }, []);

  // Keeps editable local coordinator data visible after a failed load.
  const showLocalBoardAfterLoadError = useCallback(() => {
    const local = canEditRef.current ? coordinatorRef.current?.getBoard?.(coordinatorKey(shared, currentBoardIdRef.current)) : null;
    if (local) {
      itemsRef.current = local.items || [];
      setItems(itemsRef.current);
      return;
    }
    setItems([]);
    setBreadcrumbs([]);
    setBreadcrumbDetached(false);
    setChildCounts({});
  }, [shared]);

  const loadBoard = useCallback(async (boardId: any) => {
    if (!enabledRef.current) return;
    let generation = 0;
    let controller: AbortController | null = null;
    const isStaleResult = () => !enabledRef.current || generation !== loadGenerationRef.current || boardId !== currentBoardIdRef.current;
    const failLoad = (error: any) => {
      if (controller?.signal.aborted || !enabledRef.current || generation !== loadGenerationRef.current) return;
      if (error instanceof ApiError && error.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (isSharedAccessLoss(error)) {
        unloadDeniedSharedBoard(boardId, () => updateAccess(null, { readOnly: false, trashed: false }));
      }
      console.error(error);
      showLocalBoardAfterLoadError();
      reportLoadError(error?.message || 'Board is no longer available.', generation);
      setIsLoaded(false);
    };
    hasLoadedBoardRef.current = false;
    canEditRef.current = false;
    setIsLoaded(false);
    serverReadOnlyRef.current = false;
    trashedRef.current = false;
    setServerReadOnly(false);
    setTrashed(false);

    generation = advanceLoadGeneration();
    loadAbortRef.current?.abort();
    controller = new AbortController();
    loadAbortRef.current = controller;
    setItems([]);
    setLoadErrorState(null);

    try {
      const endpoint = shared ? sharedBoardPath(boardId) : boardPath(boardId);
      const payload = await api.get(endpoint, { signal: controller.signal });
      if (isStaleResult()) return;
      loadedPayloadRef.current = payload;
      applyBoardPayload(boardId, payload);
    } catch (error: any) {
      failLoad(error);
    }
  }, [advanceLoadGeneration, applyBoardPayload, isSharedAccessLoss, onUnauthorized, reportLoadError, shared, showLocalBoardAfterLoadError, unloadDeniedSharedBoard, updateAccess]);

  useEffect(() => {
    if (!enabled || !authState) return undefined;
    // Board loading is an external fetch. It must start here so navigation
    // cannot render stale content while the request is in flight.
    loadBoard(currentBoardId);
    return () => loadAbortRef.current?.abort();
  }, [currentBoardId, enabled, loadBoard, authState]);

  const coordinatedSetItems = useCallback((updater: any, imported = false) => {
    if (!enabledRef.current || !canEditRef.current || !hasLoadedBoardRef.current
        || coordinatorRef.current?.contentLocked
        || loadedIdentityRef.current !== coordinatorKey(shared, currentBoardIdRef.current)) return false;
    const previous = itemsRef.current;
    const next = typeof updater === 'function' ? updater(previous) : updater;
    if (next === previous) return false;
    itemsRef.current = next;
    localChangeVersionRef.current += 1;
    setItems(next);
    coordinatorRef.current?.observeBoard(coordinatorKey(shared, currentBoardIdRef.current), next, imported, previous);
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
    const changedError = (cause?: any) => new Error('The board changed while it was refreshing. Try again.', cause === undefined ? undefined : { cause });
    const assertNoPendingChanges = (coordinator: any) => {
      if (coordinator?.status !== 'saved' || coordinator?.hasPending) {
        throw new Error(coordinator?.error || 'Save your pending changes before refreshing.');
      }
    };
    const isSameRefreshScope = (boardId: any, generation: any, coordinator: any) => enabledRef.current
      && generation === loadGenerationRef.current && boardId === currentBoardIdRef.current
      && coordinatorRef.current === coordinator && hasLoadedBoardRef.current;
    const flushBeforeRefresh = async (boardId: any, generation: any, coordinator: any) => {
      if (!canEditRef.current || !coordinator?.flush) return;
      await coordinator.flush();
      if (!isSameRefreshScope(boardId, generation, coordinator)) throw changedError();
      assertNoPendingChanges(coordinator);
    };
    const handleRefreshError = (error: any, boardId: any, generation: any, coordinator: any) => {
      if (!enabledRef.current) return new Error('The board is not active. Try again.', { cause: error });
      if (generation !== loadGenerationRef.current || boardId !== currentBoardIdRef.current || coordinatorRef.current !== coordinator) {
        return changedError(error);
      }
      if (error instanceof ApiError && error.status === 401) onUnauthorized?.();
      if (isSharedAccessLoss(error)) {
        unloadDeniedSharedBoard(boardId, () => {
          setAccessRole(null);
          accessRoleRef.current = null;
        });
        reportLoadError(error.message || 'This shared board is no longer available.');
      }
      return error;
    };
    const assertUnchangedAfterFetch = (boardId: any, generation: any, localVersion: any, coordinator: any, coordinatorVersion: any) => {
      if (!enabledRef.current || generation !== loadGenerationRef.current || boardId !== currentBoardIdRef.current || localVersion !== localChangeVersionRef.current) {
        throw changedError();
      }
      if (coordinatorVersion !== undefined && (coordinatorRef.current !== coordinator || coordinatorVersion !== coordinator?.changeVersion)) {
        throw changedError();
      }
      assertNoPendingChanges(coordinator);
    };

    if (!enabledRef.current) throw new Error('The board is not active. Try again.');
    const boardId = currentBoardIdRef.current;
    const generation = loadGenerationRef.current;
    const coordinatorAtEntry = coordinatorRef.current;
    if (!hasLoadedBoardRef.current) throw new Error('The board is still loading. Try again.');
    await flushBeforeRefresh(boardId, generation, coordinatorAtEntry);
    if (!isSameRefreshScope(boardId, generation, coordinatorAtEntry)) throw changedError();
    const localVersion = localChangeVersionRef.current;
    const coordinatorVersion = coordinatorAtEntry?.changeVersion;
    const endpoint = shared ? sharedBoardPath(boardId) : boardPath(boardId);
    let payload;
    try {
      payload = await api.get(endpoint);
    } catch (error: any) {
      throw handleRefreshError(error, boardId, generation, coordinatorAtEntry);
    }
    assertUnchangedAfterFetch(boardId, generation, localVersion, coordinatorAtEntry, coordinatorVersion);
    applyBoardPayload(boardId, payload);
  }, [applyBoardPayload, isSharedAccessLoss, onUnauthorized, reportLoadError, shared, unloadDeniedSharedBoard]);

  const whenEnabled = (value: any, fallback: any) => enabled ? value : fallback;
  return {
    currentBoardId,
    items: whenEnabled(items, []),
    setItems: coordinatedSetItems,
    restoreInteractionItems,
    extendInteractionRollbackItems,
    breadcrumbs: whenEnabled(breadcrumbs, [HOME_CRUMB]),
    breadcrumbDetached: Boolean(whenEnabled(breadcrumbDetached, false)),
    childCounts: whenEnabled(childCounts, {}),
    saveStatus: operationCoordinator?.status || saveStatus,
    loadError: whenEnabled(loadError, null),
    loadErrorBoardId: whenEnabled(loadErrorBoardId, null),
    isLoaded: Boolean(whenEnabled(isLoaded, false)),
    loadedIdentity: whenEnabled(loadedIdentity, null),
    accessRole: whenEnabled(accessRole, null),
    canEdit: Boolean(canEdit),
    trashed: Boolean(whenEnabled(trashed, false)),
    refreshBoard,
    presence: whenEnabled(presence, {}),
    sendPresence,
    liveDrawings: whenEnabled(liveDrawings, {}),
    liveDrawingReady: Boolean(whenEnabled(liveDrawingReady, false)),
    liveDrawingErrorRevision,
    sendLiveDrawing
  };
}
