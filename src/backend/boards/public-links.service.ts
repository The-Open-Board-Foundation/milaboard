import { createHash, randomBytes } from 'node:crypto';
import { createId } from '../../shared/id';
import { activeDatabase, db } from '../database/connection';
import type { Database } from 'bun:sqlite';
import { MAX_CLONE_SUBTREE_DEPTH } from '../../shared/domain/limits';
import { getAttachmentForDownload, getAttachmentPdfPreview, getAttachmentPreview } from '../files/attachment.service';
import { resolveFileElementLocation } from '../files/file-location.service';
import { collectAttachmentReferences, collectFileItemIds } from '../../shared/domain/attachmentReferences';
import { collectBoardReferenceIds } from '../../shared/domain/boardReferences';
import { isColumnContainer, containerMode } from './container-mode';
import { getBoardTitle, getColumnTitle } from '../../shared/domain/containerContent';
import { projectSyncedNoteItems } from './synced-notes.repository';
import { getReferencedLabelProjection } from '../labels/label-catalog.service';
import { getContentCounts } from '../../shared/domain/contentCounts';
import { supportsAttachedComments } from '../../shared/domain/itemTypes';
import { parseBoardBackground } from '../../shared/domain/boardBackground';
import { integrationsStore } from '../integrations/integrations-instance';
import { publicLinkFingerprint, type PublicLinkPresentationUpdate } from './public-link-presentation.store';
import { createLogger, formatError } from '../utils/logger';

const logger = createLogger('public-links');

const tokenPattern = /^(?:[A-Za-z0-9_-]{43}|[0-9A-Za-z]{11})$/;
const boardIdPattern = /^[0-9A-Za-z_-]{1,128}$/;
const parseData = (value: any) => {
  try { const parsed = JSON.parse(value); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; }
  catch { return {}; }
};
const attachmentTimestamp = (value: any) => {
  if (typeof value !== 'string') return null;
  const date = new Date(`${value.replace(' ', 'T')}Z`);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};

const shareableStatements = new WeakMap<Database, ReturnType<Database['query']>>();
const shareableOwnerBoard = (userId: any, boardId: any) => {
  const database = activeDatabase();
  let statement = shareableStatements.get(database);
  if (!statement) {
    statement = database.query(`WITH RECURSIVE lineage AS (
      SELECT b.*, 0 AS depth, json_array(b.id) AS path, 0 AS cycle FROM boards_v2 b WHERE b.id = ?1
      UNION ALL
      SELECT p.*, l.depth + 1, json_insert(l.path, '$[#]', p.id),
        EXISTS(SELECT 1 FROM json_each(l.path) WHERE value = p.id)
      FROM lineage l JOIN boards_v2 p ON p.id = l.parent_board_id
      WHERE l.cycle = 0 AND l.depth < ?3
    )
    SELECT b.* FROM boards_v2 b JOIN lineage l WHERE b.id = ?1
    GROUP BY b.id HAVING b.owner_user_id = ?2 AND b.kind = 'board' AND b.container_mode = 'board'
      AND MAX(l.cycle OR l.owner_user_id != ?2 OR l.trashed_at IS NOT NULL
        OR (l.parent_board_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM boards_v2 p WHERE p.id = l.parent_board_id))
        OR (l.depth = ?3 AND l.parent_board_id IS NOT NULL)) = 0`);
    shareableStatements.set(database, statement);
  }
  return statement.get(boardId, userId, MAX_CLONE_SUBTREE_DEPTH) || null;
};

const publishedFeedbackEnabledForBoard = (boardId: any, ownerId: any) => {
  let current = db.query(`SELECT id, parent_board_id, owner_user_id, kind, trashed_at,
      published_feedback_enabled FROM boards_v2 WHERE id = ?`).get(boardId);
  const visited = new Set<any>();
  let enabled = false;
  while (current && current.kind === 'board') {
    if (visited.has(current.id) || current.owner_user_id !== ownerId || current.trashed_at) return false;
    visited.add(current.id);
    const boardEnabled = current.published_feedback_enabled !== 0;
    enabled ||= boardEnabled;
    if (!current.parent_board_id) return enabled;
    current = db.query(`SELECT id, parent_board_id, owner_user_id, kind, trashed_at,
        published_feedback_enabled FROM boards_v2 WHERE id = ?`).get(current.parent_board_id);
  }
  return enabled;
};

const readOwnerLink = (boardId: string) => db.query(`SELECT link.board_id, link.token, link.revoked_at, link.password_hash,
    link.show_download_links, board.owner_user_id
    FROM public_board_links link JOIN boards_v2 board ON board.id = link.board_id WHERE link.board_id = ?`).get(boardId);

const presentationStore = () => integrationsStore().publicLinkPresentation;
const presentationKey = (link: { board_id: string; owner_user_id: string; token: string }) => ({
  boardId: link.board_id,
  ownerId: link.owner_user_id,
  token: link.token,
  epoch: db.query('SELECT value FROM operation_epoch WHERE id = 1').get()!.value as string
});
function readLinkPresentation(link: NonNullable<ReturnType<typeof readOwnerLink>>) {
  try {
    return presentationStore().get(presentationKey(link));
  } catch (error) {
    logger.warn('Public link settings unavailable', formatError(error, 'Could not load public link settings'));
    return null;
  }
}

function clearRevokedPresentation(boardId: string) {
  try {
    presentationStore().remove(boardId);
  } catch (error) {
    logger.warn('Public link settings cleanup failed', formatError(error, 'Could not clear revoked link data'));
  }
}

