import { countChildren, getAncestorRows, getBoardNode, listBoardItems, replaceBoardItems } from './board.repository.js';
import { db } from '../database/connection.js';

const DEFAULT_BOARD_COLOR = '#dc9393';

const parseData = (value) => {
  try { return JSON.parse(value); } catch { return {}; }
};

const getBreadcrumbs = (boardId, userId) => {
  const crumbs = [{ id: 'home', title: 'Home', color: null, icon: 'home' }];
  if (boardId === 'home') return crumbs;
  for (const row of getAncestorRows(boardId, userId)) {
    const data = parseData(row.data);
    crumbs.push({ id: row.id, title: data.label || 'Board', color: data.color || DEFAULT_BOARD_COLOR, icon: data.icon || 'pen' });
  }
  if (crumbs.at(-1)?.id !== boardId) {
    const data = parseData(getBoardNode(boardId, userId)?.data);
    crumbs.push({ id: boardId, title: data.label || 'Board', color: data.color || DEFAULT_BOARD_COLOR, icon: data.icon || 'pen' });
  }
  return crumbs;
};

export const getBoardPayload = db.transaction((boardId, userId) => {
  const items = listBoardItems(boardId, userId);
  const referencedBoardIds = [];
  for (const item of items) {
    if (item.type === 'board') referencedBoardIds.push(item.id);
    if (item.type === 'shortcut') referencedBoardIds.push(item.data.targetBoardId);
    if (item.type === 'column') {
      for (const card of item.data.cards || []) {
        if (card.type === 'board') referencedBoardIds.push(card.id);
        if (card.type === 'shortcut') referencedBoardIds.push(card.data?.targetBoardId);
      }
    }
  }
  return { boardId, breadcrumbs: getBreadcrumbs(boardId, userId), childCounts: countChildren(referencedBoardIds, userId), items };
});

export const saveBoard = (boardId, userId, items) => {
  replaceBoardItems(boardId, userId, items);
  return getBoardPayload(boardId, userId);
};
