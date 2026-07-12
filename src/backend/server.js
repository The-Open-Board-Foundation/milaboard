import { existsSync } from 'node:fs';
import { isAbsolute, join, normalize, relative } from 'node:path';
import { Database } from 'bun:sqlite';
import { createId } from '../shared/id.js';
import { validateBoardId, validateBoardItems, validateEmail, validateFirstName } from './validation.js';

// Default board node accent color used whenever a board has no explicit color set.
const DEFAULT_BOARD_COLOR = '#dc9393';

const port = Number(Bun.env.PORT || 4000);
const isProduction = Bun.env.NODE_ENV === 'production';
const publicRoot = join(import.meta.dir, '../../dist');
const dbPath = join(import.meta.dir, '../../milaboard.sqlite');
const db = new Database(dbPath);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');
const MAX_REQUEST_BYTES = 10 * 1024 * 1024;
const MAX_AUTH_REQUEST_BYTES = 64 * 1024;

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

// Create tables that are safe for both fresh and existing databases
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS board_items (
    id TEXT PRIMARY KEY,
    parent_board_id TEXT NOT NULL,
    type TEXT NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    data TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

// Migrate: add user_id column if it doesn't exist yet (safe to run on every startup)
try {
  db.exec(`ALTER TABLE board_items ADD COLUMN user_id TEXT`);
} catch (error) {
  if (!String(error?.message).includes('duplicate column name')) throw error;
}

// Migrate: per-account home board id (used in URLs instead of a shared constant)
try {
  db.exec(`ALTER TABLE users ADD COLUMN home_board_id TEXT`);
} catch (error) {
  if (!String(error?.message).includes('duplicate column name')) throw error;
}

// Migrate username-based accounts to email + first-name identities. The old
// username column remains for backwards-compatible databases.
try {
  db.exec(`ALTER TABLE users ADD COLUMN email TEXT COLLATE NOCASE`);
} catch (error) {
  if (!String(error?.message).includes('duplicate column name')) throw error;
}
try {
  db.exec(`ALTER TABLE users ADD COLUMN first_name TEXT`);
} catch (error) {
  if (!String(error?.message).includes('duplicate column name')) throw error;
}
try {
  db.exec(`ALTER TABLE users ADD COLUMN last_name TEXT`);
} catch (error) {
  if (!String(error?.message).includes('duplicate column name')) throw error;
}
try {
  db.exec(`ALTER TABLE users ADD COLUMN settings_json TEXT NOT NULL DEFAULT '{}'`);
} catch (error) {
  if (!String(error?.message).includes('duplicate column name')) throw error;
}
db.exec(`
  UPDATE users
  SET email = CASE WHEN instr(username, '@') > 0 THEN username ELSE username || '@milaboard.local' END
  WHERE email IS NULL OR trim(email) = '';
  UPDATE users SET first_name = username WHERE first_name IS NULL OR trim(first_name) = '';
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email COLLATE NOCASE);
`);

// Indexes (safe with IF NOT EXISTS)
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_board_items_parent
    ON board_items(parent_board_id, position);

  CREATE INDEX IF NOT EXISTS idx_board_items_user
    ON board_items(user_id, parent_board_id, position);

  CREATE INDEX IF NOT EXISTS idx_sessions_user
    ON sessions(user_id);
`);

// Expired sessions are only filtered at read time, so purge them here (and on
// every new session) to keep rows from accumulating forever.
const purgeExpiredSessions = () =>
  db.query(`DELETE FROM sessions WHERE datetime(expires_at) <= datetime('now')`).run();
purgeExpiredSessions();



// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });

const jsonWithCookie = (body, cookie, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': cookie
    }
  });

const serveStatic = async (pathname) => {
  const requestedPath = pathname === '/' ? '/index.html' : pathname;
  const filePath = normalize(join(publicRoot, requestedPath));

  const relativePath = relative(publicRoot, filePath);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    return new Response('Forbidden', { status: 403 });
  }

  if (existsSync(filePath)) {
    return new Response(Bun.file(filePath));
  }

  const appShell = join(publicRoot, 'index.html');
  if (existsSync(appShell)) {
    return new Response(Bun.file(appShell));
  }

  return new Response('Frontend build not found. Run `bun run build` first.', { status: 404 });
};

const readJson = async (request, maxBytes = MAX_AUTH_REQUEST_BYTES) => {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > maxBytes) return { error: 'Request payload is too large.', status: 413 };

  try {
    if (!request.body) return { body: null };
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return { error: 'Request payload is too large.', status: 413 };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { body: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { error: 'Malformed JSON body.', status: 400 };
  }
};

const safeDecodeURIComponent = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
};

const parseCookies = (cookieHeader) => {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k) cookies[k.trim()] = rest.join('=').trim();
  }
  return cookies;
};

const SESSION_DAYS = 30;
const DEFAULT_SETTINGS = {
  user: {
    avatarEmoji: '✨',
    avatarColor: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)',
    initials: 'MU'
  },
  canvas: { snapToGrid: true, gridSize: 24, gridStyle: 'dots', boardBackgroundColor: null },
  themeMode: 'system'
};

const parseSettings = (value) => {
  try {
    const parsed = JSON.parse(value || '{}');
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      user: { ...DEFAULT_SETTINGS.user, ...(parsed.user || {}) },
      canvas: { ...DEFAULT_SETTINGS.canvas, ...(parsed.canvas || {}) }
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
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
  const expires = sessionExpiryDate();
  db.query('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expires.toISOString());
  return { token, cookie: makeSessionCookie(token, expires) };
};

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------

const getSessionUser = (request) => {
  const cookies = parseCookies(request.headers.get('cookie'));
  const token = cookies['session'];
  if (!token) return null;

  const row = db
    .query(`
      SELECT s.user_id, u.username, u.email, u.first_name, u.last_name, u.home_board_id, u.settings_json
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND datetime(s.expires_at) > datetime('now')
      LIMIT 1
    `)
    .get(token);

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
  if (hits.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    authAttempts.set(key, hits);
    return true;
  }
  hits.push(now);
  authAttempts.set(key, hits);
  return false;
};

const clearRateLimit = (key) => authAttempts.delete(key);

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

const getBoardTitle = (boardId, userId) => {
  if (boardId === 'home') return 'Home';
  const row = db
    .query('SELECT data FROM board_items WHERE id = ? AND type = ? AND user_id = ? LIMIT 1')
    .get(boardId, 'board', userId);
  if (!row) return 'Board';
  try {
    return JSON.parse(row.data).label || 'Board';
  } catch {
    return 'Board';
  }
};

const getBreadcrumbs = (boardId, userId) => {
  const crumbs = [{ id: 'home', title: 'Home', color: null, icon: 'home' }];
  if (boardId === 'home') return crumbs;

  // One recursive query instead of one lookup per ancestor. The depth cap
  // doubles as the cycle guard.
  const rows = db
    .query(`
      WITH RECURSIVE chain(id, parent_board_id, data, depth) AS (
        SELECT id, parent_board_id, data, 0
        FROM board_items WHERE id = ? AND type = 'board' AND user_id = ?
        UNION ALL
        SELECT b.id, b.parent_board_id, b.data, c.depth + 1
        FROM board_items b
        JOIN chain c ON b.id = c.parent_board_id
        WHERE b.type = 'board' AND b.user_id = ? AND c.depth < 32
      )
      SELECT id, data FROM chain ORDER BY depth DESC
    `)
    .all(boardId, userId, userId);

  for (const row of rows) {
    let data = {};
    try {
      data = JSON.parse(row.data);
    } catch {}

    crumbs.push({
      id: row.id,
      title: data.label || 'Board',
      color: data.color || DEFAULT_BOARD_COLOR,
      icon: data.icon || 'pen'
    });
  }

  if (crumbs[crumbs.length - 1]?.id !== boardId) {
    crumbs.push({ id: boardId, title: getBoardTitle(boardId, userId), color: DEFAULT_BOARD_COLOR, icon: 'pen' });
  }

  return crumbs;
};

const getChildCounts = (boardIds, userId) => {
  if (!boardIds.length) return {};
  const placeholders = boardIds.map(() => '?').join(',');
  const rows = db
    .query(`SELECT parent_board_id, COUNT(*) AS count FROM board_items WHERE type != 'arrow' AND user_id = ? AND parent_board_id IN (${placeholders}) GROUP BY parent_board_id`)
    .all(userId, ...boardIds);
  return Object.fromEntries(rows.map((row) => [row.parent_board_id, row.count]));
};

const getBoardPayload = (boardId, userId) => {
  const items = db
    .query('SELECT id, type, x, y, data FROM board_items WHERE parent_board_id = ? AND user_id = ? ORDER BY position ASC')
    .all(boardId, userId)
    .map((row) => ({
      id: row.id,
      type: row.type,
      x: row.x,
      y: row.y,
      data: JSON.parse(row.data)
    }));

  const boardIds = items.filter((item) => item.type === 'board').map((item) => item.id);
  // Shortcuts show the TARGET board's card count, not their own (they have none)
  items.filter((item) => item.type === 'shortcut' && item.data?.targetBoardId).forEach((item) => {
    boardIds.push(item.data.targetBoardId);
  });
  // Boards (and board shortcuts) nested inside column cards need child counts too
  items.filter((item) => item.type === 'column').forEach((item) => {
    (item.data.cards || []).forEach((card) => {
      if (card.type === 'board') boardIds.push(card.id);
      if (card.type === 'shortcut' && card.data?.targetBoardId) boardIds.push(card.data.targetBoardId);
    });
  });
  const childCounts = getChildCounts(boardIds, userId);

  return {
    boardId,
    breadcrumbs: getBreadcrumbs(boardId, userId),
    childCounts,
    items
  };
};

const saveBoardItems = db.transaction((boardId, userId, items) => {
  // Item ids are global primary keys in databases created by older versions.
  // Never let OR REPLACE transfer an item between accounts.
  const findOwner = db.query('SELECT user_id FROM board_items WHERE id = ? LIMIT 1');
  for (const item of items) {
    const existing = findOwner.get(item.id);
    if (existing && existing.user_id !== userId) {
      const error = Object.assign(new Error('An item id conflicts with another account.'), { status: 409 });
      throw error;
    }
  }
  db.query('DELETE FROM board_items WHERE parent_board_id = ? AND user_id = ?').run(boardId, userId);
  // OR REPLACE: an item moved to another board (e.g. Unsorted) may still have
  // its row under the old parent until that board's own save lands — the two
  // debounced saves can arrive in either order.
  const insert = db.query(`
    INSERT OR REPLACE INTO board_items (id, user_id, parent_board_id, type, x, y, data, position, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `);

  items.forEach((item, index) => {
    insert.run(
      item.id,
      userId,
      boardId,
      item.type,
      Number(item.x || 0),
      Number(item.y || 0),
      JSON.stringify(item.data || {}),
      index
    );
  });
});

// board_items predates the users table relationship and therefore has no
// foreign-key cascade. Keep all account cleanup in one atomic transaction.
const deleteAccountData = db.transaction((userId) => {
  db.query('DELETE FROM board_items WHERE user_id = ?').run(userId);
  db.query('DELETE FROM sessions WHERE user_id = ?').run(userId);
  db.query('DELETE FROM users WHERE id = ?').run(userId);
});

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

Bun.serve({
  port,
  async fetch(request, server) {
    const url = new URL(request.url);

    // ── Health ──────────────────────────────────────────────────────────────
    if (url.pathname === '/api/health') {
      return json({
        ok: true,
        app: 'milaboard',
        mode: isProduction ? 'production' : 'development'
      });
    }

    if (url.pathname === '/api/config') {
      return json({
        appName: 'Milaboard',
        selfHosted: true
      });
    }

    // Fetch link metadata on the server so the browser can preview pages that
    // do not expose CORS headers. This is intentionally limited to public web
    // URLs and a small response body to avoid turning the endpoint into a proxy.
    if (url.pathname === '/api/link-preview' && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      let target;
      try {
        target = new URL(String(parsed.body?.url || '').trim());
        if (!['http:', 'https:'].includes(target.protocol)) throw new Error();
        if (['localhost', '127.0.0.1', '0.0.0.0', '::1'].includes(target.hostname) || target.hostname.endsWith('.local')) throw new Error();
      } catch {
        return json({ error: 'Only public HTTP and HTTPS links can be previewed.' }, 400);
      }

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 7_000);
        const response = await fetch(target, { signal: controller.signal, headers: { 'User-Agent': 'Milaboard Link Preview/1.0', Accept: 'text/html,application/xhtml+xml' }, redirect: 'follow' });
        clearTimeout(timeout);
        const body = (await response.text()).slice(0, 1_000_000);
        const readMeta = (property) => {
          const match = body.match(new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']*)["']`, 'i')) || body.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${property}["']`, 'i'));
          return match?.[1]?.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() || '';
        };
        const title = readMeta('og:title') || body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim() || target.hostname;
        const description = readMeta('og:description') || readMeta('description');
        const image = readMeta('og:image');
        const icon = readMeta('og:logo') || new URL('/favicon.ico', target).href;
        return json({ title, description, image, icon, siteName: readMeta('og:site_name') || target.hostname.replace(/^www\./, '') });
      } catch {
        return json({ error: 'The link could not be previewed.' }, 502);
      }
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
      const firstName = String(parsed.body?.firstName ?? user.first_name).trim();
      const lastName = String(parsed.body?.lastName ?? user.last_name ?? '').trim();
      const email = String(parsed.body?.email ?? user.email).trim().toLowerCase();
      const firstNameError = validateFirstName(firstName);
      if (firstNameError) return json({ error: firstNameError }, 400);
      if (lastName.length > 50) return json({ error: 'Last name must be 50 characters or fewer.' }, 400);
      const emailError = validateEmail(email);
      if (emailError) return json({ error: emailError }, 400);
      const existing = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE AND id != ? LIMIT 1').get(email, user.user_id);
      if (existing) return json({ error: 'An account with this email already exists.' }, 409);
      db.query('UPDATE users SET first_name = ?, last_name = ?, email = ?, username = ? WHERE id = ?')
        .run(firstName, lastName || null, email, email, user.user_id);
      return json({ ok: true, username: firstName, firstName, lastName, email });
    }

    // PUT /api/account/password: change the password after verifying the
    // current one. Hashing happens only after all inexpensive validation.
    if (url.pathname === '/api/account/password' && request.method === 'PUT') {
      const sessionUser = getSessionUser(request);
      if (!sessionUser) return json({ error: 'Unauthorized' }, 401);

      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const currentPassword = String(parsed.body?.currentPassword || '');
      const newPassword = String(parsed.body?.newPassword || '');
      if (!currentPassword) return json({ error: 'Current password is required.' }, 400);
      if (currentPassword.length > 128) return json({ error: 'Current password is invalid.' }, 400);
      if (newPassword.length < 6) return json({ error: 'New password must be at least 6 characters.' }, 400);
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

      const passwordHash = await Bun.password.hash(newPassword, { algorithm: 'bcrypt', cost: 10 });
      db.query('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, sessionUser.user_id);
      const currentSessionId = parseCookies(request.headers.get('cookie')).session;
      db.query('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(sessionUser.user_id, currentSessionId);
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
      const password = body?.password || '';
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

      clearRateLimit(rateLimitKey);

      return json({ ok: true });
    }

    // DELETE /api/account: permanently remove the authenticated account and
    // all data it owns. The user must repeat the account's exact email address.
    if (url.pathname === '/api/account' && request.method === 'DELETE') {
      const sessionUser = getSessionUser(request);
      if (!sessionUser) return json({ error: 'Unauthorized' }, 401);

      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const email = String(parsed.body?.email || '').trim().toLowerCase();
      if (!email) return json({ error: 'Email is required.' }, 400);

      const rateLimitKey = `delete-account:${sessionUser.user_id}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }

      if (email !== String(sessionUser.email).trim().toLowerCase()) {
        return json({ error: 'Email does not match this account.' }, 400);
      }

      clearRateLimit(rateLimitKey);
      deleteAccountData(sessionUser.user_id);
      return jsonWithCookie({ ok: true }, clearSessionCookie());
    }

    // POST /api/auth/register
    if (url.pathname === '/api/auth/register' && request.method === 'POST') {
      const rateLimitKey = `register:${server.requestIP(request)?.address || 'unknown'}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const body = parsed.body;
      const email = (body?.email || '').trim().toLowerCase();
      const firstName = (body?.firstName || '').trim();
      const lastName = (body?.lastName || '').trim();
      const password = body?.password || '';

      const emailError = validateEmail(email);
      if (emailError) return json({ error: emailError }, 400);
      const firstNameError = validateFirstName(firstName);
      if (firstNameError) return json({ error: firstNameError }, 400);
      if (lastName.length > 50) return json({ error: 'Last name must be 50 characters or fewer.' }, 400);
      if (!password) return json({ error: 'Password is required.' }, 400);
      if (password.length < 6) {
        return json({ error: 'Password must be at least 6 characters.' }, 400);
      }

      const existing = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
      if (existing) {
        return json({ error: 'An account with this email already exists.' }, 409);
      }

      const hash = await Bun.password.hash(password, { algorithm: 'bcrypt', cost: 10 });
      const userId = crypto.randomUUID();
      const homeBoardId = createId();
      db.query('INSERT INTO users (id, username, email, first_name, last_name, password_hash, home_board_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(userId, email, email, firstName, lastName || null, hash, homeBoardId);

      // Claim any un-owned board items (migration for existing data)
      db.query(`UPDATE board_items SET user_id = ? WHERE user_id IS NULL`).run(userId);

      const { cookie } = createSession(userId);
      clearRateLimit(rateLimitKey);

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
      const email = (body?.email || '').trim().toLowerCase();
      const password = body?.password || '';

      const emailError = validateEmail(email);
      if (emailError) return json({ error: emailError }, 400);
      if (!password) return json({ error: 'Password is required.' }, 400);

      const user = db
        .query('SELECT id, email, first_name, last_name, password_hash, home_board_id, settings_json FROM users WHERE email = ? COLLATE NOCASE LIMIT 1')
        .get(email);

      if (!user) {
        return json({ error: 'Invalid email or password.' }, 401);
      }

      const valid = await Bun.password.verify(password, user.password_hash);
      if (!valid) {
        return json({ error: 'Invalid email or password.' }, 401);
      }

      const { cookie } = createSession(user.id);
      clearRateLimit(rateLimitKey);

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
        db.query('DELETE FROM sessions WHERE id = ?').run(token);
      }
      return jsonWithCookie({ ok: true }, clearSessionCookie());
    }

    // ── Board routes (auth-protected) ────────────────────────────────────────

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

      if (request.method === 'GET') {
        return json(getBoardPayload(boardId, userId));
      }

      if (request.method === 'PUT') {
        const parsed = await readJson(request, MAX_REQUEST_BYTES);
        if (parsed.error) return json({ error: parsed.error }, parsed.status);
        const body = parsed.body;
        const validationError = validateBoardItems(body?.items);
        if (validationError) return json({ error: validationError }, 400);
        try {
          saveBoardItems(boardId, userId, body.items);
        } catch (error) {
          if (error?.status) return json({ error: error.message }, error.status);
          throw error;
        }
        return json(getBoardPayload(boardId, userId));
      }

      return json({ error: 'Method not allowed.' }, 405);
    }

    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found.' }, 404);

    return serveStatic(url.pathname);
  }
});

console.log(`Milaboard server listening on http://localhost:${port}`);
