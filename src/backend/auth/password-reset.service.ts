import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config';
import { db } from '../database/connection';
import { sendSmtpMail, smtpEnabled, smtpFromAddress, smtpMailer } from '../mail/smtp';

const TOKEN_TTL_MS = 30 * 60_000;
const ACCOUNT_COOLDOWN_MS = 5 * 60_000;
const tokenHash = (token: any) => createHash('sha256').update(token).digest('hex');
export const passwordResetEnabled = smtpEnabled;

const createResetRequestTransaction = db.transaction((email, rawToken, now, expiresAt, nextAllowedAt) => {
  db.query("DELETE FROM password_reset_tokens WHERE datetime(expires_at) <= datetime(?)").run(now);
  const user = db.query('SELECT id, email FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
  if (!user) return null;
  const cooldown = db.query('SELECT next_allowed_at FROM password_reset_cooldowns WHERE user_id = ?').get(user.id);
  if (cooldown && Date.parse(cooldown.next_allowed_at) > Date.parse(now)) return null;
  const hash = tokenHash(rawToken);
  db.query('DELETE FROM password_reset_tokens WHERE user_id = ?').run(user.id);
  db.query('INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(hash, user.id, expiresAt);
  db.query(`INSERT INTO password_reset_cooldowns (user_id, next_allowed_at) VALUES (?, ?)
    ON CONFLICT(user_id) DO UPDATE SET next_allowed_at = excluded.next_allowed_at`)
    .run(user.id, nextAllowedAt);
  return { userId: user.id, email: user.email, tokenHash: hash };
});

export const requestPasswordReset = (email: any) => {
  if (!smtpEnabled()) return null;
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const rawToken = randomBytes(32).toString('base64url');
  const expiresAt = new Date(nowMs + TOKEN_TTL_MS).toISOString();
  const nextAllowedAt = new Date(nowMs + ACCOUNT_COOLDOWN_MS).toISOString();
  const created = createResetRequestTransaction.immediate(email, rawToken, now, expiresAt, nextAllowedAt);
  if (!created) return null;
  return { ...created, rawToken };
};

export const sendPasswordResetEmail = async ({ email, rawToken, tokenHash: hash }: any) => {
  const mailer = smtpMailer();
  if (!mailer) return;
  const resetUrl = `${config.publicOrigin}/reset-password#token=${encodeURIComponent(rawToken)}`;
  try {
    await sendSmtpMail(mailer, {
      from: smtpFromAddress(),
      to: email,
      subject: 'Reset your Milaboard password',
      text: `Use this link to reset your Milaboard password. It expires in 30 minutes.\n\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
      disableFileAccess: true,
      disableUrlAccess: true
    });
  } catch {
    // Email delivery errors can contain addresses, message data, or the reset URL.
    db.query('DELETE FROM password_reset_tokens WHERE token_hash = ? AND consumed_at IS NULL').run(hash);
  }
};

export const isPasswordResetTokenValid = (token: any) => {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  return Boolean(db.query(`SELECT 1 FROM password_reset_tokens
    WHERE token_hash = ? AND consumed_at IS NULL AND datetime(expires_at) > datetime('now') LIMIT 1`).get(tokenHash(token)));
};

const redeemPasswordResetTransaction = db.transaction((hash, passwordHash) => {
  const token = db.query(`SELECT user_id FROM password_reset_tokens
    WHERE token_hash = ? AND consumed_at IS NULL AND datetime(expires_at) > datetime('now') LIMIT 1`).get(hash);
  if (!token) return false;
  const changed = db.query('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, token.user_id);
  if (changed.changes !== 1) return false;
  db.query("UPDATE password_reset_tokens SET consumed_at = CURRENT_TIMESTAMP WHERE user_id = ? AND consumed_at IS NULL").run(token.user_id);
  db.query('DELETE FROM sessions WHERE user_id = ?').run(token.user_id);
  return token.user_id;
});

export const confirmPasswordReset = async (token: any, password: any) => {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)
      || typeof password !== 'string' || password.length < 12 || password.length > 128
      || !isPasswordResetTokenValid(token)) return false;
  const passwordHash = await Bun.password.hash(password, { algorithm: 'argon2id' });
  const userId = redeemPasswordResetTransaction.immediate(tokenHash(token), passwordHash);
  return userId || false;
};
