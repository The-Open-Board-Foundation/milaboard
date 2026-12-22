import type { Database } from 'bun:sqlite';
import { MAX_CLONE_SUBTREE_DEPTH } from '../../shared/domain/limits';
import { DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON, getBoardTitle, getColumnTitle } from '../../shared/domain/containerContent';
import { parseBoardBackground } from '../../shared/domain/boardBackground';
import { getEffectiveBoardColorPalette } from '../../shared/domain/boardDefaultColorPalette';
import { activeDatabase, db } from '../database/connection';
import { getBoardNode } from './board.repository';
import { getBoardAttachmentMetadata } from '../files/attachment.service';
import { collectFileAttachmentIds, collectFileItemIds } from '../../shared/domain/attachmentReferences';
import { getBoardReferenceMetadata } from './content-counts.repository';
import { containerMode, isColumnContainer } from './container-mode';
import { collectBoardReferenceIds } from '../../shared/domain/boardReferences';
import { projectSyncedNoteItems } from './synced-notes.repository';

const accessStatements = new WeakMap<Database, ReturnType<Database['query']>>();

export const getBoardAccess = (userId: any, boardId: any) => {
  const database = activeDatabase();
  let statement = accessStatements.get(database);
  if (!statement) {
    statement = database.query(`WITH RECURSIVE lineage AS (
      SELECT b.*, 0 AS depth, json_array(b.id) AS path, 0 AS cycle FROM boards_v2 b WHERE b.id = ?1
      UNION ALL
      SELECT p.*, l.depth + 1, json_insert(l.path, '$[#]', p.id),
        EXISTS(SELECT 1 FROM json_each(l.path) WHERE value = p.id)
      FROM lineage l JOIN boards_v2 p ON p.id = l.parent_board_id
      WHERE l.cycle = 0 AND l.depth < ?3
    )
    SELECT b.*, MAX(CASE WHEN l.trashed_at IS NOT NULL THEN 1 ELSE 0 END) AS inherited_trash,
      MAX(CASE WHEN m.role = 'editor' THEN 2 WHEN m.role = 'viewer' THEN 1 ELSE 0 END) AS grant_rank,
      MAX(CASE WHEN l.cycle OR l.owner_user_id != b.owner_user_id
        OR (l.depth = ?3 AND l.parent_board_id IS NOT NULL) THEN 1 ELSE 0 END) AS invalid
    FROM boards_v2 b JOIN lineage l
    LEFT JOIN board_members m ON m.board_id = l.id AND m.user_id = ?2 AND m.revoked_at IS NULL AND l.kind = 'board'
    WHERE b.id = ?1 AND (b.owner_user_id != ?2 OR NOT EXISTS (
      SELECT 1 FROM users WHERE id = ?2 AND account_type = 'federated'
    )) GROUP BY b.id`);
    accessStatements.set(database, statement);
  }
  const board: any = statement.get(boardId, userId, MAX_CLONE_SUBTREE_DEPTH);
  if (!board || board.invalid || (board.kind !== 'board' && board.owner_user_id !== userId)) return null;
  const role = board.owner_user_id === userId ? 'owner' : board.grant_rank === 2 ? 'editor' : board.grant_rank === 1 ? 'viewer' : null;
  const trashed = Boolean(board.inherited_trash);
  return role ? { boardId: board.id, ownerId: board.owner_user_id, role, trashed,
    containerMode: containerMode(board), readOnly: trashed || isColumnContainer(board) } : null;
};

export const resolveBoardForUser = (userId: any, requestedId: any) => {
  const board = requestedId === 'home'
    ? db.query('SELECT id FROM boards_v2 WHERE owner_user_id = ? AND kind = ?').get(userId, requestedId)
    : db.query('SELECT id FROM boards_v2 WHERE id = ?').get(requestedId);
  return board ? getBoardAccess(userId, board.id) : null;
};

