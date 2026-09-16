import { BOARD_ITEM_TYPE_SET, canBeColumnCard } from '../../shared/domain/itemTypes.js';
import { MAX_BOARD_DATA_BYTES, MAX_ITEM_DATA_BYTES } from '../validation.js';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const asMap = (value) => value instanceof Map ? value : new Map(Object.entries(value || {}));
const fail = (message) => {
  const error = new Error(message);
  /** @type {Error & { status?: number }} */
  const typedError = error;
  typedError.status = 409;
  throw typedError;
};

const cardsOf = (item) => item.type === 'column' ? (item.data?.cards || []) : [];

/**
 * Validate the complete item graph for the affected account and derive board
 * metadata from board cards. This function is deliberately storage agnostic.
 * `itemsByBoard` contains final, legacy-facing item arrays keyed by board id.
 * `boards` contains final board records keyed by id (or an object with id,
 * kind, parentBoardId, and title fields). The returned parent/title values can
 * be applied by the repository in the same transaction as item writes.
 * @param {{itemsByBoard?: Map<string, unknown[]>|Record<string, unknown[]>, boards?: Map<string, Record<string, unknown>>|Record<string, Record<string, unknown>>, shortcutTargets?: Set<string>}} [input]
 */
export const validateOperationGraph = ({ itemsByBoard = new Map(), boards = new Map(), shortcutTargets = new Set() } = {}) => {
  const itemSets = asMap(itemsByBoard);
  const boardRecords = asMap(boards);
  const knownBoards = new Set(boardRecords.keys());
  const globalItems = new Map();
  const topLevelByBoard = new Map();
  const boardPlacements = new Map();
  const derivedBoards = new Map();
  const dataBytesByBoard = new Map();

  for (const [boardId, rawItems] of itemSets) {
    if (!knownBoards.has(boardId)) fail(`Board ${boardId} was not found.`);
    if (!Array.isArray(rawItems)) fail(`Items for board ${boardId} must be an array.`);
    const topLevel = new Set();
    topLevelByBoard.set(boardId, topLevel);
    for (const item of rawItems) {
      if (!isObject(item) || typeof item.id !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(item.id)) fail('Invalid board item.');
      if (!BOARD_ITEM_TYPE_SET.has(item.type) || !isObject(item.data)) fail(`Invalid item ${item.id}.`);
      if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) fail(`Invalid coordinates for ${item.id}.`);
      const itemDataBytes = Buffer.byteLength(JSON.stringify(item.data), 'utf8');
      if (itemDataBytes > MAX_ITEM_DATA_BYTES) fail(`Item ${item.id} contains too much data.`);
      const totalDataBytes = (dataBytesByBoard.get(boardId) || 0) + itemDataBytes;
      dataBytesByBoard.set(boardId, totalDataBytes);
      if (totalDataBytes > MAX_BOARD_DATA_BYTES) fail(`Board ${boardId} item data is too large.`);
      if (globalItems.has(item.id)) fail(`Duplicate item ID: ${item.id}.`);
      globalItems.set(item.id, { item, boardId, embedded: false });
      topLevel.add(item.id);
      if (item.type === 'column' && item.data.cards !== undefined && !Array.isArray(item.data.cards)) {
        fail(`Column cards must be an array in ${item.id}.`);
      }
      for (const card of cardsOf(item)) {
        if (!isObject(card) || typeof card.id !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(card.id) || !BOARD_ITEM_TYPE_SET.has(card.type) || !isObject(card.data)) {
          fail(`Invalid column card in ${item.id}.`);
        }
        if (!canBeColumnCard(card) || card.data.cards !== undefined) fail(`Invalid column card type in ${item.id}.`);
        if (globalItems.has(card.id)) fail(`Duplicate item ID: ${card.id}.`);
        globalItems.set(card.id, { item: card, boardId, containerId: item.id, embedded: true });
        if (card.type === 'board') {
          if (boardPlacements.has(card.id)) fail(`Board ${card.id} appears more than once.`);
          boardPlacements.set(card.id, boardId);
        }
      }
      if (item.type === 'board') {
        if (boardPlacements.has(item.id)) fail(`Board ${item.id} appears more than once.`);
        boardPlacements.set(item.id, boardId);
      }
    }
  }

  for (const [boardId, rawItems] of itemSets) {
    const topLevel = topLevelByBoard.get(boardId);
    for (const item of rawItems) {
      if (item.type !== 'arrow') continue;
      for (const endpoint of ['startId', 'endId']) {
        const target = item.data?.[endpoint];
        if (target !== null && target !== undefined && !topLevel.has(target)) {
          fail(`Arrow ${item.id} points outside board ${boardId}.`);
        }
      }
    }
  }

  for (const [id, parentId] of boardPlacements) {
    const board = boardRecords.get(id);
    if (!board) fail(`Nested board ${id} was not found.`);
    const parent = boardRecords.get(parentId);
    if (!parent) {
      fail(`Board ${id} cannot be nested in ${parentId}.`);
    }
    derivedBoards.set(id, {
      ...board,
      parentBoardId: parentId,
      title: globalItems.get(id).item.data?.label || board.title || 'Board'
    });
  }

  for (const [id, board] of boardRecords) {
    if (board.kind === 'home' || board.kind === 'unsorted') {
      if (boardPlacements.has(id)) fail(`Special board ${id} cannot be nested.`);
      derivedBoards.set(id, { ...board, parentBoardId: null });
    } else if (!derivedBoards.has(id)) {
      // A board card removed from the final graph is detached. The caller can
      // persist this as a parent change in the same transaction.
      derivedBoards.set(id, { ...board, parentBoardId: null });
    }
  }

  for (const [id, board] of derivedBoards) {
    const seen = new Set([id]);
    let parentId = board.parentBoardId;
    while (parentId) {
      if (seen.has(parentId)) fail(`Board move would create a cycle at ${id}.`);
      seen.add(parentId);
      const parent = derivedBoards.get(parentId);
      if (!parent) fail(`Parent board ${parentId} was not found.`);
      parentId = parent.parentBoardId;
    }
  }

  for (const target of shortcutTargets) {
    if (!knownBoards.has(target)) fail(`Shortcut target board ${target} was not found.`);
  }
  for (const { item } of globalItems.values()) {
    if (item.type === 'shortcut' && !knownBoards.has(item.data?.targetBoardId)) {
      fail(`Shortcut target board ${item.data?.targetBoardId || ''} was not found.`);
    }
  }

  return {
    boards: derivedBoards,
    itemIds: new Set(globalItems.keys()),
    boardPlacements,
    topLevelByBoard
  };
};

export const flattenBoardItems = (items = []) => items.flatMap((item) => [item, ...cardsOf(item)]);
