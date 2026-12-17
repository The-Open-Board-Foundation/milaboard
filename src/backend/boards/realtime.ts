import { createLogger } from '../utils/logger';
import { randomUUID } from 'node:crypto';
import { getBoardAccess, getSharedBoardPayload, sanitizeSharedBoardItem } from './access.service';
import { getBoardPayload } from './board.service';
import { isSessionActive } from '../auth/session.service';
import { db } from '../database/connection';
import { collectBoardReferenceIds } from '../../shared/domain/boardReferences';
import type { BoardDeltaMessage, BoardRevisionDelta } from '../../shared/domain/boardDelta';
import { getBoardReferenceMetadata } from './content-counts.repository';
import {
  LIVE_DRAWING_CHUNK_BYTES,
  LIVE_DRAWING_MAX_ACTIVE,
  LIVE_DRAWING_MAX_BYTES,
  LIVE_DRAWING_MAX_CHUNKS,
  LIVE_DRAWING_MESSAGE_INTERVAL_MS,
  LIVE_DRAWING_SWEEP_MS,
  LIVE_DRAWING_TTL_MS,
  validateLiveDrawingPathRemove,
  validateLiveDrawingPathSet,
  validateLiveDrawingSnapshotCommit,
  validateLiveDrawingSession,
  validateLiveDrawingSnapshot,
  validateLiveDrawingSnapshotChunk,
  validateLiveDrawingSnapshotStart,
} from '../../shared/domain/liveDrawing';

const logger = createLogger('realtime');

// One process owns the live subscriptions. Reconnect always reads a fresh
// snapshot; HTTP mutation IDs and results remain durable in SQLite.
const connections = new Map<any, any>();
const connectionsByBoard = new Map<any, any>();
const connectionsByUser = new Map<any, any>();
const selectableIdsByBoard = new Map<any, any>();
const referencesByBoard = new Map<any, any>();
const drawingEntries = new Set<any>();
const PRESENCE_INTERVAL_MS = 100;
const MAX_CONNECTIONS = 1000;
const MAX_ACCOUNT_CONNECTIONS = 20;

function accessFor(entry: any) {
  if (!isSessionActive(entry.sessionHash, entry.userId)) return null;
  const access = getBoardAccess(entry.userId, entry.boardId);
  if (!access || (!entry.shared && access.role !== 'owner')) return null;
  return access;
}

function close(entry: any, code = 4403, reason = 'Session or board access expired.') {
  if (code === 4403) logger.warn('WebSocket access revoked');
  else if (code === 4400) logger.warn('WebSocket message rejected', { reason });
  else if (code === 1013) logger.warn('WebSocket send dropped or failed');
  remove(entry.socket);
  try { entry.socket.close(code, reason); } catch { /* Socket already closed. */ }
}

function send(entry: any, message: any) {
  if (!connections.has(entry.socket)) return false;
  if (!accessFor(entry)) { close(entry); return false; }
  try {
    // Bun closes connections that exceed the configured buffer limit. A
    // dropped message also forces reconnect, rather than a silent event gap.
    if (entry.socket.send(JSON.stringify(message)) !== 0) return true;
  } catch { /* Reconnect will recover the confirmed state. */ }
  close(entry, 1013, 'Reconnect to recover the board.');
  return false;
}

const canPublishDrawing = (access: any) => Boolean(access && !access.trashed && !access.readOnly
  && ['owner', 'editor'].includes(access.role));

const drawingIdentity = (entry: any) => ({ connectionId: entry.connectionId, userId: entry.userId, name: entry.name });

function sendDrawingFrame(recipient: any, type: any, entry: any, payload: any) {
  const message = { type, payload: { ...payload, ...drawingIdentity(entry) } };
  let bytes;
  try { bytes = Buffer.byteLength(JSON.stringify(message)); } catch { return false; }
  if (bytes > 8192) return false;
  return send(recipient, message);
}

function publishDrawingFrame(entry: any, type: any, payload: any) {
  let sent = true;
  for (const peer of peers(entry)) {
    if (!sendDrawingFrame(peer, type, entry, payload)) sent = false;
  }
  return sent;
}

function encodeDrawingSnapshot(snapshot: any) {
  const json = JSON.stringify(snapshot);
  const bytes = Buffer.from(json, 'utf8');
  if (bytes.length > LIVE_DRAWING_MAX_BYTES) return null;
  const chunkCount = Math.ceil(bytes.length / LIVE_DRAWING_CHUNK_BYTES);
  if (chunkCount < 1 || chunkCount > LIVE_DRAWING_MAX_CHUNKS) return null;
  const chunks: any[] = [];
  for (let index = 0; index < chunkCount; index += 1) {
    chunks.push(bytes.subarray(index * LIVE_DRAWING_CHUNK_BYTES, (index + 1) * LIVE_DRAWING_CHUNK_BYTES).toString('base64'));
  }
  return { json, byteLength: bytes.length, chunkCount, chunks };
}