/** List active board participants for task assignment without exposing emails. */
export const listBoardAssignees = (requestingUserId: any, boardId: any) => {
  const requestedAccess = getBoardAccess(requestingUserId, boardId);
  if (!requestedAccess || requestedAccess.trashed) return null;
  const boardIds: any[] = [];
  let board = db.query('SELECT id, parent_board_id AS parentBoardId FROM boards_v2 WHERE id = ?').get(requestedAccess.boardId);
  const visited = new Set<any>();
  while (board && !visited.has(board.id)) {
    visited.add(board.id);
    boardIds.push(board.id);
    board = board.parentBoardId
      ? db.query('SELECT id, parent_board_id AS parentBoardId FROM boards_v2 WHERE id = ?').get(board.parentBoardId)
      : null;
  }
  if (!boardIds.length) return null;
  const placeholders = boardIds.map(() => '?').join(',');
  const candidates = new Set<any>([requestedAccess.ownerId]);
  for (const row of db.query(`SELECT DISTINCT user_id AS userId FROM board_members
    WHERE revoked_at IS NULL AND board_id IN (${placeholders})`).all(...boardIds)) candidates.add(row.userId);
  const roster: any[] = [];
  for (const userId of candidates) {
    const access = getBoardAccess(userId, requestedAccess.boardId);
    if (!access || access.ownerId !== requestedAccess.ownerId || access.trashed) continue;
    const user = db.query('SELECT first_name AS firstName, last_name AS lastName FROM users WHERE id = ?').get(userId);
    if (!user) continue;
    roster.push({ userId, firstName: user.firstName || '', lastName: user.lastName || '', role: access.role });
  }
  roster.sort((left, right) => left.role === 'owner' ? -1 : right.role === 'owner' ? 1
    : `${left.firstName} ${left.lastName}`.localeCompare(`${right.firstName} ${right.lastName}`));
  return roster;
};

function readMemberLineage(access: any) {
  const lineage: any[] = [];
  const visited = new Set<any>();
  const findBoard = db.query(`SELECT id, title, kind, owner_user_id AS ownerId, parent_board_id AS parentBoardId,
    container_mode AS containerMode, trashed_at AS trashedAt FROM boards_v2 WHERE id = ?`);
  let current = findBoard.get(access.boardId);
  while (current) {
    if (visited.has(current.id) || current.ownerId !== access.ownerId || current.trashedAt) return null;
    visited.add(current.id);
    lineage.push(current);
    current = current.parentBoardId
      ? findBoard.get(current.parentBoardId)
      : null;
  }
  return lineage;
}

function listAncestorGrants(ancestors: any[], userId: any) {
  const inheritedFrom: any[] = [];
  for (const ancestor of ancestors) {
    const grant = db.query(`SELECT role FROM board_members
      WHERE board_id = ? AND user_id = ? AND revoked_at IS NULL`).get(ancestor.id, userId);
    if (!grant) continue;
    inheritedFrom.push({
      boardId: ancestor.id,
      title: ancestor.containerMode === 'column' ? getColumnTitle(ancestor.title) : getBoardTitle(ancestor.title),
      role: grant.role
    });
  }
  return inheritedFrom;
}

function getInheritedMemberCandidates(ancestors: any[]) {
  const candidates = new Set<any>();
  for (const ancestor of ancestors) {
    for (const row of db.query(`SELECT DISTINCT user_id AS userId FROM board_members
      WHERE board_id = ? AND revoked_at IS NULL`).all(ancestor.id)) {
      candidates.add(row.userId);
    }
  }
  return candidates;
}

function readInheritedMember(userId: any, access: any, ancestors: any[]) {
  if (userId === access.ownerId) return null;
  const directGrant = db.query(`SELECT 1 FROM board_members
    WHERE board_id = ? AND user_id = ? AND revoked_at IS NULL`).get(access.boardId, userId);
  if (directGrant) return null;
  const memberAccess = getBoardAccess(userId, access.boardId);
  if (!memberAccess || memberAccess.ownerId !== access.ownerId || memberAccess.trashed) return null;
  const user = db.query(`SELECT email, first_name AS firstName, last_name AS lastName FROM users WHERE id = ?`).get(userId);
  if (!user) return null;
  const inheritedFrom = listAncestorGrants(ancestors, userId);
  if (!inheritedFrom.length) return null;
  return {
    userId,
    email: user.email,
    firstName: user.firstName || '',
    lastName: user.lastName || '',
    effectiveRole: memberAccess.role,
    inheritedFrom
  };
}

/** List people who reach a board only through active grants on its ancestors. */
export const listInheritedBoardMembers = (requestingUserId: any, boardId: any) => {
  const access = getBoardAccess(requestingUserId, boardId);
  if (!access || access.role !== 'owner' || access.trashed) return null;

  const lineage = readMemberLineage(access);
  if (!lineage) return null;
  const ancestors = lineage.slice(1).filter(board => board.kind === 'board');
  if (!ancestors.length) return [];
  const candidates = getInheritedMemberCandidates(ancestors);
  const inheritedMembers: any[] = [];
  for (const userId of candidates) {
    const member = readInheritedMember(userId, access, ancestors);
    if (member) inheritedMembers.push(member);
  }
  inheritedMembers.sort((left, right) => `${left.firstName} ${left.lastName} ${left.email}`
    .localeCompare(`${right.firstName} ${right.lastName} ${right.email}`));
  return inheritedMembers;
};

