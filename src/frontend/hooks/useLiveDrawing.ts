import { useCallback, useEffect, useRef } from 'react';
import { createId } from '../../shared/id';
import {
  LIVE_DRAWING_CHUNK_BYTES,
  LIVE_DRAWING_MAX_BYTES
} from '../../shared/domain/liveDrawing';

const CONTROL_GAP_MS = 25;
const HEARTBEAT_MS = 1800;
const PATH_UPDATE_MS = 45;
const SNAPSHOT_INTERVAL_MS = 120;
const SNAPSHOT_WINDOW_BYTES = LIVE_DRAWING_MAX_BYTES * 1.5;
const SNAPSHOT_WINDOW_MS = 1000;

const toBase64 = (bytes: any) => {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + 0x8000)));
  }
  return btoa(binary);
};

function snapshotBudgetDelay(historyRef: any, byteLength: any, now: any) {
  historyRef.current = historyRef.current.filter((entry: any) => now - entry.at < SNAPSHOT_WINDOW_MS);
  const used = historyRef.current.reduce((total: any, entry: any) => total + entry.bytes, 0);
  if (used + byteLength <= SNAPSHOT_WINDOW_BYTES) return 0;
  const required = used + byteLength - SNAPSHOT_WINDOW_BYTES;
  let released = 0;
  for (const entry of historyRef.current) {
    released += entry.bytes;
    if (released >= required) return Math.max(1, entry.at + SNAPSHOT_WINDOW_MS - now);
  }
  return SNAPSHOT_WINDOW_MS;
}

