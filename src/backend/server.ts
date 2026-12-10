import { githubWebhookPath } from '../shared/api/routes';
import { handleGitHubWebhook } from './integrations/github-webhook.service';
import { handleIntegrationsRoutes } from './routes/integrations.routes';
import { resolveGitUrlForUser } from './integrations/integration.service';
import { parseGitUrl } from './integrations/git/registry';
import { IntegrationError } from './integrations/github-http';
import { handleAuthRoutes } from './routes/auth.routes';
import { isIP } from 'node:net';
import { createRateLimiter } from './http/rateLimit';
import { initializeServerStorage } from './database/connection';
import { randomBytes } from 'node:crypto';
import { DEFAULT_SETTINGS, normalizeSettings } from '../shared/domain/settings';
import { validateBoardId, validateEmail, validateFirstName } from './validation';
import { config } from './config';
import { db } from './database/connection';
import {
  BOARD_OPERATION_PROTOCOL_VERSION
} from '../shared/config/boardProtocol';
import { readJson, safeDecodeURIComponent } from './http/request';
import { requireProtocolVersion } from './http/router';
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
  googleRedirectUri,
  googleSignInEnabled,
  safeAuthReturnTo,
  startGoogleAuthorization
} from './auth/google-oauth';
import {
  appleLinkTicketCookie,
  appleRedirectUri,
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
import { createCloneManifest } from './boards/board-clone.service';
import { createBoardTemplatesService } from './boards/board-templates.service';
import { getOwnerBoardTrash, getPersonalTrash, getSharedBoardTrash, getTrashItemPreview } from './boards/trash.service';
import { emptyTrash, getTrashPurgePlan } from './boards/trash-purge.service';
import { startTrashRetention } from './boards/trash-retention';
import { startTaskReminderNotifications } from './boards/task-reminder-notifications';
import { getLabelUsage } from './search/search.service';
import { handleAccountRoutes } from './routes/account.routes';
import { handleBoardRoutes } from './routes/boards.routes';
import { handleClipperRoutes, isAllowedClipperOrigin, isClipperPath } from './routes/clipper.routes';
import { handleSearchRoutes } from './routes/search.routes';
import { handleNotificationRoutes } from './routes/notifications.routes';
import { getMentionCandidates } from './boards/mention-candidates.service';
import { createLabel, deleteLabel, listLabels, updateLabel } from './labels/label-catalog.service';
import { getSyncedNoteLocations } from './boards/synced-note-locations.service';
import { resolveBoardReferenceLocation } from './boards/board-reference-location.service';
import {
  getBoardNotificationPreference, setBoardNotificationPreference
} from './boards/board-notifications';
import { recordBoardView } from './search/search.repository';
import {
  attachmentDisposition, removeOwnerAttachmentFiles
} from './files/attachment.service';
import { applyOwnerPreviewFeedbackOperations, ensureOperationEpoch, startMutationRetention } from './boards/operation.service';
import { getBoardAccess, getSharedBoardPayload, listBoardAssignees, listSharedBoards, resolveBoardForUser } from './boards/access.service';
import {
  getOwnerPublicLink, setOwnerPublicLink, setOwnerPublicLinkShowDownloadLinks, setOwnerPublishedFeedbackEnabled,
  setOwnerPublicLinkPassword,
  getOwnerPublishPreviewPayload, getOwnerPublishPreviewFileForDownload,
  getOwnerPublishPreviewFilePreview, getOwnerPublishPreviewPdf
} from './boards/public-links.service';
import { getOwnerEditorLink, enableOwnerEditorLink, disableOwnerEditorLink, acceptEditorLink } from './boards/editor-links.service';
import { revokePendingUnboundInvitesForEmail } from './boards/invite-lifecycle.service';
import { handleSharingRoutes } from './routes/sharing.routes';
import { handlePublicLinkRoutes } from './routes/public-links.routes';
import { handleFileRoutes } from './routes/files.routes';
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
await initializeServerStorage();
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
  if (request.method === 'POST' && url.pathname === githubWebhookPath) return true;
  if (isClipperPath(url.pathname)) {
    return isAllowedClipperOrigin(request.headers.get('origin'), requestHost, configuredOrigin, developmentOrigins, isProduction);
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
startMutationRetention();
startTaskReminderNotifications();

const parseSettings = (value: any) => {
  try {
    return normalizeSettings(JSON.parse(value || '{}'));
  } catch {
    return normalizeSettings();
  }
};

const { isLimited: isRateLimited, clear: clearRateLimit } = createRateLimiter(5 * 60_000, 10, 10_000);
// Set only when a trusted proxy replaces this header on every request.
const trustedProxyIpHeader = (Bun.env.MILABOARD_TRUSTED_PROXY_IP_HEADER || '').trim();
const clientIp = (request: Request, server: any) => {
  const forwarded = trustedProxyIpHeader ? request.headers.get(trustedProxyIpHeader)?.trim() : '';
  return (forwarded && isIP(forwarded) ? forwarded : server.requestIP(request)?.address) || 'unknown';
};
const boundedString = (value: any, max = 128) => typeof value === 'string' && value.length <= max ? value : null;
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
  const origin = googleSignInEnabled() ? new URL(googleRedirectUri()).origin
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
  const origin = appleSignInEnabled() ? new URL(appleRedirectUri()).origin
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
  const origin = new URL(appleRedirectUri()).origin;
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

    const clipperResponse = await handleClipperRoutes(request, url, {
      config,
      clientIp: () => clientIp(request, server),
      isRateLimited,
      clearRateLimit
    });
    if (clipperResponse) return clipperResponse;

    const searchResponse = handleSearchRoutes(request, url);
    if (searchResponse) return searchResponse;
    const notificationResponse = await handleNotificationRoutes(request, url);
    if (notificationResponse) return notificationResponse;

    if (url.pathname === '/api/webhooks/github') return handleGitHubWebhook(request);

    const integrationsResponse = await handleIntegrationsRoutes(request, url, isRateLimited);
    if (integrationsResponse) return integrationsResponse;

    const accountResponse = await handleAccountRoutes(request, url);
    if (accountResponse) return accountResponse;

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
        googleLoginEnabled: googleSignInEnabled(),
        appleLoginEnabled: appleSignInEnabled(),
        boardOperationProtocol: BOARD_OPERATION_PROTOCOL_VERSION,
        passwordResetEnabled: passwordResetEnabled()
      });
    }

    const authResponse = await handleAuthRoutes(request, url, { DEFAULT_SETTINGS, adminStore, appleCallbackDestination, appleLinkCompletionDestination, appleLinkTicketCookie, appleRedirectUri, appleSignInEnabled, attachIdentity, boundedString, buildAuthPayload, clearAppleLinkTicketCookie, clearAppleStateCookie, clearGoogleStateCookie, clearRateLimit, clearSessionCookie, clientIp, config, confirmPasswordReset, consumeAppleLinkCompletion, createAppleLinkCompletion, createSession, currentUtcTimestamp, db, finishAppleAuthorization, finishGoogleAuthorization, getCurrentSessionUser, getIdentityForSubject, getSessionHash, getSessionUser, googleCallbackDestination, googleSignInEnabled, insertAccount, isIdentityUserLocked, isPasswordResetTokenValid, isRateLimited, json, jsonWithCookie, loginWithIdentity, oauthRegistrationAllowed, parseCookies, passwordResetEnabled, randomBytes, readAppleFormPost, readJson, registrationMode, requestPasswordReset, revalidateConnections, safeAppleReturnTo, safeAuthReturnTo, sendPasswordResetEmail, server, startAppleAuthorization, startGoogleAuthorization, validateEmail, validateFirstName });
    if (authResponse) return authResponse;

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
        const preview = parseGitUrl(body.url)
          ? await resolveGitUrlForUser(user.user_id, body.url)
          : await fetchLinkPreview(body.url);
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        return json(preview);
      } catch (error: any) {
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        if (error instanceof LinkPreviewError || error instanceof IntegrationError) return json({ error: error.message }, error.status);
        console.error('Link preview request failed.');
        return json({ error: 'This link preview could not be loaded.' }, 422);
      } finally {
        releaseLinkPreviewRequest(user.user_id);
      }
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
      if (!appleSignInEnabled()) return json({ error: 'Apple sign-in is unavailable.' }, 503);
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

    if (url.pathname === '/api/account/google' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      return json({ googleLinked: isIdentityLinked(user.user_id, 'google') });
    }

    if (url.pathname === '/api/account/google/link/start' && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user || !getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      if (!googleSignInEnabled()) return json({ error: 'Google sign-in is unavailable.' }, 503);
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

    const fileResponse = await handleFileRoutes(request, url, { pdfPreviewError, pdfPreviewResponse });
    if (fileResponse) return fileResponse;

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
      const protocolError = requireProtocolVersion(request, { 'Referrer-Policy': 'no-referrer' });
      if (protocolError) return protocolError;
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

    const publicLinkResponse = await handlePublicLinkRoutes(request, url, {
      clientIp: () => clientIp(request, server), isRateLimited, clearRateLimit, pdfPreviewError, pdfPreviewResponse
    });
    if (publicLinkResponse) return publicLinkResponse;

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

    const sharingResponse = await handleSharingRoutes(request, url, isRateLimited);
    if (sharingResponse) return sharingResponse;

    const boardResponse = await handleBoardRoutes(request, url);
    if (boardResponse) return boardResponse;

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