function sendDrawingSnapshot(entry: any, recipient: any) {
  const draft = entry.drawingDraft;
  if (!draft) return false;
  const encoded = encodeDrawingSnapshot(draft.snapshot);
  if (!encoded) return false;
  const common = {
    sessionId: draft.sessionId,
    snapshotId: `${draft.sessionId.slice(0, 100)}_${draft.sequence}`,
    targetItemId: draft.targetItemId,
    targetContainerId: draft.targetContainerId,
    baseRevision: draft.baseRevision,
    byteLength: encoded.byteLength,
    chunkCount: encoded.chunkCount,
    sequence: draft.sequence,
  };
  if (!sendDrawingFrame(recipient, 'drawing.snapshot.start', entry, common)) return false;
  for (let index = 0; index < encoded.chunks.length; index += 1) {
    if (!sendDrawingFrame(recipient, 'drawing.snapshot.chunk', entry, {
      sessionId: draft.sessionId, snapshotId: common.snapshotId, index, data: encoded.chunks[index]
    })) return false;
  }
  return sendDrawingFrame(recipient, 'drawing.snapshot.commit', entry, {
    sessionId: draft.sessionId, snapshotId: common.snapshotId
  });
}

function clearDrawingDraft(entry: any, { publish = true }: any = {}) {
  const pending = entry.pendingDrawingSnapshot;
  const draft = entry.drawingDraft;
  entry.pendingDrawingSnapshot = null;
  entry.drawingDraft = null;
  if (pending || draft) drawingEntries.delete(entry);
  if (publish && draft) publishDrawingFrame(entry, 'drawing.end', { sessionId: draft.sessionId });
}

function sendDrawingError(entry: any, code: any) {
  logger.warn('WebSocket drawing message rejected', { reason: code });
  send(entry, { type: 'drawing.error', payload: { code } });
}

function validDrawingTarget(boardId: any, itemId: any, containerId: any) {
  if (itemId === null) return containerId === null;
  if (containerId === null) {
    const row = db.query('SELECT type FROM board_items_v2 WHERE board_id = ? AND id = ?').get(boardId, itemId);
    return row?.type === 'draw';
  }
  const row = db.query('SELECT type, data FROM board_items_v2 WHERE board_id = ? AND id = ?').get(boardId, containerId);
  if (row?.type !== 'column') return false;
  try {
    const data = JSON.parse(row.data);
    return Array.isArray(data?.cards) && data.cards.some((card: any) => card?.id === itemId && card.type === 'draw');
  } catch { return false; }
}

function publishCommittedDrawingSnapshot(entry: any) {
  const draft = entry.drawingDraft;
  if (!draft) return;
  const encoded = encodeDrawingSnapshot(draft.snapshot);
  if (!encoded) { clearDrawingDraft(entry); return; }
  const snapshotId = `${draft.sessionId.slice(0, 100)}_${draft.sequence}`;
  const common = {
    sessionId: draft.sessionId, snapshotId,
    targetItemId: draft.targetItemId, targetContainerId: draft.targetContainerId,
    baseRevision: draft.baseRevision, byteLength: encoded.byteLength,
    chunkCount: encoded.chunkCount, sequence: draft.sequence,
  };
  for (const peer of peers(entry)) {
    if (!sendDrawingFrame(peer, 'drawing.snapshot.start', entry, common)) continue;
    let complete = true;
    for (let index = 0; index < encoded.chunks.length; index += 1) {
      if (!sendDrawingFrame(peer, 'drawing.snapshot.chunk', entry, {
        sessionId: draft.sessionId, snapshotId, index, data: encoded.chunks[index]
      })) { complete = false; break; }
    }
    if (complete) sendDrawingFrame(peer, 'drawing.snapshot.commit', entry, { sessionId: draft.sessionId, snapshotId });
  }
}

function startDrawingSnapshot(entry: any, payload: any) {
  const error = validateLiveDrawingSnapshotStart(payload);
  if (error) { sendDrawingError(entry, 'invalid'); return; }
  const access = accessFor(entry);
  if (!canPublishDrawing(access)) { sendDrawingError(entry, 'forbidden'); return; }
  if (!validDrawingTarget(entry.boardId, payload.targetItemId, payload.targetContainerId)) {
    sendDrawingError(entry, 'target'); return;
  }
  if (!drawingEntries.has(entry) && drawingEntries.size >= LIVE_DRAWING_MAX_ACTIVE) {
    sendDrawingError(entry, 'capacity'); return;
  }
  if (entry.pendingDrawingSnapshot) { sendDrawingError(entry, 'busy'); return; }
  if (entry.drawingDraft?.sessionId === payload.sessionId && payload.sequence <= entry.drawingDraft.sequence) {
    sendDrawingError(entry, 'sequence'); return;
  }
  drawingEntries.add(entry);
  entry.pendingDrawingSnapshot = { ...payload, chunks: new Array(payload.chunkCount), received: 0,
    expiresAt: Date.now() + LIVE_DRAWING_TTL_MS };
}

