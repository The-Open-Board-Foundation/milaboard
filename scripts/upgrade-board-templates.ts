import { Database } from 'bun:sqlite';
import process from 'node:process';
import console from 'node:console';
import {
  SCHEMA_VERSION,
  validateSchema30Database,
  validateSchema31Database
} from '../src/backend/database/schema';

const SOURCE_VERSION = 30;
const TARGET_VERSION = 31;
const args = process.argv.slice(2);
const apply = args[0] === '--apply';
const path = apply ? args[1] : args[0];
if (!path?.startsWith('/') || args.length !== (apply ? 2 : 1) || SCHEMA_VERSION < TARGET_VERSION) {
  console.error('Usage: bun scripts/upgrade-board-templates.ts [--apply] /absolute/path/to/milaboard.sqlite');
  process.exit(2);
}

const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
const fail = (message: any) => { throw new Error(message); };
const verifySource = () => {
  if (db.query('PRAGMA user_version').get()?.user_version !== SOURCE_VERSION) fail('Expected database schema 30.');
  const columns = new Set<any>(db.query('PRAGMA table_info(boards_v2)').all().map(column => column.name));
  if (columns.has('is_template')) fail('The board template status column already exists.');
  validateSchema30Database(db);
};
const verifyIntegrity = () => {
  if (db.query('PRAGMA integrity_check').get()?.integrity_check !== 'ok'
      || db.query('PRAGMA foreign_key_check').get()) fail('Database integrity or foreign-key check failed.');
};

try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  verifySource();
  verifyIntegrity();
  if (!apply) console.log('Schema 30 and integrity checks passed. No changes were made. Apply will validate schema 31.');
  else {
    db.exec('BEGIN IMMEDIATE;');
    try {
      verifySource();
      db.exec("ALTER TABLE boards_v2 ADD COLUMN is_template INTEGER NOT NULL DEFAULT 0 CHECK (is_template IN (0, 1) AND (kind != 'home' OR is_template = 0));");
      db.exec(`PRAGMA user_version=${TARGET_VERSION};`);
      validateSchema31Database(db);
      verifyIntegrity();
      db.exec('COMMIT;');
      console.log('Upgraded schema 30 to 31. Existing boards start as regular boards.');
    } catch (error: any) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
} finally {
  db.close();
}
