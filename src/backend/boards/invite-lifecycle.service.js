import { db } from '../database/connection.js';

// Revoke invitations for the same account on this board. Email matching also
// handles invitations created before the account registered or changed email.
export const revokePendingMemberInvites = (boardId, memberId) => db.query(`
  UPDATE board_invites SET revoked_at = CURRENT_TIMESTAMP
  WHERE board_id = ? AND accepted_at IS NULL AND revoked_at IS NULL
    AND (invited_user_id = ? OR (invited_user_id IS NULL AND lower(trim(email)) = lower(trim(
      (SELECT email FROM users WHERE id = ?)
    ))))
`).run(boardId, memberId, memberId);

export const revokePendingUnboundInvitesForEmail = email => db.query(`
  UPDATE board_invites SET revoked_at = CURRENT_TIMESTAMP
  WHERE invited_user_id IS NULL AND accepted_at IS NULL AND revoked_at IS NULL
    AND lower(trim(email)) = lower(trim(?))
`).run(email);