export const listSharedBoards = (userId: any) => db.query(`
  SELECT DISTINCT b.id, b.title, m.role
  FROM boards_v2 b JOIN board_members m ON m.board_id = b.id
  WHERE m.user_id = ? AND m.revoked_at IS NULL AND b.container_mode = 'board'
  ORDER BY b.updated_at DESC, b.id
`).all(userId).map(board => ({ ...board, title: getBoardTitle(board.title) }));

const parse = (value: any) => { try { return JSON.parse(value); } catch { return {}; } };
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const MAX_SHARED_BREADCRUMB_DEPTH = 300;
const hasAccess = (userId: any, targetId: any, accessCache: any) => {
  if (typeof targetId !== 'string' || !targetId) return false;
  if (!accessCache.has(targetId)) accessCache.set(targetId, getBoardAccess(userId, targetId));
  return Boolean(accessCache.get(targetId));
};
const sanitizeShortcut = (userId: any, item: any, accessCache: any) => {
  const next = { ...item, data: isObject(item.data) ? { ...item.data } : {} };
  if (next.type === 'shortcut' && !hasAccess(userId, next.data.targetBoardId, accessCache)) delete next.data.targetBoardId;
  return next;
};
export const sanitizeSharedBoardItem = (userId: any, item: any, accessCache: any) => {
  const clean = sanitizeShortcut(userId, item, accessCache);
  if (clean.type === 'column') {
    clean.data.cards = (Array.isArray(clean.data.cards) ? clean.data.cards : []).map((card: any) =>
      isObject(card) ? sanitizeShortcut(userId, card, accessCache) : card);
  }
  return clean;
};

const breadcrumbForBoard = (board: any, ownerId: any, canReadPlacement = false) => {
  if (board.kind === 'home') return { id: board.id, title: 'Home', color: null, icon: 'home' };
  const column = isColumnContainer(board);
  if (!canReadPlacement) {
    return {
      id: board.id,
      title: column ? getColumnTitle(board.title) : getBoardTitle(board.title),
      color: null,
      icon: DEFAULT_BOARD_ICON
    };
  }
  const node = getBoardNode(board.id, ownerId);
  const data = parse(node?.data);
  return {
    id: board.id,
    title: column ? getColumnTitle(data.title ?? data.label ?? board.title) : getBoardTitle(data.label ?? board.title),
    color: data.color || DEFAULT_BOARD_COLOR,
    icon: data.icon || DEFAULT_BOARD_ICON
  };
};

function readSharedBreadcrumbChain(current: any) {
  const chain: any[] = [];
  const visited = new Set<any>();
  let row = current;
  while (row) {
    if (visited.has(row.id) || chain.length >= MAX_SHARED_BREADCRUMB_DEPTH) {
      return null;
    }
    if (row.owner_user_id !== current.owner_user_id || row.trashed_at) {
      return null;
    }
    visited.add(row.id);
    chain.push(row);
    if (!row.parent_board_id) break;
    row = db.query(`SELECT id, parent_board_id, owner_user_id, kind, container_mode, trashed_at
      FROM boards_v2 WHERE id = ?`).get(row.parent_board_id);
    if (!row) return null;
  }
  return chain;
}

function getReadableBreadcrumbChain(chain: any[], current: any, currentAccess: any, userId: any) {
  const readable: any[] = [];
  for (const [index, ancestor] of chain.entries()) {
    const ancestorAccess = index === 0 ? currentAccess : getBoardAccess(userId, ancestor.id);
    if (!ancestorAccess || ancestorAccess.ownerId !== current.owner_user_id || ancestorAccess.trashed) break;
    readable.push(ancestor);
  }
  return readable;
}

