import { ITEM_TYPES } from './itemTypes';

export const EMPTY_CONTENT_COUNTS = Object.freeze({ boardCount: 0, cardCount: 0, fileCount: 0 });

const CARD_TYPES = new Set<unknown>([
  ITEM_TYPES.DRAW,
  ITEM_TYPES.COLOR,
  ITEM_TYPES.DOCUMENT,
  ITEM_TYPES.LINK,
  ITEM_TYPES.NOTE,
  ITEM_TYPES.TABLE,
  ITEM_TYPES.TODO
]);

export const getContentTypeCounts = (type: unknown) => {
  if (type === ITEM_TYPES.BOARD || type === ITEM_TYPES.SHORTCUT) return { boardCount: 1, cardCount: 0, fileCount: 0 };
  if (type === ITEM_TYPES.FILE) return { boardCount: 0, cardCount: 0, fileCount: 1 };
  if (CARD_TYPES.has(type)) return { boardCount: 0, cardCount: 1, fileCount: 0 };
  return EMPTY_CONTENT_COUNTS;
};

const add = (counts: { boardCount: number; cardCount: number; fileCount: number }, type: unknown) => {
  const contribution = getContentTypeCounts(type);
  counts.boardCount += contribution.boardCount;
  counts.cardCount += contribution.cardCount;
  counts.fileCount += contribution.fileCount;
};

export const getContentCounts = (items: unknown) => {
  const counts = { boardCount: 0, cardCount: 0, fileCount: 0 };
  if (!Array.isArray(items)) return counts;
  for (const item of items) {
    if (item?.type === ITEM_TYPES.COLUMN) {
      if (Array.isArray(item.data?.cards)) {
        for (const card of item.data.cards) add(counts, card?.type);
      }
    } else {
      add(counts, item?.type);
    }
  }
  return counts;
};

const countPhrase = (count: number, singular: string, plural: string) => `${count} ${count === 1 ? singular : plural}`;


export const formatContentCounts = (counts: {boardCount?: number, cardCount?: number, fileCount?: number}|null = EMPTY_CONTENT_COUNTS) => {
  const boardCount = Number.isSafeInteger(counts?.boardCount) && counts!.boardCount! >= 0 ? counts!.boardCount : 0;
  const cardCount = Number.isSafeInteger(counts?.cardCount) && counts!.cardCount! >= 0 ? counts!.cardCount : 0;
  const fileCount = Number.isSafeInteger(counts?.fileCount) && counts!.fileCount! >= 0 ? counts!.fileCount : 0;
  const parts: string[] = [];
  if (boardCount) parts.push(countPhrase(boardCount, 'board', 'boards'));
  if (cardCount) parts.push(countPhrase(cardCount, 'card', 'cards'));
  if (fileCount) parts.push(countPhrase(fileCount, 'file', 'files'));
  return parts.length ? parts.join(', ') : '0 cards';
};
