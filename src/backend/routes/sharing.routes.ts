import { createHash } from 'node:crypto';
import { createId } from '../../shared/id';
import { getCurrentSessionUser, getSessionUser } from '../auth/session.service';
import { db } from '../database/connection';
import { readJson, safeDecodeURIComponent } from '../http/request';
import { json } from '../http/responses';
import { validateEmail } from '../validation';
import { getBoardAccess, isShareable, listInheritedBoardMembers, resolveBoardForUser } from '../boards/access.service';
import { acceptEditorLink } from '../boards/editor-links.service';
import { inviteEmailEnabled, sendBoardInviteEmail } from '../boards/invite-email.service';
import { publishReferenceAccessChanges } from '../boards/realtime';
import { createBoardInvite, revokeBoardMember, revokeBoardInvite, changeBoardMemberRole, acceptBoardInvite } from '../boards/sharing.service';

const boundedString = (value: any, max = 128) => typeof value === 'string' && value.length <= max ? value : null;

export async function handleSharingRoutes(request: Request, url: URL, isRateLimited: (key: string) => boolean) {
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
    const created = createBoardInvite(user, decoded, access, email, role, tokenHash, inviteId);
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
    if (!inviteEmailEnabled()) {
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
    const revoked = revokeBoardMember(user, boardKey, memberId);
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
    const revoked = revokeBoardInvite(user, boardKey, inviteId);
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
    const result = changeBoardMemberRole(user, boardKey, memberId, role);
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
      acceptedBoardId = acceptBoardInvite(user.user_id, hash, requestedBoardId);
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

}