const getSharedBoardBreadcrumbState = (userId: any, boardId: any, accessCache = new Map<any, any>()) => {
  const current = db.query(`SELECT id, parent_board_id, owner_user_id, kind, title, container_mode, trashed_at
    FROM boards_v2 WHERE id = ?`).get(boardId);
  if (!current) return { breadcrumbs: [], breadcrumbDetached: true };
  const currentAccess = accessCache.has(boardId) ? accessCache.get(boardId) : getBoardAccess(userId, boardId);
  accessCache.set(boardId, currentAccess);
  if (!currentAccess || currentAccess.ownerId !== current.owner_user_id) return { breadcrumbs: [], breadcrumbDetached: true };
  const currentCrumb = breadcrumbForBoard(current, current.owner_user_id);
  if (currentAccess.trashed || current.trashed_at) {
    return { breadcrumbs: [currentCrumb], breadcrumbDetached: true };
  }

  const chain = readSharedBreadcrumbChain(current);
  if (!chain) return { breadcrumbs: [currentCrumb], breadcrumbDetached: true };
  const readable = getReadableBreadcrumbChain(chain, current, currentAccess, userId);
  const readableById = new Set<any>(readable.map(ancestor => ancestor.id));
  const breadcrumbs = readable.reverse()
    .filter((ancestor, index, list) => index === list.length - 1 || !isColumnContainer(ancestor))
    .map(ancestor => {
      const row = ancestor.title === undefined
        ? db.query('SELECT title FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(ancestor.id, current.owner_user_id)
        : ancestor;
      return row?.title === undefined
        ? currentCrumb
        : breadcrumbForBoard({ ...ancestor, title: row.title }, current.owner_user_id, readableById.has(ancestor.parent_board_id));
    });
  const ownHomeId = db.query("SELECT id FROM boards_v2 WHERE owner_user_id = ? AND kind = 'home'").get(userId)?.id;
  return {
    breadcrumbs,
    breadcrumbDetached: breadcrumbs[0]?.id !== ownHomeId
  };
};

// Recheck access on stored mutation responses without replacing their
// acknowledged revisions or item content. A retry can occur after a grant is
// revoked, so previously visible shortcut targets must be redacted again.
export const sanitizeSharedPayload = (userId: any, payload: any, accessCache = new Map<any, any>()) => {
  const items = Array.isArray(payload?.items)
    ? payload.items.map((item: any) => isObject(item) ? sanitizeSharedBoardItem(userId, item, accessCache) : item)
    : payload?.items;
  const visibleAttachments = collectFileAttachmentIds(items);
  return {
    ...payload,
    ...(typeof payload?.boardId === 'string'
      ? getSharedBoardBreadcrumbState(userId, payload.boardId, accessCache)
      : {}),
    items,
    childCounts: isObject(payload?.childCounts)
      ? Object.fromEntries(Object.entries<any>(payload.childCounts).filter(([id]) => hasAccess(userId, id, accessCache)))
      : payload?.childCounts,
    childRevisions: isObject(payload?.childRevisions)
      ? Object.fromEntries(Object.entries<any>(payload.childRevisions).filter(([id]) => hasAccess(userId, id, accessCache)))
      : payload?.childRevisions,
    attachments: isObject(payload?.attachments)
      ? Object.fromEntries(Object.entries<any>(payload.attachments).filter(([id]) => visibleAttachments.has(id)))
      : payload?.attachments
  };
};

// Shared reads use canonical IDs and expose only the current board's metadata.
// This prevents a direct child grant from revealing private ancestor titles.
export const getSharedBoardPayload = db.transaction((userId, access) => {
  const board = db.query('SELECT id, title, kind, container_mode, background_json, default_color_palette_json, revision, history_floor, created_at FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(access.boardId, access.ownerId);
  if (!board) return null;
  const accessCache = new Map<any, any>([[access.boardId, access]]);
  const rawItems = db.query('SELECT id, type, x, y, section, data, revision FROM board_items_v2 WHERE board_id = ? ORDER BY position').all(access.boardId)
    .map((row) => ({ ...row, data: parse(row.data) }));
  const items = projectSyncedNoteItems(rawItems).map((item: any) => sanitizeSharedBoardItem(userId, item, accessCache));
  const attachments = getBoardAttachmentMetadata(db, access.boardId, collectFileItemIds(items));
  const accessibleIds = collectBoardReferenceIds(items).filter((id) => hasAccess(userId, id, accessCache));
  const references = getBoardReferenceMetadata(db, accessibleIds, access.ownerId);
  const operationEpoch = db.query('SELECT value FROM operation_epoch WHERE id=1').get()?.value || null;
  return sanitizeSharedPayload(userId, { boardId: access.boardId, createdAt: board.created_at, kind: board.kind, containerMode: containerMode(board), background: parseBoardBackground(board.background_json), defaultColorPalette: getEffectiveBoardColorPalette(board.default_color_palette_json, board.created_at), revision: board.revision, historyFloor: board.history_floor, operationEpoch, ...references, items, attachments, accessRole: access.role, sharedBoardId: access.boardId, ownerUserId: access.ownerId, trashed: Boolean(access.trashed), readOnly: Boolean(access.readOnly) }, accessCache);
});

export const isShareable = (board: any) => board && board.kind === 'board' && !isColumnContainer(board);