const publicLinkPresentation = (link: ReturnType<typeof readOwnerLink>) => {
  const settings = link && !link.revoked_at ? readLinkPresentation(link) : null;
  return {
    welcomeMessage: settings?.welcomeMessage ?? '',
    viewCount: settings?.viewCount ?? 0,
    embedEnabled: Boolean(!link?.password_hash && settings?.embedEnabled === 1),
    passwordProtected: Boolean(link?.password_hash)
  };
};

const ownerPublicLinkPayload = (board: any, userId: string, link: ReturnType<typeof readOwnerLink>) => {
  const enabled = Boolean(link && !link.revoked_at);
  return {
    enabled,
    ...publicLinkPresentation(link),
    showDownloadLinks: link ? link.show_download_links !== 0 : true,
    publishedFeedbackEnabled: board.published_feedback_enabled !== 0,
    effectivePublishedFeedbackEnabled: publishedFeedbackEnabledForBoard(board.id, userId),
    ...(enabled ? { token: link!.token } : {})
  };
};

export const getOwnerPublicLink = (userId: string, boardId: string) => {
  const board = shareableOwnerBoard(userId, boardId);
  return board ? ownerPublicLinkPayload(board, userId, readOwnerLink(board.id)) : null;
};

export const isPublicWelcomeMessage = (value: unknown): value is string =>
  typeof value === 'string' && !value.includes(String.fromCharCode(0))
    && !/[\uD800-\uDFFF]/u.test(value) && [...value].length <= 500;

export const updateOwnerPublicLinkPresentation = db.transaction((userId: string, boardId: string, update: PublicLinkPresentationUpdate) => {
  const board = shareableOwnerBoard(userId, boardId);
  if (!board) return { status: 'not-found' } as const;
  const link = readOwnerLink(board.id);
  if (!link || link.revoked_at) return { status: 'not-found' } as const;
  if ('embedEnabled' in update && update.embedEnabled && link.password_hash) return { status: 'protected' } as const;
  presentationStore().set(presentationKey(link), update);
  return { status: 'ok', payload: ownerPublicLinkPayload(board, userId, readOwnerLink(board.id)) } as const;
});

const setOwnerPublishedFeedbackEnabledTransaction = db.transaction((userId, boardId, enabled) => {
  if (typeof enabled !== 'boolean') return null;
  const board = shareableOwnerBoard(userId, boardId);
  if (!board) return null;
  const link = db.query('SELECT 1 FROM public_board_links WHERE board_id = ? AND revoked_at IS NULL').get(board.id);
  if (!link) return null;
  db.query('UPDATE boards_v2 SET published_feedback_enabled = ? WHERE id = ?')
    .run(enabled ? 1 : 0, board.id);
  return {
    publishedFeedbackEnabled: enabled,
    effectivePublishedFeedbackEnabled: publishedFeedbackEnabledForBoard(board.id, userId)
  };
});

export const setOwnerPublishedFeedbackEnabled = (userId: any, boardId: any, enabled: any) =>
  setOwnerPublishedFeedbackEnabledTransaction.immediate(userId, boardId, enabled);

const setOwnerPublicLinkShowDownloadLinksTransaction = db.transaction((userId, boardId, showDownloadLinks) => {
  if (typeof showDownloadLinks !== 'boolean') return null;
  const board = shareableOwnerBoard(userId, boardId);
  if (!board) return null;
  const link = db.query('SELECT revoked_at FROM public_board_links WHERE board_id = ?').get(board.id);
  if (!link || link.revoked_at) return null;
  db.query(`UPDATE public_board_links SET show_download_links = ?, updated_at = CURRENT_TIMESTAMP
    WHERE board_id = ? AND revoked_at IS NULL`).run(showDownloadLinks ? 1 : 0, board.id);
  return { showDownloadLinks };
});

export const setOwnerPublicLinkShowDownloadLinks = (userId: any, boardId: any, showDownloadLinks: any) =>
  setOwnerPublicLinkShowDownloadLinksTransaction.immediate(userId, boardId, showDownloadLinks);

type PublicLinkChange = { boardId?: string; action?: 'created' | 'revoked' };

const updateOwnerPublicLink = db.transaction((userId, boardId, enabled, change: PublicLinkChange) => {
  const board = shareableOwnerBoard(userId, boardId);
  if (!board) return null;
  const current = readOwnerLink(board.id);
  if (!enabled) {
    if (current && !current.revoked_at) {
      db.query(`UPDATE public_board_links SET revoked_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP WHERE board_id = ?`).run(board.id);
      db.query('DELETE FROM public_link_sessions WHERE board_id = ?').run(board.id);
      change.boardId = board.id;
      change.action = 'revoked';
      clearRevokedPresentation(board.id);
      return ownerPublicLinkPayload(board, userId, readOwnerLink(board.id));
    }
    if (current) clearRevokedPresentation(board.id);
    return ownerPublicLinkPayload(board, userId, current);
  }
  if (current && !current.revoked_at) return ownerPublicLinkPayload(board, userId, current);
  change.boardId = board.id;
  change.action = 'created';
  if (current) clearRevokedPresentation(board.id);
  const token = createId(11);
  db.query(`INSERT INTO public_board_links(board_id, token) VALUES (?, ?)
    ON CONFLICT(board_id) DO UPDATE SET token = excluded.token,
      revoked_at = NULL, updated_at = CURRENT_TIMESTAMP`).run(board.id, token);
  db.query('DELETE FROM public_link_sessions WHERE board_id = ?').run(board.id);
  return ownerPublicLinkPayload(board, userId, readOwnerLink(board.id));
});