// Streams an editor draft over the authenticated board socket. Drafts stay
// ephemeral; the ordinary Save action still owns persistent board updates.
export function useLiveDrawing({
  drawingMode,
  enabled,
  boardId,
  namespace,
  baseRevision,
  sendLiveDrawing,
  errorRevision = 0
}: any) {
  const sessionRef = useRef<any>(null);
  const queueRef = useRef(Promise.resolve());
  const lastControlAtRef = useRef(0);
  const activePathRef = useRef<any>(null);
  const lastPathSentAtRef = useRef(0);
  const snapshotByteHistoryRef = useRef<any[]>([]);

  const claimControlSlot = useCallback(async () => {
    while (true) {
      const wait = CONTROL_GAP_MS - (Date.now() - lastControlAtRef.current);
      if (wait > 0) {
        await new Promise(resolve => setTimeout(resolve, wait));
        continue;
      }
      lastControlAtRef.current = Date.now();
      return;
    }
  }, []);

  const enqueue = useCallback((type: any, payload: any, session: any) => {
    queueRef.current = queueRef.current.then(async () => {
      if (session?.closed && type !== 'drawing.end') return false;
      if (type !== 'drawing.snapshot.chunk') {
        await claimControlSlot();
        if (session?.closed && type !== 'drawing.end') return false;
      }
      return sendLiveDrawing?.(type, payload);
    }).catch(() => false);
    return queueRef.current;
  }, [claimControlSlot, sendLiveDrawing]);

  const requestSnapshot = useCallback((session: any, paths: any) => {
    if (!session || session.closed) return false;
    session.latestPaths = paths;
    session.snapshotPending = true;
    if (session.snapshotWorkerQueued || session.snapshotWorkerRunning) return true;

    const isCurrentSession = () => sessionRef.current === session && !session.closed;
    const encodeSnapshot = () => new TextEncoder().encode(JSON.stringify({
      paths: session.latestPaths || [],
      editedDrawingId: session.targetItemId
    }));

    const sendSnapshotChunks = async (bytes: Uint8Array, snapshotId: string, sequence: number, chunkCount: number) => {
    let sent = await sendLiveDrawing?.('drawing.snapshot.start', {
      sessionId: session.sessionId,
      snapshotId,
      targetItemId: session.targetItemId,
      targetContainerId: session.targetContainerId,
      baseRevision: session.baseRevision,
      byteLength: bytes.byteLength,
      chunkCount,
      sequence
    });
    for (let index = 0; sent && index < chunkCount && !session.closed; index += 1) {
      const part = bytes.subarray(index * LIVE_DRAWING_CHUNK_BYTES, (index + 1) * LIVE_DRAWING_CHUNK_BYTES);
      sent = await sendLiveDrawing?.('drawing.snapshot.chunk', {
        sessionId: session.sessionId, snapshotId, index, data: toBase64(part)
      });
    }
      return sent;
    };

    const closeOversizedSession = (bytes: Uint8Array) => {
      if (bytes.byteLength <= LIVE_DRAWING_MAX_BYTES) return false;
      session.closed = true;
      if (sessionRef.current === session) sessionRef.current = null;
      enqueue('drawing.end', { sessionId: session.sessionId }, session);
      return true;
    };

    session.snapshotWorkerQueued = true;
    queueRef.current = queueRef.current.then(async () => {
      session.snapshotWorkerQueued = false;
      session.snapshotWorkerRunning = true;
      try {
        while (session.snapshotPending && isCurrentSession()) {
          const now = Date.now();
          const minIntervalDelay = SNAPSHOT_INTERVAL_MS - (now - session.lastSnapshotAt);
          const currentBytes = encodeSnapshot();
          const budgetDelay = snapshotBudgetDelay(snapshotByteHistoryRef, currentBytes.byteLength, now);
          const delay = Math.max(minIntervalDelay, budgetDelay);
          if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
          if (!isCurrentSession()) break;

          const bytes = encodeSnapshot();
          if (closeOversizedSession(bytes)) break;
          const latestBudgetDelay = snapshotBudgetDelay(snapshotByteHistoryRef, bytes.byteLength, Date.now());
          if (latestBudgetDelay > 0) {
            await new Promise(resolve => setTimeout(resolve, latestBudgetDelay));
            continue;
          }
          session.snapshotPending = false;

          const snapshotId = createId();
          const chunkCount = Math.ceil(bytes.byteLength / LIVE_DRAWING_CHUNK_BYTES);
          const sequence = session.sequence + 1;
          session.sequence = sequence;
          session.snapshotId = snapshotId;
          await claimControlSlot();
          if (!isCurrentSession()) break;
          snapshotByteHistoryRef.current.push({ at: Date.now(), bytes: bytes.byteLength });
          let sent = await sendSnapshotChunks(bytes, snapshotId, sequence, chunkCount);
          if (sent && !session.closed) {
            await claimControlSlot();
          }
          if (sent && isCurrentSession()) {
            sent = await sendLiveDrawing?.('drawing.snapshot.commit', { sessionId: session.sessionId, snapshotId });
          }
          session.lastSnapshotAt = Date.now();
          if (sent) session.hasCommittedDraft = true;
          if (!sent) break;
        }
      } finally {
        session.snapshotWorkerRunning = false;
      }
    }).catch(() => {
      session.snapshotWorkerQueued = false;
      session.snapshotWorkerRunning = false;
    });
    return true;
  }, [claimControlSlot, enqueue, sendLiveDrawing]);

  const sendSnapshot = useCallback((session: any, paths: any) => requestSnapshot(session, paths), [requestSnapshot]);

  const sendPath = useCallback((path: any, { force = false }: any = {}) => {
    const session: any = sessionRef.current;
    if (!session || !path?.id || !Array.isArray(path.points)) return false;
    const paths = session.latestPaths || [];
    const existing = paths.findIndex((candidate: any) => candidate.id === path.id);
    session.latestPaths = existing >= 0
      ? paths.map((candidate: any, index: any) => index === existing ? path : candidate)
      : [...paths, path];
    if (session.snapshotPending || session.snapshotWorkerQueued || session.snapshotWorkerRunning) {
      requestSnapshot(session, session.latestPaths);
      return true;
    }
    const now = Date.now();
    if (!force && now - lastPathSentAtRef.current < PATH_UPDATE_MS) return false;
    const payload = { sessionId: session.sessionId, sequence: session.sequence + 1, path };
    if (new TextEncoder().encode(JSON.stringify(payload)).byteLength > 5000) {
      requestSnapshot(session, session.latestPaths);
      return true;
    }
    session.sequence += 1;
    lastPathSentAtRef.current = now;
    enqueue('drawing.path.set', payload, session);
    return true;
  }, [enqueue, requestSnapshot]);

  const scopeKey = enabled && drawingMode && drawingMode.tool
    ? `${namespace}\u0000${boardId}\u0000${drawingMode.itemId || ''}\u0000${drawingMode.columnId || ''}`
    : '';

  useEffect(() => {
    if (!scopeKey || !drawingMode) return undefined;
    const session: any = {
      sessionId: createId(),
      targetItemId: drawingMode.itemId || null,
      targetContainerId: drawingMode.itemId ? (drawingMode.columnId || null) : null,
      baseRevision: Number.isSafeInteger(baseRevision) && baseRevision >= 0 ? baseRevision : 0,
      sequence: 0,
      snapshotId: null as any,
      closed: false,
      latestPaths: drawingMode.strokes || [],
      snapshotPending: false,
      snapshotWorkerQueued: false,
      snapshotWorkerRunning: false,
      lastSnapshotAt: 0,
      hasCommittedDraft: false,
      scopeKey
    };
    sessionRef.current = session;
    sendSnapshot(session, drawingMode.strokes || []);
    const heartbeat = setInterval(() => {
      if (sessionRef.current !== session || session.closed || !session.hasCommittedDraft) return;
      const sendKeepalive = async () => {
        if (sessionRef.current !== session || session.closed) return;
        await claimControlSlot();
        if (sessionRef.current !== session || session.closed) return;
        sendLiveDrawing?.('drawing.keepalive', { sessionId: session.sessionId });
      };
      sendKeepalive();
    }, HEARTBEAT_MS);
    return () => {
      clearInterval(heartbeat);
      if (sessionRef.current === session) {
        session.closed = true;
        sessionRef.current = null;
        activePathRef.current = null;
        enqueue('drawing.end', { sessionId: session.sessionId }, session);
      }
    };
    // A new session is required only when the board or edited drawing changes.
    // Stroke updates use the separate snapshot effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, errorRevision]);

  const strokesSignature = drawingMode ? JSON.stringify(drawingMode.strokes || []) : '';
  const initialSignatureRef = useRef({ scopeKey: '', value: '' });
  useEffect(() => {
    const session: any = sessionRef.current;
    if (!session || session.scopeKey !== scopeKey) return;
    if (initialSignatureRef.current.scopeKey !== scopeKey) {
      initialSignatureRef.current = { scopeKey, value: strokesSignature };
      return;
    }
    if (initialSignatureRef.current.value === strokesSignature) return;
    initialSignatureRef.current = { scopeKey, value: strokesSignature };
    sendSnapshot(session, drawingMode?.strokes || []);
  }, [drawingMode?.strokes, drawingMode, scopeKey, strokesSignature, sendSnapshot]);

  const onPathStart = useCallback((path: any) => {
    activePathRef.current = path || null;
    lastPathSentAtRef.current = 0;
    if (path) sendPath(path, { force: true });
  }, [sendPath]);
  const onPathUpdate = useCallback((path: any) => {
    if (!path || activePathRef.current?.id !== path.id) return;
    activePathRef.current = path;
    sendPath(path);
  }, [sendPath]);
  const onPathEnd = useCallback((path: any) => {
    if (!path || activePathRef.current?.id !== path.id) return;
    activePathRef.current = null;
    sendPath(path, { force: true });
  }, [sendPath]);

  const onPathCancel = useCallback((path: any) => {
    if (!path || activePathRef.current?.id !== path.id) return;
    activePathRef.current = null;
    const session: any = sessionRef.current;
    if (!session) return;
    const paths = (session.latestPaths || []).filter((candidate: any) => candidate.id !== path.id);
    session.latestPaths = paths;
    if (session.snapshotPending || session.snapshotWorkerQueued || session.snapshotWorkerRunning) {
      requestSnapshot(session, paths);
      return;
    }
    session.sequence += 1;
    enqueue('drawing.path.remove', {
      sessionId: session.sessionId,
      sequence: session.sequence,
      pathId: path.id
    }, session);
  }, [enqueue, requestSnapshot]);

  return { onPathStart, onPathUpdate, onPathEnd, onPathCancel };
}
