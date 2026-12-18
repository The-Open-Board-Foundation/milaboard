import { describe, expect, test } from 'bun:test';
import { createDatabase } from '../connection';
import { migrations, planMigrations, runMigrations } from './index';

const objects = (db: ReturnType<typeof createDatabase>) => db.query(`SELECT type, name, tbl_name FROM sqlite_master
  WHERE type IN ('table', 'index') AND name NOT LIKE 'sqlite_%' ORDER BY type, name`).all();

const fixture = (version: 32 | 33 | 34) => {
  const db = createDatabase(':memory:');
  db.exec('DROP TRIGGER item_label_refs_insert; DROP TRIGGER item_label_refs_update; DROP TABLE item_label_refs;');
  if (version < 34) db.exec('DROP TABLE trash_purge_receipts;');
  if (version === 32) db.exec('ALTER TABLE boards_v2 DROP COLUMN published_feedback_enabled;');
  db.exec(`PRAGMA user_version = ${version}`);
  return db;
};

describe('offline migrations', () => {
  for (const version of [32, 33, 34] as const) {
    test(`upgrades schema ${version} to the current schema`, () => {
      const db = fixture(version);
      const fresh = createDatabase(':memory:');
      try {
        db.query("INSERT INTO users (id, email, first_name, password_hash) VALUES ('owner', 'owner@example.test', 'Owner', 'hash')").run();
        db.query("INSERT INTO boards_v2 (id, owner_user_id, kind, title) VALUES ('board', 'owner', 'board', 'Board')").run();
        db.query('INSERT INTO board_items_v2 (id, board_id, type, x, y, data) VALUES (?, ?, ?, 0, 0, ?)')
          .run('note', 'board', 'note', JSON.stringify({ labels: ['lbl_one'] }));
        db.query('INSERT INTO board_items_v2 (id, board_id, type, x, y, data) VALUES (?, ?, ?, 0, 0, ?)')
          .run('column', 'board', 'column', JSON.stringify({ cards: [{ id: 'nested', type: 'link', data: { labels: ['lbl_two'] } }] }));

        runMigrations(db);
        expect(objects(db)).toEqual(objects(fresh));
        expect(db.query('SELECT item_id, label_id FROM item_label_refs ORDER BY item_id').all()).toEqual([
          { item_id: 'nested', label_id: 'lbl_two' }, { item_id: 'note', label_id: 'lbl_one' }
        ]);
        expect(db.query('PRAGMA table_info(boards_v2)').all()).toEqual(fresh.query('PRAGMA table_info(boards_v2)').all());
        expect(db.query('PRAGMA user_version').get()).toEqual(fresh.query('PRAGMA user_version').get());
        db.query("UPDATE board_items_v2 SET data=? WHERE id='column'").run(JSON.stringify({
          cards: [{ id: 'nested', type: 'link', data: { labels: ['lbl_three'] } }]
        }));
        db.exec("DELETE FROM board_items_v2 WHERE id='note'");
        expect(planMigrations(db)).toEqual([]);
        runMigrations(db);
        expect(db.query('SELECT item_id, label_id FROM item_label_refs').all()).toEqual([{ item_id: 'nested', label_id: 'lbl_three' }]);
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
