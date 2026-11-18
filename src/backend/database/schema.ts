import { isValidBoardBackground } from '../../shared/domain/boardBackground';
import { parseBoardColorPalette } from '../../shared/domain/boardDefaultColorPalette';

export const SCHEMA_VERSION = 34;

export const GOOGLE_AUTH_SCHEMA_DDL = `
  CREATE TABLE auth_identities (
    provider TEXT NOT NULL CHECK (provider = 'google'),
    subject TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (provider, subject)
  );
  CREATE UNIQUE INDEX auth_identities_user ON auth_identities(user_id, provider);
  CREATE TABLE google_auth_states (
    state_hash TEXT PRIMARY KEY,
    code_verifier TEXT NOT NULL,
    nonce TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('login', 'link')),
    return_to TEXT NOT NULL DEFAULT '/',
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    session_hash TEXT,
    credential_hash TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    CHECK ((purpose = 'login' AND user_id IS NULL AND session_hash IS NULL)
      OR (purpose = 'link' AND user_id IS NOT NULL AND session_hash IS NOT NULL AND credential_hash IS NOT NULL))
  );
  CREATE INDEX google_auth_states_expiry ON google_auth_states(expires_at);
`;

export const APPLE_AUTH_SCHEMA_DDL = `
  ALTER TABLE auth_identities RENAME TO auth_identities_google_only;
  CREATE TABLE auth_identities (
    provider TEXT NOT NULL CHECK (provider IN ('google', 'apple')),
    subject TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (provider, subject)
  );
  INSERT INTO auth_identities (provider, subject, user_id, created_at)
    SELECT provider, subject, user_id, created_at FROM auth_identities_google_only;
  DROP TABLE auth_identities_google_only;
  CREATE UNIQUE INDEX auth_identities_user ON auth_identities(user_id, provider);
  CREATE TABLE apple_auth_states (
    state_hash TEXT PRIMARY KEY,
    nonce TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('login', 'link')),
    return_to TEXT NOT NULL DEFAULT '/',
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    session_hash TEXT,
    credential_hash TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    CHECK ((purpose = 'login' AND user_id IS NULL AND session_hash IS NULL)
      OR (purpose = 'link' AND user_id IS NOT NULL AND session_hash IS NOT NULL AND credential_hash IS NOT NULL))
  );
  CREATE INDEX apple_auth_states_expiry ON apple_auth_states(expires_at);
  CREATE TABLE apple_link_completions (
    ticket_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_hash TEXT NOT NULL,
    credential_hash TEXT NOT NULL,
    subject TEXT NOT NULL,
    email TEXT,
    return_to TEXT NOT NULL DEFAULT '/',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX apple_link_completions_expiry ON apple_link_completions(expires_at);
`;

export const PASSWORD_RESET_SCHEMA_DDL = `
  CREATE TABLE password_reset_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    consumed_at TEXT
  );
  CREATE INDEX password_reset_tokens_user_expiry ON password_reset_tokens(user_id, expires_at);
  CREATE TABLE password_reset_cooldowns (
    user_id TEXT NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    next_allowed_at TEXT NOT NULL
  );
`;

export const BOARD_BACKGROUND_SCHEMA_DDL = `
  ALTER TABLE boards_v2 ADD COLUMN background_json TEXT
    CHECK (background_json IS NULL OR json_valid(background_json));
`;

export const BOARD_DEFAULT_COLOR_PALETTE_SCHEMA_DDL = `
  ALTER TABLE boards_v2 ADD COLUMN default_color_palette_json TEXT
    CHECK (default_color_palette_json IS NULL OR json_valid(default_color_palette_json));
`;

export const BOARD_PUBLISHED_FEEDBACK_SCHEMA_DDL = `
  ALTER TABLE boards_v2 ADD COLUMN published_feedback_enabled INTEGER NOT NULL DEFAULT 1
    CHECK (published_feedback_enabled IN (0, 1));
`;

export const TRASH_PURGE_RECEIPT_SCHEMA_DDL = `
  CREATE TABLE trash_purge_receipts (
    actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    intent_id TEXT NOT NULL CHECK (length(intent_id) = 36),
    scope_key TEXT NOT NULL CHECK (length(scope_key) BETWEEN 1 AND 512 AND json_valid(scope_key)),
    fingerprint TEXT NOT NULL CHECK (length(fingerprint) = 64),
    result_json TEXT NOT NULL CHECK (json_valid(result_json)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (actor_user_id, intent_id)
  );
  CREATE INDEX trash_purge_receipts_created ON trash_purge_receipts(created_at);
`;

export const LABEL_CATALOG_SCHEMA_DDL = `
  CREATE TABLE label_catalog (
    id TEXT PRIMARY KEY,
    creator_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
    color TEXT NOT NULL CHECK (length(color) = 7),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TEXT
  );
  CREATE INDEX label_catalog_creator_active
    ON label_catalog(creator_user_id, deleted_at, updated_at DESC, id);
`;

export const PUBLIC_BOARD_LINK_SCHEMA_DDL = `
  CREATE TABLE public_board_links (
    board_id TEXT NOT NULL PRIMARY KEY REFERENCES boards_v2(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TEXT
  );
`;

export const BOARD_EDITOR_LINK_SCHEMA_DDL = `
  CREATE TABLE board_editor_links (
    board_id TEXT NOT NULL PRIMARY KEY REFERENCES boards_v2(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TEXT
  );
`;

export const PUBLIC_LINK_PASSWORD_SCHEMA_DDL = `
  ALTER TABLE public_board_links ADD COLUMN password_hash TEXT;
  CREATE TABLE public_link_sessions (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES public_board_links(board_id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX public_link_sessions_board_expiry ON public_link_sessions(board_id, expires_at);
`;

export const PUBLIC_LINK_DOWNLOAD_SCHEMA_DDL = `
  ALTER TABLE public_board_links ADD COLUMN show_download_links INTEGER NOT NULL DEFAULT 1
    CHECK (show_download_links IN (0, 1));
`;

export const SYNCED_NOTE_SCHEMA_DDL = `
  CREATE TABLE synced_note_groups (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    shared_data TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX synced_note_groups_owner ON synced_note_groups(owner_user_id, id);
  CREATE TABLE synced_note_members (
    note_id TEXT PRIMARY KEY REFERENCES entity_ids(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL REFERENCES synced_note_groups(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX synced_note_members_group ON synced_note_members(group_id, note_id);
  CREATE TABLE synced_note_undo_revision_links (
    actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL REFERENCES synced_note_groups(id) ON DELETE CASCADE,
    from_revision INTEGER NOT NULL CHECK (from_revision >= 0),
    to_revision INTEGER NOT NULL CHECK (to_revision > from_revision),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (actor_user_id, group_id, from_revision)
  );
  CREATE INDEX synced_note_undo_revision_links_group
    ON synced_note_undo_revision_links(group_id, actor_user_id, from_revision);
`;

export const SYNCED_NOTE_DOCUMENT_TYPE_SCHEMA_DDL = `
  ALTER TABLE synced_note_groups ADD COLUMN item_type TEXT NOT NULL DEFAULT 'note'
    CHECK (item_type IN ('note', 'document'));
`;

export const BOARD_NOTIFICATION_SCHEMA_DDL = `
  CREATE TABLE user_board_notifications (
    id TEXT PRIMARY KEY,
    recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    seen_version INTEGER NOT NULL DEFAULT 0 CHECK (seen_version >= 0 AND seen_version <= version),
    actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (recipient_user_id, board_id)
  );
  CREATE INDEX user_board_notifications_recent
    ON user_board_notifications(recipient_user_id, updated_at DESC, id DESC);
`;

export const BOARD_NOTIFICATION_PREFERENCE_SCHEMA_DDL = `
  CREATE TABLE user_board_notification_preferences (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, board_id)
  );
  CREATE INDEX user_board_notification_preferences_board
    ON user_board_notification_preferences(board_id, user_id);
`;

export const TASK_REMINDER_NOTIFICATION_SCHEMA_DDL = `
  CREATE TABLE task_reminder_notifications (
    id TEXT PRIMARY KEY,
    recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    reminder_at TEXT NOT NULL,
    reminder_type TEXT NOT NULL CHECK (reminder_type IN ('9am', '9am_-1_day', '0', '-10', '-60')),
    task_text TEXT NOT NULL,
    list_title TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL CHECK (state IN ('pending', 'delivered')),
    delivered_at TEXT,
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (recipient_user_id, board_id, item_id, task_id, reminder_at),
    CHECK ((state = 'pending' AND delivered_at IS NULL AND read_at IS NULL)
      OR (state = 'delivered' AND delivered_at IS NOT NULL))
  );
  CREATE INDEX task_reminder_notifications_due
    ON task_reminder_notifications(state, reminder_at, id);
  CREATE INDEX task_reminder_notifications_inbox
    ON task_reminder_notifications(recipient_user_id, state, delivered_at DESC, id DESC);
`;

