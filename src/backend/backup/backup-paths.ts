import { dirname, join, resolve } from 'node:path';
import { config } from '../config';

// One place for the folders that backup and restore both use.
export const dataDir = dirname(resolve(config.databasePath));
export const databaseFile = resolve(config.databasePath);
export const filesDir = config.fileStoragePath ? resolve(config.fileStoragePath) : join(dataDir, 'files');
export const backupDir = resolve(Bun.env.MILABOARD_BACKUP_DIR || join(dataDir, 'backups'));
export const pendingRestorePath = join(dataDir, '.restore-pending.json');
export const restoreResultPath = join(dataDir, '.restore-result.json');
export const RESTORE_STAGING_PREFIX = '.restore-staging-';
export const RESTORE_PREVIOUS_PREFIX = '.restore-previous-';
