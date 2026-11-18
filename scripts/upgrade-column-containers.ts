import { Database } from 'bun:sqlite';
import process from 'node:process';
import console from 'node:console';
import { SCHEMA_VERSION, validateSchema8Database } from '../src/backend/database/schema';

const SOURCE_VERSION = 7;
const TARGET_VERSION = 8;
const args = process.argv.slice(2);
const apply = args[0] === '--apply';
const path = apply ? args[1] : args[0];
if (!path?.startsWith('/') || args.length !== (apply ? 2 : 1) || SCHEMA_VERSION < TARGET_VERSION) {
  console.error('Usage: bun scripts/upgrade-column-containers.ts [--apply] /absolute/path/to/milaboard.sqlite');
  process.exit(2);
}
const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
const fail = (message: any) => { throw new Error(message); };
const verifySource = () => {
  if (db.query('PRAGMA user_version').get()?.user_version !== SOURCE_VERSION) fail('Expected database schema 7.');
  const columns = new Set<any>(db.query('PRAGMA table_info(boards_v2)').all().map(row => row.name));
  if (!columns.has('history_floor') || columns.has('container_mode')) fail('The container schema does not match schema 7.');
};
const verifyIntegrity = () => {
  if (db.query('PRAGMA integrity_check').get()?.integrity_check !== 'ok'
      || db.query('PRAGMA foreign_key_check').get()) fail('Database integrity or foreign-key check failed.');
};
try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  verifySource();
  verifyIntegrity();
  if (!apply) console.log('Schema 7 and integrity checks passed. No changes were made. Apply will validate the complete target schema.');
  else {
    db.exec('BEGIN IMMEDIATE;');
    try {
      verifySource();
      db.exec(`ALTER TABLE boards_v2 ADD COLUMN container_mode TEXT NOT NULL DEFAULT 'board'
        CHECK (container_mode IN ('board', 'column') AND (kind != 'home' OR container_mode = 'board'));
        PRAGMA user_version=8;`);
      validateSchema8Database(db);
      verifyIntegrity();
      db.exec('COMMIT;');
      console.log('Upgraded schema 7 to 8. Existing containers use board mode. Item content and history were preserved.');
    } catch (error: any) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
} finally {
  db.close();
}
