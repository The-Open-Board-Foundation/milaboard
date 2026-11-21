import './restore/apply-pending-restore';
import { createId } from '../shared/id';
import { createHash, randomBytes } from 'node:crypto';
import { DEFAULT_SETTINGS, normalizeSettings } from '../shared/domain/settings';
import { validateBoardId, validateEmail, validateFirstName } from './validation';
import { config } from './config';
import { db } from './database/connection';
import {
  BOARD_OPERATION_PROTOCOL_HEADER,
  BOARD_OPERATION_PROTOCOL_MISMATCH,
  BOARD_OPERATION_PROTOCOL_VERSION
} from '../shared/config/boardProtocol';
import { readJson, safeDecodeURIComponent } from './http/request';
import { parseCookies } from './http/cookies';
import { json, jsonWithCookie } from './http/responses';
import { serveStatic } from './http/staticFiles';
import {
  clearSessionCookie,
  createSession,
  getCurrentSessionUser,
  getSessionHash,
  getSessionUser,
  purgeExpiredSessions
} from './auth/session.service';
import { buildAuthPayload } from './auth/auth-payload';
import { deleteAccountData, insertAccount } from './auth/account.service';
import { adminStore } from './admin/admin-instance';
import { startAdminServer } from './admin/admin-server';
import { startBackupScheduler } from './backup/backup.service';
import { finalizeRestore } from './backup/restore.service';
import { isMaintenance } from './backup/maintenance';
import {
  attachIdentity,
  getIdentityForSubject,
  isIdentityLinked,
  isIdentityUserLocked,
  loginWithIdentity
} from './auth/identity.service';
import {
  clearGoogleStateCookie,
  finishGoogleAuthorization,
  googleSignInEnabled,
  safeAuthReturnTo,
  startGoogleAuthorization
} from './auth/google-oauth';
import {
  appleLinkTicketCookie,
  appleSignInEnabled,
  clearAppleLinkTicketCookie,
  clearAppleStateCookie,
  consumeAppleLinkCompletion,
  createAppleLinkCompletion,
  finishAppleAuthorization,
  readAppleFormPost,
  safeAppleReturnTo,
  startAppleAuthorization
} from './auth/apple-oauth';
import { confirmPasswordReset, isPasswordResetTokenValid, passwordResetEnabled, requestPasswordReset, sendPasswordResetEmail } from './auth/password-reset.service';
import { getBoardPayload } from './boards/board.service';
import { createCloneManifest } from './boards/board-clone.service';
import { createBoardTemplatesService } from './boards/board-templates.service';
import { getOwnerBoardTrash, getPersonalTrash, getSharedBoardTrash, getTrashItemPreview } from './boards/trash.service';
import { emptyTrash, getTrashPurgePlan } from './boards/trash-purge.service';
import { startTrashRetention } from './boards/trash-retention';
import { startTaskReminderNotifications } from './boards/task-reminder-notifications';
import { getBoardLinkMetadata, getLabelUsage, searchBoardLinkCandidates, searchBoardMatches, searchPeople, searchWorkspace } from './search/search.service';
import { getMentionCandidates } from './boards/mention-candidates.service';
import { createLabel, deleteLabel, listLabels, updateLabel } from './labels/label-catalog.service';
import { getSyncedNoteLocations } from './boards/synced-note-locations.service';
import { resolveBoardReferenceLocation } from './boards/board-reference-location.service';
import {
  getBoardNotificationPreference, listBoardNotifications, listBoardNotificationsPage, revalidateBoardNotifications,
  markBoardNotificationsRead, setBoardNotificationPreference
} from './boards/board-notifications';
import { createQuickNote, deleteQuickNote, getQuickNote, listQuickNotes, updateQuickNote } from './quick-notes/quick-notes.service';
import {
  deleteProfilePhoto,
  getProfilePhoto,
  getProfilePhotoMetadata,
  putProfilePhoto,
  readProfilePhotoBody
} from './profile/profile-photo.service';
import { recordBoardView } from './search/search.repository';
import {
  deleteUnclaimedAttachment,
  attachmentDisposition,
  getAttachmentForDownload,
  getAttachmentPdfPreview,
  getAttachmentPreview,
  removeOwnerAttachmentFiles,
  uploadAttachment
} from './files/attachment.service';
import { resolveFileElementLocation } from './files/file-location.service';
import { resolveDocumentElementLocation } from './boards/document-location.service';
import { applyBoardOperations, applyOwnerPreviewFeedbackOperations, ensureOperationEpoch, transferQuickNoteToBoard } from './boards/operation.service';
import { getBoardAccess, getSharedBoardPayload, listBoardAssignees, listInheritedBoardMembers, listSharedBoards, resolveBoardForUser, isShareable } from './boards/access.service';
import {
  getOwnerPublicLink, setOwnerPublicLink, setOwnerPublicLinkShowDownloadLinks, setOwnerPublishedFeedbackEnabled,
  setOwnerPublicLinkPassword, getPublicBoardPayload,
  getPublicFileForDownload, getPublicFilePreview, publicTokenIsValid,
  publicLinkCookieName, hashPublicLinkSessionToken, publicLinkPasswordStatus, publicLinkSessionIsValid, unlockPublicLink,
  publicBoardIsInScope, publicFileIsInScope,
  getOwnerPublishPreviewPayload, getOwnerPublishPreviewFileForDownload,
  getOwnerPublishPreviewFilePreview, getOwnerPublishPreviewPdf, getPublicPdfPreview
} from './boards/public-links.service';
import { getOwnerEditorLink, enableOwnerEditorLink, disableOwnerEditorLink, acceptEditorLink } from './boards/editor-links.service';
import { revokePendingMemberInvites, revokePendingUnboundInvitesForEmail } from './boards/invite-lifecycle.service';
import { inviteEmailEnabled, sendBoardInviteEmail } from './boards/invite-email.service';
import { currentUtcTimestamp } from './database/timestamp';
import {
  handleRealtimeOpen,
  handleRealtimeMessage,
  handleRealtimeClose,
  publishReferenceAccessChanges,
  publishSearchAccessChanges,
  revalidateConnections
} from './boards/realtime';
import {
  fetchLinkPreview,
  LinkPreviewError,
  releaseLinkPreviewRequest,
  reserveLinkPreviewRequest
} from './link-previews/link-preview.service';
import {
  fetchStockImageFile,
  listStockImages,
  reserveStockImageRequest,
  StockImageError,
  type StockImageMode
} from './stock-images/provider';

const { port, frontendPort, host, isProduction, publicOrigin } = config;
// Read on every request, so the admin panel can change it without a restart.
const registrationMode = () => adminStore.getRegistrationMode();
const oauthRegistrationAllowed = () => registrationMode() === 'open';
const MAX_REQUEST_BYTES = config.maxBoardRequestBytes;
const { listOwnerBoardTemplates } = createBoardTemplatesService(db);

if (isProduction && !publicOrigin) {
  throw new Error('MILABOARD_PUBLIC_ORIGIN is required in production.');
}
const parsedPublicOrigin = publicOrigin ? new URL(publicOrigin) : null;
if (parsedPublicOrigin && (parsedPublicOrigin.protocol !== 'https:' || parsedPublicOrigin.username || parsedPublicOrigin.password || parsedPublicOrigin.pathname !== '/' || parsedPublicOrigin.search || parsedPublicOrigin.hash)) {
  throw new Error('MILABOARD_PUBLIC_ORIGIN must be an HTTPS origin without a path or credentials.');
}
const configuredOrigin = parsedPublicOrigin?.origin || null;
const configuredHost = configuredOrigin ? new URL(configuredOrigin).host : null;
const mutatingMethods = new Set<any>(['POST', 'PUT', 'PATCH', 'DELETE']);
const developmentHosts = ['localhost', '127.0.0.1', '[::1]'];
const developmentPorts = new Set<any>([String(port), String(frontendPort)]);
const developmentHostsAndPorts = new Set<any>(developmentHosts.flatMap((name) =>
  [...developmentPorts].map((devPort) => `${name}:${devPort}`)));