function addDrawingSnapshotChunk(entry: any, payload: any) {
  const error = validateLiveDrawingSnapshotChunk(payload);
  if (error) { sendDrawingError(entry, 'invalid'); return; }
  const pending = entry.pendingDrawingSnapshot;
  if (!canPublishDrawing(accessFor(entry))) {
    return rejectDrawingSnapshot(entry, 'forbidden');
  }
  if (!pending || pending.sessionId !== payload.sessionId || pending.snapshotId !== payload.snapshotId
      || payload.index >= pending.chunkCount) { sendDrawingError(entry, 'snapshot'); return; }
  if (pending.chunks[payload.index] !== undefined) { sendDrawingError(entry, 'duplicate'); return; }
  const decoded = Buffer.from(payload.data, 'base64');
  const expectedLength = payload.index === pending.chunkCount - 1
    ? pending.byteLength - LIVE_DRAWING_CHUNK_BYTES * (pending.chunkCount - 1)
    : LIVE_DRAWING_CHUNK_BYTES;
  if (decoded.length !== expectedLength) { sendDrawingError(entry, 'chunk-size'); return; }
  pending.chunks[payload.index] = decoded;
  pending.received += decoded.length;
  pending.expiresAt = Date.now() + LIVE_DRAWING_TTL_MS;
}

function rejectDrawingSnapshot(entry: any, reason: string) {
  entry.pendingDrawingSnapshot = null;
  if (!entry.drawingDraft) drawingEntries.delete(entry);
  sendDrawingError(entry, reason);
}

