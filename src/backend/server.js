import { createId } from '../shared/id.js';
import { createHash, randomBytes } from 'node:crypto';
import { DEFAULT_SETTINGS, normalizeSettings } from '../shared/domain/settings.js';
import { validateBoardId, validateEmail, validateFirstName } from './validation.js';
import { config } from './config.js';
import { db } from './database/connection.js';
import { parseCookies } from './http/cookies.js';
import { readJson, safeDecodeURIComponent } from './http/request.js';
import { json, jsonWithCookie } from './http/responses.js';
import { serveStatic } from './http/staticFiles.js';
import { getBoardPayload } from './boards/board.service.js';
import { applyBoardOperations, ensureOperationEpoch } from './boards/operation.service.js';
import { getBoardAccess, getSharedBoardPayload, listSharedBoards, resolveBoardForUser, isShareable } from './boards/access.service.js';
import {
  handleRealtimeOpen,
  handleRealtimeMessage,
  handleRealtimeClose,
  revalidateConnections
} from './boards/realtime.js';

const { port, host, isProduction, allowRegistration, publicOrigin } = config;
const MAX_REQUEST_BYTES = config.maxBoardRequestBytes;

if (isProduction && !publicOrigin) {
  throw new Error('MILABOARD_PUBLIC_ORIGIN is required in production.');
}
const parsedPublicOrigin = publicOrigin ? new URL(publicOrigin) : null;
if (parsedPublicOrigin && (parsedPublicOrigin.protocol !== 'https:' || parsedPublicOrigin.username || parsedPublicOrigin.password || parsedPublicOrigin.pathname !== '/' || parsedPublicOrigin.search || parsedPublicOrigin.hash)) {
  throw new Error('MILABOARD_PUBLIC_ORIGIN must be an HTTPS origin without a path or credentials.');
}
const configuredOrigin = parsedPublicOrigin?.origin || null;
const configuredHost = configuredOrigin ? new URL(configuredOrigin).host : null;
const mutatingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_WEBSOCKET_MESSAGE_BYTES = 8 * 1024;
const WEBSOCKET_BACKPRESSURE_LIMIT = 2 * MAX_REQUEST_BYTES;
const WEBSOCKET_HEARTBEAT_SECONDS = 30;
const requestIsAllowed = (request, url) => {
  const requestHost = request.headers.get('host');
  if (isProduction && requestHost !== configuredHost) return false;
  if (!isProduction) {
    if (configuredHost) {
      if (requestHost !== configuredHost) return false;
    } else {
      try {
        const requestUrl = new URL(request.url);
        if (!['localhost', '127.0.0.1', '[::1]'].includes(requestUrl.hostname) || ![String(port), '5173'].includes(requestUrl.port || String(port))) return false;
      } catch { return false; }
    }
  }
  if (!mutatingMethods.has(request.method) || !url.pathname.startsWith('/api/')) return true;
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  if (isProduction) {
    if (origin && origin !== configuredOrigin) return false;
  } else if (origin) {
    const allowedOrigins = new Set([`http://${requestHost}`, `http://localhost:${port}`, `http://127.0.0.1:${port}`, 'http://localhost:5173', 'http://127.0.0.1:5173']);
    if (!allowedOrigins.has(origin)) return false;
  }
  if (fetchSite && !['same-origin', 'none'].includes(fetchSite)) return false;
  return true;
};

const websocketOriginAllowed = (request) => {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  if (configuredOrigin) return origin === configuredOrigin;
  const requestHost = request.headers.get('host');
  const hostOrigin = `${isProduction ? 'https' : 'http'}://${requestHost}`;
  if (origin === hostOrigin) return true;
  if (isProduction) return false;
  return new Set([
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    `http://localhost:${port}`,
    `http://127.0.0.1:${port}`
  ]).has(origin);
};

// Expired sessions are only filtered at read time, so purge them here (and on
// every new session) to keep rows from accumulating forever.
const purgeExpiredSessions = () =>
  db.query(`DELETE FROM sessions WHERE datetime(expires_at) <= datetime('now')`).run();
purgeExpiredSessions();
ensureOperationEpoch();



const SESSION_DAYS = 30;
const parseSettings = (value) => {
  try {
    return normalizeSettings(JSON.parse(value || '{}'));
  } catch {
    return normalizeSettings();
  }
};

// Every account gets its own home board id (backfilled here for accounts that
// predate the column). Internally the root board is still stored as 'home'
// per user — this id is the public alias used in URLs.
const ensureHomeBoardId = (userId) => {
  const row = db.query('SELECT home_board_id FROM users WHERE id = ? LIMIT 1').get(userId);
  if (row?.home_board_id) return row.home_board_id;
  const homeBoardId = createId();
  db.query('UPDATE users SET home_board_id = ? WHERE id = ?').run(homeBoardId, userId);
  return homeBoardId;
};

