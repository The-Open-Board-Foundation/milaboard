import { createId } from '../../shared/id';
import { isItemAccentColor } from '../../shared/domain/itemColor';
import { collectItemLabelIds, isValidLabelId } from '../../shared/domain/itemLabels';
import { db } from '../database/connection';

const fail = (message: any, status = 400) => { throw Object.assign(new Error(message), { status }); };
const missing = () => fail('Label was not found.', 404);

const toLabel = (row: any) => ({
  id: row.id,
  name: row.name,
  color: row.color,
  creatorId: row.creator_user_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  readOnly: false
});

const toReferencedLabel = (row: any, userId: any) => row.creator_user_id === userId
  ? toLabel(row)
  : { id: row.id, name: row.name, color: row.color, readOnly: true };

const cleanName = (value: any) => {
  if (typeof value !== 'string') fail('Label name must be text.');
  const name = value.trim();
  if (!name || name.length > 30) fail('Label name must contain 1 to 30 characters.');
  return name;
};

const cleanColor = (value: any) => {
  if (!isItemAccentColor(value)) fail('Label color must be a six-digit hex color.');
  return value.toLowerCase();
};

const checkKeys = (value: any, allowed: any) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).some(key => !allowed.includes(key))) fail('Label data is invalid.');
};

const checkId = (id: any) => {
  if (!isValidLabelId(id)) fail('Label ID is invalid.');
};

const parseItems = (rows: any) => rows.map((row: any) => {
  try { return { id: row.id, type: row.type, data: JSON.parse(row.data) }; }
  catch { return null; }
}).filter(Boolean);

const fetchLabelsByIds = (ids: string[], { activeOnly = true }: any = {}) => {
  const found: any[] = [];
  const uniqueIds = [...new Set<any>(ids)].filter(isValidLabelId);
  for (let start = 0; start < uniqueIds.length; start += 400) {
    const batch = uniqueIds.slice(start, start + 400);
    const where = [`id IN (${batch.map(() => '?').join(',')})`];
    const values = [...batch];
    if (activeOnly) where.push('deleted_at IS NULL');
    found.push(...db.query(`SELECT id, creator_user_id, name, color, created_at, updated_at
      FROM label_catalog WHERE ${where.join(' AND ')}`).all(...values));
  }
  return found;
};

export const listLabels = (userId: string, { boardId }: any = {}) => {
  const owned = db.query(`
  SELECT id, creator_user_id, name, color, created_at, updated_at
  FROM label_catalog WHERE creator_user_id = ? AND deleted_at IS NULL
  ORDER BY updated_at DESC, id
`).all(userId);
  if (!boardId) return owned.map(row => toLabel(row));

  const rows = db.query(`SELECT id, type, data FROM board_items_v2 WHERE board_id = ? ORDER BY position`).all(boardId);
  const referencedIds = collectItemLabelIds(parseItems(rows));
  const ownedIds = new Set<any>(owned.map(row => row.id));
  const referenced = fetchLabelsByIds([...referencedIds]).filter(row => !ownedIds.has(row.id));
  return [
    ...owned.map(row => toLabel(row)),
    ...referenced.map(row => toReferencedLabel(row, userId))
  ];
};

export const getReferencedLabelProjection = (items: any) => {
  const ids = [...collectItemLabelIds(items)];
  if (!ids.length) return [];
  const byId = new Map<any, any>(fetchLabelsByIds(ids).map(row => [row.id, row]));
  return ids.flatMap(id => {
    const label = byId.get(id);
    return label ? [{ id: label.id, name: label.name, color: label.color }] : [];
  });
};

export const createLabel = (userId: any, input: any, reauthorize = () => true) => {
  checkKeys(input, ['name', 'color']);
  if (!Object.hasOwn(input, 'name') || !Object.hasOwn(input, 'color')) fail('Label name and color are required.');
  const name = cleanName(input.name);
  const color = cleanColor(input.color);
  return db.transaction(() => {
    if (!reauthorize()) fail('Unauthorized', 401);
    let id;
    do { id = `lbl_${createId(24)}`; }
    while (db.query('SELECT 1 FROM label_catalog WHERE id = ?').get(id));
    const timestamp = new Date().toISOString();
    db.query(`INSERT INTO label_catalog (id, creator_user_id, name, color, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(id, userId, name, color, timestamp, timestamp);
    return { label: getOwnedLabel(userId, id) };
  }).immediate();
};

const getOwnedLabel = (userId: any, id: any) => {
  const row = db.query(`SELECT id, creator_user_id, name, color, created_at, updated_at
    FROM label_catalog WHERE id = ? AND creator_user_id = ? AND deleted_at IS NULL`).get(id, userId);
  return row ? toLabel(row) : null;
};

export const updateLabel = (userId: any, id: any, input: any, reauthorize = () => true) => {
  checkId(id);
  checkKeys(input, ['name', 'color']);
  const hasName = Object.hasOwn(input, 'name');
  const hasColor = Object.hasOwn(input, 'color');
  if (!hasName && !hasColor) fail('At least one label field is required.');
  const name = hasName ? cleanName(input.name) : undefined;
  const color = hasColor ? cleanColor(input.color) : undefined;
  return db.transaction(() => {
    if (!reauthorize()) fail('Unauthorized', 401);
    const current: any = getOwnedLabel(userId, id);
    if (!current) missing();
    const nextName = name ?? current.name;
    const nextColor = color ?? current.color;
    const timestamp = new Date().toISOString();
    db.query(`UPDATE label_catalog SET name = ?, color = ?, updated_at = ?
      WHERE id = ? AND creator_user_id = ? AND deleted_at IS NULL`).run(nextName, nextColor, timestamp, id, userId);
    return { label: getOwnedLabel(userId, id) };
  }).immediate();
};

export const deleteLabel = (userId: any, id: any, reauthorize = () => true) => {
  checkId(id);
  return db.transaction(() => {
    if (!reauthorize()) fail('Unauthorized', 401);
    if (!getOwnedLabel(userId, id)) missing();
    const timestamp = new Date().toISOString();
    db.query(`UPDATE label_catalog SET deleted_at = ?, updated_at = ?
      WHERE id = ? AND creator_user_id = ? AND deleted_at IS NULL`).run(timestamp, timestamp, id, userId);
    return { ok: true };
  }).immediate();
};
