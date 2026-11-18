import { Database } from 'bun:sqlite';
import process from 'node:process';
import console from 'node:console';
import { QUICK_NOTE_SCHEMA_DDL, SCHEMA_VERSION, validateSchema9Database, validateSchema10Database } from '../src/backend/database/schema';

const SOURCE_VERSION = 9;
const TARGET_VERSION = 10;
const args = process.argv.slice(2);
const apply = args[0] === '--apply';
const path = apply ? args[1] : args[0];
if (!path?.startsWith('/') || args.length !== (apply ? 2 : 1) || SCHEMA_VERSION < TARGET_VERSION) {
  console.error('Usage: bun scripts/upgrade-quick-notes.ts [--apply] /absolute/path/to/milaboard.sqlite');
  process.exit(2);
}

const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
const fail = (message: any) => { throw new Error(message); };
const verifySource = () => {
  if (db.query('PRAGMA user_version').get()?.user_version !== SOURCE_VERSION) fail('Expected database schema 9.');
  const tables = new Set<any>(db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => row.name));
  if (tables.has('quick_notes')) fail('Quick Notes table already exists.');
  validateSchema9Database(db);
};
const verifyIntegrity = () => {
  if (db.query('PRAGMA integrity_check').get()?.integrity_check !== 'ok'
      || db.query('PRAGMA foreign_key_check').get()) fail('Database integrity or foreign-key check failed.');
};

try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  verifySource();
  verifyIntegrity();
  if (!apply) console.log('Schema 9 and integrity checks passed. No changes were made. Apply will validate the complete schema 10 database.');
  else {
    db.exec('BEGIN IMMEDIATE;');
    try {
      verifySource();
      db.exec(`${QUICK_NOTE_SCHEMA_DDL}\nPRAGMA user_version=${TARGET_VERSION};`);
      validateSchema10Database(db);
      verifyIntegrity();
      db.exec('COMMIT;');
      console.log('Upgraded schema 9 to 10. Quick Notes starts empty.');
    } catch (error: any) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
} finally {
  db.close();
}
