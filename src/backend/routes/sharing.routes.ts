import { deliverFederatedBoardShare } from '../auth/federation-inbox.service';
import { federationAccount } from '../auth/federation-account';
import { getFederationConfig, isFederationDomainAllowed } from '../auth/federation-config';
import { parseFederatedHandle } from '../auth/federation-handles';
import { createLogger } from '../utils/logger';
import { createHash } from 'node:crypto';
import { BOARD_INVITE_TOKEN_LENGTH, isBoardInviteToken, isEditorLinkToken } from '../../shared/api/invitationToken';
import { createId } from '../../shared/id';
import { getCurrentSessionUser, getSessionUser } from '../auth/session.service';
import { db } from '../database/connection';
import { readJson, safeDecodeURIComponent } from '../http/request';
import { json } from '../http/responses';
import { getBoardAccess, isShareable, listInheritedBoardMembers, resolveBoardForUser } from '../boards/access.service';
import { acceptEditorLink } from '../boards/editor-links.service';
import { inviteEmailEnabled, isBoardInviteEmail, sendBoardInviteEmail } from '../boards/invite-email.service';
import { publishReferenceAccessChanges } from '../boards/realtime';
import { createBoardInvite, revokeBoardMember, revokeBoardInvite, changeBoardMemberRole, acceptBoardInvite } from '../boards/sharing.service';

const logger = createLogger('sharing');

const boundedString = (value: any, max = 128) => typeof value === 'string' && value.length <= max ? value : null;

function resolveWritableSharingBoard(userId: string, boardKey: string | null) {
  const access = boardKey && resolveBoardForUser(userId, boardKey);
  if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
  if (access.readOnly) return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
  return access;
}

function listMembers(request: Request, match: RegExpMatchArray) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const decoded = safeDecodeURIComponent(match[1]);
  const access = decoded && resolveBoardForUser(user.user_id, decoded);
  if (!access || access.role !== 'owner') return json({ error: 'Forbidden' }, 403);
  const rows = db.query(`SELECT m.user_id AS userId, u.email, u.first_name AS firstName, u.last_name AS lastName, m.role, m.created_at AS createdAt
    FROM board_members m JOIN users u ON u.id = m.user_id WHERE m.board_id = ? AND m.revoked_at IS NULL ORDER BY m.created_at`).all(access.boardId);
  const members = rows.map(member => ({
    ...member, ...federationAccount(member.userId, request),
    effectiveRole: getBoardAccess(member.userId, access.boardId)?.role || null
  }));
  const pending = db.query(`SELECT id, CASE WHEN invited_handle IS NULL THEN email END AS email,
    (SELECT account_type FROM users WHERE id = board_invites.invited_user_id) AS accountType,
    invited_handle AS federatedHandle, role, expires_at AS expiresAt, created_at AS createdAt FROM board_invites
    WHERE board_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND datetime(expires_at) > datetime('now') ORDER BY created_at`).all(access.boardId);
  const inheritedMembers = listInheritedBoardMembers(user.user_id, access.boardId);
  return json({
    members, pendingInvites: pending, inheritedMembers: (inheritedMembers || []).map(member => ({
      ...member, ...federationAccount(member.userId, request)
    })),
    invitationEmailAvailable: inviteEmailEnabled()
  });
}

type SessionUser = NonNullable<ReturnType<typeof getSessionUser>>;
type WritableSharingBoard = Exclude<ReturnType<typeof resolveWritableSharingBoard>, Response>;

