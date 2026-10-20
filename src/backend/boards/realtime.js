import { randomUUID } from 'node:crypto';
import { getBoardAccess, getSharedBoardPayload } from './access.service.js';
import { getBoardPayload } from './board.service.js';
import { isSessionActive } from '../auth/session.service.js';
import { db } from '../database/connection.js';
import { collectBoardReferenceIds } from '../../shared/domain/boardReferences.js';
import { getBoardReferenceMetadata } from './content-counts.repository.js';

// One process owns the live subscriptions. Reconnect always reads a fresh
// snapshot; HTTP mutation IDs and results remain durable in SQLite.
const connections = new Map();
const connectionsByBoard = new Map();
const connectionsByUser = new Map();
const selectableIdsByBoard = new Map();
const referencesByBoard = new Map();
const MAX_CONNECTIONS = 1000;
const MAX_ACCOUNT_CONNECTIONS = 20;

function accessFor(entry) {
  if (!isSessionActive(entry.sessionHash, entry.userId)) return null;
  const access = getBoardAccess(entry.userId, entry.boardId);
  if (!access || (!entry.shared && access.role !== 'owner')) return null;
  return access;
}

function close(entry, code = 4403, reason = 'Session or board access expired.') {
  remove(entry.socket);
  try { entry.socket.close(code, reason); } catch { /* Socket already closed. */ }
}

function send(entry, message) {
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

function refreshEntryAccess(entry) {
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
    if (roleChanged) {
      for (const peer of peers(entry)) send(peer, { type: 'presence.update', ...person(entry, peer) });
    }
  }
  return connections.has(entry.socket) ? access : null;
}

function boardPayload(entry, access) {
  if (entry.shared) return getSharedBoardPayload(entry.userId, access);
  return {
    ...getBoardPayload(entry.requestId, entry.userId),
    sharedBoardId: entry.boardId, accessRole: access.role
  };
}

// Presence uses canonical item IDs. Only IDs from the subscribed board can be
// selected.
function selectionFor(entry, ids) {
  if (!ids.length) return ids;
  const valid = selectableIds(entry.boardId);
  return ids.filter(id => valid.has(id));
}

function person(entry, recipient) {
  return {
    connectionId: entry.connectionId, userId: entry.userId, name: entry.name, role: entry.role,
    payload: { cursor: entry.presence.cursor, selection: selectionFor(recipient, entry.presence.selection) }
  };
}

function peers(entry) {
  return [...(connectionsByBoard.get(entry.boardId) || [])].filter(peer => peer !== entry);
}

function add(entry) {
  connections.set(entry.socket, entry);

  let boardConnections = connectionsByBoard.get(entry.boardId);
  if (!boardConnections) {
    boardConnections = new Set();
    connectionsByBoard.set(entry.boardId, boardConnections);
  }
  boardConnections.add(entry);

  let userConnections = connectionsByUser.get(entry.userId);
  if (!userConnections) {
    userConnections = new Set();
    connectionsByUser.set(entry.userId, userConnections);
  }
  userConnections.add(entry);
}