function decodeDrawingSnapshot(pending: any) {
  let snapshot;
  try {
    const bytes = Buffer.concat(pending.chunks);
    snapshot = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (snapshot?.editedDrawingId !== pending.targetItemId || validateLiveDrawingSnapshot(snapshot)) {
    return null;
  }
  return snapshot;
}

function commitDrawingSnapshot(entry: any, payload: any) {
  const error = validateLiveDrawingSnapshotCommit(payload);
  if (error) { sendDrawingError(entry, 'invalid'); return; }
  const pending = entry.pendingDrawingSnapshot;
  if (!pending || pending.sessionId !== payload.sessionId || pending.snapshotId !== payload.snapshotId) {
    sendDrawingError(entry, 'snapshot'); return;
  }
  if (entry.drawingDraft?.sessionId === pending.sessionId && pending.sequence <= entry.drawingDraft.sequence) {
    return rejectDrawingSnapshot(entry, 'sequence');
  }
  const access = accessFor(entry);
  if (!canPublishDrawing(access)) { sendDrawingError(entry, 'forbidden'); return; }
  if (!validDrawingTarget(entry.boardId, pending.targetItemId, pending.targetContainerId)) {
    return rejectDrawingSnapshot(entry, 'target');
  }
  if (pending.received !== pending.byteLength || pending.chunks.some((chunk: any) => !chunk)) {
    return rejectDrawingSnapshot(entry, 'incomplete');
  }
  const snapshot = decodeDrawingSnapshot(pending);
  if (!snapshot) return rejectDrawingSnapshot(entry, 'invalid');
  const previous = entry.drawingDraft;
  entry.pendingDrawingSnapshot = null;
  entry.drawingDraft = {
    sessionId: pending.sessionId, targetItemId: pending.targetItemId,
    targetContainerId: pending.targetContainerId, baseRevision: pending.baseRevision,
    sequence: pending.sequence, snapshot, expiresAt: Date.now() + LIVE_DRAWING_TTL_MS
  };
  if (previous && previous.sessionId !== pending.sessionId) {
    publishDrawingFrame(entry, 'drawing.end', { sessionId: previous.sessionId });
  }
  publishCommittedDrawingSnapshot(entry);
}

function updateDrawingPath(entry: any, payload: any, remove = false) {
  const error = remove ? validateLiveDrawingPathRemove(payload) : validateLiveDrawingPathSet(payload);
  if (error) { sendDrawingError(entry, 'invalid'); return; }
  const draft = entry.drawingDraft;
  const access = accessFor(entry);
  if (!draft || draft.sessionId !== payload.sessionId || !canPublishDrawing(access)) {
    sendDrawingError(entry, 'expired'); return;
  }
  if (!validDrawingTarget(entry.boardId, draft.targetItemId, draft.targetContainerId)) {
    clearDrawingDraft(entry); sendDrawingError(entry, 'target'); return;
  }
  if (payload.sequence !== draft.sequence + 1) { sendDrawingError(entry, 'sequence'); return; }
  const originalPaths = draft.snapshot.paths;
  const paths = [...originalPaths];
  if (remove) {
    draft.snapshot.paths = paths.filter(path => path.id !== payload.pathId);
  } else {
    const existing = paths.findIndex(path => path.id === payload.path.id);
    if (existing >= 0) paths[existing] = payload.path;
    else paths.push(payload.path);
    draft.snapshot.paths = paths;
  }
  const encoded = encodeDrawingSnapshot(draft.snapshot);
  if (!encoded) {
    draft.snapshot.paths = originalPaths;
    sendDrawingError(entry, 'capacity'); return;
  }
  draft.sequence = payload.sequence;
  draft.expiresAt = Date.now() + LIVE_DRAWING_TTL_MS;
  const type = remove ? 'drawing.path.remove' : 'drawing.path.set';
  const nextPayload = remove
    ? { sessionId: draft.sessionId, sequence: draft.sequence, pathId: payload.pathId }
    : { sessionId: draft.sessionId, sequence: draft.sequence, path: payload.path };
  publishDrawingFrame(entry, type, nextPayload);
}

function keepDrawingAlive(entry: any, body: any, now: number) {
  const error = validateLiveDrawingSession(body.payload);
  const access = accessFor(entry);
  if (error || !entry.drawingDraft || entry.drawingDraft.sessionId !== body.payload.sessionId || !canPublishDrawing(access)) {
    sendDrawingError(entry, 'expired'); return;
  }
  entry.drawingDraft.expiresAt = now + LIVE_DRAWING_TTL_MS;
}

function endDrawingSession(entry: any, body: any) {
  const error = validateLiveDrawingSession(body.payload);
  if (error) { sendDrawingError(entry, 'invalid'); return; }
  if (!canPublishDrawing(accessFor(entry))) { sendDrawingError(entry, 'forbidden'); return; }
  const sessionId = body.payload.sessionId;
  const pendingMatches = entry.pendingDrawingSnapshot?.sessionId === sessionId;
  const draftMatches = entry.drawingDraft?.sessionId === sessionId;
  if (pendingMatches) entry.pendingDrawingSnapshot = null;
  if (draftMatches) {
    entry.drawingDraft = null;
    publishDrawingFrame(entry, 'drawing.end', { sessionId });
  }
  if (!entry.pendingDrawingSnapshot && !entry.drawingDraft) drawingEntries.delete(entry);
}

function isDrawingMessageRateLimited(entry: any, body: any, now: number, isChunk: boolean) {
  const isMatchingCommit = body.type === 'drawing.snapshot.commit'
    && body.payload?.sessionId === entry.pendingDrawingSnapshot?.sessionId
    && body.payload?.snapshotId === entry.pendingDrawingSnapshot?.snapshotId;
  return !isChunk && !isMatchingCommit && now - entry.drawingMessageAt < LIVE_DRAWING_MESSAGE_INTERVAL_MS;
}

function handleDrawingMessage(entry: any, body: any) {
  const now = Date.now();
  const isChunk = body.type === 'drawing.snapshot.chunk';
  if (isDrawingMessageRateLimited(entry, body, now, isChunk)) {
    sendDrawingError(entry, 'rate'); return;
  }
  if (!isChunk) entry.drawingMessageAt = now;
  if (isChunk) {
    if (now - entry.drawingWindowAt >= 1000) {
      entry.drawingWindowAt = now;
      entry.drawingWindowBytes = 0;
    }
    entry.drawingWindowBytes += typeof body.payload?.data === 'string' ? body.payload.data.length * 3 / 4 : 0;
    if (entry.drawingWindowBytes > LIVE_DRAWING_MAX_BYTES * 2) {
      return rejectDrawingSnapshot(entry, 'rate');
    }
  }
  if (body.type === 'drawing.snapshot.start') startDrawingSnapshot(entry, body.payload);
  else if (body.type === 'drawing.snapshot.chunk') addDrawingSnapshotChunk(entry, body.payload);
  else if (body.type === 'drawing.snapshot.commit') commitDrawingSnapshot(entry, body.payload);
  else if (body.type === 'drawing.path.set') updateDrawingPath(entry, body.payload);
  else if (body.type === 'drawing.path.remove') updateDrawingPath(entry, body.payload, true);
  else if (body.type === 'drawing.keepalive') keepDrawingAlive(entry, body, now);
  else if (body.type === 'drawing.end') endDrawingSession(entry, body);
}

function expireDrawingDrafts() {
  const now = Date.now();
  for (const entry of drawingEntries) {
    if (entry.pendingDrawingSnapshot?.expiresAt <= now) {
      entry.pendingDrawingSnapshot = null;
      if (!entry.drawingDraft) drawingEntries.delete(entry);
    }
    if (entry.drawingDraft?.expiresAt <= now) clearDrawingDraft(entry);
  }
}

function refreshEntryAccess(entry: any) {
  const access = accessFor(entry);
  if (!access) { close(entry); return null; }
  const roleChanged = entry.role !== access.role;
  const flagsChanged = entry.trashed !== Boolean(access.trashed)
    || entry.readOnly !== Boolean(access.readOnly) || entry.containerMode !== access.containerMode;
  if (roleChanged || flagsChanged) {
    entry.role = access.role;
    entry.trashed = Boolean(access.trashed);
    entry.readOnly = Boolean(access.readOnly);
    entry.containerMode = access.containerMode;
    send(entry, {
      type: 'access.changed', boardId: entry.boardId, role: access.role,
      trashed: entry.trashed, readOnly: entry.readOnly, containerMode: entry.containerMode
    });
    if (!connections.has(entry.socket)) return null;
    snapshot(entry);
    if (!connections.has(entry.socket)) return null;
    if (roleChanged) {
      publishPresence(entry, 'presence.update');
    }
  }
  if (!canPublishDrawing(access) && (entry.drawingDraft || entry.pendingDrawingSnapshot)) clearDrawingDraft(entry);
  return connections.has(entry.socket) ? access : null;
}

function boardPayload(entry: any, access: any) {
  if (entry.shared) return getSharedBoardPayload(entry.userId, access);
  const payload = getBoardPayload(entry.requestId, entry.userId);
  if (!payload) return null;
  return {
    ...payload,
    sharedBoardId: entry.boardId, accessRole: access.role
  };
}

// Presence uses canonical item IDs. Only IDs from the subscribed board can be
// selected.
function selectionFor(entry: any, ids: any) {
  if (!ids.length) return ids;
  const valid = selectableIds(entry.boardId);
  return ids.filter((id: any) => valid.has(id));
}

function person(entry: any, selection = selectionFor(entry, entry.presence.selection)) {
  return {
    connectionId: entry.connectionId, userId: entry.userId, name: entry.name, role: entry.role,
    payload: { cursor: entry.presence.cursor, selection }
  };
}

function publishPresence(entry: any, type: 'presence.join' | 'presence.update', selection?: string[]) {
  const recipients = peers(entry);
  if (!recipients.length) return;
  const message = { type, ...person(entry, selection) };
  for (const peer of recipients) send(peer, message);
}

function peers(entry: any) {
  return [...(connectionsByBoard.get(entry.boardId) || [])].filter(peer => peer !== entry);
}

function add(entry: any) {
  connections.set(entry.socket, entry);

  let boardConnections = connectionsByBoard.get(entry.boardId);
  if (!boardConnections) {
    boardConnections = new Set<any>();
    connectionsByBoard.set(entry.boardId, boardConnections);
  }
  boardConnections.add(entry);

  let userConnections = connectionsByUser.get(entry.userId);
  if (!userConnections) {
    userConnections = new Set<any>();
    connectionsByUser.set(entry.userId, userConnections);
  }
  userConnections.add(entry);
}

function remove(socket: any) {
  const entry = connections.get(socket);
  if (!entry) return;
  clearTimeout(entry.presenceTimer);
  clearDrawingDraft(entry);
  connections.delete(socket);
  logger.debug('WebSocket disconnected', { activeConnections: connections.size });

  const boardConnections = connectionsByBoard.get(entry.boardId);
  boardConnections?.delete(entry);
  if (boardConnections?.size === 0) connectionsByBoard.delete(entry.boardId);

  const userConnections = connectionsByUser.get(entry.userId);
  userConnections?.delete(entry);
  if (userConnections?.size === 0) connectionsByUser.delete(entry.userId);

  for (const peer of peers(entry)) send(peer, {
    type: 'presence.leave', connectionId: entry.connectionId, userId: entry.userId
  });
  if (!connectionsByBoard.has(entry.boardId)) {
    selectableIdsByBoard.delete(entry.boardId);
    referencesByBoard.delete(entry.boardId);
  }
}

function referenceIds(boardId: any): string[] {
  const cached = referencesByBoard.get(boardId);
  if (cached) return cached;
  const items = db.query("SELECT id, type, data FROM board_items_v2 WHERE board_id = ? AND type IN ('board', 'shortcut', 'column')")
    .all(boardId).map(row => {
      try { return { ...row, data: JSON.parse(row.data) }; }
      catch { return { ...row, data: {} }; }
    });
  const ids = collectBoardReferenceIds(items);
  // The cache is valid until a change can modify the board's references or
  // the last subscriber leaves.
  referencesByBoard.set(boardId, ids);
  return ids;
}

function selectableIds(boardId: any) {
  const board = db.query('SELECT revision FROM boards_v2 WHERE id = ?').get(boardId);
  if (!board) return new Set<any>();
  const cached = selectableIdsByBoard.get(boardId);
  if (cached?.revision === board.revision) return cached.ids;

  const ids = new Set<any>();
  for (const row of db.query('SELECT id, type, data FROM board_items_v2 WHERE board_id = ?').all(boardId)) {
    ids.add(row.id);
    if (row.type !== 'column') continue;
    try {
      const data = JSON.parse(row.data);
      if (!Array.isArray(data?.cards)) continue;
      for (const card of data.cards) if (typeof card?.id === 'string') ids.add(card.id);
    } catch { /* A malformed stored column must not close its live board. */ }
  }
  // Only subscribed boards can reach this path. The map is also cleared when
  // the last subscription closes and invalidated on every published change.
  selectableIdsByBoard.set(boardId, { revision: board.revision, ids });
  return ids;
}

export function revalidateConnections() {
  for (const entry of Array.from(connections.values())) {
    refreshEntryAccess(entry);
  }
}

export function publishSearchAccessChanges(userIds: any) {
  const recipients = new Set<any>(Array.isArray(userIds) ? userIds.filter(userId => typeof userId === 'string' && userId) : []);
  const message = JSON.stringify({ type: 'search.accessChanged' });
  for (const userId of recipients) {
    for (const entry of Array.from<any>(connectionsByUser.get(userId) || [])) {
      if (!connections.has(entry.socket)) continue;
      try {
        // This event carries no board or user data. Send before access
        // revalidation so a revoked board subscription can clear cached search.
        if (entry.socket.send(message) === 0) close(entry, 1013, 'Reconnect to refresh search access.');
      } catch {
        close(entry, 1013, 'Reconnect to refresh search access.');
      }
    }
  }
}

export function collectSearchAccessRecipientsForBoards(boardIds: any) {
  const ids = Array.isArray(boardIds)
    ? [...new Set<any>(boardIds.filter(boardId => typeof boardId === 'string' && boardId))]
    : [];
  const recipients = new Set<any>();
  if (!ids.length) return [];
  try {
    for (let start = 0; start < ids.length; start += 300) {
      const batch = ids.slice(start, start + 300);
      const placeholders = batch.map(() => '?').join(',');
      for (const row of db.query(`WITH RECURSIVE affected(id, owner_user_id) AS (
          SELECT id, owner_user_id FROM boards_v2 WHERE id IN (${placeholders})
          UNION
          SELECT child.id, child.owner_user_id FROM boards_v2 child
            JOIN affected parent ON child.parent_board_id = parent.id
            WHERE child.owner_user_id = parent.owner_user_id
        ), ancestors(id, owner_user_id, parent_board_id) AS (
          SELECT board.id, board.owner_user_id, board.parent_board_id FROM boards_v2 board
            JOIN affected ON affected.id = board.id
          UNION
          SELECT parent.id, parent.owner_user_id, parent.parent_board_id FROM boards_v2 parent
            JOIN ancestors child ON parent.id = child.parent_board_id
            WHERE parent.owner_user_id = child.owner_user_id
        )
        SELECT owner_user_id AS user_id FROM affected
        UNION
        SELECT DISTINCT member.user_id FROM board_members member
          JOIN ancestors scope ON scope.id = member.board_id
          WHERE member.revoked_at IS NULL`).all(...batch)) recipients.add(row.user_id);
    }
  } catch {
    // Search refresh collection must not reject a committed board mutation.
    logger.warn('Search access refresh could not be published');
    return null;
  }
  return [...recipients];
}

export function publishSearchAccessChangesForBoards(boardIds: any, previousUserIds: any[] = [], previousLookupFailed = false) {
  const currentUserIds = collectSearchAccessRecipientsForBoards(boardIds);
  if (previousLookupFailed || currentUserIds === null) {
    publishSearchAccessChanges([...connectionsByUser.keys()]);
    return;
  }
  const recipients = new Set<any>(Array.isArray(previousUserIds)
    ? previousUserIds.filter(userId => typeof userId === 'string' && userId) : []);
  for (const userId of currentUserIds) recipients.add(userId);
  publishSearchAccessChanges([...recipients]);
}

function publishReferenceAccessProjection(entry: any) {
  if (!entry.shared || !connections.has(entry.socket)) return;
  const access = accessFor(entry);
  if (!access) { close(entry); return; }
  const payload = getSharedBoardPayload(entry.userId, access);
  if (!payload) { close(entry); return; }
  send(entry, {
    type: 'board.referenceAccessChanged', boardId: entry.boardId,
    revision: payload.revision, payload
  });
}

export function publishReferenceAccessChanges(userId: any) {
  const userConnections = [...(connectionsByUser.get(userId) || [])];
  publishSearchAccessChanges([userId]);
  for (const entry of userConnections) refreshEntryAccess(entry);
  for (const entry of userConnections) {
    publishReferenceAccessProjection(entry);
  }
}

function sendBoardPayload(entry: any, type: 'snapshot' | 'board.operation', payload: any) {
  if (send(entry, { type, boardId: entry.boardId, revision: payload.revision, payload })) {
    entry.sentRevision = payload.revision;
    entry.sentEpoch = payload.operationEpoch;
  }
}

function snapshot(entry: any) {
  const access = accessFor(entry);
  if (!access) { close(entry); return; }
  const payload = boardPayload(entry, access);
  if (!payload) { close(entry); return; }
  sendBoardPayload(entry, 'snapshot', payload);
}

export function handleRealtimeOpen(socket: any) {
  const data = socket.data;
  const accountCount = connectionsByUser.get(data.userId)?.size || 0;
  if (connections.size >= MAX_CONNECTIONS || accountCount >= MAX_ACCOUNT_CONNECTIONS) {
    logger.warn('WebSocket connection limit reached', { activeConnections: connections.size, accountConnections: accountCount });
    socket.close(1013, 'Too many live connections.'); return;
  }
  const entry = {
    socket, ...data, connectionId: randomUUID(), role: null, trashed: false, readOnly: false, containerMode: 'board',
    name: db.query('SELECT first_name FROM users WHERE id = ?').get(data.userId)?.first_name || 'Member',
    presence: { cursor: null, selection: [] }, presenceAt: 0, presenceTimer: null, pendingPresence: null, recoveryAt: 0, drawingMessageAt: 0,
    drawingWindowAt: Date.now(), drawingWindowBytes: 0,
    pendingDrawingSnapshot: null, drawingDraft: null
  };
  const access = accessFor(entry);
  if (!access) { close(entry); return; }
  entry.role = access.role;
  entry.trashed = Boolean(access.trashed);
  entry.readOnly = Boolean(access.readOnly);
  entry.containerMode = access.containerMode;
  // Registration and snapshot reads are synchronous on the same event loop as
  // commits. No write can occur between the subscription and its watermark.
  add(entry);
  logger.debug('WebSocket connected', { activeConnections: connections.size });
  snapshot(entry);
  if (!connections.has(socket)) return;
  const boardPeers = peers(entry);
  const users: any[] = [];
  for (const peer of boardPeers) {
    if (!refreshEntryAccess(peer)) continue;
    if (!connections.has(peer.socket)) continue;
    users.push(person(peer));
  }
  send(entry, {
    type: 'presence.roster', selfConnectionId: entry.connectionId,
    users
  });
  if (!connections.has(socket)) return;
  for (const peer of boardPeers) {
    if (connections.has(peer.socket) && peer.drawingDraft) sendDrawingSnapshot(peer, entry);
  }
  publishPresence(entry, 'presence.join');
}

function flushPresence(entry: any) {
  entry.presenceTimer = null;
  if (!connections.has(entry.socket)) return;
  if (!accessFor(entry)) { close(entry); return; }
  const pending = entry.pendingPresence;
  entry.pendingPresence = null;
  entry.presenceAt = Date.now();
  if ('cursor' in pending) entry.presence.cursor = pending.cursor;
  entry.presence.selection = selectionFor(entry, pending.selection ?? entry.presence.selection);
  publishPresence(entry, 'presence.update', entry.presence.selection);
}

function updatePresence(entry: any, value: any) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const next: { cursor?: { x: number; y: number } | null; selection?: string[] } = {};
  if ('cursor' in value) {
    const cursor = value.cursor;
    if (cursor === null) next.cursor = null;
    else if (Number.isFinite(cursor?.x) && Number.isFinite(cursor?.y)
        && Math.abs(cursor.x) <= 1e7 && Math.abs(cursor.y) <= 1e7) {
      next.cursor = { x: cursor.x, y: cursor.y };
    }
  }
  if (Array.isArray(value.selection) && value.selection.length <= 100
      && value.selection.every((id: unknown) => typeof id === 'string' && id.length <= 128)) {
    next.selection = value.selection;
  }
  if (!('cursor' in next) && !('selection' in next)) return;
  entry.pendingPresence = { ...entry.pendingPresence, ...next };
  if (entry.presenceTimer !== null) return;
  const wait = PRESENCE_INTERVAL_MS - (Date.now() - entry.presenceAt);
  if (wait <= 0) flushPresence(entry);
  else entry.presenceTimer = setTimeout(() => flushPresence(entry), wait);
}

