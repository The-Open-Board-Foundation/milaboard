import { isSharedBoardShortcut } from '../../shared/domain/sharedBoardShortcut';
import { storedContainerTitle } from '../../shared/domain/containerContent';
import { BOARD_ITEM_TYPE_SET, canBeColumnCard } from '../../shared/domain/itemTypes';
import { hasValidItemSection, itemSection } from '../../shared/domain/itemSections';
import { MAX_BOARD_DATA_BYTES, MAX_ITEM_DATA_BYTES } from '../validation';
import { containerMode, isColumnContainer, isContainerPlacement } from './container-mode';

const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const asMap = (value: any) => value instanceof Map ? value : new Map<any, any>(Object.entries(value || {}));
const fail = (message: any) => {
  const error = new Error(message);
  const typedError: any = error;
  typedError.status = 409;
  throw typedError;
};

const cardsOf = (item: any) => item.type === 'column' ? (item.data?.cards || []) : [];

type GraphMap = Map<any, any>;

type ItemGraphIndex = {
  globalItems: GraphMap;
  topLevelByBoard: GraphMap;
  sectionByBoardItem: GraphMap;
  boardPlacements: GraphMap;
};

function validateContainerRecords(boardRecords: GraphMap, itemSets: GraphMap, unavailableTargets: Set<any>) {
  for (const [id, board] of boardRecords) {
    if (!['board', 'column'].includes(containerMode(board)) || (board.kind === 'home' && isColumnContainer(board))) {
      fail(`Invalid container mode for ${id}.`);
    }
    if (isColumnContainer(board)) {
      if ((itemSets.get(id)?.length ?? 0) !== 0) fail(`Column container ${id} cannot contain board items.`);
      unavailableTargets.add(id);
    }
  }
}

function indexTopLevelItem(item: any, boardId: string, topLevel: Set<any>, index: ItemGraphIndex, dataBytesByBoard: GraphMap, itemDataBytes?: (item: any) => number) {
  const { globalItems, sectionByBoardItem } = index;
  if (!isObject(item) || typeof item.id !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(item.id)) fail('Invalid board item.');
  if (!hasValidItemSection(item)) fail(`Invalid section for item ${item.id}.`);
  if (!BOARD_ITEM_TYPE_SET.has(item.type) || !isObject(item.data)) fail(`Invalid item ${item.id}.`);
  if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) fail(`Invalid coordinates for ${item.id}.`);
  const bytes = itemDataBytes ? itemDataBytes(item) : Buffer.byteLength(JSON.stringify(item.data), 'utf8');
  if (bytes > MAX_ITEM_DATA_BYTES) fail(`Item ${item.id} contains too much data.`);
  const totalDataBytes = (dataBytesByBoard.get(boardId) || 0) + bytes;
  dataBytesByBoard.set(boardId, totalDataBytes);
  if (totalDataBytes > MAX_BOARD_DATA_BYTES) fail(`Board ${boardId} item data is too large.`);
  if (globalItems.has(item.id)) fail(`Duplicate item ID: ${item.id}.`);
  globalItems.set(item.id, { item, boardId, embedded: false });
  sectionByBoardItem.set(`${boardId}\u0000${item.id}`, itemSection(item));
  topLevel.add(item.id);
}

function validateColumnCard(card: any, columnId: string) {
  if (isObject(card) && Object.hasOwn(card, 'section')) fail(`Column cards do not have a section in ${columnId}.`);
  if (!isObject(card) || typeof card.id !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(card.id) || !BOARD_ITEM_TYPE_SET.has(card.type) || !isObject(card.data)) {
    fail(`Invalid column card in ${columnId}.`);
  }
  if (!canBeColumnCard(card) || card.data.cards !== undefined) fail(`Invalid column card type in ${columnId}.`);
}

function indexColumnCards(item: any, boardId: string, { globalItems, sectionByBoardItem, boardPlacements }: ItemGraphIndex) {
  if (item.type === 'column' && item.data.cards !== undefined && !Array.isArray(item.data.cards)) {
    fail(`Column cards must be an array in ${item.id}.`);
  }
  for (const card of cardsOf(item)) {
    validateColumnCard(card, item.id);
    if (globalItems.has(card.id)) fail(`Duplicate item ID: ${card.id}.`);
    globalItems.set(card.id, { item: card, boardId, containerId: item.id, embedded: true });
    sectionByBoardItem.set(`${boardId}\u0000${card.id}`, itemSection(item));
    if (card.type === 'board' && !isSharedBoardShortcut(card)) {
      if (boardPlacements.has(card.id)) fail(`Board ${card.id} appears more than once.`);
      boardPlacements.set(card.id, boardId);
    }
  }
}