function remove(socket) {
  const entry = connections.get(socket);
  if (!entry) return;
  connections.delete(socket);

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

function referenceIds(boardId) {
  const cached = referencesByBoard.get(boardId);
  if (cached) return cached;
  const items = db.query("SELECT id, type, data FROM board_items_v2 WHERE board_id = ? AND type IN ('board', 'shortcut', 'column')")
    .all(boardId).map(row => {
      try { return { ...row, data: JSON.parse(row.data) }; }
      catch { return { ...row, data: {} }; }
    });
  const ids = collectBoardReferenceIds(items);
  // All committed changes invalidate this cache before publishing. Its lifetime
  // ends with the last subscription, so other boards' edits need no SQL reread.
  referencesByBoard.set(boardId, ids);
  return ids;
}

function selectableIds(boardId) {
  const board = db.query('SELECT revision FROM boards_v2 WHERE id = ?').get(boardId);
  if (!board) return new Set();
  const cached = selectableIdsByBoard.get(boardId);
  if (cached?.revision === board.revision) return cached.ids;

  const ids = new Set();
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
  for (const entry of [...connections.values()]) {
    refreshEntryAccess(entry);
  }
}

function publishReferenceAccessProjection(entry) {
  if (!entry.shared || !connections.has(entry.socket)) return;
  const access = accessFor(entry);
  if (!access) { close(entry); return; }
  if (referenceIds(entry.boardId).length === 0) return;
  const payload = getSharedBoardPayload(entry.userId, access);
  if (!payload) { close(entry); return; }
  send(entry, {
    type: 'board.referenceAccessChanged', boardId: entry.boardId,
    revision: payload.revision, payload
  });
}

export function publishReferenceAccessChanges(userId) {
  const userConnections = [...(connectionsByUser.get(userId) || [])];
  for (const entry of userConnections) refreshEntryAccess(entry);
  for (const entry of userConnections) {
    publishReferenceAccessProjection(entry);
  }
}

function snapshot(entry) {
  const access = accessFor(entry);
  if (!access) { close(entry); return; }
  const payload = boardPayload(entry, access);
  if (!payload) { close(entry); return; }
  send(entry, { type: 'snapshot', boardId: entry.boardId, revision: payload.revision, payload });
}

export function handleRealtimeOpen(socket) {
  const data = socket.data;
  const accountCount = connectionsByUser.get(data.userId)?.size || 0;
  if (connections.size >= MAX_CONNECTIONS || accountCount >= MAX_ACCOUNT_CONNECTIONS) {
    socket.close(1013, 'Too many live connections.'); return;
  }
  const entry = {
    socket, ...data, connectionId: randomUUID(), role: null, trashed: false, readOnly: false, containerMode: 'board',
    name: db.query('SELECT first_name FROM users WHERE id = ?').get(data.userId)?.first_name || 'Member',
    presence: { cursor: null, selection: [] }, presenceAt: 0, recoveryAt: 0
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
  snapshot(entry);
  if (!connections.has(socket)) return;
  const boardPeers = peers(entry);
  const users = [];
  for (const peer of boardPeers) {
    if (!refreshEntryAccess(peer)) continue;
    if (!connections.has(peer.socket)) continue;
    users.push(person(peer, entry));
  }
  send(entry, {
    type: 'presence.roster', selfConnectionId: entry.connectionId,
    users
  });
  if (!connections.has(socket)) return;
  for (const peer of boardPeers) {
    if (connections.has(peer.socket)) send(peer, { type: 'presence.join', ...person(entry, peer) });
  }
}

function updatePresence(entry, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const now = Date.now();
  if (now - entry.presenceAt < 100) return;
  entry.presenceAt = now;
  if ('cursor' in value) {
    const cursor = value.cursor;
    if (cursor === null) entry.presence.cursor = null;
    else if (Number.isFinite(cursor?.x) && Number.isFinite(cursor?.y)
        && Math.abs(cursor.x) <= 1e7 && Math.abs(cursor.y) <= 1e7) {
      entry.presence.cursor = { x: cursor.x, y: cursor.y };
    }
  }
  if (Array.isArray(value.selection) && value.selection.length <= 100
      && value.selection.every(id => typeof id === 'string' && id.length <= 128)) {
    const valid = selectableIds(entry.boardId);
    entry.presence.selection = value.selection.filter(id => valid.has(id));
  }
  for (const peer of peers(entry)) send(peer, { type: 'presence.update', ...person(entry, peer) });
}

export function handleRealtimeMessage(socket, message) {
  const entry = connections.get(socket);
  if (!entry) { socket.close(4403, 'Subscription is unavailable.'); return; }
  if (!accessFor(entry)) { close(entry); return; }
  try {
    if (Buffer.byteLength(message) > 8192) { close(entry, 4400, 'Message is too large.'); return; }
    const body = JSON.parse(String(message));
    if (body?.type === 'recover') {
      if (Date.now() - entry.recoveryAt < 100) return;
      entry.recoveryAt = Date.now();
      snapshot(entry);
    } else if (body?.type === 'presence') updatePresence(entry, body.payload);
    else close(entry, 4400, 'Unsupported live message.');
  } catch { close(entry, 4400, 'Invalid live message.'); }
}

export function handleRealtimeClose(socket) { remove(socket); }

export function publishBoardChanges(boardIds, referenceAccessChangedBoardIds = []) {
  // Hierarchy changes can revoke a descendant without changing its revision.
  revalidateConnections();
  const changed = new Set(boardIds);
  const accessChanged = new Set(referenceAccessChangedBoardIds);
  for (const boardId of changed) {
    selectableIdsByBoard.delete(boardId);
    referencesByBoard.delete(boardId);
  }
  for (const entry of [...connections.values()]) {
    const access = accessFor(entry);
    if (!access) { close(entry); continue; }
    if (!changed.has(entry.boardId)) {
      const ids = referenceIds(entry.boardId);
      if (entry.shared && ids.some(id => accessChanged.has(id))) {
        publishReferenceAccessProjection(entry);
        continue;
      }
      if (!ids.some(id => changed.has(id))) continue;
      const visibleIds = entry.shared ? ids.filter(id => getBoardAccess(entry.userId, id)) : ids;
      // Counts are derived metadata. Do not change this board's content revision
      // or add it to the other board's Undo transaction.
      send(entry, { type: 'board.referencesChanged', boardId: entry.boardId,
        ...getBoardReferenceMetadata(db, visibleIds, access.ownerId) });
      continue;
    }
    const payload = boardPayload(entry, access);
    send(entry, { type: 'board.operation', boardId: entry.boardId, revision: payload.revision, payload });
  }
}

const validationTimer = setInterval(revalidateConnections, 10000);
validationTimer.unref();
