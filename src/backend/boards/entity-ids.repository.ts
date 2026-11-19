import { isReservedRouteId } from '../../shared/config/routes';
import { SQL_ID_BATCH_SIZE } from '../database/batch';

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const conflict = (message: any) => { throw Object.assign(new Error(message), { status: 409 }); };

// Called only by the explicit column conversion inside the operation transaction.
// The reserved ID remains a container ID after Undo; it is never reused.
export const promoteColumnIdentity = (db: any, ownerUserId: any, id: any) => {
  const result = db.query(`UPDATE entity_ids SET kind = 'board'
    WHERE id = ? AND owner_user_id = ? AND kind = 'item' AND retired_at IS NULL`).run(id, ownerUserId);
  if (result.changes !== 1) conflict('The column identity is not available for conversion.');
};

export const listRetiredBoardIds = (db: any, ownerUserId: any) => new Set<any>(db.query(
  "SELECT id FROM entity_ids WHERE owner_user_id = ? AND kind = 'board' AND retired_at IS NOT NULL"
).all(ownerUserId).map((row: any) => row.id));

const normalizeEntries = (entries: any) => {
  if (!Array.isArray(entries)) conflict('Entity IDs are invalid.');
  const unique = new Map<any, any>();
  for (const entry of entries) {
    if (!entry || typeof entry.id !== 'string' || !ID_PATTERN.test(entry.id)
        || !['board', 'item'].includes(entry.kind)) conflict('Entity IDs are invalid.');
    if (isReservedRouteId(entry.id)) conflict('This ID is reserved for application navigation.');
    const previous = unique.get(entry.id);
    if (previous && previous !== entry.kind) conflict('An entity ID cannot be used for both a board and an item.');
    unique.set(entry.id, entry.kind);
  }
  return [...unique].map(([id, kind]) => ({ id, kind }));
};

const loadRows = (db: any, entries: any) => {
  const rows = new Map<any, any>();
  for (let start = 0; start < entries.length; start += SQL_ID_BATCH_SIZE) {
    const batch = entries.slice(start, start + SQL_ID_BATCH_SIZE);
    const placeholders = batch.map(() => '?').join(',');
    for (const row of db.query(`SELECT id, owner_user_id, kind, retired_at FROM entity_ids WHERE id IN (${placeholders})`)
      .all(...batch.map((entry: any) => entry.id))) rows.set(row.id, row);
  }
  return rows;
};

export const assertEntityIdsAvailable = (db: any, entries: any) => {
  const normalized = normalizeEntries(entries);
  if (!normalized.length) return;
  const rows = loadRows(db, normalized);
  if ([...rows.values()].some(row => row.retired_at)) conflict('An entity ID was permanently deleted.');
  if (rows.size) conflict('An entity ID is already reserved.');
};

export const assertEntityIdsNotRetired = (db: any, ownerUserId: any, entries: any) => {
  const normalized = normalizeEntries(entries);
  if (!normalized.length) return;
  const rows = loadRows(db, normalized);
  for (const entry of normalized) {
    const row = rows.get(entry.id);
    if (row?.owner_user_id === ownerUserId && row.kind === entry.kind && row.retired_at) {
      conflict('An entity ID was permanently deleted.');
    }
  }
};

export const assertEntityIdsNotRetiredById = (db: any, ownerUserId: any, ids: any) => {
  if (!Array.isArray(ids)) conflict('Entity IDs are invalid.');
  const unique = [...new Set<any>(ids.filter((id: any) => typeof id === 'string' && ID_PATTERN.test(id)))];
  for (let start = 0; start < unique.length; start += SQL_ID_BATCH_SIZE) {
    const batch = unique.slice(start, start + SQL_ID_BATCH_SIZE);
    const placeholders = batch.map(() => '?').join(',');
    const row = db.query(`SELECT id FROM entity_ids WHERE owner_user_id = ? AND retired_at IS NOT NULL AND id IN (${placeholders}) LIMIT 1`)
      .get(ownerUserId, ...batch);
    if (row) conflict('A permanently deleted entity cannot be restored.');
  }
};

export const assertEntityIdsOwned = (db: any, ownerUserId: any, entries: any) => {
  const normalized = normalizeEntries(entries);
  if (!normalized.length) return;
  const rows = loadRows(db, normalized);
  for (const entry of normalized) {
    const row = rows.get(entry.id);
    if (row?.retired_at && row.owner_user_id === ownerUserId && row.kind === entry.kind) {
      conflict('An entity ID was permanently deleted.');
    }
    if (!row || row.owner_user_id !== ownerUserId || row.kind !== entry.kind) {
      conflict('An entity ID is not reserved for this account.');
    }
  }
};

export const reserveEntityIds = (db: any, ownerUserId: any, entries: any) => {
  const normalized = normalizeEntries(entries);
  if (!normalized.length) return;
  db.transaction(() => {
    const rows = loadRows(db, normalized);
    for (const entry of normalized) {
      const row = rows.get(entry.id);
      if (row?.retired_at && row.owner_user_id === ownerUserId && row.kind === entry.kind) {
        conflict('An entity ID was permanently deleted.');
      }
      if (row && (row.owner_user_id !== ownerUserId || row.kind !== entry.kind)) {
        conflict('An entity ID is already reserved for another entity.');
      }
    }
    const missing = normalized.filter(entry => !rows.has(entry.id));
    for (let start = 0; start < missing.length; start += 300) {
      const batch = missing.slice(start, start + 300);
      const placeholders = batch.map(() => '(?,?,?)').join(',');
      db.query(`INSERT INTO entity_ids(id, owner_user_id, kind) VALUES ${placeholders}`)
        .run(...batch.flatMap(entry => [entry.id, ownerUserId, entry.kind]));
    }
  }).immediate();
};

export const retireEntityIds = (db: any, ownerUserId: any, entries: any, retiredAt = new Date().toISOString()) => {
  const normalized = normalizeEntries(entries);
  if (typeof retiredAt !== 'string' || !Number.isFinite(Date.parse(retiredAt))) conflict('The retirement time is invalid.');
  if (!normalized.length) return 0;
  return db.transaction(() => {
    const rows = loadRows(db, normalized);
    for (const entry of normalized) {
      const row = rows.get(entry.id);
      if (!row || row.owner_user_id !== ownerUserId || row.kind !== entry.kind) {
        conflict('An entity ID is not reserved for this account.');
      }
    }
    const update = db.query('UPDATE entity_ids SET retired_at = ? WHERE id = ? AND owner_user_id = ? AND kind = ? AND retired_at IS NULL');
    let changed = 0;
    for (const entry of normalized) changed += update.run(retiredAt, entry.id, ownerUserId, entry.kind).changes;
    return changed;
  }).immediate();
};
