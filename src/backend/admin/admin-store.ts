import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { Database } from 'bun:sqlite';
import { createPublicReportStore } from './public-report.store';
import { config } from '../config';

export type RegistrationMode = 'closed' | 'open' | 'code';
export const REGISTRATION_MODES: RegistrationMode[] = ['closed', 'open', 'code'];

// Operator settings live in their own file, so the main schema stays unchanged.
export const adminDatabasePath = Bun.env.MILABOARD_ADMIN_DATABASE_PATH
  || join(dirname(config.databasePath), 'admin.sqlite');

export const createAdminStore = (path = adminDatabasePath) => {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const database = new Database(path, { strict: true });
  database.exec(`
    ${path === ':memory:' ? '' : 'PRAGMA journal_mode = WAL;'}
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS registration_codes (
      code TEXT PRIMARY KEY,
      label TEXT NOT NULL DEFAULT '',
      max_uses INTEGER,
      uses INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS admin_users (
      user_id TEXT PRIMARY KEY,
      granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      granted_by TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS backup_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      ok INTEGER,
      trigger TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT 'system',
      name TEXT NOT NULL DEFAULT '',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      message TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT ''
    );
  `);
  const publicReports = createPublicReportStore(database);
  const AUDIT_LIMIT = 5000;
  const RUN_LIMIT = 200;

  const envDefault = (): RegistrationMode => (config.allowRegistration ? 'open' : 'closed');

  const getRegistrationMode = (): RegistrationMode => {
    const row = database.query("SELECT value FROM settings WHERE key = 'registration_mode'").get() as any;
    return REGISTRATION_MODES.includes(row?.value) ? row.value : envDefault();
  };

  const setRegistrationMode = (mode: RegistrationMode) => {
    database.query("INSERT INTO settings (key, value) VALUES ('registration_mode', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(mode);
  };

  const normalizeCode = (value: unknown) => typeof value === 'string' ? value.trim().toUpperCase() : '';

  const listCodes = () => database.query(
    'SELECT code, label, max_uses, uses, expires_at, created_at FROM registration_codes ORDER BY created_at DESC, code'
  ).all();

  // Codes use an alphabet without look-alike characters, for example 7KQ2-M9XD-4TRB.
  const generateCode = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = randomBytes(12);
    const chars = Array.from(bytes, byte => alphabet[byte % alphabet.length]!);
    return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)].map(part => part.join('')).join('-');
  };

  const createCode = ({ label = '', maxUses = null, expiresAt = null }: { label?: string; maxUses?: number | null; expiresAt?: string | null }) => {
    const code = generateCode();
    database.query('INSERT INTO registration_codes (code, label, max_uses, expires_at) VALUES (?, ?, ?, ?)')
      .run(code, label, maxUses, expiresAt);
    return code;
  };

  const deleteCode = (code: string) => database.query('DELETE FROM registration_codes WHERE code = ?').run(normalizeCode(code)).changes > 0;

  // Checks a code and uses one of its allowed uses in one statement.
  const redeemCode = (value: unknown) => {
    const code = normalizeCode(value);
    if (!code) return false;
    return database.query(`UPDATE registration_codes SET uses = uses + 1
      WHERE code = ? AND (max_uses IS NULL OR uses < max_uses)
        AND (expires_at IS NULL OR datetime(expires_at) > datetime('now'))`).run(code).changes > 0;
  };

  // Gives a use back when the account could not be created after a redeem.
  const releaseCode = (value: unknown) => {
    database.query('UPDATE registration_codes SET uses = MAX(uses - 1, 0) WHERE code = ?').run(normalizeCode(value));
  };

  const adminIds = (): Set<string> => new Set(
    (database.query('SELECT user_id FROM admin_users').all() as any[]).map(row => row.user_id)
  );
  const isAdmin = (userId: string) => Boolean(database.query('SELECT 1 FROM admin_users WHERE user_id = ?').get(userId));
  const grantAdmin = (userId: string, grantedBy: string) => {
    database.query('INSERT OR IGNORE INTO admin_users (user_id, granted_by) VALUES (?, ?)').run(userId, grantedBy);
  };
  const revokeAdmin = (userId: string) => database.query('DELETE FROM admin_users WHERE user_id = ?').run(userId).changes > 0;

  // Records one operator action. Never pass passwords or full codes in detail.
  const audit = ({ actor, action, target = '', detail = '' }: { actor: string; action: string; target?: string; detail?: string }) => {
    database.query('INSERT INTO audit_log (actor, action, target, detail) VALUES (?, ?, ?, ?)').run(actor, action, target, detail);
    database.query('DELETE FROM audit_log WHERE id <= (SELECT MAX(id) FROM audit_log) - ?').run(AUDIT_LIMIT);
  };
  const listAudit = (limit = 100, before: number | null = null) => database.query(
    `SELECT id, at, actor, action, target, detail FROM audit_log
     WHERE (? IS NULL OR id < ?) ORDER BY id DESC LIMIT ?`
  ).all(before, before, Math.min(Math.max(limit, 1), 500));

  const getSetting = (key: string): string | null => (database.query('SELECT value FROM settings WHERE key = ?').get(key) as any)?.value ?? null;
  const setSetting = (key: string, value: string) => {
    database.query('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  };
  const getOrCreateSetting = (key: string, value: string) => {
    database.query('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING').run(key, value);
    const saved = getSetting(key);
    if (!saved) throw new Error('Cannot load the saved setting.');
    return saved;
  };
  const deleteSetting = (key: string) => { database.query('DELETE FROM settings WHERE key = ?').run(key); };

  // Backup run history. A run with ok = NULL is still running.
  const startRun = (trigger: string, actor: string) => Number(database.query(
    'INSERT INTO backup_runs (started_at, trigger, actor) VALUES (?, ?, ?)'
  ).run(new Date().toISOString(), trigger, actor).lastInsertRowid);
  const finishRun = (id: number, result: { ok: boolean; name?: string; sizeBytes?: number; message?: string }) => {
    database.query('UPDATE backup_runs SET finished_at = ?, ok = ?, name = ?, size_bytes = ?, message = ? WHERE id = ?')
      .run(new Date().toISOString(), result.ok ? 1 : 0, result.name || '', result.sizeBytes || 0, result.message || '', id);
    database.query('DELETE FROM backup_runs WHERE id <= (SELECT MAX(id) FROM backup_runs) - ?').run(RUN_LIMIT);
  };
  const listRuns = (limit = 20) => database.query(
    'SELECT id, started_at, finished_at, ok, trigger, actor, name, size_bytes, message FROM backup_runs ORDER BY id DESC LIMIT ?'
  ).all(limit) as any[];
  const interruptRunningRuns = () => {
    database.query("UPDATE backup_runs SET finished_at = ?, ok = 0, message = 'Interrupted by a restart.' WHERE ok IS NULL")
      .run(new Date().toISOString());
  };

  return { publicReports, close: () => database.close(), getSetting, getOrCreateSetting, setSetting, deleteSetting, startRun, finishRun, listRuns, interruptRunningRuns, adminIds, isAdmin, grantAdmin, revokeAdmin, audit, listAudit, getRegistrationMode, setRegistrationMode, listCodes, createCode, deleteCode, redeemCode, releaseCode };
};
