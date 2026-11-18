import { createHash, randomUUID } from 'node:crypto';
import { validateNoteContent } from '../../shared/domain/noteContent';
import { MAX_ITEM_DATA_BYTES } from '../../shared/domain/limits';
import { db } from '../database/connection';

export const QUICK_NOTE_MAX_ACTIVE = 1000;
export const QUICK_NOTE_MAX_ACTIVE_BYTES = 9 * 1024 * 1024;
export const QUICK_NOTE_MAX_RETAINED = 10_000;
const now = () => new Date().toISOString();
const conflict = (message: any) => Object.assign(new Error(message), { status: 409 });
const invalid = (message: any) => Object.assign(new Error(message), { status: 400 });
const missing = () => Object.assign(new Error('Quick Note was not found.'), { status: 404 });
const rowShape = (row: any) => row && ({
  id: row.id,
  contentType: 'note',
  content: JSON.parse(row.content_json),
  revision: row.revision,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});
function validateContent(content: any) {
  if (validateNoteContent(content)) throw invalid('Quick Note content is invalid.');
  const encoded = JSON.stringify(content);
  const bytes = Buffer.byteLength(encoded, 'utf8');
  if (bytes > MAX_ITEM_DATA_BYTES) throw invalid('Quick Note content is too large.');
  if (Buffer.byteLength(JSON.stringify({ content }), 'utf8') > MAX_ITEM_DATA_BYTES) {
    throw invalid('Quick Note is too large to transfer to a board.');
  }
  return { encoded, bytes };
}

export function assertQuickNoteCapacity(userId: any, { additionalCount = 0, additionalBytes = 0, excludeId = null }: any = {}) {
  const row = db.query(`SELECT COUNT(*) AS count,
      COALESCE(SUM(length(CAST(content_json AS BLOB))), 0) AS bytes
    FROM quick_notes WHERE user_id = ? AND state = 'active' AND (? IS NULL OR id != ?)`)
    .get(userId, excludeId, excludeId);
  if (row.count + additionalCount > QUICK_NOTE_MAX_ACTIVE || row.bytes + additionalBytes > QUICK_NOTE_MAX_ACTIVE_BYTES) {
    throw Object.assign(new Error('Quick Notes storage limit reached.'), { status: 413 });
  }
}

export function listQuickNotes(userId: any, { cursor = null, limit = 50 }: any = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw invalid('Quick Notes limit is invalid.');
  if (cursor !== null && (typeof cursor !== 'string' || cursor.length > 512)) throw invalid('Quick Notes cursor is invalid.');
  return db.transaction(() => {
    const count = db.query("SELECT COUNT(*) AS count FROM quick_notes WHERE user_id = ? AND state = 'active'").get(userId).count;
    let boundary = null;
    if (cursor !== null) {
      try {
        const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
        if (typeof parsed.createdAt !== 'string' || parsed.createdAt.length > 64 || typeof parsed.id !== 'string' || parsed.id.length > 128) throw new Error('invalid');
        boundary = parsed;
      } catch { throw invalid('Quick Notes cursor is invalid.'); }
    }
    const rows = boundary
      ? db.query(`SELECT id, content_json, revision, created_at, updated_at FROM quick_notes
          WHERE user_id = ? AND state = 'active' AND (created_at > ? OR (created_at = ? AND id > ?))
          ORDER BY created_at, id LIMIT ?`).all(userId, boundary.createdAt, boundary.createdAt, boundary.id, limit + 1)
      : db.query(`SELECT id, content_json, revision, created_at, updated_at FROM quick_notes
          WHERE user_id = ? AND state = 'active' ORDER BY created_at, id LIMIT ?`).all(userId, limit + 1);
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map(rowShape),
      totalCount: count,
      nextCursor: hasMore && last ? Buffer.from(JSON.stringify({ createdAt: last.created_at, id: last.id })).toString('base64url') : null
    };
  })();
}

export function getQuickNote(userId: any, noteId: any) {
  const row = db.query("SELECT id, content_json, revision, created_at, updated_at FROM quick_notes WHERE id = ? AND user_id = ? AND state = 'active'").get(noteId, userId);
  if (!row) throw missing();
  return rowShape(row);
}