// Single source of truth for how long a session lives, in both the DB row
// and the cookie's Expires attribute.
const sessionExpiryDate = () => new Date(Date.now() + SESSION_DAYS * 86_400_000);

const makeSessionCookie = (token, expires) =>
  `session=${token}; HttpOnly; SameSite=Lax; Path=/; Expires=${expires.toUTCString()}${isProduction ? '; Secure' : ''}`;

const clearSessionCookie = () =>
  `session=; HttpOnly; SameSite=Lax; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT${isProduction ? '; Secure' : ''}`;

// Creates a session row for `userId` and returns the token + Set-Cookie value.
const createSession = (userId) => {
  purgeExpiredSessions();
  const token = crypto.randomUUID();
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const expires = sessionExpiryDate();
  db.query('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, userId, expires.toISOString());
  return { token, cookie: makeSessionCookie(token, expires) };
};

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------

const getSessionUser = (request) => {
  const cookies = parseCookies(request.headers.get('cookie'));
  const token = cookies['session'];
  if (!token) return null;
  const tokenHash = createHash('sha256').update(token).digest('hex');

  const row = db
    .query(`
      SELECT s.user_id, u.email, u.first_name, u.last_name, u.home_board_id, u.settings_json
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND datetime(s.expires_at) > datetime('now')
        AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = s.user_id)
      LIMIT 1
    `)
    .get(tokenHash);

  return row || null;
};

// Per-IP sliding window for the credential endpoints, enough to blunt brute
// force on a self-hosted instance without adding a dependency.
const RATE_LIMIT_WINDOW_MS = 5 * 60_000;
const RATE_LIMIT_MAX_ATTEMPTS = 10;
const authAttempts = new Map();

const isRateLimited = (key) => {
  const now = Date.now();
  if (authAttempts.size > 1000) {
    for (const [key, hits] of authAttempts) {
      if (!hits.some((t) => now - t < RATE_LIMIT_WINDOW_MS)) authAttempts.delete(key);
    }
  }
  const hits = (authAttempts.get(key) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (authAttempts.size >= 10_000 && !authAttempts.has(key)) authAttempts.delete(authAttempts.keys().next().value);
  if (hits.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    authAttempts.set(key, hits);
    return true;
  }
  hits.push(now);
  authAttempts.set(key, hits);
  return false;
};

const clearRateLimit = (key) => authAttempts.delete(key);
const boundedString = (value, max = 128) => typeof value === 'string' && value.length <= max ? value : null;
const verifyPassword = async (userId, password) => {
  const account = db.query('SELECT password_hash FROM users WHERE id = ? LIMIT 1').get(userId);
  return account && typeof password === 'string' && await Bun.password.verify(password, account.password_hash);
};

// ---------------------------------------------------------------------------
// Board helpers
// ---------------------------------------------------------------------------

const normalizeBoardId = (value, homeBoardId) => {
  const id = String(value || 'home').trim();
  if (!id) return 'home';
  // The user's public home board id is an alias for the internal 'home' root
  if (homeBoardId && id === homeBoardId) return 'home';
  return id;
};

const isV2Storage = () => db.query('SELECT storage_mode FROM migration_control WHERE id = 1').get()?.storage_mode === 'v2';

// Account deletion also clears the retained legacy rows through foreign keys.
// Keep all account cleanup in one atomic transaction.
const deleteAccountData = db.transaction((userId) => {
  const v2 = isV2Storage();
  if (!v2) db.query('DELETE FROM board_items WHERE user_id = ?').run(userId);
  if (v2) db.query('DELETE FROM boards_v2 WHERE owner_user_id = ?').run(userId);
  db.query('DELETE FROM board_id_map WHERE user_id = ?').run(userId);
  db.query('DELETE FROM sessions WHERE user_id = ?').run(userId);
  db.query('DELETE FROM users WHERE id = ?').run(userId);
});

const resolveWebsocketSubscription = (user, requestedBoardId, requestedNamespace, requestedId) => {
  if (!user || !requestedBoardId || validateBoardId(requestedBoardId)) return null;
  const access = getBoardAccess(user.user_id, requestedBoardId);
  if (!access) return null;

  const ownerMap = db.query("SELECT legacy_id FROM board_id_map WHERE user_id = ? AND legacy_kind = 'board' AND new_id = ? LIMIT 1")
    .get(access.ownerId, requestedBoardId);
  const ownerRequestId = ownerMap?.legacy_id || null;
  const namespace = requestedNamespace || (access.role === 'owner' ? 'owner' : 'shared');
  const canonicalRequestedId = namespace === 'owner'
    ? normalizeBoardId(requestedId, user.home_board_id)
    : requestedId;

  if (!['owner', 'shared'].includes(namespace)) return null;
  if (namespace === 'owner' && (access.role !== 'owner' || !ownerRequestId)) return null;
  if (requestedId && canonicalRequestedId !== (namespace === 'owner' ? ownerRequestId : requestedBoardId)) return null;
  return {
    boardId: requestedBoardId,
    namespace,
    shared: namespace === 'shared',
    requestId: namespace === 'owner' ? ownerRequestId : requestedBoardId,
    ownerId: access.ownerId,
    role: access.role
  };
};

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

Bun.serve({
  port,
  hostname: host,
  maxRequestBodySize: MAX_REQUEST_BYTES,
  async fetch(request, server) {
    const url = new URL(request.url);

    if (!requestIsAllowed(request, url)) return json({ error: 'Origin is not allowed.' }, 403);

    if (url.pathname === '/api/boards/subscribe' && request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      if (!websocketOriginAllowed(request)) return json({ error: 'Origin is not allowed.' }, 403);
      const user = getSessionUser(request);
      const token = parseCookies(request.headers.get('cookie')).session;
      const sessionHash = token ? createHash('sha256').update(token).digest('hex') : '';
      const subscription = resolveWebsocketSubscription(
        user,
        url.searchParams.get('board'),
        url.searchParams.get('namespace'),
        url.searchParams.get('requestId')
      );
      if (!user || !sessionHash || !subscription) return json({ error: 'Unauthorized' }, 401);
      const sharing = db.query('SELECT sharing_enabled FROM migration_control WHERE id = 1').get()?.sharing_enabled === 1;
      if (!isV2Storage() || (subscription.namespace === 'shared' && !sharing)) return json({ error: 'Sharing is not enabled.' }, 503);
      const socketData = { userId: user.user_id, sessionHash, ...subscription };
      if ((/** @type {any} */ (server)).upgrade(request, { data: socketData })) return undefined;
      return json({ error: 'WebSocket upgrade failed.' }, 426);
    }

    // ── Health ──────────────────────────────────────────────────────────────
    if (url.pathname === '/api/health') {
      return json({
        ok: true,
        app: 'milaboard',
        mode: isProduction ? 'production' : 'development'
      });
    }

    if (url.pathname === '/api/config') {
      const migration = db.query('SELECT storage_mode, sharing_enabled, write_gate_closed FROM migration_control WHERE id = 1').get();
      return json({
        appName: 'Milaboard',
        selfHosted: true,
        allowRegistration,
        sharingEnabled: migration?.storage_mode === 'v2' && migration.sharing_enabled === 1 && migration.write_gate_closed === 0,
        editorSharingEnabled: migration?.storage_mode === 'v2' && migration.sharing_enabled === 1 && migration.write_gate_closed === 0,
      });
    }

    // Server-side fetching is disabled. A user-controlled URL cannot be made
    // into an SSRF primitive, including through redirects or DNS rebinding.
    if (url.pathname === '/api/link-preview' && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      return json({ error: 'Link previews are disabled on this server.' }, 403);
    }

    // ── Auth routes ─────────────────────────────────────────────────────────

    // GET /api/auth/me
    if (url.pathname === '/api/auth/me' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      return json({
        username: user.first_name,
        firstName: user.first_name,
        lastName: user.last_name || '',
        email: user.email,
        settings: parseSettings(user.settings_json),
        homeBoardId: user.home_board_id || ensureHomeBoardId(user.user_id)
      });
    }

    // PUT /api/account/settings: the sole persistence endpoint for all UI preferences.
    if (url.pathname === '/api/account/settings' && request.method === 'PUT') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const settings = parsed.body?.settings;
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
        return json({ error: 'Settings must be an object.' }, 400);
      }
      const encoded = JSON.stringify(settings);
      if (Buffer.byteLength(encoded, 'utf8') > 32_000) {
        return json({ error: 'Settings are too large.' }, 413);
      }
      const normalized = parseSettings(encoded);
      db.query('UPDATE users SET settings_json = ? WHERE id = ?').run(JSON.stringify(normalized), user.user_id);
      return json({ ok: true, settings: normalized });
    }

    // PUT /api/account/profile: canonical storage for identity fields.
    if (url.pathname === '/api/account/profile' && request.method === 'PUT') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const firstNameValue = parsed.body?.firstName ?? user.first_name;
      const lastNameValue = parsed.body?.lastName ?? user.last_name ?? '';
      const emailValue = parsed.body?.email ?? user.email;
      if (boundedString(firstNameValue, 50) === null || boundedString(lastNameValue, 50) === null || boundedString(emailValue, 254) === null) return json({ error: 'Invalid profile fields.' }, 400);
      const firstName = firstNameValue.trim();
      const lastName = lastNameValue.trim();
      const email = emailValue.trim().toLowerCase();
      const firstNameError = validateFirstName(firstName);
      if (firstNameError) return json({ error: firstNameError }, 400);
      if (lastName.length > 50) return json({ error: 'Last name must be 50 characters or fewer.' }, 400);
      const emailError = validateEmail(email);
      if (emailError) return json({ error: emailError }, 400);
      if (email !== String(user.email).trim().toLowerCase()) {
        const currentPassword = parsed.body?.currentPassword;
        const rateLimitKey = `change-email:${user.user_id}`;
        if (isRateLimited(rateLimitKey)) return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
        if (!boundedString(currentPassword) || !currentPassword || !await verifyPassword(user.user_id, currentPassword)) return json({ error: 'Current password is incorrect.' }, 401);
      }
      const existing = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE AND id != ? LIMIT 1').get(email, user.user_id);
      if (existing) return json({ error: 'An account with this email already exists.' }, 409);
      db.transaction(() => {
        const current = db.query('SELECT email FROM users WHERE id = ?').get(user.user_id);
        if (!current) throw new Error('Unauthorized');
        const emailChanged = email !== String(current.email).trim().toLowerCase();
        db.query('UPDATE users SET first_name = ?, last_name = ?, email = ? WHERE id = ?')
          .run(firstName, lastName || null, email, user.user_id);
        if (emailChanged) db.query('UPDATE board_invites SET revoked_at = CURRENT_TIMESTAMP WHERE invited_user_id = ? AND accepted_at IS NULL AND revoked_at IS NULL').run(user.user_id);
      }).immediate();
      revalidateConnections();
      return json({ ok: true, username: firstName, firstName, lastName, email });
    }

    // PUT /api/account/password: change the password after verifying the
    // current one. Hashing happens only after all inexpensive validation.
    if (url.pathname === '/api/account/password' && request.method === 'PUT') {
      const sessionUser = getSessionUser(request);
      if (!sessionUser) return json({ error: 'Unauthorized' }, 401);

      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const currentPassword = boundedString(parsed.body?.currentPassword) || '';
      const newPassword = boundedString(parsed.body?.newPassword) || '';
      if (!currentPassword) return json({ error: 'Current password is required.' }, 400);
      if (currentPassword.length > 128) return json({ error: 'Current password is invalid.' }, 400);
      if (newPassword.length < 12) return json({ error: 'New password must be at least 12 characters.' }, 400);
      if (newPassword.length > 128) return json({ error: 'New password must be 128 characters or fewer.' }, 400);
      if (currentPassword === newPassword) return json({ error: 'New password must be different from your current password.' }, 400);

      const rateLimitKey = `change-password:${sessionUser.user_id}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }
      const account = db.query('SELECT password_hash FROM users WHERE id = ? LIMIT 1').get(sessionUser.user_id);
      if (!account) return json({ error: 'Unauthorized' }, 401);
      const valid = await Bun.password.verify(currentPassword, account.password_hash);
      if (!valid) return json({ error: 'Current password is incorrect.' }, 401);

      const passwordHash = await Bun.password.hash(newPassword, { algorithm: 'argon2id' });
      const currentSessionId = parseCookies(request.headers.get('cookie')).session;
      const currentSessionHash = currentSessionId ? createHash('sha256').update(currentSessionId).digest('hex') : '';
      db.transaction(() => {
        db.query('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, sessionUser.user_id);
        db.query('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(sessionUser.user_id, currentSessionHash);
      }).immediate();
      revalidateConnections();
      clearRateLimit(rateLimitKey);
      return json({ ok: true });
    }

    // POST /api/auth/verify-password
    if (url.pathname === '/api/auth/verify-password' && request.method === 'POST') {
      const sessionUser = getSessionUser(request);
      if (!sessionUser) return json({ error: 'Unauthorized' }, 401);

      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const body = parsed.body;
      const password = boundedString(body?.password) || '';
      if (!password) {
        return json({ error: 'Password is required.' }, 400);
      }
      const rateLimitKey = `verify:${sessionUser.user_id}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }

      const user = db
        .query('SELECT password_hash FROM users WHERE id = ? LIMIT 1')
        .get(sessionUser.user_id);
      if (!user) return json({ error: 'Unauthorized' }, 401);

      const valid = await Bun.password.verify(password, user.password_hash);
      if (!valid) {
        return json({ error: 'Incorrect password.' }, 401);
      }

      return json({ ok: true });
    }

    // DELETE /api/account: permanently remove the authenticated account and
    // all data it owns. The user must repeat the account's exact email address.
    if (url.pathname === '/api/account' && request.method === 'DELETE') {
      const sessionUser = getSessionUser(request);
      if (!sessionUser) return json({ error: 'Unauthorized' }, 401);

      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const email = boundedString(parsed.body?.email, 254)?.trim().toLowerCase() || '';
      const currentPassword = boundedString(parsed.body?.currentPassword) || '';
      if (!email) return json({ error: 'Email is required.' }, 400);

      const rateLimitKey = `delete-account:${sessionUser.user_id}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }

      if (email !== String(sessionUser.email).trim().toLowerCase()) {
        return json({ error: 'Email does not match this account.' }, 400);
      }
      if (!currentPassword || !await verifyPassword(sessionUser.user_id, currentPassword)) return json({ error: 'Current password is incorrect.' }, 401);

      clearRateLimit(rateLimitKey);
      deleteAccountData.immediate(sessionUser.user_id);
      revalidateConnections();
      return jsonWithCookie({ ok: true }, clearSessionCookie());
    }

    // POST /api/auth/register
    if (url.pathname === '/api/auth/register' && request.method === 'POST') {
      if (!allowRegistration) return json({ error: 'Registration is disabled.' }, 403);
      const rateLimitKey = `register:${server.requestIP(request)?.address || 'unknown'}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const body = parsed.body;
      const email = boundedString(body?.email, 254)?.trim().toLowerCase() || '';
      const firstName = boundedString(body?.firstName, 50)?.trim() || '';
      const lastName = boundedString(body?.lastName, 50)?.trim() || '';
      const password = boundedString(body?.password) || '';

      const emailError = validateEmail(email);
      if (emailError) return json({ error: emailError }, 400);
      const firstNameError = validateFirstName(firstName);
      if (firstNameError) return json({ error: firstNameError }, 400);
      if (lastName.length > 50) return json({ error: 'Last name must be 50 characters or fewer.' }, 400);
      if (!password) return json({ error: 'Password is required.' }, 400);
      if (password.length < 12) {
        return json({ error: 'Password must be at least 12 characters.' }, 400);
      }

      const existing = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
      if (existing) {
        return json({ error: 'An account with this email already exists.' }, 409);
      }

      const hash = await Bun.password.hash(password, { algorithm: 'argon2id' });
      const userId = crypto.randomUUID();
      const homeBoardId = createId();
      db.transaction(() => {
        const v2 = isV2Storage();
        db.query('INSERT INTO users (id, email, first_name, last_name, password_hash, home_board_id) VALUES (?, ?, ?, ?, ?, ?)').run(userId, email, firstName, lastName || null, hash, homeBoardId);
        if (v2) {
          db.query("INSERT INTO boards_v2 (id, owner_user_id, kind, title) VALUES (?, ?, 'home', 'Home'), (?, ?, 'unsorted', 'Unsorted')").run(homeBoardId, userId, `${userId}:unsorted`, userId);
          db.query("INSERT INTO board_id_map (user_id, legacy_kind, legacy_id, new_id) VALUES (?, 'board', 'home', ?), (?, 'board', 'unsorted', ?)").run(userId, homeBoardId, userId, `${userId}:unsorted`);
        } else {
          const insertBoard = db.query('INSERT INTO boards (id, user_id, kind, title) VALUES (?, ?, ?, ?)');
          insertBoard.run('home', userId, 'home', 'Home');
          insertBoard.run('unsorted', userId, 'unsorted', 'Unsorted');
        }
      }).immediate();

      const { cookie } = createSession(userId);
      return jsonWithCookie({ ok: true, username: firstName, firstName, lastName, email, settings: structuredClone(DEFAULT_SETTINGS), homeBoardId }, cookie, 201);
    }

    // POST /api/auth/login
    if (url.pathname === '/api/auth/login' && request.method === 'POST') {
      const rateLimitKey = `login:${server.requestIP(request)?.address || 'unknown'}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const body = parsed.body;
      const email = boundedString(body?.email, 254)?.trim().toLowerCase() || '';
      const password = boundedString(body?.password) || '';

      const emailError = validateEmail(email);
      if (emailError) return json({ error: emailError }, 400);
      if (!password) return json({ error: 'Password is required.' }, 400);

      const user = db
        .query('SELECT id, email, first_name, last_name, password_hash, home_board_id, settings_json FROM users WHERE email = ? COLLATE NOCASE AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = users.id) LIMIT 1')
        .get(email);

      if (!user) {
        return json({ error: 'Invalid email or password.' }, 401);
      }

      const valid = await Bun.password.verify(password, user.password_hash);
      if (!valid) {
        return json({ error: 'Invalid email or password.' }, 401);
      }

      const { cookie } = createSession(user.id);
      return jsonWithCookie({
        ok: true,
        username: user.first_name,
        firstName: user.first_name,
        lastName: user.last_name || '',
        email: user.email,
        settings: parseSettings(user.settings_json),
        homeBoardId: user.home_board_id || ensureHomeBoardId(user.id)
      }, cookie);
    }

    // POST /api/auth/logout
    if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
      const cookies = parseCookies(request.headers.get('cookie'));
      const token = cookies['session'];
      if (token) {
        const sessionHash = createHash('sha256').update(token).digest('hex');
        db.query('DELETE FROM sessions WHERE id = ?').run(sessionHash);
        revalidateConnections();
      }
      return jsonWithCookie({ ok: true }, clearSessionCookie());
    }

    // ── Board routes (auth-protected) ────────────────────────────────────────

    if (url.pathname === '/api/shared-boards' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (!isV2Storage() || !db.query('SELECT sharing_enabled FROM migration_control WHERE id = 1').get()?.sharing_enabled) return json({ boards: [] });
      return json({ boards: listSharedBoards(user.user_id) });
    }

    const sharedMatch = url.pathname.match(/^\/api\/shared-boards\/([^/]+)$/);
    if (sharedMatch && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (!isV2Storage() || !db.query('SELECT sharing_enabled FROM migration_control WHERE id = 1').get()?.sharing_enabled) return json({ error: 'Sharing is not enabled.' }, 503);
      const decoded = safeDecodeURIComponent(sharedMatch[1]);
      const payload = db.transaction(() => {
        const access = decoded && getBoardAccess(user.user_id, decoded);
        if (!access) return null;
        return getSharedBoardPayload(user.user_id, access);
      })();
      if (!payload) return json({ error: 'Board was not found.' }, 404);
      return json(payload);
    }

    const membersMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/members$/);
    if (membersMatch && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const decoded = safeDecodeURIComponent(membersMatch[1]);
      const access = decoded && resolveBoardForUser(user.user_id, decoded);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (!isV2Storage() || !db.query('SELECT sharing_enabled FROM migration_control WHERE id = 1').get()?.sharing_enabled) return json({ error: 'Sharing is not enabled.' }, 503);
      const rows = db.query(`SELECT m.user_id AS userId, u.email, u.first_name AS firstName, u.last_name AS lastName, m.role, m.created_at AS createdAt
        FROM board_members m JOIN users u ON u.id = m.user_id WHERE m.board_id = ? AND m.revoked_at IS NULL ORDER BY m.created_at`).all(access.boardId);
      const pending = db.query(`SELECT id, email, role, expires_at AS expiresAt, created_at AS createdAt FROM board_invites
        WHERE board_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND datetime(expires_at) > datetime('now') ORDER BY created_at`).all(access.boardId);
      return json({ members: rows, pendingInvites: pending });
    }

    if (membersMatch && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (!isV2Storage() || !db.query('SELECT sharing_enabled FROM migration_control WHERE id = 1').get()?.sharing_enabled) return json({ error: 'Sharing is not enabled.' }, 503);
      const decoded = safeDecodeURIComponent(membersMatch[1]);
      const access = decoded && resolveBoardForUser(user.user_id, decoded);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      const board = db.query('SELECT * FROM boards_v2 WHERE id = ?').get(access.boardId);
      if (!isShareable(board)) return json({ error: 'This board cannot be shared.' }, 400);
      const parsed = await readJson(request); if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const email = boundedString(parsed.body?.email, 254)?.trim().toLowerCase() || '';
      if (isRateLimited(`invite:${user.user_id}`)) return json({ error: 'Too many invitations. Try again later.' }, 429);
      const role = parsed.body?.role === undefined ? 'viewer' : parsed.body.role;
      if (!['viewer', 'editor'].includes(role)) return json({ error: 'Role must be viewer or editor.' }, 400);
      if (validateEmail(email)) return json({ error: 'A valid email is required.' }, 400);
      const inviteUser = db.query('SELECT id, email FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
      const token = randomBytes(16).toString('base64url');
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const inviteId = createId();
      db.transaction(() => {
        db.query("UPDATE board_invites SET revoked_at = CURRENT_TIMESTAMP WHERE board_id = ? AND email = ? AND accepted_at IS NULL AND revoked_at IS NULL").run(access.boardId, email);
        db.query(`INSERT INTO board_invites (id, board_id, email, invited_user_id, role, token_hash, invited_by, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '+7 days'))`).run(inviteId, access.boardId, email, inviteUser?.id || null, role, tokenHash, user.user_id);
      }).immediate();
      return json({ ok: true, inviteId, inviteToken: token, sharedBoardId: access.boardId });
    }

    const memberAction = url.pathname.match(/^\/api\/boards\/([^/]+)\/members\/([^/]+)$/);
    if (memberAction && request.method === 'DELETE') {
      const user = getSessionUser(request); if (!user) return json({ error: 'Unauthorized' }, 401);
      const boardKey = safeDecodeURIComponent(memberAction[1]); const memberId = safeDecodeURIComponent(memberAction[2]);
      const access = boardKey && resolveBoardForUser(user.user_id, boardKey);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (!isV2Storage() || !db.query('SELECT sharing_enabled FROM migration_control WHERE id = 1').get()?.sharing_enabled) return json({ error: 'Sharing is not enabled.' }, 503);
      db.query('UPDATE board_members SET revoked_at = CURRENT_TIMESTAMP WHERE board_id = ? AND user_id = ?').run(access.boardId, memberId);
      revalidateConnections();
      return json({ ok: true });
    }

    const inviteAction = url.pathname.match(/^\/api\/boards\/([^/]+)\/invites\/([^/]+)$/);
    if (inviteAction && inviteAction[1] && request.method === 'DELETE') {
      const user = getSessionUser(request); if (!user) return json({ error: 'Unauthorized' }, 401);
      const boardKey = safeDecodeURIComponent(inviteAction[1]); const inviteId = safeDecodeURIComponent(inviteAction[2]);
      const access = boardKey && resolveBoardForUser(user.user_id, boardKey);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (!isV2Storage() || !db.query('SELECT sharing_enabled FROM migration_control WHERE id = 1').get()?.sharing_enabled) return json({ error: 'Sharing is not enabled.' }, 503);
      db.query('UPDATE board_invites SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND board_id = ? AND accepted_at IS NULL').run(inviteId, access.boardId);
      return json({ ok: true });
    }

    if (memberAction && request.method === 'PATCH') {
      const user = getSessionUser(request); if (!user) return json({ error: 'Unauthorized' }, 401);
      const boardKey = safeDecodeURIComponent(memberAction[1]); const memberId = safeDecodeURIComponent(memberAction[2]);
      const access = boardKey && resolveBoardForUser(user.user_id, boardKey);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (!isV2Storage() || !db.query('SELECT sharing_enabled FROM migration_control WHERE id = 1').get()?.sharing_enabled) return json({ error: 'Sharing is not enabled.' }, 503);
      const parsed = await readJson(request); if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const role = parsed.body?.role;
      if (!['viewer', 'editor'].includes(role)) return json({ error: 'Role must be viewer or editor.' }, 400);
      const updated = db.query('UPDATE board_members SET role = ?, revoked_at = NULL WHERE board_id = ? AND user_id = ?').run(role, access.boardId, memberId);
      if (!updated.changes) return json({ error: 'Member was not found.' }, 404);
      revalidateConnections();
      return json({ ok: true });
    }

    if (url.pathname === '/api/invites/accept' && request.method === 'POST') {
      const user = getSessionUser(request); if (!user) return json({ error: 'Unauthorized' }, 401);
      if (!isV2Storage() || !db.query('SELECT sharing_enabled FROM migration_control WHERE id = 1').get()?.sharing_enabled) return json({ error: 'Sharing is not enabled.' }, 503);
      if (isRateLimited(`accept-invite:${user.user_id}`)) return json({ error: 'Too many attempts. Try again later.' }, 429);
      const parsed = await readJson(request); if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const token = boundedString(parsed.body?.token, 256) || '';
      const requestedBoardId = parsed.body?.boardId === undefined ? null : boundedString(parsed.body.boardId, 128);
      if (parsed.body?.boardId !== undefined && !requestedBoardId) return json({ error: 'Invite is invalid or expired.' }, 400);
      const hash = createHash('sha256').update(token).digest('hex');
      let acceptedBoardId;
      try {
        db.transaction(() => {
          const invite = db.query("SELECT * FROM board_invites WHERE token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL AND datetime(expires_at) > datetime('now')").get(hash);
          const currentUser = db.query('SELECT email FROM users WHERE id = ?').get(user.user_id);
          if (!invite || (requestedBoardId !== null && requestedBoardId !== invite.board_id) || invite.invited_user_id !== user.user_id || !currentUser || String(currentUser.email).trim().toLowerCase() !== String(invite.email).trim().toLowerCase()) throw new Error('invalid');
          const board = db.query("SELECT kind FROM boards_v2 WHERE id = ? AND owner_user_id IS NOT NULL").get(invite.board_id);
          if (!board || board.kind !== 'board' || !['viewer', 'editor'].includes(invite.role)) throw new Error('invalid');
          const updated = db.query("UPDATE board_invites SET accepted_at = CURRENT_TIMESTAMP WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL").run(invite.id);
          if (updated.changes !== 1) throw new Error('invalid');
          db.query('INSERT INTO board_members (board_id, user_id, role, added_by) VALUES (?, ?, ?, ?) ON CONFLICT(board_id, user_id) DO UPDATE SET role = excluded.role, revoked_at = NULL').run(invite.board_id, user.user_id, invite.role, invite.invited_by);
          acceptedBoardId = invite.board_id;
        }).immediate();
      } catch (error) {
        if (error.message === 'invalid') return json({ error: 'Invite is invalid or expired.' }, 400);
        throw error;
      }
      revalidateConnections();
      return json({ ok: true, boardId: acceptedBoardId });
    }

    const operationsMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/operations$/);
    const sharedOperationsMatch = url.pathname.match(/^\/api\/shared-boards\/([^/]+)\/operations$/);
    if ((operationsMatch || sharedOperationsMatch) && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (sharedOperationsMatch && (!isV2Storage() || !db.query('SELECT sharing_enabled FROM migration_control WHERE id = 1').get()?.sharing_enabled)) return json({ error: 'Sharing is not enabled.' }, 503);
      const parsed = await readJson(request, MAX_REQUEST_BYTES);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const decoded = safeDecodeURIComponent((operationsMatch || sharedOperationsMatch)[1]);
      if (decoded === null) return json({ error: 'Invalid board id encoding.' }, 400);
      try {
        return json(applyBoardOperations(user.user_id, decoded, parsed.body, { shared: Boolean(sharedOperationsMatch) }));
      } catch (error) {
        if (error?.status) return json({ error: error.message, details: error.details }, error.status);
        throw error;
      }
    }

    const boardMatch = url.pathname.match(/^\/api\/boards\/([^/]+)$/);

    if (boardMatch) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const { user_id: userId } = user;
      const homeBoardId = user.home_board_id || ensureHomeBoardId(userId);

      const decodedBoardId = safeDecodeURIComponent(boardMatch[1]);
      if (decodedBoardId === null) return json({ error: 'Invalid board id encoding.' }, 400);
      const boardId = normalizeBoardId(decodedBoardId, homeBoardId);
      const boardIdError = validateBoardId(boardId);
      if (boardIdError) return json({ error: boardIdError }, 400);

      // This namespace accepts only the signed-in owner's account-local alias.
      // Shared stable IDs use /api/shared-boards/:id.
      const ownerMap = isV2Storage() ? db.query("SELECT new_id FROM board_id_map WHERE user_id = ? AND legacy_kind = 'board' AND legacy_id = ?").get(userId, boardId) : null;
      const stableAccess = isV2Storage() ? (ownerMap && getBoardAccess(userId, ownerMap.new_id)) : null;
      if (isV2Storage() && (!stableAccess || stableAccess.role !== 'owner')) return json({ error: 'Board was not found.' }, 404);


      if (request.method === 'GET') {
        const payload = getBoardPayload(boardId, userId);
        return json({ ...payload, accessRole: 'owner', sharedBoardId: stableAccess?.boardId || null });
      }

      if (request.method === 'PUT') {
        return json({ error: 'Snapshot writes have been retired. Use versioned operations.' }, 410);
      }

      return json({ error: 'Method not allowed.' }, 405);
    }

    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found.' }, 404);

    return serveStatic(url.pathname);
  },
  websocket: {
    maxPayloadLength: MAX_WEBSOCKET_MESSAGE_BYTES,
    backpressureLimit: WEBSOCKET_BACKPRESSURE_LIMIT,
    closeOnBackpressureLimit: true,
    idleTimeout: WEBSOCKET_HEARTBEAT_SECONDS * 2,
    open(socket) { handleRealtimeOpen(socket); },
    message(socket, message) { handleRealtimeMessage(socket, message); },
    close(socket) { handleRealtimeClose(socket); }
  },
  error(error) {
    console.error(error);
    return json({ error: 'Internal server error.' }, 500);
  }
});

console.log(`Milaboard server listening on http://localhost:${port}`);