export const setOwnerPublicLink = (userId: any, boardId: any, enabled: any) => {
  const change: PublicLinkChange = {};
  const result = updateOwnerPublicLink.immediate(userId, boardId, enabled, change);
  if (change.action) logger.info(change.action === 'created' ? 'Public link created' : 'Public link revoked', { boardId: change.boardId });
  return result;
};

const setOwnerPublicLinkPasswordTransaction = db.transaction((userId, boardId, expectedToken, expectedPasswordHash, passwordHash) => {
  const board = shareableOwnerBoard(userId, boardId);
  if (!board) return { status: 'not-found' };
  const link = db.query('SELECT token, revoked_at, password_hash FROM public_board_links WHERE board_id = ?').get(boardId);
  if (!link || link.revoked_at || link.token !== expectedToken) return { status: 'disabled' };
  if (link.password_hash !== expectedPasswordHash) return { status: 'changed' };
  if (passwordHash) presentationStore().disableEmbed(presentationKey({ board_id: board.id, owner_user_id: userId, token: expectedToken }));
  db.query(`UPDATE public_board_links SET password_hash = ?, updated_at = CURRENT_TIMESTAMP
    WHERE board_id = ? AND token = ? AND revoked_at IS NULL`).run(passwordHash, boardId, expectedToken);
  db.query('DELETE FROM public_link_sessions WHERE board_id = ?').run(boardId);
  return { status: 'ok', passwordProtected: Boolean(passwordHash),
    embedEnabled: publicLinkPresentation(readOwnerLink(boardId)).embedEnabled };
});

export const setOwnerPublicLinkPassword = async (userId: any, boardId: any, password: any, currentSession: any) => {
  const board = shareableOwnerBoard(userId, boardId);
  if (!board) return { status: 'not-found' };
  const link = db.query('SELECT token, revoked_at, password_hash FROM public_board_links WHERE board_id = ?').get(boardId);
  if (!link || link.revoked_at) return { status: 'disabled' };
  const expectedToken = link.token;
  const expectedPasswordHash = link.password_hash;
  const passwordHash = password === null ? null : await Bun.password.hash(password, { algorithm: 'argon2id' });
  if (typeof currentSession !== 'function' || !currentSession()) return { status: 'unauthorized' };
  const stillCurrent = db.query('SELECT token, revoked_at, password_hash FROM public_board_links WHERE board_id = ?').get(boardId);
  if (!stillCurrent || stillCurrent.revoked_at || stillCurrent.token !== expectedToken) return { status: 'disabled' };
  if (stillCurrent.password_hash !== expectedPasswordHash) return { status: 'changed' };
  return setOwnerPublicLinkPasswordTransaction.immediate(userId, boardId, expectedToken, expectedPasswordHash, passwordHash);
};

export const publicLinkCookieName = (token: any) => `public_link_${token}`;
export const hashPublicLinkSessionToken = (token: any) => createHash('sha256').update(token).digest('hex');

export const publicLinkPasswordStatus = (token: any) => {
  if (typeof token !== 'string' || !tokenPattern.test(token)) return { status: 'invalid' };
  const root = activeRoot(token);
  if (!root) return { status: 'invalid' };
  const link = db.query('SELECT board_id, password_hash FROM public_board_links WHERE token = ? AND revoked_at IS NULL').get(token);
  if (!link || link.board_id !== root.root.id) return { status: 'invalid' };
  return link.password_hash ? { status: 'protected', boardId: link.board_id, passwordHash: link.password_hash }
    : { status: 'unprotected', boardId: link.board_id };
};

const hasPublicLinkSession = (boardId: string, sessionHash: unknown) =>
  typeof sessionHash === 'string' && /^[a-f0-9]{64}$/.test(sessionHash)
    && Boolean(db.query(`SELECT 1 FROM public_link_sessions
      WHERE id = ? AND board_id = ? AND datetime(expires_at) > datetime('now') LIMIT 1`).get(sessionHash, boardId));

export const publicLinkSessionIsValid = (token: any, sessionHash: any) => {
  const status = publicLinkPasswordStatus(token);
  return status.status === 'unprotected' || (status.status === 'protected' && hasPublicLinkSession(status.boardId, sessionHash));
};

export const unlockPublicLink = async (token: any, password: any) => {
  const status = publicLinkPasswordStatus(token);
  if (status.status !== 'protected') return { status: status.status === 'invalid' ? 'invalid' : 'unprotected' };
  const valid = await Bun.password.verify(password, status.passwordHash);
  const current = publicLinkPasswordStatus(token);
  if (current.status !== 'protected' || current.boardId !== status.boardId || current.passwordHash !== status.passwordHash) return { status: 'invalid' };
  if (!valid) return { status: 'incorrect' };
  const sessionToken = randomBytes(32).toString('base64url');
  const sessionHash = hashPublicLinkSessionToken(sessionToken);
  const created = db.transaction(() => {
    const latest = publicLinkPasswordStatus(token);
    if (latest.status !== 'protected' || latest.boardId !== status.boardId || latest.passwordHash !== status.passwordHash) return false;
    db.query("DELETE FROM public_link_sessions WHERE datetime(expires_at) <= datetime('now')").run();
    db.query(`INSERT INTO public_link_sessions(id, board_id, expires_at)
      VALUES (?, ?, datetime('now', '+24 hours'))`).run(sessionHash, status.boardId);
    return true;
  }).immediate();
  return created ? { status: 'ok', sessionToken } : { status: 'invalid' };
};

