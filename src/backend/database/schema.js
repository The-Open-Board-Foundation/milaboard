const MIGRATION_GATES = `
  CREATE TRIGGER IF NOT EXISTS migration_gate_board_items_insert BEFORE INSERT ON board_items WHEN ((SELECT storage_mode FROM migration_control WHERE id = 1) = 'v2' AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0) OR ((SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0) BEGIN SELECT RAISE(ABORT, 'Legacy writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_board_items_update BEFORE UPDATE ON board_items WHEN ((SELECT storage_mode FROM migration_control WHERE id = 1) = 'v2' AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0) OR ((SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0) BEGIN SELECT RAISE(ABORT, 'Legacy writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_board_items_delete BEFORE DELETE ON board_items WHEN ((SELECT storage_mode FROM migration_control WHERE id = 1) = 'v2' AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0 AND EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id)) OR ((SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0) BEGIN SELECT RAISE(ABORT, 'Legacy writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_users_insert BEFORE INSERT ON users WHEN (SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0 BEGIN SELECT RAISE(ABORT, 'Legacy writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_users_update BEFORE UPDATE ON users WHEN (SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0 BEGIN SELECT RAISE(ABORT, 'Legacy writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_users_delete BEFORE DELETE ON users WHEN (SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0 BEGIN SELECT RAISE(ABORT, 'Legacy writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_boards_insert BEFORE INSERT ON boards WHEN ((SELECT storage_mode FROM migration_control WHERE id = 1) = 'v2' AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0) OR ((SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0) BEGIN SELECT RAISE(ABORT, 'Legacy writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_boards_update BEFORE UPDATE ON boards WHEN ((SELECT storage_mode FROM migration_control WHERE id = 1) = 'v2' AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0) OR ((SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0) BEGIN SELECT RAISE(ABORT, 'Legacy writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_boards_delete BEFORE DELETE ON boards WHEN ((SELECT storage_mode FROM migration_control WHERE id = 1) = 'v2' AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0 AND EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id)) OR ((SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0) BEGIN SELECT RAISE(ABORT, 'Legacy writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_v2_items_insert BEFORE INSERT ON board_items_v2 WHEN (SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0 BEGIN SELECT RAISE(ABORT, 'V2 writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_v2_items_update BEFORE UPDATE ON board_items_v2 WHEN (SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0 BEGIN SELECT RAISE(ABORT, 'V2 writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_v2_items_delete BEFORE DELETE ON board_items_v2 WHEN (SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0 BEGIN SELECT RAISE(ABORT, 'V2 writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_v2_boards_insert BEFORE INSERT ON boards_v2 WHEN (SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0 BEGIN SELECT RAISE(ABORT, 'V2 writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_v2_boards_update BEFORE UPDATE ON boards_v2 WHEN (SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0 BEGIN SELECT RAISE(ABORT, 'V2 writes are paused during migration.'); END;
  CREATE TRIGGER IF NOT EXISTS migration_gate_v2_boards_delete BEFORE DELETE ON boards_v2 WHEN (SELECT write_gate_closed FROM migration_control WHERE id = 1) = 1 AND (SELECT operator_override FROM migration_control WHERE id = 1) = 0 BEGIN SELECT RAISE(ABORT, 'V2 writes are paused during migration.'); END;
`;

