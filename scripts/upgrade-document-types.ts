import { Database } from 'bun:sqlite';
import process from 'node:process';
import console from 'node:console';
import {
  SCHEMA_VERSION,
  SYNCED_NOTE_DOCUMENT_TYPE_SCHEMA_DDL,
  validateSchema12Database,
  validateSchema13Database
} from '../src/backend/database/schema';

const SOURCE_VERSION = 12;
const TARGET_VERSION = 13;
const args = process.argv.slice(2);
const apply = args[0] === '--apply';
const path = apply ? args[1] : args[0];
if (!path?.startsWith('/') || args.length !== (apply ? 2 : 1) || SCHEMA_VERSION < TARGET_VERSION) {
  console.error('Usage: bun scripts/upgrade-document-types.ts [--apply] /absolute/path/to/milaboard.sqlite');
  process.exit(2);
}

const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
const fail = (message: any) => { throw new Error(message); };
const verifySource = () => {
  if (db.query('PRAGMA user_version').get()?.user_version !== SOURCE_VERSION) fail('Expected database schema 12.');
  const columns = new Set<any>(db.query('PRAGMA table_info(synced_note_groups)').all().map(column => column.name));
  if (!columns.has('shared_data') || columns.has('item_type')) fail('Expected schema 12 synced-note groups without an item type.');
  validateSchema12Database(db);
};
const verifyIntegrity = () => {
  if (db.query('PRAGMA integrity_check').get()?.integrity_check !== 'ok'
      || db.query('PRAGMA foreign_key_check').get()) fail('Database integrity or foreign-key check failed.');
};

try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  verifySource();
  verifyIntegrity();
  if (!apply) console.log('Schema 12 and integrity checks passed. No changes were made. Apply will validate the complete schema 13 database.');
  else {
    db.exec('BEGIN IMMEDIATE;');
    try {
      verifySource();
      db.exec(`${SYNCED_NOTE_DOCUMENT_TYPE_SCHEMA_DDL}\nPRAGMA user_version=${TARGET_VERSION};`);
      validateSchema13Database(db);
      verifyIntegrity();
      db.exec('COMMIT;');
      console.log('Upgraded schema 12 to 13. Existing synced-note groups use item type note.');
    } catch (error: any) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
} finally {
  db.close();
}
