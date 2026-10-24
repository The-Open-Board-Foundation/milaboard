export const SCHEMA_VERSION = 19;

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
    type TEXT NOT NULL CHECK (type IN ('note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color', 'document')),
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
  ${BOARD_NOTIFICATION_PREFERENCE_SCHEMA_DDL}
  ${LABEL_CATALOG_SCHEMA_DDL}
`;

const validateDatabase = (db, expectedVersion) => {
  const version = db.query('PRAGMA user_version').get()?.user_version;
  if (version !== expectedVersion) {
    const upgradeHint = expectedVersion === SCHEMA_VERSION && version === 7
      ? ' Run scripts/upgrade-column-containers.js, scripts/upgrade-board-notifications.js, scripts/upgrade-quick-notes.js, scripts/upgrade-profile-photos.js, scripts/upgrade-synced-notes.js, scripts/upgrade-document-types.js, scripts/upgrade-public-links.js, scripts/upgrade-board-notification-preferences.js, scripts/upgrade-public-link-passwords.js, scripts/upgrade-color-search-documents.js, scripts/upgrade-label-catalog.js, and scripts/upgrade-document-search-documents.js in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 8
      ? ' Run scripts/upgrade-board-notifications.js, scripts/upgrade-quick-notes.js, scripts/upgrade-profile-photos.js, scripts/upgrade-synced-notes.js, scripts/upgrade-document-types.js, scripts/upgrade-public-links.js, scripts/upgrade-board-notification-preferences.js, scripts/upgrade-public-link-passwords.js, scripts/upgrade-color-search-documents.js, scripts/upgrade-label-catalog.js, and scripts/upgrade-document-search-documents.js in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 9
      ? ' Run scripts/upgrade-quick-notes.js, scripts/upgrade-profile-photos.js, scripts/upgrade-synced-notes.js, scripts/upgrade-document-types.js, scripts/upgrade-public-links.js, scripts/upgrade-board-notification-preferences.js, scripts/upgrade-public-link-passwords.js, scripts/upgrade-color-search-documents.js, scripts/upgrade-label-catalog.js, and scripts/upgrade-document-search-documents.js in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 10
      ? ' Run scripts/upgrade-profile-photos.js, scripts/upgrade-synced-notes.js, scripts/upgrade-document-types.js, scripts/upgrade-public-links.js, scripts/upgrade-board-notification-preferences.js, scripts/upgrade-public-link-passwords.js, scripts/upgrade-color-search-documents.js, scripts/upgrade-label-catalog.js, and scripts/upgrade-document-search-documents.js in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 11
      ? ' Run scripts/upgrade-synced-notes.js, scripts/upgrade-document-types.js, scripts/upgrade-public-links.js, scripts/upgrade-board-notification-preferences.js, scripts/upgrade-public-link-passwords.js, scripts/upgrade-color-search-documents.js, scripts/upgrade-label-catalog.js, and scripts/upgrade-document-search-documents.js in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 12
      ? ' Run scripts/upgrade-document-types.js, scripts/upgrade-public-links.js, scripts/upgrade-board-notification-preferences.js, scripts/upgrade-public-link-passwords.js, scripts/upgrade-color-search-documents.js, scripts/upgrade-label-catalog.js, and scripts/upgrade-document-search-documents.js in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 13
      ? ' Run scripts/upgrade-public-links.js, scripts/upgrade-board-notification-preferences.js, scripts/upgrade-public-link-passwords.js, scripts/upgrade-color-search-documents.js, scripts/upgrade-label-catalog.js, and scripts/upgrade-document-search-documents.js in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 14
      ? ' Run scripts/upgrade-board-notification-preferences.js, scripts/upgrade-public-link-passwords.js, scripts/upgrade-color-search-documents.js, scripts/upgrade-label-catalog.js, and scripts/upgrade-document-search-documents.js in order while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 15
      ? ' Run scripts/upgrade-public-link-passwords.js, scripts/upgrade-color-search-documents.js, scripts/upgrade-label-catalog.js, and scripts/upgrade-document-search-documents.js while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 16
      ? ' Run scripts/upgrade-color-search-documents.js, scripts/upgrade-label-catalog.js, and scripts/upgrade-document-search-documents.js while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 17
      ? ' Run scripts/upgrade-label-catalog.js and scripts/upgrade-document-search-documents.js while the service is stopped.'
      : expectedVersion === SCHEMA_VERSION && version === 18
      ? ' Run scripts/upgrade-document-search-documents.js while the service is stopped.'
      : ' Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.';
    throw new Error(`This build requires database schema version ${expectedVersion}; found ${version ?? 'unknown'}.${upgradeHint}`);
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
    'search_documents', 'search_index_state', 'search_fts',
    'attachments', 'attachment_refs', 'attachment_uploads', 'attachment_cleanup_queue'
  ];
  const placeholders = required.map(() => '?').join(',');
  const rows = db.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${placeholders})`).all(...required);
  if (rows.length !== required.length) {
    throw new Error('This build requires a complete current database schema. Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.');
  }
  const itemColumns = new Set(db.query('PRAGMA table_info(board_items_v2)').all().map(column => column.name));
  if (!itemColumns.has('section')) {
    throw new Error('This build requires board_items_v2.section. Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.');
  }
  const boardColumns = new Set(db.query('PRAGMA table_info(boards_v2)').all().map(column => column.name));
  const entityColumns = new Set(db.query('PRAGMA table_info(entity_ids)').all().map(column => column.name));
  if (!boardColumns.has('container_mode') || db.query(`SELECT 1 FROM boards_v2
      WHERE container_mode NOT IN ('board', 'column') OR (kind = 'home' AND container_mode != 'board') LIMIT 1`).get()) {
    throw new Error('This build requires schema 8 container modes. Run scripts/upgrade-column-containers.js while the service is stopped.');
  }
  if (!boardColumns.has('history_floor') || !entityColumns.has('retired_at')
      || db.query(`SELECT 1 FROM boards_v2 WHERE typeof(history_floor) != 'integer'
        OR history_floor < 0 OR history_floor > revision LIMIT 1`).get()) {
    throw new Error('This database is missing required trash history protection. Use a complete schema 7 database for the column-container upgrade, or a new empty database path.');
  }
  const searchColumns = new Set(db.query('PRAGMA table_info(search_documents)').all().map(column => column.name));
  if (!['id', 'board_id', 'item_id', 'container_id', 'section', 'type', 'label', 'text', 'search_text'].every(column => searchColumns.has(column))) {
    throw new Error('This build requires the current search document schema. Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.');
  }
  const viewColumns = new Set(db.query('PRAGMA table_info(user_board_views)').all().map(column => column.name));
  const indexStateColumns = new Set(db.query('PRAGMA table_info(search_index_state)').all().map(column => column.name));
  if (!['user_id', 'board_id', 'last_viewed_at'].every(column => viewColumns.has(column))
      || !['id', 'projection_version'].every(column => indexStateColumns.has(column))) {
    throw new Error('This build requires the current search and board-view schema. Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.');
  }
  if (expectedVersion >= 9) {
    const notificationColumns = new Set(db.query('PRAGMA table_info(user_board_notifications)').all().map(column => column.name));
    const notificationIndex = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'user_board_notifications_recent'").get();
    if (!['id', 'recipient_user_id', 'board_id', 'version', 'seen_version', 'actor_user_id', 'updated_at'].every(column => notificationColumns.has(column))
        || !notificationIndex) {
      throw new Error('This build requires the current board-notification schema. Run scripts/upgrade-board-notifications.js while the service is stopped.');
    }
  }
  if (expectedVersion >= 10) {
    const columns = new Set(db.query('PRAGMA table_info(quick_notes)').all().map(column => column.name));
    const index = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'quick_notes_active_page'").get();
    if (!['id', 'user_id', 'create_key', 'create_hash', 'content_json', 'revision', 'state', 'created_at', 'updated_at'].every(column => columns.has(column)) || !index) {
      throw new Error('This build requires the current Quick Notes schema. Run scripts/upgrade-quick-notes.js while the service is stopped.');
    }
  }
  if (expectedVersion >= 11) {
    const columns = new Set(db.query('PRAGMA table_info(user_profile_photos)').all().map(column => column.name));
    if (!['user_id', 'revision', 'content', 'content_type', 'sha256', 'updated_at'].every(column => columns.has(column))) {
      throw new Error('This build requires the current profile-photo schema. Run scripts/upgrade-profile-photos.js while the service is stopped.');
    }
  }
  if (expectedVersion >= 12) {
    const groupColumns = new Set(db.query('PRAGMA table_info(synced_note_groups)').all().map(column => column.name));
    const memberColumns = new Set(db.query('PRAGMA table_info(synced_note_members)').all().map(column => column.name));
    const undoColumns = new Set(db.query('PRAGMA table_info(synced_note_undo_revision_links)').all().map(column => column.name));
    const undoInfo = db.query('PRAGMA table_info(synced_note_undo_revision_links)').all();
    const objects = new Map(db.query("SELECT name, type, sql FROM sqlite_master WHERE name IN ('synced_note_groups_owner', 'synced_note_members_group', 'synced_note_undo_revision_links_group')").all().map(row => [row.name, row]));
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
        || !['actor_user_id', 'group_id', 'from_revision'].every(column => undoInfo.find(row => row.name === column)?.pk)
        || !objects.has('synced_note_groups_owner') || !objects.has('synced_note_members_group')
        || !objects.has('synced_note_undo_revision_links_group')
        || objects.size !== 3 || [...objects.values()].some(row => row.type !== 'index')
        || !objects.get('synced_note_groups_owner').sql.includes('ON synced_note_groups(owner_user_id, id)')
        || !objects.get('synced_note_members_group').sql.includes('ON synced_note_members(group_id, note_id)')
        || !objects.get('synced_note_undo_revision_links_group').sql.includes('ON synced_note_undo_revision_links(group_id, actor_user_id, from_revision)')) {
      throw new Error('This build requires the current synced-note schema. Run scripts/upgrade-synced-notes.js while the service is stopped.');
    }
  }
  if (expectedVersion >= 14) {
    const columns = new Set(db.query('PRAGMA table_info(public_board_links)').all().map(column => column.name));
    const tableSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'public_board_links'").get()?.sql || '';
    const foreignKeys = db.query('PRAGMA foreign_key_list(public_board_links)').all();
    const boardColumn = db.query('PRAGMA table_info(public_board_links)').all().find(column => column.name === 'board_id');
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
      throw new Error('This build requires the current public-board-link schema. Run scripts/upgrade-public-links.js while the service is stopped.');
    }
  }
  if (expectedVersion >= 15) {
    const columns = new Set(db.query('PRAGMA table_info(user_board_notification_preferences)').all().map(column => column.name));
    const tableSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'user_board_notification_preferences'").get()?.sql || '';
    const foreignKeys = db.query('PRAGMA foreign_key_list(user_board_notification_preferences)').all();
    const primaryKey = db.query('PRAGMA table_info(user_board_notification_preferences)').all()
      .filter(column => column.pk > 0).sort((a, b) => a.pk - b.pk).map(column => column.name);
    const index = db.query("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'user_board_notification_preferences_board'").get();
    if (!['user_id', 'board_id', 'enabled', 'updated_at'].every(column => columns.has(column))
        || primaryKey.join(',') !== 'user_id,board_id'
        || !tableSql.includes('enabled INTEGER NOT NULL CHECK (enabled IN (0, 1))')
        || !tableSql.includes('REFERENCES users(id) ON DELETE CASCADE')
        || !tableSql.includes('REFERENCES boards_v2(id) ON DELETE CASCADE')
        || !tableSql.includes('updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP')
        || foreignKeys.length !== 2
        || !foreignKeys.some(key => key.table === 'users' && key.from === 'user_id' && key.to === 'id' && key.on_delete.toUpperCase() === 'CASCADE')
        || !foreignKeys.some(key => key.table === 'boards_v2' && key.from === 'board_id' && key.to === 'id' && key.on_delete.toUpperCase() === 'CASCADE')
        || !index?.sql?.includes('ON user_board_notification_preferences(board_id, user_id)')
        || db.query('SELECT 1 FROM user_board_notification_preferences WHERE enabled NOT IN (0, 1) LIMIT 1').get()) {
      throw new Error('This build requires the current board-notification-preference schema. Run scripts/upgrade-board-notification-preferences.js while the service is stopped.');
    }
  }
  if (expectedVersion >= 16) {
    const linkColumns = new Set(db.query('PRAGMA table_info(public_board_links)').all().map(column => column.name));
    const sessionColumns = new Set(db.query('PRAGMA table_info(public_link_sessions)').all().map(column => column.name));
    const foreignKeys = db.query('PRAGMA foreign_key_list(public_link_sessions)').all();
    const index = db.query("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'public_link_sessions_board_expiry'").get();
    if (!linkColumns.has('password_hash')
        || !['id', 'board_id', 'created_at', 'expires_at'].every(column => sessionColumns.has(column))
        || !db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'public_link_sessions'").get()?.sql?.includes('id TEXT PRIMARY KEY')
        || foreignKeys.length !== 1 || foreignKeys[0].table !== 'public_board_links'
        || foreignKeys[0].from !== 'board_id' || foreignKeys[0].to !== 'board_id'
        || foreignKeys[0].on_delete.toUpperCase() !== 'CASCADE'
        || !index?.sql?.includes('ON public_link_sessions(board_id, expires_at)')) {
      throw new Error('This build requires the current public-link-password schema. Run scripts/upgrade-public-link-passwords.js while the service is stopped.');
    }
  }
  if (expectedVersion >= 18) {
    const columns = new Set(db.query('PRAGMA table_info(label_catalog)').all().map(column => column.name));
    const index = db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'label_catalog_creator_active'").get();
    const indexColumns = db.query('PRAGMA index_info(label_catalog_creator_active)').all().map(column => column.name);
    const sql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'label_catalog'").get()?.sql || '';
    if (!['id', 'creator_user_id', 'name', 'color', 'created_at', 'updated_at', 'deleted_at'].every(column => columns.has(column))
        || !index || indexColumns.join(',') !== 'creator_user_id,deleted_at,updated_at,id'
        || !sql.includes('creator_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE')
        || !sql.includes('CHECK (length(name) BETWEEN 1 AND 30)') || !sql.includes('CHECK (length(color) = 7)')) {
      throw new Error('This build requires the current label-catalog schema. Run scripts/upgrade-label-catalog.js while the service is stopped.');
    }
  }
  if (expectedVersion >= 17 && expectedVersion < 19) {
    const searchSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'search_documents'").get()?.sql || '';
    const triggerNames = new Set(db.query(`SELECT name FROM sqlite_master WHERE type = 'trigger'
      AND name IN ('search_documents_ai', 'search_documents_ad', 'search_documents_au')`).all().map(row => row.name));
    if (!searchSql.includes("'color'" )
        || db.query(`SELECT 1 FROM search_documents
          WHERE type NOT IN ('note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color') LIMIT 1`).get()
        || triggerNames.size !== 3) {
      throw new Error('This build requires the current Color Swatch search schema. Run scripts/upgrade-color-search-documents.js while the service is stopped.');
    }
  }
  if (expectedVersion >= 19) {
    const searchSql = db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'search_documents'").get()?.sql || '';
    const triggerNames = new Set(db.query(`SELECT name FROM sqlite_master WHERE type = 'trigger'
      AND name IN ('search_documents_ai', 'search_documents_ad', 'search_documents_au')`).all().map(row => row.name));
    if (!searchSql.includes("type IN ('note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color', 'document')")
        || db.query(`SELECT 1 FROM search_documents
          WHERE type NOT IN ('note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color', 'document') LIMIT 1`).get()
        || triggerNames.size !== 3) {
      throw new Error('This build requires the current Document search schema. Run scripts/upgrade-document-search-documents.js while the service is stopped.');
    }
  }
  const attachmentColumns = new Set(db.query('PRAGMA table_info(attachments)').all().map(column => column.name));
  const refColumns = new Set(db.query('PRAGMA table_info(attachment_refs)').all().map(column => column.name));
  const uploadColumns = new Set(db.query('PRAGMA table_info(attachment_uploads)').all().map(column => column.name));
  const cleanupColumns = new Set(db.query('PRAGMA table_info(attachment_cleanup_queue)').all().map(column => column.name));
  const attachmentObjects = new Set(db.query(`SELECT name FROM sqlite_master
    WHERE name IN ('attachments_owner_quota', 'attachments_creator', 'attachments_origin_board', 'attachments_immutable',
      'attachment_refs_attachment', 'attachment_refs_item', 'attachment_refs_identity',
      'attachment_uploads_owner_quota', 'attachment_uploads_board', 'attachment_uploads_actor_active', 'attachment_uploads_expiry',
      'attachment_cleanup_owner')`).all().map((row) => row.name));
  if (!['id', 'owner_user_id', 'origin_board_id', 'created_by', 'upload_key', 'blob_key', 'original_name', 'size_bytes', 'media_type', 'sha256', 'created_at', 'claimed_at'].every(column => attachmentColumns.has(column))
      || !['board_id', 'item_id', 'container_id', 'attachment_id'].every(column => refColumns.has(column))
      || !['id', 'owner_user_id', 'actor_user_id', 'board_id', 'upload_key', 'reserved_bytes', 'created_at', 'expires_at'].every(column => uploadColumns.has(column))
      || !['cleanup_id', 'owner_key', 'blob_key', 'queued_at'].every(column => cleanupColumns.has(column))
      || attachmentObjects.size !== 12) {
    throw new Error('This build requires the current attachment schema. Set MILABOARD_DATABASE_PATH to an empty path, or reset a disposable test database while the service is stopped.');
  }
};

export const validateSchema8Database = db => validateDatabase(db, 8);
export const validateSchema9Database = db => validateDatabase(db, 9);
export const validateSchema10Database = db => validateDatabase(db, 10);
export const validateSchema11Database = db => validateDatabase(db, 11);
export const validateSchema12Database = db => validateDatabase(db, 12);
export const validateSchema13Database = db => validateDatabase(db, 13);
export const validateSchema14Database = db => validateDatabase(db, 14);
export const validateSchema15Database = db => validateDatabase(db, 15);
export const validateSchema16Database = db => validateDatabase(db, 16);
export const validateSchema17Database = db => validateDatabase(db, 17);
export const validateSchema18Database = db => validateDatabase(db, 18);
export const validateSchema19Database = db => validateDatabase(db, 19);
export const validateCurrentDatabase = db => validateDatabase(db, SCHEMA_VERSION);
