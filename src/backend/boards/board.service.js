import { DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON, getBoardTitle, getColumnTitle } from '../../shared/domain/containerContent.js';
import { getAncestorRows, listBoardItems, resolveOwnedBoard } from './board.repository.js';
import { getBoardAccess } from './access.service.js';
import { db } from '../database/connection.js';
import { getBoardAttachmentMetadata } from '../files/attachment.service.js';
import { collectFileItemIds } from '../../shared/domain/attachmentReferences.js';
import { containerMode, isColumnContainer } from './container-mode.js';
import { getBoardReferenceMetadata } from './content-counts.repository.js';
import { collectBoardReferenceIds } from '../../shared/domain/boardReferences.js';
import { parseBoardBackground } from '../../shared/domain/boardBackground.js';
import { getEffectiveBoardColorPalette } from '../../shared/domain/boardDefaultColorPalette.js';

const parseData = (value) => {
  try { return JSON.parse(value); } catch { return {}; }
};

const getBreadcrumbs = (board, userId) => {
  const home = db.query("SELECT id FROM boards_v2 WHERE owner_user_id = ? AND kind = 'home'").get(userId);
  if (!home) throw new Error('The owner Home board is missing from the current database.');
  const crumbs = [{ id: home.id, title: 'Home', color: null, icon: 'home' }];
  if (board.kind === 'home') return crumbs;
  for (const row of getAncestorRows(board.id, userId)) {
    const data = parseData(row.data);
    crumbs.push({ id: row.id, title: isColumnContainer(row) ? getColumnTitle(data.title ?? data.label) : getBoardTitle(data.label), color: data.color || DEFAULT_BOARD_COLOR, icon: data.icon || DEFAULT_BOARD_ICON });
  }
  return crumbs;
};

export const getBoardPayload = db.transaction((requestedBoardId, userId) => {
  const board = resolveOwnedBoard(db, requestedBoardId, userId);
  if (!board) return null;
  const items = listBoardItems(board.id, userId);
  const fileItemIds = collectFileItemIds(items);
  const attachments = getBoardAttachmentMetadata(db, board.id, fileItemIds);
  const referencedBoardIds = collectBoardReferenceIds(items);
  const operationEpoch = db.query('SELECT value FROM operation_epoch WHERE id=1').get()?.value || null;
  const access = getBoardAccess(userId, board.id);
  return { boardId: board.id, kind: board.kind, containerMode: containerMode(board), isTemplate: Boolean(board.is_template), background: parseBoardBackground(board.background_json), defaultColorPalette: getEffectiveBoardColorPalette(board.default_color_palette_json, board.created_at), revision: board.revision, historyFloor: board.history_floor, operationEpoch, ownerUserId: userId,
    breadcrumbs: getBreadcrumbs(board, userId), ...getBoardReferenceMetadata(db, referencedBoardIds, userId), items, attachments,
    sharedBoardId: board.id, accessRole: 'owner', createdAt: board.created_at,
    trashed: Boolean(access?.trashed), readOnly: Boolean(access?.readOnly) };
});
