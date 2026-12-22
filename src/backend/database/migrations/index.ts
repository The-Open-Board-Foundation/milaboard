import type { Database } from 'bun:sqlite';
import * as schema from '../schema';

export type Migration = { from: number; to: number; sql: string; alreadyApplied?: (db: Database) => boolean };

export const migrations: Migration[] = [
  { from: 7, to: 8, sql: `ALTER TABLE boards_v2 ADD COLUMN container_mode TEXT NOT NULL DEFAULT 'board' CHECK (container_mode IN ('board', 'column') AND (kind != 'home' OR container_mode = 'board'));` },
  { from: 8, to: 9, sql: schema.BOARD_NOTIFICATION_SCHEMA_DDL },
  { from: 9, to: 10, sql: schema.QUICK_NOTE_SCHEMA_DDL },
  { from: 10, to: 11, sql: schema.PROFILE_PHOTO_SCHEMA_DDL },
  { from: 11, to: 12, sql: schema.SYNCED_NOTE_SCHEMA_DDL },
  { from: 12, to: 13, sql: schema.SYNCED_NOTE_DOCUMENT_TYPE_SCHEMA_DDL },
  { from: 13, to: 14, sql: schema.PUBLIC_BOARD_LINK_SCHEMA_DDL },
  { from: 14, to: 15, sql: schema.BOARD_NOTIFICATION_PREFERENCE_SCHEMA_DDL },
  { from: 15, to: 16, sql: schema.PUBLIC_LINK_PASSWORD_SCHEMA_DDL },
  { from: 16, to: 17, sql: schema.COLOR_SEARCH_DOCUMENTS_SCHEMA_DDL },
  { from: 17, to: 18, sql: schema.LABEL_CATALOG_SCHEMA_DDL },
  { from: 18, to: 19, sql: schema.DOCUMENT_SEARCH_DOCUMENTS_SCHEMA_DDL },
  { from: 19, to: 20, sql: schema.BOARD_BACKGROUND_SCHEMA_DDL },
  { from: 20, to: 21, sql: schema.DRAW_SEARCH_DOCUMENTS_SCHEMA_DDL },
  { from: 21, to: 22, sql: schema.LINE_SEARCH_DOCUMENTS_SCHEMA_DDL },
  { from: 22, to: 23, sql: schema.TASK_REMINDER_NOTIFICATION_SCHEMA_DDL },
  { from: 23, to: 24, sql: schema.MENTION_NOTIFICATION_SCHEMA_DDL },
  { from: 24, to: 25, sql: schema.BOARD_EDITOR_LINK_SCHEMA_DDL },
  { from: 25, to: 26, sql: schema.PUBLIC_LINK_DOWNLOAD_SCHEMA_DDL },
  { from: 26, to: 27, sql: schema.PASSWORD_RESET_SCHEMA_DDL },
  { from: 27, to: 28, sql: schema.GOOGLE_AUTH_SCHEMA_DDL },
  { from: 28, to: 29, sql: schema.APPLE_AUTH_SCHEMA_DDL },
  { from: 29, to: 30, sql: schema.TASK_ASSIGNMENT_NOTIFICATION_SCHEMA_DDL },
  { from: 30, to: 31, sql: "ALTER TABLE boards_v2 ADD COLUMN is_template INTEGER NOT NULL DEFAULT 0 CHECK (is_template IN (0, 1) AND (kind != 'home' OR is_template = 0));" },
  { from: 31, to: 32, sql: schema.BOARD_DEFAULT_COLOR_PALETTE_SCHEMA_DDL },
  { from: 32, to: 33, sql: schema.BOARD_PUBLISHED_FEEDBACK_SCHEMA_DDL },
  { from: 33, to: 34, sql: schema.TRASH_PURGE_RECEIPT_SCHEMA_DDL },
  { from: 34, to: 35, sql: schema.ITEM_LABEL_REFS_SCHEMA_DDL + schema.ITEM_LABEL_REFS_BACKFILL_DDL },
  {
    from: 35, to: 36, sql: schema.FEDERATION_SCHEMA_DDL,
    // A restored database can already contain the new columns. Version validation
    // checks the full schema before commit and rejects partial changes.
    alreadyApplied: db => Boolean(db.query("SELECT 1 FROM pragma_table_info('users') WHERE name = 'account_type'").get())
  },
  {
    from: 36, to: 37, sql: schema.REMOTE_SHARE_SCHEMA_DDL,
    alreadyApplied: db => Boolean(db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'remote_share_notifications'").get())
  }
];

const versionOf = (db: Database): number => Number(db.query('PRAGMA user_version').get()?.user_version);

const validateVersion = (db: Database, version: number) => {
  if (versionOf(db) !== version) throw new Error(`Expected database schema ${version}.`);
  if (version === 7) {
    const columns = new Set(db.query('PRAGMA table_info(boards_v2)').all().map((row: any) => row.name));
    if (!columns.has('history_floor') || columns.has('container_mode')) throw new Error('The container schema does not match schema 7.');
  } else if (version === schema.SCHEMA_VERSION) {
    schema.validateCurrentDatabase(db);
  } else {
    const validate = schema[`validateSchema${version}Database` as keyof typeof schema];
    if (typeof validate !== 'function') throw new Error(`Unsupported database schema ${version}.`);
    validate(db);
  }
};

export const checkIntegrity = (db: Database) => {
  const results = db.query('PRAGMA integrity_check').all() as { integrity_check: string }[];
  if (results.length !== 1 || results[0]?.integrity_check !== 'ok' || db.query('PRAGMA foreign_key_check').get()) {
    throw new Error('Database integrity or foreign-key check failed.');
  }
};

export const planMigrations = (db: Database, target = schema.SCHEMA_VERSION): Migration[] => {
  const current = versionOf(db);
  if (!Number.isInteger(current) || current < 7 || current > schema.SCHEMA_VERSION
      || !Number.isInteger(target) || target < current || target > schema.SCHEMA_VERSION) {
    throw new Error(`Unsupported migration from schema ${current} to ${target}.`);
  }
  validateVersion(db, current);
  checkIntegrity(db);
  const plan = migrations.filter(step => step.from >= current && step.to <= target);
  if (plan.length !== target - current) throw new Error('The migration path is incomplete.');
  return plan;
};

export const runMigrations = (db: Database, target = schema.SCHEMA_VERSION): Migration[] => {
  const plan = planMigrations(db, target);
  for (const step of plan) {
    db.exec('BEGIN IMMEDIATE');
    try {
      validateVersion(db, step.from);
      if (!step.alreadyApplied?.(db)) db.exec(step.sql);
      db.exec(`PRAGMA user_version = ${step.to}`);
      validateVersion(db, step.to);
      checkIntegrity(db);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  validateVersion(db, target);
  checkIntegrity(db);
  return plan;
};