function indexItems(itemSets: GraphMap, knownBoards: Set<any>, boardRecords: GraphMap, index: ItemGraphIndex, itemDataBytes?: (item: any) => number) {
  const { topLevelByBoard, boardPlacements } = index;
  const dataBytesByBoard = new Map<any, any>();
  for (const [boardId, rawItems] of itemSets) {
    if (!knownBoards.has(boardId)) fail(`Board ${boardId} was not found.`);
    if (!Array.isArray(rawItems)) fail(`Items for board ${boardId} must be an array.`);
    const topLevel = new Set<any>();
    topLevelByBoard.set(boardId, topLevel);
    for (const item of rawItems) {
      indexTopLevelItem(item, boardId, topLevel, index, dataBytesByBoard, itemDataBytes);
      indexColumnCards(item, boardId, index);
      if ((item.type === 'board' && !isSharedBoardShortcut(item)) || (item.type === 'column' && boardRecords.has(item.id))) {
        if (boardPlacements.has(item.id)) fail(`Board ${item.id} appears more than once.`);
        boardPlacements.set(item.id, boardId);
      }
    }
  }
}

function validateArrowEndpoints(itemSets: GraphMap, globalItems: GraphMap, sectionByBoardItem: GraphMap) {
  for (const [boardId, rawItems] of itemSets) {
    for (const item of rawItems) {
      if (item.type !== 'arrow') continue;
      for (const endpoint of ['startId', 'endId']) {
        const target = item.data?.[endpoint];
        if (target !== null && target !== undefined && globalItems.get(target)?.boardId !== boardId) {
          fail(`Arrow ${item.id} points outside board ${boardId}.`);
        }
        if (target !== null && target !== undefined
            && sectionByBoardItem.get(`${boardId}\u0000${target}`) !== itemSection(item)) {
          fail(`Arrow ${item.id} cannot cross item sections.`);
        }
      }
    }
  }
}

function deriveLivePlacements(boardPlacements: GraphMap, boardRecords: GraphMap, globalItems: GraphMap, derivedBoards: GraphMap) {
  for (const [id, parentId] of boardPlacements) {
    const board = boardRecords.get(id);
    if (!board) fail(`Nested board ${id} was not found.`);
    const placed = globalItems.get(id).item;
    if (!isContainerPlacement(placed, board)) fail(`Container ${id} has the wrong placement type.`);
    const parent = boardRecords.get(parentId);
    if (!parent) {
      fail(`Board ${id} cannot be nested in ${parentId}.`);
    }
    derivedBoards.set(id, {
      ...board,
      parentBoardId: parentId,
      title: storedContainerTitle(isColumnContainer(board) ? placed.data?.title : placed.data?.label)
    });
  }
}

function deriveTrashPlacements(trashAnchors: GraphMap, boardRecords: GraphMap, boardPlacements: GraphMap, derivedBoards: GraphMap) {
  const derivedTrashPlacements = new Map<any, any>();
  for (const [id, anchor] of trashAnchors) {
    const board = boardRecords.get(id);
    if (!board) fail(`Trash anchor board ${id} was not found.`);
    if (board.kind === 'home') fail(`Special board ${id} cannot be placed from trash.`);
    if (!isObject(anchor) || typeof anchor.parentBoardId !== 'string') fail(`Invalid trash anchor for board ${id}.`);
    if ((anchor.containerMode ?? 'board') !== containerMode(board)) fail(`Trash container ${id} has the wrong placement type.`);
    if (boardPlacements.has(id)) fail(`Board ${id} has both a live placement and a trash anchor.`);
    const parentId = anchor.parentBoardId;
    if (!boardRecords.has(parentId)) fail(`Trash anchor parent board ${parentId} was not found.`);
    derivedTrashPlacements.set(id, parentId);
    derivedBoards.set(id, {
      ...board,
      parentBoardId: parentId,
      title: storedContainerTitle(anchor.title ?? board.title)
    });
  }
  return derivedTrashPlacements;
}

function deriveUnplacedBoards(boardRecords: GraphMap, boardPlacements: GraphMap, derivedBoards: GraphMap, scoped: boolean) {
  for (const [id, board] of boardRecords) {
    if (board.kind === 'home') {
      if (boardPlacements.has(id)) fail(`Special board ${id} cannot be nested.`);
      derivedBoards.set(id, { ...board, parentBoardId: null });
    } else if (!derivedBoards.has(id)) {
      if (scoped) {
        derivedBoards.set(id, { ...board });
        continue;
      }
      if (isColumnContainer(board)) fail(`Column container ${id} has no live or trash placement.`);
      // A board card removed from the final graph is detached. The caller can
      // persist this as a parent change in the same transaction.
      derivedBoards.set(id, { ...board, parentBoardId: null });
    }
  }
}

