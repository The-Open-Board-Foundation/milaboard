/* Operator-only migration, storage cutover, and lossless private rollback. */
import { Database } from 'bun:sqlite';
import { SCHEMA, ensureMigrationControls } from './schema.js';
import { config } from '../config.js';
import { projection, rewriteItem } from './migration-projection.js';
import { createBoardRepository } from '../boards/board.repository-core.js';

const latestWatermark = (db, userId) => db.query('SELECT COALESCE(MAX(id), 0) AS value FROM change_journal WHERE user_id = ?').get(userId).value;
const state = (db) => db.query('SELECT * FROM migration_control WHERE id = 1').get();
const assertRun = (db, runId) => {
  const current = state(db);
  if (current.sharing_enabled || current.storage_mode !== 'legacy' || current.write_gate_closed || current.operator_override) throw new Error('Migration requires private legacy storage with the write gate open.');
  if (current.active_run_id !== runId || !db.query('SELECT id FROM migration_runs WHERE id = ?').get(runId)) throw new Error('Migration run is not active.');
};
const stable = (value) => {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
};
const canonical = (rows) => JSON.stringify(stable(rows.map((row) => ({ ...row, ...(typeof row.data === 'string' ? { data: JSON.parse(row.data) } : {}) })).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
const readProjection = (db, userId) => ({
  boards: db.query('SELECT id, owner_user_id, parent_board_id, kind, title, created_at, updated_at FROM boards_v2 WHERE owner_user_id = ?').all(userId),
  items: db.query('SELECT i.id, i.board_id, i.type, i.x, i.y, i.data, i.position, i.updated_at, i.updated_by FROM board_items_v2 i JOIN boards_v2 b ON b.id = i.board_id WHERE b.owner_user_id = ?').all(userId)
});

export const prepare = (db, backupIdentity) => db.transaction(() => {
  const current = state(db);
  if (current.storage_mode !== 'legacy' || current.sharing_enabled || current.write_gate_closed || current.operator_override) throw new Error('Prepare requires private legacy storage with the write gate open.');
  if (typeof backupIdentity !== 'string' || !backupIdentity.trim()) throw new Error('Prepare requires --backup with an existing backup identity.');
  const runId = crypto.randomUUID();
  const watermark = db.query('SELECT COALESCE(MAX(id), 0) AS value FROM change_journal').get().value;
  db.query('INSERT INTO migration_runs (id, source_schema_version, backup_identity, source_watermark) VALUES (?, ?, ?, ?)').run(runId, 'legacy-snapshot-v1', backupIdentity, watermark);
  db.query("UPDATE migration_control SET active_run_id = ?, source_schema_version = 'legacy-snapshot-v1', backup_identity = ?, phase = 'prepared', updated_at = CURRENT_TIMESTAMP WHERE id = 1").run(runId, backupIdentity);
  return { runId, watermark };
}).immediate();

export const backfill = (db, runId) => {
  assertRun(db, runId);
  const users = db.query('SELECT id FROM users ORDER BY id').all();
  let completed = 0;
  for (const user of users) {
    db.transaction(() => {
      assertRun(db, runId);
      if (!db.query('SELECT id FROM users WHERE id = ?').get(user.id)) return;
      const watermark = latestWatermark(db, user.id);
      const previous = db.query('SELECT replay_watermark, status FROM migration_accounts WHERE run_id = ? AND user_id = ?').get(runId, user.id);
      if (previous?.status === 'backfilled' && previous.replay_watermark === watermark) return;
      const data = projection(db, user.id, { allocate: true });
      db.query('DELETE FROM boards_v2 WHERE owner_user_id = ?').run(user.id);
      const boardInsert = db.query('INSERT INTO boards_v2 (id, owner_user_id, parent_board_id, kind, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      for (const board of data.boards) boardInsert.run(board.id, board.owner_user_id, board.parent_board_id, board.kind, board.title, board.created_at, board.updated_at);
      const itemInsert = db.query('INSERT INTO board_items_v2 (id, board_id, type, x, y, data, position, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
      for (const item of data.items) itemInsert.run(item.id, item.board_id, item.type, item.x, item.y, item.data, item.position, item.updated_at, item.updated_by);
      db.query("INSERT INTO migration_accounts (run_id, user_id, snapshot_watermark, replay_watermark, status) VALUES (?, ?, ?, ?, 'backfilled') ON CONFLICT (run_id, user_id) DO UPDATE SET snapshot_watermark = excluded.snapshot_watermark, replay_watermark = excluded.replay_watermark, status = 'backfilled', error = NULL, updated_at = CURRENT_TIMESTAMP").run(runId, user.id, watermark, watermark);
      db.query("UPDATE migration_runs SET phase = 'backfilled', completed_at = NULL WHERE id = ?").run(runId);
      db.query("UPDATE migration_control SET phase = 'backfilled' WHERE id = 1").run();
      completed += 1;
    }).immediate();
  }
  return { accounts: users.length, refreshed: completed };
};

// Replay is a resumable account snapshot. Journal rows identify accounts that
// changed; their complete current snapshot is then copied atomically. This
// avoids treating journal payloads as an executable command stream.
export const replay = backfill;

const withoutBoardUpdateTime = (boards) => boards.map((row) => {
  const board = { ...row };
  delete board.updated_at;
  return board;
});

const validateCore = (db, runId, { compareBoardUpdatedAt = true } = {}) => {
  const users = db.query('SELECT id FROM users ORDER BY id').all();
  let boards = 0; let items = 0;
  for (const user of users) {
    const checkpoint = db.query('SELECT * FROM migration_accounts WHERE run_id = ? AND user_id = ?').get(runId, user.id);
    if (!checkpoint || checkpoint.status !== 'backfilled' || checkpoint.replay_watermark !== latestWatermark(db, user.id)) throw new Error(`Account ${user.id} needs backfill or replay.`);
    const expected = projection(db, user.id, { allocate: false });
    const actual = readProjection(db, user.id);
    const expectedBoards = compareBoardUpdatedAt ? expected.boards : withoutBoardUpdateTime(expected.boards);
    const actualBoards = compareBoardUpdatedAt ? actual.boards : withoutBoardUpdateTime(actual.boards);
    if (canonical(expectedBoards) !== canonical(actualBoards)) throw new Error(`Account ${user.id}: canonical board export mismatch.`);
    if (canonical(expected.items) !== canonical(actual.items)) throw new Error(`Account ${user.id}: canonical item export mismatch.`);
    boards += actual.boards.length; items += actual.items.length;
  }
  if (db.query('PRAGMA foreign_key_check').all().length) throw new Error('Database foreign key validation failed.');
  return { ok: true, accounts: users.length, boards, items };
};
export const validate = (db, runId) => db.transaction(() => {
  assertRun(db, runId);
  const result = validateCore(db, runId);
  db.query("UPDATE migration_runs SET phase = 'validated' WHERE id = ?").run(runId);
  return result;
}).immediate();

export const rollbackRehearsal = (db, runId) => db.transaction(() => {
  assertRun(db, runId);
  // The immediate transaction drains prior writers and prevents any new writer
  // from committing between validation and reverse mirroring.
  validateCore(db, runId);
  db.query("UPDATE migration_control SET write_gate_closed = 1, operator_override = 1, phase = 'rollback-rehearsal' WHERE id = 1").run();
  for (const user of db.query('SELECT id FROM users ORDER BY id').all()) {
    const maps = db.query('SELECT * FROM board_id_map WHERE user_id = ?').all(user.id);
    const boardMap = new Map(maps.filter((row) => row.legacy_kind === 'board').map((row) => [row.new_id, row.legacy_id]));
    const itemMap = new Map(maps.filter((row) => row.legacy_kind === 'item').map((row) => [row.new_id, row.legacy_id]));
    const current = readProjection(db, user.id);
    db.query('DELETE FROM board_items WHERE user_id = ?').run(user.id);
    const insert = db.query('INSERT INTO board_items (id, user_id, parent_board_id, type, x, y, data, position, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const item of current.items) {
      if (!itemMap.has(item.id) || !boardMap.has(item.board_id)) throw new Error('Reverse mapping is missing.');
      const legacy = rewriteItem(item, boardMap, itemMap);
      insert.run(legacy.id, user.id, legacy.board_id, legacy.type, legacy.x, legacy.y, legacy.data, legacy.position, legacy.updated_at);
    }
    db.query('UPDATE migration_accounts SET replay_watermark = ? WHERE run_id = ? AND user_id = ?').run(latestWatermark(db, user.id), runId, user.id);
  }
  const result = validateCore(db, runId);
  db.query("UPDATE migration_control SET write_gate_closed = 0, operator_override = 0, phase = 'rollback-rehearsed', updated_at = CURRENT_TIMESTAMP WHERE id = 1").run();
  db.query("UPDATE migration_runs SET phase = 'rollback-rehearsed', completed_at = CURRENT_TIMESTAMP WHERE id = ?").run(runId);
  return { ...result, writeGateClosed: false, sharingEnabled: false };
}).immediate();

// Cutover is one immediate transaction. The gate drains legacy writers before
// the mode changes, then opens only after v2 is authoritative.
export const cutover = (db, runId) => db.transaction(() => {
  assertRun(db, runId);
  if (!['validated', 'rollback-rehearsed'].includes(db.query('SELECT phase FROM migration_runs WHERE id = ?').get(runId)?.phase)) throw new Error('Run validate before cutover.');
  db.query("UPDATE migration_control SET write_gate_closed = 1, operator_override = 1, phase = 'cutover-gate', updated_at = CURRENT_TIMESTAMP WHERE id = 1").run();
  // The gate is held for this final source snapshot. No legacy writer can
  // commit between the final read and the mode switch.
  for (const user of db.query('SELECT id FROM users ORDER BY id').all()) {
    const finalWatermark = latestWatermark(db, user.id);
    const checkpoint = db.query('SELECT replay_watermark, status FROM migration_accounts WHERE run_id = ? AND user_id = ?').get(runId, user.id);
    if (checkpoint?.status === 'backfilled' && checkpoint.replay_watermark === finalWatermark) continue;
    const data = projection(db, user.id, { allocate: true });
    db.query('DELETE FROM boards_v2 WHERE owner_user_id = ?').run(user.id);
    const boardInsert = db.query('INSERT INTO boards_v2 (id, owner_user_id, parent_board_id, kind, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const board of data.boards) boardInsert.run(board.id, board.owner_user_id, board.parent_board_id, board.kind, board.title, board.created_at, board.updated_at);
    const itemInsert = db.query('INSERT INTO board_items_v2 (id, board_id, type, x, y, data, position, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const item of data.items) itemInsert.run(item.id, item.board_id, item.type, item.x, item.y, item.data, item.position, item.updated_at, item.updated_by);
    const watermark = latestWatermark(db, user.id);
    db.query("INSERT INTO migration_accounts (run_id, user_id, snapshot_watermark, replay_watermark, status) VALUES (?, ?, ?, ?, 'backfilled') ON CONFLICT (run_id, user_id) DO UPDATE SET snapshot_watermark = excluded.snapshot_watermark, replay_watermark = excluded.replay_watermark, status = 'backfilled', error = NULL, updated_at = CURRENT_TIMESTAMP").run(runId, user.id, watermark, watermark);
  }
  validateCore(db, runId);
  db.query("UPDATE migration_control SET storage_mode = 'v2', write_gate_closed = 0, operator_override = 0, phase = 'v2-active', updated_at = CURRENT_TIMESTAMP WHERE id = 1").run();
  // Read each board through the application boundary before the switch commits.
  const repository = createBoardRepository(db);
  for (const user of db.query('SELECT id FROM users').all()) {
    const maps = db.query('SELECT * FROM board_id_map WHERE user_id = ?').all(user.id);
    const boardMap = new Map(maps.filter((row) => row.legacy_kind === 'board').map((row) => [row.new_id, row.legacy_id]));
    const itemMap = new Map(maps.filter((row) => row.legacy_kind === 'item').map((row) => [row.new_id, row.legacy_id]));
    const data = projection(db, user.id, { allocate: false });
    for (const board of data.boards) {
      const expected = data.items.filter((item) => item.board_id === board.id).map((item) => {
        const row = rewriteItem(item, boardMap, itemMap);
        return { id: row.id, type: row.type, x: row.x, y: row.y, data: row.data };
      });
      if (canonical(expected) !== canonical(repository.listBoardItems(boardMap.get(board.id), user.id))) throw new Error('Application repository export mismatch.');
    }
  }
  db.query("UPDATE migration_runs SET phase = 'v2-active' WHERE id = ?").run(runId);
  return { storageMode: 'v2', writeGateClosed: false, sharingEnabled: false };
}).immediate();

// Rollback captures all acknowledged v2 repository writes. It never restores
// the backup: it reverse-mirrors the current v2 state through the durable ID
// map, validates the result, and then reopens legacy storage.
const reverseMirror = (db, runId) => {
  for (const user of db.query('SELECT id FROM users ORDER BY id').all()) {
    const rows = db.query('SELECT * FROM board_id_map WHERE user_id = ?').all(user.id);
    const boardMap = new Map(rows.filter((r) => r.legacy_kind === 'board').map((r) => [r.new_id, r.legacy_id]));
    const itemMap = new Map(rows.filter((r) => r.legacy_kind === 'item').map((r) => [r.new_id, r.legacy_id]));
    const boards = db.query('SELECT * FROM boards_v2 WHERE owner_user_id = ?').all(user.id);
    db.query('DELETE FROM boards WHERE user_id = ?').run(user.id);
    const boardInsert = db.query('INSERT INTO boards (id, user_id, kind, title, created_at) VALUES (?, ?, ?, ?, ?)');
    for (const board of boards) {
      if (!boardMap.has(board.id)) throw new Error(`Reverse mapping is missing for board ${board.id}.`);
      boardInsert.run(boardMap.get(board.id), user.id, board.kind, board.title, board.created_at);
    }
    const items = db.query('SELECT i.id, i.board_id, i.type, i.x, i.y, i.data, i.position, i.updated_at FROM board_items_v2 i JOIN boards_v2 b ON b.id = i.board_id WHERE b.owner_user_id = ?').all(user.id);
    db.query('DELETE FROM board_items WHERE user_id = ?').run(user.id);
    const insert = db.query('INSERT INTO board_items (id, user_id, parent_board_id, type, x, y, data, position, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const item of items) {
      if (!itemMap.has(item.id) || !boardMap.has(item.board_id)) throw new Error(`Reverse mapping is missing for item ${item.id}.`);
      const legacy = rewriteItem(item, boardMap, itemMap); insert.run(legacy.id, user.id, legacy.board_id, legacy.type, legacy.x, legacy.y, legacy.data, legacy.position, legacy.updated_at);
    }
    const watermark = latestWatermark(db, user.id);
    db.query("INSERT INTO migration_accounts (run_id, user_id, snapshot_watermark, replay_watermark, status) VALUES (?, ?, ?, ?, 'backfilled') ON CONFLICT (run_id, user_id) DO UPDATE SET replay_watermark = excluded.replay_watermark, status = 'backfilled', updated_at = CURRENT_TIMESTAMP").run(runId, user.id, watermark, watermark);
  }
};

export const rollback = (db, runId) => {
  db.exec('BEGIN IMMEDIATE');
  try {
    const current = state(db);
    const retry = current.phase === 'rollback-failed' && current.write_gate_closed;
    if (!runId || current.active_run_id !== runId || current.sharing_enabled || current.storage_mode !== 'v2' || current.operator_override || (current.write_gate_closed && !retry)) throw new Error('Rollback requires an active private v2 migration run.');
    if (db.query('SELECT 1 FROM board_members LIMIT 1').get() || db.query('SELECT 1 FROM board_invites LIMIT 1').get()) throw new Error('Rollback is blocked after sharing records exist.');
    db.query("UPDATE migration_control SET write_gate_closed = 1, operator_override = 1, phase = 'rollback-gate' WHERE id = 1").run();
    db.exec('SAVEPOINT reverse_copy');
    try {
      reverseMirror(db, runId);
      // Validate the copied legacy records while the gate is still held.
      validateCore(db, runId, { compareBoardUpdatedAt: false });
      db.exec('RELEASE SAVEPOINT reverse_copy');
    } catch (error) {
      db.exec('ROLLBACK TO SAVEPOINT reverse_copy');
      db.exec('RELEASE SAVEPOINT reverse_copy');
      db.query("UPDATE migration_control SET storage_mode = 'v2', write_gate_closed = 1, operator_override = 0, phase = 'rollback-failed', updated_at = CURRENT_TIMESTAMP WHERE id = 1").run();
      db.exec('COMMIT');
      throw new Error(`Rollback failed; v2 remains authoritative and the write gate is closed: ${error.message}`, { cause: error });
    }
    db.query("UPDATE migration_control SET storage_mode = 'legacy', write_gate_closed = 0, operator_override = 0, phase = 'rolled-back', updated_at = CURRENT_TIMESTAMP WHERE id = 1").run();
    db.query("UPDATE migration_runs SET phase = 'rolled-back', completed_at = CURRENT_TIMESTAMP WHERE id = ?").run(runId);
    db.exec('COMMIT');
    return { storageMode: 'legacy', writeGateClosed: false, sharingEnabled: false };
  } catch (error) {
    // The failure branch above commits its durable safety state. This branch
    // only handles errors before the savepoint was established.
    try { db.exec('ROLLBACK'); } catch { /* transaction already committed */ }
    throw error;
  }
};

// Sharing is a deliberate operator boundary. Once enabled, rollback is
// permanently blocked because member identity and invitation state are part of
// the v2 contract.
export const enableSharing = (db) => db.transaction(() => {
  const current = state(db);
  if (current.storage_mode !== 'v2' || current.write_gate_closed || current.operator_override) throw new Error('Sharing requires open v2 storage.');
  if (current.sharing_enabled) return { sharingEnabled: true };
  const invalid = db.query("SELECT 1 FROM board_members m JOIN boards_v2 b ON b.id = m.board_id WHERE m.role != 'viewer' OR b.kind IN ('home', 'unsorted') LIMIT 1").get();
  const invalidInvite = db.query("SELECT 1 FROM board_invites i JOIN boards_v2 b ON b.id = i.board_id WHERE i.role != 'viewer' OR b.kind IN ('home', 'unsorted') LIMIT 1").get();
  if (invalid || invalidInvite) throw new Error('Sharing validation failed: only viewer grants on shareable boards are allowed.');
  db.query("UPDATE migration_control SET sharing_enabled = 1, phase = 'sharing-enabled', updated_at = CURRENT_TIMESTAMP WHERE id = 1").run();
  return { sharingEnabled: true, rollbackBlocked: true };
}).immediate();

const main = () => {
  const args = new Map();
  for (let i = 2; i < Bun.argv.length; i += 2) {
    const name = Bun.argv[i]; const value = Bun.argv[i + 1];
    if (!['--action', '--db', '--backup', '--run'].includes(name) || !value || value.startsWith('--')) throw new Error('Use --action prepare|backfill|replay|validate|rollback-rehearsal|cutover|rollback [--db path] [--backup identity] [--run id].');
    args.set(name, value);
  }
  const action = args.get('--action');
  if (!['prepare', 'backfill', 'replay', 'validate', 'rollback-rehearsal', 'cutover', 'rollback', 'enable-sharing'].includes(action)) throw new Error('A valid --action is required.');
  const db = new Database(args.get('--db') || config.databasePath, { create: false, readwrite: true });
  try {
    db.exec(SCHEMA);
    ensureMigrationControls(db);
    const runId = args.get('--run') || state(db).active_run_id;
    const result = action === 'prepare' ? prepare(db, args.get('--backup')) : action === 'validate' ? validate(db, runId) : action === 'rollback-rehearsal' ? rollbackRehearsal(db, runId) : action === 'cutover' ? cutover(db, runId) : action === 'rollback' ? rollback(db, runId) : action === 'enable-sharing' ? enableSharing(db) : action === 'replay' ? replay(db, runId) : backfill(db, runId);
    console.log(JSON.stringify(result, null, 2));
  } finally { db.close(); }
};
if (import.meta.main) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