export function handleRealtimeMessage(socket: any, message: any) {
  const entry = connections.get(socket);
  if (!entry) {
    logger.warn('WebSocket message rejected', { reason: 'subscription_unavailable' });
    socket.close(4403, 'Subscription is unavailable.');
    return;
  }
  if (!accessFor(entry)) { close(entry); return; }
  try {
    if (Buffer.byteLength(message) > 8192) { close(entry, 4400, 'Message is too large.'); return; }
    const body = JSON.parse(String(message));
    if (body?.type === 'recover') {
      if (Date.now() - entry.recoveryAt < 100) return;
      entry.recoveryAt = Date.now();
      snapshot(entry);
    } else if (body?.type === 'presence') updatePresence(entry, body.payload);
    else if (typeof body?.type === 'string' && body.type.startsWith('drawing.')) handleDrawingMessage(entry, body);
    else close(entry, 4400, 'Unsupported live message.');
  } catch { close(entry, 4400, 'Invalid live message.'); }
}

export function closeRealtimeConnections() {
  for (const entry of connections.values()) close(entry, 1001, 'Server is shutting down.');
}

export function handleRealtimeClose(socket: any, code?: number) {
  if (connections.has(socket) && code === 1009) logger.warn('WebSocket payload exceeded transport limit');
  if (connections.has(socket) && code === 1013) logger.warn('WebSocket closed under backpressure');
  remove(socket);
}