function createInvitation(request: Request, user: SessionUser, decoded: string | null, access: WritableSharingBoard, body: any, isRateLimited: (key: string) => boolean) {
  const email = boundedString(body?.email, 254)?.trim().toLowerCase() || '';
  if (isRateLimited(`invite:${user.user_id}`)) return json({ error: 'Too many invitations. Try again later.' }, 429);
  const role = body?.role === undefined ? 'viewer' : body.role;
  if (!['viewer', 'editor'].includes(role)) return json({ error: 'Role must be viewer or editor.' }, 400);
  const federation = getFederationConfig();
  const parsed = parseFederatedHandle(boundedString(body?.federatedHandle, 320) || '', federation.allowLocalhost);
  if (body?.federatedHandle !== undefined && (body.email !== undefined || !parsed
      || !federation.enabled || !isFederationDomainAllowed(parsed.host.replace(/:[0-9]+$/, '')))) {
    return json({ error: 'A single valid federated handle is required.' }, 400);
  }
  const handle = parsed ? parsed.handle + '@' + parsed.host : null;
  if (!handle && !isBoardInviteEmail(email)) return json({ error: 'A single valid email address is required.' }, 400);
  const token = createId(BOARD_INVITE_TOKEN_LENGTH);
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const inviteId = createId();
  const created = createBoardInvite(user, decoded, email, role, tokenHash, inviteId, handle, request);
  if (created === 'self') return json({ error: 'You already own this board and cannot invite yourself.' }, 409);
  if (created === 'direct-member') return json({ error: 'This person already has direct access. Change their role in Manage.' }, 409);
  if (created === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
  if (created !== 'ok') return json({ error: 'Forbidden' }, 403);
  if (handle) {
    void deliverFederatedBoardShare(request, user.user_id, access.boardId, handle, token)
      .catch(() => logger.warn('Federated board share delivery failed', { boardId: access.boardId }));
  }
  logger.info('Board invitation created', { boardId: access.boardId, role });
  return json({ ok: true, inviteId, inviteToken: token, sharedBoardId: access.boardId });
}

async function inviteMember(request: Request, match: RegExpMatchArray, isRateLimited: (key: string) => boolean) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const decoded = safeDecodeURIComponent(match[1]);
  let access = resolveWritableSharingBoard(user.user_id, decoded);
  if (access instanceof Response) return access;
  const board = db.query('SELECT * FROM boards_v2 WHERE id = ?').get(access.boardId);
  if (!isShareable(board)) return json({ error: 'This board cannot be shared.' }, 400);
  const parsed = await readJson(request); if (parsed.error) return json({ error: parsed.error }, parsed.status);
  if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
  access = resolveWritableSharingBoard(user.user_id, decoded);
  if (access instanceof Response) return access;
  return createInvitation(request, user, decoded, access, parsed.body, isRateLimited);
}

async function deliverPendingInvitation(request: Request, userId: string, boardKey: string, boardId: string, inviteId: string, rawToken: string, tokenHash: string) {
  const board = db.query('SELECT title FROM boards_v2 WHERE id = ?').get(boardId);
  const inviter = db.query('SELECT email, first_name AS firstName, last_name AS lastName FROM users WHERE id = ?').get(userId);
  const inviterName = [inviter?.firstName, inviter?.lastName].filter(Boolean).join(' ').trim() || inviter?.email || 'A Milaboard user';
  if (!getCurrentSessionUser(request, userId)) return json({ error: 'Unauthorized' }, 401);
  const currentAccess = resolveWritableSharingBoard(userId, boardKey);
  if (currentAccess instanceof Response) return currentAccess;
  const currentInvitation = db.query(`SELECT email, role
    FROM board_invites
    WHERE id = ? AND board_id = ? AND token_hash = ? AND invited_handle IS NULL AND accepted_at IS NULL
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
    WHERE id = ? AND board_id = ? AND token_hash = ? AND invited_handle IS NULL AND accepted_at IS NULL
      AND revoked_at IS NULL AND datetime(expires_at) > datetime('now')`)
    .get(inviteId, currentAccess.boardId, tokenHash);
  if (!stillPending) {
    return json({ error: 'The invitation changed during email delivery. The email may have been sent.' }, 409);
  }
  if (!submitted) return json({ error: 'Email delivery could not be confirmed. Check the invitation status before you retry.' }, 502);
  return json({ ok: true, emailSubmitted: true });
}