function validateBoardParents(derivedBoards: GraphMap) {
  const resolvedParents = new Set<any>();
  for (const [id] of derivedBoards) {
    if (resolvedParents.has(id)) continue;
    const path: any[] = [];
    const pathSet = new Set<any>();
    let currentId = id;
    while (currentId && !resolvedParents.has(currentId)) {
      if (pathSet.has(currentId)) fail(`Board move would create a cycle at ${id}.`);
      path.push(currentId);
      pathSet.add(currentId);
      const current = derivedBoards.get(currentId);
      if (!current) fail(`Parent board ${currentId} was not found.`);
      const parentId = current.parentBoardId;
      if (parentId && !derivedBoards.has(parentId)) fail(`Parent board ${parentId} was not found.`);
      currentId = parentId;
    }
    for (const pathId of path) resolvedParents.add(pathId);
  }
}

const isMissingShortcutTarget = (knownBoards: Set<any>, boardRecords: GraphMap, target: any) =>
  !knownBoards.has(target) || isColumnContainer(boardRecords.get(target));

function validateShortcutTargets(knownBoards: Set<any>, boardRecords: GraphMap, globalItems: GraphMap, shortcutTargets: Set<any>, unavailableTargets: Set<any>, externalShortcutTargets: Set<any>, unavailableShortcutItemIds: Set<any>) {
  for (const target of shortcutTargets) {
    if (isMissingShortcutTarget(knownBoards, boardRecords, target)) fail(`Shortcut target board ${target} was not found.`);
  }
  for (const { item } of globalItems.values()) {
    if (item.type === 'shortcut' && isMissingShortcutTarget(knownBoards, boardRecords, item.data?.targetBoardId)
        && !unavailableTargets.has(item.data?.targetBoardId)
        && !externalShortcutTargets.has(item.data?.targetBoardId)
        && !unavailableShortcutItemIds.has(item.id)) {
      fail(`Shortcut target board ${item.data?.targetBoardId || ''} was not found.`);
    }
  }
}

/**
 * Validate the complete item graph for the affected account and derive board
 * metadata from board cards. This function is deliberately storage agnostic.
 * `itemsByBoard` contains final item arrays with canonical board and item IDs.
 * `boards` contains final board records keyed by id (or an object with id,
 * kind, parentBoardId, and title fields). The returned parent/title values can
 * be applied by the repository in the same transaction as item writes.
 */
export const validateOperationGraph = ({ itemsByBoard = new Map<any, any>(), boards = new Map<any, any>(), shortcutTargets = new Set<any>(), externalShortcutTargets = new Set<any>(), unavailableShortcutTargets = new Set<any>(), unavailableShortcutItemIds = new Set<any>(), trashPlacements = new Map<any, any>(), scoped = false, itemDataBytes }: {itemsByBoard?: Map<string, unknown[]>|Record<string, unknown[]>, boards?: Map<string, Record<string, unknown>>|Record<string, Record<string, unknown>>, shortcutTargets?: Set<string>, externalShortcutTargets?: Set<string>, unavailableShortcutTargets?: Set<string>, unavailableShortcutItemIds?: Set<string>, trashPlacements?: Map<string, {parentBoardId: string, title?: string, containerMode?: string}>|Record<string, {parentBoardId: string, title?: string, containerMode?: string}>, scoped?: boolean, itemDataBytes?: (item: any) => number} = {}) => {
  const itemSets = asMap(itemsByBoard);
  const boardRecords = asMap(boards);
  const trashAnchors = asMap(trashPlacements);
  const knownBoards = new Set<any>(boardRecords.keys());
  const globalItems = new Map<any, any>();
  const topLevelByBoard = new Map<any, any>();
  const sectionByBoardItem = new Map<any, any>();
  const boardPlacements = new Map<any, any>();
  const derivedBoards = new Map<any, any>();
  const unavailableTargets = new Set<any>(unavailableShortcutTargets);
  validateContainerRecords(boardRecords, itemSets, unavailableTargets);
  indexItems(itemSets, knownBoards, boardRecords, { globalItems, topLevelByBoard, sectionByBoardItem, boardPlacements }, itemDataBytes);

  validateArrowEndpoints(itemSets, globalItems, sectionByBoardItem);
  deriveLivePlacements(boardPlacements, boardRecords, globalItems, derivedBoards);
  const derivedTrashPlacements = deriveTrashPlacements(trashAnchors, boardRecords, boardPlacements, derivedBoards);
  deriveUnplacedBoards(boardRecords, boardPlacements, derivedBoards, scoped);
  validateBoardParents(derivedBoards);
  validateShortcutTargets(knownBoards, boardRecords, globalItems, shortcutTargets, unavailableTargets, externalShortcutTargets, unavailableShortcutItemIds);

  return {
    boards: derivedBoards,
    itemIds: new Set<any>(globalItems.keys()),
    boardPlacements,
    trashPlacements: derivedTrashPlacements,
    topLevelByBoard
  };
};
