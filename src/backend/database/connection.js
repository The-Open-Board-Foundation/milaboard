import { Database } from 'bun:sqlite';
import { config } from '../config.js';
import { SCHEMA_DDL, SCHEMA_VERSION, validateCurrentDatabase } from './schema.js';
import { initializeSearchIndex } from '../search/search.repository.js';
import { initializeFileStorage, startAttachmentCleanup } from '../files/file-storage.js';
import { initializeTrashIndexes } from './trash-indexes.js';

export const createDatabase = (path = config.databasePath) => {
  const database = new Database(path);
  const hasSchemaObjects = Boolean(database.query(`SELECT 1 FROM sqlite_master
    WHERE type IN ('table', 'index', 'trigger', 'view') AND name NOT LIKE 'sqlite_%' LIMIT 1`).get());
  const currentVersion = database.query('PRAGMA user_version').get()?.user_version;
  const isFresh = !hasSchemaObjects && currentVersion === 0;
  database.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (!isFresh) {
    try {
      if (!hasSchemaObjects) {
        throw new Error(`This build requires database schema version ${SCHEMA_VERSION}; found ${currentVersion}. Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.`);
      }
      validateCurrentDatabase(database);
      database.exec('PRAGMA journal_mode = WAL;');
      initializeSearchIndex(database);
      initializeTrashIndexes(database);
      return database;
    } catch (error) {
      database.close();
      throw error;
    }
  }

  // Set the schema and version together. Existing data and schema are not
  // reset; startup may maintain focused indexes after schema validation.
  database.exec('PRAGMA journal_mode = WAL;');
  database.exec('BEGIN IMMEDIATE;');
  try {
    database.exec(SCHEMA_DDL);
    database.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
    database.exec('COMMIT;');
  } catch (error) {
    database.exec('ROLLBACK;');
    database.close();
    throw error;
  }
  try {
    validateCurrentDatabase(database);
    initializeSearchIndex(database);
    initializeTrashIndexes(database);
  } catch (error) {
    database.close();
    throw error;
  }
  return database;
};

export const db = createDatabase();
await initializeFileStorage(db);
startAttachmentCleanup(db);
