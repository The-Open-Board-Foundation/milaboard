import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from '../config';
import { db } from '../database/connection';
import { readJson } from '../http/request';
import { json } from '../http/responses';
import { parseCookies } from '../http/cookies';
import { createRateLimiter } from '../http/rateLimit';
import { validateEmail, validateFirstName } from '../validation';
import { deleteAccountData, insertAccount } from '../auth/account.service';
import { removeOwnerAttachmentFiles } from '../files/attachment.service';
import { publishSearchAccessChanges, revalidateConnections } from '../boards/realtime';
import { REGISTRATION_MODES } from './admin-store';
import { adminStore } from './admin-instance';
import { ADMIN_PAGE } from './admin-page';
import { archivePath, backupStatus, deleteArchive, runBackup, saveBackupSettings, testRemote } from '../backup/backup.service';
import { startRestore } from '../backup/restore.service';
import { parseBackupSettings, defaultBackupSettings } from '../backup/backup-config';
import { getGitHubAdminStatus, saveGitHubAdminSettings, validateGitHubRedirectUri } from '../integrations/github-config';
import { importPKCS8 } from 'jose';
import {
  getAppleAdminStatus, getGoogleAdminStatus, getSmtpAdminStatus, saveAppleAdminSettings, saveGoogleAdminSettings,
  saveSmtpAdminSettings, validateAppleRedirectUri, validateGoogleRedirectUri
} from '../integrations/sign-in-config';

const SESSION_COOKIE = 'milaboard_admin';
const SESSION_MS = 8 * 60 * 60_000;
const RATE_WINDOW_MS = 5 * 60_000;
const RATE_MAX = 10;
const MIN_ADMIN_PASSWORD = 12;
const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
};

const digest = (value: string) => createHash('sha256').update(value).digest();
type PanelSession = { expires: number; actor: string; userId: string | null };
const sessions = new Map<string, PanelSession>();
// Name shown in the audit log when someone signs in with the operator password.
const OPERATOR = 'operator';
const { isLimited: rateLimited } = createRateLimiter(RATE_WINDOW_MS, RATE_MAX, 1000);
let dummy: Promise<string> | null = null;
const dummyHash = () => dummy ??= Bun.password.hash(randomBytes(16).toString('hex'), { algorithm: 'argon2id' });
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

