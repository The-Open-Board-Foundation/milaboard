import { createId } from '../shared/id.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DEFAULT_SETTINGS, normalizeSettings } from '../shared/domain/settings.js';
import { validateBoardId, validateEmail, validateFirstName } from './validation.js';
import { config } from './config.js';
import { db } from './database/connection.js';
import {
  BOARD_OPERATION_PROTOCOL_HEADER,
  BOARD_OPERATION_PROTOCOL_MISMATCH,
  BOARD_OPERATION_PROTOCOL_VERSION
} from '../shared/config/boardProtocol.js';
import { readJson, safeDecodeURIComponent } from './http/request.js';
import { parseCookies } from './http/cookies.js';
import { json, jsonWithCookie } from './http/responses.js';
import { serveStatic } from './http/staticFiles.js';
import {
  clearSessionCookie,
  createSession,
  getCurrentSessionUser,
  getSessionHash,
  getSessionUser,
  purgeExpiredSessions
} from './auth/session.service.js';
import { buildAuthPayload } from './auth/auth-payload.js';
import { getBoardPayload } from './boards/board.service.js';
import { createCloneManifest } from './boards/board-clone.service.js';
import { getOwnerBoardTrash, getPersonalTrash, getSharedBoardTrash, getTrashItemPreview } from './boards/trash.service.js';
import { emptyTrash, getTrashPurgePlan } from './boards/trash-purge.service.js';
import { startTrashRetention } from './boards/trash-retention.js';
import { getBoardLinkMetadata, getLabelUsage, searchBoardLinkCandidates, searchBoardMatches, searchPeople, searchWorkspace } from './search/search.service.js';
import { getMentionCandidates } from './boards/mention-candidates.service.js';
import { createLabel, deleteLabel, listLabels, updateLabel } from './labels/label-catalog.service.js';
import { getSyncedNoteLocations } from './boards/synced-note-locations.service.js';
import {
  getBoardNotificationPreference, listBoardNotifications,
  markBoardNotificationsRead, setBoardNotificationPreference
} from './boards/board-notifications.js';
import { createQuickNote, deleteQuickNote, getQuickNote, listQuickNotes, updateQuickNote } from './quick-notes/quick-notes.service.js';
import {
  deleteProfilePhoto,
  getProfilePhoto,
  getProfilePhotoMetadata,
  putProfilePhoto,
  readProfilePhotoBody
} from './profile/profile-photo.service.js';
import { recordBoardView } from './search/search.repository.js';
import {
  deleteUnclaimedAttachment,
  attachmentDisposition,
  getAttachmentForDownload,
  getAttachmentPreview,
  queueOwnerAttachmentCleanup,
  removeOwnerAttachmentFiles,
  uploadAttachment
} from './files/attachment.service.js';
import { resolveFileElementLocation } from './files/file-location.service.js';
import { resolveDocumentElementLocation } from './boards/document-location.service.js';
import { applyBoardOperations, ensureOperationEpoch, transferQuickNoteToBoard } from './boards/operation.service.js';
import { getBoardAccess, getSharedBoardPayload, listSharedBoards, resolveBoardForUser, isShareable } from './boards/access.service.js';
import {
  getOwnerPublicLink, setOwnerPublicLink, setOwnerPublicLinkPassword, getPublicBoardPayload,
  getPublicFileForDownload, getPublicFilePreview, publicTokenIsValid,
  publicLinkCookieName, hashPublicLinkSessionToken, publicLinkPasswordStatus, publicLinkSessionIsValid, unlockPublicLink,
  publicBoardIsInScope, publicFileIsInScope,
  getOwnerPublishPreviewPayload, getOwnerPublishPreviewFileForDownload,
  getOwnerPublishPreviewFilePreview
} from './boards/public-links.service.js';
import { reserveEntityIds } from './boards/entity-ids.repository.js';
import {
  handleRealtimeOpen,
  handleRealtimeMessage,
  handleRealtimeClose,
  publishReferenceAccessChanges,
  revalidateConnections
} from './boards/realtime.js';
import {
  fetchLinkPreview,
  LinkPreviewError,
  releaseLinkPreviewRequest,
  reserveLinkPreviewRequest
} from './link-previews/link-preview.service.js';

const { port, frontendPort, host, isProduction, allowRegistration, publicOrigin } = config;
const MAX_REQUEST_BYTES = config.maxBoardRequestBytes;

if (isProduction && !publicOrigin) {
  throw new Error('MILABOARD_PUBLIC_ORIGIN is required in production.');
}
const parsedPublicOrigin = publicOrigin ? new URL(publicOrigin) : null;
if (parsedPublicOrigin && (parsedPublicOrigin.protocol !== 'https:' || parsedPublicOrigin.username || parsedPublicOrigin.password || parsedPublicOrigin.pathname !== '/' || parsedPublicOrigin.search || parsedPublicOrigin.hash)) {
  throw new Error('MILABOARD_PUBLIC_ORIGIN must be an HTTPS origin without a path or credentials.');
}
const configuredOrigin = parsedPublicOrigin?.origin || null;
const configuredHost = configuredOrigin ? new URL(configuredOrigin).host : null;
const mutatingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const developmentHosts = ['localhost', '127.0.0.1', '[::1]'];
const developmentPorts = new Set([String(port), String(frontendPort)]);
const developmentHostsAndPorts = new Set(developmentHosts.flatMap((name) =>
  [...developmentPorts].map((devPort) => `${name}:${devPort}`)));
const developmentOrigins = new Set([...developmentHostsAndPorts].map((value) => `http://${value}`));
const MAX_WEBSOCKET_MESSAGE_BYTES = 8 * 1024;
const WEBSOCKET_BACKPRESSURE_LIMIT = 2 * MAX_REQUEST_BYTES;
const WEBSOCKET_HEARTBEAT_SECONDS = 30;
const requestIsAllowed = (request, url) => {
  const requestHost = request.headers.get('host');
  if (isProduction && requestHost !== configuredHost) return false;
  if (!isProduction) {
    if (configuredHost) {
      if (requestHost !== configuredHost) return false;
    } else {
      try {
        const requestUrl = new URL(request.url);
        if (!developmentHosts.includes(requestUrl.hostname)
            || !developmentPorts.has(requestUrl.port || String(port))
            || !developmentHostsAndPorts.has(requestHost || '')) return false;
      } catch { return false; }
    }
  }
  if (!mutatingMethods.has(request.method) || !url.pathname.startsWith('/api/')) return true;
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  if (isProduction) {
    if (origin && origin !== configuredOrigin) return false;
  } else if (origin) {
    if (origin !== configuredOrigin && !developmentOrigins.has(origin) && origin !== `http://${requestHost}`) return false;
  }
  if (fetchSite && !['same-origin', 'none'].includes(fetchSite)) return false;
  return true;
};

const websocketOriginAllowed = (request) => {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  if (configuredOrigin) return origin === configuredOrigin;
  const requestHost = request.headers.get('host');
  const hostOrigin = `${isProduction ? 'https' : 'http'}://${requestHost}`;
  if (origin === hostOrigin) return true;
  if (isProduction) return false;
  return developmentOrigins.has(origin);
};

purgeExpiredSessions();
ensureOperationEpoch();
startTrashRetention();

const parseSettings = (value) => {
  try {
    return normalizeSettings(JSON.parse(value || '{}'));
  } catch {
    return normalizeSettings();
  }
};

// Per-IP sliding window for the credential endpoints, enough to blunt brute
// force on a self-hosted instance without adding a dependency.
const RATE_LIMIT_WINDOW_MS = 5 * 60_000;
const RATE_LIMIT_MAX_ATTEMPTS = 10;
const authAttempts = new Map();

