import { db } from '../database/connection';
import { projectSyncedNoteData } from '../../shared/domain/syncedNote';

export function getSyncedNoteGroupForNote(noteId: any) {
  return db.query(`SELECT g.id, g.owner_user_id, g.item_type, g.shared_data, g.revision
    FROM synced_note_members m JOIN synced_note_groups g ON g.id = m.group_id
    WHERE m.note_id = ?`).get(noteId) || null;
}

export const MAX_SYNCED_NOTE_MEMBERS = 100;

export function listSyncedNoteMembers(groupId: any) {
  return db.query('SELECT note_id FROM synced_note_members WHERE group_id = ? ORDER BY note_id LIMIT ?')
    .all(groupId, MAX_SYNCED_NOTE_MEMBERS + 1).map(row => row.note_id);
}

export function createSyncedNoteGroup(groupId: any, ownerId: any, sharedData: any, itemType = 'note') {
  db.query(`INSERT INTO synced_note_groups(id, owner_user_id, item_type, shared_data, revision)
    VALUES(?, ?, ?, ?, 1)`).run(groupId, ownerId, itemType, JSON.stringify(sharedData));
}

export function addSyncedNoteMember(noteId: any, groupId: any) {
  db.query('INSERT INTO synced_note_members(note_id, group_id) VALUES(?, ?)').run(noteId, groupId);
}

export function updateSyncedNoteGroup(groupId: any, sharedData: any, revision: any, itemType?: any) {
  db.query(`UPDATE synced_note_groups SET item_type = COALESCE(?, item_type), shared_data = ?, revision = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?`).run(itemType ?? null, JSON.stringify(sharedData), revision, groupId);
}

export function getSyncedNoteGroup(groupId: any) {
  return db.query('SELECT id, owner_user_id, item_type, shared_data, revision FROM synced_note_groups WHERE id = ?').get(groupId) || null;
}

const object = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function projectSyncedNoteItems(items: any, database = db) {
  const ids: any[] = [];
  const collect = (item: any) => {
    if (item.type === 'note' || item.type === 'document') ids.push(item.id);
    if (item.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(collect);
  };
  (items || []).forEach(collect);
  const groups = new Map<any, any>();
  for (let start = 0; start < ids.length; start += 400) {
    const batch = ids.slice(start, start + 400);
    for (const row of database.query(`SELECT m.note_id, g.id, g.item_type, g.shared_data, g.revision
      FROM synced_note_members m JOIN synced_note_groups g ON g.id = m.group_id
      WHERE m.note_id IN (${batch.map(() => '?').join(',')})`).all(...batch)) groups.set(row.note_id, row);
  }
  const project = (item: any) => {
    const canProject = item.type === 'note' || item.type === 'document';
    const group = canProject ? groups.get(item.id) : null;
    const next = { ...item, data: object(item.data) ? { ...item.data } : {} };
    if (group && canProject) {
      const shared = JSON.parse(group.shared_data);
      const projected = projectSyncedNoteData(next.data, shared);
      if (!projected) throw new Error('Stored synced note data is invalid.');
      next.type = group.item_type;
      next.data = projected;
      next.data.syncedNote = { groupId: group.id, revision: group.revision };
    } else delete next.data.syncedNote;
    if (item.type === 'column' && Array.isArray(next.data.cards)) next.data.cards = next.data.cards.map(project);
    return next;
  };
  return (items || []).map(project);
}

export function stripSyncedNoteProjection(item: any) {
  if (!object(item)) return item;
  const next = { ...item, data: object(item.data) ? { ...item.data } : {} };
  delete next.data.syncedNote;

  if (item.type === 'column' && Array.isArray(next.data.cards)) next.data.cards = next.data.cards.map(stripSyncedNoteProjection);
  return next;
}

export function removeSyncedNoteMember(noteId: any, groupId: any) {
  db.query('DELETE FROM synced_note_members WHERE note_id = ? AND group_id = ?').run(noteId, groupId);
}