const activeRoot = (token: any) => {
  if (typeof token !== 'string' || !tokenPattern.test(token)) return null;
  const link = db.query(`SELECT l.board_id, l.token, l.show_download_links, l.password_hash,
      b.owner_user_id FROM public_board_links l
    JOIN boards_v2 b ON b.id = l.board_id WHERE l.token = ? AND l.revoked_at IS NULL`).get(token);
  if (!link) return null;
  const root = shareableOwnerBoard(link.owner_user_id, link.board_id);
  return root ? { root, link, ownerId: link.owner_user_id, showDownloadLinks: link.show_download_links !== 0 } : null;
};

function visibleBoardPlacementIds(parentId: string) {
  const ids = new Set<string>();
  const items = db.query(`SELECT id, type, CASE WHEN type = 'column' THEN data END AS data FROM board_items_v2
    WHERE board_id = ? AND section IN ('canvas', 'unsorted') AND type IN ('board', 'column')`).all(parentId);
  for (const item of items) {
    if (item.type === 'board') ids.add(item.id);
    else {
      const cards = parseData(item.data).cards;
      if (Array.isArray(cards)) for (const card of cards) if (card?.type === 'board') ids.add(card.id);
    }
  }
  return ids;
}

function isVisibleBoardInLineage(rootId: string, ownerId: string, boardId: string) {
  if (!boardIdPattern.test(boardId)) return false;
  const find = db.query(`SELECT parent_board_id FROM boards_v2 WHERE id = ? AND owner_user_id = ?
    AND kind = 'board' AND container_mode = 'board' AND trashed_at IS NULL`);
  const directPlacement = db.query(`SELECT 1 FROM board_items_v2
    WHERE board_id = ? AND id = ? AND type = 'board' AND section IN ('canvas', 'unsorted')`);
  let current = boardId;
  const visited = new Set<string>();
  while (!visited.has(current)) {
    if (current === rootId) return true;
    visited.add(current);
    const parent = find.get(current, ownerId)?.parent_board_id;
    if (!parent || (!directPlacement.get(parent, current) && !visibleBoardPlacementIds(parent).has(current))) return false;
    current = parent;
  }
  return false;
}

function publicBoardReadStatus(token: string, boardId: string | undefined, sessionHash: string | null) {
  const active = activeRoot(token);
  if (!active) return { status: 'not-found' } as const;
  if (active.link.password_hash && !hasPublicLinkSession(active.root.id, sessionHash)) {
    return { status: 'password-required' } as const;
  }
  if (boardId !== undefined && !isVisibleBoardInLineage(active.root.id, active.ownerId, boardId)) {
    return { status: 'not-found' } as const;
  }
  return { status: 'ok', link: active.link } as const;
}

export const checkPublicBoardRead = db.transaction((token: string, boardId: string | undefined, sessionHash: string | null) =>
  publicBoardReadStatus(token, boardId, sessionHash).status);

const subtreeFor = (root: any, ownerId: any) => {
  // Restrict traversal to same-owner descendants with an actual placement in
  // visible board content. A parent link without a placement does not grant access.
  const rows = db.query(`WITH RECURSIVE descendants(id) AS (
    SELECT id FROM boards_v2 WHERE id = ? AND owner_user_id = ?
    UNION
    SELECT b.id FROM boards_v2 b JOIN descendants d ON b.parent_board_id = d.id WHERE b.owner_user_id = ?
  ) SELECT b.id, b.parent_board_id, b.owner_user_id, b.kind, b.container_mode, b.is_template,
    b.background_json, b.trashed_at, b.title, b.revision, b.history_floor, b.created_at
    FROM boards_v2 b JOIN descendants d ON d.id = b.id`).all(root.id, ownerId, ownerId);
  const byId = new Map<any, any>(rows.map(row => [row.id, row]));
  const children = new Map<any, any>();
  for (const row of rows) {
    if (!row.parent_board_id) continue;
    if (!children.has(row.parent_board_id)) children.set(row.parent_board_id, []);
    children.get(row.parent_board_id).push(row.id);
  }
  const allowed = new Map<any, any>();
  const active = new Set<any>();
  const placements = new Map<any, Set<any>>();
  const visiblePlacement = (parentId: string, childId: string) => {
    if (!placements.has(parentId)) placements.set(parentId, visibleBoardPlacementIds(parentId));
    return placements.get(parentId)!.has(childId);
  };
  const visit = (id: any) => {
    if (active.has(id)) throw new Error('Board hierarchy contains a cycle.');
    if (allowed.has(id)) return;
    const row = byId.get(id);
    if (!row || row.owner_user_id !== ownerId || row.kind !== 'board' || row.container_mode === 'column' || row.trashed_at) return;
    if (id !== root.id && (!row.parent_board_id || !visiblePlacement(row.parent_board_id, id))) return;
    active.add(id);
    allowed.set(id, row);
    for (const childId of children.get(id) || []) visit(childId);
    active.delete(id);
  };
  visit(root.id);
  return allowed;
};