// An address like 192.168.1.20 is safe to accept. DNS rebinding attacks reach the
// panel under a host name, never under a plain IP address.
const isIpLiteral = (hostname: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || /^\[[0-9a-f:.]+\]$/i.test(hostname);

const allowedHostnames = () => new Set([
  ...loopback,
  ...(Bun.env.MILABOARD_ADMIN_ALLOWED_HOSTS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean)
]);

const activeSession = (request: Request): PanelSession | null => {
  const token = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
  const session = token ? sessions.get(token) : undefined;
  if (!token || !session) return null;
  if (session.expires <= Date.now()) { sessions.delete(token); return null; }
  // An account session ends when the account loses admin rights or is locked.
  if (session.userId && !accountMayAdminister(session.userId)) { sessions.delete(token); return null; }
  return session;
};

const dropPanelSessions = (userId: string) => {
  for (const [token, session] of sessions) if (session.userId === userId) sessions.delete(token);
};

const accountMayAdminister = (userId: string) => adminStore.isAdmin(userId)
  && Boolean(db.query('SELECT 1 FROM users WHERE id = ?').get(userId))
  && !db.query('SELECT 1 FROM account_security_locks WHERE user_id = ?').get(userId);

const cookie = (value: string, maxAgeSeconds: number, secure: boolean) =>
  `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;

const maskCode = (code: string) => code.replace(/^([A-Z0-9]{4})-.*-([A-Z0-9]{4})$/, '$1-****-$2');

const text = (value: unknown, max: number) => typeof value === 'string' && value.length <= max ? value : null;

const listUsers = () => {
  const admins = adminStore.adminIds();
  return db.query(`SELECT u.id, u.email, u.first_name, u.last_name, u.created_at,
    EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = u.id) AS locked,
    (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND datetime(s.expires_at) > datetime('now')) AS sessions,
    (SELECT COUNT(*) FROM boards_v2 b WHERE b.owner_user_id = u.id) AS boards
  FROM users u ORDER BY u.created_at DESC, u.email`).all().map((row: any) => ({ ...row, locked: Boolean(row.locked), admin: admins.has(row.id) }));
};

const validatePassword = (password: string | null) =>
  !password || password.length < 12 || password.length > 128 ? 'Password must have 12 to 128 characters.' : null;

const userDetail = (userId: string) => {
  const user = db.query(`SELECT u.id, u.email, u.first_name, u.last_name, u.created_at,
      (SELECT reason FROM account_security_locks l WHERE l.user_id = u.id) AS lock_reason,
      EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = u.id) AS locked
    FROM users u WHERE u.id = ?`).get(userId) as any;
  if (!user) return null;
  const files = db.query('SELECT COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes FROM attachments WHERE owner_user_id = ?').get(userId) as any;
  return {
    user: { ...user, locked: Boolean(user.locked), admin: adminStore.isAdmin(userId) },
    identities: db.query('SELECT provider, created_at FROM auth_identities WHERE user_id = ? ORDER BY provider').all(userId),
    sessions: db.query(`SELECT id, created_at, expires_at FROM sessions
      WHERE user_id = ? AND datetime(expires_at) > datetime('now') ORDER BY created_at DESC LIMIT 100`).all(userId),
    boards: db.query(`SELECT b.id, b.title, b.kind, b.trashed_at, b.updated_at,
        (SELECT COUNT(*) FROM board_members m WHERE m.board_id = b.id AND m.revoked_at IS NULL) AS members
      FROM boards_v2 b WHERE b.owner_user_id = ? AND b.container_mode = 'board'
      ORDER BY (b.kind = 'home') DESC, b.updated_at DESC LIMIT 200`).all(userId),
    boardCount: (db.query("SELECT COUNT(*) AS count FROM boards_v2 WHERE owner_user_id = ? AND container_mode = 'board'").get(userId) as any).count,
    shared: db.query(`SELECT b.id, b.title, o.email AS owner_email, m.role
      FROM board_members m JOIN boards_v2 b ON b.id = m.board_id JOIN users o ON o.id = b.owner_user_id
      WHERE m.user_id = ? AND m.revoked_at IS NULL AND b.trashed_at IS NULL ORDER BY b.title LIMIT 200`).all(userId),
    storage: { files: files.count, bytes: files.bytes, limitBytes: config.fileQuotaBytes }
  };
};

const fail = (message: string, status = 400) => json({ error: message }, status);

const handleApi = async (request: Request, url: URL, session: PanelSession) => {
  const actor = session.actor;
  const log = (action: string, target = '', detail = '') => adminStore.audit({ actor, action, target, detail });
  const { pathname } = url;
  const method = request.method;
  const readBody = async () => {
    const parsed = await readJson(request, 16 * 1024);
    return parsed.error ? { error: fail(parsed.error, parsed.status) } : { body: (parsed.body || {}) as any };
  };

  if (pathname === '/api/overview' && method === 'GET') {
    return json({
      registrationMode: adminStore.getRegistrationMode(),
      envRegistrationDefault: config.allowRegistration ? 'open' : 'closed',
      publicOrigin: config.publicOrigin,
      signedInAs: actor,
      users: listUsers(),
      codes: adminStore.listCodes()
    });
  }

  if (pathname === '/api/audit' && method === 'GET') {
    const before = Number(url.searchParams.get('before'));
    return json({ entries: adminStore.listAudit(100, Number.isInteger(before) && before > 0 ? before : null) });
  }

  if (pathname === '/api/backups' && method === 'GET') return json(backupStatus());

  if (pathname === '/api/backups/settings' && method === 'PUT') {
    const { body, error } = await readBody();
    if (error) return error;
    const secret = typeof body.secretAccessKey === 'string' && body.secretAccessKey.length <= 256 ? body.secretAccessKey.trim() : null;
    const saved = saveBackupSettings(body.settings, secret || null, body.clearSecret === true);
    if ('error' in saved) return fail(saved.error);
    const { settings } = saved;
    log('backup.settings', '', [
      settings.enabled ? settings.frequency + (settings.frequency === 'daily' || settings.frequency === 'weekly' ? ' at ' + settings.time + ' UTC' : '') : 'off',
      'keep ' + settings.keep,
      settings.remote.enabled ? 'cloud upload to ' + settings.remote.bucket : 'local only'
    ].join(', '));
    return json({ ok: true });
  }

  if (pathname === '/api/backups/run' && method === 'POST') {
    if (backupStatus().running) return fail('A backup is already running.', 409);
    void runBackup('manual', actor);
    return json({ ok: true }, 202);
  }

  if (pathname === '/api/backups/test' && method === 'POST') {
    const { body, error } = await readBody();
    if (error) return error;
    const parsed = parseBackupSettings({ ...body.settings, frequency: 'daily', keep: 14 }, defaultBackupSettings(false));
    if ('error' in parsed) return fail(parsed.error);
    const secret = typeof body.secretAccessKey === 'string' && body.secretAccessKey.length <= 256 ? body.secretAccessKey.trim() : null;
    const result = await testRemote(parsed.settings.remote, secret || null);
    log('backup.test', parsed.settings.remote.bucket, result.ok ? 'ok' : 'failed');
    return json(result);
  }

  const archiveMatch = pathname.match(/^\/api\/backups\/([A-Za-z0-9._-]{1,80})(\/download|\/restore)?$/);
  if (archiveMatch) {
    const name = archiveMatch[1]!;
    if (archiveMatch[2] === '/download' && method === 'GET') {
      const path = archivePath(name);
      if (!path) return fail('Archive not found.', 404);
      log('backup.download', name);
      const file = Bun.file(path);
      return new Response(file, { headers: {
        'Content-Type': 'application/gzip',
        'Content-Length': String(file.size),
        'Content-Disposition': 'attachment; filename="' + name + '"',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      } });
    }
    if (archiveMatch[2] === '/restore' && method === 'POST') {
      const { body, error } = await readBody();
      if (error) return error;
      if (body.confirm !== 'RESTORE') return fail('Type RESTORE to confirm.');
      const outcome = await startRestore(name, actor);
      return outcome.ok ? json({ ok: true }, 202) : fail(outcome.error, outcome.status);
    }
    if (!archiveMatch[2] && method === 'DELETE') {
      if (!deleteArchive(name)) return fail('Archive not found.', 404);
      log('backup.delete', name);
      return json({ ok: true });
    }
  }

  if (pathname === '/api/integrations/github' && method === 'GET') return json(getGitHubAdminStatus());

  if (pathname === '/api/integrations/github' && method === 'PUT') {
    const { body, error } = await readBody();
    if (error) return error;
    const field = (value: unknown, max: number) => value === undefined ? undefined : text(value, max)?.trim() ?? null;
    const clientId = field(body.clientId, 200);
    const clientSecret = field(body.clientSecret, 256);
    const redirectUri = field(body.redirectUri, 500);
    const webhookSecret = field(body.webhookSecret, 256);
    if ([clientId, clientSecret, redirectUri, webhookSecret].includes(null)) return fail('A value is too long or has the wrong type.');
    if (clientId && !/^[\x21-\x7e]+$/.test(clientId)) return fail('Client ID has characters that are not allowed.');
    if (clientSecret && !/^[\x21-\x7e]+$/.test(clientSecret)) return fail('Client secret has characters that are not allowed.');
    if (redirectUri) { const problem = validateGitHubRedirectUri(redirectUri); if (problem) return fail(problem); }
    if (webhookSecret && webhookSecret.length < 16) return fail('Webhook secret must have at least 16 characters.');
    const changed = saveGitHubAdminSettings({
      clientId: clientId ?? undefined,
      clientSecret: clientSecret ?? undefined,
      clearClientSecret: body.clearClientSecret === true,
      redirectUri: redirectUri ?? undefined,
      webhookSecret: webhookSecret ?? undefined,
      clearWebhookSecret: body.clearWebhookSecret === true
    });
    if (changed.length) log('integration.github', '', changed.join(', '));
    return json({ ok: true, ...getGitHubAdminStatus() });
  }

  const printable = /^[\x21-\x7e]+$/;
  const optionalField = (value: unknown, max: number) => value === undefined ? undefined : text(value, max)?.trim() ?? null;

  if (pathname === '/api/integrations/google' && method === 'GET') return json(getGoogleAdminStatus());

  if (pathname === '/api/integrations/google' && method === 'PUT') {
    const { body, error } = await readBody();
    if (error) return error;
    const clientId = optionalField(body.clientId, 200);
    const clientSecret = optionalField(body.clientSecret, 256);
    const redirectUri = optionalField(body.redirectUri, 500);
    if ([clientId, clientSecret, redirectUri].includes(null)) return fail('A value is too long or has the wrong type.');
    if (getGoogleAdminStatus().source === 'env') return fail('Google sign-in is set by the environment.', 409);
    if (clientId && !printable.test(clientId)) return fail('Client ID has characters that are not allowed.');
    if (clientSecret && !printable.test(clientSecret)) return fail('Client secret has characters that are not allowed.');
    if (redirectUri) { const problem = validateGoogleRedirectUri(redirectUri); if (problem) return fail(problem); }
    const changed = saveGoogleAdminSettings({
      clientId: clientId ?? undefined,
      clientSecret: clientSecret ?? undefined,
      clearClientSecret: body.clearClientSecret === true,
      redirectUri: redirectUri ?? undefined
    });
    if (changed.length) log('integration.google', '', changed.join(', '));
    return json({ ok: true, ...getGoogleAdminStatus() });
  }

  if (pathname === '/api/integrations/apple' && method === 'GET') return json(getAppleAdminStatus());

  if (pathname === '/api/integrations/apple' && method === 'PUT') {
    const { body, error } = await readBody();
    if (error) return error;
    const clientId = optionalField(body.clientId, 200);
    const teamId = optionalField(body.teamId, 20);
    const keyId = optionalField(body.keyId, 20);
    const privateKey = optionalField(body.privateKey, 8000);
    const redirectUri = optionalField(body.redirectUri, 500);
    if ([clientId, teamId, keyId, privateKey, redirectUri].includes(null)) return fail('A value is too long or has the wrong type.');
    if (getAppleAdminStatus().source === 'env') return fail('Apple sign-in is set by the environment.', 409);
    if (clientId && !printable.test(clientId)) return fail('Client ID has characters that are not allowed.');
    if (teamId && !/^[A-Z0-9]{10}$/.test(teamId)) return fail('Team ID must have 10 uppercase letters or digits.');
    if (keyId && !/^[A-Z0-9]{10}$/.test(keyId)) return fail('Key ID must have 10 uppercase letters or digits.');
    if (privateKey) {
      try { await importPKCS8(privateKey, 'ES256'); } catch { return fail('Private key must be the PEM text of the .p8 file from Apple.'); }
    }
    if (redirectUri) { const problem = validateAppleRedirectUri(redirectUri); if (problem) return fail(problem); }
    const changed = saveAppleAdminSettings({
      clientId: clientId ?? undefined,
      teamId: teamId ?? undefined,
      keyId: keyId ?? undefined,
      privateKey: privateKey ?? undefined,
      clearPrivateKey: body.clearPrivateKey === true,
      redirectUri: redirectUri ?? undefined
    });
    if (changed.length) log('integration.apple', '', changed.join(', '));
    return json({ ok: true, ...getAppleAdminStatus() });
  }

  if (pathname === '/api/integrations/smtp' && method === 'GET') return json(getSmtpAdminStatus());

  if (pathname === '/api/integrations/smtp' && method === 'PUT') {
    const { body, error } = await readBody();
    if (error) return error;
    const host = optionalField(body.host, 255);
    const from = optionalField(body.from, 320);
    const user = optionalField(body.user, 320);
    const password = body.password === undefined ? undefined : text(body.password, 512);
    const tlsCa = optionalField(body.tlsCa, 32_000);
    if ([host, from, user, password, tlsCa].includes(null)) return fail('A value is too long or has the wrong type.');
    if (getSmtpAdminStatus().source === 'env') return fail('SMTP is set by the environment.', 409);
    const port = body.port === undefined ? undefined : Number(body.port);
    if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) return fail('Port must be a number from 1 to 65535.');
    if (body.tls !== undefined && body.tls !== 'implicit' && body.tls !== 'starttls') return fail('TLS mode must be implicit or starttls.');
    if (host && !/^[A-Za-z0-9.-]+$|^\[[0-9A-Fa-f:.]+\]$/.test(host)) return fail('Host must be a host name or IP address.');
    if (from && /[\r\n]/.test(from)) return fail('From address has characters that are not allowed.');
    if (user && /[\r\n]/.test(user)) return fail('Username has characters that are not allowed.');
    if (password && /[\r\n]/.test(password)) return fail('Password has characters that are not allowed.');
    if (tlsCa && !/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(tlsCa)) return fail('CA certificate must be PEM text.');
    const current = getSmtpAdminStatus();
    const nextUser = user ?? current.user;
    const nextHasPassword = body.clearPassword === true ? false : Boolean(password) || current.hasPassword;
    if (nextUser && !nextHasPassword) return fail('Enter a password for the username, or clear the username.');
    if (!nextUser && password) return fail('Enter a username for the password.');
    const changed = saveSmtpAdminSettings({
      host: host ?? undefined,
      port,
      tls: body.tls,
      from: from ?? undefined,
      user: user ?? undefined,
      password: password ?? undefined,
      clearPassword: body.clearPassword === true,
      tlsCa: tlsCa ?? undefined,
      clearTlsCa: body.clearTlsCa === true
    });
    if (changed.length) log('integration.smtp', '', changed.join(', '));
    return json({ ok: true, ...getSmtpAdminStatus() });
  }

  if (pathname === '/api/integrations/github/webhook-secret' && method === 'POST') {
    if (getGitHubAdminStatus().sources.webhook === 'env') return fail('The webhook secret is set by the environment.', 409);
    const webhookSecret = randomBytes(32).toString('hex');
    saveGitHubAdminSettings({ webhookSecret });
    log('integration.github', '', 'webhook secret generated');
    // The secret is returned only in this response.
    return json({ ok: true, webhookSecret });
  }

  if (pathname === '/api/registration' && method === 'PUT') {
    const { body, error } = await readBody();
    if (error) return error;
    if (!REGISTRATION_MODES.includes(body.mode)) return fail('Mode must be closed, open or code.');
    const previous = adminStore.getRegistrationMode();
    adminStore.setRegistrationMode(body.mode);
    log('registration.mode', body.mode, 'was ' + previous);
    return json({ ok: true, registrationMode: body.mode });
  }

  if (pathname === '/api/codes' && method === 'POST') {
    const { body, error } = await readBody();
    if (error) return error;
    const label = (text(body.label, 80) || '').trim();
    const maxUses = body.maxUses === null || body.maxUses === undefined || body.maxUses === '' ? null : Number(body.maxUses);
    if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 100000)) return fail('Uses must be a whole number from 1 to 100000.');
    const days = body.expiresInDays === null || body.expiresInDays === undefined || body.expiresInDays === '' ? null : Number(body.expiresInDays);
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) return fail('Days must be a whole number from 1 to 3650.');
    const expiresAt = days === null ? null : new Date(Date.now() + days * 86_400_000).toISOString();
    const code = adminStore.createCode({ label, maxUses, expiresAt });
    log('code.create', maskCode(code), [label && 'label ' + label, maxUses && maxUses + ' uses', days && days + ' days'].filter(Boolean).join(', '));
    return json({ ok: true, code }, 201);
  }

  const codeMatch = pathname.match(/^\/api\/codes\/([A-Za-z0-9-]{1,40})$/);
  if (codeMatch && method === 'DELETE') {
    if (!adminStore.deleteCode(codeMatch[1]!)) return fail('Code not found.', 404);
    log('code.delete', maskCode(codeMatch[1]!));
    return json({ ok: true });
  }

  if (pathname === '/api/users' && method === 'POST') {
    const { body, error } = await readBody();
    if (error) return error;
    const email = (text(body.email, 254) || '').trim().toLowerCase();
    const firstName = (text(body.firstName, 50) || '').trim();
    const lastName = (text(body.lastName, 50) || '').trim();
    const password = text(body.password, 128);
    const problem = validateEmail(email) || validateFirstName(firstName) || validatePassword(password);
    if (problem) return fail(problem);
    if (db.query('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email)) return fail('An account with this email already exists.', 409);
    const passwordHash = await Bun.password.hash(password!, { algorithm: 'argon2id' });
    const created = db.transaction(() => {
      if (db.query('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email)) return null;
      return insertAccount({ email, firstName, lastName, passwordHash });
    }).immediate();
    if (!created) return fail('An account with this email already exists.', 409);
    log('user.create', email);
    return json({ ok: true, id: created.userId }, 201);
  }

  const userMatch = pathname.match(/^\/api\/users\/([A-Za-z0-9-]{1,64})(?:\/(password|lock|unlock|sign-out|admin|sessions\/[0-9a-f]{64}|identities\/(?:google|apple)))?$/);
  if (userMatch) {
    const [, userId, action] = userMatch as [string, string, string | undefined];
    const user = db.query('SELECT id, email FROM users WHERE id = ?').get(userId) as any;
    if (!user) return fail('User not found.', 404);

    const self = userId === session.userId;

    if (!action && method === 'GET') return json(userDetail(userId));

    if (!action && method === 'PATCH') {
      const { body, error } = await readBody();
      if (error) return error;
      const email = body.email === undefined ? user.email : (text(body.email, 254) || '').trim().toLowerCase();
      const firstName = body.firstName === undefined ? undefined : (text(body.firstName, 50) || '').trim();
      const lastName = body.lastName === undefined ? undefined : (text(body.lastName, 50) || '').trim();
      const problem = validateEmail(email) || (firstName === undefined ? null : validateFirstName(firstName));
      if (problem) return fail(problem);
      if (body.lastName !== undefined && lastName === null) return fail('Last name must be 50 characters or fewer.');
      const clash = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE AND id != ? LIMIT 1').get(email, userId);
      if (clash) return fail('Another account already uses this email.', 409);
      const current = db.query('SELECT first_name, last_name FROM users WHERE id = ?').get(userId) as any;
      db.query('UPDATE users SET email = ?, first_name = ?, last_name = ? WHERE id = ?')
        .run(email, firstName ?? current.first_name, lastName === undefined ? current.last_name : lastName || null, userId);
      const changes = [
        email !== user.email && 'email ' + user.email + ' to ' + email,
        firstName !== undefined && firstName !== current.first_name && 'first name',
        lastName !== undefined && (lastName || null) !== (current.last_name || null) && 'last name'
      ].filter(Boolean).join(', ');
      if (changes) log('user.update', email, changes);
      return json({ ok: true });
    }

    const sessionMatch = pathname.match(/\/sessions\/([0-9a-f]{64})$/);
    if (sessionMatch && method === 'DELETE') {
      const removed = db.query('DELETE FROM sessions WHERE id = ? AND user_id = ?').run(sessionMatch[1]!, userId).changes;
      if (!removed) return fail('Session not found.', 404);
      revalidateConnections();
      log('user.session-end', user.email, sessionMatch[1]!.slice(0, 8));
      return json({ ok: true });
    }

    const identityMatch = pathname.match(/\/identities\/(google|apple)$/);
    if (identityMatch && method === 'DELETE') {
      const removed = db.query('DELETE FROM auth_identities WHERE user_id = ? AND provider = ?').run(userId, identityMatch[1]!).changes;
      if (!removed) return fail('Sign-in link not found.', 404);
      log('user.unlink', user.email, identityMatch[1]!);
      return json({ ok: true });
    }

    if (!action && method === 'DELETE') {
      if (self) return fail('You cannot delete your own account here.', 409);
      const { body, error } = await readBody();
      if (error) return error;
      if (String(body.email || '').trim().toLowerCase() !== String(user.email).toLowerCase()) return fail('Type the exact email address to confirm.');
      const deleted = deleteAccountData.immediate(userId);
      if (!deleted) return fail('User could not be deleted.', 409);
      adminStore.revokeAdmin(userId);
      dropPanelSessions(userId);
      log('user.delete', user.email);
      try { publishSearchAccessChanges(deleted.searchRecipients); } catch { console.warn('Account deletion search refresh could not be published.'); }
      await removeOwnerAttachmentFiles(userId).catch(() => {});
      revalidateConnections();
      return json({ ok: true });
    }

    if (action === 'password' && method === 'POST') {
      const { body, error } = await readBody();
      if (error) return error;
      const password = text(body.password, 128);
      const problem = validatePassword(password);
      if (problem) return fail(problem);
      const passwordHash = await Bun.password.hash(password!, { algorithm: 'argon2id' });
      db.transaction(() => {
        db.query('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, userId);
        db.query('DELETE FROM password_reset_tokens WHERE user_id = ?').run(userId);
        db.query('DELETE FROM sessions WHERE user_id = ?').run(userId);
      }).immediate();
      revalidateConnections();
      log('user.password', user.email);
      return json({ ok: true });
    }

    if (action === 'lock' && method === 'POST') {
      if (self) return fail('You cannot lock your own account.', 409);
      const { body, error } = await readBody();
      if (error) return error;
      const reason = ((text(body.reason, 200) || '').trim()) || 'locked by operator';
      db.transaction(() => {
        db.query('INSERT OR REPLACE INTO account_security_locks (user_id, reason) VALUES (?, ?)').run(userId, reason);
        db.query('DELETE FROM sessions WHERE user_id = ?').run(userId);
      }).immediate();
      dropPanelSessions(userId);
      revalidateConnections();
      log('user.lock', user.email, reason);
      return json({ ok: true });
    }

    if (action === 'unlock' && method === 'POST') {
      db.query('DELETE FROM account_security_locks WHERE user_id = ?').run(userId);
      log('user.unlock', user.email);
      return json({ ok: true });
    }

    if (action === 'sign-out' && method === 'POST') {
      db.query('DELETE FROM sessions WHERE user_id = ?').run(userId);
      revalidateConnections();
      log('user.sign-out', user.email);
      return json({ ok: true });
    }

    if (action === 'admin' && method === 'POST') {
      const { body, error } = await readBody();
      if (error) return error;
      if (body.admin === true) {
        adminStore.grantAdmin(userId, actor);
        log('admin.grant', user.email);
      } else if (body.admin === false) {
        if (self) return fail('You cannot remove your own admin rights.', 409);
        adminStore.revokeAdmin(userId);
        dropPanelSessions(userId);
        log('admin.revoke', user.email);
      } else {
        return fail('Send admin as true or false.');
      }
      return json({ ok: true });
    }
  }

  return fail('Not found.', 404);
};

export const startAdminServer = () => {
  const { adminPassword, adminPort, adminHost } = config;
  // The panel starts with an operator password, or when an account has admin rights.
  if (!adminPassword && adminStore.adminIds().size === 0) return null;
  if (adminPassword && adminPassword.length < MIN_ADMIN_PASSWORD) {
    throw new Error(`MILABOARD_ADMIN_PASSWORD must have at least ${MIN_ADMIN_PASSWORD} characters.`);
  }
  const passwordDigest = adminPassword ? digest(adminPassword) : null;
  const hosts = allowedHostnames();

  return Bun.serve({
    port: adminPort,
    hostname: adminHost,
    maxRequestBodySize: 64 * 1024,
    async fetch(request, server) {
      const url = new URL(request.url);
      // The host check blocks DNS rebinding. The origin check blocks cross-site writes.
      if (!hosts.has(url.hostname.toLowerCase()) && !isIpLiteral(url.hostname)) return json({ error: 'Host is not allowed.' }, 403);
      if (request.method !== 'GET' && request.method !== 'HEAD' && request.headers.get('origin') !== url.origin) {
        return json({ error: 'Origin is not allowed.' }, 403);
      }

      if (url.pathname === '/' && request.method === 'GET') return new Response(ADMIN_PAGE, { headers: PAGE_HEADERS });

      if (url.pathname === '/api/login' && request.method === 'POST') {
        const ip = server.requestIP(request)?.address || 'unknown';
        if (rateLimited(`login:${ip}`)) return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
        const parsed = await readJson(request, 4 * 1024);
        const email = parsed.error ? '' : (text(parsed.body?.email, 254) || '').trim().toLowerCase();
        const password = parsed.error ? '' : text(parsed.body?.password, 256) || '';
        let signedIn: { actor: string; userId: string | null } | null = null;
        if (!email) {
          // The operator password from the environment. It also bootstraps the first admin.
          if (passwordDigest && timingSafeEqual(digest(password), passwordDigest)) signedIn = { actor: OPERATOR, userId: null };
        } else {
          const account = db.query('SELECT id, email, password_hash FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email) as any;
          // Verify against a dummy hash for unknown emails, so timing does not show which emails exist.
          const verified = await Bun.password.verify(password, account?.password_hash || await dummyHash());
          if (account && verified && accountMayAdminister(account.id)) signedIn = { actor: account.email, userId: account.id };
        }
        if (!signedIn) {
          adminStore.audit({ actor: email || OPERATOR, action: 'login.failed', detail: ip });
          return json({ error: email ? 'Incorrect email or password, or this account is not an admin.' : 'Incorrect password.' }, 401);
        }
        const token = randomBytes(32).toString('hex');
        sessions.set(token, { expires: Date.now() + SESSION_MS, ...signedIn });
        adminStore.audit({ actor: signedIn.actor, action: 'login', detail: ip });
        return json({ ok: true }, 200, { 'Set-Cookie': cookie(token, SESSION_MS / 1000, url.protocol === 'https:') });
      }

      if (url.pathname === '/api/logout' && request.method === 'POST') {
        const token = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
        const session = token ? sessions.get(token) : undefined;
        if (token) sessions.delete(token);
        if (session) adminStore.audit({ actor: session.actor, action: 'logout' });
        return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0, url.protocol === 'https:') });
      }

      if (!url.pathname.startsWith('/api/')) return json({ error: 'Not found.' }, 404);
      const session = activeSession(request);
      if (!session) return json({ error: 'Sign in required.' }, 401);
      try {
        return await handleApi(request, url, session);
      } catch (error) {
        console.error('Admin request failed:', error);
        return json({ error: 'Request failed.' }, 500);
      }
    }
  });
};
