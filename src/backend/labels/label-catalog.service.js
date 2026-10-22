import { createId } from '../../shared/id.js';
import { isItemAccentColor } from '../../shared/domain/itemColor.js';
import { db } from '../database/connection.js';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const missing = () => fail('Label was not found.', 404);
const LABEL_ID_PATTERN = /^lbl_[0-9A-Za-z_-]{1,128}$/;

const toLabel = row => ({
  id: row.id,
  name: row.name,
  color: row.color,
  creatorId: row.creator_user_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

const cleanName = value => {
  if (typeof value !== 'string') fail('Label name must be text.');
  const name = value.trim();
  if (!name || name.length > 30) fail('Label name must contain 1 to 30 characters.');
  return name;
};

const cleanColor = value => {
  if (!isItemAccentColor(value)) fail('Label color must be a six-digit hex color.');
  return value.toLowerCase();
};

const checkKeys = (value, allowed) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).some(key => !allowed.includes(key))) fail('Label data is invalid.');
};

const checkId = id => {
  if (typeof id !== 'string' || !LABEL_ID_PATTERN.test(id)) fail('Label ID is invalid.');
};

export const listLabels = userId => db.query(`
  SELECT id, creator_user_id, name, color, created_at, updated_at
  FROM label_catalog WHERE creator_user_id = ? AND deleted_at IS NULL
  ORDER BY updated_at DESC, id
`).all(userId).map(toLabel);

export const createLabel = (userId, input, reauthorize = () => true) => {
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

const getOwnedLabel = (userId, id) => {
  const row = db.query(`SELECT id, creator_user_id, name, color, created_at, updated_at
    FROM label_catalog WHERE id = ? AND creator_user_id = ? AND deleted_at IS NULL`).get(id, userId);
  return row ? toLabel(row) : null;
};

export const updateLabel = (userId, id, input, reauthorize = () => true) => {
  checkId(id);
  checkKeys(input, ['name', 'color']);
  const hasName = Object.hasOwn(input, 'name');
  const hasColor = Object.hasOwn(input, 'color');
  if (!hasName && !hasColor) fail('At least one label field is required.');
  const name = hasName ? cleanName(input.name) : undefined;
  const color = hasColor ? cleanColor(input.color) : undefined;
  return db.transaction(() => {
    if (!reauthorize()) fail('Unauthorized', 401);
    const current = getOwnedLabel(userId, id);
    if (!current) missing();
    const nextName = name ?? current.name;
    const nextColor = color ?? current.color;
    const timestamp = new Date().toISOString();
    db.query(`UPDATE label_catalog SET name = ?, color = ?, updated_at = ?
      WHERE id = ? AND creator_user_id = ? AND deleted_at IS NULL`).run(nextName, nextColor, timestamp, id, userId);
    return { label: getOwnedLabel(userId, id) };
  }).immediate();
};

export const deleteLabel = (userId, id, reauthorize = () => true) => {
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
