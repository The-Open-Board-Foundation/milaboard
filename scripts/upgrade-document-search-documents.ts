import { Database } from 'bun:sqlite';
import process from 'node:process';
import console from 'node:console';
import {
  DOCUMENT_SEARCH_DOCUMENTS_SCHEMA_DDL,
  SCHEMA_VERSION,
  validateSchema18Database,
  validateSchema19Database
} from '../src/backend/database/schema';

const SOURCE_VERSION = 18;
const TARGET_VERSION = 19;
const args = process.argv.slice(2);
const apply = args[0] === '--apply';
const path = apply ? args[1] : args[0];
if (!path?.startsWith('/') || args.length !== (apply ? 2 : 1) || SCHEMA_VERSION < TARGET_VERSION) {
  console.error('Usage: bun scripts/upgrade-document-search-documents.ts [--apply] /absolute/path/to/milaboard.sqlite');
  process.exit(2);
}

const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
const fail = (message: any) => { throw new Error(message); };
const expectedTypeConstraint = "type IN ('note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color')";
const verifySource = () => {
  if (db.query('PRAGMA user_version').get()?.user_version !== SOURCE_VERSION) fail('Expected database schema 18.');
  const triggerNames = new Set<any>(db.query(`SELECT name FROM sqlite_master WHERE type = 'trigger'
    AND name IN ('search_documents_ai', 'search_documents_ad', 'search_documents_au')`).all().map(row => row.name));
  if (triggerNames.size !== 3) fail('Expected all search document FTS triggers.');
  const sql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'search_documents'").get()?.sql || '';
  if (!sql.includes(expectedTypeConstraint)) fail('Expected schema 18 search document type constraint.');
  validateSchema18Database(db);
};
const verifyIntegrity = () => {
  if (db.query('PRAGMA integrity_check').get()?.integrity_check !== 'ok'
      || db.query('PRAGMA foreign_key_check').all().length > 0) fail('Database integrity or foreign-key check failed.');
};

try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  verifySource();
  verifyIntegrity();
  if (!apply) console.log('Schema 18 and integrity checks passed. No changes were made. Apply will validate schema 19 and rebuild the search projection on startup.');
  else {
    db.exec('BEGIN IMMEDIATE;');
    try {
      verifySource();
      db.exec(`${DOCUMENT_SEARCH_DOCUMENTS_SCHEMA_DDL}\nPRAGMA user_version=${TARGET_VERSION};`);
      validateSchema19Database(db);
      verifyIntegrity();
      db.exec('COMMIT;');
      console.log('Upgraded schema 18 to 19. Existing search documents are preserved, and the search projection will rebuild on startup.');
    } catch (error: any) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
} finally {
  db.close();
}
