import { randomUUID } from 'node:crypto';
import { collectAttachmentReferences } from '../../shared/domain/attachmentReferences';
import { ownerStorageKey } from './file-storage';
import { SQL_ID_BATCH_SIZE } from '../database/batch';

const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const safeBlobName = (value: any) => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value);

const parseJson = (value: any) => {
  if (typeof value !== 'string') return { ok: false, value: null };
  try { return { ok: true, value: JSON.parse(value) }; }
  catch { return { ok: false, value: null }; }
};
const isSavedDocument = (value: any) => isObject(value) || Array.isArray(value);

// History stores board-item arrays and also embeds trash snapshots as JSON
// strings. Scan both shapes. If a saved JSON document is malformed, callers
// must retain every candidate because its references cannot be known safely.
const collectSavedAttachmentIds = (value: any, candidates: any = null) => {
  const ids = new Set<any>();
  const seen = new Set<any>();
  let malformed = false;
  const collect = (id: string) => {
    if (!candidates || candidates.has(id)) ids.add(id);
  };
  const visit = (current: any) => {
    if (malformed || current === null || typeof current !== 'object' || seen.has(current)) return;
    seen.add(current);
    if (Array.isArray(current)) {
      for (const reference of collectAttachmentReferences(current)) {
        collect(reference.attachmentId);
      }
      for (const entry of current) visit(entry);
      return;
    }
    if (current.type === 'file' && typeof current.data?.attachmentId === 'string') {
      collect(current.data.attachmentId);
    }
    visitChildren(current);
  };
  const visitChildren = (current: object) => {
    for (const [key, child] of Object.entries<any>(current)) {
      if (key.endsWith('_json') && typeof child === 'string') {
        const parsed = parseJson(child);
        if (!parsed.ok || !isSavedDocument(parsed.value)) {
          malformed = true;
          return;
        }
        visit(parsed.value);
      } else {
        visit(child);
      }
    }
  };
  visit(value);
  return { ids, malformed };
};

// Read file IDs from a history JSON document before its row is expired. If
// parsing fails, callers must skip cleanup for the owning account because the
// document may contain references that cannot be identified safely.
export const collectAttachmentIdsFromSavedJson = (raw: any) => {
  const parsed = parseJson(raw);
  if (!parsed.ok || !isSavedDocument(parsed.value)) return { ids: new Set<any>(), malformed: true };
  return collectSavedAttachmentIds(parsed.value);
};

/**
 * Queue and remove claimed attachment metadata that no live or recoverable
 * owner data can reference. The caller must run this inside an immediate
 * transaction after removing the tombstones or history in the cleanup scope.
 * Physical blob removal is asynchronous and handled by file-storage.js.
 */
export const queueUnreferencedTrashAttachments = (db: import('bun:sqlite').Database, ownerId: string, candidateIds: Iterable<string>): {removedIds: string[], queuedCount: number} => {
  if (typeof ownerId !== 'string' || !ownerId || typeof candidateIds === 'string'
      || !candidateIds || typeof candidateIds[Symbol.iterator] !== 'function') {
    throw new TypeError('Attachment cleanup input is invalid.');
  }
  const ids = [...new Set<any>([...candidateIds].filter(id => typeof id === 'string' && id.length > 0))];
  if (!ids.length) return { removedIds: [], queuedCount: 0 };

  const candidates = new Map<any, any>();
  for (let start = 0; start < ids.length; start += SQL_ID_BATCH_SIZE) {
    const batch = ids.slice(start, start + SQL_ID_BATCH_SIZE);
    const placeholders = batch.map(() => '?').join(',');
    for (const row of db.query(`SELECT id, blob_key FROM attachments
      WHERE owner_user_id = ? AND claimed_at IS NOT NULL AND id IN (${placeholders})`)
      .all(ownerId, ...batch)) candidates.set(row.id, row.blob_key);
  }
  if (!candidates.size) return { removedIds: [], queuedCount: 0 };

  const referenced = new Set<any>();
  const candidateIdsOwned = [...candidates.keys()];
  for (let start = 0; start < candidateIdsOwned.length; start += SQL_ID_BATCH_SIZE) {
    const batch = candidateIdsOwned.slice(start, start + SQL_ID_BATCH_SIZE);
    const placeholders = batch.map(() => '?').join(',');
    for (const row of db.query(`SELECT DISTINCT r.attachment_id AS id
      FROM attachment_refs r JOIN boards_v2 b ON b.id = r.board_id
      WHERE b.owner_user_id = ? AND r.attachment_id IN (${placeholders})`)
      .all(ownerId, ...batch)) referenced.add(row.id);
  }

  const inspectJsonRows = (rows: any, columns: any) => {
    for (const row of rows) {
      for (const column of columns) {
        const raw = row[column];
        if (raw === null && column === 'inverse_json') continue;
        if (raw === null && column === 'payload_json' && row.trash_state !== 'active') continue;
        const parsed = parseJson(raw);
        if (!parsed.ok || !isSavedDocument(parsed.value)) return true;
        const result = collectSavedAttachmentIds(parsed.value, candidates);
        if (result.malformed) return true;
        for (const id of result.ids) referenced.add(id);
      }
    }
    return false;
  };

  const tombstones = db.query(`SELECT t.payload_json, t.trash_state FROM item_tombstones t
    JOIN boards_v2 b ON b.id = t.board_id WHERE b.owner_user_id = ?`).all(ownerId);
  // An active tombstone without payload is unknown recoverable content.
  if (tombstones.some(row => row.payload_json === null && row.trash_state === 'active')
      || inspectJsonRows(tombstones, ['payload_json'])) {
    return { removedIds: [], queuedCount: 0 };
  }

  // Mutation records can be rooted by an owner or shared actor. Joining on the
  // root board owner includes both. Keep expired-but-present rows too: retries
  // can still replay them until cleanup moves them to expiry markers.
  const history = db.query(`SELECT m.result_json, m.inverse_json FROM mutation_dedup m
    JOIN boards_v2 b ON b.id = m.board_id
    WHERE b.owner_user_id = ?`).all(ownerId);
  if (inspectJsonRows(history, ['result_json', 'inverse_json'])) {
    return { removedIds: [], queuedCount: 0 };
  }

  const removable = candidateIdsOwned.filter(id => !referenced.has(id));
  const removedIds: any[] = [];
  const ownerKey = ownerStorageKey(ownerId);
  for (const id of removable) {
    const blobKey = candidates.get(id);
    if (!safeBlobName(blobKey)) continue;
    const deleted = db.query(`DELETE FROM attachments WHERE id = ? AND owner_user_id = ?
      AND claimed_at IS NOT NULL AND blob_key = ?
      AND NOT EXISTS (SELECT 1 FROM attachment_refs WHERE attachment_id = attachments.id)`)
      .run(id, ownerId, blobKey);
    if (deleted.changes > 0) {
      db.query(`INSERT INTO attachment_cleanup_queue(cleanup_id, owner_key, blob_key, queued_at)
        VALUES (?, ?, ?, ?)`).run(randomUUID(), ownerKey, blobKey, Date.now());
      removedIds.push(id);
    }
  }
  return { removedIds, queuedCount: removedIds.length };
};