export const SCHEMA = `
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL COLLATE NOCASE,
    first_name TEXT NOT NULL,
    last_name TEXT,
    password_hash TEXT NOT NULL,
    home_board_id TEXT NOT NULL UNIQUE,
    settings_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS account_security_locks (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL DEFAULT 'security incident',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS boards (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'board' CHECK (kind IN ('board', 'home', 'unsorted')),
    title TEXT NOT NULL DEFAULT 'Board',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, id)
  );

  CREATE TABLE IF NOT EXISTS board_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_board_id TEXT NOT NULL,
    type TEXT NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    data TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_boards_owner ON boards(user_id, kind);
  CREATE INDEX IF NOT EXISTS idx_board_items_parent ON board_items(user_id, parent_board_id, position);

  -- Phase 1 migration shadow tables. They are deliberately separate from the
  -- legacy snapshot tables until the operator has validated the cutover.
  CREATE TABLE IF NOT EXISTS boards_v2 (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_board_id TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('board', 'home', 'unsorted')),
    title TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS board_items_v2 (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    data TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL DEFAULT 0,
    updated_by TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  -- Phase 2 persistent operation idempotency and field conflict records.
  CREATE TABLE IF NOT EXISTS mutation_dedup (
    actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    mutation_id TEXT NOT NULL,
    result_json TEXT NOT NULL,
    inverse_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    PRIMARY KEY (actor_user_id, board_id, mutation_id)
  );
  CREATE INDEX IF NOT EXISTS idx_mutation_dedup_expiry ON mutation_dedup(expires_at);
  CREATE TABLE IF NOT EXISTS mutation_expired (
    actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    mutation_id TEXT NOT NULL,
    expired_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (actor_user_id, board_id, mutation_id)
  );
  CREATE TABLE IF NOT EXISTS operation_epoch (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  INSERT OR IGNORE INTO operation_epoch (id, value) VALUES (1, lower(hex(randomblob(16))));
  CREATE TABLE IF NOT EXISTS field_versions (
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    field_path TEXT NOT NULL,
    revision INTEGER NOT NULL,
    updated_by TEXT,
    PRIMARY KEY (board_id, item_id, field_path)
  );
  CREATE TABLE IF NOT EXISTS item_tombstones (
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    deleted_revision INTEGER NOT NULL,
    deleted_by TEXT,
    payload_json TEXT,
    deleted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (board_id, item_id)
  );

  CREATE TABLE IF NOT EXISTS board_members (
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
    added_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TEXT,
    PRIMARY KEY (board_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_board_members_user ON board_members(user_id, revoked_at);

  CREATE TABLE IF NOT EXISTS board_invites (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    email TEXT NOT NULL COLLATE NOCASE,
    invited_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
    token_hash TEXT NOT NULL UNIQUE,
    invited_by TEXT NOT NULL REFERENCES users(id),
    expires_at TEXT NOT NULL,
    accepted_at TEXT,
    revoked_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_board_invites_board ON board_invites(board_id, revoked_at, expires_at);
  CREATE INDEX IF NOT EXISTS idx_board_invites_email ON board_invites(email, revoked_at, expires_at);

  CREATE TABLE IF NOT EXISTS board_id_map (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    legacy_kind TEXT NOT NULL CHECK (legacy_kind IN ('board', 'item')),
    legacy_id TEXT NOT NULL,
    new_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, legacy_kind, legacy_id),
    UNIQUE (legacy_kind, new_id)
  );

  CREATE TABLE IF NOT EXISTS migration_control (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    phase TEXT NOT NULL DEFAULT 'idle',
    write_gate_closed INTEGER NOT NULL DEFAULT 0,
    sharing_enabled INTEGER NOT NULL DEFAULT 0,
    active_run_id TEXT,
    source_schema_version TEXT,
    backup_identity TEXT,
    operator_override INTEGER NOT NULL DEFAULT 0,
    storage_mode TEXT NOT NULL DEFAULT 'legacy' CHECK (storage_mode IN ('legacy', 'v2')),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  INSERT OR IGNORE INTO migration_control (id) VALUES (1);

  CREATE TABLE IF NOT EXISTS migration_runs (
    id TEXT PRIMARY KEY,
    source_schema_version TEXT NOT NULL,
    backup_identity TEXT NOT NULL,
    source_watermark INTEGER NOT NULL,
    phase TEXT NOT NULL DEFAULT 'prepared',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS migration_accounts (
    run_id TEXT NOT NULL REFERENCES migration_runs(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    snapshot_watermark INTEGER NOT NULL,
    replay_watermark INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    error TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (run_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS change_journal (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    source_table TEXT NOT NULL,
    source_key TEXT NOT NULL,
    operation TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_change_journal_user ON change_journal(user_id, id);
  CREATE INDEX IF NOT EXISTS idx_migration_accounts_status ON migration_accounts(run_id, status);

  -- Triggers keep the journal append in the same SQLite transaction as every
  -- legacy write. Passwords and other secrets are intentionally excluded.
  CREATE TRIGGER IF NOT EXISTS journal_board_item_insert AFTER INSERT ON board_items BEGIN
    INSERT INTO change_journal (user_id, source_table, source_key, operation, payload_json)
    VALUES (NEW.user_id, 'board_items', NEW.id, 'insert', json_object('id', NEW.id, 'userId', NEW.user_id, 'parentBoardId', NEW.parent_board_id, 'type', NEW.type, 'x', NEW.x, 'y', NEW.y, 'data', NEW.data, 'position', NEW.position));
  END;
  CREATE TRIGGER IF NOT EXISTS journal_board_item_update AFTER UPDATE ON board_items BEGIN
    INSERT INTO change_journal (user_id, source_table, source_key, operation, payload_json)
    VALUES (NEW.user_id, 'board_items', NEW.id, 'update', json_object('id', NEW.id, 'userId', NEW.user_id, 'parentBoardId', NEW.parent_board_id, 'type', NEW.type, 'x', NEW.x, 'y', NEW.y, 'data', NEW.data, 'position', NEW.position));
  END;
  CREATE TRIGGER IF NOT EXISTS journal_board_item_delete AFTER DELETE ON board_items BEGIN
    INSERT INTO change_journal (user_id, source_table, source_key, operation, payload_json)
    VALUES (OLD.user_id, 'board_items', OLD.id, 'delete', json_object('id', OLD.id, 'userId', OLD.user_id, 'parentBoardId', OLD.parent_board_id));
  END;
  CREATE TRIGGER IF NOT EXISTS journal_user_insert AFTER INSERT ON users BEGIN
    INSERT INTO change_journal (user_id, source_table, source_key, operation, payload_json)
    VALUES (NEW.id, 'users', NEW.id, 'insert', json_object('id', NEW.id, 'email', NEW.email, 'homeBoardId', NEW.home_board_id));
  END;
  CREATE TRIGGER IF NOT EXISTS journal_user_update AFTER UPDATE OF email, home_board_id ON users BEGIN
    INSERT INTO change_journal (user_id, source_table, source_key, operation, payload_json)
    VALUES (NEW.id, 'users', NEW.id, 'update', json_object('id', NEW.id, 'email', NEW.email, 'homeBoardId', NEW.home_board_id));
  END;
  CREATE TRIGGER IF NOT EXISTS journal_user_delete BEFORE DELETE ON users BEGIN
    INSERT INTO change_journal (user_id, source_table, source_key, operation, payload_json)
    VALUES (OLD.id, 'users', OLD.id, 'delete', json_object('id', OLD.id, 'email', OLD.email, 'homeBoardId', OLD.home_board_id));
  END;
  CREATE TRIGGER IF NOT EXISTS journal_board_insert AFTER INSERT ON boards BEGIN
    INSERT INTO change_journal (user_id, source_table, source_key, operation, payload_json)
    VALUES (NEW.user_id, 'boards', NEW.id, 'insert', json_object('id', NEW.id, 'userId', NEW.user_id, 'kind', NEW.kind, 'title', NEW.title));
  END;
  CREATE TRIGGER IF NOT EXISTS journal_board_update AFTER UPDATE ON boards BEGIN
    INSERT INTO change_journal (user_id, source_table, source_key, operation, payload_json)
    VALUES (NEW.user_id, 'boards', NEW.id, 'update', json_object('id', NEW.id, 'userId', NEW.user_id, 'kind', NEW.kind, 'title', NEW.title));
  END;
  CREATE TRIGGER IF NOT EXISTS journal_board_delete AFTER DELETE ON boards BEGIN
    INSERT INTO change_journal (user_id, source_table, source_key, operation, payload_json)
    VALUES (OLD.user_id, 'boards', OLD.id, 'delete', json_object('id', OLD.id, 'userId', OLD.user_id, 'kind', OLD.kind, 'title', OLD.title));
  END;
  ${MIGRATION_GATES}
`;