const getScopedBoard = (token: any, boardId: any) => {
  if (!boardIdPattern.test(String(boardId || ''))) return null;
  const link = activeRoot(token);
  if (!link) return null;
  const scope = subtreeFor(link.root, link.ownerId);
  const board = scope?.get(boardId);
  return board ? { link, scope, board } : null;
};

export const publicBoardIsInScope = (token: any, boardId: any) => Boolean(getScopedBoard(token, boardId));

const ownerPreviewRoot = (userId: any, rootId: any) => {
  const root = shareableOwnerBoard(userId, rootId);
  if (!root) return null;
  const link = readOwnerLink(root.id);
  return { root, ownerId: userId, showDownloadLinks: link ? link.show_download_links !== 0 : true,
    publicLinkEnabled: Boolean(link && !link.revoked_at), ...publicLinkPresentation(link) };
};

const getBoardFromRoot = (rootInfo: any, boardId: any) => {
  if (!rootInfo || !boardIdPattern.test(String(boardId || ''))) return null;
  const scope = subtreeFor(rootInfo.root, rootInfo.ownerId);
  const board = scope?.get(boardId);
  return board ? { link: rootInfo, scope, board } : null;
};

export const getOwnerPreviewFeedbackWriteAccess = (userId: any, rootId: any, boardId: any) => {
  const rootInfo = ownerPreviewRoot(userId, rootId);
  const scoped = getBoardFromRoot(rootInfo, boardId);
  if (!scoped) return null;
  return {
    rootBoardId: scoped.link.root.id,
    boardId: scoped.board.id,
    ownerId: userId,
    publishedFeedbackEnabled: publishedFeedbackEnabledForBoard(scoped.board.id, userId)
  };
};

export const ownerPreviewCommentContentIsLossless = (userId: any, rootId: any, boardId: any, content: any) => {
  const rootInfo = ownerPreviewRoot(userId, rootId);
  const scoped = getBoardFromRoot(rootInfo, boardId);
  return Boolean(scoped && JSON.stringify(content) === JSON.stringify(cleanRichReferences(content, scoped.scope)));
};

const cleanRichReferences = (value: any, scope: any): any => {
  if (Array.isArray(value)) return value.map(child => cleanRichReferences(child, scope));
  if (!value || typeof value !== 'object') return value;
  if (value.type === 'mention') return { type: 'text', text: `@${value.attrs?.label || ''}` };
  if (value.type === 'boardLink' && !scope.has(value.attrs?.boardId)) {
    return { type: 'text', text: value.attrs?.label || 'Board' };
  }
  return Object.fromEntries(Object.entries<any>(value).map(([key, child]): any => [key, cleanRichReferences(child, scope)]));
};

const collectInlineBoardIds = (items: any) => {
  const found = new Set<any>();
  const visit = (value: any) => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== 'object') return;
    if (value.type === 'boardLink' && typeof value.attrs?.boardId === 'string') found.add(value.attrs.boardId);
    Object.values<any>(value).forEach(visit);
  };
  visit(items);
  return found;
};

const stripTaskAssigneeIds = (data: any) => {
  if (!Array.isArray(data?.tasks)) return;
  data.tasks = data.tasks.map((task: any) => {
    if (!task || typeof task !== 'object' || Array.isArray(task) || !Object.hasOwn(task, 'assigneeIds')) return task;
    const clean = { ...task };
    delete clean.assigneeIds;
    return clean;
  });
};

const cleanCommentMessages = (item: any, scope: any, ownerPreviewActorId: any) => {
  const data = item.data && typeof item.data === 'object' && !Array.isArray(item.data) ? { ...item.data } : {};
  if (Array.isArray(data.messages)) {
    data.messages = data.messages.map((message: any) => {
      if (!message || typeof message !== 'object' || Array.isArray(message)) return message;
      const cleanMessage = { ...message };
      const cleanContent = cleanRichReferences(message.content, scope);
      delete cleanMessage.ownerPreviewCanEdit;
      if (ownerPreviewActorId !== null) {
        cleanMessage.ownerPreviewCanEdit = message.authorId === ownerPreviewActorId
          && JSON.stringify(message.content) === JSON.stringify(cleanContent);
      }
      delete cleanMessage.authorId;
      delete cleanMessage.reactions;
      if (cleanMessage.content) cleanMessage.content = cleanContent;
      return cleanMessage;
    });
  }
  delete data.creatorId;
  return { ...item, data };
};

