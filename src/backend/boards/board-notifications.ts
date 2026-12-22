import { notificationsPath } from '../../shared/api/routes';
import { randomUUID } from 'node:crypto';
import { getBoardTitle } from '../../shared/domain/containerContent';
import { db } from '../database/connection';
import { getBoardAccess } from './access.service';
import { listTaskReminderNotifications } from './task-reminder-notifications';

const toDisplayName = (user: any, fallback = 'Member') => {
  const name = [user?.first_name, user?.last_name]
    .filter(part => typeof part === 'string' && part.trim())
    .map(part => part.trim())
    .join(' ');
  return name || fallback;
};

function recipientsForBoard(boardId: any, ownerId: any, actorId: any) {
  const ancestors = db.query(`WITH RECURSIVE parents(id, parent_board_id) AS (
      SELECT id, parent_board_id FROM boards_v2 WHERE id = ?
      UNION
      SELECT board.id, board.parent_board_id FROM boards_v2 board
        JOIN parents parent ON board.id = parent.parent_board_id
    ) SELECT id FROM parents`).all(boardId).map(row => row.id);
  if (!ancestors.length) return [];
  const placeholders = ancestors.map(() => '?').join(',');
  const candidates = new Set<any>([ownerId, ...db.query(`SELECT DISTINCT user_id FROM board_members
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

function notificationPreferenceAccess(userId: any, boardId: any) {
  const access = getBoardAccess(userId, boardId);
  if (!access || access.trashed || access.containerMode !== 'board') return null;
  const board = db.query('SELECT kind, container_mode, trashed_at FROM boards_v2 WHERE id = ?').get(boardId);
  if (!board || board.kind !== 'board' || board.container_mode !== 'board' || board.trashed_at) return null;
  return access;
}

export function getBoardNotificationPreference(userId: any, boardId: any) {
  return db.transaction(() => {
    if (!notificationPreferenceAccess(userId, boardId)) return null;
    const row = db.query(`SELECT enabled FROM user_board_notification_preferences
      WHERE user_id = ? AND board_id = ?`).get(userId, boardId);
    return { enabled: row ? row.enabled === 1 : true };
  })();
}

export function setBoardNotificationPreference(userId: any, boardId: any, enabled: any, currentSession = () => true) {
  return db.transaction(() => {
    if (!currentSession() || !notificationPreferenceAccess(userId, boardId)) return null;
    db.query(`INSERT INTO user_board_notification_preferences(user_id, board_id, enabled, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, board_id) DO UPDATE SET
        enabled = excluded.enabled,
        updated_at = excluded.updated_at`).run(userId, boardId, enabled ? 1 : 0, new Date().toISOString());
    return { enabled };
  }).immediate();
}

/** Store one latest-change alert for each current collaborator and board. */
export function recordBoardShareNotification(recipient: string, boardId: string, actor: string) {
  db.query(`INSERT INTO user_board_notifications(id, recipient_user_id, board_id, version, seen_version, actor_user_id, updated_at)
    VALUES (?, ?, ?, 1, 0, ?, ?) ON CONFLICT(recipient_user_id, board_id) DO NOTHING`)
    .run('share_' + randomUUID(), recipient, boardId, actor, new Date().toISOString());
  return toDisplayName(db.query('SELECT first_name, last_name FROM users WHERE id = ?').get(actor));
}

export function recordBoardChangeNotifications(actorId: any, boardIds: any) {
  const changedAt = new Date().toISOString();
  const upsert = db.query(`INSERT INTO user_board_notifications(
      id, recipient_user_id, board_id, version, seen_version, actor_user_id, updated_at
    ) VALUES (?, ?, ?, 1, 0, ?, ?)
    ON CONFLICT(recipient_user_id, board_id) DO UPDATE SET
      version = user_board_notifications.version + 1,
      actor_user_id = excluded.actor_user_id,
      updated_at = excluded.updated_at`);

  for (const boardId of new Set<any>(boardIds)) {
    const board = db.query(`SELECT id, owner_user_id, kind, container_mode, title, trashed_at
      FROM boards_v2 WHERE id = ?`).get(boardId);
    if (!board || board.kind !== 'board' || board.container_mode !== 'board' || board.trashed_at) continue;
    for (const recipientId of recipientsForBoard(board.id, board.owner_user_id, actorId)) {
      upsert.run(randomUUID(), recipientId, board.id, actorId, changedAt);
    }
  }
}

/** Store direct mention alerts only for new, validated mention occurrences. */
export function recordMentionNotifications(actorId: any, mutationId: any, occurrences: any) {
  const insert = db.query(`INSERT OR IGNORE INTO mention_notifications(
      id, recipient_user_id, board_id, actor_user_id, item_id, container_id,
      context_type, context_id, thread_id, task_id, context_path, mutation_id, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const timestamp = new Date().toISOString();
  for (const occurrence of occurrences) {
    const board = db.query(`SELECT id, owner_user_id, kind, container_mode, trashed_at
      FROM boards_v2 WHERE id = ?`).get(occurrence.boardId);
    if (!board || board.kind !== 'board' || board.container_mode !== 'board' || board.trashed_at
        || occurrence.userId === actorId) continue;
    const recipientAccess = getBoardAccess(occurrence.userId, board.id);
    if (!recipientAccess || recipientAccess.trashed) continue;
    insert.run(randomUUID(), occurrence.userId, board.id, actorId, occurrence.itemId,
      occurrence.containerId, occurrence.contextType, occurrence.contextId,
      occurrence.threadId, occurrence.taskId || null, occurrence.pathKey, mutationId, timestamp);
  }
}

/** Store one direct alert for each newly added assignee in a committed mutation. */
export function recordTaskAssignmentNotifications(actorId: any, mutationId: any, changes: any) {
  const insert = db.query(`INSERT OR IGNORE INTO task_assignment_notifications(
      id, recipient_user_id, board_id, item_id, task_id, actor_user_id, mutation_id, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const timestamp = new Date().toISOString();
  for (const change of changes) {
    const board = db.query(`SELECT id, owner_user_id, kind, container_mode, trashed_at
      FROM boards_v2 WHERE id = ?`).get(change.boardId);
    if (!board || board.kind !== 'board' || board.container_mode !== 'board' || board.trashed_at) continue;
    for (const recipientId of change.assigneeIds) {
      if (!recipientId || recipientId === actorId) continue;
      const access = getBoardAccess(recipientId, board.id);
      if (!access || access.ownerId !== board.owner_user_id || access.trashed) continue;
      insert.run(randomUUID(), recipientId, board.id, change.itemId, change.taskId,
        actorId, mutationId, timestamp);
    }
  }
}

/** Retarget surviving assignment alerts when their task moves between boards. Caller owns the transaction. */
export function retargetTaskAssignmentNotifications(moves: any) {
  const find = db.query(`SELECT id, recipient_user_id AS recipientId, mutation_id AS mutationId,
      updated_at AS updatedAt, read_at AS readAt
    FROM task_assignment_notifications
    WHERE board_id = ? AND item_id = ? AND task_id = ?
    ORDER BY updated_at, id`);
  const findTarget = db.query(`SELECT id, updated_at AS updatedAt, read_at AS readAt
    FROM task_assignment_notifications
    WHERE recipient_user_id = ? AND mutation_id = ? AND board_id = ? AND item_id = ? AND task_id = ?`);
  const move = db.query(`UPDATE task_assignment_notifications SET board_id = ? WHERE id = ?`);
  const merge = db.query(`UPDATE task_assignment_notifications
    SET updated_at = MIN(updated_at, ?),
        read_at = CASE WHEN read_at IS NULL OR ? IS NULL THEN NULL ELSE MIN(read_at, ?) END
    WHERE id = ?`);
  const remove = db.query('DELETE FROM task_assignment_notifications WHERE id = ?');
  const removeForTask = db.query(`DELETE FROM task_assignment_notifications
    WHERE board_id = ? AND item_id = ? AND task_id = ?`);

  for (const entry of moves) {
    if (!entry || entry.fromBoardId === entry.toBoardId) continue;
    const destination = db.query(`SELECT kind, container_mode AS containerMode, trashed_at AS trashedAt
      FROM boards_v2 WHERE id = ?`).get(entry.toBoardId);
    if (!destination || !['board', 'home'].includes(destination.kind) || destination.containerMode !== 'board') {
      removeForTask.run(entry.fromBoardId, entry.itemId, entry.taskId);
      continue;
    }
    for (const row of find.all(entry.fromBoardId, entry.itemId, entry.taskId)) {
      const target = findTarget.get(row.recipientId, row.mutationId, entry.toBoardId, entry.itemId, entry.taskId);
      if (target) {
        merge.run(row.updatedAt, row.readAt, row.readAt, target.id);
        remove.run(row.id);
      } else {
        move.run(entry.toBoardId, row.id);
      }
    }
  }
}

/** Retarget surviving mention alerts when their host item changes boards. Caller owns the transaction. */
function isMentionDestinationAvailable(boardId: any) {
  const destination = db.query(`SELECT kind, container_mode AS containerMode, trashed_at AS trashedAt
    FROM boards_v2 WHERE id = ?`).get(boardId);
  return destination && ['board', 'home'].includes(destination.kind)
    && destination.containerMode === 'board' && !destination.trashedAt;
}

function matchesMentionContext(target: any, type: any, id: any, threadId: any, taskId: any) {
  return target.contextType === type && target.contextId === id
    && target.threadId === threadId && target.taskId === taskId;
}

export function retargetMentionNotifications(moves: any) {
  const find = db.query(`SELECT id, recipient_user_id AS recipientId, mutation_id AS mutationId,
      context_path AS contextPath, updated_at AS updatedAt, read_at AS readAt
    FROM mention_notifications
    WHERE board_id = ? AND item_id = ? AND recipient_user_id = ?
      AND context_type = ? AND context_id = ? AND thread_id IS ? AND task_id IS ?
    ORDER BY updated_at, id`);
  const findTarget = db.query(`SELECT id, context_type AS contextType, context_id AS contextId,
      thread_id AS threadId, task_id AS taskId, updated_at AS updatedAt, read_at AS readAt
    FROM mention_notifications
    WHERE recipient_user_id = ? AND mutation_id = ? AND board_id = ? AND item_id = ? AND context_path = ?`);
  const move = db.query(`UPDATE mention_notifications SET board_id = ?, container_id = ? WHERE id = ?`);
  const merge = db.query(`UPDATE mention_notifications
    SET container_id = ?, updated_at = MIN(updated_at, ?),
        read_at = CASE WHEN read_at IS NULL OR ? IS NULL THEN NULL ELSE MIN(read_at, ?) END
    WHERE id = ?`);
  const remove = db.query('DELETE FROM mention_notifications WHERE id = ?');

  for (const entry of moves) {
    if (!entry || entry.fromBoardId === entry.toBoardId) continue;
    if (!isMentionDestinationAvailable(entry.toBoardId)) continue;
    const rows = find.all(entry.fromBoardId, entry.itemId, entry.userId, entry.contextType,
      entry.contextId, entry.threadId || null, entry.taskId || null);
    const access = getBoardAccess(entry.userId, entry.toBoardId);
    if (!access || access.trashed) continue;
    for (const row of rows) {
      const target = findTarget.get(row.recipientId, row.mutationId, entry.toBoardId, entry.itemId, row.contextPath);
      if (target) {
        if (!matchesMentionContext(target, entry.contextType, entry.contextId, entry.threadId || null, entry.taskId || null)) continue;
        merge.run(entry.containerId, row.updatedAt < target.updatedAt ? row.updatedAt : target.updatedAt,
          row.readAt, row.readAt, target.id);
        remove.run(row.id);
      } else {
        move.run(entry.toBoardId, entry.containerId, row.id);
      }
    }
  }
}

/** Retarget existing comment mention alerts when an attached thread changes host or task. */
export function retargetAttachedCommentMentionNotifications(moves: any) {
  const find = db.query(`SELECT id, recipient_user_id AS recipientId, mutation_id AS mutationId,
      context_path AS contextPath, updated_at AS updatedAt, read_at AS readAt
    FROM mention_notifications
    WHERE board_id = ? AND item_id = ?
      AND context_type = 'comment' AND context_id = ? AND thread_id = ? AND task_id IS ?
    ORDER BY updated_at, id`);
  const findTarget = db.query(`SELECT id, context_type AS contextType, context_id AS contextId,
      thread_id AS threadId, task_id AS taskId, updated_at AS updatedAt, read_at AS readAt
    FROM mention_notifications
    WHERE recipient_user_id = ? AND mutation_id = ? AND board_id = ? AND item_id = ? AND context_path = ?`);
  const move = db.query(`UPDATE mention_notifications
    SET board_id = ?, item_id = ?, container_id = ?, task_id = ? WHERE id = ?`);
  const merge = db.query(`UPDATE mention_notifications
    SET container_id = ?, updated_at = MIN(updated_at, ?),
        read_at = CASE WHEN read_at IS NULL OR ? IS NULL THEN NULL ELSE MIN(read_at, ?) END
    WHERE id = ?`);
  const remove = db.query('DELETE FROM mention_notifications WHERE id = ?');

  for (const entry of moves) {
    const rows = find.all(entry.fromBoardId, entry.fromItemId,
      entry.contextId, entry.threadId, entry.fromTaskId);
    if (!rows.length) continue;
    if (entry.deleted) {
      for (const row of rows) remove.run(row.id);
      continue;
    }
    if (!isMentionDestinationAvailable(entry.toBoardId)) {
      for (const row of rows) remove.run(row.id);
      continue;
    }
    for (const row of rows) {
      const access = getBoardAccess(row.recipientId, entry.toBoardId);
      if (!access || access.trashed) {
        remove.run(row.id);
        continue;
      }
      const target = findTarget.get(row.recipientId, row.mutationId, entry.toBoardId,
        entry.toItemId, row.contextPath);
      if (target) {
        if (target.id === row.id) {
          move.run(entry.toBoardId, entry.toItemId, entry.toContainerId, entry.toTaskId, row.id);
          continue;
        }
        if (!matchesMentionContext(target, 'comment', entry.contextId, entry.threadId, entry.toTaskId)) {
          remove.run(row.id);
          continue;
        }
        merge.run(entry.toContainerId, row.updatedAt < target.updatedAt ? row.updatedAt : target.updatedAt,
          row.readAt, row.readAt, target.id);
        remove.run(row.id);
      } else {
        move.run(entry.toBoardId, entry.toItemId, entry.toContainerId, entry.toTaskId, row.id);
      }
    }
  }
}

function visibleNotificationRows(userId: any) {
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
  const visible: any[] = [];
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
      ...(row.version === 1 && row.id.startsWith('share_') ? { boardShare: true } : {}),
      shared: access.role !== 'owner',
      actor: {
        userId: row.actorId || '',
        displayName: toDisplayName({ first_name: row.actorFirstName, last_name: row.actorLastName })
      },
      updatedAt: row.updatedAt,
      unread
    });
  }
  const shares = db.query(`SELECT id, board_id AS boardId, board_title AS boardTitle,
      remote_url AS remoteUrl, updated_at AS updatedAt, sender_name, read_at
    FROM remote_share_notifications WHERE recipient_user_id = ?`).all(userId);
  for (const { sender_name, read_at, ...share } of shares) {
    if (!read_at) unreadCount += 1;
    visible.push({ ...share, version: 1, shared: true, boardShare: true, unread: !read_at,
      actor: { userId: '', displayName: sender_name } });
  }
  return { visible, unreadCount };
}

export function listBoardNotifications(userId: any, offset = 0) {
  return db.transaction(() => {
    const { visible } = visibleNotificationRows(userId);
    const mentions = listMentionNotificationRows(userId);
    const assignments = listTaskAssignmentNotificationRows(userId);
    const all = [...visible, ...listTaskReminderNotifications(userId), ...mentions, ...assignments]
      .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt)
        || notificationIdentity(right).localeCompare(notificationIdentity(left)));
    const page = all.slice(offset, offset + 100);
    return {
      items: enrichNotifications(userId, page),
      unreadCount: all.reduce((count, item) => count + (item.unread ? 1 : 0), 0),
      hasMore: offset + page.length < all.length,
      nextOffset: offset + page.length < all.length ? offset + page.length : null
    };
  })();
}

const NOTIFICATION_PAGE_SIZE = 100;
const NOTIFICATION_SNAPSHOT_TTL_MS = 2 * 60 * 1000;
const NOTIFICATION_SNAPSHOT_LIMIT = 32;
const NOTIFICATION_SNAPSHOT_USER_LIMIT = 4;
const NOTIFICATION_SNAPSHOT_ITEM_LIMIT = 10_000;
const NOTIFICATION_REVALIDATE_ITEM_LIMIT = 1_000;
const NOTIFICATION_CURSOR_LIMIT = NOTIFICATION_SNAPSHOT_LIMIT * NOTIFICATION_SNAPSHOT_ITEM_LIMIT / NOTIFICATION_PAGE_SIZE;
// These snapshots are process-local. A server restart invalidates every cursor.

const notificationSnapshots: Map<string, { id: string, userId: string, expiresAt: number, identities: string[] }> = new Map<any, any>();
const notificationCursors = new Map<any, any>();

function notificationIdentity(item: any) {
  return `${item.type || 'board-change'}:${item.id}`;
}

function currentNotificationRows(userId: any) {
  const visible = visibleNotificationRows(userId).visible;
  const mentions = listMentionNotificationRows(userId);
  const assignments = listTaskAssignmentNotificationRows(userId);
  return [...visible, ...listTaskReminderNotifications(userId), ...mentions, ...assignments]
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt)
      || notificationIdentity(right).localeCompare(notificationIdentity(left)));
}

/** Return current accessible rows for a bounded set of loaded notification identities. */
export function revalidateBoardNotifications(userId: any, requestedItems: any) {
  if (requestedItems.length > NOTIFICATION_REVALIDATE_ITEM_LIMIT) {
    return { error: 'Too many notifications to refresh at once.', status: 400 };
  }
  return db.transaction(() => {
    const current = currentNotificationRows(userId);
    const byIdentity = new Map<any, any>(current.map(item => [notificationIdentity(item), item]));
    const loadedKeys = new Set<any>(requestedItems.map((item: any) => `${item.type}:${item.id}`));
    const firstPage = current.slice(0, NOTIFICATION_PAGE_SIZE);
    const newFirstPageItems = firstPage.filter(item => !loadedKeys.has(notificationIdentity(item)));
    return {
      items: enrichNotifications(userId, requestedItems.map((item: any) => byIdentity.get(`${item.type}:${item.id}`)).filter(Boolean)),
      unreadCount: current.reduce((count, item) => count + (item.unread ? 1 : 0), 0),
      firstPageKeys: firstPage.map(notificationIdentity),
      newFirstPageItems: enrichNotifications(userId, newFirstPageItems),
      newCount: newFirstPageItems.length
    };
  })();
}

function pruneNotificationSnapshots(now = Date.now()) {
  for (const [id, snapshot] of notificationSnapshots) {
    if (snapshot.expiresAt <= now) notificationSnapshots.delete(id);
  }
  for (const [token, cursor] of notificationCursors) {
    if (!notificationSnapshots.has(cursor.snapshotId)) notificationCursors.delete(token);
  }
  while (notificationSnapshots.size > NOTIFICATION_SNAPSHOT_LIMIT) {
    const oldestId = notificationSnapshots.keys().next().value;
    notificationSnapshots.delete(oldestId!);
  }
  for (const [token, cursor] of notificationCursors) {
    if (!notificationSnapshots.has(cursor.snapshotId)) notificationCursors.delete(token);
  }
}

function makeRoomForNotificationSnapshot(userId: any) {
  const userSnapshots = [...notificationSnapshots.entries()]
    .filter(([, snapshot]) => snapshot.userId === userId);
  while (userSnapshots.length >= NOTIFICATION_SNAPSHOT_USER_LIMIT) {
    const [oldestId] = userSnapshots.shift()!;
    notificationSnapshots.delete(oldestId);
  }
}

function makeNotificationCursor(snapshotId: any, offset: any) {
  const token = randomUUID();
  notificationCursors.set(token, { snapshotId, offset });
  while (notificationCursors.size > NOTIFICATION_CURSOR_LIMIT) {
    notificationCursors.delete(notificationCursors.keys().next().value);
  }
  return token;
}

/** Cursor pages keep a bounded ordering snapshot while resolving current rows on every request. */
export function listBoardNotificationsPage(userId: any, cursor: any = null) {
  return db.transaction(() => {
    const now = Date.now();
    pruneNotificationSnapshots(now);
    let snapshot;
    let offset = 0;
    if (cursor) {
      const cursorData = notificationCursors.get(cursor);
      snapshot = cursorData && notificationSnapshots.get(cursorData.snapshotId);
      if (!snapshot || snapshot.userId !== userId || snapshot.expiresAt <= now) {
        return { error: 'Notification cursor is invalid or expired.', status: 410 };
      }
      offset = cursorData.offset;
    }

    // Legacy offset pages and cursor pages both scan current history. The cursor
    // bounds retained snapshot memory, not database work per request.
    const current = currentNotificationRows(userId);
    const unreadCount = current.reduce((count, item) => count + (item.unread ? 1 : 0), 0);
    if (!cursor) {
      if (current.length > NOTIFICATION_SNAPSHOT_ITEM_LIMIT) {
        const items = current.slice(0, NOTIFICATION_PAGE_SIZE);
        const hasMore = items.length < current.length;
        return {
          items: enrichNotifications(userId, items),
          unreadCount,
          hasMore,
          nextOffset: hasMore ? items.length : null,
          paginationMode: 'offset',
          paginationWarning: 'This large inbox uses offset pages up to 1,000,000. New or updated alerts can shift later pages, and alerts beyond offset 1,000,000 cannot be reached.'
        };
      }
      makeRoomForNotificationSnapshot(userId);
      const id = randomUUID();
      snapshot = {
        id,
        userId,
        expiresAt: now + NOTIFICATION_SNAPSHOT_TTL_MS,
        identities: current.map(notificationIdentity)
      };
      notificationSnapshots.set(id, snapshot);
      pruneNotificationSnapshots(now);
    }
    const byIdentity = new Map<any, any>(current.map(item => [notificationIdentity(item), item]));
    const page: any[] = [];
    let index = offset;
    while (index < snapshot.identities.length && page.length < NOTIFICATION_PAGE_SIZE) {
      const item = byIdentity.get(snapshot.identities[index++]);
      if (item) page.push(item);
    }
    const hasMore = index < snapshot.identities.length;
    return {
      items: enrichNotifications(userId, page),
      unreadCount,
      hasMore,
      nextCursor: hasMore ? makeNotificationCursor(snapshot.id, index) : null
    };
  })();
}

function listTaskAssignmentNotificationRows(userId: any) {
  const rows = db.query(`SELECT notification.id, notification.board_id AS boardId,
      notification.item_id AS itemId, notification.task_id AS taskId,
      notification.actor_user_id AS actorId, notification.updated_at AS updatedAt,
      notification.read_at AS readAt, board.title AS boardTitle,
      board.kind, board.container_mode AS containerMode, board.trashed_at AS trashedAt,
      actor.first_name AS actorFirstName, actor.last_name AS actorLastName
    FROM task_assignment_notifications notification
    JOIN boards_v2 board ON board.id = notification.board_id
    LEFT JOIN users actor ON actor.id = notification.actor_user_id
    WHERE notification.recipient_user_id = ?
    ORDER BY notification.updated_at DESC, notification.id DESC`).all(userId);
  return rows.filter(row => row.kind === 'board' && row.containerMode === 'board' && !row.trashedAt
    && getBoardAccess(userId, row.boardId) && !getBoardAccess(userId, row.boardId)!.trashed)
    .map(row => ({
      id: row.id, version: 1, type: 'task-assignment', boardId: row.boardId,
      itemId: row.itemId, taskId: row.taskId,
      actor: { userId: row.actorId || '', displayName: toDisplayName({ first_name: row.actorFirstName, last_name: row.actorLastName }) },
      boardTitle: getBoardTitle(row.boardTitle), shared: getBoardAccess(userId, row.boardId)!.role !== 'owner',
      updatedAt: row.updatedAt, unread: row.readAt === null
    }));
}

function listMentionNotificationRows(userId: any) {
  const rows = db.query(`SELECT notification.id, notification.board_id AS boardId,
      notification.item_id AS itemId, notification.container_id AS containerId,
      notification.context_type AS contextType, notification.context_id AS contextId,
      notification.thread_id AS threadId, notification.task_id AS taskId,
      notification.actor_user_id AS actorId, notification.updated_at AS updatedAt,
      notification.read_at AS readAt, board.title AS boardTitle,
      board.kind, board.container_mode AS containerMode, board.trashed_at AS trashedAt,
      actor.first_name AS actorFirstName, actor.last_name AS actorLastName
    FROM mention_notifications notification
    JOIN boards_v2 board ON board.id = notification.board_id
    LEFT JOIN users actor ON actor.id = notification.actor_user_id
    WHERE notification.recipient_user_id = ?
    ORDER BY notification.updated_at DESC, notification.id DESC`).all(userId);
  return rows.filter(row => ['board', 'home'].includes(row.kind) && row.containerMode === 'board' && !row.trashedAt
    && getBoardAccess(userId, row.boardId) && !getBoardAccess(userId, row.boardId)!.trashed)
    .map(row => ({
      id: row.id, version: 1, type: 'mention', boardId: row.boardId, itemId: row.itemId,
      containerId: row.containerId, contextType: row.contextType, contextId: row.contextId,
      threadId: row.threadId, ...(row.taskId ? { taskId: row.taskId } : {}),
      actor: { userId: row.actorId || '', displayName: toDisplayName({ first_name: row.actorFirstName, last_name: row.actorLastName }) },
      boardTitle: getBoardTitle(row.boardTitle), shared: getBoardAccess(userId, row.boardId)!.role !== 'owner',
      updatedAt: row.updatedAt, unread: row.readAt === null
    }));
}

export function markBoardNotificationsRead(userId: any, items: any) {
  return db.transaction(() => {
    const update = db.query(`UPDATE user_board_notifications
      SET seen_version = MAX(seen_version, ?)
      WHERE id = ? AND recipient_user_id = ? AND version >= ?`);
    const updateRemote = db.query(`UPDATE remote_share_notifications SET read_at = COALESCE(read_at, ?)
      WHERE id = ? AND recipient_user_id = ?`);
    const updateTaskReminder = db.query(`UPDATE task_reminder_notifications
      SET read_at = COALESCE(read_at, ?), updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND recipient_user_id = ? AND state = 'delivered'`);
    const updateMention = db.query(`UPDATE mention_notifications SET read_at = COALESCE(read_at, ?)
      WHERE id = ? AND recipient_user_id = ?`);
    const updateTaskAssignment = db.query(`UPDATE task_assignment_notifications SET read_at = COALESCE(read_at, ?)
      WHERE id = ? AND recipient_user_id = ?`);
    const now = new Date().toISOString();
    for (const item of items) {
      if (item.type === 'task-reminder') updateTaskReminder.run(now, item.id, userId);
      else if (item.type === 'mention') updateMention.run(now, item.id, userId);
      else if (item.type === 'task-assignment') updateTaskAssignment.run(now, item.id, userId);
      else if (item.id.startsWith('remote_') && item.version === 1) updateRemote.run(now, item.id, userId);
      else update.run(item.version, item.id, userId, item.version);
    }
    return { ok: true };
  }).immediate();
}


export function markNotificationScopeRead(userId: string, scope: { all?: boolean; boardId?: string; remoteUrl?: string }) {
  return db.transaction(() => {
    const unread = currentNotificationRows(userId).filter(item => item.unread && (
      scope.all || (item.remoteUrl ? item.remoteUrl === scope.remoteUrl : item.boardId === scope.boardId)
    ));
    return markBoardNotificationsRead(userId, unread);
  }).immediate();
}

export function notificationPhotoActor(userId: string, id: string, type: string) {
  const table = type === 'mention' ? 'mention_notifications'
    : type === 'task-assignment' ? 'task_assignment_notifications' : 'user_board_notifications';
  const row = db.query(`SELECT actor_user_id, board_id FROM ${table} WHERE recipient_user_id = ? AND id = ?`).get(userId, id);
  if (!row?.actor_user_id) return null;
  const access = getBoardAccess(userId, row.board_id);
  return access && !access.trashed ? row.actor_user_id : null;
}

function enrichNotifications(userId: string, items: any[]) {
  const board = db.query(`SELECT json_extract(data, '$.icon') AS icon, json_extract(data, '$.color') AS color,
    json_extract(data, '$.secondaryColor') AS secondaryColor
    FROM (
      SELECT data FROM board_items_v2 WHERE id = ?1 AND type = 'board' AND json_valid(data)
      UNION ALL
      SELECT json_extract(card.value, '$.data')
      FROM boards_v2 b JOIN board_items_v2 i ON i.board_id = b.parent_board_id,
        json_each(i.data, '$.cards') card
      WHERE b.id = ?1 AND i.type = 'column' AND json_valid(i.data)
        AND card.value ->> '$.type' = 'board' AND card.value ->> '$.id' = ?1
      UNION ALL
      SELECT i.data FROM boards_v2 parent JOIN board_items_v2 i ON i.board_id = parent.id
      WHERE parent.owner_user_id = ?2 AND parent.trashed_at IS NULL AND i.type = 'board'
        AND json_valid(i.data) AND i.data ->> '$.targetBoardId' = ?1 AND i.data ->> '$.remoteUrl' IS NULL
    ) LIMIT 1`);
  const photo = db.query('SELECT revision FROM user_profile_photos WHERE user_id = ? AND content IS NOT NULL');
  for (const item of items) {
    if (item.remoteUrl) continue;
    const style = board.get(item.boardId, userId);
    if (typeof style?.icon === 'string') item.boardIcon = style.icon;
    if (typeof style?.color === 'string') item.boardColor = style.color;
    if (typeof style?.secondaryColor === 'string') item.boardSecondaryColor = style.secondaryColor;
    const avatar = item.actor?.userId && photo.get(item.actor.userId);
    if (avatar) {
      const query = new URLSearchParams({ avatar: item.id, type: item.type || 'board-change', revision: String(avatar.revision) });
      item.actor.avatarUrl = `${notificationsPath}?${query}`;
    }
  }
  return items;
}