export const MENTION_NOTIFICATION_SCHEMA_DDL = `
  CREATE TABLE mention_notifications (
    id TEXT PRIMARY KEY,
    recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    item_id TEXT NOT NULL,
    container_id TEXT,
    context_type TEXT NOT NULL CHECK (context_type IN ('item', 'task', 'comment')),
    context_id TEXT NOT NULL,
    thread_id TEXT,
    task_id TEXT,
    context_path TEXT NOT NULL,
    mutation_id TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    read_at TEXT,
    UNIQUE (recipient_user_id, mutation_id, board_id, item_id, context_path)
  );
  CREATE INDEX mention_notifications_inbox
    ON mention_notifications(recipient_user_id, updated_at DESC, id DESC);
`;

export const TASK_ASSIGNMENT_NOTIFICATION_SCHEMA_DDL = `
  CREATE TABLE task_assignment_notifications (
    id TEXT PRIMARY KEY,
    recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    mutation_id TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    read_at TEXT,
    UNIQUE (recipient_user_id, mutation_id, board_id, item_id, task_id)
  );
  CREATE INDEX task_assignment_notifications_inbox
    ON task_assignment_notifications(recipient_user_id, updated_at DESC, id DESC);
`;

export const QUICK_NOTE_SCHEMA_DDL = `
  CREATE TABLE quick_notes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    create_key TEXT NOT NULL,
    create_hash TEXT NOT NULL CHECK (length(create_hash) = 64),
    content_json TEXT,
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'deleted', 'moved')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, create_key),
    CHECK ((state = 'active' AND content_json IS NOT NULL) OR (state IN ('deleted', 'moved') AND content_json IS NULL))
  );
  CREATE INDEX quick_notes_active_page ON quick_notes(user_id, state, created_at, id);
`;

export const PROFILE_PHOTO_SCHEMA_DDL = `
  CREATE TABLE user_profile_photos (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision > 0),
    content BLOB,
    content_type TEXT,
    sha256 TEXT,
    updated_at TEXT NOT NULL,
    CHECK ((content IS NULL AND content_type IS NULL AND sha256 IS NULL)
      OR (content IS NOT NULL AND typeof(content) = 'blob' AND length(content) BETWEEN 1 AND 2097152
        AND content_type IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp')
        AND sha256 IS NOT NULL AND length(sha256) = 64))
  );
`;

// Keep this as the single search-schema source for fresh databases and offline
// rebuilds of the derived search tables after a schema-version change.
export const SEARCH_SCHEMA_DDL = `
  CREATE TABLE search_documents (
    id INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    container_id TEXT,
    section TEXT NOT NULL CHECK (section IN ('canvas', 'unsorted')),
    type TEXT NOT NULL CHECK (type IN ('note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color', 'document', 'draw', 'arrow')),
    label TEXT NOT NULL,
    text TEXT NOT NULL,
    search_text TEXT NOT NULL
  );
  CREATE INDEX search_documents_board ON search_documents(board_id, type, item_id, container_id);
  CREATE TABLE search_index_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    projection_version INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO search_index_state(id, projection_version) VALUES (1, 0);

  CREATE VIRTUAL TABLE search_fts USING fts5(
    search_text,
    content='search_documents',
    content_rowid='id',
    tokenize='trigram'
  );
  CREATE TRIGGER search_documents_ai AFTER INSERT ON search_documents BEGIN
    INSERT INTO search_fts(rowid, search_text) VALUES (new.id, new.search_text);
  END;
  CREATE TRIGGER search_documents_ad AFTER DELETE ON search_documents BEGIN
    INSERT INTO search_fts(search_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
  END;
  CREATE TRIGGER search_documents_au AFTER UPDATE ON search_documents
    WHEN old.search_text IS NOT new.search_text BEGIN
    INSERT INTO search_fts(search_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
    INSERT INTO search_fts(rowid, search_text) VALUES (new.id, new.search_text);
  END;
`;

// Rebuild only the derived search document table. The FTS table stays in place;
// the projection version causes its contents to be refreshed at startup.
export const COLOR_SEARCH_DOCUMENTS_SCHEMA_DDL = `
  DROP TRIGGER search_documents_ai;
  DROP TRIGGER search_documents_ad;
  DROP TRIGGER search_documents_au;
  CREATE TABLE search_documents_color (
    id INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    container_id TEXT,
    section TEXT NOT NULL CHECK (section IN ('canvas', 'unsorted')),
    type TEXT NOT NULL CHECK (type IN ('note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color')),
    label TEXT NOT NULL,
    text TEXT NOT NULL,
    search_text TEXT NOT NULL
  );
  INSERT INTO search_documents_color(id, board_id, item_id, container_id, section, type, label, text, search_text)
    SELECT id, board_id, item_id, container_id, section, type, label, text, search_text FROM search_documents;
  DROP TABLE search_documents;
  ALTER TABLE search_documents_color RENAME TO search_documents;
  CREATE INDEX search_documents_board ON search_documents(board_id, type, item_id, container_id);
  CREATE TRIGGER search_documents_ai AFTER INSERT ON search_documents BEGIN
    INSERT INTO search_fts(rowid, search_text) VALUES (new.id, new.search_text);
  END;
  CREATE TRIGGER search_documents_ad AFTER DELETE ON search_documents BEGIN
    INSERT INTO search_fts(search_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
  END;
  CREATE TRIGGER search_documents_au AFTER UPDATE ON search_documents
    WHEN old.search_text IS NOT new.search_text BEGIN
    INSERT INTO search_fts(search_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
    INSERT INTO search_fts(rowid, search_text) VALUES (new.id, new.search_text);
  END;
`;

// Schema 19 adds Document items to the derived search table type constraint.
// Keep the schema 17/18 migration above unchanged for historical upgrades.
export const DOCUMENT_SEARCH_DOCUMENTS_SCHEMA_DDL = `
  DROP TRIGGER search_documents_ai;
  DROP TRIGGER search_documents_ad;
  DROP TRIGGER search_documents_au;
  CREATE TABLE search_documents_document (
    id INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    container_id TEXT,
    section TEXT NOT NULL CHECK (section IN ('canvas', 'unsorted')),
    type TEXT NOT NULL CHECK (type IN ('note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color', 'document')),
    label TEXT NOT NULL,
    text TEXT NOT NULL,
    search_text TEXT NOT NULL
  );
  INSERT INTO search_documents_document(id, board_id, item_id, container_id, section, type, label, text, search_text)
    SELECT id, board_id, item_id, container_id, section, type, label, text, search_text FROM search_documents;
  DROP TABLE search_documents;
  ALTER TABLE search_documents_document RENAME TO search_documents;
  CREATE INDEX search_documents_board ON search_documents(board_id, type, item_id, container_id);
  CREATE TRIGGER search_documents_ai AFTER INSERT ON search_documents BEGIN
    INSERT INTO search_fts(rowid, search_text) VALUES (new.id, new.search_text);
  END;
  CREATE TRIGGER search_documents_ad AFTER DELETE ON search_documents BEGIN
    INSERT INTO search_fts(search_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
  END;
  CREATE TRIGGER search_documents_au AFTER UPDATE ON search_documents
    WHEN old.search_text IS NOT new.search_text BEGIN
    INSERT INTO search_fts(search_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
    INSERT INTO search_fts(rowid, search_text) VALUES (new.id, new.search_text);
  END;
`;

// Schema 21 extends the derived search table without changing stored board data.
export const DRAW_SEARCH_DOCUMENTS_SCHEMA_DDL = DOCUMENT_SEARCH_DOCUMENTS_SCHEMA_DDL.replace(
  "'table', 'color', 'document'",
  "'table', 'color', 'document', 'draw'"
);

// Schema 22 adds lines to the derived search table for visible labels.
export const LINE_SEARCH_DOCUMENTS_SCHEMA_DDL = DRAW_SEARCH_DOCUMENTS_SCHEMA_DDL.replace(
  "'table', 'color', 'document', 'draw'",
  "'table', 'color', 'document', 'draw', 'arrow'"
);

