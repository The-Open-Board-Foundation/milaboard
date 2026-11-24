import type { Database } from 'bun:sqlite';
import { activeDatabase, db as databaseProxy } from '../database/connection';
import { collectSearchDocuments, normalizeSearchText } from '../../shared/domain/search';
import { collectFileItemIds } from '../../shared/domain/attachmentReferences';
import { getBoardAttachmentMetadata } from '../files/attachment.service';

export const SEARCH_PROJECTION_VERSION = 16;
const parseItem = (row: any) => ({
  id: row.id,
  type: row.type,
  x: row.x,
  y: row.y,
  section: row.section,
  data: (() => { try { return JSON.parse(row.data); } catch { return {}; } })()
});

const statements = new WeakMap<Database, any>();
const boardStatements = (db: Database) => {
  let cached = statements.get(db);
  if (!cached) {
    cached = {
      previous: db.query(`SELECT id, item_id, container_id, section, type, label, text, search_text
        FROM search_documents WHERE board_id = ?`),
      insert: db.query(`INSERT INTO search_documents(board_id, item_id, container_id, section, type, label, text, search_text)
        VALUES(?,?,?,?,?,?,?,?)`),
      update: db.query('UPDATE search_documents SET section=?, type=?, label=?, text=?, search_text=? WHERE id=?'),
      remove: db.query('DELETE FROM search_documents WHERE id = ?')
    };
    statements.set(db, cached);
  }
  return cached;
};

export function projectBoardSearchDocuments(db: any, boardId: any, items: any) {
  const fileItemIds = collectFileItemIds(items);
  const attachments = getBoardAttachmentMetadata(db, boardId, fileItemIds);
  const { previous: previousQuery, insert, update, remove } = boardStatements(db === databaseProxy ? activeDatabase() : db);
  const previous = new Map<any, any>(previousQuery.all(boardId)
    .map((row: any) => [`${row.item_id}\0${row.container_id || ''}`, row]));
  const seen = new Set<any>();
  for (const document of collectSearchDocuments(items, { attachments })) {
    const label = typeof document.label === 'string' ? document.label : '';
    const text = typeof document.text === 'string' ? document.text : '';
    // Keep labels as display metadata. Only user-authored searchable text is
    // indexed, so generated fallback labels cannot create false matches.
    const searchText = normalizeSearchText(text);
    if (!searchText.trim() && !(document.labelIds?.length > 0)) continue;
    const key = `${document.itemId}\0${document.containerId || ''}`;
    seen.add(key);
    const old = previous.get(key);
    if (!old) {
      insert.run(boardId, document.itemId, document.containerId, document.section,
        document.type, label, text, searchText);
      continue;
    }
    if (old.section !== document.section || old.type !== document.type || old.label !== label
        || old.text !== text || old.search_text !== searchText) {
      update.run(document.section, document.type, label, text, searchText, old.id);
    }
  }
  for (const [key, row] of previous) {
    if (!seen.has(key)) remove.run(row.id);
  }
}

/** Build the derived index once, inside a transaction, before serving search. */
export function rebuildSearchIndexInTransaction(db: any) {
  db.exec('DELETE FROM search_documents');
  let activeBoardId: any = null;
  let items: any[] = [];
  const writeBoard: any = () => {
    if (activeBoardId !== null) projectBoardSearchDocuments(db, activeBoardId, items);
  };
  for (const row of db.query(`SELECT i.id, i.board_id, i.type, i.x, i.y, i.section, i.data
    FROM board_items_v2 i JOIN boards_v2 b ON b.id = i.board_id
    ORDER BY i.board_id, i.position, i.id`).iterate()) {
    if (activeBoardId !== row.board_id) {
      writeBoard();
      activeBoardId = row.board_id;
      items = [];
    }
    items.push(parseItem(row));
  }
  writeBoard();
  db.query('UPDATE search_index_state SET projection_version = ? WHERE id = 1').run(SEARCH_PROJECTION_VERSION);
}

export function initializeSearchIndex(db: any) {
  const currentVersion = db.query('SELECT projection_version FROM search_index_state WHERE id = 1').get()?.projection_version;
  if (currentVersion === SEARCH_PROJECTION_VERSION) return;

  db.transaction(() => rebuildSearchIndexInTransaction(db)).immediate();
}

export function recordBoardView(db: any, userId: any, boardId: any, viewedAt = Date.now()) {
  db.query(`INSERT INTO user_board_views(user_id, board_id, last_viewed_at)
    SELECT ?, id, ? FROM boards_v2 WHERE id = ? AND container_mode = 'board'
    ON CONFLICT(user_id, board_id) DO UPDATE SET last_viewed_at = excluded.last_viewed_at`)
    .run(userId, viewedAt, boardId);
}