const cleanItemReferences = (items: any, scope: any, ownerPreviewActorId: any = null) => (items || []).flatMap((item: any) => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
  if (item.type === 'board' && !scope.has(item.id)) return [];
  const data = item.data && typeof item.data === 'object' && !Array.isArray(item.data) ? { ...item.data } : {};
  if (ownerPreviewActorId === null) delete data.reactions;
  if (item.type === 'todo') stripTaskAssigneeIds(data);
  const cleanEmbeddedReferences = (next: any, allowOwnerPreviewEdit: boolean) => {
    if (next.type === 'comment') {
      const cleanComment = cleanCommentMessages(next, scope, allowOwnerPreviewEdit ? ownerPreviewActorId : null);
      cleanComment.data = cleanRichReferences(cleanComment.data, scope);
      return cleanComment;
    }
    next.data = cleanRichReferences(next.data, scope);
    return next;
  };
  const isEmbeddedObject = (value: any) => value && typeof value === 'object' && !Array.isArray(value);
  const cleanEmbeddedItem = (value: any, { allowOwnerPreviewEdit = true }: any = {}) => {
    if (!isEmbeddedObject(value)) return value;
    if (value.type === 'board' && !scope.has(value.id)) return null;
    const next = { ...value, data: isEmbeddedObject(value.data) ? { ...value.data } : {} };
    if (ownerPreviewActorId === null) delete next.data.reactions;
    if (next.type === 'todo') stripTaskAssigneeIds(next.data);
    if (next.type === 'shortcut' && !scope.has(next.data.targetBoardId)) delete next.data.targetBoardId;
    delete next.data.syncDuplicatePrompt;
    delete next.data.syncedNote;
    if (next.type === 'column' && Array.isArray(next.data.cards)) next.data.cards = next.data.cards.map(cleanEmbeddedItem).filter(Boolean);
    if (supportsAttachedComments(next) && Array.isArray(next.data.attachedComments)) {
      next.data.attachedComments = next.data.attachedComments.map((thread: any) => cleanEmbeddedItem(thread, {
        allowOwnerPreviewEdit
      })).filter(Boolean);
    }
    return cleanEmbeddedReferences(next, allowOwnerPreviewEdit);
  };
  if (item.type === 'shortcut' && !scope.has(data.targetBoardId)) delete data.targetBoardId;
  delete data.syncDuplicatePrompt;
  delete data.syncedNote;
  if (item.type === 'column' && Array.isArray(data.cards)) data.cards = data.cards.map(cleanEmbeddedItem).filter(Boolean);
  if (supportsAttachedComments(item) && Array.isArray(data.attachedComments)) {
    data.attachedComments = data.attachedComments.map(cleanEmbeddedItem).filter(Boolean);
  }
  const cleanItem = item.type === 'comment'
    ? cleanCommentMessages({ ...item, data }, scope, ownerPreviewActorId)
    : { ...item, data };
  const publicData = cleanRichReferences(cleanItem.data, scope);
  return [{ ...cleanItem, data: publicData }];
});

const projectBoardPayload = (resolveRoot: any, boardId: any, ownerPreviewActorId: any = null) => {
  const rootInfo = resolveRoot();
  const scoped = getBoardFromRoot(rootInfo, boardId || rootInfo?.root.id);
  if (!scoped) return null;
  const { scope, board }: any = scoped;
  const breadcrumbs: any[] = [];
  const breadcrumbIds = new Set<any>();
  let breadcrumbBoard = board;
  while (breadcrumbBoard && scope.has(breadcrumbBoard.id) && !breadcrumbIds.has(breadcrumbBoard.id)) {
    breadcrumbIds.add(breadcrumbBoard.id);
    breadcrumbs.unshift({
      id: breadcrumbBoard.id,
      title: isColumnContainer(breadcrumbBoard) ? getColumnTitle(breadcrumbBoard.title) : getBoardTitle(breadcrumbBoard.title),
      color: null,
      icon: 'board'
    });
    if (breadcrumbBoard.id === scoped.link.root.id) break;
    breadcrumbBoard = scope.get(breadcrumbBoard.parent_board_id);
  }
  if (!breadcrumbs.length || breadcrumbs[0].id !== scoped.link.root.id) return null;
  const rows = db.query(`SELECT id, type, x, y, section, data, revision FROM board_items_v2
    WHERE board_id = ? AND section IN ('canvas', 'unsorted') ORDER BY position`).all(board.id);
  const projectedItems = projectSyncedNoteItems(rows.map(row => ({ ...row, data: parseData(row.data) })), db);
  const items = cleanItemReferences(projectedItems, scope, ownerPreviewActorId);
  const publicBoardIds = [...collectInlineBoardIds(items)].filter(id => scope.has(id));
  const fileItemIds = collectFileItemIds(items);
  const fileReferences = collectAttachmentReferences(items);
  const expectedReferences = new Set<any>(fileReferences.map(ref => `${ref.itemId}\0${ref.containerId || ''}\0${ref.attachmentId}`));
  const attachments: Record<string, any> = {};
  for (let start = 0; start < fileItemIds.length; start += 400) {
    const batch = fileItemIds.slice(start, start + 400);
    const placeholders = batch.map(() => '?').join(',');
    const fileRows = db.query(`SELECT a.id, a.original_name, a.size_bytes, a.media_type, a.created_at,
        r.item_id, r.container_id, r.attachment_id
      FROM attachments a JOIN attachment_refs r ON r.attachment_id = a.id
      WHERE r.board_id = ? AND a.owner_user_id = ? AND r.item_id IN (${placeholders})`).all(board.id, scope.get(board.id)?.owner_user_id, ...batch);
    for (const row of fileRows) {
      if (!expectedReferences.has(`${row.item_id}\0${row.container_id || ''}\0${row.attachment_id}`)) continue;
      attachments[row.id] = {
        id: row.id, name: row.original_name, size: row.size_bytes,
        mimeType: row.media_type, createdAt: attachmentTimestamp(row.created_at)
      };
    }
  }
  const childIds = collectBoardReferenceIds(items).filter(id => scope.has(id));
  const childCounts = Object.create(null);
  const childRevisions = Object.create(null);
  for (const childId of childIds) {
    const childRows = db.query(`SELECT id, type, data FROM board_items_v2
      WHERE board_id = ? AND section IN ('canvas', 'unsorted') ORDER BY position`).all(childId);
    const childItems = projectSyncedNoteItems(childRows.map(row => ({ ...row, data: parseData(row.data) })), db);
    const cleanChildren = cleanItemReferences(childItems, scope);
    const childMeta = scope.get(childId);
    childCounts[childId] = {
      ...getContentCounts(cleanChildren),
      ...(childMeta?.is_template ? { isTemplate: true } : {})
    };
    childRevisions[childId] = childMeta?.revision ?? null;
  }
  return {
    boardId: board.id,
    showDownloadLinks: rootInfo.showDownloadLinks !== false,
    welcomeMessage: rootInfo.welcomeMessage,
    embedEnabled: rootInfo.embedEnabled,
    passwordProtected: rootInfo.passwordProtected,
    kind: board.kind,
    containerMode: containerMode(board),
    background: parseBoardBackground(board.background_json),
    revision: board.revision,
    breadcrumbs,
    childCounts,
    childRevisions,
    publicBoardIds,
    items,
    labels: getReferencedLabelProjection(items),
    attachments,
    sharedBoardId: board.id,
    accessRole: 'viewer',
    readOnly: true,
    trashed: false
  };
};

