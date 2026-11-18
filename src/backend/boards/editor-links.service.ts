import { randomBytes } from 'node:crypto';
import { db } from '../database/connection';
import { getBoardAccess } from './access.service';
import { revokePendingMemberInvites } from './invite-lifecycle.service';

const tokenPattern = /^ed1_[A-Za-z0-9_-]{43}$/;
const boardForOwner = (userId: any, boardId: any) => {
  const access = getBoardAccess(userId, boardId);
  if (!access || access.role !== 'owner' || access.trashed || access.readOnly) return null;
  const board = db.query('SELECT id, owner_user_id, kind FROM boards_v2 WHERE id = ?').get(boardId);
  return board?.kind === 'board' ? board : null;
};

const ownerAction = db.transaction((userId, boardId, action) => {
  const board = boardForOwner(userId, boardId);
  if (!board) return null;
  const current = db.query('SELECT token, revoked_at FROM board_editor_links WHERE board_id = ?').get(boardId);
  if (action === 'read') return current && !current.revoked_at
    ? { enabled: true, token: current.token, boardId: board.id } : { enabled: false, boardId: board.id };
  if (action === 'disable') {
    if (current && !current.revoked_at) db.query(`UPDATE board_editor_links
      SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE board_id = ?`).run(boardId);
    return { enabled: false, boardId: board.id };
  }
  if (current && !current.revoked_at) return { enabled: true, token: current.token, boardId: board.id };
  const token = `ed1_${randomBytes(32).toString('base64url')}`;
  db.query(`INSERT INTO board_editor_links(board_id, token, revoked_at)
    VALUES (?, ?, NULL) ON CONFLICT(board_id) DO UPDATE SET token = excluded.token,
    revoked_at = NULL, updated_at = CURRENT_TIMESTAMP`).run(boardId, token);
  return { enabled: true, token, boardId: board.id };
});

export const getOwnerEditorLink = (userId: any, boardId: any) => ownerAction.immediate(userId, boardId, 'read');
export const enableOwnerEditorLink = (userId: any, boardId: any) => ownerAction.immediate(userId, boardId, 'enable');
export const disableOwnerEditorLink = (userId: any, boardId: any) => ownerAction.immediate(userId, boardId, 'disable');

export const acceptEditorLink = (userId: any, token: any, requestedBoardId: any, currentSession: any) => {
  if (typeof token !== 'string' || !tokenPattern.test(token)) return { status: 'invalid' };
  let boardId;
  const result = db.transaction(() => {
    if (typeof currentSession !== 'function' || !currentSession()) return { status: 'unauthorized' };
    const link = db.query('SELECT board_id FROM board_editor_links WHERE token = ? AND revoked_at IS NULL').get(token);
    if (!link || (requestedBoardId !== null && requestedBoardId !== link.board_id)) return { status: 'invalid' };
    const board = db.query("SELECT id, owner_user_id, kind FROM boards_v2 WHERE id = ? AND owner_user_id IS NOT NULL").get(link.board_id);
    if (!board || board.kind !== 'board') return { status: 'invalid' };
    const ownerAccess = getBoardAccess(board.owner_user_id, board.id);
    if (!ownerAccess || ownerAccess.role !== 'owner' || ownerAccess.trashed || ownerAccess.readOnly) return { status: 'readonly' };
    const current = db.query('SELECT role, revoked_at FROM board_members WHERE board_id = ? AND user_id = ?').get(board.id, userId);
    if (board.owner_user_id !== userId) {
      if (current && !current.revoked_at && current.role === 'editor') {
        // Keep an existing editor grant unchanged.
      } else {
        db.query(`INSERT INTO board_members (board_id, user_id, role, added_by)
          VALUES (?, ?, 'editor', ?)
          ON CONFLICT(board_id, user_id) DO UPDATE SET role = 'editor', added_by = excluded.added_by, revoked_at = NULL`)
          .run(board.id, userId, board.owner_user_id);
        revokePendingMemberInvites(board.id, userId);
      }
    }
    boardId = board.id;
    return { status: 'ok' };
  }).immediate();
  return result.status === 'ok' ? { ...result, boardId } : result;
};
