import { integrationsStore } from '../integrations/integrations-instance';
import { db } from '../database/connection';
import { insertAccountInto } from './account-insert';
import { revokePendingUnboundInvitesForEmail } from '../boards/invite-lifecycle.service';
import { queueOwnerAttachmentCleanup } from '../files/attachment.service';

export const insertAccount = (account: any) => insertAccountInto(db, account);

// Keep account and dependent data removal in one atomic transaction.
export const deleteAccountData = db.transaction((userId: any, guard?: any) => {
  if (guard && !guard()) return null;
  const user = db.query('SELECT email FROM users WHERE id = ?').get(userId);
  const searchRecipients = db.query(`SELECT DISTINCT member.user_id
    FROM board_members member
    JOIN boards_v2 board ON board.id = member.board_id
    WHERE board.owner_user_id = ? AND member.revoked_at IS NULL AND member.user_id != ?`)
    .all(userId, userId).map((row: any) => row.user_id);
  if (user) revokePendingUnboundInvitesForEmail(user.email);
  queueOwnerAttachmentCleanup(db, userId);
  db.query('DELETE FROM sessions WHERE user_id = ?').run(userId);
  db.query('DELETE FROM users WHERE id = ?').run(userId);
  integrationsStore().deleteUserIntegrations(userId);
  return { searchRecipients };
});