async function prepareInvitationDelivery(request: Request, userId: string, boardKey: string, boardId: string, inviteId: string, body: any, isRateLimited: (key: string) => boolean) {
  if (isRateLimited(`invite-email-owner:${userId}`)) {
    return json({ error: 'Too many invitation email attempts. Try again later.' }, 429);
  }
  const rawToken = body?.token;
  if (!isBoardInviteToken(rawToken)) {
    return json({ error: 'Invitation is invalid or expired.' }, 404);
  }
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  const invitation = db.query(`SELECT id, board_id AS boardId, email, role
    FROM board_invites
    WHERE id = ? AND board_id = ? AND token_hash = ? AND invited_handle IS NULL AND accepted_at IS NULL
      AND revoked_at IS NULL AND datetime(expires_at) > datetime('now')`)
    .get(inviteId, boardId, tokenHash);
  if (!invitation) return json({ error: 'Invitation is invalid or expired.' }, 404);
  if (isRateLimited(`invite-email-invitation:${inviteId}`)) {
    return json({ error: 'Too many invitation email attempts. Try again later.' }, 429);
  }
  if (!inviteEmailEnabled()) {
    return json({ error: 'Invitation email is not configured.' }, 503);
  }
  return deliverPendingInvitation(request, userId, boardKey, boardId, inviteId, rawToken, tokenHash);
}

async function sendInvitationEmail(request: Request, match: RegExpMatchArray, isRateLimited: (key: string) => boolean) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const boardKey = safeDecodeURIComponent(match[1]);
  const inviteId = safeDecodeURIComponent(match[2]);
  if (!boardKey || !inviteId) return json({ error: 'Invitation is invalid or expired.' }, 404);
  let access = resolveWritableSharingBoard(user.user_id, boardKey);
  if (access instanceof Response) return access;
  const parsed = await readJson(request);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  if (!parsed.body || typeof parsed.body !== 'object' || Array.isArray(parsed.body)
      || Object.keys(parsed.body).some(key => key !== 'token')) {
    return json({ error: 'Invalid request.' }, 400);
  }
  if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
  access = resolveWritableSharingBoard(user.user_id, boardKey);
  if (access instanceof Response) return access;
  return prepareInvitationDelivery(request, user.user_id, boardKey, access.boardId, inviteId, parsed.body, isRateLimited);
}

