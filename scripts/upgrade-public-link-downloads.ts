import { Database } from 'bun:sqlite';
import process from 'node:process';
import console from 'node:console';
import {
  PUBLIC_LINK_DOWNLOAD_SCHEMA_DDL,
  SCHEMA_VERSION,
  validateSchema25Database,
  validateSchema26Database
} from '../src/backend/database/schema';

const SOURCE_VERSION = 25;
const TARGET_VERSION = 26;
const args = process.argv.slice(2);
const apply = args[0] === '--apply';
const path = apply ? args[1] : args[0];
if (!path?.startsWith('/') || args.length !== (apply ? 2 : 1) || SCHEMA_VERSION < TARGET_VERSION) {
  console.error('Usage: bun scripts/upgrade-public-link-downloads.ts [--apply] /absolute/path/to/milaboard.sqlite');
  process.exit(2);
}

const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
const fail = (message: any) => { throw new Error(message); };
const verifySource = () => {
  if (db.query('PRAGMA user_version').get()?.user_version !== SOURCE_VERSION) fail('Expected database schema 25.');
  if (db.query('PRAGMA table_info(public_board_links)').all().some(column => column.name === 'show_download_links')) {
    fail('The public-link download setting already exists.');
  }
  validateSchema25Database(db);
};
const verifyIntegrity = () => {
  if (db.query('PRAGMA integrity_check').get()?.integrity_check !== 'ok'
      || db.query('PRAGMA foreign_key_check').get()) fail('Database integrity or foreign-key check failed.');
};

try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  verifySource();
  verifyIntegrity();
  if (!apply) console.log('Schema 25 and integrity checks passed. No changes were made. Apply will validate the complete schema 26 database.');
  else {
    db.exec('BEGIN IMMEDIATE;');
    try {
      verifySource();
      db.exec(`${PUBLIC_LINK_DOWNLOAD_SCHEMA_DDL}\nPRAGMA user_version=${TARGET_VERSION};`);
      validateSchema26Database(db);
      verifyIntegrity();
      db.exec('COMMIT;');
      console.log('Upgraded schema 25 to 26. Existing public links keep their tokens, passwords, and state. Download links are shown by default.');
    } catch (error: any) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
} finally {
  db.close();
}
