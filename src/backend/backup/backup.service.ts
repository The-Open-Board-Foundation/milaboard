import { createLogger, elapsedMs, formatError } from '../utils/logger';
import { randomBytes } from 'node:crypto';
import { accessSync, constants, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config';
import { adminDatabasePath } from '../admin/admin-store';
import { adminStore } from '../admin/admin-instance';
import {
  ARCHIVE_NAME, defaultBackupSettings, nextRunAt, parseBackupSettings,
  type BackupSettings, type RemoteSettings
} from './backup-config';

import { backupDir, dataDir, filesDir } from './backup-paths';
import { isMaintenance } from './maintenance';

const logger = createLogger('backup');

export { backupDir };
const workerPath = new URL('./snapshot-worker.ts', import.meta.url).pathname;
const UPLOAD_TIMEOUT_MS = 30 * 60_000;
const STAGING_PREFIX = '.backup-staging-';

let current: { id: number; startedAt: string } | null = null;

// ── Settings ────────────────────────────────────────────────────────────────

export const getBackupSettings = (): BackupSettings => {
  const defaults = defaultBackupSettings(config.isProduction);
  try {
    const stored = JSON.parse(adminStore.getSetting('backup_settings') || 'null');
    if (!stored) return defaults;
    const parsed = parseBackupSettings(stored, defaults);
    return 'settings' in parsed ? parsed.settings : defaults;
  } catch {
    return defaults;
  }
};

const storedSecret = () => adminStore.getSetting('backup_secret') || '';

// Saves settings. `secret` replaces the stored key only when it is not empty.
export const saveBackupSettings = (input: any, secret: string | null, clearSecret: boolean) => {
  const parsed = parseBackupSettings(input, getBackupSettings());
  if ('error' in parsed) return parsed;
  const { settings } = parsed;
  const nextSecret = clearSecret ? '' : secret || storedSecret();
  if (settings.remote.enabled) {
    if (!settings.remote.bucket || !settings.remote.accessKeyId || !nextSecret) {
      return { error: 'Cloud upload needs a bucket, an access key ID and a secret key.' };
    }
    if (!settings.remote.endpoint && settings.remote.region === 'auto') {
      return { error: 'Enter an endpoint, or a region for Amazon S3.' };
    }
  }
  adminStore.setSetting('backup_settings', JSON.stringify(settings));
  if (clearSecret) adminStore.deleteSetting('backup_secret');
  else if (secret) adminStore.setSetting('backup_secret', secret);
  return { settings };
};

// ── Remote storage (S3-compatible) ──────────────────────────────────────────

const clientFor = (remote: RemoteSettings, secret: string) => new Bun.S3Client({
  endpoint: remote.endpoint || undefined,
  region: remote.region || undefined,
  bucket: remote.bucket,
  accessKeyId: remote.accessKeyId,
  secretAccessKey: secret
});

const cleanError = (error: any) => String(error?.message || error || 'Unknown error')
  .replace(/\s+/g, ' ').slice(0, 300);

// Bun reports a refused connection or a bad certificate with a generic message.
const remoteError = (error: any, remote: RemoteSettings) => {
  const detail = cleanError(error);
  const where = remote.endpoint ? new URL(remote.endpoint).host : 'Amazon S3';
  const generic = /unexpected error|ConnectionRefused|ECONN|ENOTFOUND|fetch failed|Unable to connect/i.test(detail);
  return generic
    ? `Could not reach ${where}. Check the address, the keys, and that the container is allowed to connect to it.`
    : detail;
};

const withTimeout = <T,>(work: Promise<T>, ms: number, label: string) => {
  let timer: Timer;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} took too long.`)), ms); })
  ]).finally(() => clearTimeout(timer));
};

export const testRemote = async (remote: RemoteSettings, secretFromForm: string | null) => {
  const secret = secretFromForm || storedSecret();
  if (!remote.bucket || !remote.accessKeyId || !secret) return { ok: false, error: 'Enter a bucket, an access key ID and a secret key.' };
  try {
    const client = clientFor(remote, secret);
    const key = `${remote.prefix}.milaboard-test-${randomBytes(4).toString('hex')}`;
    await withTimeout(client.write(key, 'milaboard backup test'), 30_000, 'The connection test');
    const back = await withTimeout(client.file(key).text(), 30_000, 'The connection test');
    await client.delete(key);
    if (back !== 'milaboard backup test') return { ok: false, error: 'The test file came back changed.' };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: remoteError(error, remote) };
  }
};

const pruneRemote = async (settings: BackupSettings) => {
  const client = clientFor(settings.remote, storedSecret());
  const listing: any = await client.list({ prefix: settings.remote.prefix, maxKeys: 1000 });
  const keys: string[] = (listing?.contents || []).map((entry: any) => entry.key as string)
    .filter((key: string) => ARCHIVE_NAME.test(key.slice(settings.remote.prefix.length))).sort();
  for (const key of keys.slice(0, Math.max(0, keys.length - settings.keep))) await client.delete(key);
};

// ── Local archives ──────────────────────────────────────────────────────────

export const listArchives = () => {
  if (!existsSync(backupDir)) return [];
  return readdirSync(backupDir).filter(name => ARCHIVE_NAME.test(name)).sort().reverse().flatMap((name) => {
    try {
      const stat = statSync(join(backupDir, name));
      return stat.isFile() ? [{ name, sizeBytes: stat.size, modified: stat.mtime.toISOString() }] : [];
    } catch { return []; }
  });
};

export const archivePath = (name: string) => (ARCHIVE_NAME.test(name) && existsSync(join(backupDir, name)) ? join(backupDir, name) : null);

export const deleteArchive = (name: string) => {
  const path = archivePath(name);
  if (!path) return false;
  rmSync(path, { force: true });
  return true;
};

const pruneLocal = (keep: number) => {
  for (const archive of listArchives().slice(keep)) rmSync(join(backupDir, archive.name), { force: true });
};

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
const suffix = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(randomBytes(6), byte => alphabet[byte % alphabet.length]).join('');
};

const run = async (command: string[], failure: string) => {
  const proc = Bun.spawn(command, { stdout: 'ignore', stderr: 'pipe' });
  const [error, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`${failure}${error ? ': ' + error.trim().slice(0, 200) : '.'}`);
};

// ── Running a backup ────────────────────────────────────────────────────────

// `localOnly` skips the cloud upload. A safety backup before a restore uses it.
export const runBackup = async (trigger: 'schedule' | 'manual', actor = 'system', options: { localOnly?: boolean } = {}) => {
  if (current) {
    logger.warn('Backup request rejected', { trigger, reason: 'already_running' });
    return { ok: false, error: 'A backup is already running.' };
  }
  const startedAt = performance.now();
  const settings = getBackupSettings();
  const upload = settings.remote.enabled && !options.localOnly;
  const destination = upload ? 'local_and_s3' : 'local';
  logger.info('Backup started', { trigger, destination, archiveType: 'tar.gz' });
  const runId = adminStore.startRun(trigger, actor);
  current = { id: runId, startedAt: new Date().toISOString() };
  const staging = join(dataDir, STAGING_PREFIX + randomBytes(4).toString('hex'));
  let name = '';
  let partial = '';
  let localKept = false;
  let sizeBytes = 0;
  let phase = 'prepare';
  try {
    mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    try { accessSync(backupDir, constants.W_OK); } catch {
      throw new Error(`The backup folder ${backupDir} is not writable by the app. See docs/container-deployment.md.`);
    }
    mkdirSync(staging, { mode: 0o700 });

    phase = 'snapshot';
    await snapshotBackup(staging);
    phase = 'archive';

    name = `milaboard-${stamp()}-${suffix()}.tar.gz`;
    partial = join(backupDir, `.${name}.partial`);
    await run(['tar', '-czf', partial, '-C', staging, '.'], 'Could not create the archive');
    await run(['tar', '-tzf', partial], 'The new archive could not be read back');
    renameSync(partial, join(backupDir, name));
    partial = '';
    chmodSync(join(backupDir, name), 0o600);
    localKept = true;
    sizeBytes = statSync(join(backupDir, name)).size;

    if (upload) {
      phase = 'upload';
      await uploadBackup(settings, name, runId);
    }
    phase = 'finalize';
    pruneLocal(settings.keep);
    adminStore.finishRun(runId, { ok: true, name, sizeBytes, message: upload ? 'Saved locally and uploaded.' : 'Saved locally.' });
    adminStore.audit({ actor, action: 'backup.run', target: name, detail: `${trigger}, ${sizeBytes} bytes` });
    logger.info('Backup completed', { trigger, destination, bytes: sizeBytes, durationMs: elapsedMs(startedAt) });
    return { ok: true, name };
  } catch (error) {
    const message = cleanError(error);
    adminStore.finishRun(runId, { ok: false, name: localKept ? name : '', sizeBytes, message });
    adminStore.audit({ actor, action: 'backup.failed', target: name, detail: message });
    logger.error('Backup failed', {
      trigger, destination, phase, localKept, durationMs: elapsedMs(startedAt),
      ...formatError(error, 'Could not finish backup')
    });
    return { ok: false, error: message };
  } finally {
    try {
      if (partial) rmSync(partial, { force: true });
      rmSync(staging, { recursive: true, force: true });
    } catch (error) {
      logger.warn('Backup staging cleanup failed', formatError(error, 'Could not remove temporary backup files'));
    } finally {
      current = null;
    }
  }
};

// ── Status and schedule ─────────────────────────────────────────────────────

const runHistory = () => {
  const runs = adminStore.listRuns(50).filter(row => row.ok !== null);
  let failures = 0;
  for (const row of runs) { if (row.ok === 0) failures++; else break; }
  return {
    lastAttempt: runs[0] ? new Date(runs[0].started_at) : null,
    lastSuccess: runs.find(row => row.ok === 1) ? new Date(runs.find(row => row.ok === 1)!.started_at) : null,
    failures
  };
};

export const nextBackupAt = (settings = getBackupSettings()) => {
  if (!settings.enabled) return null;
  const history = runHistory();
  return nextRunAt(settings, history.lastSuccess, history.lastAttempt, history.failures);
};

export const backupStatus = () => {
  const settings = getBackupSettings();
  let writable = true;
  try { mkdirSync(backupDir, { recursive: true, mode: 0o700 }); accessSync(backupDir, constants.W_OK); } catch { writable = false; }
  return {
    settings: { ...settings, remote: { ...settings.remote, secretSet: Boolean(storedSecret()) } },
    running: current,
    nextRun: nextBackupAt(settings)?.toISOString() || null,
    dir: backupDir,
    writable,
    archives: listArchives(),
    runs: adminStore.listRuns(15),
    productionDefault: config.isProduction,
    restoreAvailable: Bun.env.MILABOARD_SUPERVISED === 'true',
    maintenance: isMaintenance(),
    lastRestore: (() => { try { return JSON.parse(adminStore.getSetting('last_restore') || 'null'); } catch { return null; } })()
  };
};

export const startBackupScheduler = () => {
  adminStore.interruptRunningRuns();
  try {
    for (const entry of readdirSync(dataDir)) if (entry.startsWith(STAGING_PREFIX)) rmSync(join(dataDir, entry), { recursive: true, force: true });
    if (existsSync(backupDir)) for (const entry of readdirSync(backupDir)) if (entry.endsWith('.partial')) rmSync(join(backupDir, entry), { force: true });
  } catch (error) {
    logger.warn('Backup staging cleanup failed', formatError(error, 'Could not remove stale backup files'));
  }
  const tick = () => {
    if (current || isMaintenance()) return;
    const due = nextBackupAt();
    if (due && Date.now() >= due.getTime()) {
      void runBackup('schedule').catch(error => logger.error('Scheduled backup failed', formatError(error, 'Could not run backup job')));
    }
  };
  // The first check waits a minute, so the server settles after a start.
  const first = setTimeout(tick, 60_000);
  const timer = setInterval(tick, 30_000);
  first.unref?.();
  timer.unref?.();
  return () => { clearTimeout(first); clearInterval(timer); };
};

async function snapshotBackup(staging: string) {
  const worker = Bun.spawn([process.execPath, workerPath, config.databasePath, adminDatabasePath, filesDir, staging], { stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(worker.stdout).text(), new Response(worker.stderr).text(), worker.exited]);
  let result: any = null;
  try { result = JSON.parse(out.trim().split('\n').pop() || 'null'); } catch { /* use stderr below */ }
  if (code !== 0 || !result?.ok) throw new Error(result?.error || err.trim().slice(0, 300) || 'The database snapshot failed.');
}

async function uploadBackup(settings: BackupSettings, name: string, runId: ReturnType<typeof adminStore.startRun>) {
  try {
    await withTimeout(
      clientFor(settings.remote, storedSecret()).write(settings.remote.prefix + name, Bun.file(join(backupDir, name))),
      UPLOAD_TIMEOUT_MS, 'The upload'
    );
  } catch (error) {
    // Keep the new local archive. Drop the one earlier failed-upload archive, so repeated
    // failures never push good archives out of the retention window.
    for (const earlier of adminStore.listRuns(50)) {
      if (earlier.id !== runId && earlier.ok === 0 && earlier.name) {
        deleteArchive(earlier.name);
      }
    }
    throw new Error(`Backup saved locally, but the upload failed: ${remoteError(error, settings.remote)}`, { cause: error });
  }
  try { await pruneRemote(settings); } catch (error) {
    adminStore.audit({ actor: 'system', action: 'backup.prune-remote-failed', detail: cleanError(error) });
    logger.warn('Remote backup retention failed', formatError(error, 'Could not prune remote backups'));
  }
}
