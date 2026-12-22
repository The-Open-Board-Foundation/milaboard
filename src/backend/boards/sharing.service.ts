import { deliverLocalBoardShare } from './shared-board-shortcuts';
import { publishBoardChanges } from './realtime';
import { federationAccount } from '../auth/federation-account';
import { resolveFederationIssuerOrigin } from '../auth/federation-config';
import { db } from '../database/connection';
import { getBoardAccess, resolveBoardForUser } from './access.service';
import { revokePendingMemberInvites } from './invite-lifecycle.service';

function findHandleOwner(handle: string, request: Request) {
  const [name, host] = handle.split('@');
  if (host === new URL(resolveFederationIssuerOrigin(request)).host) {
    return db.query("SELECT id FROM users WHERE account_type = 'local' AND handle = ?").get(name);
  }
  return db.query('SELECT user_id AS id FROM federated_identities WHERE handle = ? COLLATE NOCASE').get(handle);
}

export function createBoardInvite(user: any, decoded: any, email: any, role: any, tokenHash: any, inviteId: any, handle: string | null = null, request?: Request) {
  let homeId: string | null = null;
  const result = db.transaction(() => {
    const currentAccess = resolveBoardForUser(user.user_id, decoded);
    if (!currentAccess || currentAccess.role !== 'owner') return 'forbidden';
    if (currentAccess.readOnly) return 'readonly';
    const inviteUser = handle && request
      ? findHandleOwner(handle, request)
      : db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
    if (inviteUser?.id === user.user_id) return 'self';
    if (inviteUser && db.query('SELECT 1 FROM board_members WHERE board_id = ? AND user_id = ? AND revoked_at IS NULL')
      .get(currentAccess.boardId, inviteUser.id)) return 'direct-member';
    db.query("UPDATE board_invites SET revoked_at = CURRENT_TIMESTAMP WHERE board_id = ? AND invited_handle IS ? AND (? IS NOT NULL OR email = ?) AND accepted_at IS NULL AND revoked_at IS NULL")
      .run(currentAccess.boardId, handle, handle, email);
    db.query(`INSERT INTO board_invites (id, board_id, email, invited_handle, invited_user_id, role, token_hash, invited_by, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+7 days'))`)
      .run(inviteId, currentAccess.boardId, handle ? inviteId + '@invite.invalid' : email, handle, inviteUser?.id || null, role, tokenHash, user.user_id);
    if (inviteUser) homeId = deliverLocalBoardShare(inviteUser.id, currentAccess.boardId, user.user_id);
    return 'ok';
  }).immediate();
  if (homeId) publishBoardChanges([homeId]);
  return result;
}

export function revokeBoardMember(user: any, boardKey: any, memberId: any) {
  return db.transaction(() => {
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
}

export function revokeBoardInvite(user: any, boardKey: any, inviteId: any) {
  return db.transaction(() => {
    const currentAccess = boardKey && resolveBoardForUser(user.user_id, boardKey);
    if (!currentAccess || currentAccess.role !== 'owner') return 'forbidden';
    if (currentAccess.readOnly) return 'readonly';
    db.query('UPDATE board_invites SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND board_id = ? AND accepted_at IS NULL').run(inviteId, currentAccess.boardId);
    return 'ok';
  }).immediate();
}

export function changeBoardMemberRole(user: any, boardKey: any, memberId: any, role: any) {
  return db.transaction(() => {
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
}

export function acceptBoardInvite(userId: any, hash: any, requestedBoardId: any, request?: Request) {
  let homeId: string | null = null;
  const result = db.transaction(() => {
      const invite = db.query("SELECT * FROM board_invites WHERE token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL AND datetime(expires_at) > datetime('now')").get(hash);
      const currentUser = db.query('SELECT email FROM users WHERE id = ?').get(userId);
      if (!invite || (requestedBoardId !== null && requestedBoardId !== invite.board_id)
          || (invite.invited_user_id !== null && invite.invited_user_id !== userId)
          || !currentUser) throw new Error('invalid');
      if (invite.invited_handle !== null) {
        const handle = request && federationAccount(userId, request).federatedHandle;
        if (!handle || handle.toLowerCase() !== invite.invited_handle.toLowerCase()) throw new Error('invalid');
      } else if (String(currentUser.email).trim().toLowerCase() !== String(invite.email).trim().toLowerCase()) {
        throw new Error('invalid');
      }
      const board = db.query("SELECT id, owner_user_id, kind FROM boards_v2 WHERE id = ? AND owner_user_id IS NOT NULL").get(invite.board_id);
      if (!board || board.kind !== 'board' || !['viewer', 'editor'].includes(invite.role)) throw new Error('invalid');
      const ownerAccess = getBoardAccess(board.owner_user_id, board.id);
      if (!ownerAccess || ownerAccess.readOnly) throw new Error('readonly');
      const updated = db.query(`UPDATE board_invites
        SET invited_user_id = ?, accepted_at = CURRENT_TIMESTAMP
        WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL
          AND datetime(expires_at) > datetime('now')
          AND (invited_user_id IS NULL OR invited_user_id = ?)`)
        .run(userId, invite.id, userId);
      if (updated.changes !== 1) throw new Error('invalid');
      db.query('INSERT INTO board_members (board_id, user_id, role, added_by) VALUES (?, ?, ?, ?) ON CONFLICT(board_id, user_id) DO UPDATE SET role = excluded.role, revoked_at = NULL').run(invite.board_id, userId, invite.role, invite.invited_by);
      homeId = deliverLocalBoardShare(userId, invite.board_id, invite.invited_by);
      return invite.board_id;
  }).immediate();
  if (homeId) publishBoardChanges([homeId]);
  return result;
}
