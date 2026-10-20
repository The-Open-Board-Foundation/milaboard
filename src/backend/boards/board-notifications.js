import { randomUUID } from 'node:crypto';
import { getBoardTitle } from '../../shared/domain/containerContent.js';
import { db } from '../database/connection.js';
import { getBoardAccess } from './access.service.js';

const toDisplayName = (user, fallback = 'Member') => {
  const name = [user?.first_name, user?.last_name]
    .filter(part => typeof part === 'string' && part.trim())
    .map(part => part.trim())
    .join(' ');
  return name || fallback;
};

function recipientsForBoard(boardId, ownerId, actorId) {
  const ancestors = db.query(`WITH RECURSIVE parents(id, parent_board_id) AS (
      SELECT id, parent_board_id FROM boards_v2 WHERE id = ?
      UNION
      SELECT board.id, board.parent_board_id FROM boards_v2 board
        JOIN parents parent ON board.id = parent.parent_board_id
    ) SELECT id FROM parents`).all(boardId).map(row => row.id);
  if (!ancestors.length) return [];
  const placeholders = ancestors.map(() => '?').join(',');
  const candidates = new Set([ownerId, ...db.query(`SELECT DISTINCT user_id FROM board_members
    WHERE revoked_at IS NULL AND board_id IN (${placeholders})`).all(...ancestors).map(row => row.user_id)]);
  return [...candidates].filter(userId => {
    if (!userId || userId === actorId) return false;
    const access = getBoardAccess(userId, boardId);
    if (!access || access.trashed) return false;
    const preference = db.query(`SELECT enabled FROM user_board_notification_preferences
      WHERE user_id = ? AND board_id = ?`).get(userId, boardId);
    return !preference || preference.enabled === 1;
  });
}

function notificationPreferenceAccess(userId, boardId) {
  const access = getBoardAccess(userId, boardId);
  if (!access || access.trashed || access.containerMode !== 'board') return null;
  const board = db.query('SELECT kind, container_mode, trashed_at FROM boards_v2 WHERE id = ?').get(boardId);
  if (!board || board.kind !== 'board' || board.container_mode !== 'board' || board.trashed_at) return null;
  return access;
}

export function getBoardNotificationPreference(userId, boardId) {
  return db.transaction(() => {
    if (!notificationPreferenceAccess(userId, boardId)) return null;
    const row = db.query(`SELECT enabled FROM user_board_notification_preferences
      WHERE user_id = ? AND board_id = ?`).get(userId, boardId);
    return { enabled: row ? row.enabled === 1 : true };
  })();
}

export function setBoardNotificationPreference(userId, boardId, enabled, currentSession = () => true) {
  return db.transaction(() => {
    if (!currentSession() || !notificationPreferenceAccess(userId, boardId)) return null;
    db.query(`INSERT INTO user_board_notification_preferences(user_id, board_id, enabled)
      VALUES (?, ?, ?)
      ON CONFLICT(user_id, board_id) DO UPDATE SET
        enabled = excluded.enabled,
        updated_at = CURRENT_TIMESTAMP`).run(userId, boardId, enabled ? 1 : 0);
    return { enabled };
  }).immediate();
}

/** Store one latest-change alert for each current collaborator and board. */
export function recordBoardChangeNotifications(actorId, boardIds) {
  const changedAt = new Date().toISOString();
  const upsert = db.query(`INSERT INTO user_board_notifications(
      id, recipient_user_id, board_id, version, seen_version, actor_user_id, updated_at
    ) VALUES (?, ?, ?, 1, 0, ?, ?)
    ON CONFLICT(recipient_user_id, board_id) DO UPDATE SET
      version = user_board_notifications.version + 1,
      actor_user_id = excluded.actor_user_id,
      updated_at = excluded.updated_at`);

  for (const boardId of new Set(boardIds)) {
    const board = db.query(`SELECT id, owner_user_id, kind, container_mode, title, trashed_at
      FROM boards_v2 WHERE id = ?`).get(boardId);
    if (!board || board.kind !== 'board' || board.container_mode !== 'board' || board.trashed_at) continue;
    for (const recipientId of recipientsForBoard(board.id, board.owner_user_id, actorId)) {
      upsert.run(randomUUID(), recipientId, board.id, actorId, changedAt);
    }
  }
}

function visibleNotificationRows(userId) {
  const rows = db.query(`SELECT notification.id, notification.version, notification.seen_version,
      notification.board_id AS boardId, notification.actor_user_id AS actorId,
      notification.updated_at AS updatedAt, board.title AS boardTitle,
      board.kind, board.container_mode AS containerMode, board.trashed_at AS trashedAt,
      actor.first_name AS actorFirstName, actor.last_name AS actorLastName
    FROM user_board_notifications notification
    JOIN boards_v2 board ON board.id = notification.board_id
    LEFT JOIN users actor ON actor.id = notification.actor_user_id
    WHERE notification.recipient_user_id = ?
    ORDER BY notification.updated_at DESC, notification.id DESC`).all(userId);
  const visible = [];
  let unreadCount = 0;
  for (const row of rows) {
    if (row.kind !== 'board' || row.containerMode !== 'board' || row.trashedAt) continue;
    const access = getBoardAccess(userId, row.boardId);
    if (!access || access.trashed) continue;
    const unread = row.seen_version < row.version;
    if (unread) unreadCount += 1;
    visible.push({
      id: row.id,
      version: row.version,
      boardId: row.boardId,
      boardTitle: getBoardTitle(row.boardTitle),
      shared: access.role !== 'owner',
      actor: {
        userId: row.actorId || '',
        displayName: toDisplayName({ first_name: row.actorFirstName, last_name: row.actorLastName })
      },
      updatedAt: row.updatedAt,
      unread
    });
  }
  return { visible, unreadCount };
}

export function listBoardNotifications(userId, offset = 0) {
  return db.transaction(() => {
    const { visible, unreadCount } = visibleNotificationRows(userId);
    const page = visible.slice(offset, offset + 100);
    return {
      items: page,
      unreadCount,
      hasMore: offset + page.length < visible.length,
      nextOffset: offset + page.length < visible.length ? offset + page.length : null
    };
  })();
}

export function markBoardNotificationsRead(userId, items) {
  return db.transaction(() => {
    const update = db.query(`UPDATE user_board_notifications
      SET seen_version = MAX(seen_version, ?)
      WHERE id = ? AND recipient_user_id = ? AND version >= ?`);
    for (const item of items) update.run(item.version, item.id, userId, item.version);
    return { ok: true };
  }).immediate();
}