function removeMember(request: Request, match: RegExpMatchArray) {
  const user = getSessionUser(request); if (!user) return json({ error: 'Unauthorized' }, 401);
  const boardKey = safeDecodeURIComponent(match[1]); const memberId = safeDecodeURIComponent(match[2]);
  const access = resolveWritableSharingBoard(user.user_id, boardKey);
  if (access instanceof Response) return access;
  const revoked = revokeBoardMember(user, boardKey, memberId);
  if (revoked.status === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
  if (revoked.status !== 'ok') return json({ error: 'Forbidden' }, 403);
  if (revoked.removed) {
    logger.info('Direct board access revoked', { boardId: access.boardId });
    publishReferenceAccessChanges(memberId);
  }
  return json({ ok: true, removed: revoked.removed, effectiveRole: revoked.effectiveRole });
}

function removeInvite(request: Request, match: RegExpMatchArray) {
  const user = getSessionUser(request); if (!user) return json({ error: 'Unauthorized' }, 401);
  const boardKey = safeDecodeURIComponent(match[1]); const inviteId = safeDecodeURIComponent(match[2]);
  const access = resolveWritableSharingBoard(user.user_id, boardKey);
  if (access instanceof Response) return access;
  const revoked = revokeBoardInvite(user, boardKey, inviteId);
  if (revoked === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
  if (revoked !== 'ok') return json({ error: 'Forbidden' }, 403);
  logger.info('Board invitation revoked', { boardId: access.boardId });
  return json({ ok: true });
}

async function updateMemberRole(request: Request, match: RegExpMatchArray) {
  const user = getSessionUser(request); if (!user) return json({ error: 'Unauthorized' }, 401);
  const boardKey = safeDecodeURIComponent(match[1]); const memberId = safeDecodeURIComponent(match[2]);
  let access = resolveWritableSharingBoard(user.user_id, boardKey);
  if (access instanceof Response) return access;
  const parsed = await readJson(request); if (parsed.error) return json({ error: parsed.error }, parsed.status);
  if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
  access = resolveWritableSharingBoard(user.user_id, boardKey);
  if (access instanceof Response) return access;
  const role = parsed.body?.role;
  if (!['viewer', 'editor'].includes(role)) return json({ error: 'Role must be viewer or editor.' }, 400);
  const result = changeBoardMemberRole(user, boardKey, memberId, role);
  if (result.status === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
  if (result.status === 'forbidden') return json({ error: 'Forbidden' }, 403);
  if (result.status === 'missing') return json({ error: 'Member was not found.' }, 404);
  publishReferenceAccessChanges(memberId);
  logger.info('Board member role changed', { boardId: access.boardId, role });
  return json({ ok: true, directRole: result.directRole, effectiveRole: result.effectiveRole });
}

async function acceptInvite(request: Request, isRateLimited: (key: string) => boolean) {
  const user = getSessionUser(request); if (!user) return json({ error: 'Unauthorized' }, 401);
  if (isRateLimited(`accept-invite:${user.user_id}`)) return json({ error: 'Too many attempts. Try again later.' }, 429);
  const parsed = await readJson(request); if (parsed.error) return json({ error: parsed.error }, parsed.status);
  if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
  const token = parsed.body?.token;
  if (!isBoardInviteToken(token) && !isEditorLinkToken(token)) return json({ error: 'Invite is invalid or expired.' }, 400);
  const requestedBoardId = parsed.body?.boardId === undefined ? null : boundedString(parsed.body.boardId, 128);
  if (parsed.body?.boardId !== undefined && !requestedBoardId) return json({ error: 'Invite is invalid or expired.' }, 400);
  const hash = createHash('sha256').update(token).digest('hex');
  let acceptedBoardId;
  try {
    if (!isBoardInviteToken(token)) throw new Error('invalid');
    acceptedBoardId = acceptBoardInvite(user.user_id, hash, requestedBoardId, request);
  } catch (error: any) {
    if (error.message === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
    if (error.message === 'invalid') {
      const editorLinkResult: any = acceptEditorLink(user.user_id, token, requestedBoardId,
        () => Boolean(getCurrentSessionUser(request, user.user_id)));
      if (editorLinkResult.status === 'unauthorized') return json({ error: 'Unauthorized' }, 401);
      if (editorLinkResult.status === 'readonly') return json({ error: 'Sharing cannot be changed while this board is read-only.' }, 409);
      if (editorLinkResult.status === 'ok') {
        publishReferenceAccessChanges(user.user_id);
        logger.info('Editor link accepted', { boardId: editorLinkResult.boardId });
        return json({ ok: true, boardId: editorLinkResult.boardId });
      }
      return json({ error: 'Invite is invalid or expired.' }, 400);
    }
    throw error;
  }
  publishReferenceAccessChanges(user.user_id);
  logger.info('Board invitation accepted', { boardId: acceptedBoardId });
  return json({ ok: true, boardId: acceptedBoardId });
}

export async function handleSharingRoutes(request: Request, url: URL, isRateLimited: (key: string) => boolean) {
  const membersMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/members$/);
  if (membersMatch) {
    if (request.method === 'GET') return listMembers(request, membersMatch);
    if (request.method === 'POST') return inviteMember(request, membersMatch, isRateLimited);
  }

  const invitationEmailMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/invitations\/([^/]+)\/send-email$/);
  if (invitationEmailMatch && request.method === 'POST') {
    return sendInvitationEmail(request, invitationEmailMatch, isRateLimited);
  }

  const memberAction = url.pathname.match(/^\/api\/boards\/([^/]+)\/members\/([^/]+)$/);
  if (memberAction && request.method === 'DELETE') {
    return removeMember(request, memberAction);
  }

  const inviteAction = url.pathname.match(/^\/api\/boards\/([^/]+)\/invites\/([^/]+)$/);
  if (inviteAction?.[1] && request.method === 'DELETE') {
    return removeInvite(request, inviteAction);
  }

  if (memberAction && request.method === 'PATCH') {
    return updateMemberRole(request, memberAction);
  }

  if (url.pathname === '/api/invites/accept' && request.method === 'POST') {
    return acceptInvite(request, isRateLimited);
  }
}