export const getPublicBoardPayload = db.transaction((token, boardId, sessionHash = null) =>
  publicLinkSessionIsValid(token, sessionHash) ? projectBoardPayload(() => {
    const active = activeRoot(token);
    return active ? { ...active, ...publicLinkPresentation(active.link) } : null;
  }, boardId) : null);

export const getOwnerPublishPreviewPayload = db.transaction((userId, rootId, boardId) => {
  const rootInfo = ownerPreviewRoot(userId, rootId);
  const payload = projectBoardPayload(() => rootInfo, boardId, userId);
  if (!payload || !rootInfo) return null;
  const scoped = getBoardFromRoot(rootInfo, payload.boardId);
  const feedbackEnabled = Boolean(scoped && publishedFeedbackEnabledForBoard(scoped.board.id, userId));
  return {
    ...payload,
    previewFeedbackEnabled: feedbackEnabled,
    publicLinkEnabled: rootInfo.publicLinkEnabled,
    operationEpoch: db.query('SELECT value FROM operation_epoch WHERE id = 1').get()?.value || null
  };
});

export function getPublicLinkReviewTarget(boardId: string) {
  const link = readOwnerLink(boardId);
  if (!link || link.revoked_at) return null;
  const board = shareableOwnerBoard(link.owner_user_id, boardId);
  if (!board) return null;
  const { epoch, token } = presentationKey(link);
  return { fingerprint: publicLinkFingerprint(epoch, token), boardTitle: getBoardTitle(board.title) };
}

export const publicLinkCanEmbed = db.transaction((token: string) => {
  const active = activeRoot(token);
  return Boolean(active && !active.link.password_hash && publicLinkPresentation(active.link).embedEnabled);
});

export const recordPublicLinkView = db.transaction((
  token: string, boardId: string | undefined, sessionHash: string | null, isRateLimited: () => boolean
) => {
  const access = publicBoardReadStatus(token, boardId, sessionHash);
  if (access.status !== 'ok') return access.status;
  if (isRateLimited()) return 'limited';
  presentationStore().count(presentationKey(access.link));
  return 'ok';
}).immediate;

const publicFileAccess = (token: any, boardId: any, itemId: any) => {
  const scoped = getScopedBoard(token, boardId);
  if (!scoped) return null;
  const location = resolveFileElementLocation({
    db, actorId: null, itemId,
    getAccess: (_actorId: any, requestedBoardId: any) => {
      const current = getScopedBoard(token, requestedBoardId);
      if (!current || current.board.trashed_at) return null;
      return { boardId: current.board.id, ownerId: current.link.ownerId, role: 'viewer', trashed: false, readOnly: true };
    }
  });
  if (!location || location.boardId !== boardId) return null;
  const itemData = location.containerId
    ? parseData(db.query('SELECT data FROM board_items_v2 WHERE board_id = ? AND id = ?').get(boardId, location.containerId)?.data).cards?.find((card: any) => card?.id === itemId)?.data
    : parseData(db.query('SELECT data FROM board_items_v2 WHERE board_id = ? AND id = ?').get(boardId, itemId)?.data);
  return typeof itemData?.attachmentId === 'string' ? { scoped, location, attachmentId: itemData.attachmentId } : null;
};

const publicFileAuthorize = (token: any, itemId: any, expectedBoardId: any, expectedAttachmentId: any, sessionHash: any) => (_actorId: any, boardId: any) => {
  if (!publicLinkSessionIsValid(token, sessionHash)) return null;
  const result = publicFileAccess(token, boardId, itemId);
  return result && result.attachmentId === expectedAttachmentId && boardId === expectedBoardId
    ? { boardId, ownerId: result.scoped.link.ownerId, role: 'viewer' } : null;
};

const ownerPreviewFileAccess = (userId: any, rootId: any, boardId: any, itemId: any, currentSession: any) => {
  if (!currentSession()) return null;
  const rootInfo = ownerPreviewRoot(userId, rootId);
  const scoped = getBoardFromRoot(rootInfo, boardId);
  if (!scoped) return null;
  const location = resolveFileElementLocation({
    db, actorId: userId, itemId,
    getAccess: (_actorId: any, requestedBoardId: any) => {
      if (!currentSession()) return null;
      const current = getBoardFromRoot(ownerPreviewRoot(userId, rootId), requestedBoardId);
      return current ? { boardId: current.board.id, ownerId: userId, role: 'owner', actorId: userId, trashed: false, readOnly: true } : null;
    }
  });
  if (!location || location.boardId !== boardId) return null;
  const itemData = location.containerId
    ? parseData(db.query('SELECT data FROM board_items_v2 WHERE board_id = ? AND id = ?').get(boardId, location.containerId)?.data).cards?.find((card: any) => card?.id === itemId)?.data
    : parseData(db.query('SELECT data FROM board_items_v2 WHERE board_id = ? AND id = ?').get(boardId, itemId)?.data);
  return typeof itemData?.attachmentId === 'string' ? { boardId, attachmentId: itemData.attachmentId } : null;
};

