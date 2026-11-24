import { BOARD_COLOR_VALUES, BOARD_ICON_OPTIONS, DEFAULT_BOARD_ICON, getBoardTitle } from '../../shared/domain/containerContent';
import { getBoardAccess } from '../boards/access.service';
import { activeDatabase, db } from '../database/connection';
import type { Database } from 'bun:sqlite';
import { getSearchSnippet, normalizeSearchQuery, normalizeSearchText } from '../../shared/domain/search';
import { countBoardContents } from '../boards/content-counts.repository';
import { isValidLabelId } from '../../shared/domain/itemLabels';
import { MAX_CLONE_SUBTREE_DEPTH } from '../../shared/domain/limits';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const PAGE_MATCHES = 5;
const CURSOR_MAX_LENGTH = 2048;
const BOARD_LINK_CURSOR_KIND = 'board-link-candidates';
const ID_BATCH = 300;
const BOARD_ICONS = new Set<any>(BOARD_ICON_OPTIONS.map(option => option.value));
const BOARD_COLORS = new Set<any>(BOARD_COLOR_VALUES);
const BOARD_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

const badRequest = (message: any) => { throw Object.assign(new Error(message), { status: 400 }); };
const isoTime = (value: any) => Number.isSafeInteger(value) ? new Date(value).toISOString() : null;
const isoDatabaseTime = (value: any) => {
  if (typeof value !== 'string') return null;
  const parsed = Date.parse(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
};
const parseCursor = (value: any) => {
  if (!value) return null;
  if (typeof value !== 'string' || value.length > CURSOR_MAX_LENGTH) badRequest('Invalid search cursor.');
  try {
    const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
    const parsed = JSON.parse(Buffer.from(normalized, 'base64').toString('utf8'));
    if (!parsed || parsed.v !== 1 || typeof parsed.userId !== 'string' || typeof parsed.query !== 'string'
        || !(parsed.labelId === undefined || parsed.labelId === null || isValidLabelId(parsed.labelId))
        || !['viewed', 'modified', 'relevance'].includes(parsed.sort) || !parsed.after
        || !(parsed.sharedWith === null || (typeof parsed.sharedWith === 'string' && parsed.sharedWith.length <= 200))
        || !(parsed.currentBoardId === null || (typeof parsed.currentBoardId === 'string' && parsed.currentBoardId.length <= 200))
        || typeof parsed.after.boardId !== 'string' || typeof parsed.after.updatedAt !== 'string'
        || (parsed.after.lastViewedAt !== null && !Number.isSafeInteger(parsed.after.lastViewedAt))
        || !Number.isFinite(parsed.after.bestRank) || !Number.isSafeInteger(parsed.after.matchCount)) {
      badRequest('Invalid search cursor.');
    }
    return parsed;
  } catch (error: any) {
    if (error?.status) throw error;
    badRequest('Invalid search cursor.');
  }
};
const makeCursor = (value: any) => Buffer.from(JSON.stringify(value)).toString('base64url');
const parseMatchesCursor = (value: any) => {
  if (!value) return null;
  if (typeof value !== 'string' || value.length > CURSOR_MAX_LENGTH) badRequest('Invalid search cursor.');
  try {
    const parsed = JSON.parse(Buffer.from(value.replaceAll('-', '+').replaceAll('_', '/'), 'base64').toString('utf8'));
    if (parsed?.v !== 1 || parsed?.kind !== 'matches' || typeof parsed.userId !== 'string'
        || !(parsed.labelId === undefined || parsed.labelId === null || isValidLabelId(parsed.labelId))
        || typeof parsed.boardId !== 'string' || typeof parsed.query !== 'string'
        || !(parsed.sharedWith === null || (typeof parsed.sharedWith === 'string' && parsed.sharedWith.length <= 200))
        || !Number.isSafeInteger(parsed.revision) || !parsed.after
        || (parsed.after.kind === 'item' && (!Number.isFinite(parsed.after.rank) || typeof parsed.after.itemId !== 'string'))
        || (parsed.after.kind === 'title' && (parsed.after.rank !== null || parsed.after.itemId !== null))
        || !['item', 'title'].includes(parsed.after.kind)) badRequest('Invalid search cursor.');
    return parsed;
  } catch (error: any) {
    if (error?.status) throw error;
    badRequest('Invalid search cursor.');
  }
};
const makeMatchesCursor = (userId: any, boardId: any, query: any, revision: any, item: any, sharedWith: any = null, labelId: any = null) => makeCursor({
  v: 1, kind: 'matches', userId, boardId, query, revision, sharedWith, labelId,
  after: item.itemId === null
    ? { kind: 'title', rank: null, itemId: null }
    : { kind: 'item', rank: item.rank, itemId: item.itemId }
});

const searchBoardStatements = new WeakMap<Database, ReturnType<Database['query']>>();
function resolveSearchBoards(userId: any) {
  const database = activeDatabase();
  let statement = searchBoardStatements.get(database);
  if (!statement) {
    statement = database.query(`WITH RECURSIVE candidates(id) AS (
      SELECT id FROM boards_v2 WHERE owner_user_id = ?1
      UNION SELECT b.id FROM boards_v2 b JOIN board_members m ON m.board_id = b.id
        WHERE m.user_id = ?1 AND m.revoked_at IS NULL AND b.kind = 'board'
      UNION SELECT child.id FROM boards_v2 child JOIN candidates parent ON child.parent_board_id = parent.id
        WHERE child.kind = 'board'
    ), lineage(board_id, id, owner_id, parent_id, kind, trashed_at, depth, path, cycle) AS (
      SELECT b.id, b.id, b.owner_user_id, b.parent_board_id, b.kind, b.trashed_at, 0, json_array(b.id), 0
      FROM candidates c JOIN boards_v2 b ON b.id = c.id WHERE b.container_mode = 'board'
      UNION ALL
      SELECT l.board_id, p.id, p.owner_user_id, p.parent_board_id, p.kind, p.trashed_at,
        l.depth + 1, json_insert(l.path, '$[#]', p.id), EXISTS(SELECT 1 FROM json_each(l.path) WHERE value = p.id)
      FROM lineage l JOIN boards_v2 p ON p.id = l.parent_id WHERE l.cycle = 0 AND l.depth < ?2
    )
    SELECT b.id, b.owner_user_id, b.parent_board_id, b.kind, b.title, b.revision, b.updated_at,
      v.last_viewed_at AS lastViewedAt,
      MAX(CASE WHEN m.role = 'editor' THEN 2 WHEN m.role = 'viewer' THEN 1 ELSE 0 END) AS grant_rank
    FROM candidates c JOIN boards_v2 b ON b.id = c.id JOIN lineage l ON l.board_id = b.id
    LEFT JOIN board_members m ON m.board_id = l.id AND m.user_id = ?1 AND m.revoked_at IS NULL AND l.kind = 'board'
    LEFT JOIN user_board_views v ON v.board_id = b.id AND v.user_id = ?1
    WHERE b.container_mode = 'board' AND (b.kind = 'board' OR b.owner_user_id = ?1)
    GROUP BY b.id
    HAVING MAX(l.cycle OR l.owner_id != b.owner_user_id OR l.trashed_at IS NOT NULL
      OR (l.depth = ?2 AND l.parent_id IS NOT NULL)) = 0
      AND (b.owner_user_id = ?1 OR grant_rank > 0)
    ORDER BY b.id`);
    searchBoardStatements.set(database, statement);
  }
  return statement.all(userId, MAX_CLONE_SUBTREE_DEPTH).map((row: any) => {
    const { grant_rank, ...board } = row;
    const role = board.owner_user_id === userId ? 'owner' : grant_rank === 2 ? 'editor' : 'viewer';
    return { ...board, access: { boardId: board.id, ownerId: board.owner_user_id, role,
      trashed: false, containerMode: 'board', readOnly: false } };
  });
}

/** Count boards that the actor and each candidate can both access. */
export function countSharedAccessibleBoards(userId: any, candidateUserIds: any) {
  const ids = [...new Set<any>(candidateUserIds)].filter(id => typeof id === 'string' && id.length > 0);
  if (!ids.length) return new Map<any, any>();
  const boardIds = resolveSearchBoards(userId).filter(board => board.kind === 'board').map(board => board.id);
  if (!boardIds.length) return new Map<any, any>();

  const result = new Map<any, any>();
  const query = db.query(`WITH RECURSIVE requested(board_id) AS (
      SELECT DISTINCT value FROM json_each(?)
    ), candidates(user_id) AS (
      SELECT DISTINCT value FROM json_each(?) WHERE value != ?
    ), lineage(board_id, ancestor_id, owner_id, depth) AS (
      SELECT b.id, b.id, b.owner_user_id, 0
      FROM requested r JOIN boards_v2 b ON b.id = r.board_id AND b.kind = 'board'
      UNION ALL
      SELECT l.board_id, parent.id, l.owner_id, l.depth + 1
      FROM lineage l
      JOIN boards_v2 current ON current.id = l.ancestor_id AND current.owner_user_id = l.owner_id
      JOIN boards_v2 parent ON parent.id = current.parent_board_id AND parent.owner_user_id = l.owner_id
      WHERE l.depth < ?
    ), access(board_id, user_id) AS (
      SELECT l.board_id, l.owner_id FROM lineage l WHERE l.ancestor_id = l.board_id
      UNION
      SELECT l.board_id, m.user_id FROM lineage l
      JOIN board_members m ON m.board_id = l.ancestor_id AND m.revoked_at IS NULL
      WHERE m.user_id IN (SELECT user_id FROM candidates UNION SELECT ?)
    ), actor_boards(board_id) AS (
      SELECT board_id FROM access WHERE user_id = ?
    )
    SELECT a.user_id AS userId, COUNT(DISTINCT a.board_id) AS sharedBoardCount
    FROM access a JOIN actor_boards ab ON ab.board_id = a.board_id
    JOIN candidates c ON c.user_id = a.user_id
    GROUP BY a.user_id`).all(JSON.stringify(boardIds), JSON.stringify(ids), userId,
    MAX_CLONE_SUBTREE_DEPTH, userId, userId);
  for (const row of query) result.set(row.userId, row.sharedBoardCount);
  return result;
}

const labelUsageForUser = (userId: any, labelId: any) => {
  if (!isValidLabelId(labelId)) badRequest('Label ID is invalid.');
  const label = db.query('SELECT id, creator_user_id FROM label_catalog WHERE id = ? AND deleted_at IS NULL').get(labelId);
  if (!label) throw Object.assign(new Error('Label was not found.'), { status: 404 });
  const boards = resolveSearchBoards(userId);
  const boardIds = boards.map(board => board.id);
  const owned = label.creator_user_id === userId;
  const counts = new Set<any>();
  for (let start = 0; start < boardIds.length; start += ID_BATCH) {
    const batch = boardIds.slice(start, start + ID_BATCH);
    const rows = db.query(`SELECT DISTINCT board_id, item_id FROM item_label_refs
      WHERE label_id = ? AND board_id IN (${batch.map(() => '?').join(',')})`).all(labelId, ...batch);
    for (const row of rows) counts.add(`${row.board_id}\0${row.item_id}`);
  }
  if (!owned && counts.size === 0) throw Object.assign(new Error('Label was not found.'), { status: 404 });
  return { labelId, usageCount: counts.size };
};

const labelUsageTransaction = db.transaction(labelUsageForUser);

export const getLabelUsage = (userId: any, labelId: any) => labelUsageTransaction.immediate(userId, labelId);

function metadataForBoard(board: any, userId: any, counts?: any) {
  let icon = board.kind === 'home' ? 'home' : DEFAULT_BOARD_ICON;
  let color = null;
  let secondaryColor = null;
  if (board.kind === 'board' && board.parent_board_id) {
    const parent = db.query('SELECT id FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(board.parent_board_id, board.owner_user_id);
    const parentAccess = parent && getBoardAccess(userId, parent.id);
    if (parentAccess && !parentAccess.trashed) {
      const direct = db.query("SELECT data FROM board_items_v2 WHERE board_id = ? AND id = ? AND type = 'board'").get(parent.id, board.id);
      let data = direct ? parseObject(direct.data) : null;
      if (!data) {
        const nested = db.query(`SELECT card.value AS card_json FROM board_items_v2 i,
            json_each(CASE WHEN json_valid(i.data) THEN i.data ELSE '{"cards":[]}' END, '$.cards') card
          WHERE i.board_id = ? AND i.type = 'column'
            AND json_extract(card.value, '$.id') = ? AND json_extract(card.value, '$.type') = 'board' LIMIT 1`).get(parent.id, board.id);
        const card = nested && parseObject(nested.card_json);
        data = card?.data && typeof card.data === 'object' ? card.data : null;
      }
      if (data) {
        icon = BOARD_ICONS.has(data.icon) ? data.icon : icon;
        color = BOARD_COLORS.has(data.color) || (typeof data.color === 'string' && /^#[0-9a-f]{6}$/i.test(data.color))
          ? data.color : null;
        secondaryColor = typeof data.secondaryColor === 'string' && /^#[0-9a-f]{6}$/i.test(data.secondaryColor)
          ? data.secondaryColor : null;
      }
    }
  }
  return { icon, color, secondaryColor, ...counts };
}

const boardLinkMetadataTransaction = db.transaction((userId, ids) => {
  if (!Array.isArray(ids) || ids.length === 0 || ids.some(id => typeof id !== 'string' || !BOARD_ID_PATTERN.test(id))) {
    badRequest('Board ids are invalid.');
  }
  const uniqueIds = [...new Set<any>(ids)];
  if (uniqueIds.length > 100) badRequest('At most 100 board ids may be requested.');
  const available = new Map<any, any>(resolveSearchBoards(userId).map(board => [board.id, board]));
  return { boards: uniqueIds.flatMap(boardId => {
    const board = available.get(boardId);
    if (!board) return [];
    const { icon, color, secondaryColor } = metadataForBoard(board, userId, {});
    return [{ boardId, title: getBoardTitle(board.title), icon, color, secondaryColor }];
  }) };
});

export const getBoardLinkMetadata = (userId: any, ids: any) => boardLinkMetadataTransaction.immediate(userId, ids);

function boardTitleSearchEligible(board: any, userId: any) {
  if (!board.parent_board_id) return true;
  const parent = db.query('SELECT id FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(board.parent_board_id, board.owner_user_id);
  const access = parent && getBoardAccess(userId, parent.id);
  return !access || access.trashed;
}

function boardTitleFallback(board: any, userId: any, terms: any) {
  return terms.length > 0 && boardTitleSearchEligible(board, userId)
    && terms.every((term: any) => normalizeSearchText(board.title).includes(term));
}

function parseObject(value: any) {
  try {
    const data = JSON.parse(value);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch { return null; }
}

function searchPredicates(terms: any, boardIds: any, ftsQuery: any, labelId: any = null) {
  const parts = [`d.board_id IN (${boardIds.map(() => '?').join(',')})`];
  const params = [...boardIds];
  if (ftsQuery) {
    parts.unshift('search_fts MATCH ?');
    params.unshift(ftsQuery);
  }
  for (const term of terms) {
    parts.push('instr(d.search_text, ?) > 0');
    params.push(term);
  }
  if (labelId) {
    parts.push(`((d.container_id IS NULL AND i.type IN ('link', 'note', 'document') AND EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(i.data) THEN i.data ELSE '{}' END, '$.labels') label
        WHERE label.value = ?
      )) OR (d.container_id IS NOT NULL AND i.type = 'column' AND EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(i.data) THEN i.data ELSE '{"cards":[]}' END, '$.cards') card
        WHERE json_extract(CASE WHEN json_valid(card.value) THEN card.value ELSE '{}' END, '$.id') = d.item_id
          AND json_extract(CASE WHEN json_valid(card.value) THEN card.value ELSE '{}' END, '$.type') IN ('link', 'note', 'document')
          AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(card.value) THEN card.value ELSE '{}' END, '$.data.labels') label WHERE label.value = ?)
      )))`);
    params.push(labelId, labelId);
  }
  return { sql: parts.join(' AND '), params };
}

function searchDocuments(terms: any, boardIds: any, aggregate = false, pageOptions: Record<string, any> = {}) {
  const searchTerms = pageOptions.labelId ? [] : terms;
  const longTerms = searchTerms.filter((term: any) => Array.from(term).length >= 3);
  const ftsQuery = longTerms.map((term: any) => `"${term.replaceAll('"', '""')}"`).join(' AND ');
  const results = new Map<any, any>();
  for (let start = 0; start < boardIds.length; start += ID_BATCH) {
    const batch = boardIds.slice(start, start + ID_BATCH);
    const predicate = searchPredicates(searchTerms, batch, ftsQuery, pageOptions.labelId || null);
    const source = ftsQuery ? 'search_fts JOIN search_documents d ON d.id = search_fts.rowid' : 'search_documents d';
    const rank = ftsQuery ? 'bm25(search_fts)' : '0';
    const live = `JOIN board_items_v2 i ON i.board_id = d.board_id AND i.id = COALESCE(d.container_id, d.item_id)
      WHERE ${predicate.sql}
        AND ((d.container_id IS NULL AND i.type = d.type) OR (d.container_id IS NOT NULL AND i.type = 'column' AND EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(i.data) THEN i.data ELSE '{"cards":[]}' END, '$.cards') card
          WHERE json_extract(CASE WHEN json_valid(card.value) THEN card.value ELSE '{}' END, '$.id') = d.item_id
            AND json_extract(CASE WHEN json_valid(card.value) THEN card.value ELSE '{}' END, '$.type') = d.type
        )))`;
    const hits = `hits AS MATERIALIZED (
      SELECT d.id, d.board_id, d.item_id, ${rank} AS rank
      FROM ${source} ${live}
    )`;
    if (aggregate) {
      for (const row of db.query(`WITH ${hits}
        SELECT board_id, COUNT(*) AS matchCount, MIN(rank) AS bestRank FROM hits GROUP BY board_id`).all(...predicate.params)) {
        results.set(row.board_id, { matchCount: row.matchCount, bestRank: row.bestRank });
      }
      continue;
    }
    const rows = pageOptions.after && batch.length === 1
      ? db.query(`WITH ${hits} SELECT h.board_id, d.item_id, d.container_id, d.section, d.type, d.label, d.text,
          i.data AS container_data, h.rank FROM hits h JOIN search_documents d ON d.id = h.id
          JOIN board_items_v2 i ON i.board_id = d.board_id AND i.id = COALESCE(d.container_id, d.item_id)
        WHERE h.rank > ? OR (h.rank = ? AND h.item_id > ?)
        ORDER BY h.rank, h.item_id LIMIT ?`).all(...predicate.params, pageOptions.after.rank, pageOptions.after.rank,
        pageOptions.after.itemId, pageOptions.limit)
      : db.query(`WITH ${hits}, ranked AS (
        SELECT *, ROW_NUMBER() OVER(PARTITION BY board_id ORDER BY rank, item_id) AS row_number FROM hits
      ) SELECT ranked.board_id, d.item_id, d.container_id, d.section, d.type, d.label, d.text,
          i.data AS container_data, ranked.rank, ranked.row_number
        FROM ranked JOIN search_documents d ON d.id = ranked.id
        JOIN board_items_v2 i ON i.board_id = d.board_id AND i.id = COALESCE(d.container_id, d.item_id)
        WHERE ranked.row_number <= ? ORDER BY ranked.board_id, ranked.row_number`).all(...predicate.params, pageOptions.limit || PAGE_MATCHES + 1);
    for (const row of rows) {
      if (!results.has(row.board_id)) results.set(row.board_id, []);
      if (row.container_id) {
        const container = parseObject(row.container_data);
        if (!Array.isArray(container?.cards) || !container.cards.some((card: any) => card?.id === row.item_id)) continue;
      }
      results.get(row.board_id).push({ itemId: row.item_id, containerId: row.container_id,
        section: row.section, type: row.type, label: row.label, text: row.text, rank: row.rank });
    }
  }
  return results;
}

const compareBoards = (a: any, b: any, sort: any) => {
  if (sort === 'relevance' && a.bestRank !== b.bestRank) return a.bestRank - b.bestRank;
  if (sort === 'relevance' && a.matchCount !== b.matchCount) return b.matchCount - a.matchCount;
  if (sort === 'viewed' && a.lastViewedAtMs !== b.lastViewedAtMs) {
    if (a.lastViewedAtMs === null) return 1;
    if (b.lastViewedAtMs === null) return -1;
    return b.lastViewedAtMs - a.lastViewedAtMs;
  }
  if (a.updatedAt !== b.updatedAt) return b.updatedAt.localeCompare(a.updatedAt);
  return a.boardId.localeCompare(b.boardId);
};

const cursorAfter = (board: any) => ({ boardId: board.boardId, lastViewedAt: board.lastViewedAtMs,
  updatedAt: board.updatedAt, bestRank: board.bestRank, matchCount: board.matchCount });

function afterCursor(board: any, after: any, sort: any) {
  const compare = compareBoards(board, { ...after, lastViewedAtMs: after.lastViewedAt ?? null }, sort);
  // The comparator includes a final board-id tie-breaker. A positive value
  // means this board sorts after the cursor row.
  return compare > 0;
}

function buildBoardResult(board: any, docs: any, terms: any, userId: any, summary: any, normalizedQuery: any, sharedWith: any, counts: any, labelId: any = null) {
  const metadata = metadataForBoard(board, userId, counts);
  const sorted = summary.titleFallback
    ? [{ itemId: null, containerId: null, section: null, type: 'board', label: board.title,
      text: board.title, rank: null }, ...docs]
    : docs;
  const matches = sorted.slice(0, PAGE_MATCHES).map((doc: any) => ({
    itemId: doc.itemId,
    containerId: doc.containerId,
    section: doc.section,
    type: doc.type,
    label: doc.label.slice(0, 200),
    snippet: getSearchSnippet(doc.text || doc.label, terms)
  }));
  const hasMoreMatches = summary.matchCount > matches.length;
  return {
    boardId: board.id,
    namespace: board.access.role === 'owner' ? 'owner' : 'shared',
    title: getBoardTitle(board.title),
    pathLabel: getSearchBoardPathLabel(userId, board),
    ...metadata,
    lastViewedAt: isoTime(board.lastViewedAt),
    updatedAt: isoDatabaseTime(board.updated_at),
    matches,
    matchCount: summary.matchCount,
    truncated: hasMoreMatches,
    matchesHasMore: hasMoreMatches,
    matchesNextCursor: hasMoreMatches && sorted[PAGE_MATCHES - 1]
      ? makeMatchesCursor(userId, board.id, normalizedQuery, board.revision, sorted[PAGE_MATCHES - 1], sharedWith, labelId) : null,
    bestRank: summary.bestRank,
    lastViewedAtMs: board.lastViewedAt
  };
}

function getSearchBoardPathLabel(userId: any, board: any) {
  const parts: any[] = [];
  const visited = new Set<any>();
  let current = board;
  let truncated = false;
  for (let depth = 0; current && depth < MAX_CLONE_SUBTREE_DEPTH; depth += 1) {
    if (visited.has(current.id)) break;
    visited.add(current.id);
    parts.unshift(getBoardTitle(current.title));
    if (!current.parent_board_id) break;
    const parent = db.query(`SELECT id, owner_user_id, parent_board_id, kind, title, trashed_at
      FROM boards_v2 WHERE id = ?`).get(current.parent_board_id);
    if (!parent || parent.owner_user_id !== current.owner_user_id || parent.trashed_at
        || !['board', 'home'].includes(parent.kind)) break;
    const access = getBoardAccess(userId, parent.id);
    if (!access || access.trashed) break;
    if (depth + 1 === MAX_CLONE_SUBTREE_DEPTH) {
      truncated = true;
      break;
    }
    current = parent;
  }
  return `${truncated ? '… / ' : ''}${parts.join(' / ')}`;
}

const searchWorkspaceTransaction = db.transaction((userId, input: Record<string, any> = {}) => {
  const q = input.q ?? '';
  const query = normalizeSearchQuery(q);
  if (query.error) badRequest(query.error);
  const labelId = input.labelId ?? null;
  if (labelId !== null) {
    if (!isValidLabelId(labelId)) badRequest('Label ID is invalid.');
    labelUsageForUser(userId, labelId);
  }
  const sort = input.sort ?? 'viewed';
  if (!['viewed', 'modified', 'relevance'].includes(sort)) badRequest('Invalid search sort.');
  const sharedWith = input.sharedWith || null;
  const currentBoardId = input.currentBoardId || null;
  for (const id of [sharedWith, currentBoardId]) {
    if (id !== null && (typeof id !== 'string' || !id || id.length > 200 || [...id].some(char => char.codePointAt(0)! < 32 || char.codePointAt(0) === 127))) {
      badRequest('Invalid board or participant id.');
    }
  }
  const limit = input.limit === undefined || input.limit === '' ? DEFAULT_LIMIT : Number(input.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) badRequest(`Search limit must be between 1 and ${MAX_LIMIT}.`);
  const cursor = parseCursor(input.cursor);
  if (cursor && (cursor.userId !== userId || cursor.query !== query.normalized || (cursor.labelId ?? null) !== labelId || cursor.sort !== sort
      || cursor.sharedWith !== sharedWith || cursor.currentBoardId !== currentBoardId)) {
    badRequest('Search cursor does not match this query.');
  }

  let boards = resolveSearchBoards(userId);
  if (sharedWith) {
    boards = boards.filter(board => {
      const otherAccess = getBoardAccess(sharedWith, board.id);
      return Boolean(otherAccess && !otherAccess.trashed);
    });
  }
  const currentBoardEligible = Boolean(currentBoardId && boards.some(board => board.id === currentBoardId));
  const currentBoardTitleEligible = !labelId && currentBoardEligible
    && boardTitleSearchEligible(boards.find(board => board.id === currentBoardId), userId);
  const currentBoardTitleMatch = !labelId && currentBoardEligible && boardTitleFallback(
    boards.find(board => board.id === currentBoardId), userId, query.terms);
  const byId = new Map<any, any>(boards.map(board => [board.id, board]));
  let candidateResults;
  const hasSearchPredicate = query.terms.length > 0 || Boolean(labelId);
  const effectiveSort = hasSearchPredicate ? sort : sort === 'relevance' ? 'viewed' : sort;
  let summaries = new Map<any, any>();
  if (hasSearchPredicate) {
    summaries = searchDocuments(query.terms, boards.map(board => board.id), true, { labelId });
    for (const board of boards) {
      if (labelId) break;
      if (!boardTitleFallback(board, userId, query.terms)) continue;
      const summary = summaries.get(board.id) || { matchCount: 0, bestRank: 0 };
      summary.matchCount += 1;
      summary.titleFallback = true;
      summaries.set(board.id, summary);
    }
    candidateResults = [...summaries].map(([boardId, summary]) => ({
      boardId, updatedAt: byId.get(boardId).updated_at, lastViewedAtMs: byId.get(boardId).lastViewedAt,
      matchCount: summary.matchCount, bestRank: summary.bestRank, summary
    }));
  } else {
    candidateResults = boards.filter(board => board.lastViewedAt !== null).map(board => ({ boardId: board.id, updatedAt: board.updated_at,
      lastViewedAtMs: board.lastViewedAt, matchCount: 0, bestRank: 0,
      summary: { matchCount: 0, bestRank: 0 } }));
  }
  candidateResults.sort((a, b) => compareBoards(a, b, effectiveSort));
  const totalBoards = candidateResults.length;
  const totalMatches = hasSearchPredicate
    ? candidateResults.reduce((count, board) => count + board.matchCount, 0)
    : 0;
  const after = cursor?.after;
  const remaining = after ? candidateResults.filter(board => afterCursor(board, after, effectiveSort)) : candidateResults;
  const selected = remaining.slice(0, limit);
  const hasMore = remaining.length > selected.length;
  const last = selected.at(-1);
  const nextCursor = hasMore && last ? makeCursor({ v: 1, userId, query: query.normalized, sort, labelId,
    sharedWith, currentBoardId, after: cursorAfter(last) }) : null;
  const selectedDocs = hasSearchPredicate ? searchDocuments(query.terms, selected.map(board => board.boardId), false,
    { limit: PAGE_MATCHES + 1, labelId }) : new Map<any, any>();
  const countsByBoard = new Map<any, any>();
  const selectedByOwner = new Map<any, any>();
  for (const selectedBoard of selected) {
    const board = byId.get(selectedBoard.boardId);
    if (!selectedByOwner.has(board.owner_user_id)) selectedByOwner.set(board.owner_user_id, []);
    selectedByOwner.get(board.owner_user_id).push(board.id);
  }
  for (const [ownerId, boardIds] of selectedByOwner) {
    for (const [boardId, counts] of Object.entries<any>(countBoardContents(db, boardIds, ownerId))) {
      countsByBoard.set(boardId, counts);
    }
  }
  return {
    boards: selected.map(board => {
      const result = buildBoardResult(byId.get(board.boardId), selectedDocs.get(board.boardId) || [], query.terms, userId, board.summary, query.normalized, sharedWith,
        countsByBoard.get(board.boardId), labelId);
      delete result.bestRank;
      delete result.lastViewedAtMs;
      return result;
    }),
    totalMatches,
    totalBoards,
    currentBoardEligible,
    currentBoardTitleEligible,
    currentBoardMatchCount: currentBoardEligible ? summaries.get(currentBoardId)?.matchCount || 0 : 0,
    currentBoardTitleMatch,
    nextCursor,
    hasMore
  };
});

export const searchWorkspace = (userId: any, input: any) => searchWorkspaceTransaction.immediate(userId, input);

const parseBoardLinkCursor = (value: any) => {
  if (!value) return null;
  if (typeof value !== 'string' || value.length > CURSOR_MAX_LENGTH) badRequest('Invalid board-link cursor.');
  try {
    const parsed = JSON.parse(Buffer.from(value.replaceAll('-', '+').replaceAll('_', '/'), 'base64').toString('utf8'));
    if (parsed?.v !== 1 || parsed?.kind !== BOARD_LINK_CURSOR_KIND || typeof parsed.userId !== 'string'
        || typeof parsed.query !== 'string' || !['empty', 'title'].includes(parsed.mode)
        || !parsed.after || typeof parsed.after.boardId !== 'string'
        || typeof parsed.after.updatedAt !== 'string'
        || (parsed.after.lastViewedAt !== null && !Number.isSafeInteger(parsed.after.lastViewedAt))) {
      badRequest('Invalid board-link cursor.');
    }
    return parsed;
  } catch (error: any) {
    if (error?.status) throw error;
    badRequest('Invalid board-link cursor.');
  }
};

const compareBoardLinkCandidates = (a: any, b: any) => {
  if (a.lastViewedAt !== b.lastViewedAt) {
    if (a.lastViewedAt === null) return 1;
    if (b.lastViewedAt === null) return -1;
    return b.lastViewedAt - a.lastViewedAt;
  }
  if (a.updatedAt !== b.updatedAt) return b.updatedAt.localeCompare(a.updatedAt);
  return a.boardId.localeCompare(b.boardId);
};

const boardLinkCandidateAfter = (board: any, after: any) => compareBoardLinkCandidates(board, after) > 0;

const searchBoardLinkCandidatesTransaction = db.transaction((userId, input: Record<string, any> = {}) => {
  const query = normalizeSearchQuery(input.q ?? '');
  if (query.error) badRequest(query.error);
  const limit = input.limit === undefined || input.limit === '' ? DEFAULT_LIMIT : Number(input.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) badRequest(`Search limit must be between 1 and ${MAX_LIMIT}.`);
  const cursor = parseBoardLinkCursor(input.cursor);
  const mode = query.terms.length ? 'title' : 'empty';
  if (cursor && (cursor.userId !== userId || cursor.query !== query.normalized || cursor.mode !== mode)) {
    badRequest('Board-link cursor does not match this query.');
  }

  let candidates = resolveSearchBoards(userId)
    .filter(board => !query.terms.length || query.terms.every(term => normalizeSearchText(board.title).includes(term)))
    .map(board => ({
      board,
      boardId: board.id,
      updatedAt: board.updated_at,
      lastViewedAt: board.lastViewedAt
    }))
    .sort(compareBoardLinkCandidates);
  if (cursor) candidates = candidates.filter(candidate => boardLinkCandidateAfter(candidate, cursor.after));
  const page = candidates.slice(0, limit);
  const hasMore = candidates.length > page.length;
  const last = page.at(-1);
  return {
    boards: page.map(({ board }: any) => {
      const { icon, color, secondaryColor } = metadataForBoard(board, userId);
      return {
        boardId: board.id,
        title: getBoardTitle(board.title),
        icon,
        color,
        secondaryColor,
        namespace: board.access.role === 'owner' ? 'owner' : 'shared'
      };
    }),
    hasMore,
    nextCursor: hasMore && last ? makeCursor({
      v: 1,
      kind: BOARD_LINK_CURSOR_KIND,
      userId,
      query: query.normalized,
      mode,
      after: { boardId: last.boardId, updatedAt: last.updatedAt, lastViewedAt: last.lastViewedAt }
    }) : null
  };
});

export const searchBoardLinkCandidates = (userId: any, input: any) => searchBoardLinkCandidatesTransaction.immediate(userId, input);

const searchBoardMatchesTransaction = db.transaction((userId, input: Record<string, any> = {}) => {
  const boardId = input.boardId;
  if (typeof boardId !== 'string' || !boardId || boardId.length > 200) badRequest('Invalid board id.');
  const query = normalizeSearchQuery(input.q ?? '');
  if (query.error) badRequest(query.error);
  const labelId = input.labelId ?? null;
  if (labelId !== null) {
    if (!isValidLabelId(labelId)) badRequest('Label ID is invalid.');
    labelUsageForUser(userId, labelId);
  }
  if (!query.terms.length && !labelId) badRequest('A search query is required.');
  const sharedWith = input.sharedWith || null;
  if (sharedWith !== null && (typeof sharedWith !== 'string' || !sharedWith || sharedWith.length > 200
      || [...sharedWith].some(char => char.codePointAt(0)! < 32 || char.codePointAt(0) === 127))) {
    badRequest('Invalid participant id.');
  }
  const limit = input.limit === undefined || input.limit === '' ? DEFAULT_LIMIT : Number(input.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) badRequest(`Search limit must be between 1 and ${MAX_LIMIT}.`);
  const cursor = parseMatchesCursor(input.cursor);
  if (cursor && (cursor.userId !== userId || cursor.boardId !== boardId || cursor.query !== query.normalized
      || (cursor.labelId ?? null) !== labelId
      || cursor.sharedWith !== sharedWith)) {
    badRequest('Search cursor does not match this query.');
  }
  const access = getBoardAccess(userId, boardId);
  const participantAccess = sharedWith ? getBoardAccess(sharedWith, boardId) : null;
  const board = access && !access.trashed && access.containerMode === 'board' && (!sharedWith || (participantAccess && !participantAccess.trashed))
    ? db.query('SELECT id, revision, title, parent_board_id, owner_user_id FROM boards_v2 WHERE id = ?').get(boardId)
    : null;
  if (!board) throw Object.assign(new Error('Board was not found.'), { status: 404 });
  if (cursor && cursor.revision !== board.revision) {
    throw Object.assign(new Error('Search results changed. Run the search again.'), { status: 409 });
  }
  const titleFallback = !labelId && boardTitleFallback(board, userId, query.terms);
  const summary = searchDocuments(query.terms, [boardId], true, { labelId }).get(boardId) || { matchCount: 0, bestRank: 0 };
  if (titleFallback) {
    summary.matchCount += 1;
    summary.titleFallback = true;
  }
  const includeTitleFallback = titleFallback && !cursor;
  const docs = searchDocuments(query.terms, [boardId], false, {
    limit: Math.max(1, limit + 1 - (includeTitleFallback ? 1 : 0)),
    after: cursor?.after?.kind === 'item' ? cursor.after : null,
    labelId
  }).get(boardId) || [];
  const pageDocs = includeTitleFallback
    ? [{ itemId: null, containerId: null, section: null, type: 'board', label: board.title, text: board.title, rank: null }, ...docs]
    : docs;
  const page = pageDocs.slice(0, limit).map((doc: any) => ({
    itemId: doc.itemId,
    containerId: doc.containerId,
    section: doc.section,
    type: doc.type,
    label: doc.label.slice(0, 200),
    snippet: getSearchSnippet(doc.text || doc.label, query.terms)
  }));
  const hasMore = pageDocs.length > page.length;
  const last = pageDocs[page.length - 1];
  return {
    matches: page,
    totalMatches: summary.matchCount,
    nextCursor: hasMore && last ? makeMatchesCursor(userId, boardId, query.normalized, board.revision, last, sharedWith, labelId) : null,
    hasMore
  };
});

export const searchBoardMatches = (userId: any, input: any) => searchBoardMatchesTransaction.immediate(userId, input);

const searchPeopleTransaction = db.transaction((userId, input: Record<string, any> = {}) => {
  const query = normalizeSearchQuery(input.q ?? '');
  if (query.error) badRequest(query.error);
  const accessibleIds = resolveSearchBoards(userId).map(board => board.id);
  const participants = new Map<any, any>();
  const rawQuery = typeof input.q === 'string' ? input.q.trim().toLowerCase() : '';
  const useSqlNameFilter = query.terms.length > 0
    && query.normalized === rawQuery
    && query.terms.every(term => [...term].every(char => char.charCodeAt(0) <= 127));
  for (let start = 0; start < accessibleIds.length; start += ID_BATCH) {
    const batch = accessibleIds.slice(start, start + ID_BATCH);
    const placeholders = batch.map(() => '?').join(',');
    const nameFilters = useSqlNameFilter
      ? query.terms.map(() => "AND instr(lower(u.first_name || ' ' || COALESCE(u.last_name, '')), ?) > 0").join(' ')
      : '';
    const rows = db.query(`WITH RECURSIVE relevant(id) AS (
        SELECT id FROM boards_v2 WHERE id IN (${placeholders})
        UNION
        SELECT b.parent_board_id FROM boards_v2 b JOIN relevant child ON b.id = child.id
          WHERE b.parent_board_id IS NOT NULL
      ), members(user_id) AS (
        SELECT owner_user_id FROM boards_v2 WHERE id IN (SELECT id FROM relevant)
        UNION
        SELECT user_id FROM board_members WHERE board_id IN (SELECT id FROM relevant) AND revoked_at IS NULL
      )
      SELECT DISTINCT u.id AS userId, u.first_name AS firstName, u.last_name AS lastName
      FROM members JOIN users u ON u.id = members.user_id
      WHERE u.id != ? ${nameFilters}
      ORDER BY u.first_name COLLATE NOCASE, u.last_name COLLATE NOCASE, u.id LIMIT 1001`)
      .all(...batch, userId, ...(useSqlNameFilter ? query.terms : []));
    for (const row of rows) {
      const searchableName = normalizeSearchText(`${row.firstName} ${row.lastName || ''}`);
      if (query.terms.every(term => searchableName.includes(term))) participants.set(row.userId, row);
    }
  }
  const people = [...participants.values()].sort((a, b) =>
    a.firstName.localeCompare(b.firstName) || (a.lastName || '').localeCompare(b.lastName || '') || a.userId.localeCompare(b.userId));
  return { people: people.slice(0, 50), hasMore: people.length > 50 };
});

export const searchPeople = (userId: any, input: any) => searchPeopleTransaction.immediate(userId, input);