export function createQuickNote(userId: any, { createKey, contentType, content }: any) {
  if (contentType !== 'note') throw invalid('Quick Note content type is invalid.');
  if (typeof createKey !== 'string' || createKey.length < 8 || createKey.length > 128 || /\s/.test(createKey)) throw invalid('Quick Note create key is invalid.');
  const { encoded, bytes } = validateContent(content);
  const createHash = createHashFunction(JSON.stringify({ contentType, content }));
  return db.transaction(() => {
    const existing = db.query('SELECT * FROM quick_notes WHERE user_id = ? AND create_key = ?').get(userId, createKey);
    if (existing) {
      if (existing.create_hash !== createHash) throw conflict('Quick Note create key was already used for different content.');
      if (existing.state !== 'active') throw Object.assign(new Error('This Quick Note is no longer active.'), { status: 410 });
      return { item: rowShape(existing) };
    }
    if (db.query('SELECT COUNT(*) AS count FROM quick_notes WHERE user_id = ?').get(userId).count >= QUICK_NOTE_MAX_RETAINED) {
      throw Object.assign(new Error('Quick Notes retained-record limit reached.'), { status: 413 });
    }
    assertQuickNoteCapacity(userId, { additionalCount: 1, additionalBytes: bytes });
    const timestamp = now();
    const id = randomUUID();
    db.query(`INSERT INTO quick_notes(id, user_id, create_key, create_hash, content_json, revision, state, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, 'active', ?, ?)`).run(id, userId, createKey, createHash, encoded, timestamp, timestamp);
    return { item: getQuickNote(userId, id) };
  }).immediate();
}

function createHashFunction(value: any) { return createHash('sha256').update(value).digest('hex'); }

export function updateQuickNote(userId: any, noteId: any, expectedRevision: any, content: any) {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw invalid('Quick Note revision is invalid.');
  const { encoded, bytes } = validateContent(content);
  return db.transaction(() => {
    const current = db.query("SELECT * FROM quick_notes WHERE id = ? AND user_id = ? AND state = 'active'").get(noteId, userId);
    if (!current) throw missing();
    if (current.revision !== expectedRevision) throw conflict('Quick Note changed. Reload it before saving.');
    if (current.content_json === encoded) return { item: rowShape(current) };
    assertQuickNoteCapacity(userId, { additionalBytes: bytes - Buffer.byteLength(current.content_json, 'utf8') });
    const timestamp = now();
    db.query(`UPDATE quick_notes SET content_json = ?, revision = revision + 1, updated_at = ?
      WHERE id = ? AND user_id = ? AND state = 'active' AND revision = ?`).run(encoded, timestamp, noteId, userId, expectedRevision);
    return { item: getQuickNote(userId, noteId) };
  }).immediate();
}

export function deleteQuickNote(userId: any, noteId: any, expectedRevision: any) {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw invalid('Quick Note revision is invalid.');
  return db.transaction(() => {
    const current = db.query('SELECT revision, state FROM quick_notes WHERE id = ? AND user_id = ?').get(noteId, userId);
    if (!current) throw missing();
    if (current.state === 'deleted' && current.revision === expectedRevision + 1) return { ok: true, revision: current.revision };
    if (current.state !== 'active' || current.revision !== expectedRevision) throw conflict('Quick Note changed. Reload it before deleting.');
    const timestamp = now();
    db.query(`UPDATE quick_notes SET state = 'deleted', content_json = NULL, revision = revision + 1, updated_at = ?
      WHERE id = ? AND user_id = ? AND state = 'active' AND revision = ?`).run(timestamp, noteId, userId, expectedRevision);
    return { ok: true, revision: expectedRevision + 1 };
  }).immediate();
}

export function getQuickNoteForTransfer(userId: any, noteId: any) {
  const row = db.query("SELECT id, user_id AS userId, content_json, revision, state FROM quick_notes WHERE id = ? AND user_id = ? AND state = 'active'").get(noteId, userId);
  return row ? { ...row, content: JSON.parse(row.content_json) } : null;
}

export function applyQuickNoteTransferEffect(userId: any, noteId: any, expectedRevision: any, desiredState: any, content?: any) {
  if (!['active', 'moved'].includes(desiredState) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw invalid('Quick Note transfer state is invalid.');
  const encoded: any = desiredState === 'active' ? validateContent(content).encoded : null;
  const current = db.query('SELECT id, user_id, content_json, revision, state, created_at, updated_at FROM quick_notes WHERE id = ? AND user_id = ?').get(noteId, userId);
  const expectedState = desiredState === 'active' ? 'moved' : 'active';
  if (!current || current.revision !== expectedRevision || current.state !== expectedState) throw conflict('Quick Note changed before transfer undo or redo.');
  if (desiredState === 'active') assertQuickNoteCapacity(userId, { additionalCount: 1, additionalBytes: Buffer.byteLength(encoded, 'utf8') });
  const timestamp = now();
  const changed = db.query(`UPDATE quick_notes SET state = ?, content_json = ?, revision = revision + 1, updated_at = ?
    WHERE id = ? AND user_id = ? AND state = ? AND revision = ?`)
    .run(desiredState, encoded, timestamp, noteId, userId, expectedState, expectedRevision);
  if (!changed.changes) throw conflict('Quick Note changed before transfer undo or redo.');
  return { ...current, state: desiredState, content_json: encoded, revision: expectedRevision + 1, updated_at: timestamp,
    content: desiredState === 'active' ? JSON.parse(encoded) : null };
}

export const markQuickNoteMoved = (userId: any, noteId: any, expectedRevision: any) => applyQuickNoteTransferEffect(userId, noteId, expectedRevision, 'moved');
