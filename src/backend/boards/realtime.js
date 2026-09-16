import { randomUUID } from 'node:crypto';
import { getBoardAccess, getSharedBoardPayload } from './access.service.js';
import { getBoardPayload } from './board.service.js';
import { db } from '../database/connection.js';

// One process owns the live subscriptions. Reconnect always reads a fresh
// snapshot; HTTP mutation IDs and results remain durable in SQLite.
const connections = new Map();
const MAX_CONNECTIONS = 1000;
const MAX_ACCOUNT_CONNECTIONS = 20;

function accessFor(entry) {
  const session = db.query(`SELECT 1 FROM sessions s WHERE s.id = ? AND s.user_id = ?
    AND datetime(s.expires_at) > datetime('now')
    AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = s.user_id)`)
    .get(entry.sessionHash, entry.userId);
  if (!session) return null;
  const control = db.query('SELECT storage_mode, sharing_enabled FROM migration_control WHERE id = 1').get();
  if (control?.storage_mode !== 'v2') return null;
  const access = getBoardAccess(entry.userId, entry.boardId);
  if (!access || (!entry.shared && access.role !== 'owner')) return null;
  if (entry.shared && control.sharing_enabled !== 1) return null;
  return access;
}

function close(entry, code = 4403, reason = 'Session or board access expired.') {
  remove(entry.socket);
  try { entry.socket.close(code, reason); } catch { /* Socket already closed. */ }
}

function send(entry, message) {
  if (!accessFor(entry)) { close(entry); return false; }
  try {
    // Bun closes connections that exceed the configured buffer limit. A
    // dropped message also forces reconnect, rather than a silent event gap.
    if (entry.socket.send(JSON.stringify(message)) !== 0) return true;
  } catch { /* Reconnect will recover the confirmed state. */ }
  close(entry, 1013, 'Reconnect to recover the board.');
  return false;
}

function boardPayload(entry, access) {
  if (entry.shared) return getSharedBoardPayload(entry.userId, access);
  return {
    ...getBoardPayload(entry.requestId, entry.userId),
    sharedBoardId: entry.boardId, accessRole: access.role
  };
}

// Presence uses stable item IDs internally, then maps them to each recipient's
// namespace. Only IDs from the subscribed board can be selected.
function selectionFor(entry, ids, toStable) {
  if (entry.shared) return ids;
  return ids.map(id => {
    const row = toStable
      ? db.query("SELECT new_id AS id FROM board_id_map WHERE user_id = ? AND legacy_kind = 'item' AND legacy_id = ?").get(entry.userId, id)
      : db.query("SELECT legacy_id AS id FROM board_id_map WHERE user_id = ? AND legacy_kind = 'item' AND new_id = ?").get(entry.userId, id);
    return row?.id || id;
  });
}

function person(entry, recipient) {
  return {
    connectionId: entry.connectionId, userId: entry.userId, name: entry.name, role: entry.role,
    payload: { cursor: entry.presence.cursor, selection: selectionFor(recipient, entry.presence.selection, false) }
  };
}

function peers(entry) {
  return [...connections.values()].filter(peer => peer.boardId === entry.boardId && peer !== entry);
}

function remove(socket) {
  const entry = connections.get(socket);
  if (!entry) return;
  connections.delete(socket);
  for (const peer of peers(entry)) send(peer, {
    type: 'presence.leave', connectionId: entry.connectionId, userId: entry.userId
  });
}

export function revalidateConnections() {
  for (const entry of [...connections.values()]) {
    const access = accessFor(entry);
    if (!access) { close(entry); continue; }
    if (entry.role !== access.role) {
      entry.role = access.role;
      send(entry, { type: 'access.changed', boardId: entry.boardId, role: access.role });
      for (const peer of peers(entry)) send(peer, { type: 'presence.update', ...person(entry, peer) });
    }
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
  const accountCount = [...connections.values()].filter(entry => entry.userId === data.userId).length;
  if (connections.size >= MAX_CONNECTIONS || accountCount >= MAX_ACCOUNT_CONNECTIONS) {
    socket.close(1013, 'Too many live connections.'); return;
  }
  const entry = {
    socket, ...data, connectionId: randomUUID(), role: null,
    name: db.query('SELECT first_name FROM users WHERE id = ?').get(data.userId)?.first_name || 'Member',
    presence: { cursor: null, selection: [] }, presenceAt: 0, recoveryAt: 0
  };
  const access = accessFor(entry);
  if (!access) { close(entry); return; }
  entry.role = access.role;
  // Registration and snapshot reads are synchronous on the same event loop as
  // commits. No write can occur between the subscription and its watermark.
  connections.set(socket, entry);
  revalidateConnections();
  snapshot(entry);
  if (!connections.has(socket)) return;
  send(entry, {
    type: 'presence.roster', selfConnectionId: entry.connectionId,
    users: peers(entry).map(peer => person(peer, entry))
  });
  for (const peer of peers(entry)) send(peer, { type: 'presence.join', ...person(entry, peer) });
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
    const rows = db.query('SELECT id, type, data FROM board_items_v2 WHERE board_id = ?').all(entry.boardId);
    const valid = new Set(rows.flatMap(row => {
      if (row.type !== 'column') return [row.id];
      const cards = JSON.parse(row.data)?.cards || [];
      return [row.id, ...cards.map(card => card.id)];
    }));
    entry.presence.selection = selectionFor(entry, value.selection, true).filter(id => valid.has(id));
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

export function publishBoardChanges(boardIds) {
  // Hierarchy changes can revoke a descendant without changing its revision.
  revalidateConnections();
  const changed = new Set(boardIds);
  for (const entry of [...connections.values()]) {
    if (!changed.has(entry.boardId)) continue;
    const access = accessFor(entry);
    if (!access) { close(entry); continue; }
    const payload = boardPayload(entry, access);
    send(entry, { type: 'board.operation', boardId: entry.boardId, revision: payload.revision, payload });
  }
}

const validationTimer = setInterval(revalidateConnections, 10000);
validationTimer.unref();