export const SCHEMA_DDL = `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL COLLATE NOCASE,
    first_name TEXT NOT NULL,
    last_name TEXT,
    password_hash TEXT NOT NULL,
    settings_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX idx_sessions_user ON sessions(user_id);
  CREATE INDEX idx_sessions_expiry ON sessions(expires_at);

  CREATE TABLE account_security_locks (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL DEFAULT 'security incident',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE boards_v2 (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_board_id TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('board', 'home')),
    container_mode TEXT NOT NULL DEFAULT 'board' CHECK (container_mode IN ('board', 'column') AND (kind != 'home' OR container_mode = 'board')),
    is_template INTEGER NOT NULL DEFAULT 0 CHECK (is_template IN (0, 1) AND (kind != 'home' OR is_template = 0)),
    title TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 0,
    history_floor INTEGER NOT NULL DEFAULT 0 CHECK (history_floor >= 0),
    trashed_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE UNIQUE INDEX boards_v2_special_kind_owner
    ON boards_v2(owner_user_id, kind) WHERE kind = 'home';
  CREATE INDEX boards_v2_owner ON boards_v2(owner_user_id, id);
  CREATE INDEX boards_v2_parent ON boards_v2(parent_board_id, id);
  ${BOARD_BACKGROUND_SCHEMA_DDL}
  ${BOARD_DEFAULT_COLOR_PALETTE_SCHEMA_DDL}
  ${BOARD_PUBLISHED_FEEDBACK_SCHEMA_DDL}

  CREATE TABLE board_items_v2 (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    section TEXT NOT NULL DEFAULT 'canvas' CHECK (section IN ('canvas', 'unsorted')),
    data TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL DEFAULT 0,
    updated_by TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX board_items_v2_position ON board_items_v2(board_id, position, id);

  CREATE TABLE user_board_views (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    last_viewed_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, board_id)
  );
  CREATE INDEX user_board_views_recent ON user_board_views(user_id, last_viewed_at DESC, board_id);

  ${SEARCH_SCHEMA_DDL}

  CREATE TABLE entity_ids (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('board', 'item')),
    retired_at TEXT
  );
  CREATE INDEX entity_ids_owner_kind ON entity_ids(owner_user_id, kind);

  CREATE TABLE mutation_dedup (
    actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    mutation_id TEXT NOT NULL,
    result_json TEXT NOT NULL,
    inverse_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    PRIMARY KEY (actor_user_id, board_id, mutation_id)
  );
  CREATE INDEX idx_mutation_dedup_expiry ON mutation_dedup(expires_at);

  CREATE TABLE mutation_expired (
    actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    mutation_id TEXT NOT NULL,
    expired_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (actor_user_id, board_id, mutation_id)
  );

  CREATE TABLE undo_revision_links (
    actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    from_revision INTEGER NOT NULL CHECK (from_revision >= 0),
    to_revision INTEGER NOT NULL CHECK (to_revision > from_revision),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (actor_user_id, board_id, from_revision)
  );

  CREATE TABLE operation_epoch (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  INSERT INTO operation_epoch (id, value) VALUES (1, lower(hex(randomblob(16))));

  CREATE TABLE field_versions (
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    field_path TEXT NOT NULL,
    revision INTEGER NOT NULL,
    updated_by TEXT,
    PRIMARY KEY (board_id, item_id, field_path)
  );

  CREATE TABLE item_tombstones (
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    deleted_revision INTEGER NOT NULL,
    deleted_by TEXT,
    payload_json TEXT,
    trash_state TEXT NOT NULL DEFAULT 'inactive',
    container_item_id TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    deletion_root_id TEXT,
    deleted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (board_id, item_id)
  );
  CREATE INDEX item_tombstones_trash_page
    ON item_tombstones(board_id, trash_state, deleted_at DESC, item_id DESC);
  CREATE INDEX item_tombstones_item_revision
    ON item_tombstones(item_id, deleted_revision);

  CREATE TABLE attachments (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    origin_board_id TEXT REFERENCES boards_v2(id) ON DELETE SET NULL,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    upload_key TEXT NOT NULL,
    blob_key TEXT NOT NULL UNIQUE,
    original_name TEXT NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
    media_type TEXT NOT NULL,
    sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    claimed_at TEXT,
    UNIQUE(created_by, upload_key)
  );
  CREATE INDEX attachments_owner_quota ON attachments(owner_user_id, size_bytes);
  CREATE INDEX attachments_creator ON attachments(created_by, upload_key);
  CREATE INDEX attachments_origin_board ON attachments(origin_board_id);
  CREATE TRIGGER attachments_immutable BEFORE UPDATE ON attachments
    WHEN new.id IS NOT old.id
      OR new.owner_user_id IS NOT old.owner_user_id
      OR (new.origin_board_id IS NOT old.origin_board_id AND new.origin_board_id IS NOT NULL)
      OR (new.created_by IS NOT old.created_by AND new.created_by IS NOT NULL)
      OR new.upload_key IS NOT old.upload_key
      OR new.blob_key IS NOT old.blob_key
      OR new.original_name IS NOT old.original_name
      OR new.size_bytes IS NOT old.size_bytes
      OR new.media_type IS NOT old.media_type
      OR new.sha256 IS NOT old.sha256
      OR new.created_at IS NOT old.created_at
      OR (old.claimed_at IS NOT NULL AND new.claimed_at IS NOT old.claimed_at)
    BEGIN
      SELECT RAISE(ABORT, 'attachment metadata is immutable');
    END;

  CREATE TABLE attachment_refs (
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    container_id TEXT,
    attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
    PRIMARY KEY(board_id, item_id, container_id, attachment_id)
  );
  CREATE INDEX attachment_refs_attachment ON attachment_refs(attachment_id, board_id);
  CREATE INDEX attachment_refs_item ON attachment_refs(item_id, board_id, container_id);
  CREATE UNIQUE INDEX attachment_refs_identity
    ON attachment_refs(board_id, item_id, COALESCE(container_id, ''), attachment_id);

  CREATE TABLE attachment_uploads (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    upload_key TEXT NOT NULL,
    reserved_bytes INTEGER NOT NULL CHECK (reserved_bytes >= 0),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    UNIQUE(actor_user_id, upload_key)
  );
  CREATE INDEX attachment_uploads_owner_quota ON attachment_uploads(owner_user_id, expires_at, reserved_bytes);
  CREATE INDEX attachment_uploads_board ON attachment_uploads(board_id);
  CREATE INDEX attachment_uploads_actor_active ON attachment_uploads(actor_user_id, expires_at);
  CREATE INDEX attachment_uploads_expiry ON attachment_uploads(expires_at);

  CREATE TABLE attachment_cleanup_queue (
    cleanup_id TEXT PRIMARY KEY,
    owner_key TEXT NOT NULL,
    blob_key TEXT,
    queued_at INTEGER NOT NULL
  );
  CREATE INDEX attachment_cleanup_owner ON attachment_cleanup_queue(owner_key);

  CREATE TABLE board_members (
    board_id TEXT NOT NULL REFERENCES boards_v2(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
    added_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TEXT,
    PRIMARY KEY (board_id, user_id)
  );
  CREATE INDEX idx_board_members_user ON board_members(user_id, revoked_at);

  CREATE TABLE board_invites (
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
  CREATE INDEX idx_board_invites_board ON board_invites(board_id, revoked_at, expires_at);
  CREATE INDEX idx_board_invites_email ON board_invites(email, revoked_at, expires_at);

  ${BOARD_NOTIFICATION_SCHEMA_DDL}
  ${QUICK_NOTE_SCHEMA_DDL}
  ${PROFILE_PHOTO_SCHEMA_DDL}
  ${SYNCED_NOTE_SCHEMA_DDL}
  ${SYNCED_NOTE_DOCUMENT_TYPE_SCHEMA_DDL}
  ${PUBLIC_BOARD_LINK_SCHEMA_DDL}
  ${PUBLIC_LINK_PASSWORD_SCHEMA_DDL}
  ${PUBLIC_LINK_DOWNLOAD_SCHEMA_DDL}
  ${BOARD_EDITOR_LINK_SCHEMA_DDL}
  ${BOARD_NOTIFICATION_PREFERENCE_SCHEMA_DDL}
  ${TASK_REMINDER_NOTIFICATION_SCHEMA_DDL}
  ${MENTION_NOTIFICATION_SCHEMA_DDL}
  ${TASK_ASSIGNMENT_NOTIFICATION_SCHEMA_DDL}
  ${LABEL_CATALOG_SCHEMA_DDL}
  ${PASSWORD_RESET_SCHEMA_DDL}
  ${GOOGLE_AUTH_SCHEMA_DDL}
  ${APPLE_AUTH_SCHEMA_DDL}
  ${TRASH_PURGE_RECEIPT_SCHEMA_DDL}
`;

