import { Database } from 'bun:sqlite';
import process from 'node:process';
import console from 'node:console';
import {
  PUBLIC_BOARD_LINK_SCHEMA_DDL,
  SCHEMA_VERSION,
  validateSchema13Database,
  validateSchema14Database
} from '../src/backend/database/schema';

const SOURCE_VERSION = 13;
const TARGET_VERSION = 14;
const args = process.argv.slice(2);
const apply = args[0] === '--apply';
const path = apply ? args[1] : args[0];
if (!path?.startsWith('/') || args.length !== (apply ? 2 : 1) || SCHEMA_VERSION < TARGET_VERSION) {
  console.error('Usage: bun scripts/upgrade-public-links.ts [--apply] /absolute/path/to/milaboard.sqlite');
  process.exit(2);
}

const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
const fail = (message: any) => { throw new Error(message); };
const verifySource = () => {
  if (db.query('PRAGMA user_version').get()?.user_version !== SOURCE_VERSION) fail('Expected database schema 13.');
  if (db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'public_board_links'").get()) {
    fail('The public-board-link table already exists.');
  }
  validateSchema13Database(db);
};
const verifyIntegrity = () => {
  if (db.query('PRAGMA integrity_check').get()?.integrity_check !== 'ok'
      || db.query('PRAGMA foreign_key_check').get()) fail('Database integrity or foreign-key check failed.');
};

try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  verifySource();
  verifyIntegrity();
  if (!apply) console.log('Schema 13 and integrity checks passed. No changes were made. Apply will validate the complete schema 14 database.');
  else {
    db.exec('BEGIN IMMEDIATE;');
    try {
      verifySource();
      db.exec(`${PUBLIC_BOARD_LINK_SCHEMA_DDL}\nPRAGMA user_version=${TARGET_VERSION};`);
      validateSchema14Database(db);
      verifyIntegrity();
      db.exec('COMMIT;');
      console.log('Upgraded schema 13 to 14. Public-board links are disabled until an owner creates one.');
    } catch (error: any) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
} finally {
  db.close();
}
