import { Database } from 'bun:sqlite';
import process from 'node:process';
import console from 'node:console';
import {
  COLOR_SEARCH_DOCUMENTS_SCHEMA_DDL,
  SCHEMA_VERSION,
  validateSchema16Database,
  validateSchema17Database
} from '../src/backend/database/schema';

const SOURCE_VERSION = 16;
const TARGET_VERSION = 17;
const args = process.argv.slice(2);
const apply = args[0] === '--apply';
const path = apply ? args[1] : args[0];
if (!path?.startsWith('/') || args.length !== (apply ? 2 : 1) || SCHEMA_VERSION < TARGET_VERSION) {
  console.error('Usage: bun scripts/upgrade-color-search-documents.ts [--apply] /absolute/path/to/milaboard.sqlite');
  process.exit(2);
}

const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
const fail = (message: any) => { throw new Error(message); };
const verifySource = () => {
  if (db.query('PRAGMA user_version').get()?.user_version !== SOURCE_VERSION) fail('Expected database schema 16.');
  const objects = new Set<any>(db.query("SELECT name FROM sqlite_master WHERE type='trigger' AND name IN ('search_documents_ai','search_documents_ad','search_documents_au')")
    .all().map(row => row.name));
  if (objects.size !== 3) fail('Expected all search document FTS triggers.');
  const sql = db.query("SELECT sql FROM sqlite_master WHERE type='table' AND name='search_documents'").get()?.sql || '';
  if (!sql.includes("'table'))")) fail('Expected schema 16 search document type constraint.');
  validateSchema16Database(db);
};
const verifyIntegrity = () => {
  if (db.query('PRAGMA integrity_check').get()?.integrity_check !== 'ok'
      || db.query('PRAGMA foreign_key_check').get()) fail('Database integrity or foreign-key check failed.');
};

try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  verifySource();
  verifyIntegrity();
  if (!apply) console.log('Schema 16 and integrity checks passed. No changes were made. Apply will validate schema 17 and rebuild the search projection on startup.');
  else {
    db.exec('BEGIN IMMEDIATE;');
    try {
      verifySource();
      db.exec(`${COLOR_SEARCH_DOCUMENTS_SCHEMA_DDL}\nPRAGMA user_version=${TARGET_VERSION};`);
      validateSchema17Database(db);
      verifyIntegrity();
      db.exec('COMMIT;');
      console.log('Upgraded schema 16 to 17. Existing search documents are preserved, and the search projection will rebuild on startup.');
    } catch (error: any) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
} finally {
  db.close();
}
