import { createHash } from 'node:crypto';
import { config } from '../config';
import { db } from '../database/connection';
import { parseCookies } from '../http/cookies';

const SESSION_DAYS = 30;
const ACTIVE_SESSION_PREDICATE = `datetime(s.expires_at) > datetime('now')
  AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = s.user_id)`;

const sessionExpiryDate = () => new Date(Date.now() + SESSION_DAYS * 86_400_000);

const makeSessionCookie = (token: any, expires: any) =>
  `session=${token}; HttpOnly; SameSite=Lax; Path=/; Expires=${expires.toUTCString()}${config.isProduction ? '; Secure' : ''}`;

export const clearSessionCookie = () =>
  `session=; HttpOnly; SameSite=Lax; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT${config.isProduction ? '; Secure' : ''}`;

export const hashSessionToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

export const getSessionHash = (request: any) => {
  const token = parseCookies(request.headers.get('cookie')).session;
  return token ? hashSessionToken(token) : '';
};

export const getClipperBearerToken = (request: Request) => {
  const raw = request.headers.get('authorization');
  if (typeof raw !== 'string') return null;
  const match = raw.trim().match(/^Bearer\s+([^\s]+)$/i);
  if (!match) return null;
  const token = match[1];
  if (!token || token.length > 128) return null;
  for (let index = 0; index < token.length; index += 1) {
    const code = token.charCodeAt(index);
    if (code <= 0x20 || code === 0x7f) return null;
  }
  return token;
};

export const getClipperSessionHash = (request: Request) => {
  const rawAuth = request.headers.get('authorization');
  if (rawAuth !== null) {
    const token = getClipperBearerToken(request);
    return token ? hashSessionToken(token) : '';
  }
  return getSessionHash(request);
};

export const purgeExpiredSessions = () =>
  db.query("DELETE FROM sessions WHERE datetime(expires_at) <= datetime('now')").run();

export const isSessionActive = (sessionHash: any, userId: any) => Boolean(db.query(`
  SELECT 1 FROM sessions s
  WHERE s.id = ? AND s.user_id = ? AND ${ACTIVE_SESSION_PREDICATE}
  LIMIT 1
`).get(sessionHash, userId));

export const createSession = (userId: any) => {
  purgeExpiredSessions();
  const token = crypto.randomUUID();
  const tokenHash = hashSessionToken(token);
  const expires = sessionExpiryDate();
  db.query('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, userId, expires.toISOString());
  return { token, cookie: makeSessionCookie(token, expires) };
};

export const getSessionUserByHash = (sessionHash: string) => {
  if (!sessionHash) return null;
  const row = db.query(`
    SELECT s.user_id, u.account_type, u.email, u.first_name, u.last_name, h.id AS home_board_id, u.settings_json
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN boards_v2 h ON h.owner_user_id = u.id AND h.kind = 'home'
    WHERE s.id = ? AND (h.id IS NOT NULL OR u.account_type = 'federated') AND ${ACTIVE_SESSION_PREDICATE}
    LIMIT 1
  `).get(sessionHash);
  return row || null;
};

export const getSessionUser = (request: any) => {
  const sessionHash = getSessionHash(request);
  return getSessionUserByHash(sessionHash);
};

export const getCurrentSessionUser = (request: any, expectedUserId: any) => {
  const user = getSessionUser(request);
  return user?.user_id === expectedUserId ? user : null;
};

export const getClipperSessionUser = (request: Request) => {
  const rawAuth = request.headers.get('authorization');
  if (rawAuth !== null) {
    const token = getClipperBearerToken(request);
    return token ? getSessionUserByHash(hashSessionToken(token)) : null;
  }
  return getSessionUser(request);
};

export const getCurrentClipperSessionUser = (request: Request, expectedUserId: string) => {
  const user = getClipperSessionUser(request);
  return user?.user_id === expectedUserId ? user : null;
};
