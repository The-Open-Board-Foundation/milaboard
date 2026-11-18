import { Database } from 'bun:sqlite';
import process from 'node:process';
import console from 'node:console';
import {
  SCHEMA_VERSION,
  validateSchema31Database,
  validateSchema32Database
} from '../src/backend/database/schema';

const SOURCE_VERSION = 31;
const TARGET_VERSION = 32;
const args = process.argv.slice(2);
const apply = args[0] === '--apply';
const path = apply ? args[1] : args[0];
if (!path?.startsWith('/') || args.length !== (apply ? 2 : 1) || SCHEMA_VERSION < TARGET_VERSION) {
  console.error('Usage: bun scripts/upgrade-board-default-color-palettes.ts [--apply] /absolute/path/to/milaboard.sqlite');
  process.exit(2);
}

const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
const fail = (message: any) => { throw new Error(message); };
const verifySource = () => {
  if (db.query('PRAGMA user_version').get()?.user_version !== SOURCE_VERSION) fail('Expected database schema 31.');
  const columns = new Set<any>(db.query('PRAGMA table_info(boards_v2)').all().map(column => column.name));
  if (columns.has('default_color_palette_json')) fail('The board default color palette column already exists.');
  validateSchema31Database(db);
};
const verifyIntegrity = () => {
  if (db.query('PRAGMA integrity_check').get()?.integrity_check !== 'ok'
      || db.query('PRAGMA foreign_key_check').get()) fail('Database integrity or foreign-key check failed.');
};

try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  verifySource();
  verifyIntegrity();
  if (!apply) console.log('Schema 31 and integrity checks passed. No changes were made. Apply will validate schema 32.');
  else {
    db.exec('BEGIN IMMEDIATE;');
    try {
      verifySource();
      db.exec(`ALTER TABLE boards_v2 ADD COLUMN default_color_palette_json TEXT
        CHECK (default_color_palette_json IS NULL OR json_valid(default_color_palette_json));`);
      db.exec(`PRAGMA user_version=${TARGET_VERSION};`);
      validateSchema32Database(db);
      verifyIntegrity();
      db.exec('COMMIT;');
      console.log('Upgraded schema 31 to 32. Existing board palettes remain null and use the created-time fallback.');
    } catch (error: any) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
} finally {
  db.close();
}