const developmentOrigins = new Set<any>([...developmentHostsAndPorts].map((value) => `http://${value}`));
const MAX_WEBSOCKET_MESSAGE_BYTES = 8 * 1024;
const WEBSOCKET_BACKPRESSURE_LIMIT = 2 * MAX_REQUEST_BYTES;
const WEBSOCKET_HEARTBEAT_SECONDS = 30;
const requestIsAllowed = (request: any, url: any) => {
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
  const appleFormCallback = request.method === 'POST' && url.pathname === '/api/auth/apple/callback';
  if (appleFormCallback) {
    const origin = request.headers.get('origin');
    const fetchSite = request.headers.get('sec-fetch-site');
    return (!origin || origin === 'https://appleid.apple.com') && (!fetchSite || fetchSite === 'cross-site');
  }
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

const websocketOriginAllowed = (request: any) => {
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
startTaskReminderNotifications();

const parseSettings = (value: any) => {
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
const authAttempts = new Map<any, any>();

const isRateLimited = (key: any) => {
  const now = Date.now();
  if (authAttempts.size > 1000) {
    for (const [key, hits] of authAttempts) {
      if (!hits.some((t: any) => now - t < RATE_LIMIT_WINDOW_MS)) authAttempts.delete(key);
    }
  }
  const hits = (authAttempts.get(key) || []).filter((t: any) => now - t < RATE_LIMIT_WINDOW_MS);
  if (authAttempts.size >= 10_000 && !authAttempts.has(key)) authAttempts.delete(authAttempts.keys().next().value);
  if (hits.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    authAttempts.set(key, hits);
    return true;
  }
  hits.push(now);
  authAttempts.set(key, hits);
  return false;
};

const clearRateLimit = (key: any) => authAttempts.delete(key);
const boundedString = (value: any, max = 128) => typeof value === 'string' && value.length <= max ? value : null;
const INLINE_IMAGE_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'"
};
const SAFE_INLINE_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const PDF_PREVIEW_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'; sandbox"
};
const pdfPreviewError = (message: any, status: any, extra: Record<string, any> = {}) => json({ error: message, ...extra }, status, PDF_PREVIEW_SECURITY_HEADERS);
const pdfPreviewResponse = (result: any, { head = false }: any = {}) => new Response(head ? null : result.file, { status: 200, headers: {
  'Content-Type': 'application/pdf',
  'Content-Length': String(result.attachment.size),
  'Content-Disposition': 'inline',
  ...PDF_PREVIEW_SECURITY_HEADERS
} });
const verifyPassword = async (userId: any, password: any) => {
  const account = db.query('SELECT password_hash FROM users WHERE id = ? LIMIT 1').get(userId);
  if (!account || typeof password !== 'string' || !await Bun.password.verify(password, account.password_hash)) return null;
  return account.password_hash;
};

// ---------------------------------------------------------------------------
// Board helpers
// ---------------------------------------------------------------------------

const googleCallbackDestination = (state: any, error = '', fallbackOrigin = 'http://localhost') => {
  const origin = config.googleRedirectUri ? new URL(config.googleRedirectUri).origin
    : config.publicOrigin || fallbackOrigin;
  const destination = new URL(state?.return_to ? safeAuthReturnTo(state.return_to) : '/login', origin);
  if (error) {
    if (state?.purpose === 'link') destination.searchParams.set('googleLinkResult', error);
    else {
      destination.pathname = '/login';
      destination.search = '';
      destination.hash = '';
      destination.searchParams.set('googleError', error);
      if (state?.return_to && state.return_to !== '/') destination.searchParams.set('returnTo', state.return_to);
    }
  }
  return destination.href;
};

const appleCallbackDestination = (state: any, error = '', fallbackOrigin = 'http://localhost') => {
  const origin = config.appleRedirectUri ? new URL(config.appleRedirectUri).origin
    : config.publicOrigin || fallbackOrigin;
  const destination = new URL(state?.return_to ? safeAppleReturnTo(state.return_to) : '/login', origin);
  if (error) {
    if (state?.purpose === 'link') destination.searchParams.set('appleLinkResult', error);
    else {
      destination.pathname = '/login';
      destination.search = '';
      destination.hash = '';
      destination.searchParams.set('appleError', error);
      if (state?.return_to && state.return_to !== '/') destination.searchParams.set('returnTo', state.return_to);
    }
  }
  return destination.href;
};

const appleLinkCompletionDestination = (returnTo: any, result: any) => {
  const origin = new URL(config.appleRedirectUri).origin;
  const destination = new URL(safeAppleReturnTo(returnTo), origin);
  destination.searchParams.set('appleLinkResult', result);
  return destination.href;
};

const resolveWebsocketSubscription = (user: any, requestedBoardId: any, requestedNamespace: any, requestedId: any) => {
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

    // During a restore the server refuses normal requests. The health check still answers.
    if (isMaintenance() && url.pathname !== '/api/health') {
      return json({ error: 'The server is restoring a backup. Try again in a minute.' }, 503, { 'Retry-After': '30' });
    }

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
      if (((server as any)).upgrade(request, { data: socketData })) return undefined;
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
      } catch (error: any) {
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
      } catch (error: any) {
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
      } catch (error: any) {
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
      } catch (error: any) {
        if (error?.status) return json({ error: error.message }, error.status, labelScoped ? { 'Cache-Control': 'no-store' } : undefined);
        throw error;
      }
    }

    if (url.pathname === '/api/search/people' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      try {
        return json(searchPeople(user.user_id, { q: url.searchParams.get('q') ?? '' }));
      } catch (error: any) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    if (url.pathname === '/api/notifications' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (url.searchParams.has('cursor') || url.searchParams.has('limit')) {
        const cursor = url.searchParams.get('cursor');
        const limit = url.searchParams.get('limit');
        if ((cursor !== null && (cursor.length < 1 || cursor.length > 128))
            || (limit !== null && limit !== '100')) {
          return json({ error: 'Notification cursor is invalid.' }, 400);
        }
        const page = listBoardNotificationsPage(user.user_id, cursor);
        if (page.error) return json({ error: page.error }, page.status);
        return json(page);
      }
      const rawOffset = url.searchParams.get('offset');
      const offset = rawOffset === null ? 0 : Number(rawOffset);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) {
        return json({ error: 'Notification offset is invalid.' }, 400);
      }
      return json(listBoardNotifications(user.user_id, offset));
    }

    if (url.pathname === '/api/notifications/revalidate' && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const parsed = await readJson(request, 256 * 1024);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const items = parsed.body?.items;
      const allowedTypes = ['board-change', 'task-reminder', 'mention', 'task-assignment'];
      if (!Array.isArray(items) || items.length > 1_000
          || items.some(item => !item || typeof item !== 'object' || Array.isArray(item)
            || Object.keys(item).some(key => !['id', 'type'].includes(key))
            || typeof item.id !== 'string' || item.id.length < 1 || item.id.length > 128
            || !allowedTypes.includes(item.type))) {
        return json({ error: 'Notification revalidation items are invalid.' }, 400);
      }
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      return json(revalidateBoardNotifications(user.user_id, items));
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
            || Object.keys(item).some(key => !['id', 'version', 'type'].includes(key))
            || typeof item.id !== 'string' || item.id.length < 1 || item.id.length > 128
            || !Number.isSafeInteger(item.version) || item.version < 1
            || (item.type !== undefined && !['task-reminder', 'mention', 'task-assignment'].includes(item.type))
            || (['task-reminder', 'mention', 'task-assignment'].includes(item.type) && item.version !== 1))) {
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
        } catch (error: any) {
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
      } catch (error: any) {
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
      } catch (error: any) {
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
      catch (error: any) {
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
      } catch (error: any) {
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
      } catch (error: any) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    if (url.pathname === '/api/config') {
      return json({
        appName: 'Milaboard',
        selfHosted: true,
        allowRegistration: registrationMode() !== 'closed',
        registrationRequiresCode: registrationMode() === 'code',
        googleLoginEnabled: googleSignInEnabled,
        appleLoginEnabled: appleSignInEnabled,
        boardOperationProtocol: BOARD_OPERATION_PROTOCOL_VERSION,
        passwordResetEnabled
      });
    }

    if (url.pathname === '/api/auth/password-reset/request' && request.method === 'POST') {
      const ip = server.requestIP(request)?.address || 'unknown';
      const limited = isRateLimited(`password-reset:${ip}`);
      const parsed = await readJson(request, 8 * 1024);
      const email = parsed.error ? '' : boundedString(parsed.body?.email, 254)?.trim().toLowerCase() || '';
      if (!limited && passwordResetEnabled && validateEmail(email) === null) {
        setTimeout(() => {
          try {
            const reset = requestPasswordReset(email);
            if (reset) void sendPasswordResetEmail({ email: reset.email, rawToken: reset.rawToken, tokenHash: reset.tokenHash }).catch(() => {});
          } catch {
            // Keep request behavior independent of account and mail state.
          }
        }, 0);
      }
      return json({ ok: true }, 202, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    }

    if (url.pathname === '/api/auth/password-reset/confirm' && request.method === 'POST') {
      const limited = isRateLimited(`password-reset-confirm:${server.requestIP(request)?.address || 'unknown'}`);
      if (limited) return json({ ok: false }, 429, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      const parsed = await readJson(request, 8 * 1024);
      if (parsed.error) return json({ ok: false }, 400, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      const token = boundedString(parsed.body?.token, 64) || '';
      const password = boundedString(parsed.body?.password, 128) || '';
      if (!passwordResetEnabled || !isPasswordResetTokenValid(token)
          || password.length < 12 || password.length > 128) {
        return json({ ok: false }, 400, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      }
      const resetUserId = await confirmPasswordReset(token, password);
      if (!resetUserId) return json({ ok: false }, 400, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      revalidateConnections();
      return json({ ok: true }, 200, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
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
      } catch (error: any) {
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        if (error instanceof LinkPreviewError) return json({ error: error.message }, error.status);
        console.error('Link preview request failed.');
        return json({ error: 'This link preview could not be loaded.' }, 422);
      } finally {
        releaseLinkPreviewRequest(user.user_id);
      }
    }

    // ── Auth routes ─────────────────────────────────────────────────────────

    if (url.pathname === '/api/auth/apple/start' && request.method === 'GET') {
      if (!appleSignInEnabled) return Response.redirect(new URL('/login?appleError=unavailable', config.publicOrigin || url.origin), 302);
      const rateLimitKey = `apple-start:${server.requestIP(request)?.address || 'unknown'}`;
      if (isRateLimited(rateLimitKey)) return Response.redirect(new URL('/login?appleError=rate_limited', config.publicOrigin || url.origin), 302);
      try {
        const authorization = await startAppleAuthorization({
          returnTo: safeAppleReturnTo(url.searchParams.get('returnTo') || '/')
        });
        return new Response(null, { status: 302, headers: {
          Location: authorization.authorizationUrl,
          'Set-Cookie': authorization.cookie,
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer'
        } });
      } catch {
        return Response.redirect(new URL('/login?appleError=unavailable', config.publicOrigin || url.origin), 302);
      }
    }

    if (url.pathname === '/api/auth/apple/callback') {
      if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
      const parsedForm = await readAppleFormPost(request);
      const stateCookie = parseCookies(request.headers.get('cookie')).apple_oauth_state || '';
      const result = parsedForm.error
        ? { error: parsedForm.error }
        : await finishAppleAuthorization(parsedForm, stateCookie);
      if (!result.state || result.error) {
        const destination = appleCallbackDestination(result.state, result.error || 'invalid_response', url.origin);
        const headers = new Headers({
          Location: destination,
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Frame-Options': 'DENY'
        });
        if (result.state) headers.append('Set-Cookie', clearAppleStateCookie());
        return new Response(null, { status: 303, headers });
      }

      const identity: any = result.identity;
      if (identity.email && validateEmail(identity.email)) {
        return new Response(null, { status: 303, headers: {
          Location: appleCallbackDestination(result.state, 'invalid_identity', url.origin),
          'Set-Cookie': clearAppleStateCookie(),
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Frame-Options': 'DENY'
        } });
      }

      if (result.state.purpose === 'link') {
        const completion = createAppleLinkCompletion({ state: result.state, identity });
        if (!completion) {
          return new Response(null, { status: 303, headers: {
            Location: appleCallbackDestination(result.state, 'unavailable', url.origin),
            'Set-Cookie': clearAppleStateCookie(),
            'Cache-Control': 'no-store',
            'Referrer-Policy': 'no-referrer',
            'X-Frame-Options': 'DENY'
          } });
        }
        const headers = new Headers({
          Location: new URL('/api/auth/apple/link/complete', new URL(config.appleRedirectUri).origin).href,
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Frame-Options': 'DENY'
        });
        headers.append('Set-Cookie', appleLinkTicketCookie(completion.ticket, completion.maxAge));
        headers.append('Set-Cookie', clearAppleStateCookie());
        return new Response(null, { status: 303, headers });
      }

      let outcome: any;
      try {
        const passwordHash = !identity.email || !oauthRegistrationAllowed() || getIdentityForSubject('apple', identity.subject)
          ? null
          : await Bun.password.hash(randomBytes(32).toString('base64url'), { algorithm: 'argon2id' });
        outcome = loginWithIdentity({ provider: 'apple', identity, passwordHash, registrationAllowed: oauthRegistrationAllowed() });
      } catch {
        outcome = { kind: 'unavailable' };
      }
      if (outcome.kind !== 'login') {
        return new Response(null, { status: 303, headers: {
          Location: appleCallbackDestination(result.state, outcome.kind, url.origin),
          'Set-Cookie': clearAppleStateCookie(),
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Frame-Options': 'DENY'
        } });
      }
      const headers = new Headers({
        Location: appleCallbackDestination(result.state, '', url.origin),
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY'
      });
      headers.append('Set-Cookie', outcome.session.cookie);
      headers.append('Set-Cookie', clearAppleStateCookie());
      return new Response(null, { status: 303, headers });
    }

    if (url.pathname === '/api/auth/apple/link/complete' && request.method === 'GET') {
      const ticket = parseCookies(request.headers.get('cookie')).apple_link_ticket || '';
      const completion = consumeAppleLinkCompletion(ticket, new Date().toISOString());
      let linkResult = 'reauth_required';
      if (completion) {
        const sessionHash = getSessionHash(request);
        const sessionUser = getCurrentSessionUser(request, completion.user_id);
        const account = db.query('SELECT password_hash FROM users WHERE id = ?').get(completion.user_id);
        if (sessionUser && sessionHash === completion.session_hash && account
            && account.password_hash === completion.credential_hash && !isIdentityUserLocked(completion.user_id)) {
          const emailOwner = completion.email
            ? db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(completion.email)
            : null;
          if (emailOwner && emailOwner.id !== completion.user_id) linkResult = 'link_conflict';
          else {
            const attached = attachIdentity({ userId: completion.user_id, provider: 'apple', subject: completion.subject,
              now: currentUtcTimestamp(), sessionHash: completion.session_hash, credentialHash: completion.credential_hash });
            linkResult = attached === 'linked' || attached === 'already-linked' ? 'linked'
              : attached === 'reauth-required' ? 'reauth_required' : 'link_conflict';
          }
        }
      }
      const destination = appleLinkCompletionDestination(completion?.return_to || '/', linkResult);
      return new Response(null, { status: 303, headers: {
        Location: destination,
        'Set-Cookie': clearAppleLinkTicketCookie(),
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY'
      } });
    }

    if (url.pathname === '/api/account/apple' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      return json({ appleLinked: isIdentityLinked(user.user_id, 'apple') });
    }

    if (url.pathname === '/api/account/apple/link/start' && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user || !getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      if (!appleSignInEnabled) return json({ error: 'Apple sign-in is unavailable.' }, 503);
      if (isIdentityUserLocked(user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const rateLimitKey = `apple-link:${user.user_id}`;
      if (isRateLimited(rateLimitKey)) return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const currentPassword = boundedString(parsed.body?.currentPassword) || '';
      if (!currentPassword) return json({ error: 'Current password is required.' }, 400);
      const account = db.query('SELECT password_hash FROM users WHERE id = ?').get(user.user_id);
      if (!account || !await Bun.password.verify(currentPassword, account.password_hash)) {
        return json({ error: 'Current password is incorrect.' }, 401);
      }
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const current = db.query('SELECT password_hash FROM users WHERE id = ?').get(user.user_id);
      if (!current || current.password_hash !== account.password_hash) return json({ error: 'Current password is incorrect.' }, 401);
      try {
        const authorization = await startAppleAuthorization({
          purpose: 'link',
          returnTo: safeAppleReturnTo(parsed.body?.returnTo || '/'),
          userId: user.user_id,
          sessionHash: getSessionHash(request),
          credentialHash: account.password_hash
        });
        return json({ authorizationUrl: authorization.authorizationUrl }, 200, { 'Set-Cookie': authorization.cookie });
      } catch {
        return json({ error: 'Apple sign-in is unavailable.' }, 503);
      }
    }

    if (url.pathname === '/api/auth/google/start' && request.method === 'GET') {
      if (!googleSignInEnabled) return Response.redirect(new URL('/login?googleError=unavailable', config.publicOrigin || url.origin), 302);
      const rateLimitKey = `google-start:${server.requestIP(request)?.address || 'unknown'}`;
      if (isRateLimited(rateLimitKey)) return Response.redirect(new URL('/login?googleError=rate_limited', config.publicOrigin || url.origin), 302);
      try {
        const authorization = await startGoogleAuthorization({
          returnTo: safeAuthReturnTo(url.searchParams.get('returnTo') || '/')
        });
        return new Response(null, { status: 302, headers: {
          Location: authorization.authorizationUrl,
          'Set-Cookie': authorization.cookie,
          'Cache-Control': 'no-store'
        } });
      } catch {
        return Response.redirect(new URL('/login?googleError=unavailable', config.publicOrigin || url.origin), 302);
      }
    }

    if (url.pathname === '/api/auth/google/callback' && request.method === 'GET') {
      const result = await finishGoogleAuthorization(request);
      if (!result.state || result.error) {
        const error = result.error || 'invalid_response';
        const destination = googleCallbackDestination(result.state, error, url.origin);
        return new Response(null, { status: 302, headers: {
          Location: destination,
          'Set-Cookie': clearGoogleStateCookie(),
          'Cache-Control': 'no-store'
        } });
      }

      const identity: any = result.identity;
      const emailError = validateEmail(identity.email);
      const firstNameError = validateFirstName(identity.firstName);
      if (emailError || firstNameError) {
        return new Response(null, { status: 302, headers: {
          Location: googleCallbackDestination(result.state, 'invalid_identity', url.origin),
          'Set-Cookie': clearGoogleStateCookie(),
          'Cache-Control': 'no-store'
        } });
      }

      if (result.state.purpose === 'link') {
        const linkedUser = getCurrentSessionUser(request, result.state.user_id);
        const sessionHash = getSessionHash(request);
        const account = db.query('SELECT password_hash, email FROM users WHERE id = ?').get(result.state.user_id);
        let linkResult = 'reauth_required';
        if (linkedUser && sessionHash === result.state.session_hash && account
            && account.password_hash === result.state.credential_hash && !isIdentityUserLocked(result.state.user_id)) {
          const emailOwner = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(identity.email);
          if (emailOwner && emailOwner.id !== result.state.user_id) linkResult = 'link_conflict';
          else {
            const attached = attachIdentity({ userId: result.state.user_id, provider: 'google', subject: identity.subject,
              now: currentUtcTimestamp(), sessionHash: result.state.session_hash, credentialHash: result.state.credential_hash });
            linkResult = attached === 'linked' || attached === 'already-linked' ? 'linked'
              : attached === 'reauth-required' ? 'reauth_required' : 'link_conflict';
          }
        }
        return new Response(null, { status: 302, headers: {
          Location: googleCallbackDestination(result.state, linkResult, url.origin),
          'Set-Cookie': clearGoogleStateCookie(),
          'Cache-Control': 'no-store'
        } });
      }

      let outcome: any;
      try {
        const passwordHash = !oauthRegistrationAllowed() || getIdentityForSubject('google', identity.subject)
          ? null
          : await Bun.password.hash(randomBytes(32).toString('base64url'), { algorithm: 'argon2id' });
        outcome = loginWithIdentity({ provider: 'google', identity, passwordHash, registrationAllowed: oauthRegistrationAllowed() });
      } catch {
        outcome = { kind: 'unavailable' };
      }
      if (outcome.kind !== 'login') {
        return new Response(null, { status: 302, headers: {
          Location: googleCallbackDestination(result.state, outcome.kind, url.origin),
          'Set-Cookie': clearGoogleStateCookie(),
          'Cache-Control': 'no-store'
        } });
      }
      const headers = new Headers({
        Location: googleCallbackDestination(result.state, '', url.origin),
        'Cache-Control': 'no-store'
      });
      headers.append('Set-Cookie', outcome.session.cookie);
      headers.append('Set-Cookie', clearGoogleStateCookie());
      return new Response(null, { status: 302, headers });
    }

    if (url.pathname === '/api/account/google' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      return json({ googleLinked: isIdentityLinked(user.user_id, 'google') });
    }

    if (url.pathname === '/api/account/google/link/start' && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user || !getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      if (!googleSignInEnabled) return json({ error: 'Google sign-in is unavailable.' }, 503);
      if (isIdentityUserLocked(user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const rateLimitKey = `google-link:${user.user_id}`;
      if (isRateLimited(rateLimitKey)) return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const currentPassword = boundedString(parsed.body?.currentPassword) || '';
      if (!currentPassword) return json({ error: 'Current password is required.' }, 400);
      const account = db.query('SELECT password_hash FROM users WHERE id = ?').get(user.user_id);
      if (!account || !await Bun.password.verify(currentPassword, account.password_hash)) {
        return json({ error: 'Current password is incorrect.' }, 401);
      }
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const current = db.query('SELECT password_hash FROM users WHERE id = ?').get(user.user_id);
      if (!current || current.password_hash !== account.password_hash) return json({ error: 'Current password is incorrect.' }, 401);
      try {
        const authorization = await startGoogleAuthorization({
          purpose: 'link',
          returnTo: safeAuthReturnTo(parsed.body?.returnTo || '/'),
          userId: user.user_id,
          sessionHash: getSessionHash(request),
          credentialHash: account.password_hash
        });
        return json({ authorizationUrl: authorization.authorizationUrl }, 200, { 'Set-Cookie': authorization.cookie });
      } catch {
        return json({ error: 'Google sign-in is unavailable.' }, 503);
      }
    }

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
      } catch (error: any) {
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
      } catch (error: any) {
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
      } catch (error: any) {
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
        if (emailChanged) {
          db.query('DELETE FROM password_reset_tokens WHERE user_id = ?').run(user.user_id);
          db.query('UPDATE board_invites SET revoked_at = CURRENT_TIMESTAMP WHERE invited_user_id = ? AND accepted_at IS NULL AND revoked_at IS NULL').run(user.user_id);
          revokePendingUnboundInvitesForEmail(current.email);
        }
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
        db.query('DELETE FROM password_reset_tokens WHERE user_id = ?').run(sessionUser.user_id);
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
      try {
        publishSearchAccessChanges(deleted.searchRecipients);
      } catch {
        console.warn('Account deletion search refresh could not be published.');
      }
      await removeOwnerAttachmentFiles(sessionUser.user_id).catch(() => {});
      clearRateLimit(rateLimitKey);
      revalidateConnections();
      return jsonWithCookie({ ok: true }, clearSessionCookie());
    }

    // POST /api/auth/register
    if (url.pathname === '/api/auth/register' && request.method === 'POST') {
      const mode = registrationMode();
      if (mode === 'closed') return json({ error: 'Registration is disabled.' }, 403);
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
      const inviteCode = boundedString(body?.inviteCode, 64) || '';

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
      // The mode can change while the password hashes, so check it again.
      const currentMode = registrationMode();
      if (currentMode === 'closed') return json({ error: 'Registration is disabled.' }, 403);
      const needsCode = currentMode === 'code';
      if (needsCode && !adminStore.redeemCode(inviteCode)) {
        return json({ error: 'The registration code is not valid.' }, 403);
      }
      let registration: any;
      let userId = '';
      let homeBoardId = '';
      try {
        registration = db.transaction(() => {
          const duplicate = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
          if (duplicate) return null;
          const created = insertAccount({ email, firstName, lastName, passwordHash: hash });
          userId = created.userId;
          homeBoardId = created.homeBoardId;
          return createSession(userId);
        }).immediate();
      } catch (error) {
        if (needsCode) adminStore.releaseCode(inviteCode);
        throw error;
      }
      if (!registration) {
        if (needsCode) adminStore.releaseCode(inviteCode);
        return json({ error: 'An account with this email already exists.' }, 409);
      }
      adminStore.audit({ actor: 'system', action: 'user.register', target: email, detail: needsCode ? 'with code ' + inviteCode.replace(/^([A-Za-z0-9]{4}).*([A-Za-z0-9]{4})$/, '$1-****-$2') : 'open registration' });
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

    if (url.pathname === '/api/stock-images' || url.pathname === '/api/stock-images/file') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (!reserveStockImageRequest(user.user_id)) return json({ error: 'Too many requests. Try again shortly.' }, 429);
      try {
        if (url.pathname === '/api/stock-images/file') {
          const file = await fetchStockImageFile(config.stockImageProvider, url.searchParams.get('src') || '', config.maxFileBytes);
          return new Response(file.bytes, {
            status: 200,
            headers: {
              'Content-Type': file.type,
              'Content-Length': String(file.bytes.byteLength),
              'Cache-Control': 'private, max-age=86400',
              'X-Content-Type-Options': 'nosniff'
            }
          });
        }
        const requestedMode = url.searchParams.get('mode');
        const mode: StockImageMode = requestedMode === 'new' || requestedMode === 'search' ? requestedMode : 'recommended';
        const query = (url.searchParams.get('query') || '').trim().slice(0, 100);
        if (mode === 'search' && !query) return json({ error: 'A search term is required.' }, 400);
        const page = Math.min(50, Math.max(1, Math.floor(Number(url.searchParams.get('page'))) || 1));
        const result = await listStockImages(config.stockImageProvider, config.stockImageApiKey, mode, query, page);
        return json(result, 200, { 'Cache-Control': 'private, no-store' });
      } catch (error: any) {
        if (error instanceof StockImageError) return json({ error: error.message }, error.status);
        console.error('Stock image request failed.');
        return json({ error: 'Stock photos could not be loaded.' }, 502);
      }
    }

    if (url.pathname === '/api/attachments/config' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      return json({ maxFileBytes: config.maxFileBytes });
    }

    const mediaImageRoute = url.pathname.match(/^\/media\/images\/([^/]+)(?:\/[^/]+)?$/);
    if (mediaImageRoute && (request.method === 'GET' || request.method === 'HEAD')) {
      const user = getSessionUser(request);
      if (!user) return new Response(null, { status: 401, headers: { 'Cache-Control': 'no-store' } });
      const itemId = safeDecodeURIComponent(mediaImageRoute[1]);
      if (itemId === null || !/^[0-9A-Za-z_-]{1,128}$/.test(itemId)) {
        return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
      }
      const resolved = db.transaction(() => {
        const location = resolveFileElementLocation({
          db, actorId: user.user_id, itemId, getAccess: getBoardAccess
        });
        if (!location?.boardId) return null;
        const ref = db.query('SELECT attachment_id FROM attachment_refs WHERE board_id = ? AND item_id = ? LIMIT 1')
          .get(location.boardId, itemId);
        return ref?.attachment_id ? { boardId: location.boardId, attachmentId: ref.attachment_id } : null;
      })();
      if (!resolved) {
        return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
      }
      const { boardId, attachmentId } = resolved;
      try {
        const { attachment, file } = await getAttachmentForDownload({
          db,
          actorId: user.user_id,
          boardId,
          attachmentId,
          reauthorize: (actorId: any, targetBoardId: any) => {
            if (!getCurrentSessionUser(request, actorId)) return null;
            const access = getBoardAccess(actorId, targetBoardId);
            if (!access || access.boardId !== targetBoardId) return null;
            return { ...access, actorId };
          }
        });
        const mime = String(attachment.mimeType || '').toLowerCase();
        if (!SAFE_INLINE_IMAGE_MIMES.has(mime)) {
          return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
        }
        return new Response(request.method === 'HEAD' ? null : file, {
          status: 200,
          headers: {
            'Content-Type': attachment.mimeType,
            'Content-Length': String(attachment.size),
            'Content-Disposition': 'inline',
            ...INLINE_IMAGE_SECURITY_HEADERS
          }
        });
      } catch {
        return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
      }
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

    const attachmentRoute = url.pathname.match(/^\/api\/(boards|shared-boards)\/([^/]+)\/attachments(?:\/([^/]+)(\/preview(?:\/pdf)?)?)?$/);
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
      const isPdfPreview = attachmentRoute[4] === '/preview/pdf';
      const isPreview = attachmentRoute[4] === '/preview' || isPdfPreview;
      const authorize = (actorId: any, boardId = decodedBoardId, writable = false) => {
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
            reauthorize: (actorId: any, boardId: any) => authorize(actorId, boardId, true) });
          return json(result, result.created ? 201 : 200);
        } catch (error: any) {
          if (error?.status) return json({ error: error.message }, error.status);
          throw error;
        }
      }

      if (request.method === 'DELETE' && decodedAttachmentId !== null && !isPreview) {
        try {
          const result = await deleteUnclaimedAttachment({ db, actorId: user.user_id, attachmentId: decodedAttachmentId,
            reauthorize: (actorId: any) => authorize(actorId, decodedBoardId, true) });
          return json(result);
        } catch (error: any) {
          if (error?.status) return json({ error: error.message }, error.status);
          throw error;
        }
      }

      if ((request.method === 'GET' || request.method === 'HEAD') && decodedAttachmentId !== null) {
        const reauthorize = (actorId: any, boardId: any) => authorize(actorId, boardId, false);
        try {
          if (isPdfPreview) {
            const result = await getAttachmentPdfPreview({ db, actorId: user.user_id, boardId: decodedBoardId,
              attachmentId: decodedAttachmentId, reauthorize });
            return pdfPreviewResponse(result, { head: request.method === 'HEAD' });
          }
          if (isPreview) {
            if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
            const text = await getAttachmentPreview({ db, actorId: user.user_id, boardId: decodedBoardId,
              attachmentId: decodedAttachmentId, reauthorize });
            return json(text);
          }
          const { attachment, file } = await getAttachmentForDownload({ db, actorId: user.user_id,
            boardId: decodedBoardId, attachmentId: decodedAttachmentId, reauthorize });
          const safeInlineImage = url.searchParams.get('inline') === '1'
            && SAFE_INLINE_IMAGE_MIMES.has(String(attachment.mimeType || '').toLowerCase());
          const headers = safeInlineImage
            ? {
                'Content-Type': attachment.mimeType,
                'Content-Length': String(attachment.size),
                'Content-Disposition': 'inline',
                ...INLINE_IMAGE_SECURITY_HEADERS
              }
            : {
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(attachment.size),
                'Content-Disposition': attachmentDisposition(attachment.name),
                'X-Content-Type-Options': 'nosniff',
                'Cache-Control': 'private, no-store'
              };
          return new Response(request.method === 'HEAD' ? null : file, { status: 200, headers });
        } catch (error: any) {
          if (error?.status) return isPdfPreview
            ? pdfPreviewError(error.message, error.status)
            : json({ error: error.message }, error.status);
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

    const previewFeedbackOperationsMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/publish-preview\/boards\/([^/]+)\/feedback-operations$/);
    if (previewFeedbackOperationsMatch) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401, { 'Referrer-Policy': 'no-referrer' });
      if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, { 'Referrer-Policy': 'no-referrer' });
      if (request.headers.get(BOARD_OPERATION_PROTOCOL_HEADER) !== String(BOARD_OPERATION_PROTOCOL_VERSION)) {
        return json({
          code: BOARD_OPERATION_PROTOCOL_MISMATCH,
          error: 'This app version cannot save to this server. Reload the app. Your unsaved work is kept for recovery.',
          boardOperationProtocol: BOARD_OPERATION_PROTOCOL_VERSION
        }, 426, { 'Referrer-Policy': 'no-referrer' });
      }
      const rootId = safeDecodeURIComponent(previewFeedbackOperationsMatch[1]);
      const boardId = safeDecodeURIComponent(previewFeedbackOperationsMatch[2]);
      if (!rootId || validateBoardId(rootId) || !boardId || validateBoardId(boardId)) {
        return json({ error: 'Board was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      }
      const parsed = await readJson(request, MAX_REQUEST_BYTES);
      if (parsed.error) return json({ error: parsed.error }, parsed.status, { 'Referrer-Policy': 'no-referrer' });
      const currentSession = () => Boolean(getCurrentSessionUser(request, user.user_id));
      if (!currentSession()) return json({ error: 'Unauthorized' }, 401, { 'Referrer-Policy': 'no-referrer' });
      try {
        const result = applyOwnerPreviewFeedbackOperations(user.user_id, rootId, boardId, parsed.body, currentSession);
        return json(result, 200, { 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
      } catch (error: any) {
        if (error?.status) return json({ error: error.message, details: error.details,
          ...(typeof error.code === 'string' ? { code: error.code } : {}) }, error.status,
          { 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
        throw error;
      }
    }

    const publishPreviewMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/publish-preview(?:\/boards\/([^/]+)|\/files\/([^/]+)(\/preview(?:\/pdf)?)?)?$/);
    if (publishPreviewMatch) {
      const user = getSessionUser(request);
      if (!user) return publishPreviewMatch[4] === '/preview/pdf'
        ? pdfPreviewError('Unauthorized', 401)
        : json({ error: 'Unauthorized' }, 401, { 'Referrer-Policy': 'no-referrer' });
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
          if (publishPreviewMatch[4] === '/preview/pdf') {
            const result = await getOwnerPublishPreviewPdf(user.user_id, rootId, itemId, currentSession);
            return result ? pdfPreviewResponse(result) : pdfPreviewError('File was not found.', 404);
          }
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
      } catch (error: any) {
        if ([401, 404, 413].includes(error?.status)) return publishPreviewMatch[4] === '/preview/pdf'
          ? pdfPreviewError(error.message, error.status)
          : json({ error: error.message }, error.status,
            { 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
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

    const publicReadMatch = url.pathname.match(/^\/api\/public\/([^/]+)(?:\/boards\/([^/]+)|\/files\/([^/]+)(\/preview(?:\/pdf)?)?)?$/);
    if (publicReadMatch) {
      const token = safeDecodeURIComponent(publicReadMatch[1]);
      if (!publicTokenIsValid(token)) return publicReadMatch[4] === '/preview/pdf'
        ? pdfPreviewError('Link was not found.', 404)
        : json({ error: 'Link was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { 'Referrer-Policy': 'no-referrer' });
      const cookieToken = parseCookies(request.headers.get('cookie'))[publicLinkCookieName(token)];
      const sessionHash = cookieToken ? hashPublicLinkSessionToken(cookieToken) : null;
      const passwordStatus = publicLinkPasswordStatus(token);
      if (passwordStatus.status === 'invalid') return publicReadMatch[4] === '/preview/pdf'
        ? pdfPreviewError('Link was not found.', 404)
        : json({ error: 'Link was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      if (passwordStatus.status === 'protected' && !publicLinkSessionIsValid(token, sessionHash)) {
        return publicReadMatch[4] === '/preview/pdf'
          ? pdfPreviewError('A password is required.', 401, { code: 'PUBLIC_LINK_PASSWORD_REQUIRED' })
          : json({ error: 'A password is required.', code: 'PUBLIC_LINK_PASSWORD_REQUIRED' }, 401, { 'Referrer-Policy': 'no-referrer' });
      }
      const boardId = publicReadMatch[2] ? safeDecodeURIComponent(publicReadMatch[2]) : undefined;
      const itemId = publicReadMatch[3] ? safeDecodeURIComponent(publicReadMatch[3]) : undefined;
      if ((publicReadMatch[2] && (!boardId || !publicBoardIsInScope(token, boardId)))
          || (publicReadMatch[3] && (!itemId || !publicFileIsInScope(token, itemId)))) {
        return publicReadMatch[4] === '/preview/pdf'
          ? pdfPreviewError('File was not found.', 404)
          : json({ error: publicReadMatch[2] ? 'Board was not found.' : 'File was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      }
      try {
        if (publicReadMatch[3]) {
          if (publicReadMatch[4] === '/preview/pdf') {
            const result = await getPublicPdfPreview(token, itemId, sessionHash);
            if (!result) {
              if (publicFileIsInScope(token, itemId) && publicLinkPasswordStatus(token).status === 'protected'
                  && !publicLinkSessionIsValid(token, sessionHash)) {
                return pdfPreviewError('A password is required.', 401, { code: 'PUBLIC_LINK_PASSWORD_REQUIRED' });
              }
              return pdfPreviewError('File was not found.', 404);
            }
            return pdfPreviewResponse(result);
          }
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
      } catch (error: any) {
        if (error?.status === 413) return publicReadMatch[4] === '/preview/pdf'
          ? pdfPreviewError(error.message, 413)
          : json({ error: error.message }, 413,
            { 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
        if (itemId && (error?.status === 404 || error?.status === 401)
            && publicFileIsInScope(token, itemId)
            && publicLinkPasswordStatus(token).status === 'protected'
            && !publicLinkSessionIsValid(token, sessionHash)) {
          return publicReadMatch[4] === '/preview/pdf'
            ? pdfPreviewError('A password is required.', 401, { code: 'PUBLIC_LINK_PASSWORD_REQUIRED' })
            : json({ error: 'A password is required.', code: 'PUBLIC_LINK_PASSWORD_REQUIRED' }, 401, { 'Referrer-Policy': 'no-referrer' });
        }
        if (publicReadMatch[4] === '/preview/pdf' && error?.status === 404) {
          return pdfPreviewError('File was not found.', 404);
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
      const pathId = safeDecodeURIComponent((sharedCloneMatch || ownerCloneMatch)![1]);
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
      } catch (error: any) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    if (url.pathname === '/api/board-templates') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { 'Cache-Control': 'no-store' });
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401, { 'Cache-Control': 'no-store' });
      return json({ templates: listOwnerBoardTemplates(user.user_id) }, 200, { 'Cache-Control': 'no-store' });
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
        const result: any = getTrashPurgePlan(user.user_id, { kind: 'mine' });
        if (result?.error) return json({ error: result.error }, result.status || 400, { 'Cache-Control': 'no-store' });
        return json(result, 200, { 'Cache-Control': 'no-store' });
      } catch (error: any) {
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
          || Object.keys(parsed.body).some(key => !['fingerprint', 'intentId'].includes(key))
          || !Object.hasOwn(parsed.body, 'fingerprint') || typeof parsed.body.fingerprint !== 'string'
          || Object.hasOwn(parsed.body, 'intentId') && typeof parsed.body.intentId !== 'string') {
        return json({ error: 'Invalid trash purge request.' }, 400, { 'Cache-Control': 'no-store' });
      }
      try {
        return json(emptyTrash(user.user_id, { kind: 'mine' }, parsed.body.fingerprint,
          parsed.body.intentId ?? null), 200, { 'Cache-Control': 'no-store' });
      } catch (error: any) {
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
          const result: any = getTrashPurgePlan(user.user_id, scope);
          if (result?.error) return json({ error: result.error }, result.status || 400, { 'Cache-Control': 'no-store' });
          return json(result, 200, { 'Cache-Control': 'no-store' });
        } catch (error: any) {
          if (error?.status) return json({ error: error.message }, error.status, { 'Cache-Control': 'no-store' });
          throw error;
        }
      }
      const parsed = await readJson(request, MAX_REQUEST_BYTES);
      if (parsed.error) return json({ error: parsed.error }, parsed.status, { 'Cache-Control': 'no-store' });
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401, { 'Cache-Control': 'no-store' });
      if (!parsed.body || typeof parsed.body !== 'object' || Array.isArray(parsed.body)
          || Object.keys(parsed.body).some(key => !['fingerprint', 'intentId'].includes(key))
          || !Object.hasOwn(parsed.body, 'fingerprint') || typeof parsed.body.fingerprint !== 'string'
          || Object.hasOwn(parsed.body, 'intentId') && typeof parsed.body.intentId !== 'string') {
        return json({ error: 'Invalid trash purge request.' }, 400, { 'Cache-Control': 'no-store' });
      }
      try {
        return json(emptyTrash(user.user_id, scope, parsed.body.fingerprint,
          parsed.body.intentId ?? null), 200, { 'Cache-Control': 'no-store' });
      } catch (error: any) {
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

    const editorLinkMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/editor-link$/);
    if (editorLinkMatch) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const boardKey = safeDecodeURIComponent(editorLinkMatch[1]);
      if (!boardKey || validateBoardId(boardKey)) return json({ error: 'Board was not found.' }, 404);
      const boardId = boardKey === 'home'
        ? db.query("SELECT id FROM boards_v2 WHERE owner_user_id = ? AND kind = 'home'").get(user.user_id)?.id
        : boardKey;
      if (!boardId) return json({ error: 'Board was not found.' }, 404);
      if (request.method === 'GET') {
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        const result = getOwnerEditorLink(user.user_id, boardId);
        return result ? json(result, 200, { 'Cache-Control': 'no-store' }) : json({ error: 'Board was not found.' }, 404);
      }
      if (request.method === 'PUT') {
        const parsed = await readJson(request);
        if (parsed.error) return json({ error: parsed.error }, parsed.status);
        if (!parsed.body || Array.isArray(parsed.body) || Object.keys(parsed.body).length !== 1
            || parsed.body.enabled !== true) return json({ error: 'A boolean enabled value is required.' }, 400);
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        const result = enableOwnerEditorLink(user.user_id, boardId);
        return result ? json(result, 200, { 'Cache-Control': 'no-store' }) : json({ error: 'Board was not found.' }, 404);
      }
      if (request.method === 'DELETE') {
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        const result = disableOwnerEditorLink(user.user_id, boardId);
        return result ? json(result, 200, { 'Cache-Control': 'no-store' }) : json({ error: 'Board was not found.' }, 404);
      }
      return json({ error: 'Method not allowed.' }, 405);
    }

    if (url.pathname === '/api/editor-links/accept' && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (isRateLimited(`accept-editor-link:${user.user_id}`)) return json({ error: 'Too many attempts. Try again later.' }, 429);
      const parsed = await readJson(request, 1024);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const token = typeof parsed.body?.token === 'string' ? parsed.body.token : '';
      const requestedBoardId = parsed.body?.boardId === undefined ? null : boundedString(parsed.body.boardId, 128);
      if (parsed.body?.boardId !== undefined && !requestedBoardId) return json({ error: 'Editor link is invalid or disabled.' }, 400);
      if (Object.keys(parsed.body || {}).some(key => !['token', 'boardId'].includes(key))) return json({ error: 'Invalid request.' }, 400);
      const result: any = acceptEditorLink(user.user_id, token, requestedBoardId,
        () => Boolean(getCurrentSessionUser(request, user.user_id)));
      if (result.status === 'unauthorized') return json({ error: 'Unauthorized' }, 401);
      if (result.status === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      if (result.status !== 'ok') return json({ error: 'Editor link is invalid or disabled.' }, 400);
      publishReferenceAccessChanges(user.user_id);
      return json({ ok: true, boardId: result.boardId });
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
        const body = parsed.body;
        const keys = body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body) : [];
        const updateEnabled = keys.length === 1 && keys[0] === 'enabled' && typeof body.enabled === 'boolean';
        const updateDownloadLinks = keys.length === 1 && keys[0] === 'showDownloadLinks' && typeof body.showDownloadLinks === 'boolean';
        const updateFeedback = keys.length === 1 && keys[0] === 'publishedFeedbackEnabled' && typeof body.publishedFeedbackEnabled === 'boolean';
        if (!updateEnabled && !updateDownloadLinks && !updateFeedback) return json({ error: 'A boolean enabled, showDownloadLinks, or publishedFeedbackEnabled value is required.' }, 400);
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        const result = updateEnabled
          ? setOwnerPublicLink(user.user_id, decoded, body.enabled)
          : updateDownloadLinks
            ? setOwnerPublicLinkShowDownloadLinks(user.user_id, decoded, body.showDownloadLinks)
            : setOwnerPublishedFeedbackEnabled(user.user_id, decoded, body.publishedFeedbackEnabled);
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

    const originalBoardLocationMatch = url.pathname.match(/^\/api\/board-references\/([^/]+)\/original-location$/);
    if (originalBoardLocationMatch) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
      const targetBoardId = safeDecodeURIComponent(originalBoardLocationMatch[1]);
      if (!targetBoardId || validateBoardId(targetBoardId)) {
        return json({ error: 'The original board is not available.' }, 404, { 'Cache-Control': 'no-store' });
      }
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const location = resolveBoardReferenceLocation({ db, actorId: user.user_id, targetBoardId, getAccess: getBoardAccess });
      return location
        ? json(location, 200, { 'Cache-Control': 'no-store' })
        : json({ error: 'The original board is not available.' }, 404, { 'Cache-Control': 'no-store' });
    }

    const assigneesMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/assignees$/);
    if (assigneesMatch && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const decoded = safeDecodeURIComponent(assigneesMatch[1]);
      if (decoded === null) return json({ error: 'Invalid board id encoding.' }, 400);
      const boardIdError = validateBoardId(decoded);
      if (boardIdError) return json({ error: boardIdError }, 400);
      const assignees = listBoardAssignees(user.user_id, decoded);
      if (!assignees) return json({ error: 'Board was not found.' }, 404);
      return json({ assignees }, 200, { 'Cache-Control': 'no-store' });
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
      const members = rows.map(member => ({
        ...member,
        effectiveRole: getBoardAccess(member.userId, access.boardId)?.role || null
      }));
      const pending = db.query(`SELECT id, email, role, expires_at AS expiresAt, created_at AS createdAt FROM board_invites
        WHERE board_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND datetime(expires_at) > datetime('now') ORDER BY created_at`).all(access.boardId);
      const inheritedMembers = listInheritedBoardMembers(user.user_id, access.boardId);
      return json({ members, pendingInvites: pending, inheritedMembers: inheritedMembers || [] }, 200, { 'Cache-Control': 'no-store' });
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
      const token = createId(11);
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const inviteId = createId();
      const created = db.transaction(() => {
        const currentAccess = resolveBoardForUser(user.user_id, decoded);
        if (!currentAccess || currentAccess.role !== 'owner') return 'forbidden';
        if (currentAccess.readOnly) return 'readonly';
        const inviteUser = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
        db.query("UPDATE board_invites SET revoked_at = CURRENT_TIMESTAMP WHERE board_id = ? AND email = ? AND accepted_at IS NULL AND revoked_at IS NULL").run(access.boardId, email);
        db.query(`INSERT INTO board_invites (id, board_id, email, invited_user_id, role, token_hash, invited_by, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '+7 days'))`).run(inviteId, access.boardId, email, inviteUser?.id || null, role, tokenHash, user.user_id);
        return 'ok';
      }).immediate();
      if (created === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      if (created !== 'ok') return json({ error: 'Forbidden' }, 403);
      return json({ ok: true, inviteId, inviteToken: token, sharedBoardId: access.boardId });
    }

    const invitationEmailMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/invitations\/([^/]+)\/send-email$/);
    if (invitationEmailMatch && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const boardKey = safeDecodeURIComponent(invitationEmailMatch[1]);
      const inviteId = safeDecodeURIComponent(invitationEmailMatch[2]);
      if (!boardKey || !inviteId) return json({ error: 'Invitation is invalid or expired.' }, 404);
      let access = resolveBoardForUser(user.user_id, boardKey);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (access.readOnly) return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!parsed.body || typeof parsed.body !== 'object' || Array.isArray(parsed.body)
          || Object.keys(parsed.body).some(key => key !== 'token')) {
        return json({ error: 'Invalid request.' }, 400);
      }
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      access = resolveBoardForUser(user.user_id, boardKey);
      if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (access.readOnly) return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      if (isRateLimited(`invite-email-owner:${user.user_id}`)) {
        return json({ error: 'Too many invitation email attempts. Try again later.' }, 429);
      }
      const rawToken = parsed.body?.token;
      if (typeof rawToken !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(rawToken)) {
        return json({ error: 'Invitation is invalid or expired.' }, 404);
      }
      const tokenHash = createHash('sha256').update(rawToken).digest('hex');
      const invitation = db.query(`SELECT id, board_id AS boardId, email, role
        FROM board_invites
        WHERE id = ? AND board_id = ? AND token_hash = ? AND accepted_at IS NULL
          AND revoked_at IS NULL AND datetime(expires_at) > datetime('now')`)
        .get(inviteId, access.boardId, tokenHash);
      if (!invitation) return json({ error: 'Invitation is invalid or expired.' }, 404);
      if (isRateLimited(`invite-email-invitation:${inviteId}`)) {
        return json({ error: 'Too many invitation email attempts. Try again later.' }, 429);
      }
      if (!inviteEmailEnabled) {
        return json({ error: 'Invitation email is not configured.' }, 503);
      }
      const board = db.query('SELECT title FROM boards_v2 WHERE id = ?').get(access.boardId);
      const inviter = db.query('SELECT email, first_name AS firstName, last_name AS lastName FROM users WHERE id = ?').get(user.user_id);
      const inviterName = [inviter?.firstName, inviter?.lastName].filter(Boolean).join(' ').trim() || inviter?.email || 'A Milaboard user';
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const currentAccess = resolveBoardForUser(user.user_id, boardKey);
      if (!currentAccess || currentAccess.role !== 'owner') return json({ error: 'Forbidden' }, 403);
      if (currentAccess.readOnly) return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      const currentInvitation = db.query(`SELECT email, role
        FROM board_invites
        WHERE id = ? AND board_id = ? AND token_hash = ? AND accepted_at IS NULL
          AND revoked_at IS NULL AND datetime(expires_at) > datetime('now')`)
        .get(inviteId, currentAccess.boardId, tokenHash);
      if (!currentInvitation) return json({ error: 'Invitation is invalid or expired.' }, 404);
      let submitted = false;
      try {
        submitted = await sendBoardInviteEmail({
          email: currentInvitation.email,
          token: rawToken,
          boardId: currentAccess.boardId,
          boardTitle: board?.title,
          role: currentInvitation.role,
          inviterName
        });
      } catch {
        // Keep transport details out of the response.
      }
      const stillPending = db.query(`SELECT 1 FROM board_invites
        WHERE id = ? AND board_id = ? AND token_hash = ? AND accepted_at IS NULL
          AND revoked_at IS NULL AND datetime(expires_at) > datetime('now')`)
        .get(inviteId, currentAccess.boardId, tokenHash);
      if (!stillPending) {
        return json({ error: 'The invitation changed during email delivery. The email may have been sent.' }, 409);
      }
      if (!submitted) return json({ error: 'Email delivery could not be confirmed. Check the invitation status before you retry.' }, 502);
      return json({ ok: true, emailSubmitted: true });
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
        if (!currentAccess || currentAccess.role !== 'owner') return { status: 'forbidden' };
        if (currentAccess.readOnly) return { status: 'readonly' };
        const removed = db.query(`UPDATE board_members SET revoked_at = CURRENT_TIMESTAMP
          WHERE board_id = ? AND user_id = ? AND revoked_at IS NULL`).run(currentAccess.boardId, memberId);
        if (!removed.changes) return { status: 'ok', removed: false, effectiveRole: null };
        revokePendingMemberInvites(currentAccess.boardId, memberId);
        return {
          status: 'ok',
          removed: true,
          effectiveRole: getBoardAccess(memberId, currentAccess.boardId)?.role || null
        };
      }).immediate();
      if (revoked.status === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      if (revoked.status !== 'ok') return json({ error: 'Forbidden' }, 403);
      if (revoked.removed) publishReferenceAccessChanges(memberId);
      return json({ ok: true, removed: revoked.removed, effectiveRole: revoked.effectiveRole });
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
        if (updated.changes) {
          revokePendingMemberInvites(currentAccess.boardId, memberId);
        }
        return updated.changes ? {
          status: 'ok',
          directRole: role,
          effectiveRole: getBoardAccess(memberId, currentAccess.boardId)?.role || null
        } : { status: 'missing' };
      }).immediate();
      if (result.status === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      if (result.status === 'forbidden') return json({ error: 'Forbidden' }, 403);
      if (result.status === 'missing') return json({ error: 'Member was not found.' }, 404);
      publishReferenceAccessChanges(memberId);
      return json({ ok: true, directRole: result.directRole, effectiveRole: result.effectiveRole });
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
      } catch (error: any) {
        if (error.message === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
        if (error.message === 'invalid') {
          const editorLinkResult: any = acceptEditorLink(user.user_id, token, requestedBoardId,
            () => Boolean(getCurrentSessionUser(request, user.user_id)));
          if (editorLinkResult.status === 'unauthorized') return json({ error: 'Unauthorized' }, 401);
          if (editorLinkResult.status === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
          if (editorLinkResult.status === 'ok') {
            publishReferenceAccessChanges(user.user_id);
            return json({ ok: true, boardId: editorLinkResult.boardId });
          }
          return json({ error: 'Invite is invalid or expired.' }, 400);
        }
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
      const decoded = safeDecodeURIComponent((operationsMatch || sharedOperationsMatch)![1]);
      if (decoded === null) return json({ error: 'Invalid board id encoding.' }, 400);
      try {
        return json(applyBoardOperations(user.user_id, decoded, parsed.body, { shared: Boolean(sharedOperationsMatch) }));
      } catch (error: any) {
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

    return serveStatic(url.pathname, { sensitive: url.searchParams.has('p') });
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

const adminServer = startAdminServer();
if (adminServer) console.log(`Milaboard admin panel listening on http://${config.adminHost}:${config.adminPort}`);

startBackupScheduler();
finalizeRestore();
