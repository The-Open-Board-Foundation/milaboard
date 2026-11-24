import { describe, expect, test } from 'bun:test';
import { createDatabase } from '../connection';
import { migrations, planMigrations, runMigrations } from './index';

const objects = (db: ReturnType<typeof createDatabase>) => db.query(`SELECT type, name, tbl_name FROM sqlite_master
  WHERE type IN ('table', 'index') AND name NOT LIKE 'sqlite_%' ORDER BY type, name`).all();

const fixture = (version: 32 | 33) => {
  const db = createDatabase(':memory:');
  db.exec('DROP TABLE trash_purge_receipts;');
  if (version === 32) db.exec('ALTER TABLE boards_v2 DROP COLUMN published_feedback_enabled;');
  db.exec(`PRAGMA user_version = ${version}`);
  return db;
};

describe('offline migrations', () => {
  for (const version of [32, 33] as const) {
    test(`upgrades schema ${version} to the current schema`, () => {
      const db = fixture(version);
      const fresh = createDatabase(':memory:');
      try {
        expect(planMigrations(db).length).toBe(34 - version);
        runMigrations(db);
        expect(objects(db)).toEqual(objects(fresh));
        expect(db.query('PRAGMA table_info(boards_v2)').all()).toEqual(fresh.query('PRAGMA table_info(boards_v2)').all());
        expect(db.query('PRAGMA user_version').get()?.user_version).toBe(34);
      } finally {
        db.close();
        fresh.close();
      }
    });
  }

  test('rolls back a failed step and its version', () => {
    const db = fixture(33);
    const step = migrations.find(item => item.from === 33)!;
    const original = step.sql;
    try {
      step.sql = 'CREATE TABLE migration_failure (id INTEGER); INSERT INTO missing_table VALUES (1);';
      expect(() => runMigrations(db)).toThrow();
      expect(db.query('PRAGMA user_version').get()?.user_version).toBe(33);
      expect(db.query("SELECT name FROM sqlite_master WHERE name = 'migration_failure'").get()).toBeNull();
    } finally {
      step.sql = original;
      db.close();
    }
  });
});
