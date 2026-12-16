import { createLogger, elapsedMs, formatError } from '../utils/logger';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { adminStore } from '../admin/admin-instance';
import { integrationsStore } from '../integrations/integrations-instance';
import { db } from '../database/connection';
import { SCHEMA_VERSION } from '../database/schema';
import { archivePath, backupStatus, runBackup } from './backup.service';
import {
  dataDir, pendingRestorePath, restoreResultPath, RESTORE_PREVIOUS_PREFIX, RESTORE_STAGING_PREFIX
} from './backup-paths';
import { isMaintenance, setMaintenance } from './maintenance';

const logger = createLogger('restore');

const workerPath = new URL('../restore/restore-check-worker.ts', import.meta.url).pathname;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

type Outcome = { ok: true } | { ok: false; error: string; status: number };

// Prepares a restore and restarts the server. The swap itself happens at the next
// start, before the database opens (see restore/apply-pending-restore.ts).
export const startRestore = async (name: string, actor: string): Promise<Outcome> => {
  if (Bun.env.MILABOARD_SUPERVISED !== 'true') {
    return { ok: false, status: 409, error: 'Restore from the panel needs the server to restart by itself, as the Docker setup does. Use scripts/container-restore.sh instead.' };
  }
  const archive = archivePath(name);
  if (!archive) return { ok: false, status: 404, error: 'Archive not found.' };
  if (isMaintenance() || backupStatus().running) return { ok: false, status: 409, error: 'A backup or restore is already running.' };

  const startedAt = performance.now();
  logger.info('Restore started');
  setMaintenance(true);
  const staging = join(dataDir, RESTORE_STAGING_PREFIX + randomBytes(4).toString('hex'));
  let phase = 'safety_backup';
  try {
    adminStore.audit({ actor, action: 'backup.restore-start', target: name });
    await wait(1500); // let requests that are already running finish

    // 1. Safety backup of the current state. Without it, nothing else happens.
    const safety = await runBackup('manual', `${actor} (before restore)`, { localOnly: true });
    if (!safety.ok || !('name' in safety)) throw new Error(`The safety backup failed, so nothing was changed. ${'error' in safety ? safety.error : ''}`);

    // 2. Check the archive and extract it.
    phase = 'archive_check';
    const worker = Bun.spawn([process.execPath, workerPath, archive, staging, String(SCHEMA_VERSION)], { stdout: 'pipe', stderr: 'pipe' });
    const [out, err, code] = await Promise.all([new Response(worker.stdout).text(), new Response(worker.stderr).text(), worker.exited]);
    let result: any = null;
    try { result = JSON.parse(out.trim().split('\n').pop() || 'null'); } catch { /* use stderr below */ }
    if (code !== 0 || !result?.ok) throw new Error(`${result?.error || err.trim().slice(0, 300) || 'The archive check failed.'} Nothing was changed.`);

    // 3. Ask for the swap at the next start, then restart.
    phase = 'staging';
    writeFileSync(pendingRestorePath, JSON.stringify({ stagingDir: staging, archive: name, actor, requestedAt: new Date().toISOString(), safetyBackup: safety.name }), { mode: 0o600 });
    logger.info('Restore staged', { durationMs: elapsedMs(startedAt) });
    logger.info('Restore restart scheduled', { delayMs: 1500 });
    setTimeout(() => process.exit(0), 1500); // lets this answer reach the panel first
    return { ok: true };
  } catch (error: any) {
    logger.error('Restore staging failed', { phase, durationMs: elapsedMs(startedAt), ...formatError(error, 'Could not stage restore') });
    rmSync(staging, { recursive: true, force: true });
    rmSync(pendingRestorePath, { force: true });
    setMaintenance(false);
    const message = String(error?.message || error).slice(0, 400);
    adminStore.audit({ actor, action: 'backup.restore-failed', target: name, detail: message });
    return { ok: false, status: 422, error: message };
  }
};

// Runs once after the server has started. Records the result of a restore that was
// applied or rolled back during this start, and removes leftovers.
export const finalizeRestore = () => {
  try {
    if (existsSync(restoreResultPath)) {
      const result = JSON.parse(readFileSync(restoreResultPath, 'utf8'));
      if (result.ok === true) {
        const epoch = db.query('SELECT value FROM operation_epoch WHERE id = 1').get()?.value;
        if (typeof epoch === 'string') integrationsStore().publicLinkPresentation.removeFromEarlierEpochs(epoch);
      }
      adminStore.setSetting('last_restore', JSON.stringify({
        ok: result.ok === true, at: result.at, archive: result.archive, safetyBackup: result.safetyBackup, error: result.error || ''
      }));
      adminStore.audit({
        actor: result.actor || 'system',
        action: result.ok ? 'backup.restore' : 'backup.restore-failed',
        target: result.archive || '',
        detail: result.ok ? `restored; safety backup ${result.safetyBackup}` : String(result.error || '')
      });
      rmSync(restoreResultPath, { force: true });
    }
    // The old data is no longer needed once the new data runs. The safety backup stays.
    for (const entry of readdirSync(dataDir)) {
      if (entry.startsWith(RESTORE_PREVIOUS_PREFIX) || entry.startsWith(RESTORE_STAGING_PREFIX)) {
        rmSync(join(dataDir, entry), { recursive: true, force: true });
      }
    }
  } catch (error) {
    logger.warn('Restore cleanup failed', formatError(error, 'Could not remove restore leftovers'));
  }
};
