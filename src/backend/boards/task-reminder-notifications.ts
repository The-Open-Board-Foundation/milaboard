import { createLogger, formatError } from '../utils/logger';
import { randomUUID } from 'node:crypto';
import { MAX_CLONE_SUBTREE_DEPTH } from '../../shared/domain/limits';
import { getBoardTitle } from '../../shared/domain/containerContent';
import { getTodoTaskText } from '../../shared/domain/todoContent';
import { isValidTaskDue } from '../../shared/domain/taskDueDate';
import { db } from '../database/connection';
import { getBoardAccess } from './access.service';

const logger = createLogger('task-reminders');

const DELIVERY_INTERVAL_MS = 15_000;
const DELIVERY_BATCH_SIZE = 100;
const textLimit = (value: any, limit: any) => typeof value === 'string' ? value.slice(0, limit) : '';
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

function visitItems(items: any, visit: any) {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    if (!isObject(item)) continue;
    visit(item);
    if (item.type === 'column') visitItems(item.data?.cards, visit);
  }
}

function boardItems(boardId: any) {
  const rows = db.query('SELECT id, type, data FROM board_items_v2 WHERE board_id = ? ORDER BY position').all(boardId);
  const items: any[] = [];
  for (const row of rows) {
    let data;
    try { data = JSON.parse(row.data); } catch { continue; }
    items.push({ id: row.id, type: row.type, data });
  }
  return items;
}

function activeBoard(boardId: any) {
  const board = db.query(`SELECT id, owner_user_id, title, kind, container_mode, trashed_at
    FROM boards_v2 WHERE id = ?`).get(boardId);
  if (!board || !['board', 'home'].includes(board.kind) || board.container_mode !== 'board' || board.trashed_at) return null;
  const access = getBoardAccess(board.owner_user_id, board.id);
  if (!access || access.trashed) return null;
  return board;
}

function reminderRows(board: any, items: any) {
  const result: any[] = [];
  visitItems(items, (item: any) => {
    if (item.type !== 'todo' || !Array.isArray(item.data?.tasks)) return;
    const listTitle = textLimit(item.data.title, 200);
    for (const task of item.data.tasks) {
      if (!isObject(task) || task.completed === true || !isValidTaskDue(task.due)) continue;
      const reminder = task.due.reminder;
      if (!reminder || reminder.type === 'none' || typeof reminder.at !== 'string') continue;
      const fireTime = Date.parse(reminder.at);
      if (!Number.isFinite(fireTime) || new Date(fireTime).toISOString() !== reminder.at) continue;
      result.push({
        recipientId: board.owner_user_id,
        boardId: board.id,
        itemId: item.id,
        taskId: task.id,
        reminderAt: reminder.at,
        reminderType: reminder.type,
        taskText: textLimit(getTodoTaskText(task), 1000),
        listTitle
      });
    }
  });
  return result;
}

/** Keep scheduled rows in sync with the current board snapshot. Caller owns the transaction. */
export function reconcileTaskReminderNotifications(boardId: string, snapshotItems?: unknown) {
  const board = activeBoard(boardId);
  db.query(`DELETE FROM task_reminder_notifications WHERE board_id = ? AND state = 'pending'`).run(boardId);
  if (!board) return;

  const insert = db.query(`INSERT OR IGNORE INTO task_reminder_notifications(
    id, recipient_user_id, board_id, item_id, task_id, reminder_at, reminder_type,
    task_text, list_title, state, delivered_at, read_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL)`);
  const items = snapshotItems ?? boardItems(boardId);
  for (const reminder of reminderRows(board, items)) {
    insert.run(randomUUID(), reminder.recipientId, reminder.boardId, reminder.itemId, reminder.taskId,
      reminder.reminderAt, reminder.reminderType, reminder.taskText, reminder.listTitle);
  }
}

type BoardSnapshot = {
  id: string;
  owner_user_id: string;
  kind: string;
  container_mode: string;
  trashed_at?: string | null;
  parentBoardId?: string | null;
};

