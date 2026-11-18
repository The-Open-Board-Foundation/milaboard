import { Database } from 'bun:sqlite';
import process from 'node:process';
import console from 'node:console';
import {
  APPLE_AUTH_SCHEMA_DDL,
  SCHEMA_VERSION,
  validateSchema28Database,
  validateSchema29Database
} from '../src/backend/database/schema';

const SOURCE_VERSION = 28;
const TARGET_VERSION = 29;
const args = process.argv.slice(2);
const apply = args[0] === '--apply';
const path = apply ? args[1] : args[0];
if (!path?.startsWith('/') || args.length !== (apply ? 2 : 1) || SCHEMA_VERSION < TARGET_VERSION) {
  console.error('Usage: bun scripts/upgrade-apple-auth.ts [--apply] /absolute/path/to/milaboard.sqlite');
  process.exit(2);
}

const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
const fail = (message: any) => { throw new Error(message); };
const verifySource = () => {
  if (db.query('PRAGMA user_version').get()?.user_version !== SOURCE_VERSION) fail('Expected database schema 28.');
  validateSchema28Database(db);
};
const verifyIntegrity = () => {
  if (db.query('PRAGMA integrity_check').get()?.integrity_check !== 'ok'
      || db.query('PRAGMA foreign_key_check').get()) fail('Database integrity or foreign-key check failed.');
};

try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  verifySource();
  verifyIntegrity();
  if (!apply) console.log('Schema 28 and integrity checks passed. No changes were made. Apply will validate the complete schema 29 database.');
  else {
    db.exec('BEGIN IMMEDIATE;');
    try {
      verifySource();
      db.exec(`${APPLE_AUTH_SCHEMA_DDL}\nPRAGMA user_version=${TARGET_VERSION};`);
      validateSchema29Database(db);
      verifyIntegrity();
      db.exec('COMMIT;');
      console.log('Upgraded schema 28 to 29. Existing identities and account data were preserved.');
    } catch (error: any) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
} finally {
  db.close();
}
