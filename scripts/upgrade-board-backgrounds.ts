import { Database } from 'bun:sqlite';
import process from 'node:process';
import console from 'node:console';
import {
  BOARD_BACKGROUND_SCHEMA_DDL,
  validateSchema19Database,
  validateSchema20Database
} from '../src/backend/database/schema';

const args = process.argv.slice(2);
const apply = args[0] === '--apply';
const path = apply ? args[1] : args[0];
if (!path?.startsWith('/') || args.length !== (apply ? 2 : 1)) {
  console.error('Usage: bun scripts/upgrade-board-backgrounds.ts [--apply] /absolute/path/to/milaboard.sqlite');
  process.exit(2);
}

const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
const verifyIntegrity = () => {
  if (db.query('PRAGMA integrity_check').get()?.integrity_check !== 'ok'
      || db.query('PRAGMA foreign_key_check').all().length) {
    throw new Error('Database integrity or foreign-key check failed.');
  }
};

try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  validateSchema19Database(db);
  verifyIntegrity();
  if (!apply) console.log('Schema 19 and integrity checks passed. No changes were made.');
  else {
    db.exec('BEGIN IMMEDIATE;');
    try {
      validateSchema19Database(db);
      db.exec(`${BOARD_BACKGROUND_SCHEMA_DDL}\nPRAGMA user_version=20;`);
      validateSchema20Database(db);
      verifyIntegrity();
      db.exec('COMMIT;');
      console.log('Upgraded schema 19 to 20. Existing board backgrounds use their defaults.');
    } catch (error: any) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
} finally {
  db.close();
}
