import { getBoardAccess } from '../boards/access.service';
import { db } from '../database/connection';
import { integrationsStore } from '../integrations/integrations-instance';
import { createLogger, formatError } from '../utils/logger';
import { notificationEmailAvailable, notificationEmailText, sendNotificationEmail } from './email-message';
import { emailKinds, type EmailKind } from './email-store';

const logger = createLogger('notification-email');
const TICK_MS = 5_000;
const EVENT_AGE_MS = 10 * 60_000;
const CLAIM_LIFETIME_MS = 24 * 60 * 60_000;
const USER_BATCH = 32;
const EVENT_LIMIT = 32;
const SEND_LIMIT = 8;

type Event = { id: string; version: number; boardId: string; updatedAt: string };
const sources = {
  mention: { table: 'mention_notifications', version: '1', time: 'updated_at', unread: 'read_at IS NULL', home: true,
    subject: 'You were mentioned in Milaboard' },
  assignment: { table: 'task_assignment_notifications', version: '1', time: 'updated_at', unread: 'read_at IS NULL', home: false,
    subject: 'You were assigned a task in Milaboard' },
  reminder: { table: 'task_reminder_notifications', version: '1', time: 'delivered_at', unread: "state = 'delivered' AND read_at IS NULL", home: true,
    subject: 'You have a Milaboard task reminder' },
  boardChange: { table: 'user_board_notifications', version: 'version', time: 'updated_at', unread: 'seen_version < version', home: false,
    subject: 'A shared Milaboard board changed' }
} satisfies Record<EmailKind, { table: string; version: string; time: string; unread: string; home: boolean; subject: string }>;

function eventsFor(userId: string, kind: EmailKind, cutoff: string, id?: string): Event[] {
  const { table, version, time, unread, home } = sources[kind];
  return db.query<Event, (string | number)[]>(`SELECT id, ${version} AS version, board_id AS boardId, ${time} AS updatedAt
    FROM ${table} AS event
    WHERE recipient_user_id = ? AND ${time} > ? AND ${unread}
      ${kind === 'reminder' ? 'AND reminder_at > ?2' : ''}
      AND EXISTS (SELECT 1 FROM boards_v2 board WHERE board.id = event.board_id
        AND board.kind IN (${home ? "'board', 'home'" : "'board'"}) AND board.container_mode = 'board' AND board.trashed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM user_board_notification_preferences preference
        WHERE preference.user_id = event.recipient_user_id AND preference.board_id = event.board_id
          AND (preference.enabled = 0 OR strftime('%Y-%m-%dT%H:%M:%fZ', preference.updated_at) >= event.${time}))
      ${id === undefined ? '' : 'AND id = ?'}
    ORDER BY ${time} DESC, id DESC LIMIT ?`).all(...(id === undefined
    ? [userId, cutoff, EVENT_LIMIT]
    : [userId, cutoff, id, 1]));
}

function currentEmail(userId: string) {
  return db.query<{ email: string }, [string]>(`SELECT email FROM users WHERE id = ?
    AND NOT EXISTS (SELECT 1 FROM account_security_locks WHERE user_id = users.id)`).get(userId)?.email;
}

function mayRetry(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const { responseCode, command, code } = error as { responseCode?: number; command?: string; code?: string };
  return (typeof responseCode === 'number' && responseCode >= 400 && responseCode < 500)
    || (command === 'CONN' && ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS'].includes(code || ''));
}

function cutoffFor(since: string, now: number) {
  const recent = new Date(now - EVENT_AGE_MS).toISOString();
  return since > recent ? since : recent;
}

export function createNotificationEmailDelivery(
  store: () => ReturnType<typeof integrationsStore>['notificationEmail'],
  available = notificationEmailAvailable,
  send = sendNotificationEmail,
  message = notificationEmailText
) {
  let afterUser = '';
  let firstKind = 0;
  let running = false;
  return async (shouldContinue = () => true) => {
    if (running || !available()) return;
    running = true;
    try {
      const storage = store();
      storage.prune(Date.now());
      const users = storage.listEnabled(afterUser, USER_BATCH);
      let sent = 0;
      const kinds = [...emailKinds.slice(firstKind), ...emailKinds.slice(0, firstKind)];
      firstKind = (firstKind + 1) % emailKinds.length;
      for (const user of users) {
        if (!shouldContinue()) return;
        afterUser = user.userId;
        if (currentEmail(user.userId) !== user.email || !available(user.email)) continue;
        // Send at most one alert per account per tick so an active board cannot monopolize delivery.
        let attempted = false;
        for (const kind of kinds) {
          const since = user[kind];
          if (!since) continue;
          for (const event of eventsFor(user.userId, kind, cutoffFor(since, Date.now()))) {
            const now = Date.now();
            const latest = storage.get(user.userId, user.email);
            const currentSince = latest?.[kind];
            if (!latest?.verified || !currentSince || currentEmail(user.userId) !== user.email) break;
            const [current] = eventsFor(user.userId, kind, cutoffFor(currentSince, now), event.id);
            if (!current || current.version !== event.version) continue;
            const access = getBoardAccess(user.userId, current.boardId);
            if (!access || access.trashed || access.containerMode !== 'board') continue;
            const claim = storage.claim(user.userId, kind, event.id, event.version, current.boardId, now, now + CLAIM_LIFETIME_MS);
            if (!claim) continue;

            const { subject } = sources[kind];
            let outcome: 'sent' | 'retry' | 'uncertain' = 'sent';
            try {
              await send(user.email, subject, message(`${subject}. Check Notifications in Milaboard for details.`));
            } catch (error) {
              // An interrupted process or ambiguous SMTP result might already have sent the message.
              outcome = mayRetry(error) ? 'retry' : 'uncertain';
              logger.warn('Notification mail submission failed', formatError(error, 'Could not submit notification mail'));
            }
            storage.complete(user.userId, kind, event.id, event.version, current.boardId, claim, outcome, Date.now());
            attempted = true;
            sent += 1;
            break;
          }
          if (attempted) break;
        }
        if (sent >= SEND_LIMIT) return;
      }
      if (users.length < USER_BATCH) afterUser = '';
    } finally {
      running = false;
    }
  };
}

export function startNotificationEmailDelivery() {
  const deliver = createNotificationEmailDelivery(() => integrationsStore().notificationEmail);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  const tick = async () => {
    try { await deliver(() => !stopped); }
    catch (error) { logger.warn('Notification email worker failed', formatError(error, 'Could not process notification mail')); }
    if (!stopped) {
      timer = setTimeout(tick, TICK_MS);
      timer.unref();
    }
  };
  timer = setTimeout(tick, TICK_MS);
  timer.unref();
  return () => { stopped = true; clearTimeout(timer); };
}
