import { Database } from 'bun:sqlite';
import process from 'node:process';
import console from 'node:console';
import {
  BOARD_PUBLISHED_FEEDBACK_SCHEMA_DDL,
  SCHEMA_VERSION,
  validateSchema32Database,
  validateSchema33Database
} from '../src/backend/database/schema';

const SOURCE_VERSION = 32;
const TARGET_VERSION = 33;
const args = process.argv.slice(2);
const apply = args[0] === '--apply';
const path = apply ? args[1] : args[0];
if (!path?.startsWith('/') || args.length !== (apply ? 2 : 1) || SCHEMA_VERSION < TARGET_VERSION) {
  console.error('Usage: bun scripts/upgrade-published-feedback.ts [--apply] /absolute/path/to/milaboard.sqlite');
  process.exit(2);
}

const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
const fail = (message: any) => { throw new Error(message); };
const verifySource = () => {
  if (db.query('PRAGMA user_version').get()?.user_version !== SOURCE_VERSION) fail('Expected database schema 32.');
  if (db.query('PRAGMA table_info(boards_v2)').all().some(column => column.name === 'published_feedback_enabled')) {
    fail('The published feedback setting already exists.');
  }
  validateSchema32Database(db);
};
const verifyIntegrity = () => {
  if (db.query('PRAGMA integrity_check').get()?.integrity_check !== 'ok'
      || db.query('PRAGMA foreign_key_check').get()) fail('Database integrity or foreign-key check failed.');
};

try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  verifySource();
  verifyIntegrity();
  if (!apply) console.log('Schema 32 and integrity checks passed. No changes were made. Apply will validate the complete schema 33 database.');
  else {
    db.exec('BEGIN IMMEDIATE;');
    try {
      verifySource();
      db.exec(`${BOARD_PUBLISHED_FEEDBACK_SCHEMA_DDL}\nPRAGMA user_version=${TARGET_VERSION};`);
      validateSchema33Database(db);
      verifyIntegrity();
      db.exec('COMMIT;');
      console.log('Upgraded schema 32 to 33. Boards default to preview feedback enabled; existing Board and public-link data is unchanged.');
    } catch (error: any) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
} finally {
  db.close();
}
