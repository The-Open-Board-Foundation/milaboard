import { randomUUID } from 'node:crypto';
import { createId } from '../../shared/id';
import { db } from '../database/connection';
import { reserveEntityIds } from '../boards/entity-ids.repository';
import { currentUtcTimestamp } from '../database/timestamp';
import { getRandomStoredBoardColorPalette } from '../../shared/domain/boardDefaultColorPalette';
import { createSession } from './session.service';

export const getIdentityForSubject = (provider: any, subject: any) => db.query(
  'SELECT user_id FROM auth_identities WHERE provider = ? AND subject = ? LIMIT 1'
).get(provider, subject);

export const isIdentityLinked = (userId: any, provider: any) => Boolean(db.query(
  'SELECT 1 FROM auth_identities WHERE provider = ? AND user_id = ? LIMIT 1'
).get(provider, userId));

export const isIdentityUserLocked = (userId: any) => Boolean(db.query(
  'SELECT 1 FROM account_security_locks WHERE user_id = ? LIMIT 1'
).get(userId));

export const loginWithIdentity = db.transaction(({ provider, identity, passwordHash, registrationAllowed }: any) => {
  const mapped = db.query(`SELECT u.id, u.email, u.first_name, u.last_name, u.settings_json,
      (SELECT id FROM boards_v2 h WHERE h.owner_user_id = u.id AND h.kind = 'home') AS home_board_id
    FROM auth_identities i JOIN users u ON u.id = i.user_id
    WHERE i.provider = ? AND i.subject = ?`).get(provider, identity.subject);
  if (mapped) {
    if (isIdentityUserLocked(mapped.id)) return { kind: 'locked' };
    return { kind: 'login', user: mapped, session: createSession(mapped.id) };
  }
  if (!identity.email) return { kind: 'invalid_identity' };
  if (db.query('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(identity.email)) {
    return { kind: 'account_exists' };
  }
  if (!registrationAllowed) return { kind: 'registration_disabled' };

  const userId = randomUUID();
  const homeBoardId = createId();
  const now = currentUtcTimestamp();
  db.query('INSERT INTO users (id, email, first_name, last_name, password_hash) VALUES (?, ?, ?, ?, ?)')
    .run(userId, identity.email, identity.firstName, identity.lastName, passwordHash);
  reserveEntityIds(db, userId, [{ id: homeBoardId, kind: 'board' }]);
  db.query("INSERT INTO boards_v2 (id, owner_user_id, kind, title, created_at, default_color_palette_json) VALUES (?, ?, 'home', 'Home', ?, ?)")
    .run(homeBoardId, userId, now, getRandomStoredBoardColorPalette());
  db.query('INSERT INTO auth_identities (provider, subject, user_id, created_at) VALUES (?, ?, ?, ?)')
    .run(provider, identity.subject, userId, now);
  const user = db.query(`SELECT id, email, first_name, last_name, settings_json,
      (SELECT id FROM boards_v2 h WHERE h.owner_user_id = users.id AND h.kind = 'home') AS home_board_id
    FROM users WHERE id = ?`).get(userId);
  return { kind: 'login', user, session: createSession(userId), created: true };
}).immediate;

export const attachIdentity = db.transaction(({ userId, provider, subject, now, sessionHash = null, credentialHash = null }: any) => {
  if (sessionHash || credentialHash) {
    const account = db.query('SELECT password_hash FROM users WHERE id = ?').get(userId);
    const session = db.query(`SELECT 1 FROM sessions s WHERE s.id = ? AND s.user_id = ?
      AND datetime(s.expires_at) > datetime('now')
      AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = s.user_id) LIMIT 1`)
      .get(sessionHash, userId);
    if (!account || account.password_hash !== credentialHash || !session) return 'reauth-required';
  }
  const existing = db.query('SELECT user_id FROM auth_identities WHERE provider = ? AND subject = ?').get(provider, subject);
  if (existing) return existing.user_id === userId ? 'already-linked' : 'link-conflict';
  if (db.query('SELECT 1 FROM auth_identities WHERE provider = ? AND user_id = ? LIMIT 1').get(provider, userId)) return 'already-linked';
  if (isIdentityUserLocked(userId)) return 'locked';
  db.query('INSERT INTO auth_identities (provider, subject, user_id, created_at) VALUES (?, ?, ?, ?)')
    .run(provider, subject, userId, now);
  return 'linked';
}).immediate;