function reminderOwner(boardId: string, boards: ReadonlyMap<string, BoardSnapshot>) {
  const board = boards.get(boardId);
  if (!board || !['board', 'home'].includes(board.kind) || board.container_mode !== 'board') return null;
  const visited = new Set<string>();
  for (let ancestor = board; ; ) {
    if (ancestor.trashed_at) return null;
    if (!ancestor.parentBoardId) return board.owner_user_id;
    visited.add(ancestor.id);
    const parent = boards.get(ancestor.parentBoardId);
    if (!parent || parent.owner_user_id !== board.owner_user_id || visited.has(parent.id)
      || visited.size > MAX_CLONE_SUBTREE_DEPTH) return undefined;
    ancestor = parent;
  }
}

/** Compare the rows the scheduler would write, independent of card or task order. */
export function reconcileChangedTaskReminders(
  boardId: string,
  beforeBoards: ReadonlyMap<string, BoardSnapshot>,
  afterBoards: ReadonlyMap<string, BoardSnapshot>,
  beforeItems: unknown,
  afterItems: unknown
) {
  const beforeOwner = reminderOwner(boardId, beforeBoards);
  const afterOwner = reminderOwner(boardId, afterBoards);
  const fallback = beforeOwner === undefined || afterOwner === undefined
    || (beforeOwner && !Array.isArray(beforeItems)) || (afterOwner && !Array.isArray(afterItems));
  if (fallback) {
    reconcileTaskReminderNotifications(boardId);
    return;
  }
  if (!beforeOwner && !afterOwner) return;
  if (beforeOwner === afterOwner && beforeItems === afterItems) return;

  const signatures = (owner: string | null, items: unknown) => owner
    ? reminderRows({ id: boardId, owner_user_id: owner }, items).map(row => JSON.stringify(row)).sort()
    : [];
  const before = signatures(beforeOwner, beforeItems);
  const after = signatures(afterOwner, afterItems);
  if (before.length !== after.length || before.some((row, index) => row !== after[index])) {
    reconcileTaskReminderNotifications(boardId, afterItems);
  }
}

/** Move delivered reminders with surviving tasks when a todo changes boards. */
export function retargetDeliveredTaskReminderNotifications(moves: any) {
  const find = db.query(`SELECT id, recipient_user_id AS recipientId, reminder_at AS reminderAt,
      delivered_at AS deliveredAt, read_at AS readAt
    FROM task_reminder_notifications
    WHERE board_id = ? AND item_id = ? AND task_id = ? AND state = 'delivered'`);
  const findTarget = db.query(`SELECT id, state, delivered_at AS deliveredAt, read_at AS readAt
    FROM task_reminder_notifications
    WHERE recipient_user_id = ? AND board_id = ? AND item_id = ? AND task_id = ? AND reminder_at = ?`);
  const move = db.query(`UPDATE task_reminder_notifications
    SET board_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND state = 'delivered'`);
  const merge = db.query(`UPDATE task_reminder_notifications
    SET delivered_at = MIN(delivered_at, ?),
        read_at = CASE WHEN read_at IS NULL OR ? IS NULL THEN NULL ELSE MIN(read_at, ?) END,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND state = 'delivered'`);
  const promotePending = db.query(`UPDATE task_reminder_notifications
    SET state = 'delivered', delivered_at = ?, read_at = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND state = 'pending'`);
  const remove = db.query(`DELETE FROM task_reminder_notifications WHERE id = ? AND state = 'delivered'`);

  for (const entry of moves) {
    if (!entry || entry.fromBoardId === entry.toBoardId) continue;
    const rows = find.all(entry.fromBoardId, entry.itemId, entry.taskId);
    for (const row of rows) {
      const access = getBoardAccess(row.recipientId, entry.toBoardId);
      if (!access || access.trashed || access.readOnly || access.containerMode !== 'board') continue;
      const target = findTarget.get(row.recipientId, entry.toBoardId, entry.itemId, entry.taskId, row.reminderAt);
      if (target) {
        if (target.state === 'pending') promotePending.run(row.deliveredAt, row.readAt, target.id);
        else merge.run(row.deliveredAt, row.readAt, row.readAt, target.id);
        remove.run(row.id);
      } else {
        move.run(entry.toBoardId, row.id);
      }
    }
  }
}

function allActiveBoardIds() {
  return db.query(`SELECT id FROM boards_v2
    WHERE kind IN ('board', 'home') AND container_mode = 'board' AND trashed_at IS NULL ORDER BY id`).all().map(row => row.id);
}