const resolveOwnerPreviewFileReference = (userId: any, rootId: any, itemId: any, currentSession: any) => {
  if (typeof currentSession !== 'function' || !currentSession() || !boardIdPattern.test(String(itemId || ''))) return null;
  const rows = db.query('SELECT DISTINCT board_id FROM attachment_refs WHERE item_id = ?').all(itemId);
  if (rows.length !== 1) return null;
  const boardId = rows[0].board_id;
  const current = ownerPreviewFileAccess(userId, rootId, boardId, itemId, currentSession);
  return current ? { boardId, attachmentId: current.attachmentId } : null;
};

const ownerPreviewFileAuthorize = (userId: any, rootId: any, itemId: any, expectedBoardId: any, expectedAttachmentId: any, currentSession: any) =>
  (_actorId: any, boardId: any) => {
    const current = ownerPreviewFileAccess(userId, rootId, boardId, itemId, currentSession);
    return current && current.attachmentId === expectedAttachmentId && boardId === expectedBoardId
      ? { boardId, ownerId: userId, role: 'owner', actorId: userId, trashed: false, readOnly: true } : null;
  };

export const getOwnerPublishPreviewFileForDownload = async (userId: any, rootId: any, itemId: any, currentSession: any) => {
  const reference = resolveOwnerPreviewFileReference(userId, rootId, itemId, currentSession);
  if (!reference) return null;
  return getAttachmentForDownload({
    db, actorId: userId, ...reference,
    reauthorize: ownerPreviewFileAuthorize(userId, rootId, itemId, reference.boardId, reference.attachmentId, currentSession)
  });
};

export const getOwnerPublishPreviewFilePreview = async (userId: any, rootId: any, itemId: any, currentSession: any) => {
  const reference = resolveOwnerPreviewFileReference(userId, rootId, itemId, currentSession);
  if (!reference) return null;
  return getAttachmentPreview({
    db, actorId: userId, ...reference,
    reauthorize: ownerPreviewFileAuthorize(userId, rootId, itemId, reference.boardId, reference.attachmentId, currentSession)
  });
};

export const getOwnerPublishPreviewPdf = async (userId: any, rootId: any, itemId: any, currentSession: any) => {
  const reference = resolveOwnerPreviewFileReference(userId, rootId, itemId, currentSession);
  if (!reference) return null;
  return getAttachmentPdfPreview({
    db, actorId: userId, ...reference,
    reauthorize: ownerPreviewFileAuthorize(userId, rootId, itemId, reference.boardId, reference.attachmentId, currentSession)
  });
};

const resolvePublicFileReference = (token: any, itemId: any) => {
  if (!boardIdPattern.test(String(itemId || ''))) return null;
  const rows = db.query('SELECT DISTINCT board_id FROM attachment_refs WHERE item_id = ?').all(itemId);
  if (rows.length !== 1) return null;
  const boardId = rows[0].board_id;
  const current = publicFileAccess(token, boardId, itemId);
  const attachmentId = current?.attachmentId;
  if (typeof attachmentId !== 'string') return null;
  return { boardId, attachmentId };
};

export const publicFileIsInScope = (token: any, itemId: any) => Boolean(resolvePublicFileReference(token, itemId));

export const getPublicFileForDownload = async (token: any, itemId: any, sessionHash: any = null) => {
  if (!publicLinkSessionIsValid(token, sessionHash)) return null;
  const reference = resolvePublicFileReference(token, itemId);
  if (!reference) return null;
  const { boardId, attachmentId } = reference;
  return getAttachmentForDownload({
    db, actorId: null, boardId, attachmentId,
    reauthorize: publicFileAuthorize(token, itemId, boardId, attachmentId, sessionHash)
  });
};

export const getPublicFilePreview = async (token: any, itemId: any, sessionHash: any = null) => {
  if (!publicLinkSessionIsValid(token, sessionHash)) return null;
  const reference = resolvePublicFileReference(token, itemId);
  if (!reference) return null;
  const { boardId, attachmentId } = reference;
  const reauthorize = publicFileAuthorize(token, itemId, boardId, attachmentId, sessionHash);
  const preview = await getAttachmentPreview({ db, actorId: null, boardId, attachmentId, reauthorize });
  return reauthorize(null, boardId) ? preview : null;
};

export const getPublicPdfPreview = async (token: any, itemId: any, sessionHash: any = null) => {
  if (!publicLinkSessionIsValid(token, sessionHash)) return null;
  const reference = resolvePublicFileReference(token, itemId);
  if (!reference) return null;
  const { boardId, attachmentId } = reference;
  return getAttachmentPdfPreview({
    db, actorId: null, boardId, attachmentId,
    reauthorize: publicFileAuthorize(token, itemId, boardId, attachmentId, sessionHash)
  });
};

export const publicTokenIsValid = (token: unknown): token is string => typeof token === 'string' && tokenPattern.test(token);

