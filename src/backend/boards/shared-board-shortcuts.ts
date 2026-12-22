import { projectBoardSearchDocuments } from '../search/search.repository';
import { randomUUID } from 'node:crypto';
import { remoteBoardUrl, type SharedBoardShortcutData } from '../../shared/domain/sharedBoardShortcut';
import { db } from '../database/connection';
import { recordBoardShareNotification } from './board-notifications';

// Run inside the invite transaction. Publish the returned Home ID after commit.
export function placeSharedBoardShortcut(recipient: string, data: SharedBoardShortcutData & { label: string }) {
  const home = db.query("SELECT id FROM boards_v2 WHERE owner_user_id = ? AND kind = 'home'").get(recipient);
  if (!home) return null;
  const remoteUrl = remoteBoardUrl(data.remoteUrl, process.env.NODE_ENV !== 'production');
  if (data.remoteUrl ? !remoteUrl : !data.targetBoardId) return null;
  const matches = (entry: SharedBoardShortcutData) => Boolean(
    (data.targetBoardId && entry.targetBoardId === data.targetBoardId) || (remoteUrl && entry.remoteUrl === remoteUrl));
  const items = db.query('SELECT id, type, x, y, section, data FROM board_items_v2 WHERE board_id = ? ORDER BY position, id')
    .all(home.id).map(row => ({ ...row, data: JSON.parse(row.data) }));
  const duplicate = (item: { type: string; data: SharedBoardShortcutData }) =>
    (item.type === 'board' || item.type === 'shortcut') && matches(item.data);
  if (items.some(item => item.type === 'column' ? item.data.cards?.some(duplicate) : duplicate(item))) return null;
  const shortcut = { ...data, isSharedShortcut: true, remoteUrl: remoteUrl ?? undefined };
  const id = randomUUID();
  db.query("INSERT INTO entity_ids(id, owner_user_id, kind) VALUES (?, ?, 'item')").run(id, recipient);
  db.query(`INSERT INTO board_items_v2(id, board_id, type, x, y, section, data, position, revision)
    SELECT ?, ?, 'board', 0, 0, 'unsorted', ?, COALESCE(MAX(position), -1) + 1, 1
    FROM board_items_v2 WHERE board_id = ?`).run(id, home.id,
    JSON.stringify(shortcut), home.id);
  projectBoardSearchDocuments(db, home.id, [...items, { id, type: 'board', x: 0, y: 0, section: 'unsorted', data: shortcut }]);
  db.query('UPDATE boards_v2 SET revision = revision + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(home.id);
  return home.id;
}

export function deliverLocalBoardShare(recipient: string, boardId: string, actor: string) {
  if (!db.query("SELECT 1 FROM users WHERE id = ? AND account_type = 'local'").get(recipient)) return null;
  const board = db.query('SELECT title FROM boards_v2 WHERE id = ?').get(boardId);
  const sharedByName = recordBoardShareNotification(recipient, boardId, actor);
  return placeSharedBoardShortcut(recipient, { label: board.title, targetBoardId: boardId, sharedByName });
}