function taskLookup(items: any) {
  const result = new Map<any, any>();
  visitItems(items, (item: any) => {
    if (item.type !== 'todo' || !Array.isArray(item.data?.tasks)) return;
    for (const task of item.data.tasks) result.set(`${item.id}\u0000${task?.id || ''}`, { item, task });
  });
  return result;
}

function deliverDueTaskReminders(now = new Date()) {
  const nowIso = now.toISOString();
  const delivered = db.transaction(() => {
    const dueRows = db.query(`SELECT id, recipient_user_id, board_id, item_id, task_id,
        reminder_at, reminder_type
      FROM task_reminder_notifications
      WHERE state = 'pending' AND reminder_at <= ?
      ORDER BY reminder_at, id LIMIT ?`).all(nowIso, DELIVERY_BATCH_SIZE);
    const remove = db.query(`DELETE FROM task_reminder_notifications WHERE id = ? AND state = 'pending'`);
    const deliver = db.query(`UPDATE task_reminder_notifications
      SET state = 'delivered', delivered_at = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND state = 'pending'`);
    const updateText = db.query(`UPDATE task_reminder_notifications
      SET task_text = ?, list_title = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND state = 'pending'`);

    const itemsByBoard = new Map<any, any>();
    let count = 0;
    for (const row of dueRows) {
      const board = activeBoard(row.board_id);
      if (!board || board.owner_user_id !== row.recipient_user_id) {
        remove.run(row.id);
        continue;
      }
      if (!itemsByBoard.has(board.id)) itemsByBoard.set(board.id, taskLookup(boardItems(board.id)));
      const current = itemsByBoard.get(board.id).get(`${row.item_id}\u0000${row.task_id}`);
      const task = current?.task;
      if (!current || task.completed === true || !isValidTaskDue(task.due)
        || task.due.reminder?.type !== row.reminder_type || task.due.reminder?.at !== row.reminder_at) {
        remove.run(row.id);
        continue;
      }
      updateText.run(textLimit(getTodoTaskText(task), 1000), textLimit(current.item.data.title, 200), row.id);
      count += deliver.run(nowIso, row.id).changes;
    }
    return count;
  }).immediate();
  if (delivered) logger.info('Task reminders dispatched', { count: delivered });
}

export function listTaskReminderNotifications(userId: any) {
  const rows = db.query(`SELECT notification.id, notification.board_id AS boardId,
      notification.item_id AS itemId, notification.task_id AS taskId,
      notification.task_text AS taskText, notification.list_title AS listTitle,
      notification.delivered_at AS updatedAt, notification.read_at AS readAt,
      board.title AS boardTitle, board.trashed_at AS trashedAt
    FROM task_reminder_notifications notification
    JOIN boards_v2 board ON board.id = notification.board_id
    WHERE notification.recipient_user_id = ? AND notification.state = 'delivered'
    ORDER BY notification.delivered_at DESC, notification.id DESC`).all(userId);
  return rows.filter(row => {
    const access = getBoardAccess(userId, row.boardId);
    return !row.trashedAt && access && !access.trashed;
  }).map(row => ({
    id: row.id,
    version: 1,
    type: 'task-reminder',
    boardId: row.boardId,
    itemId: row.itemId,
    taskId: row.taskId,
    taskText: row.taskText,
    listTitle: row.listTitle,
    boardTitle: getBoardTitle(row.boardTitle),
    updatedAt: row.updatedAt,
    unread: !row.readAt
  }));
}

export function startTaskReminderNotifications() {
  let stopped = false;
  let timer: any = null;
  const reconcileAll = () => {
    db.transaction(() => {
      db.query(`DELETE FROM task_reminder_notifications WHERE state = 'pending'`).run();
      for (const boardId of allActiveBoardIds()) reconcileTaskReminderNotifications(boardId);
    }).immediate();
  };
  const run = () => {
    if (stopped) return;
    try { deliverDueTaskReminders(); }
    catch (error) { logger.warn('Task reminder delivery failed', formatError(error, 'Could not dispatch due reminders')); }
    if (!stopped) {
      timer = setTimeout(run, DELIVERY_INTERVAL_MS);
      timer.unref?.();
    }
  };

  try { reconcileAll(); }
  catch (error) { logger.warn('Task reminder schedule rebuild failed', formatError(error, 'Could not rebuild pending reminders')); }
  run();
  return () => { stopped = true; if (timer !== null) clearTimeout(timer); };
}