export function publishBoardChanges(boardIds: any, referenceAccessChangedBoardIds: any[] = [],
  deltas = new Map<string, BoardRevisionDelta>()) {
  // Hierarchy changes can revoke a descendant without changing its revision.
  revalidateConnections();
  const changed = new Set<any>(boardIds);
  const accessChanged = new Set<any>(referenceAccessChangedBoardIds);
  for (const boardId of changed) {
    selectableIdsByBoard.delete(boardId);
    if (!deltas.has(boardId)) referencesByBoard.delete(boardId);
  }
  for (const entry of Array.from(connections.values())) {
    const access = accessFor(entry);
    if (!access) { close(entry); continue; }
    if (changed.has(entry.boardId) && (entry.drawingDraft || entry.pendingDrawingSnapshot)
        && !validDrawingTarget(entry.boardId, entry.drawingDraft?.targetItemId
          ?? entry.pendingDrawingSnapshot?.targetItemId ?? null,
        entry.drawingDraft?.targetContainerId ?? entry.pendingDrawingSnapshot?.targetContainerId ?? null)) {
      clearDrawingDraft(entry);
    }
    if (accessChanged.has(entry.boardId)) {
      snapshot(entry);
      continue;
    }
    if (!changed.has(entry.boardId)) {
      const ids = referenceIds(entry.boardId);
      if (entry.shared && ids.some((id: any) => accessChanged.has(id))) {
        publishReferenceAccessProjection(entry);
        continue;
      }
      if (!ids.some((id: any) => changed.has(id))) continue;
      const visibleIds = entry.shared ? ids.filter((id: any) => getBoardAccess(entry.userId, id)) : ids;
      // Counts are derived metadata. Do not change this board's content revision
      // or add it to the other board's Undo transaction.
      send(entry, { type: 'board.referencesChanged', boardId: entry.boardId,
        ...getBoardReferenceMetadata(db, visibleIds, access.ownerId) });
      continue;
    }
    const delta = deltas.get(entry.boardId);
    if (entry.acceptsBoardDelta && delta && entry.sentRevision === delta.baseRevision
        && entry.sentEpoch === delta.operationEpoch && !referenceIds(entry.boardId).some(id => changed.has(id))) {
      const accessCache = new Map([[entry.boardId, access]]);
      const message: BoardDeltaMessage = {
        type: 'board.delta', namespace: entry.shared ? 'shared' : 'owner', ...delta,
        replacements: entry.shared
          ? delta.replacements.map(item => sanitizeSharedBoardItem(entry.userId, item, accessCache))
          : delta.replacements
      };
      if (send(entry, message)) entry.sentRevision = delta.revision;
      continue;
    }
    const payload = boardPayload(entry, access);
    if (!payload) { close(entry); continue; }
    sendBoardPayload(entry, 'board.operation', payload);
  }
}

const validationTimer = setInterval(revalidateConnections, 10000);
validationTimer.unref();
const drawingExpiryTimer = setInterval(expireDrawingDrafts, LIVE_DRAWING_SWEEP_MS);
drawingExpiryTimer.unref();
