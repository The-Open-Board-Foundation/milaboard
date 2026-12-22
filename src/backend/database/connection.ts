import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { runMigrations } from './migrations';
import { createLogger, elapsedMs } from '../utils/logger';
import { Database } from 'bun:sqlite';
import { config } from '../config';
import { SCHEMA_DDL, SCHEMA_VERSION, validateCurrentDatabase } from './schema';
import { initializeSearchIndex, SEARCH_PROJECTION_VERSION } from '../search/search.repository';
import { initializeTrashIndexes } from './trash-indexes';
import { applyPendingRestore } from '../restore/apply-pending-restore';
import { initializeFileStorage, startAttachmentCleanup } from '../files/file-storage';

const logger = createLogger('storage');

export const createDatabase = (path = config.databasePath) => {
  const startedAt = performance.now();
  const database = new Database(path);
  const useWal = path !== ':memory:';
  const hasSchemaObjects = Boolean(database.query(`SELECT 1 FROM sqlite_master
    WHERE type IN ('table', 'index', 'trigger', 'view') AND name NOT LIKE 'sqlite_%' LIMIT 1`).get());
  const currentVersion = Number(database.query('PRAGMA user_version').get()?.user_version);
  const isFresh = !hasSchemaObjects && currentVersion === 0;
  database.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (!isFresh) {
    try {
      if (!hasSchemaObjects) {
        throw new Error(`This build requires database schema version ${SCHEMA_VERSION}; found ${currentVersion}. Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.`);
      }
      if (Number.isInteger(currentVersion) && currentVersion >= 7 && currentVersion < SCHEMA_VERSION) {
        let backupPath: string | undefined;
        if (useWal) {
          mkdirSync(config.backupDir, { recursive: true, mode: 0o700 });
          backupPath = join(config.backupDir, `milaboard-pre-migration-v${currentVersion}-to-v${SCHEMA_VERSION}-${Date.now()}.sqlite`);
          database.query('VACUUM INTO ?').run(backupPath);
          chmodSync(backupPath, 0o600);
        }
        const steps = runMigrations(database, SCHEMA_VERSION);
        logger.info('Automatic SQLite upgrade complete', {
          fromVersion: currentVersion, toVersion: SCHEMA_VERSION, steps: steps.length, ...(backupPath && { backupPath })
        });
      }
      validateCurrentDatabase(database);
      if (useWal) database.exec('PRAGMA journal_mode = WAL;');
      initializeDatabaseIndexes(database, useWal);
      if (useWal) logger.info('SQLite database ready', { schemaVersion: SCHEMA_VERSION, durationMs: elapsedMs(startedAt) });
      return database;
    } catch (error: any) {
      database.close();
      throw error;
    }
  }

  // Set the schema and version together. Existing data and schema are not
  // reset; startup may maintain focused indexes after schema validation.
  if (useWal) database.exec('PRAGMA journal_mode = WAL;');
  database.exec('BEGIN IMMEDIATE;');
  try {
    database.exec(SCHEMA_DDL);
    database.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
    database.exec('COMMIT;');
  } catch (error: any) {
    database.exec('ROLLBACK;');
    database.close();
    throw error;
  }
  try {
    validateCurrentDatabase(database);
    initializeDatabaseIndexes(database, useWal, isFresh);
  } catch (error: any) {
    database.close();
    throw error;
  }
  if (useWal) logger.info('SQLite database ready', { schemaVersion: SCHEMA_VERSION, durationMs: elapsedMs(startedAt) });
  return database;
};

function initializeDatabaseIndexes(database: Database, useWal: boolean, fresh = false) {
  const startedAt = performance.now();
  if (useWal || !fresh) initializeSearchIndex(database);
  else database.query('UPDATE search_index_state SET projection_version = ? WHERE id = 1').run(SEARCH_PROJECTION_VERSION);
  initializeTrashIndexes(database);
  if (useWal) logger.info('Search and trash index maintenance complete', { durationMs: elapsedMs(startedAt) });
}

let defaultDatabase: Database | undefined;
let testDatabase: Database | undefined;

export const activeDatabase = () => testDatabase || (defaultDatabase ??= createDatabase());

export const setTestDatabase = (testDb?: Database) => { testDatabase = testDb; };

export const withTestDatabase = async <T>(testDb: Database, fn: () => T | Promise<T>): Promise<T> => {
  const previous = testDatabase;
  testDatabase = testDb;
  try { return await fn(); }
  finally { testDatabase = previous; }
};

export const db = new Proxy({} as Database, {
  get(_target, property) {
    if (property === 'transaction') {
      return (callback: (...args: any[]) => any) => new Proxy(
        (...callArgs: any[]) => (activeDatabase().transaction as any)(callback)(...callArgs),
        {
          get(_transaction, mode) {
            if (mode === 'immediate' || mode === 'deferred' || mode === 'exclusive') {
              return (...callArgs: any[]) => (activeDatabase().transaction as any)(callback)[mode](...callArgs);
            }
          }
        }
      );
    }
    const value = (activeDatabase() as any)[property];
    return typeof value === 'function' ? value.bind(activeDatabase()) : value;
  }
});

export const initializeServerStorage = async () => {
  logger.info('Checking for a pending restore');
  applyPendingRestore();
  logger.info('Opening SQLite database');
  const database = activeDatabase();
  logger.info('Initializing file storage');
  const startedAt = performance.now();
  await initializeFileStorage(database);
  logger.info('File storage ready', { durationMs: elapsedMs(startedAt) });
  const cleanup = startAttachmentCleanup(database);
  logger.info('Attachment cleanup scheduler started');
  return () => clearInterval(cleanup);
};