const validateDatabase = (db: any, expectedVersion: any) => {
  const version = db.query('PRAGMA user_version').get()?.user_version;
  if (version !== expectedVersion) {
    const upgradeHint = expectedVersion === SCHEMA_VERSION && version === 33
      ? ''
      : expectedVersion === SCHEMA_VERSION && version === 7
      ? ' Run scripts/upgrade-column-containers.ts, scripts/upgrade-board-notifications.ts, scripts/upgrade-quick-notes.ts, scripts/upgrade-profile-photos.ts, scripts/upgrade-synced-notes.ts, scripts/upgrade-document-types.ts, scripts/upgrade-public-links.ts, scripts/upgrade-board-notification-preferences.ts, scripts/upgrade-public-link-passwords.ts, scripts/upgrade-color-search-documents.ts, scripts/upgrade-label-catalog.ts, and scripts/upgrade-document-search-documents.ts in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 8
      ? ' Run scripts/upgrade-board-notifications.ts, scripts/upgrade-quick-notes.ts, scripts/upgrade-profile-photos.ts, scripts/upgrade-synced-notes.ts, scripts/upgrade-document-types.ts, scripts/upgrade-public-links.ts, scripts/upgrade-board-notification-preferences.ts, scripts/upgrade-public-link-passwords.ts, scripts/upgrade-color-search-documents.ts, scripts/upgrade-label-catalog.ts, and scripts/upgrade-document-search-documents.ts in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 9
      ? ' Run scripts/upgrade-quick-notes.ts, scripts/upgrade-profile-photos.ts, scripts/upgrade-synced-notes.ts, scripts/upgrade-document-types.ts, scripts/upgrade-public-links.ts, scripts/upgrade-board-notification-preferences.ts, scripts/upgrade-public-link-passwords.ts, scripts/upgrade-color-search-documents.ts, scripts/upgrade-label-catalog.ts, and scripts/upgrade-document-search-documents.ts in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 10
      ? ' Run scripts/upgrade-profile-photos.ts, scripts/upgrade-synced-notes.ts, scripts/upgrade-document-types.ts, scripts/upgrade-public-links.ts, scripts/upgrade-board-notification-preferences.ts, scripts/upgrade-public-link-passwords.ts, scripts/upgrade-color-search-documents.ts, scripts/upgrade-label-catalog.ts, and scripts/upgrade-document-search-documents.ts in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 11
      ? ' Run scripts/upgrade-synced-notes.ts, scripts/upgrade-document-types.ts, scripts/upgrade-public-links.ts, scripts/upgrade-board-notification-preferences.ts, scripts/upgrade-public-link-passwords.ts, scripts/upgrade-color-search-documents.ts, scripts/upgrade-label-catalog.ts, and scripts/upgrade-document-search-documents.ts in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 12
      ? ' Run scripts/upgrade-document-types.ts, scripts/upgrade-public-links.ts, scripts/upgrade-board-notification-preferences.ts, scripts/upgrade-public-link-passwords.ts, scripts/upgrade-color-search-documents.ts, scripts/upgrade-label-catalog.ts, and scripts/upgrade-document-search-documents.ts in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 13
      ? ' Run scripts/upgrade-public-links.ts, scripts/upgrade-board-notification-preferences.ts, scripts/upgrade-public-link-passwords.ts, scripts/upgrade-color-search-documents.ts, scripts/upgrade-label-catalog.ts, and scripts/upgrade-document-search-documents.ts in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 14
      ? ' Run scripts/upgrade-board-notification-preferences.ts, scripts/upgrade-public-link-passwords.ts, scripts/upgrade-color-search-documents.ts, scripts/upgrade-label-catalog.ts, and scripts/upgrade-document-search-documents.ts in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 15
      ? ' Run scripts/upgrade-public-link-passwords.ts, scripts/upgrade-color-search-documents.ts, scripts/upgrade-label-catalog.ts, and scripts/upgrade-document-search-documents.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 16
      ? ' Run scripts/upgrade-color-search-documents.ts, scripts/upgrade-label-catalog.ts, and scripts/upgrade-document-search-documents.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 17
      ? ' Run scripts/upgrade-label-catalog.ts and scripts/upgrade-document-search-documents.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 19
      ? ' Run scripts/upgrade-board-backgrounds.ts, then scripts/upgrade-draw-search-documents.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 20
      ? ' Run scripts/upgrade-draw-search-documents.ts, then scripts/upgrade-line-search-documents.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 21
      ? ' Run scripts/upgrade-line-search-documents.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 22
      ? ' Run scripts/upgrade-task-reminders.ts, then scripts/upgrade-mention-notifications.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 24
      ? ' Run scripts/upgrade-board-editor-links.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 25
      ? ' Run scripts/upgrade-public-link-downloads.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 26
      ? ' Run scripts/upgrade-password-resets.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 27
      ? ' Run scripts/upgrade-google-auth.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 28
      ? ' Run scripts/upgrade-apple-auth.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 29
      ? ' Run scripts/upgrade-task-assignment-notifications.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 23
      ? ' Run scripts/upgrade-mention-notifications.ts while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 18
      ? ' Run scripts/upgrade-document-search-documents.ts while the service is stopped.'
      : ' Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.';
    const backgroundHint = expectedVersion === SCHEMA_VERSION && version >= 7 && version < 18
      ? ' Then run scripts/upgrade-board-backgrounds.ts and scripts/upgrade-draw-search-documents.ts.' : '';
    const lineSearchHint = expectedVersion === SCHEMA_VERSION && version >= 7 && version < 20
      ? ' Then run scripts/upgrade-line-search-documents.ts.' : '';
    const drawSearchHint = expectedVersion === SCHEMA_VERSION && version === 18
      ? ' Then run scripts/upgrade-board-backgrounds.ts and scripts/upgrade-draw-search-documents.ts.' : '';
    const taskReminderHint = expectedVersion === SCHEMA_VERSION && version >= 7 && version < 22
      ? ' Then run scripts/upgrade-task-reminders.ts after the listed upgrades.' : '';
    const mentionNotificationHint = expectedVersion === SCHEMA_VERSION && version >= 7 && version < 22
      ? ' Then run scripts/upgrade-mention-notifications.ts after the task-reminder upgrade.' : '';
    const downloadHint = expectedVersion === SCHEMA_VERSION && version < 25
      ? ' Then run scripts/upgrade-public-link-downloads.ts while the service is stopped.' : '';
    const laterUpgradeScripts = expectedVersion === SCHEMA_VERSION && Number.isSafeInteger(version) && version < 32
      ? [
        ...(version < 27 ? ['scripts/upgrade-google-auth.ts'] : []),
        ...(version < 28 ? ['scripts/upgrade-apple-auth.ts'] : []),
        ...(version < 29 ? ['scripts/upgrade-task-assignment-notifications.ts'] : []),
        ...(version < 31 ? ['scripts/upgrade-board-templates.ts'] : []),
        'scripts/upgrade-board-default-color-palettes.ts'
      ] : [];
    if (expectedVersion === SCHEMA_VERSION && Number.isSafeInteger(version) && version < 33) {
      laterUpgradeScripts.push('scripts/upgrade-published-feedback.ts');
    }
    if (expectedVersion === SCHEMA_VERSION && Number.isSafeInteger(version) && version < 34) {
      laterUpgradeScripts.push('scripts/upgrade-trash-purge-intents.ts');
    }
    const laterUpgradeHint = laterUpgradeScripts.length
      ? ` Then run ${laterUpgradeScripts.join(', then ')} while the service is stopped.` : '';
    throw new Error(`This build requires database schema version ${expectedVersion}; found ${version ?? 'unknown'}.${upgradeHint}${backgroundHint}${drawSearchHint}${lineSearchHint}${taskReminderHint}${mentionNotificationHint}${downloadHint}${laterUpgradeHint}`);
  }
  const required = [
    'users', 'sessions', 'account_security_locks', 'boards_v2', 'board_items_v2', 'entity_ids',
    'mutation_dedup', 'mutation_expired', 'undo_revision_links', 'operation_epoch',
    'field_versions', 'item_tombstones', 'board_members', 'board_invites',
    'user_board_views', ...(expectedVersion >= 9 ? ['user_board_notifications'] : []),
    ...(expectedVersion >= 10 ? ['quick_notes'] : []),
    ...(expectedVersion >= 11 ? ['user_profile_photos'] : []),
    ...(expectedVersion >= 12 ? ['synced_note_groups', 'synced_note_members'] : []),
    ...(expectedVersion >= 14 ? ['public_board_links'] : []),
    ...(expectedVersion >= 15 ? ['user_board_notification_preferences'] : []),
    ...(expectedVersion >= 16 ? ['public_link_sessions'] : []),
    ...(expectedVersion >= 18 ? ['label_catalog'] : []),
    ...(expectedVersion >= 23 ? ['task_reminder_notifications'] : []),
    ...(expectedVersion >= 24 ? ['mention_notifications'] : []),
    ...(expectedVersion >= 25 ? ['board_editor_links'] : []),
    ...(expectedVersion >= 27 ? ['password_reset_tokens', 'password_reset_cooldowns'] : []),
    ...(expectedVersion >= 28 ? ['auth_identities', 'google_auth_states'] : []),
    ...(expectedVersion >= 29 ? ['apple_auth_states', 'apple_link_completions'] : []),
    ...(expectedVersion >= 30 ? ['task_assignment_notifications'] : []),
    ...(expectedVersion >= 34 ? ['trash_purge_receipts'] : []),
    'search_documents', 'search_index_state', 'search_fts',
    'attachments', 'attachment_refs', 'attachment_uploads', 'attachment_cleanup_queue'
  ];
  const placeholders = required.map(() => '?').join(',');
  const rows = db.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${placeholders})`).all(...required);
  if (rows.length !== required.length) {
    throw new Error('This build requires a complete current database schema. Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.');
  }
  const itemColumns = new Set<any>(db.query('PRAGMA table_info(board_items_v2)').all().map((column: any) => column.name));
  if (!itemColumns.has('section')) {
    throw new Error('This build requires board_items_v2.section. Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.');
  }
  const boardColumns = new Set<any>(db.query('PRAGMA table_info(boards_v2)').all().map((column: any) => column.name));
  if (expectedVersion >= 20 && !boardColumns.has('background_json')) {
    throw new Error('This database is missing board backgrounds. Run scripts/upgrade-board-backgrounds.ts while the service is stopped.');
  }
  if (expectedVersion >= 20) {
    for (const row of db.query('SELECT background_json FROM boards_v2 WHERE background_json IS NOT NULL').iterate()) {
      let background;
      try { background = JSON.parse(row.background_json); } catch { throw new Error('This database has invalid board background data.'); }
      if (!isValidBoardBackground(background)) throw new Error('This database has invalid board background data.');
    }
  }
  const entityColumns = new Set<any>(db.query('PRAGMA table_info(entity_ids)').all().map((column: any) => column.name));
  if (!boardColumns.has('container_mode') || db.query(`SELECT 1 FROM boards_v2
      WHERE container_mode NOT IN ('board', 'column') OR (kind = 'home' AND container_mode != 'board') LIMIT 1`).get()) {
    throw new Error('This build requires schema 8 container modes. Run scripts/upgrade-column-containers.ts while the service is stopped.');
  }
  if (expectedVersion >= 31 && (!boardColumns.has('is_template') || db.query(`SELECT 1 FROM boards_v2
      WHERE typeof(is_template) != 'integer' OR is_template NOT IN (0, 1)
        OR (kind = 'home' AND is_template != 0) LIMIT 1`).get())) {
    throw new Error('This database is missing valid board template status. Run scripts/upgrade-board-templates.ts while the service is stopped.');
  }
  if (expectedVersion >= 32 && !boardColumns.has('default_color_palette_json')) {
    throw new Error('This database is missing board color palettes. Run scripts/upgrade-board-default-color-palettes.ts while the service is stopped.');
  }
  if (expectedVersion >= 32) {
    for (const row of db.query('SELECT default_color_palette_json FROM boards_v2 WHERE default_color_palette_json IS NOT NULL').iterate()) {
      if (!parseBoardColorPalette(row.default_color_palette_json)) throw new Error('This database has invalid board color palette data.');
    }
  }
  if (expectedVersion >= 33) {
    const feedbackColumn = boardColumns.has('published_feedback_enabled')
      ? db.query('PRAGMA table_info(boards_v2)').all().find((column: any) => column.name === 'published_feedback_enabled')
      : null;
    const boardsSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'boards_v2'").get()?.sql || '';
    if (!feedbackColumn?.notnull || Number(feedbackColumn.dflt_value) !== 1
        || !boardsSql.includes('CHECK (published_feedback_enabled IN (0, 1))')
        || db.query("SELECT 1 FROM boards_v2 WHERE typeof(published_feedback_enabled) != 'integer' OR published_feedback_enabled NOT IN (0, 1) LIMIT 1").get()) {
      throw new Error('This database is missing valid published feedback settings. Run scripts/upgrade-published-feedback.ts while the service is stopped.');
    }
  }
  if (!boardColumns.has('history_floor') || !entityColumns.has('retired_at')
      || db.query(`SELECT 1 FROM boards_v2 WHERE typeof(history_floor) != 'integer'
        OR history_floor < 0 OR history_floor > revision LIMIT 1`).get()) {
    throw new Error('This database is missing required trash history protection. Use a complete schema 7 database for the column-container upgrade, or a new empty database path.');
  }
  const searchColumns = new Set<any>(db.query('PRAGMA table_info(search_documents)').all().map((column: any) => column.name));
  if (!['id', 'board_id', 'item_id', 'container_id', 'section', 'type', 'label', 'text', 'search_text'].every(column => searchColumns.has(column))) {
    throw new Error('This build requires the current search document schema. Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.');
  }
  const viewColumns = new Set<any>(db.query('PRAGMA table_info(user_board_views)').all().map((column: any) => column.name));
  const indexStateColumns = new Set<any>(db.query('PRAGMA table_info(search_index_state)').all().map((column: any) => column.name));
  if (!['user_id', 'board_id', 'last_viewed_at'].every(column => viewColumns.has(column))
      || !['id', 'projection_version'].every(column => indexStateColumns.has(column))) {
    throw new Error('This build requires the current search and board-view schema. Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.');
  }
  if (expectedVersion >= 9) {
    const notificationColumns = new Set<any>(db.query('PRAGMA table_info(user_board_notifications)').all().map((column: any) => column.name));
    const notificationIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'user_board_notifications_recent'").get();
    if (!['id', 'recipient_user_id', 'board_id', 'version', 'seen_version', 'actor_user_id', 'updated_at'].every(column => notificationColumns.has(column))
        || !notificationIndex) {
      throw new Error('This build requires the current board-notification schema. Run scripts/upgrade-board-notifications.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 10) {
    const columns = new Set<any>(db.query('PRAGMA table_info(quick_notes)').all().map((column: any) => column.name));
    const index = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'quick_notes_active_page'").get();
    if (!['id', 'user_id', 'create_key', 'create_hash', 'content_json', 'revision', 'state', 'created_at', 'updated_at'].every(column => columns.has(column)) || !index) {
      throw new Error('This build requires the current Quick Notes schema. Run scripts/upgrade-quick-notes.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 11) {
    const columns = new Set<any>(db.query('PRAGMA table_info(user_profile_photos)').all().map((column: any) => column.name));
    if (!['user_id', 'revision', 'content', 'content_type', 'sha256', 'updated_at'].every(column => columns.has(column))) {
      throw new Error('This build requires the current profile-photo schema. Run scripts/upgrade-profile-photos.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 12) {
    const groupColumns = new Set<any>(db.query('PRAGMA table_info(synced_note_groups)').all().map((column: any) => column.name));
    const memberColumns = new Set<any>(db.query('PRAGMA table_info(synced_note_members)').all().map((column: any) => column.name));
    const undoColumns = new Set<any>(db.query('PRAGMA table_info(synced_note_undo_revision_links)').all().map((column: any) => column.name));
    const undoInfo = db.query('PRAGMA table_info(synced_note_undo_revision_links)').all();
    const objects = new Map<any, any>(db.query("SELECT name, type, sql FROM sqlite_master WHERE name IN ('synced_note_groups_owner', 'synced_note_members_group', 'synced_note_undo_revision_links_group')").all().map((row: any) => [row.name, row]));
    const groupSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'synced_note_groups'").get()?.sql || '';
    const memberSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'synced_note_members'").get()?.sql || '';
    const undoSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'synced_note_undo_revision_links'").get()?.sql || '';
    if (!['id', 'owner_user_id', 'shared_data', 'revision', 'created_at', 'updated_at', ...(expectedVersion >= 13 ? ['item_type'] : [])].every(column => groupColumns.has(column))
        || !['note_id', 'group_id', 'created_at'].every(column => memberColumns.has(column))
        || !['actor_user_id', 'group_id', 'from_revision', 'to_revision', 'created_at'].every(column => undoColumns.has(column))
        || !groupSql.includes('owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE')
        || !groupSql.includes('shared_data TEXT NOT NULL')
        || (expectedVersion >= 13 && (!groupSql.includes("item_type TEXT NOT NULL DEFAULT 'note'")
          || !groupSql.includes("CHECK (item_type IN ('note', 'document'))")))
        || (expectedVersion >= 13 && db.query(`SELECT 1 FROM synced_note_groups
          WHERE typeof(item_type) != 'text' OR item_type NOT IN ('note', 'document') LIMIT 1`).get())
        || !groupSql.includes('CHECK (revision > 0)')
        || !memberSql.includes('note_id TEXT PRIMARY KEY')
        || !memberSql.includes('group_id TEXT NOT NULL')
        || !memberSql.includes('REFERENCES entity_ids(id) ON DELETE CASCADE')
        || !memberSql.includes('REFERENCES synced_note_groups(id) ON DELETE CASCADE')
        || !undoSql.includes('actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE')
        || !undoSql.includes('group_id TEXT NOT NULL REFERENCES synced_note_groups(id) ON DELETE CASCADE')
        || !undoSql.includes('CHECK (from_revision >= 0)')
        || !undoSql.includes('CHECK (to_revision > from_revision)')
        || !undoSql.includes('PRIMARY KEY (actor_user_id, group_id, from_revision)')
        || !['actor_user_id', 'group_id', 'from_revision'].every(column => undoInfo.find((row: any) => row.name === column)?.pk)
        || !objects.has('synced_note_groups_owner') || !objects.has('synced_note_members_group')
        || !objects.has('synced_note_undo_revision_links_group')
        || objects.size !== 3 || [...objects.values()].some(row => row.type !== 'index')
        || !objects.get('synced_note_groups_owner').sql.includes('ON synced_note_groups(owner_user_id, id)')
        || !objects.get('synced_note_members_group').sql.includes('ON synced_note_members(group_id, note_id)')
        || !objects.get('synced_note_undo_revision_links_group').sql.includes('ON synced_note_undo_revision_links(group_id, actor_user_id, from_revision)')) {
      throw new Error('This build requires the current synced-note schema. Run scripts/upgrade-synced-notes.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 14) {
    const columns = new Set<any>(db.query('PRAGMA table_info(public_board_links)').all().map((column: any) => column.name));
    const tableSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'public_board_links'").get()?.sql || '';
    const foreignKeys = db.query('PRAGMA foreign_key_list(public_board_links)').all();
    const boardColumn = db.query('PRAGMA table_info(public_board_links)').all().find((column: any) => column.name === 'board_id');
    if (!['board_id', 'token', 'created_at', 'updated_at', 'revoked_at'].every(column => columns.has(column))
        || !boardColumn?.pk || !boardColumn.notnull
        || !tableSql.includes('token TEXT NOT NULL UNIQUE')
        || !tableSql.includes('REFERENCES boards_v2(id) ON DELETE CASCADE')
        || !tableSql.includes('created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP')
        || !tableSql.includes('updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP')
        || foreignKeys.length !== 1
        || foreignKeys[0].table !== 'boards_v2' || foreignKeys[0].from !== 'board_id'
        || foreignKeys[0].to !== 'id' || foreignKeys[0].on_delete.toUpperCase() !== 'CASCADE'
        || db.query(`SELECT 1 FROM public_board_links WHERE board_id IS NULL OR token IS NULL LIMIT 1`).get()) {
      throw new Error('This build requires the current public-board-link schema. Run scripts/upgrade-public-links.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 15) {
    const columns = new Set<any>(db.query('PRAGMA table_info(user_board_notification_preferences)').all().map((column: any) => column.name));
    const tableSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'user_board_notification_preferences'").get()?.sql || '';
    const foreignKeys = db.query('PRAGMA foreign_key_list(user_board_notification_preferences)').all();
    const primaryKey = db.query('PRAGMA table_info(user_board_notification_preferences)').all()
      .filter((column: any) => column.pk > 0).sort((a: any, b: any) => a.pk - b.pk).map((column: any) => column.name);
    const index = db.query("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'user_board_notification_preferences_board'").get();
    if (!['user_id', 'board_id', 'enabled', 'updated_at'].every(column => columns.has(column))
        || primaryKey.join(',') !== 'user_id,board_id'
        || !tableSql.includes('enabled INTEGER NOT NULL CHECK (enabled IN (0, 1))')
        || !tableSql.includes('REFERENCES users(id) ON DELETE CASCADE')
        || !tableSql.includes('REFERENCES boards_v2(id) ON DELETE CASCADE')
        || !tableSql.includes('updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP')
        || foreignKeys.length !== 2
        || !foreignKeys.some((key: any) => key.table === 'users' && key.from === 'user_id' && key.to === 'id' && key.on_delete.toUpperCase() === 'CASCADE')
        || !foreignKeys.some((key: any) => key.table === 'boards_v2' && key.from === 'board_id' && key.to === 'id' && key.on_delete.toUpperCase() === 'CASCADE')
        || !index?.sql?.includes('ON user_board_notification_preferences(board_id, user_id)')
        || db.query('SELECT 1 FROM user_board_notification_preferences WHERE enabled NOT IN (0, 1) LIMIT 1').get()) {
      throw new Error('This build requires the current board-notification-preference schema. Run scripts/upgrade-board-notification-preferences.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 16) {
    const linkColumns = new Set<any>(db.query('PRAGMA table_info(public_board_links)').all().map((column: any) => column.name));
    const sessionColumns = new Set<any>(db.query('PRAGMA table_info(public_link_sessions)').all().map((column: any) => column.name));
    const foreignKeys = db.query('PRAGMA foreign_key_list(public_link_sessions)').all();
    const index = db.query("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'public_link_sessions_board_expiry'").get();
    if (!linkColumns.has('password_hash')
        || !['id', 'board_id', 'created_at', 'expires_at'].every(column => sessionColumns.has(column))
        || !db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'public_link_sessions'").get()?.sql?.includes('id TEXT PRIMARY KEY')
        || foreignKeys.length !== 1 || foreignKeys[0].table !== 'public_board_links'
        || foreignKeys[0].from !== 'board_id' || foreignKeys[0].to !== 'board_id'
        || foreignKeys[0].on_delete.toUpperCase() !== 'CASCADE'
        || !index?.sql?.includes('ON public_link_sessions(board_id, expires_at)')) {
      throw new Error('This build requires the current public-link-password schema. Run scripts/upgrade-public-link-passwords.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 26) {
    const columns = new Set<any>(db.query('PRAGMA table_info(public_board_links)').all().map((column: any) => column.name));
    const downloadColumn = db.query('PRAGMA table_info(public_board_links)').all().find((column: any) => column.name === 'show_download_links');
    const tableSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'public_board_links'").get()?.sql || '';
    if (!columns.has('show_download_links') || !downloadColumn?.notnull
        || String(downloadColumn.dflt_value) !== '1'
        || !tableSql.includes('CHECK (show_download_links IN (0, 1))')
        || db.query('SELECT 1 FROM public_board_links WHERE show_download_links NOT IN (0, 1) LIMIT 1').get()) {
      throw new Error('This build requires the current public-link-download schema. Run scripts/upgrade-public-link-downloads.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 27) {
    const tokenColumns = new Set<any>(db.query('PRAGMA table_info(password_reset_tokens)').all().map((column: any) => column.name));
    const cooldownColumns = new Set<any>(db.query('PRAGMA table_info(password_reset_cooldowns)').all().map((column: any) => column.name));
    const tokenTableColumns = db.query('PRAGMA table_info(password_reset_tokens)').all();
    const cooldownTableColumns = db.query('PRAGMA table_info(password_reset_cooldowns)').all();
    const tokenIndex = db.query("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'password_reset_tokens_user_expiry'").get();
    const tokenForeignKeys = db.query('PRAGMA foreign_key_list(password_reset_tokens)').all();
    const cooldownForeignKeys = db.query('PRAGMA foreign_key_list(password_reset_cooldowns)').all();
    if (!['token_hash', 'user_id', 'created_at', 'expires_at', 'consumed_at'].every(column => tokenColumns.has(column))
        || !['user_id', 'next_allowed_at'].every(column => cooldownColumns.has(column))
        || tokenTableColumns.find((column: any) => column.name === 'token_hash')?.pk !== 1
        || cooldownTableColumns.find((column: any) => column.name === 'user_id')?.pk !== 1
        || !tokenIndex?.sql?.includes('ON password_reset_tokens(user_id, expires_at)')
        || tokenForeignKeys.length !== 1 || tokenForeignKeys[0].table !== 'users'
        || tokenForeignKeys[0].from !== 'user_id' || tokenForeignKeys[0].to !== 'id'
        || tokenForeignKeys[0].on_delete.toUpperCase() !== 'CASCADE'
        || cooldownForeignKeys.length !== 1 || cooldownForeignKeys[0].table !== 'users'
        || cooldownForeignKeys[0].from !== 'user_id' || cooldownForeignKeys[0].to !== 'id'
        || cooldownForeignKeys[0].on_delete.toUpperCase() !== 'CASCADE') {
      throw new Error('This build requires the current password-reset schema. Run scripts/upgrade-password-resets.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 18) {
    const columns = new Set<any>(db.query('PRAGMA table_info(label_catalog)').all().map((column: any) => column.name));
    const index = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'label_catalog_creator_active'").get();
    const indexColumns = db.query('PRAGMA index_info(label_catalog_creator_active)').all().map((column: any) => column.name);
    const sql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'label_catalog'").get()?.sql || '';
    if (!['id', 'creator_user_id', 'name', 'color', 'created_at', 'updated_at', 'deleted_at'].every(column => columns.has(column))
        || !index || indexColumns.join(',') !== 'creator_user_id,deleted_at,updated_at,id'
        || !sql.includes('creator_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE')
        || !sql.includes('CHECK (length(name) BETWEEN 1 AND 30)') || !sql.includes('CHECK (length(color) = 7)')) {
      throw new Error('This build requires the current label-catalog schema. Run scripts/upgrade-label-catalog.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 23) {
    const columns = new Set<any>(db.query('PRAGMA table_info(task_reminder_notifications)').all().map((column: any) => column.name));
    const dueIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'task_reminder_notifications_due'").get();
    const inboxIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'task_reminder_notifications_inbox'").get();
    if (!['id', 'recipient_user_id', 'board_id', 'item_id', 'task_id', 'reminder_at', 'reminder_type', 'task_text', 'list_title', 'state', 'delivered_at', 'read_at', 'created_at', 'updated_at'].every(column => columns.has(column))
        || !dueIndex || !inboxIndex
        || db.query("SELECT 1 FROM task_reminder_notifications WHERE reminder_type NOT IN ('9am', '9am_-1_day', '0', '-10', '-60') OR state NOT IN ('pending', 'delivered') LIMIT 1").get()) {
      throw new Error('This build requires the current task-reminder notification schema. Run scripts/upgrade-task-reminders.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 24) {
    const columns = new Set<any>(db.query('PRAGMA table_info(mention_notifications)').all().map((column: any) => column.name));
    const inboxIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'mention_notifications_inbox'").get();
    if (!['id', 'recipient_user_id', 'board_id', 'actor_user_id', 'item_id', 'container_id', 'context_type', 'context_id', 'thread_id', 'task_id', 'context_path', 'mutation_id', 'updated_at', 'read_at'].every(column => columns.has(column))
        || !inboxIndex
        || db.query("SELECT 1 FROM mention_notifications WHERE context_type NOT IN ('item', 'task', 'comment') LIMIT 1").get()) {
      throw new Error('This build requires the current mention-notification schema. Run scripts/upgrade-mention-notifications.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 30) {
    const columns = new Set<any>(db.query('PRAGMA table_info(task_assignment_notifications)').all().map((column: any) => column.name));
    const inboxIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'task_assignment_notifications_inbox'").get();
    if (!['id', 'recipient_user_id', 'board_id', 'item_id', 'task_id', 'actor_user_id', 'mutation_id', 'updated_at', 'read_at'].every(column => columns.has(column))
        || !inboxIndex) {
      throw new Error('This build requires the current task-assignment notification schema. Run scripts/upgrade-task-assignment-notifications.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 34) {
    const columns = db.query('PRAGMA table_info(trash_purge_receipts)').all();
    const columnNames = new Set<any>(columns.map((column: any) => column.name));
    const tableSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'trash_purge_receipts'").get()?.sql || '';
    const foreignKeys = db.query('PRAGMA foreign_key_list(trash_purge_receipts)').all();
    const primaryKey = columns.filter((column: any) => column.pk > 0).sort((a: any, b: any) => a.pk - b.pk).map((column: any) => column.name);
    const receiptIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'trash_purge_receipts_created'").get();
    if (!['actor_user_id', 'intent_id', 'scope_key', 'fingerprint', 'result_json', 'created_at'].every(column => columnNames.has(column))
        || JSON.stringify(primaryKey) !== JSON.stringify(['actor_user_id', 'intent_id'])
        || foreignKeys.length !== 1 || foreignKeys[0].table !== 'users' || foreignKeys[0].from !== 'actor_user_id'
        || foreignKeys[0].to !== 'id' || foreignKeys[0].on_delete.toUpperCase() !== 'CASCADE'
        || !tableSql.includes('scope_key TEXT NOT NULL') || !tableSql.includes('fingerprint TEXT NOT NULL')
        || !tableSql.includes('result_json TEXT NOT NULL') || !receiptIndex) {
      throw new Error('This build requires the current Trash purge receipt schema. Run scripts/upgrade-trash-purge-intents.ts while the service is stopped.');
    }
    for (const row of db.query('SELECT intent_id, scope_key, fingerprint, result_json FROM trash_purge_receipts').iterate()) {
      let scope;
      let result;
      try {
        scope = JSON.parse(row.scope_key);
        result = JSON.parse(row.result_json);
      } catch { throw new Error('This database has an invalid Trash purge receipt.'); }
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.intent_id)
          || !scope || typeof scope !== 'object' || !['mine', 'others'].includes(scope.kind)
          || !/^[0-9a-f]{64}$/i.test(row.fingerprint)
          || !result || !Number.isSafeInteger(result.purgedCount) || result.purgedCount < 0
          || !Number.isSafeInteger(result.blockedCount) || result.blockedCount < 0
          || !Array.isArray(result.affectedBoardIds) || result.affectedBoardIds.some((id: any) => typeof id !== 'string')
          || !Array.isArray(result.removedBoardIds) || result.removedBoardIds.some((id: any) => typeof id !== 'string')) {
        throw new Error('This database has an invalid Trash purge receipt.');
      }
    }
  }
  if (expectedVersion >= 25) {
    const columns = new Set<any>(db.query('PRAGMA table_info(board_editor_links)').all().map((column: any) => column.name));
    const sql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'board_editor_links'").get()?.sql || '';
    const tokenIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'sqlite_autoindex_board_editor_links_2'").get();
    if (!['board_id', 'token', 'created_at', 'updated_at', 'revoked_at'].every(column => columns.has(column))
        || !sql.includes('board_id TEXT NOT NULL PRIMARY KEY REFERENCES boards_v2(id) ON DELETE CASCADE')
        || !sql.includes('token TEXT NOT NULL UNIQUE') || !tokenIndex) {
      throw new Error('This build requires the current board editor-link schema. Run scripts/upgrade-board-editor-links.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 28) {
    const identityColumns = new Set<any>(db.query('PRAGMA table_info(auth_identities)').all().map((column: any) => column.name));
    const stateColumns = new Set<any>(db.query('PRAGMA table_info(google_auth_states)').all().map((column: any) => column.name));
    const identityIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'auth_identities_user'").get();
    const stateIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'google_auth_states_expiry'").get();
    const identitySql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'auth_identities'").get()?.sql || '';
    const stateSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'google_auth_states'").get()?.sql || '';
    if (!['provider', 'subject', 'user_id', 'created_at'].every(column => identityColumns.has(column))
        || !['state_hash', 'code_verifier', 'nonce', 'purpose', 'return_to', 'user_id', 'session_hash', 'credential_hash', 'created_at', 'expires_at'].every(column => stateColumns.has(column))
        || !identityIndex || !stateIndex
        || (expectedVersion === 28 && !identitySql.includes("CHECK (provider = 'google')"))
        || !stateSql.includes("CHECK (purpose IN ('login', 'link'))")) {
      throw new Error('This build requires the current Google sign-in schema. Run scripts/upgrade-google-auth.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 29) {
    const identityColumns = new Set<any>(db.query('PRAGMA table_info(auth_identities)').all().map((column: any) => column.name));
    const stateColumns = new Set<any>(db.query('PRAGMA table_info(google_auth_states)').all().map((column: any) => column.name));
    const identitySql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'auth_identities'").get()?.sql || '';
    const identityIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'auth_identities_user'").get();
    const googleStateIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'google_auth_states_expiry'").get();
    const appleStateColumns = new Set<any>(db.query('PRAGMA table_info(apple_auth_states)').all().map((column: any) => column.name));
    const appleCompletionColumns = new Set<any>(db.query('PRAGMA table_info(apple_link_completions)').all().map((column: any) => column.name));
    const appleStateIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'apple_auth_states_expiry'").get();
    const appleCompletionIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'apple_link_completions_expiry'").get();
    const appleStateSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'apple_auth_states'").get()?.sql || '';
    const appleCompletionSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'apple_link_completions'").get()?.sql || '';
    if (!['provider', 'subject', 'user_id', 'created_at'].every(column => identityColumns.has(column))
        || !['state_hash', 'code_verifier', 'nonce', 'purpose', 'return_to', 'user_id', 'session_hash', 'credential_hash', 'created_at', 'expires_at'].every(column => stateColumns.has(column))
        || !identityIndex || !googleStateIndex
        || !['state_hash', 'nonce', 'purpose', 'return_to', 'user_id', 'session_hash', 'credential_hash', 'created_at', 'expires_at'].every(column => appleStateColumns.has(column))
        || !['ticket_hash', 'user_id', 'session_hash', 'credential_hash', 'subject', 'email', 'return_to', 'created_at', 'expires_at'].every(column => appleCompletionColumns.has(column))
        || !appleStateIndex || !appleCompletionIndex
        || !identitySql.includes("CHECK (provider IN ('google', 'apple'))")
        || !appleStateSql.includes("CHECK (purpose IN ('login', 'link'))")
        || !appleCompletionSql.includes('credential_hash TEXT NOT NULL')) {
      throw new Error('This build requires the current Apple sign-in schema. Run scripts/upgrade-apple-auth.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 17 && expectedVersion < 19) {
    const searchSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'search_documents'").get()?.sql || '';
    const triggerNames = new Set<any>(db.query(`SELECT name FROM sqlite_master WHERE type = 'trigger'
      AND name IN ('search_documents_ai', 'search_documents_ad', 'search_documents_au')`).all().map((row: any) => row.name));
    if (!searchSql.includes("'color'" )
        || db.query(`SELECT 1 FROM search_documents
          WHERE type NOT IN ('note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color') LIMIT 1`).get()
        || triggerNames.size !== 3) {
      throw new Error('This build requires the current Color Swatch search schema. Run scripts/upgrade-color-search-documents.ts while the service is stopped.');
    }
  }
  if (expectedVersion >= 19) {
    const searchSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'search_documents'").get()?.sql || '';
    const triggerNames = new Set<any>(db.query(`SELECT name FROM sqlite_master WHERE type = 'trigger'
      AND name IN ('search_documents_ai', 'search_documents_ad', 'search_documents_au')`).all().map((row: any) => row.name));
    const types = expectedVersion >= 22
      ? "'note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color', 'document', 'draw', 'arrow'"
      : expectedVersion >= 21
      ? "'note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color', 'document', 'draw'"
      : "'note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color', 'document'";
    if (!searchSql.includes(`type IN (${types})`)
        || db.query(`SELECT 1 FROM search_documents WHERE type NOT IN (${types}) LIMIT 1`).get()
        || triggerNames.size !== 3) {
      throw new Error(expectedVersion >= 22
        ? 'This build requires the current line search schema. Run scripts/upgrade-line-search-documents.ts while the service is stopped.'
        : expectedVersion >= 21
        ? 'This build requires the current sketch search schema. Run scripts/upgrade-draw-search-documents.ts while the service is stopped.'
        : 'This build requires the current Document search schema. Run scripts/upgrade-document-search-documents.ts while the service is stopped.');
    }
  }
  const attachmentColumns = new Set<any>(db.query('PRAGMA table_info(attachments)').all().map((column: any) => column.name));
  const refColumns = new Set<any>(db.query('PRAGMA table_info(attachment_refs)').all().map((column: any) => column.name));
  const uploadColumns = new Set<any>(db.query('PRAGMA table_info(attachment_uploads)').all().map((column: any) => column.name));
  const cleanupColumns = new Set<any>(db.query('PRAGMA table_info(attachment_cleanup_queue)').all().map((column: any) => column.name));
  const attachmentObjects = new Set<any>(db.query(`SELECT name FROM sqlite_master
    WHERE name IN ('attachments_owner_quota', 'attachments_creator', 'attachments_origin_board', 'attachments_immutable',
      'attachment_refs_attachment', 'attachment_refs_item', 'attachment_refs_identity',
      'attachment_uploads_owner_quota', 'attachment_uploads_board', 'attachment_uploads_actor_active', 'attachment_uploads_expiry',
      'attachment_cleanup_owner')`).all().map((row: any) => row.name));
  if (!['id', 'owner_user_id', 'origin_board_id', 'created_by', 'upload_key', 'blob_key', 'original_name', 'size_bytes', 'media_type', 'sha256', 'created_at', 'claimed_at'].every(column => attachmentColumns.has(column))
      || !['board_id', 'item_id', 'container_id', 'attachment_id'].every(column => refColumns.has(column))
      || !['id', 'owner_user_id', 'actor_user_id', 'board_id', 'upload_key', 'reserved_bytes', 'created_at', 'expires_at'].every(column => uploadColumns.has(column))
      || !['cleanup_id', 'owner_key', 'blob_key', 'queued_at'].every(column => cleanupColumns.has(column))
      || attachmentObjects.size !== 12) {
    throw new Error('This build requires the current attachment schema. Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.');
  }
};

export const validateSchema8Database = (db: any) => validateDatabase(db, 8);
export const validateSchema9Database = (db: any) => validateDatabase(db, 9);
export const validateSchema10Database = (db: any) => validateDatabase(db, 10);
export const validateSchema11Database = (db: any) => validateDatabase(db, 11);
export const validateSchema12Database = (db: any) => validateDatabase(db, 12);
export const validateSchema13Database = (db: any) => validateDatabase(db, 13);
export const validateSchema14Database = (db: any) => validateDatabase(db, 14);
export const validateSchema15Database = (db: any) => validateDatabase(db, 15);
export const validateSchema16Database = (db: any) => validateDatabase(db, 16);
export const validateSchema17Database = (db: any) => validateDatabase(db, 17);
export const validateSchema18Database = (db: any) => validateDatabase(db, 18);
export const validateSchema19Database = (db: any) => validateDatabase(db, 19);
export const validateSchema20Database = (db: any) => validateDatabase(db, 20);
export const validateSchema21Database = (db: any) => validateDatabase(db, 21);
export const validateSchema22Database = (db: any) => validateDatabase(db, 22);
export const validateSchema23Database = (db: any) => validateDatabase(db, 23);
export const validateSchema24Database = (db: any) => validateDatabase(db, 24);
export const validateSchema25Database = (db: any) => validateDatabase(db, 25);
export const validateSchema26Database = (db: any) => validateDatabase(db, 26);
export const validateSchema27Database = (db: any) => validateDatabase(db, 27);
export const validateSchema28Database = (db: any) => validateDatabase(db, 28);
export const validateSchema29Database = (db: any) => validateDatabase(db, 29);
export const validateSchema30Database = (db: any) => validateDatabase(db, 30);
export const validateSchema31Database = (db: any) => validateDatabase(db, 31);
export const validateSchema32Database = (db: any) => validateDatabase(db, 32);
export const validateSchema33Database = (db: any) => validateDatabase(db, 33);
export const validateSchema34Database = (db: any) => validateDatabase(db, 34);
export const validateCurrentDatabase = (db: any) => validateDatabase(db, SCHEMA_VERSION);