const isRateLimited = (key) => {
  const now = Date.now();
  if (authAttempts.size > 1000) {
    for (const [key, hits] of authAttempts) {
      if (!hits.some((t) => now - t < RATE_LIMIT_WINDOW_MS)) authAttempts.delete(key);
    }
  }
  const hits = (authAttempts.get(key) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (authAttempts.size >= 10_000 && !authAttempts.has(key)) authAttempts.delete(authAttempts.keys().next().value);
  if (hits.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    authAttempts.set(key, hits);
    return true;
  }
  hits.push(now);
  authAttempts.set(key, hits);
  return false;
};

const clearRateLimit = (key) => authAttempts.delete(key);
const boundedString = (value, max = 128) => typeof value === 'string' && value.length <= max ? value : null;
const verifyPassword = async (userId, password) => {
  const account = db.query('SELECT password_hash FROM users WHERE id = ? LIMIT 1').get(userId);
  if (!account || typeof password !== 'string' || !await Bun.password.verify(password, account.password_hash)) return null;
  return account.password_hash;
};

// ---------------------------------------------------------------------------
// Board helpers
// ---------------------------------------------------------------------------

// Keep account and dependent data removal in one atomic transaction.
const deleteAccountData = db.transaction((userId, guard) => {
  if (guard && !guard()) return false;
  queueOwnerAttachmentCleanup(db, userId);
  db.query('DELETE FROM sessions WHERE user_id = ?').run(userId);
  db.query('DELETE FROM users WHERE id = ?').run(userId);
  return true;
});

const resolveWebsocketSubscription = (user, requestedBoardId, requestedNamespace, requestedId) => {
  if (!user || !requestedBoardId || validateBoardId(requestedBoardId)) return null;
  const access = getBoardAccess(user.user_id, requestedBoardId);
  if (!access) return null;

  const namespace = requestedNamespace || (access.role === 'owner' ? 'owner' : 'shared');
  if (!['owner', 'shared'].includes(namespace)) return null;
  if (namespace === 'owner' && access.role !== 'owner') return null;
  if (namespace === 'shared' && requestedId !== requestedBoardId) return null;
  if (namespace === 'owner' && requestedId) {
    const ownerAccess = resolveBoardForUser(user.user_id, requestedId);
    if (!ownerAccess || ownerAccess.role !== 'owner' || ownerAccess.boardId !== requestedBoardId) return null;
  }
  return {
    boardId: requestedBoardId,
    namespace,
    shared: namespace === 'shared',
    requestId: namespace === 'owner' ? (requestedId || requestedBoardId) : requestedBoardId,
    ownerId: access.ownerId,
    role: access.role
  };
};

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

Bun.serve({
  port,
  hostname: host,
  maxRequestBodySize: Math.max(MAX_REQUEST_BYTES, config.maxFileBytes),
  async fetch(request, server) {
    const url = new URL(request.url);

    if (!requestIsAllowed(request, url)) return json({ error: 'Origin is not allowed.' }, 403);

    if (url.pathname === '/api/boards/subscribe' && request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      if (!websocketOriginAllowed(request)) return json({ error: 'Origin is not allowed.' }, 403);
      const user = getSessionUser(request);
      const sessionHash = getSessionHash(request);
      const subscription = resolveWebsocketSubscription(
        user,
        url.searchParams.get('board'),
        url.searchParams.get('namespace'),
        url.searchParams.get('requestId')
      );
      if (!user || !sessionHash || !subscription) return json({ error: 'Unauthorized' }, 401);
      const socketData = { userId: user.user_id, sessionHash, ...subscription };
      if ((/** @type {any} */ (server)).upgrade(request, { data: socketData })) return undefined;
      return json({ error: 'WebSocket upgrade failed.' }, 426);
    }

    // ── Health ──────────────────────────────────────────────────────────────
    if (url.pathname === '/api/health') {
      return json({
        ok: true,
        app: 'milaboard',
        mode: isProduction ? 'production' : 'development'
      });
    }

    if (url.pathname === '/api/search' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const labelScoped = url.searchParams.has('labelId');
      if (labelScoped && !getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      try {
        const result = searchWorkspace(user.user_id, {
          q: url.searchParams.get('q') ?? '',
          sort: url.searchParams.get('sort') ?? 'viewed',
          limit: url.searchParams.get('limit') ?? undefined,
          cursor: url.searchParams.get('cursor') ?? undefined,
          sharedWith: url.searchParams.get('sharedWith') ?? undefined,
          currentBoardId: url.searchParams.get('currentBoardId') ?? undefined,
          labelId: url.searchParams.get('labelId') ?? undefined
        });
        if (labelScoped && !getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        return json(result, 200, labelScoped ? { 'Cache-Control': 'no-store' } : undefined);
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status, labelScoped ? { 'Cache-Control': 'no-store' } : undefined);
        throw error;
      }
    }

    if (url.pathname === '/api/board-link-candidates' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      try {
        return json(searchBoardLinkCandidates(user.user_id, {
          q: url.searchParams.get('q') ?? '',
          limit: url.searchParams.get('limit') ?? undefined,
          cursor: url.searchParams.get('cursor') ?? undefined
        }));
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    if (url.pathname === '/api/board-link-metadata' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      try {
        const values = url.searchParams.getAll('ids');
        if (values.length !== 1 || !values[0]) return json({ error: 'Board ids are invalid.' }, 400);
        return json(getBoardLinkMetadata(user.user_id, values[0].split(',')));
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    if (url.pathname === '/api/search/matches' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const labelScoped = url.searchParams.has('labelId');
      if (labelScoped && !getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      try {
        const result = searchBoardMatches(user.user_id, {
          boardId: url.searchParams.get('boardId'),
          q: url.searchParams.get('q') ?? '',
          limit: url.searchParams.get('limit') ?? undefined,
          cursor: url.searchParams.get('cursor') ?? undefined,
          sharedWith: url.searchParams.get('sharedWith') ?? undefined,
          labelId: url.searchParams.get('labelId') ?? undefined
        });
        if (labelScoped && !getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        return json(result, 200, labelScoped ? { 'Cache-Control': 'no-store' } : undefined);
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status, labelScoped ? { 'Cache-Control': 'no-store' } : undefined);
        throw error;
      }
    }

    if (url.pathname === '/api/search/people' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      try {
        return json(searchPeople(user.user_id, { q: url.searchParams.get('q') ?? '' }));
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    if (url.pathname === '/api/notifications' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const rawOffset = url.searchParams.get('offset');
      const offset = rawOffset === null ? 0 : Number(rawOffset);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) {
        return json({ error: 'Notification offset is invalid.' }, 400);
      }
      return json(listBoardNotifications(user.user_id, offset));
    }

    if (url.pathname === '/api/notifications/read' && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const items = parsed.body?.items;
      if (!Array.isArray(items) || items.length > 100
          || items.some(item => !item || typeof item !== 'object' || Array.isArray(item)
            || Object.keys(item).some(key => !['id', 'version'].includes(key))
            || typeof item.id !== 'string' || item.id.length < 1 || item.id.length > 128
            || !Number.isSafeInteger(item.version) || item.version < 1)) {
        return json({ error: 'Notification read items are invalid.' }, 400);
      }
      return json(markBoardNotificationsRead(user.user_id, items));
    }

    if (url.pathname === '/api/account/profile-photo/meta' || url.pathname === '/api/account/profile-photo') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const isMetadata = url.pathname.endsWith('/meta');
      if (isMetadata && request.method === 'GET') return json(getProfilePhotoMetadata(user.user_id));
      if (!isMetadata && request.method === 'GET') {
        try {
          const photo = getProfilePhoto(user.user_id);
          return new Response(photo.bytes, {
            status: 200,
            headers: {
              'Content-Type': photo.contentType,
              'Content-Length': String(photo.bytes.byteLength),
              'Cache-Control': 'private, no-store',
              'X-Content-Type-Options': 'nosniff'
            }
          });
        } catch (error) {
          if (error?.status) return json({ error: error.message }, error.status);
          throw error;
        }
      }
      if (isMetadata || !['PUT', 'DELETE'].includes(request.method)) return json({ error: 'Method not allowed' }, 405);
      const rawRevision = request.headers.get('x-profile-photo-revision');
      if (rawRevision === null || !/^(?:0|[1-9]\d*)$/.test(rawRevision)) return json({ error: 'Profile photo revision is invalid.' }, 400);
      const expectedRevision = Number(rawRevision);
      if (!Number.isSafeInteger(expectedRevision)) return json({ error: 'Profile photo revision is invalid.' }, 400);
      const reauthorize = () => Boolean(getCurrentSessionUser(request, user.user_id));
      try {
        if (request.method === 'PUT') {
          const body = await readProfilePhotoBody(request, user.user_id);
          if (!reauthorize()) return json({ error: 'Unauthorized' }, 401);
          return json(putProfilePhoto(user.user_id, expectedRevision, body, reauthorize));
        }
        return json(deleteProfilePhoto(user.user_id, expectedRevision, reauthorize));
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    if (url.pathname === '/api/account/quick-notes' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const rawLimit = url.searchParams.get('limit');
      const limit = rawLimit === null ? 50 : Number(rawLimit);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) return json({ error: 'Quick Notes limit is invalid.' }, 400);
      try {
        return json(listQuickNotes(user.user_id, { cursor: url.searchParams.get('cursor'), limit }));
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    if (url.pathname === '/api/account/quick-notes' && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const parsed = await readJson(request, MAX_REQUEST_BYTES);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const body = parsed.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)
          || Object.keys(body).some(key => !['createKey', 'contentType', 'content'].includes(key))) return json({ error: 'Quick Note request is invalid.' }, 400);
      try { return json(createQuickNote(user.user_id, body), 201); }
      catch (error) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    const quickNoteMatch = url.pathname.match(/^\/api\/account\/quick-notes\/([^/]+)(?:\/(transfer))?$/);
    if (quickNoteMatch) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const noteId = safeDecodeURIComponent(quickNoteMatch[1]);
      if (!noteId || noteId.length > 128) return json({ error: 'Invalid Quick Note id.' }, 400);
      const transferAction = quickNoteMatch[2] === 'transfer';
      if ((transferAction && request.method !== 'POST')
          || (!transferAction && !['GET', 'PUT', 'DELETE'].includes(request.method))) return json({ error: 'Method not allowed' }, 405);
      if (transferAction && request.headers.get(BOARD_OPERATION_PROTOCOL_HEADER) !== String(BOARD_OPERATION_PROTOCOL_VERSION)) {
        return json({
          code: BOARD_OPERATION_PROTOCOL_MISMATCH,
          error: 'This app version cannot save to this server. Reload the app. Your unsaved work is kept for recovery.',
          boardOperationProtocol: BOARD_OPERATION_PROTOCOL_VERSION
        }, 426);
      }
      try {
        if (request.method === 'GET' && !transferAction) return json({ item: getQuickNote(user.user_id, noteId) });
        const parsed = await readJson(request, MAX_REQUEST_BYTES);
        if (parsed.error) return json({ error: parsed.error }, parsed.status);
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        if (request.method === 'PUT' && !transferAction) {
          const body = parsed.body;
          if (!body || typeof body !== 'object' || Array.isArray(body)
              || Object.keys(body).some(key => !['expectedRevision', 'content'].includes(key))) return json({ error: 'Quick Note request is invalid.' }, 400);
          return json(updateQuickNote(user.user_id, noteId, body.expectedRevision, body.content));
        }
        if (request.method === 'DELETE' && !transferAction) {
          const body = parsed.body;
          if (!body || typeof body !== 'object' || Array.isArray(body)
              || Object.keys(body).some(key => key !== 'expectedRevision')) return json({ error: 'Quick Note request is invalid.' }, 400);
          return json(deleteQuickNote(user.user_id, noteId, body.expectedRevision));
        }
        if (request.method === 'POST' && transferAction) {
          if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
          return json(transferQuickNoteToBoard(user.user_id, noteId, parsed.body));
        }
        return json({ error: 'Method not allowed' }, 405);
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    const mentionCandidatesMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/mention-candidates$/);
    if (mentionCandidatesMatch && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const boardId = safeDecodeURIComponent(mentionCandidatesMatch[1]);
      if (boardId === null) return json({ error: 'Invalid board id encoding.' }, 400);
      const boardIdError = validateBoardId(boardId);
      if (boardIdError) return json({ error: boardIdError }, 400);
      try {
        return json(getMentionCandidates(user.user_id, boardId, url.searchParams.get('q') ?? ''));
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    if (url.pathname === '/api/config') {
      return json({
        appName: 'Milaboard',
        selfHosted: true,
        allowRegistration,
        boardOperationProtocol: BOARD_OPERATION_PROTOCOL_VERSION
      });
    }

    if (url.pathname === '/api/link-preview') {
      if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
      if (url.search) return json({ error: 'Link preview query parameters are not supported.' }, 400);
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const parsed = await readJson(request, 8 * 1024);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const body = parsed.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)
          || Object.keys(body).length !== 1
          || typeof body.url !== 'string' || body.url.length < 1 || body.url.length > 4096) {
        return json({ error: 'A link URL is required.' }, 400);
      }
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      if (!reserveLinkPreviewRequest(user.user_id)) {
        return json({ error: 'Too many link previews. Try again shortly.' }, 429);
      }
      try {
        const preview = await fetchLinkPreview(body.url);
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        return json(preview);
      } catch (error) {
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        if (error instanceof LinkPreviewError) return json({ error: error.message }, error.status);
        console.error('Link preview request failed.');
        return json({ error: 'This link preview could not be loaded.' }, 422);
      } finally {
        releaseLinkPreviewRequest(user.user_id);
      }
    }

    // ── Auth routes ─────────────────────────────────────────────────────────

    // GET /api/auth/me
    if (url.pathname === '/api/auth/me' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      return json(buildAuthPayload(user));
    }

    if (url.pathname === '/api/labels' && (request.method === 'GET' || request.method === 'POST')) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (request.method === 'GET') {
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        let boardId;
        if (url.searchParams.has('boardId')) {
          const access = resolveBoardForUser(user.user_id, url.searchParams.get('boardId'));
          if (!access || access.trashed) return json({ error: 'Board was not found.' }, 404);
          boardId = access.boardId;
        }
        return json({ labels: listLabels(user.user_id, { boardId }) }, 200, { 'Cache-Control': 'no-store' });
      }
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      try {
        const result = createLabel(user.user_id, parsed.body, () => getCurrentSessionUser(request, user.user_id));
        return json(result, 201, { 'Cache-Control': 'no-store' });
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    const labelUsageMatch = url.pathname.match(/^\/api\/labels\/([^/]+)\/usage$/);
    if (labelUsageMatch && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const labelId = safeDecodeURIComponent(labelUsageMatch[1]);
      if (labelId === null) return json({ error: 'Label ID encoding is invalid.' }, 400);
      try {
        const result = getLabelUsage(user.user_id, labelId);
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401, { 'Cache-Control': 'no-store' });
        return json(result, 200, { 'Cache-Control': 'no-store' });
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status, { 'Cache-Control': 'no-store' });
        throw error;
      }
    }

    const labelMatch = url.pathname.match(/^\/api\/labels\/([^/]+)$/);
    if (labelMatch && (request.method === 'PATCH' || request.method === 'DELETE')) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const labelId = safeDecodeURIComponent(labelMatch[1]);
      if (labelId === null) return json({ error: 'Label ID encoding is invalid.' }, 400);
      try {
        if (request.method === 'DELETE') {
          return json(deleteLabel(user.user_id, labelId, () => getCurrentSessionUser(request, user.user_id)), 200,
            { 'Cache-Control': 'no-store' });
        }
        const parsed = await readJson(request);
        if (parsed.error) return json({ error: parsed.error }, parsed.status);
        return json(updateLabel(user.user_id, labelId, parsed.body, () => getCurrentSessionUser(request, user.user_id)), 200,
          { 'Cache-Control': 'no-store' });
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    // PUT /api/account/settings: the sole persistence endpoint for all UI preferences.
    if (url.pathname === '/api/account/settings' && request.method === 'PUT') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const settings = parsed.body?.settings;
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
        return json({ error: 'Settings must be an object.' }, 400);
      }
      const encoded = JSON.stringify(settings);
      if (Buffer.byteLength(encoded, 'utf8') > 32_000) {
        return json({ error: 'Settings are too large.' }, 413);
      }
      const normalized = parseSettings(encoded);
      const saved = db.transaction(() => {
        if (!getCurrentSessionUser(request, user.user_id)) return false;
        db.query('UPDATE users SET settings_json = ? WHERE id = ?').run(JSON.stringify(normalized), user.user_id);
        return true;
      }).immediate();
      if (!saved) return json({ error: 'Unauthorized' }, 401);
      return json({ ok: true, settings: normalized });
    }

    // PUT /api/account/profile: canonical storage for identity fields.
    if (url.pathname === '/api/account/profile' && request.method === 'PUT') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const currentUser = getCurrentSessionUser(request, user.user_id);
      if (!currentUser) return json({ error: 'Unauthorized' }, 401);
      const firstNameValue = parsed.body?.firstName ?? currentUser.first_name;
      const lastNameValue = parsed.body?.lastName ?? currentUser.last_name ?? '';
      const emailValue = parsed.body?.email ?? currentUser.email;
      if (boundedString(firstNameValue, 50) === null || boundedString(lastNameValue, 50) === null || boundedString(emailValue, 254) === null) return json({ error: 'Invalid profile fields.' }, 400);
      const firstName = firstNameValue.trim();
      const lastName = lastNameValue.trim();
      const email = emailValue.trim().toLowerCase();
      const firstNameError = validateFirstName(firstName);
      if (firstNameError) return json({ error: firstNameError }, 400);
      if (lastName.length > 50) return json({ error: 'Last name must be 50 characters or fewer.' }, 400);
      const emailError = validateEmail(email);
      if (emailError) return json({ error: emailError }, 400);
      let verifiedPasswordHash = null;
      if (email !== String(currentUser.email).trim().toLowerCase()) {
        const currentPassword = parsed.body?.currentPassword;
        const rateLimitKey = `change-email:${user.user_id}`;
        if (isRateLimited(rateLimitKey)) return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
        if (!boundedString(currentPassword) || !currentPassword || !(verifiedPasswordHash = await verifyPassword(user.user_id, currentPassword))) return json({ error: 'Current password is incorrect.' }, 401);
      }
      let saveError = null;
      const saved = db.transaction(() => {
        if (!getCurrentSessionUser(request, user.user_id)) { saveError = 'unauthorized'; return false; }
        const current = db.query('SELECT email, password_hash FROM users WHERE id = ?').get(user.user_id);
        if (!current || String(current.email).trim().toLowerCase() !== String(currentUser.email).trim().toLowerCase()
            || (verifiedPasswordHash && current.password_hash !== verifiedPasswordHash)) {
          saveError = 'unauthorized';
          return false;
        }
        const existing = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE AND id != ? LIMIT 1').get(email, user.user_id);
        if (existing) { saveError = 'email-exists'; return false; }
        const emailChanged = email !== String(current.email).trim().toLowerCase();
        db.query('UPDATE users SET first_name = ?, last_name = ?, email = ? WHERE id = ?')
          .run(firstName, lastName || null, email, user.user_id);
        if (emailChanged) db.query('UPDATE board_invites SET revoked_at = CURRENT_TIMESTAMP WHERE invited_user_id = ? AND accepted_at IS NULL AND revoked_at IS NULL').run(user.user_id);
        return true;
      }).immediate();
      if (!saved) return saveError === 'email-exists'
        ? json({ error: 'An account with this email already exists.' }, 409)
        : json({ error: 'Unauthorized' }, 401);
      revalidateConnections();
      return json({ ok: true, username: firstName, firstName, lastName, email });
    }

    // PUT /api/account/password: change the password after verifying the
    // current one. Hashing happens only after all inexpensive validation.
    if (url.pathname === '/api/account/password' && request.method === 'PUT') {
      const sessionUser = getSessionUser(request);
      if (!sessionUser) return json({ error: 'Unauthorized' }, 401);

      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!getCurrentSessionUser(request, sessionUser.user_id)) return json({ error: 'Unauthorized' }, 401);
      const currentPassword = boundedString(parsed.body?.currentPassword) || '';
      const newPassword = boundedString(parsed.body?.newPassword) || '';
      if (!currentPassword) return json({ error: 'Current password is required.' }, 400);
      if (currentPassword.length > 128) return json({ error: 'Current password is invalid.' }, 400);
      if (newPassword.length < 12) return json({ error: 'New password must be at least 12 characters.' }, 400);
      if (newPassword.length > 128) return json({ error: 'New password must be 128 characters or fewer.' }, 400);
      if (currentPassword === newPassword) return json({ error: 'New password must be different from your current password.' }, 400);

      const rateLimitKey = `change-password:${sessionUser.user_id}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }
      const account = db.query('SELECT password_hash FROM users WHERE id = ? LIMIT 1').get(sessionUser.user_id);
      if (!account) return json({ error: 'Unauthorized' }, 401);
      const valid = await Bun.password.verify(currentPassword, account.password_hash);
      if (!valid) return json({ error: 'Current password is incorrect.' }, 401);

      const passwordHash = await Bun.password.hash(newPassword, { algorithm: 'argon2id' });
      const currentSessionHash = getSessionHash(request);
      const outcome = db.transaction(() => {
        if (!getCurrentSessionUser(request, sessionUser.user_id)) return 'unauthorized';
        const current = db.query('SELECT password_hash FROM users WHERE id = ?').get(sessionUser.user_id);
        if (!current) return 'unauthorized';
        if (current.password_hash !== account.password_hash) return 'credential-changed';
        const updated = db.query('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?')
          .run(passwordHash, sessionUser.user_id, account.password_hash);
        if (updated.changes !== 1) return 'credential-changed';
        db.query('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(sessionUser.user_id, currentSessionHash);
        return 'ok';
      }).immediate();
      if (outcome === 'unauthorized') return json({ error: 'Unauthorized' }, 401);
      if (outcome !== 'ok') return json({ error: 'Current password is incorrect.' }, 401);
      revalidateConnections();
      clearRateLimit(rateLimitKey);
      return json({ ok: true });
    }

    // POST /api/auth/verify-password
    if (url.pathname === '/api/auth/verify-password' && request.method === 'POST') {
      const sessionUser = getSessionUser(request);
      if (!sessionUser) return json({ error: 'Unauthorized' }, 401);

      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!getCurrentSessionUser(request, sessionUser.user_id)) return json({ error: 'Unauthorized' }, 401);
      const body = parsed.body;
      const password = boundedString(body?.password) || '';
      if (!password) {
        return json({ error: 'Password is required.' }, 400);
      }
      const rateLimitKey = `verify:${sessionUser.user_id}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }

      const user = db
        .query('SELECT password_hash FROM users WHERE id = ? LIMIT 1')
        .get(sessionUser.user_id);
      if (!user) return json({ error: 'Unauthorized' }, 401);

      const valid = await Bun.password.verify(password, user.password_hash);
      if (!valid) {
        return json({ error: 'Incorrect password.' }, 401);
      }

      if (!getCurrentSessionUser(request, sessionUser.user_id)) return json({ error: 'Unauthorized' }, 401);
      const current = db.query('SELECT password_hash FROM users WHERE id = ?').get(sessionUser.user_id);
      if (!current || current.password_hash !== user.password_hash) return json({ error: 'Incorrect password.' }, 401);

      return json({ ok: true });
    }

    // DELETE /api/account: permanently remove the authenticated account and
    // all data it owns. The user must repeat the account's exact email address.
    if (url.pathname === '/api/account' && request.method === 'DELETE') {
      const sessionUser = getSessionUser(request);
      if (!sessionUser) return json({ error: 'Unauthorized' }, 401);

      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!getCurrentSessionUser(request, sessionUser.user_id)) return json({ error: 'Unauthorized' }, 401);
      const email = boundedString(parsed.body?.email, 254)?.trim().toLowerCase() || '';
      const currentPassword = boundedString(parsed.body?.currentPassword) || '';
      if (!email) return json({ error: 'Email is required.' }, 400);

      const rateLimitKey = `delete-account:${sessionUser.user_id}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }

      if (email !== String(sessionUser.email).trim().toLowerCase()) {
        return json({ error: 'Email does not match this account.' }, 400);
      }
      const verifiedPasswordHash = currentPassword && await verifyPassword(sessionUser.user_id, currentPassword);
      if (!verifiedPasswordHash) return json({ error: 'Current password is incorrect.' }, 401);

      const deleted = deleteAccountData.immediate(sessionUser.user_id, () => {
        const currentSession = getCurrentSessionUser(request, sessionUser.user_id);
        const current = db.query('SELECT email, password_hash FROM users WHERE id = ?').get(sessionUser.user_id);
        return Boolean(currentSession && current
          && String(current.email).trim().toLowerCase() === String(sessionUser.email).trim().toLowerCase()
          && String(current.email).trim().toLowerCase() === email
          && current.password_hash === verifiedPasswordHash);
      });
      if (!deleted) return json({ error: 'Unauthorized' }, 401);
      await removeOwnerAttachmentFiles(sessionUser.user_id).catch(() => {});
      clearRateLimit(rateLimitKey);
      revalidateConnections();
      return jsonWithCookie({ ok: true }, clearSessionCookie());
    }

    // POST /api/auth/register
    if (url.pathname === '/api/auth/register' && request.method === 'POST') {
      if (!allowRegistration) return json({ error: 'Registration is disabled.' }, 403);
      const rateLimitKey = `register:${server.requestIP(request)?.address || 'unknown'}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const body = parsed.body;
      const email = boundedString(body?.email, 254)?.trim().toLowerCase() || '';
      const firstName = boundedString(body?.firstName, 50)?.trim() || '';
      const lastName = boundedString(body?.lastName, 50)?.trim() || '';
      const password = boundedString(body?.password) || '';

      const emailError = validateEmail(email);
      if (emailError) return json({ error: emailError }, 400);
      const firstNameError = validateFirstName(firstName);
      if (firstNameError) return json({ error: firstNameError }, 400);
      if (lastName.length > 50) return json({ error: 'Last name must be 50 characters or fewer.' }, 400);
      if (!password) return json({ error: 'Password is required.' }, 400);
      if (password.length < 12) {
        return json({ error: 'Password must be at least 12 characters.' }, 400);
      }

      const existing = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
      if (existing) {
        return json({ error: 'An account with this email already exists.' }, 409);
      }

      const hash = await Bun.password.hash(password, { algorithm: 'argon2id' });
      const userId = randomUUID();
      const homeBoardId = randomUUID();
      const registration = db.transaction(() => {
        const duplicate = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
        if (duplicate) return null;
        db.query('INSERT INTO users (id, email, first_name, last_name, password_hash) VALUES (?, ?, ?, ?, ?)').run(userId, email, firstName, lastName || null, hash);
        reserveEntityIds(db, userId, [{ id: homeBoardId, kind: 'board' }]);
        db.query("INSERT INTO boards_v2 (id, owner_user_id, kind, title) VALUES (?, ?, 'home', 'Home')")
          .run(homeBoardId, userId);
        return createSession(userId);
      }).immediate();
      if (!registration) return json({ error: 'An account with this email already exists.' }, 409);
      return jsonWithCookie({ ok: true, ...buildAuthPayload({
        id: userId,
        email,
        first_name: firstName,
        last_name: lastName,
        settings: DEFAULT_SETTINGS,
        home_board_id: homeBoardId
      }) }, registration.cookie, 201);
    }

    // POST /api/auth/login
    if (url.pathname === '/api/auth/login' && request.method === 'POST') {
      const rateLimitKey = `login:${server.requestIP(request)?.address || 'unknown'}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const body = parsed.body;
      const email = boundedString(body?.email, 254)?.trim().toLowerCase() || '';
      const password = boundedString(body?.password) || '';

      const emailError = validateEmail(email);
      if (emailError) return json({ error: emailError }, 400);
      if (!password) return json({ error: 'Password is required.' }, 400);

      const user = db
        .query(`SELECT users.id, users.email, users.first_name, users.last_name, users.password_hash,
          (SELECT id FROM boards_v2 h WHERE h.owner_user_id = users.id AND h.kind = 'home') AS home_board_id,
          users.settings_json FROM users WHERE email = ? COLLATE NOCASE
          AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = users.id) LIMIT 1`)
        .get(email);

      if (!user) {
        return json({ error: 'Invalid email or password.' }, 401);
      }

      const valid = await Bun.password.verify(password, user.password_hash);
      if (!valid) {
        return json({ error: 'Invalid email or password.' }, 401);
      }

      const login = db.transaction(() => {
        const current = db.query(`SELECT users.id, users.email, users.first_name, users.last_name, users.password_hash,
            (SELECT id FROM boards_v2 h WHERE h.owner_user_id = users.id AND h.kind = 'home') AS home_board_id,
            users.settings_json FROM users WHERE id = ? AND password_hash = ? AND email = ? COLLATE NOCASE
            AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = users.id)
          LIMIT 1`).get(user.id, user.password_hash, email);
        if (!current) return null;
        return { user: current, ...createSession(current.id) };
      }).immediate();
      if (!login) return json({ error: 'Invalid email or password.' }, 401);
      return jsonWithCookie({ ok: true, ...buildAuthPayload(login.user) }, login.cookie);
    }

    // POST /api/auth/logout
    if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
      const sessionHash = getSessionHash(request);
      if (sessionHash) {
        db.query('DELETE FROM sessions WHERE id = ?').run(sessionHash);
        revalidateConnections();
      }
      return jsonWithCookie({ ok: true }, clearSessionCookie());
    }

    // ── Board routes (auth-protected) ────────────────────────────────────────

    if (url.pathname === '/api/attachments/config' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      return json({ maxFileBytes: config.maxFileBytes });
    }

    const fileElementRoute = url.pathname.match(/^\/api\/elements\/([^/]+)$/);
    if (fileElementRoute) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
      const itemId = safeDecodeURIComponent(fileElementRoute[1]);
      if (itemId === null || !/^[0-9A-Za-z_-]{1,128}$/.test(itemId)) {
        return json({ error: 'Element was not found.' }, 404);
      }
      const location = db.transaction(() => {
        const context = { db, actorId: user.user_id, itemId, getAccess: getBoardAccess };
        const fileLocation = resolveFileElementLocation(context);
        if (fileLocation) return { ...fileLocation, itemType: 'file' };
        return resolveDocumentElementLocation(context);
      })();
      return location ? json(location) : json({ error: 'Element was not found.' }, 404);
    }

    const attachmentRoute = url.pathname.match(/^\/api\/(boards|shared-boards)\/([^/]+)\/attachments(?:\/([^/]+)(\/preview)?)?$/);
    if (attachmentRoute) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const namespace = attachmentRoute[1] === 'shared-boards' ? 'shared' : 'owner';
      const decodedBoardId = safeDecodeURIComponent(attachmentRoute[2]);
      const hasAttachmentSegment = attachmentRoute[3] !== undefined;
      const decodedAttachmentId = hasAttachmentSegment ? safeDecodeURIComponent(attachmentRoute[3]) : null;
      if (decodedBoardId === null || validateBoardId(decodedBoardId)) return json({ error: 'Board was not found.' }, 404);
      if (hasAttachmentSegment && (decodedAttachmentId === null || !/^att_[0-9A-Za-z_-]{16,128}$/.test(decodedAttachmentId))) {
        return json({ error: 'File was not found.' }, 404);
      }
      const isPreview = attachmentRoute[4] === '/preview';
      const authorize = (actorId, boardId = decodedBoardId, writable = false) => {
        if (!getCurrentSessionUser(request, actorId)) return null;
        const access = namespace === 'owner'
          ? resolveBoardForUser(actorId, boardId)
          : getBoardAccess(actorId, boardId);
        if (!access || access.boardId !== boardId
            || (namespace === 'owner' && access.role !== 'owner')) return null;
        if (writable && (access.trashed || access.readOnly || !['owner', 'editor'].includes(access.role))) return null;
        return { ...access, actorId };
      };

      if (request.method === 'POST' && !hasAttachmentSegment) {
        const access = authorize(user.user_id, decodedBoardId, true);
        if (!access) return json({ error: 'You cannot upload files to this board.' }, 403);
        let filename;
        try { filename = decodeURIComponent(request.headers.get('x-file-name') || ''); }
        catch { return json({ error: 'The file name is invalid.' }, 400); }
        try {
          const result = await uploadAttachment({ db, actorId: user.user_id, boardId: decodedBoardId,
            uploadKey: request.headers.get('x-upload-id'), filename, request,
            reauthorize: (actorId, boardId) => authorize(actorId, boardId, true) });
          return json(result, result.created ? 201 : 200);
        } catch (error) {
          if (error?.status) return json({ error: error.message }, error.status);
          throw error;
        }
      }

      if (request.method === 'DELETE' && decodedAttachmentId !== null && !isPreview) {
        try {
          const result = await deleteUnclaimedAttachment({ db, actorId: user.user_id, attachmentId: decodedAttachmentId,
            reauthorize: actorId => authorize(actorId, decodedBoardId, true) });
          return json(result);
        } catch (error) {
          if (error?.status) return json({ error: error.message }, error.status);
          throw error;
        }
      }

      if ((request.method === 'GET' || request.method === 'HEAD') && decodedAttachmentId !== null) {
        const reauthorize = (actorId, boardId) => authorize(actorId, boardId, false);
        try {
          if (isPreview) {
            if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
            const text = await getAttachmentPreview({ db, actorId: user.user_id, boardId: decodedBoardId,
              attachmentId: decodedAttachmentId, reauthorize });
            return json(text);
          }
          const { attachment, file } = await getAttachmentForDownload({ db, actorId: user.user_id,
            boardId: decodedBoardId, attachmentId: decodedAttachmentId, reauthorize });
          const headers = {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(attachment.size),
            'Content-Disposition': attachmentDisposition(attachment.name),
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'private, no-store'
          };
          return new Response(request.method === 'HEAD' ? null : file, { status: 200, headers });
        } catch (error) {
          if (error?.status) return json({ error: error.message }, error.status);
          throw error;
        }
      }
      return json({ error: 'Method not allowed.' }, 405);
    }

    if (url.pathname === '/api/shared-boards' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      return json({ boards: listSharedBoards(user.user_id) });
    }

    const publishPreviewMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/publish-preview(?:\/boards\/([^/]+)|\/files\/([^/]+)(\/preview)?)?$/);
    if (publishPreviewMatch) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401, { 'Referrer-Policy': 'no-referrer' });
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { 'Referrer-Policy': 'no-referrer' });
      const rootId = safeDecodeURIComponent(publishPreviewMatch[1]);
      const boardId = publishPreviewMatch[2] ? safeDecodeURIComponent(publishPreviewMatch[2]) : undefined;
      const itemId = publishPreviewMatch[3] ? safeDecodeURIComponent(publishPreviewMatch[3]) : undefined;
      if (!rootId || validateBoardId(rootId) || (publishPreviewMatch[2] && (!boardId || validateBoardId(boardId)))
          || (publishPreviewMatch[3] && (!itemId || !/^[0-9A-Za-z_-]{1,128}$/.test(itemId)))) {
        return json({ error: 'Board or file was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      }
      const currentSession = () => Boolean(getCurrentSessionUser(request, user.user_id));
      try {
        if (itemId) {
          if (publishPreviewMatch[4] === '/preview') {
            const preview = await getOwnerPublishPreviewFilePreview(user.user_id, rootId, itemId, currentSession);
            return preview ? json(preview, 200, { 'Referrer-Policy': 'no-referrer' })
              : json({ error: 'File was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
          }
          const result = await getOwnerPublishPreviewFileForDownload(user.user_id, rootId, itemId, currentSession);
          if (!result) return json({ error: 'File was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
          return new Response(result.file, { status: 200, headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(result.attachment.size),
            'Content-Disposition': attachmentDisposition(result.attachment.name),
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
            'Referrer-Policy': 'no-referrer',
            'Cache-Control': 'no-store'
          } });
        }
        const payload = getOwnerPublishPreviewPayload(user.user_id, rootId, boardId);
        return payload ? json(payload, 200, { 'Referrer-Policy': 'no-referrer' })
          : json({ error: 'Board was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      } catch (error) {
        if (error?.status === 404 || error?.status === 401) return json({ error: error.message }, error.status, { 'Referrer-Policy': 'no-referrer' });
        throw error;
      }
    }

    const publicUnlockMatch = url.pathname.match(/^\/api\/public\/([^/]+)\/unlock$/);
    if (publicUnlockMatch) {
      if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, { 'Referrer-Policy': 'no-referrer' });
      const token = safeDecodeURIComponent(publicUnlockMatch[1]);
      if (!publicTokenIsValid(token)) return json({ error: 'Link was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      const ip = server.requestIP(request)?.address || 'unknown';
      const limitedByIp = isRateLimited(`public-link-unlock-ip:${ip}`);
      const limitedByPair = isRateLimited(`public-link-unlock-link:${ip}:${token}`);
      if (limitedByIp || limitedByPair) return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429, { 'Referrer-Policy': 'no-referrer' });
      const parsed = await readJson(request, 1024);
      if (parsed.error) return json({ error: parsed.error }, parsed.status, { 'Referrer-Policy': 'no-referrer' });
      if (!parsed.body || Array.isArray(parsed.body) || Object.keys(parsed.body).length !== 1
          || !Object.hasOwn(parsed.body, 'password') || typeof parsed.body.password !== 'string'
          || parsed.body.password.length < 1 || parsed.body.password.length > 128) {
        return json({ error: 'A password from 1 to 128 characters is required.' }, 400, { 'Referrer-Policy': 'no-referrer' });
      }
      const unlocked = await unlockPublicLink(token, parsed.body.password);
      if (unlocked.status === 'invalid') return json({ error: 'Link was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      if (unlocked.status === 'unprotected') return json({ error: 'This link does not require a password.' }, 409, { 'Referrer-Policy': 'no-referrer' });
      if (unlocked.status !== 'ok') return json({ error: 'Incorrect password.', code: 'PUBLIC_LINK_PASSWORD_INCORRECT' }, 401, { 'Referrer-Policy': 'no-referrer' });
      const cookie = `${publicLinkCookieName(token)}=${unlocked.sessionToken}; HttpOnly; SameSite=Lax; Path=/api/public/${token}; Max-Age=86400${isProduction ? '; Secure' : ''}`;
      const response = json({ ok: true }, 200, { 'Referrer-Policy': 'no-referrer' });
      response.headers.append('Set-Cookie', cookie);
      return response;
    }

    const publicReadMatch = url.pathname.match(/^\/api\/public\/([^/]+)(?:\/boards\/([^/]+)|\/files\/([^/]+)(\/preview)?)?$/);
    if (publicReadMatch) {
      const token = safeDecodeURIComponent(publicReadMatch[1]);
      if (!publicTokenIsValid(token)) return json({ error: 'Link was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { 'Referrer-Policy': 'no-referrer' });
      const cookieToken = parseCookies(request.headers.get('cookie'))[publicLinkCookieName(token)];
      const sessionHash = cookieToken ? hashPublicLinkSessionToken(cookieToken) : null;
      const passwordStatus = publicLinkPasswordStatus(token);
      if (passwordStatus.status === 'invalid') return json({ error: 'Link was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      const boardId = publicReadMatch[2] ? safeDecodeURIComponent(publicReadMatch[2]) : undefined;
      const itemId = publicReadMatch[3] ? safeDecodeURIComponent(publicReadMatch[3]) : undefined;
      if ((publicReadMatch[2] && (!boardId || !publicBoardIsInScope(token, boardId)))
          || (publicReadMatch[3] && (!itemId || !publicFileIsInScope(token, itemId)))) {
        return json({ error: publicReadMatch[2] ? 'Board was not found.' : 'File was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      }
      if (passwordStatus.status === 'protected' && !publicLinkSessionIsValid(token, sessionHash)) {
        return json({ error: 'A password is required.', code: 'PUBLIC_LINK_PASSWORD_REQUIRED' }, 401, { 'Referrer-Policy': 'no-referrer' });
      }
      try {
        if (publicReadMatch[3]) {
          if (publicReadMatch[4] === '/preview') {
            const preview = await getPublicFilePreview(token, itemId, sessionHash);
            if (!preview) {
              if (publicFileIsInScope(token, itemId) && publicLinkPasswordStatus(token).status === 'protected'
                  && !publicLinkSessionIsValid(token, sessionHash)) {
                return json({ error: 'A password is required.', code: 'PUBLIC_LINK_PASSWORD_REQUIRED' }, 401, { 'Referrer-Policy': 'no-referrer' });
              }
              return json({ error: 'File was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
            }
            return json(preview, 200, { 'Referrer-Policy': 'no-referrer' });
          }
          const result = await getPublicFileForDownload(token, itemId, sessionHash);
          if (!result) {
            if (publicFileIsInScope(token, itemId) && publicLinkPasswordStatus(token).status === 'protected'
                && !publicLinkSessionIsValid(token, sessionHash)) {
              return json({ error: 'A password is required.', code: 'PUBLIC_LINK_PASSWORD_REQUIRED' }, 401, { 'Referrer-Policy': 'no-referrer' });
            }
            return json({ error: 'File was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
          }
          return new Response(result.file, { status: 200, headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(result.attachment.size),
            'Content-Disposition': attachmentDisposition(result.attachment.name),
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
            'Referrer-Policy': 'no-referrer',
            'Cache-Control': 'no-store'
          } });
        }
        const payload = getPublicBoardPayload(token, boardId, sessionHash);
        return payload ? json(payload, 200, { 'Referrer-Policy': 'no-referrer' })
          : json({ error: 'Board was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      } catch (error) {
        if (itemId && (error?.status === 404 || error?.status === 401)
            && publicFileIsInScope(token, itemId)
            && publicLinkPasswordStatus(token).status === 'protected'
            && !publicLinkSessionIsValid(token, sessionHash)) {
          return json({ error: 'A password is required.', code: 'PUBLIC_LINK_PASSWORD_REQUIRED' }, 401, { 'Referrer-Policy': 'no-referrer' });
        }
        if (error?.status === 404) return json({ error: 'Board was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
        throw error;
      }
    }

    if (url.pathname.startsWith('/api/public/')) {
      return json({ error: request.method === 'GET' ? 'Not found.' : 'Method not allowed.' }, request.method === 'GET' ? 404 : 405,
        { 'Referrer-Policy': 'no-referrer' });
    }

    const sharedCloneMatch = url.pathname.match(/^\/api\/shared-boards\/([^/]+)\/clone-manifest$/);
    const ownerCloneMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/clone-manifest$/);
    if ((sharedCloneMatch || ownerCloneMatch) && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const parsed = await readJson(request, MAX_REQUEST_BYTES);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const pathId = safeDecodeURIComponent((sharedCloneMatch || ownerCloneMatch)[1]);
      if (pathId === null) return json({ error: 'Invalid board id encoding.' }, 400);
      let destinationStableId = pathId;
      if (ownerCloneMatch) {
        const idError = validateBoardId(pathId);
        if (idError) return json({ error: idError }, 400);
        const access = resolveBoardForUser(user.user_id, pathId);
        if (!access || access.role !== 'owner') return json({ error: 'Board was not found.' }, 404);
        destinationStableId = access.boardId;
      } else if (validateBoardId(destinationStableId)) {
        return json({ error: 'Invalid board id.' }, 400);
      }
      try {
        return json(createCloneManifest(user.user_id, destinationStableId, parsed.body));
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    if (url.pathname === '/api/trash' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const result = getPersonalTrash(user.user_id, { cursor: url.searchParams.get('cursor'), limit: url.searchParams.get('limit') || undefined });
      if (result.error) return json({ error: result.error }, result.status || 500);
      return json(result);
    }

    if (url.pathname === '/api/trash/purge-plan' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401, { 'Cache-Control': 'no-store' });
      try {
        const result = getTrashPurgePlan(user.user_id, { kind: 'mine' });
        if (result?.error) return json({ error: result.error }, result.status || 400, { 'Cache-Control': 'no-store' });
        return json(result, 200, { 'Cache-Control': 'no-store' });
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status, { 'Cache-Control': 'no-store' });
        throw error;
      }
    }

    if (url.pathname === '/api/trash/empty' && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401, { 'Cache-Control': 'no-store' });
      const parsed = await readJson(request, MAX_REQUEST_BYTES);
      if (parsed.error) return json({ error: parsed.error }, parsed.status, { 'Cache-Control': 'no-store' });
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401, { 'Cache-Control': 'no-store' });
      if (!parsed.body || typeof parsed.body !== 'object' || Array.isArray(parsed.body)
          || Object.keys(parsed.body).length !== 1 || typeof parsed.body.fingerprint !== 'string') {
        return json({ error: 'Invalid trash purge request.' }, 400, { 'Cache-Control': 'no-store' });
      }
      try {
        return json(emptyTrash(user.user_id, { kind: 'mine' }, parsed.body.fingerprint), 200, { 'Cache-Control': 'no-store' });
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status, { 'Cache-Control': 'no-store' });
        throw error;
      }
    }

    const trashPurgeMatch = url.pathname.match(/^\/api\/(boards|shared-boards)\/([^/]+)\/trash\/(purge-plan|empty)$/);
    if (trashPurgeMatch && ['GET', 'POST'].includes(request.method)) {
      if ((trashPurgeMatch[3] === 'purge-plan') !== (request.method === 'GET')) {
        return json({ error: 'Method not allowed.' }, 405, { 'Cache-Control': 'no-store' });
      }
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401, { 'Cache-Control': 'no-store' });
      if (url.searchParams.get('deletedBy') !== 'others'
          || [...url.searchParams.keys()].some(key => key !== 'deletedBy')) {
        return json({ error: 'The deletedBy=others filter is required.' }, 400, { 'Cache-Control': 'no-store' });
      }
      const shared = trashPurgeMatch[1] === 'shared-boards';
      const decoded = safeDecodeURIComponent(trashPurgeMatch[2]);
      if (decoded === null) return json({ error: 'Invalid board id encoding.' }, 400, { 'Cache-Control': 'no-store' });
      if (validateBoardId(decoded)) return json({ error: 'Invalid board id.' }, 400, { 'Cache-Control': 'no-store' });
      let boardId = decoded;
      if (!shared) {
        const access = resolveBoardForUser(user.user_id, decoded);
        if (!access || access.role !== 'owner') return json({ error: 'Board was not found.' }, 404, { 'Cache-Control': 'no-store' });
        boardId = access.boardId;
      }
      const scope = { kind: 'others', boardId, shared };
      if (request.method === 'GET') {
        try {
          const result = getTrashPurgePlan(user.user_id, scope);
          if (result?.error) return json({ error: result.error }, result.status || 400, { 'Cache-Control': 'no-store' });
          return json(result, 200, { 'Cache-Control': 'no-store' });
        } catch (error) {
          if (error?.status) return json({ error: error.message }, error.status, { 'Cache-Control': 'no-store' });
          throw error;
        }
      }
      const parsed = await readJson(request, MAX_REQUEST_BYTES);
      if (parsed.error) return json({ error: parsed.error }, parsed.status, { 'Cache-Control': 'no-store' });
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401, { 'Cache-Control': 'no-store' });
      if (!parsed.body || typeof parsed.body !== 'object' || Array.isArray(parsed.body)
          || Object.keys(parsed.body).length !== 1 || typeof parsed.body.fingerprint !== 'string') {
        return json({ error: 'Invalid trash purge request.' }, 400, { 'Cache-Control': 'no-store' });
      }
      try {
        return json(emptyTrash(user.user_id, scope, parsed.body.fingerprint), 200, { 'Cache-Control': 'no-store' });
      } catch (error) {
        if (error?.status) return json({ error: error.message }, error.status, { 'Cache-Control': 'no-store' });
        throw error;
      }
    }

    const trashPreviewMatch = url.pathname.match(/^\/api\/(boards|shared-boards)\/([^/]+)\/trash\/([^/]+)\/preview$/);
    if (trashPreviewMatch && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const shared = trashPreviewMatch[1] === 'shared-boards';
      const requestedBoardId = safeDecodeURIComponent(trashPreviewMatch[2]);
      const itemId = safeDecodeURIComponent(trashPreviewMatch[3]);
      if (requestedBoardId === null || validateBoardId(requestedBoardId)) return json({ error: 'Invalid board id.' }, 400);
      if (itemId === null || !/^[0-9A-Za-z_-]{1,128}$/.test(itemId)) return json({ error: 'Invalid item id.' }, 400);
      let boardId = requestedBoardId;
      if (!shared) {
        const access = resolveBoardForUser(user.user_id, requestedBoardId);
        if (!access || access.role !== 'owner') return json({ error: 'Board was not found.' }, 404);
        boardId = access.boardId;
      }
      const result = getTrashItemPreview(user.user_id, boardId, itemId, { shared });
      if (result.error) {
        const { status, ...body } = result;
        return json(body, status || 404, { 'Cache-Control': 'no-store' });
      }
      return json(result, 200, { 'Cache-Control': 'no-store' });
    }

    const sharedTrashMatch = url.pathname.match(/^\/api\/shared-boards\/([^/]+)\/trash$/);
    if (sharedTrashMatch && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const decoded = safeDecodeURIComponent(sharedTrashMatch[1]);
      if (decoded === null || validateBoardId(decoded)) return json({ error: 'Board was not found.' }, 404);
      const result = getSharedBoardTrash(user.user_id, decoded, {
        cursor: url.searchParams.get('cursor'),
        limit: url.searchParams.get('limit') || undefined,
        deletedBy: url.searchParams.get('deletedBy') || undefined,
      });
      if (result.error) return json({ error: result.error === 'not_found' ? 'Board was not found.' : result.error }, result.status || 500);
      return json(result);
    }

    const ownerTrashMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/trash$/);
    if (ownerTrashMatch && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const decoded = safeDecodeURIComponent(ownerTrashMatch[1]);
      if (decoded === null) return json({ error: 'Invalid board id encoding.' }, 400);
      const boardIdError = validateBoardId(decoded);
      if (boardIdError) return json({ error: boardIdError }, 400);
      const access = resolveBoardForUser(user.user_id, decoded);
      if (!access || access.role !== 'owner') return json({ error: 'Board was not found.' }, 404);
      const result = getOwnerBoardTrash(user.user_id, access.boardId, {
        cursor: url.searchParams.get('cursor'),
        limit: url.searchParams.get('limit') || undefined,
        deletedBy: url.searchParams.get('deletedBy') || undefined,
      });
      if (result.error) return json({ error: result.error === 'not_found' ? 'Board was not found.' : result.error }, result.status || 500);
      return json(result);
    }

    const sharedMatch = url.pathname.match(/^\/api\/shared-boards\/([^/]+)$/);
    if (sharedMatch && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const decoded = safeDecodeURIComponent(sharedMatch[1]);
      const payload = db.transaction(() => {
        const access = decoded && getBoardAccess(user.user_id, decoded);
        if (!access) return null;
        return getSharedBoardPayload(user.user_id, access);
      })();
      if (!payload) return json({ error: 'Board was not found.' }, 404);
      // Drag preflight reads access without changing the user's recent-board list.
      if (url.searchParams.get('intent') !== 'drop') recordBoardView(db, user.user_id, payload.boardId);
      return json(payload);
    }

    const syncedNoteLocationsMatch = url.pathname.match(/^\/api\/synced-notes\/([^/]+)\/locations$/);
    if (syncedNoteLocationsMatch && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const noteId = safeDecodeURIComponent(syncedNoteLocationsMatch[1]);
      const sourceBoardId = url.searchParams.get('sourceBoardId');
      if (noteId === null || !/^[0-9A-Za-z_-]{1,128}$/.test(noteId)) return json({ error: 'Invalid note id.' }, 400);
      if (!sourceBoardId || validateBoardId(sourceBoardId)) return json({ error: 'Invalid source board id.' }, 400);
      const result = getSyncedNoteLocations(user.user_id, noteId, sourceBoardId);
      if (!result) return json({ error: 'Synced note was not found.' }, 404);
      return json(result);
    }

    const publicLinkMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/public-link$/);
    if (publicLinkMatch) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const decoded = safeDecodeURIComponent(publicLinkMatch[1]);
      if (!decoded || validateBoardId(decoded)) return json({ error: 'Board was not found.' }, 404);
      if (request.method === 'GET') {
        const result = getOwnerPublicLink(user.user_id, decoded);
        return result ? json(result) : json({ error: 'Board was not found.' }, 404);
      }
      if (request.method === 'PUT') {
        const parsed = await readJson(request);
        if (parsed.error) return json({ error: parsed.error }, parsed.status);
        if (typeof parsed.body?.enabled !== 'boolean' || Object.keys(parsed.body).some(key => key !== 'enabled')) {
          return json({ error: 'A boolean enabled value is required.' }, 400);
        }
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        const result = setOwnerPublicLink(user.user_id, decoded, parsed.body.enabled);
        return result ? json(result) : json({ error: 'Board was not found.' }, 404);
      }
      return json({ error: 'Method not allowed.' }, 405);
    }

    const publicLinkPasswordMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/public-link\/password$/);
    if (publicLinkPasswordMatch) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (request.method !== 'PUT') return json({ error: 'Method not allowed.' }, 405);
      const boardId = safeDecodeURIComponent(publicLinkPasswordMatch[1]);
      if (!boardId || validateBoardId(boardId)) return json({ error: 'Board was not found.' }, 404);
      const parsed = await readJson(request, 1024);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!parsed.body || Array.isArray(parsed.body) || Object.keys(parsed.body).length !== 1
          || !Object.hasOwn(parsed.body, 'password')
          || (parsed.body.password !== null && (typeof parsed.body.password !== 'string'
            || parsed.body.password.length < 1 || parsed.body.password.length > 128))) {
        return json({ error: 'A password string from 1 to 128 characters, or null, is required.' }, 400);
      }
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const result = await setOwnerPublicLinkPassword(user.user_id, boardId, parsed.body.password,
        () => Boolean(getCurrentSessionUser(request, user.user_id)));
      if (result.status === 'unauthorized') return json({ error: 'Unauthorized' }, 401);
      if (result.status === 'disabled') return json({ error: 'Enable the public link before setting a password.' }, 409);
      if (result.status === 'changed') return json({ error: 'The public link changed. Try again.' }, 409);
      if (result.status !== 'ok') return json({ error: 'Board was not found.' }, 404);
      return json({ passwordProtected: result.passwordProtected });
    }

    const notificationPreferenceMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/notification-preference$/);
    if (notificationPreferenceMatch) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (request.method !== 'GET' && request.method !== 'PUT') return json({ error: 'Method not allowed.' }, 405);
      const boardId = safeDecodeURIComponent(notificationPreferenceMatch[1]);
      if (boardId === null || validateBoardId(boardId)) return json({ error: 'Board was not found.' }, 404);
      if (request.method === 'GET') {
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        const preference = getBoardNotificationPreference(user.user_id, boardId);
        return preference ? json(preference) : json({ error: 'Board was not found.' }, 404);
      }
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!parsed.body || typeof parsed.body !== 'object' || Array.isArray(parsed.body)
          || typeof parsed.body.enabled !== 'boolean' || Object.keys(parsed.body).some(key => key !== 'enabled')) {
        return json({ error: 'A boolean enabled value is required.' }, 400);
      }
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const preference = setBoardNotificationPreference(user.user_id, boardId, parsed.body.enabled,
        () => Boolean(getCurrentSessionUser(request, user.user_id)));
      return preference ? json(preference) : json({ error: 'Board was not found.' }, 404);
    }

    const membersMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/members$/);
    if (membersMatch && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const decoded = safeDecodeURIComponent(membersMatch[1]);
      const access = decoded && resolveBoardForUser(user.user_id, decoded);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      const rows = db.query(`SELECT m.user_id AS userId, u.email, u.first_name AS firstName, u.last_name AS lastName, m.role, m.created_at AS createdAt
        FROM board_members m JOIN users u ON u.id = m.user_id WHERE m.board_id = ? AND m.revoked_at IS NULL ORDER BY m.created_at`).all(access.boardId);
      const pending = db.query(`SELECT id, email, role, expires_at AS expiresAt, created_at AS createdAt FROM board_invites
        WHERE board_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND datetime(expires_at) > datetime('now') ORDER BY created_at`).all(access.boardId);
      return json({ members: rows, pendingInvites: pending });
    }

    if (membersMatch && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const decoded = safeDecodeURIComponent(membersMatch[1]);
      let access = decoded && resolveBoardForUser(user.user_id, decoded);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (access.readOnly) return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      const board = db.query('SELECT * FROM boards_v2 WHERE id = ?').get(access.boardId);
      if (!isShareable(board)) return json({ error: 'This board cannot be shared.' }, 400);
      const parsed = await readJson(request); if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      access = decoded && resolveBoardForUser(user.user_id, decoded);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (access.readOnly) return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      const email = boundedString(parsed.body?.email, 254)?.trim().toLowerCase() || '';
      if (isRateLimited(`invite:${user.user_id}`)) return json({ error: 'Too many invitations. Try again later.' }, 429);
      const role = parsed.body?.role === undefined ? 'viewer' : parsed.body.role;
      if (!['viewer', 'editor'].includes(role)) return json({ error: 'Role must be viewer or editor.' }, 400);
      if (validateEmail(email)) return json({ error: 'A valid email is required.' }, 400);
      const inviteUser = db.query('SELECT id, email FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
      const token = randomBytes(16).toString('base64url');
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const inviteId = createId();
      const created = db.transaction(() => {
        const currentAccess = resolveBoardForUser(user.user_id, decoded);
        if (!currentAccess || currentAccess.role !== 'owner') return 'forbidden';
        if (currentAccess.readOnly) return 'readonly';
        db.query("UPDATE board_invites SET revoked_at = CURRENT_TIMESTAMP WHERE board_id = ? AND email = ? AND accepted_at IS NULL AND revoked_at IS NULL").run(access.boardId, email);
        db.query(`INSERT INTO board_invites (id, board_id, email, invited_user_id, role, token_hash, invited_by, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '+7 days'))`).run(inviteId, access.boardId, email, inviteUser?.id || null, role, tokenHash, user.user_id);
        return 'ok';
      }).immediate();
      if (created === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      if (created !== 'ok') return json({ error: 'Forbidden' }, 403);
      return json({ ok: true, inviteId, inviteToken: token, sharedBoardId: access.boardId });
    }

    const memberAction = url.pathname.match(/^\/api\/boards\/([^/]+)\/members\/([^/]+)$/);
    if (memberAction && request.method === 'DELETE') {
      const user = getSessionUser(request); if (!user) return json({ error: 'Unauthorized' }, 401);
      const boardKey = safeDecodeURIComponent(memberAction[1]); const memberId = safeDecodeURIComponent(memberAction[2]);
      const access = boardKey && resolveBoardForUser(user.user_id, boardKey);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (access.readOnly) return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      const revoked = db.transaction(() => {
        const currentAccess = boardKey && resolveBoardForUser(user.user_id, boardKey);
        if (!currentAccess || currentAccess.role !== 'owner') return 'forbidden';
        if (currentAccess.readOnly) return 'readonly';
        db.query('UPDATE board_members SET revoked_at = CURRENT_TIMESTAMP WHERE board_id = ? AND user_id = ?').run(currentAccess.boardId, memberId);
        return 'ok';
      }).immediate();
      if (revoked === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      if (revoked !== 'ok') return json({ error: 'Forbidden' }, 403);
      publishReferenceAccessChanges(memberId);
      return json({ ok: true });
    }

    const inviteAction = url.pathname.match(/^\/api\/boards\/([^/]+)\/invites\/([^/]+)$/);
    if (inviteAction && inviteAction[1] && request.method === 'DELETE') {
      const user = getSessionUser(request); if (!user) return json({ error: 'Unauthorized' }, 401);
      const boardKey = safeDecodeURIComponent(inviteAction[1]); const inviteId = safeDecodeURIComponent(inviteAction[2]);
      const access = boardKey && resolveBoardForUser(user.user_id, boardKey);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (access.readOnly) return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      const revoked = db.transaction(() => {
        const currentAccess = boardKey && resolveBoardForUser(user.user_id, boardKey);
        if (!currentAccess || currentAccess.role !== 'owner') return 'forbidden';
        if (currentAccess.readOnly) return 'readonly';
        db.query('UPDATE board_invites SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND board_id = ? AND accepted_at IS NULL').run(inviteId, currentAccess.boardId);
        return 'ok';
      }).immediate();
      if (revoked === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      if (revoked !== 'ok') return json({ error: 'Forbidden' }, 403);
      return json({ ok: true });
    }

    if (memberAction && request.method === 'PATCH') {
      const user = getSessionUser(request); if (!user) return json({ error: 'Unauthorized' }, 401);
      const boardKey = safeDecodeURIComponent(memberAction[1]); const memberId = safeDecodeURIComponent(memberAction[2]);
      let access = boardKey && resolveBoardForUser(user.user_id, boardKey);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (access.readOnly) return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      const parsed = await readJson(request); if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      access = boardKey && resolveBoardForUser(user.user_id, boardKey);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (access.readOnly) return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      const role = parsed.body?.role;
      if (!['viewer', 'editor'].includes(role)) return json({ error: 'Role must be viewer or editor.' }, 400);
      const result = db.transaction(() => {
        const currentAccess = boardKey && resolveBoardForUser(user.user_id, boardKey);
        if (!currentAccess || currentAccess.role !== 'owner') return { status: 'forbidden' };
        if (currentAccess.readOnly) return { status: 'readonly' };
        const updated = db.query('UPDATE board_members SET role = ?, revoked_at = NULL WHERE board_id = ? AND user_id = ?').run(role, currentAccess.boardId, memberId);
        return updated.changes ? { status: 'ok' } : { status: 'missing' };
      }).immediate();
      if (result.status === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      if (result.status === 'forbidden') return json({ error: 'Forbidden' }, 403);
      if (result.status === 'missing') return json({ error: 'Member was not found.' }, 404);
      publishReferenceAccessChanges(memberId);
      return json({ ok: true });
    }

    if (url.pathname === '/api/invites/accept' && request.method === 'POST') {
      const user = getSessionUser(request); if (!user) return json({ error: 'Unauthorized' }, 401);
      if (isRateLimited(`accept-invite:${user.user_id}`)) return json({ error: 'Too many attempts. Try again later.' }, 429);
      const parsed = await readJson(request); if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const token = boundedString(parsed.body?.token, 256) || '';
      const requestedBoardId = parsed.body?.boardId === undefined ? null : boundedString(parsed.body.boardId, 128);
      if (parsed.body?.boardId !== undefined && !requestedBoardId) return json({ error: 'Invite is invalid or expired.' }, 400);
      const hash = createHash('sha256').update(token).digest('hex');
      let acceptedBoardId;
      try {
        db.transaction(() => {
          const invite = db.query("SELECT * FROM board_invites WHERE token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL AND datetime(expires_at) > datetime('now')").get(hash);
          const currentUser = db.query('SELECT email FROM users WHERE id = ?').get(user.user_id);
          if (!invite || (requestedBoardId !== null && requestedBoardId !== invite.board_id)
              || (invite.invited_user_id !== null && invite.invited_user_id !== user.user_id)
              || !currentUser || String(currentUser.email).trim().toLowerCase() !== String(invite.email).trim().toLowerCase()) throw new Error('invalid');
          const board = db.query("SELECT id, owner_user_id, kind FROM boards_v2 WHERE id = ? AND owner_user_id IS NOT NULL").get(invite.board_id);
          if (!board || board.kind !== 'board' || !['viewer', 'editor'].includes(invite.role)) throw new Error('invalid');
          const ownerAccess = getBoardAccess(board.owner_user_id, board.id);
          if (!ownerAccess || ownerAccess.readOnly) throw new Error('readonly');
          const updated = db.query(`UPDATE board_invites
            SET invited_user_id = ?, accepted_at = CURRENT_TIMESTAMP
            WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL
              AND datetime(expires_at) > datetime('now')
              AND (invited_user_id IS NULL OR invited_user_id = ?)`)
            .run(user.user_id, invite.id, user.user_id);
          if (updated.changes !== 1) throw new Error('invalid');
          db.query('INSERT INTO board_members (board_id, user_id, role, added_by) VALUES (?, ?, ?, ?) ON CONFLICT(board_id, user_id) DO UPDATE SET role = excluded.role, revoked_at = NULL').run(invite.board_id, user.user_id, invite.role, invite.invited_by);
          acceptedBoardId = invite.board_id;
        }).immediate();
      } catch (error) {
        if (error.message === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
        if (error.message === 'invalid') return json({ error: 'Invite is invalid or expired.' }, 400);
        throw error;
      }
      publishReferenceAccessChanges(user.user_id);
      return json({ ok: true, boardId: acceptedBoardId });
    }

    const operationsMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/operations$/);
    const sharedOperationsMatch = url.pathname.match(/^\/api\/shared-boards\/([^/]+)\/operations$/);
    if ((operationsMatch || sharedOperationsMatch) && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (request.headers.get(BOARD_OPERATION_PROTOCOL_HEADER) !== String(BOARD_OPERATION_PROTOCOL_VERSION)) {
        return json({
          code: BOARD_OPERATION_PROTOCOL_MISMATCH,
          error: 'This app version cannot save to this server. Reload the app. Your unsaved work is kept for recovery.',
          boardOperationProtocol: BOARD_OPERATION_PROTOCOL_VERSION
        }, 426);
      }
      const parsed = await readJson(request, MAX_REQUEST_BYTES);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const decoded = safeDecodeURIComponent((operationsMatch || sharedOperationsMatch)[1]);
      if (decoded === null) return json({ error: 'Invalid board id encoding.' }, 400);
      try {
        return json(applyBoardOperations(user.user_id, decoded, parsed.body, { shared: Boolean(sharedOperationsMatch) }));
      } catch (error) {
        if (error?.status) return json({ error: error.message, details: error.details }, error.status);
        throw error;
      }
    }

    const boardMatch = url.pathname.match(/^\/api\/boards\/([^/]+)$/);

    if (boardMatch) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const { user_id: userId } = user;
      const decodedBoardId = safeDecodeURIComponent(boardMatch[1]);
      if (decodedBoardId === null) return json({ error: 'Invalid board id encoding.' }, 400);
      const boardIdError = validateBoardId(decodedBoardId);
      if (boardIdError) return json({ error: boardIdError }, 400);
      const stableAccess = resolveBoardForUser(userId, decodedBoardId);
      if (!stableAccess || stableAccess.role !== 'owner') return json({ error: 'Board was not found.' }, 404);

      if (request.method === 'GET') {
        const payload = getBoardPayload(stableAccess.boardId, userId);
        if (!payload) return json({ error: 'Board was not found.' }, 404);
        recordBoardView(db, userId, stableAccess.boardId);
        return json({ ...payload, accessRole: 'owner', sharedBoardId: stableAccess.boardId });
      }

      if (request.method === 'PUT') {
        return json({ error: 'Snapshot writes have been retired. Use versioned operations.' }, 410);
      }

      return json({ error: 'Method not allowed.' }, 405);
    }

    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found.' }, 404);

    return serveStatic(url.pathname);
  },
  websocket: {
    maxPayloadLength: MAX_WEBSOCKET_MESSAGE_BYTES,
    backpressureLimit: WEBSOCKET_BACKPRESSURE_LIMIT,
    closeOnBackpressureLimit: true,
    idleTimeout: WEBSOCKET_HEARTBEAT_SECONDS * 2,
    open(socket) { handleRealtimeOpen(socket); },
    message(socket, message) { handleRealtimeMessage(socket, message); },
    close(socket) { handleRealtimeClose(socket); }
  },
  error(error) {
    console.error(error);
    return json({ error: 'Internal server error.' }, 500);
  }
});

console.log(`Milaboard server listening on http://localhost:${port}`);
