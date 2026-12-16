import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import type { Database } from 'bun:sqlite';

export const emailKinds = ['mention', 'assignment', 'reminder', 'boardChange'] as const;
export type EmailKind = typeof emailKinds[number];
export type EmailPreferences = Record<EmailKind, boolean>;

const CODE_LIFETIME = 10 * 60_000;
const REQUEST_DELAY = 60_000;
const CODE_ATTEMPTS = 5;

type Subscription = {
  userId: string;
  email: string;
  verified: number;
  digest: string | null;
  salt: string | null;
  expires: number;
  requested: number;
  attempts: number;
} & Record<EmailKind, string | null>;

const kindColumns = emailKinds.join(', ');
const hasEnabledPreference = emailKinds.map(kind => `${kind} IS NOT NULL`).join(' OR ');
const clearChallenge = 'digest = NULL, salt = NULL, expires = 0, attempts = 0';
const BOARD_COOLDOWN = 5 * 60_000;
const codeDigest = (userId: string, email: string, code: string, salt: string) => new Promise<Buffer>((resolve, reject) => {
  scrypt(JSON.stringify([userId, email, code]), salt, 32, (error, digest) => {
    if (error) reject(error);
    else resolve(digest);
  });
});

export function createNotificationEmailStore(database: Database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS notification_email_subscriptions (
      userId TEXT PRIMARY KEY NOT NULL,
      email TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0,
      digest TEXT,
      salt TEXT,
      expires INTEGER NOT NULL DEFAULT 0,
      requested INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      mention TEXT,
      assignment TEXT,
      reminder TEXT,
      boardChange TEXT
    );
    CREATE INDEX IF NOT EXISTS notification_email_enabled
      ON notification_email_subscriptions(userId) WHERE verified = 1 AND (${hasEnabledPreference});
    CREATE TABLE IF NOT EXISTS notification_email_claims (
      userId TEXT NOT NULL,
      kind TEXT NOT NULL,
      id TEXT NOT NULL,
      version INTEGER NOT NULL,
      expires INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 1,
      retryAt INTEGER,
      PRIMARY KEY (userId, kind, id, version)
    );
    CREATE TABLE IF NOT EXISTS notification_email_board_cooldowns (
      userId TEXT NOT NULL,
      boardId TEXT NOT NULL,
      blockedUntil INTEGER NOT NULL,
      PRIMARY KEY (userId, boardId)
    );
    CREATE INDEX IF NOT EXISTS notification_email_cooldowns_expiry ON notification_email_board_cooldowns(blockedUntil);
    CREATE INDEX IF NOT EXISTS notification_email_claims_expiry ON notification_email_claims(expires);
    CREATE INDEX IF NOT EXISTS notification_email_codes_expiry ON notification_email_subscriptions(expires) WHERE expires > 0;
  `);

  const byUser = database.query<Subscription, [string]>('SELECT * FROM notification_email_subscriptions WHERE userId = ?');
  const get = (userId: string, email: string) => {
    const row = byUser.get(userId);
    return row?.email === email ? row : null;
  };
  const cancel = (userId: string, digest: string) => database.query(`UPDATE notification_email_subscriptions
    SET ${clearChallenge} WHERE userId = ? AND digest = ?`).run(userId, digest);

  const reserveCode = database.transaction((userId: string, email: string, now: number) => {
    const row = get(userId, email);
    if (row?.verified || (row && row.requested > now - REQUEST_DELAY)) return null;
    const salt = randomBytes(16).toString('hex');
    database.query(`INSERT INTO notification_email_subscriptions (userId, email, salt, expires, requested)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(userId) DO UPDATE SET email = excluded.email, digest = NULL, salt = excluded.salt,
        expires = excluded.expires, requested = excluded.requested, attempts = 0, verified = 0,
        mention = NULL, assignment = NULL, reminder = NULL, boardChange = NULL`)
      .run(userId, email, salt, now + CODE_LIFETIME, now);
    return salt;
  }).immediate;
  const finishVerification = database.transaction((userId: string, email: string, digest: string, matched: boolean) => {
    const row = get(userId, email);
    if (row?.digest !== digest || row.expires <= Date.now()) return false;
    if (matched) {
      database.query(`UPDATE notification_email_subscriptions SET verified = 1, ${clearChallenge} WHERE userId = ?`).run(userId);
      return true;
    }
    if (row.attempts + 1 >= CODE_ATTEMPTS) cancel(userId, digest);
    else database.query('UPDATE notification_email_subscriptions SET attempts = attempts + 1 WHERE userId = ?').run(userId);
    return false;
  }).immediate;
  return {
    get,
    remove: database.transaction((userId: string) => {
      database.query('DELETE FROM notification_email_subscriptions WHERE userId = ?').run(userId);
      database.query('DELETE FROM notification_email_claims WHERE userId = ?').run(userId);
      database.query('DELETE FROM notification_email_board_cooldowns WHERE userId = ?').run(userId);
    }).immediate,
    resume(userId: string, now: string) {
      database.query(`UPDATE notification_email_subscriptions SET ${clearChallenge},
        ${emailKinds.map(kind => `${kind} = CASE WHEN ${kind} IS NOT NULL THEN ? END`).join(', ')}
        WHERE userId = ?`).run(...emailKinds.map(() => now), userId);
    },
    async request(userId: string, email: string, current: () => boolean) {
      const salt = reserveCode(userId, email, Date.now());
      if (!salt) return null;
      const code = String(randomInt(100_000_000)).padStart(8, '0');
      const digest = (await codeDigest(userId, email, code, salt)).toString('hex');
      if (!current()) return null;
      const installed = database.query(`UPDATE notification_email_subscriptions SET digest = ?
        WHERE userId = ? AND email = ? AND salt = ? AND expires > ?`).run(digest, userId, email, salt, Date.now());
      return installed.changes ? { code, digest } : null;
    },
    cancel,
    async verify(userId: string, email: string, code: string, current: () => boolean) {
      const row = get(userId, email);
      if (!row?.digest || !row.salt || row.expires <= Date.now()) return false;
      const digest = await codeDigest(userId, email, code, row.salt);
      return current() && finishVerification(userId, email, row.digest, timingSafeEqual(digest, Buffer.from(row.digest, 'hex')));
    },
    setPreferences: database.transaction((userId: string, email: string, preferences: EmailPreferences, available: boolean, now: string) => {
      const row = get(userId, email);
      const enabling = emailKinds.some(kind => preferences[kind] && !row?.[kind]);
      if (enabling && !row?.verified) return 'unverified';
      if (enabling && !available) return 'unavailable';
      if (row?.verified) {
        const since = emailKinds.map(kind => preferences[kind] ? row[kind] ?? now : null);
        database.query(`UPDATE notification_email_subscriptions SET (${kindColumns}) = (?, ?, ?, ?) WHERE userId = ?`)
          .run(...since, userId);
      }
      return 'ok';
    }).immediate,
    listEnabled(after: string, limit: number) {
      return database.query<Subscription, [string, number]>(`SELECT * FROM notification_email_subscriptions
        WHERE verified = 1 AND (${hasEnabledPreference}) AND userId > ? ORDER BY userId LIMIT ?`).all(after, limit);
    },
    claim: database.transaction((userId: string, kind: EmailKind, id: string, version: number, boardId: string, now: number, expires: number) => {
      const boardChange = kind === 'boardChange';
      if (boardChange && database.query(`SELECT 1 FROM notification_email_board_cooldowns
        WHERE userId = ? AND boardId = ? AND blockedUntil > ?`).get(userId, boardId, now)) return null;
      const claim = database.query<{ attempts: number }, [string, EmailKind, string, number, number, number]>(`
        INSERT INTO notification_email_claims(userId, kind, id, version, expires) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(userId, kind, id, version) DO UPDATE SET attempts = attempts + 1, retryAt = NULL
        WHERE retryAt <= ? AND attempts < 3 RETURNING attempts`).get(userId, kind, id, version, expires, now);
      if (!claim) return null;
      const blockedUntil = boardChange ? now + BOARD_COOLDOWN : null;
      if (blockedUntil !== null) {
        database.query(`INSERT INTO notification_email_board_cooldowns(userId, boardId, blockedUntil) VALUES (?, ?, ?)
          ON CONFLICT(userId, boardId) DO UPDATE SET blockedUntil = excluded.blockedUntil`).run(userId, boardId, blockedUntil);
      }
      return { attempts: claim.attempts, blockedUntil };
    }).immediate,
    complete: database.transaction((userId: string, kind: EmailKind, id: string, version: number, boardId: string,
      claim: { attempts: number; blockedUntil: number | null }, outcome: 'sent' | 'retry' | 'uncertain', now: number) => {
      if (outcome === 'uncertain') return;
      const retryAt = now + 30_000 * claim.attempts;
      if (outcome === 'retry' && claim.attempts < 3) {
        database.query(`UPDATE notification_email_claims SET retryAt = ?
          WHERE userId = ? AND kind = ? AND id = ? AND version = ? AND attempts = ?`)
          .run(retryAt, userId, kind, id, version, claim.attempts);
      }
      if (claim.blockedUntil !== null) {
        const until = outcome === 'sent' || claim.attempts >= 3 ? now + BOARD_COOLDOWN : retryAt;
        database.query(`UPDATE notification_email_board_cooldowns SET blockedUntil = ?
          WHERE userId = ? AND boardId = ? AND blockedUntil = ?`).run(until, userId, boardId, claim.blockedUntil);
      }
    }).immediate,
    prune(now: number) {
      database.query(`DELETE FROM notification_email_board_cooldowns WHERE rowid IN
        (SELECT rowid FROM notification_email_board_cooldowns WHERE blockedUntil <= ? ORDER BY blockedUntil LIMIT 200)`).run(now);
      database.query(`DELETE FROM notification_email_claims WHERE rowid IN
        (SELECT rowid FROM notification_email_claims WHERE expires <= ? ORDER BY expires LIMIT 200)`).run(now);
      database.query(`UPDATE notification_email_subscriptions SET ${clearChallenge} WHERE rowid IN
        (SELECT rowid FROM notification_email_subscriptions WHERE expires > 0 AND expires <= ? ORDER BY expires LIMIT 100)`).run(now);
    }
  };
}
