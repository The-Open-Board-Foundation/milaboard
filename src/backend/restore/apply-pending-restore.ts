import { createLogger, elapsedMs, formatError } from '../utils/logger';
// Runs when the server starts, before the database is opened. If a restore was
// prepared in the panel, this swaps the prepared data in. If any step fails, it
// puts the old data back and the server starts with it.
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { Database } from 'bun:sqlite';
import {
  dataDir, databaseFile, filesDir, pendingRestorePath, restoreResultPath, RESTORE_PREVIOUS_PREFIX, RESTORE_STAGING_PREFIX
} from '../backup/backup-paths';

const logger = createLogger('restore');

const relocate = (from: string, to: string) => {
  mkdirSync(dirname(to), { recursive: true });
  try {
    renameSync(from, to);
  } catch (error: any) {
    if (error?.code !== 'EXDEV') throw error;
    cpSync(from, to, { recursive: true });
    rmSync(from, { recursive: true, force: true });
  }
};

export const applyPendingRestore = () => {
  if (!existsSync(pendingRestorePath)) return;
  const startedAt = performance.now();
  logger.info('Applying pending restore');
  let pending: any = null;
  const writeResult = (result: Record<string, unknown>) => {
    writeFileSync(restoreResultPath, JSON.stringify({ ...result, archive: pending?.archive || '', actor: pending?.actor || 'system', at: new Date().toISOString(), safetyBackup: pending?.safetyBackup || '' }));
  };
  try {
    pending = JSON.parse(readFileSync(pendingRestorePath, 'utf8'));
    if (!pending || typeof pending !== 'object' || Array.isArray(pending) || Object.getPrototypeOf(pending) !== Object.prototype) {
      throw new Error('Invalid restore request.');
    }
  } catch {
    logger.error('Pending restore request could not be read');
    rmSync(pendingRestorePath, { force: true });
    writeResult({ ok: false, error: 'The restore request could not be read.' });
    return;
  }

  const { staging, validStaging } = resolveRestoreStaging(pending);
  const previous = join(dataDir, RESTORE_PREVIOUS_PREFIX + Date.now());
  const moved: Array<[string, string]> = [];
  const move = (from: string, to: string) => {
    if (!existsSync(from)) return;
    relocate(from, to);
    moved.push([from, to]);
  };
  try {
    // The staging folder must be one that the app made inside its own data folder.
    if (!validStaging || !existsSync(join(staging, 'milaboard.sqlite')) || !existsSync(join(staging, 'files'))) {
      throw new Error('The prepared restore data is missing.');
    }
    mkdirSync(previous, { recursive: true });
    for (const suffix of ['', '-wal', '-shm']) move(databaseFile + suffix, join(previous, basename(databaseFile) + suffix));
    move(filesDir, join(previous, 'files'));
    move(join(staging, 'milaboard.sqlite'), databaseFile);
    move(join(staging, 'files'), filesDir);

    // Everyone signs in again. Sessions from the backup must not work after a restore.
    const restored = new Database(databaseFile, { strict: true });
    try {
      restored.transaction(() => {
        restored.exec('DELETE FROM sessions;');
        // Sharing opt-ins from the live database cannot authorize a restored snapshot.
        restored.exec('UPDATE operation_epoch SET value = lower(hex(randomblob(16))) WHERE id = 1;');
      }).immediate();
    } finally {
      restored.close();
    }

    rmSync(pendingRestorePath, { force: true });
    rmSync(staging, { recursive: true, force: true });
    writeResult({ ok: true, previous });
    logger.info('Pending restore applied', { durationMs: elapsedMs(startedAt) });
  } catch (error: any) {
    logger.error('Pending restore failed', { durationMs: elapsedMs(startedAt), ...formatError(error, 'Could not apply staged restore') });
    rollbackRestoreMoves(staging, moved);
    rmSync(pendingRestorePath, { force: true });
    if (validStaging) rmSync(staging, { recursive: true, force: true });
    rmSync(previous, { recursive: true, force: true });
    writeResult({ ok: false, error: `The restore failed and the old data was put back. ${String(error?.message || error).slice(0, 200)}` });
  }
};

function resolveRestoreStaging(pending: any) {
  const staging = typeof pending.stagingDir === 'string' && pending.stagingDir.length > 0 ? resolve(pending.stagingDir) : '';
  const validStaging = Boolean(staging && dirname(staging) === dataDir && basename(staging).startsWith(RESTORE_STAGING_PREFIX));
  return { staging, validStaging };
}

function rollbackRestoreMoves(staging: string, moved: Array<[string, string]>) {
  if (moved.some(([from, to]) => from === join(staging, 'milaboard.sqlite') && to === databaseFile)) {
    rmSync(databaseFile + '-wal', { force: true });
    rmSync(databaseFile + '-shm', { force: true });
  }
  // Put everything back, newest move first.
  for (const [from, to] of moved.reverse()) {
    try { rmSync(from, { recursive: true, force: true }); relocate(to, from); } catch { /* keep going */ }
  }
}