// This is intentionally additive. Existing databases may have been created by
// an earlier Phase 1 schema, so CREATE TABLE cannot add storage_mode to them.
export const ensureMigrationControls = (db) => db.transaction(() => {
  const columns = db.query('PRAGMA table_info(migration_control)').all();
  if (!columns.some((column) => column.name === 'storage_mode')) {
    db.exec("ALTER TABLE migration_control ADD COLUMN storage_mode TEXT NOT NULL DEFAULT 'legacy'");
  }
  db.query("UPDATE migration_control SET storage_mode = 'legacy' WHERE storage_mode IS NULL OR storage_mode = ''").run();
  const invalid = db.query("SELECT storage_mode FROM migration_control WHERE storage_mode NOT IN ('legacy', 'v2')").get();
  if (invalid) throw new Error(`Invalid migration storage mode: ${invalid.storage_mode}.`);
  // Replace gate triggers created by older Phase 1 builds. Trigger creation
  // uses IF NOT EXISTS, so an explicit drop is required for rule upgrades.
  for (const name of ['board_items_insert', 'board_items_update', 'board_items_delete', 'users_insert', 'users_update', 'users_delete', 'boards_insert', 'boards_update', 'boards_delete', 'v2_items_insert', 'v2_items_update', 'v2_items_delete', 'v2_boards_insert', 'v2_boards_update', 'v2_boards_delete']) db.exec(`DROP TRIGGER IF EXISTS migration_gate_${name}`);
  db.exec(MIGRATION_GATES);
}).immediate();
