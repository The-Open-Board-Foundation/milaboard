import { projectBoardSearchDocuments } from '../search/search.repository';
import { randomUUID } from 'node:crypto';
import { remoteBoardUrl, type SharedBoardShortcutData } from '../../shared/domain/sharedBoardShortcut';
import { db } from '../database/connection';
import { recordBoardShareNotification } from './board-notifications';

function boardAddress(value: string) {
  const url = new URL(value);
  url.searchParams.delete('p');
  return url.href;
}

// Run inside the invite transaction. Publish the returned Home ID after commit.
export function placeSharedBoardShortcut(recipient: string, data: SharedBoardShortcutData & { label: string }) {
  const home = db.query("SELECT id FROM boards_v2 WHERE owner_user_id = ? AND kind = 'home'").get(recipient);
  if (!home) return null;
  const remoteUrl = remoteBoardUrl(data.remoteUrl, process.env.NODE_ENV !== 'production');
  if (data.remoteUrl ? !remoteUrl : !data.targetBoardId) return null;
  const address = remoteUrl && boardAddress(remoteUrl);
  const matches = (entry: SharedBoardShortcutData) => {
    if (!address) return entry.targetBoardId === data.targetBoardId;
    const existing = remoteBoardUrl(entry.remoteUrl, process.env.NODE_ENV !== 'production');
    return existing && boardAddress(existing) === address;
  };
  const items = db.query('SELECT id, type, x, y, section, data FROM board_items_v2 WHERE board_id = ? ORDER BY position, id')
    .all(home.id).map(row => ({ ...row, data: JSON.parse(row.data) }));
  const duplicate = (item: { type: string; data: SharedBoardShortcutData }) =>
    (item.type === 'board' || item.type === 'shortcut') && matches(item.data);
  for (const item of items) {
    const match = item.type === 'column' ? item.data.cards?.find(duplicate) : duplicate(item) && item;
    if (!match) continue;
    if (!remoteUrl || match.data.remoteUrl === remoteUrl) return null;
    // A repeat invitation revokes the previous token. Keep the card in place.
    Object.assign(match.data, data, { remoteUrl });
    db.query(`UPDATE board_items_v2 SET data = ?, revision = revision + 1, updated_at = CURRENT_TIMESTAMP
      WHERE board_id = ? AND id = ?`).run(JSON.stringify(item.data), home.id, item.id);
    return updateHome(home.id, items);
  }
  const shortcut = { ...data, isSharedShortcut: true, remoteUrl: remoteUrl ?? undefined };
  const id = randomUUID();
  db.query("INSERT INTO entity_ids(id, owner_user_id, kind) VALUES (?, ?, 'item')").run(id, recipient);
  db.query(`INSERT INTO board_items_v2(id, board_id, type, x, y, section, data, position, revision)
    SELECT ?, ?, 'board', 0, 0, 'unsorted', ?, COALESCE(MAX(position), -1) + 1, 1
    FROM board_items_v2 WHERE board_id = ?`).run(id, home.id,
    JSON.stringify(shortcut), home.id);
  return updateHome(home.id, [...items, { id, type: 'board', x: 0, y: 0, section: 'unsorted', data: shortcut }]);
}

function updateHome(homeId: string, items: Parameters<typeof projectBoardSearchDocuments>[2]) {
  projectBoardSearchDocuments(db, homeId, items);
  db.query('UPDATE boards_v2 SET revision = revision + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(homeId);
  return homeId;
}

export function deliverLocalBoardShare(recipient: string, boardId: string, actor: string) {
  if (!db.query("SELECT 1 FROM users WHERE id = ? AND account_type = 'local'").get(recipient)) return null;
  const board = db.query('SELECT title FROM boards_v2 WHERE id = ?').get(boardId);
  const sharedByName = recordBoardShareNotification(recipient, boardId, actor);
  return placeSharedBoardShortcut(recipient, { label: board.title, targetBoardId: boardId, sharedByName });
}
