import { useCallback } from 'react';

import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../../shared/domain/itemSections';
import { keepRenderableArrows, keepSectionRenderableArrows, removeItems } from '../../../shared/domain/boardItems';
import { canBeColumnCard } from '../../../shared/domain/itemTypes';
import { sharedBoardPath } from '../../../shared/api/routes';
import { insertAtColumnDropSlot, type ColumnDropSlot } from '../canvas/interactions/geometry';
import { api } from '../../lib/api';
import { canEditPayload, prependUnsorted, sourceCanSave } from './useBoardReferenceToolbarDrop';

export interface MoveItemEntry {
  itemId: string;
  /** Column that holds the card, when the card is nested. */
  containerId?: string | null;
}

export interface MoveToBoardRequest {
  itemId?: string;
  /** Column that holds the card, when the card is nested. */
  containerId?: string | null;
  /** Batch of items to move in one atomic operation. */
  items?: MoveItemEntry[];
  /** Optional explicit source board when moving after cross-board navigation. */
  sourceBoardId?: string;
  sourceBoardKey?: string;
  boardId: string;
  section?: typeof SECTION_UNSORTED | typeof SECTION_CANVAS;
  /** Optional target canvas coordinates keyed by itemId when section is canvas. */
  canvasPositions?: Record<string, { x: number; y: number }>;
  /** Optional target column ID when dropping directly onto a column on the target board. */
  targetColumnId?: string | null;
  columnDropSlot?: ColumnDropSlot;
}

/** Find the item on a board, either top level or inside a column. */
function findMovable(items: any[], itemId: string, containerId: string | null | undefined) {
  if (containerId) {
    const column = items.find(item => item?.id === containerId && item.type === 'column');
    const card = column?.data?.cards?.find((candidate: any) => candidate?.id === itemId);
    return card && !column.data?.locked && !card.data?.locked ? { item: card, containerId } : null;
  }
  const item = items.find(candidate => candidate?.id === itemId);
  return item && !item.data?.locked ? { item, containerId: null } : null;
}

/** Collect every board ID inside the moved items, including boards nested in columns. */
export function collectMovedBoardIds(items: any[]): Set<string> {
  const boardIds = new Set<string>();
  for (const item of items || []) {
    if (!item) continue;
    if (item.type === 'board' && typeof item.id === 'string') boardIds.add(item.id);
    if (item.type === 'column' && Array.isArray(item.data?.cards)) {
      for (const card of item.data.cards) {
        if (card?.type === 'board' && typeof card.id === 'string') boardIds.add(card.id);
      }
    }
  }
  return boardIds;
}

function normalizeEntries(request: MoveToBoardRequest): MoveItemEntry[] {
  const raw = Array.isArray(request.items) && request.items.length > 0
    ? request.items
    : (request.itemId ? [{ itemId: request.itemId, containerId: request.containerId ?? null }] : []);
  const seen = new Set<string>();
  const normalized: MoveItemEntry[] = [];
  for (const entry of raw) {
    if (!entry?.itemId || seen.has(entry.itemId)) continue;
    seen.add(entry.itemId);
    normalized.push({ itemId: entry.itemId, containerId: entry.containerId ?? null });
  }
  return normalized;
}

function removeMovedFromSource(sourceItems: any[], liveFound: Array<{ item: any; containerId: string | null }>) {
  const topLevelRemovedIds = new Set<string>(
    liveFound.filter(entry => !entry.containerId).map(entry => entry.item.id)
  );
  const nestedRemovedByColumn = new Map<string, Set<string>>();
  for (const entry of liveFound) {
    if (!entry.containerId) continue;
    let ids = nestedRemovedByColumn.get(entry.containerId);
    if (!ids) {
      ids = new Set<string>();
      nestedRemovedByColumn.set(entry.containerId, ids);
    }
    ids.add(entry.item.id);
  }
  let next = topLevelRemovedIds.size > 0 ? removeItems(sourceItems, topLevelRemovedIds) : sourceItems;
  if (nestedRemovedByColumn.size > 0) {
    next = keepRenderableArrows(next.map(item => {
      const removedCards = nestedRemovedByColumn.get(item.id);
      if (!removedCards || item.type !== 'column') return item;
      return {
        ...item,
        data: {
          ...item.data,
          cards: (item.data.cards || []).filter((card: any) => !removedCards.has(card.id))
        }
      };
    }));
  }
  return next;
}

function toColumnCard(item: any) {
  const card = { ...item };
  delete card.x;
  delete card.y;
  delete card.section;
  return card;
}

type SameBoardDrop = {
  section: typeof SECTION_UNSORTED | typeof SECTION_CANVAS;
  canvasPositions?: Record<string, { x: number; y: number }>;
  targetColumnId: string | null;
  columnDropSlot?: ColumnDropSlot;
};

function moveToUnsorted(previous: any[], found: Array<{ item: any; containerId: string | null }>) {
  const toMove = found.filter(entry => entry.containerId || itemSection(entry.item) !== SECTION_UNSORTED);
  if (!toMove.length) return previous;
  const topLevelIds = new Set(toMove.filter(entry => !entry.containerId).map(entry => entry.item.id));
  // Filter top-level items directly so arrows to them are kept when they come back.
  let next = removeMovedFromSource(
    previous.filter(item => !topLevelIds.has(item?.id)),
    toMove.filter(entry => entry.containerId)
  );
  for (let index = toMove.length - 1; index >= 0; index -= 1) {
    const moved = { ...structuredClone(toMove[index].item), section: SECTION_UNSORTED, x: 0, y: 0 };
    next = prependUnsorted(next, moved);
  }
  return keepSectionRenderableArrows(next);
}

/** Apply a drop on the board the items already belong to. Returns the input array when nothing changes. */
function applySameBoardDrop(previous: any[], entries: MoveItemEntry[], drop: SameBoardDrop): any[] {
  const found: Array<{ item: any; containerId: string | null }> = [];
  for (const entry of entries) {
    const match = findMovable(previous, entry.itemId, entry.containerId);
    if (match) found.push(match);
  }
  if (!found.length) return previous;

  const targetColumn = drop.targetColumnId
    ? previous.find(item => item?.id === drop.targetColumnId && item.type === 'column')
    : null;
  if (drop.targetColumnId) {
    if (!targetColumn || targetColumn.data?.locked || found.length !== entries.length
        || !found.every(entry => canBeColumnCard(entry.item))) return previous;
    const toInsert = found.filter(entry => entry.containerId !== targetColumn.id);
    if (!toInsert.length) return previous;
    const cards = toInsert.map(entry => toColumnCard(structuredClone(entry.item)));
    return removeMovedFromSource(previous, toInsert).map(item => item.id === targetColumn.id
      ? { ...item, data: { ...item.data, cards: insertAtColumnDropSlot(item.data?.cards || [], cards, drop.columnDropSlot) } }
      : item);
  }

  if (drop.section === SECTION_UNSORTED) return moveToUnsorted(previous, found);

  const positionFor = (id: string) => {
    const pos = drop.canvasPositions?.[id];
    return pos && Number.isFinite(pos.x) && Number.isFinite(pos.y) ? pos : null;
  };
  const nested = found.filter(entry => entry.containerId);
  const topLevel = found.filter(entry => !entry.containerId && positionFor(entry.item.id));
  if (!nested.length && !topLevel.length) return previous;
  let next = nested.length ? removeMovedFromSource(previous, nested) : previous;
  if (topLevel.length) {
    next = next.map(item => {
      const pos = positionFor(item?.id);
      return pos ? { ...item, section: SECTION_CANVAS, x: pos.x, y: pos.y } : item;
    });
  }
  const placed = nested.map(({ item }) => {
    const pos = positionFor(item.id);
    return { ...structuredClone(item), section: SECTION_CANVAS, x: pos?.x ?? 0, y: pos?.y ?? 0 };
  });
  return placed.length ? [...next, ...placed] : next;
}

function resolveMoveBoardKey(view: any, operationCoordinator: any, stableId: string, shared: boolean) {
  if (view?.boardKey && view.stableBoardId === stableId
    && String(view.boardKey).startsWith('shared:') === shared) {
    return view.boardKey as string;
  }
  if (!shared) {
    const home = operationCoordinator.getBoard('home');
    const homeId = home?.payload?.boardId;
    if (home?.payload?.kind === 'home' && homeId && homeId === stableId) return 'home';
  }
  return shared ? `shared:${stableId}` : stableId;
}

/** Place moved items into the target board items as column cards, unsorted items, or canvas items. */
function placeMovedItems(targetItems: any[], movedItems: any[], drop: SameBoardDrop): any[] {
  const destinationColumn = drop.targetColumnId
    ? targetItems.find((item: any) => item?.id === drop.targetColumnId && item.type === 'column')
    : null;
  if (destinationColumn && movedItems.every(canBeColumnCard)) {
    const cardsToInsert = movedItems.map(toColumnCard);
    return targetItems.map((item: any) => item.id === destinationColumn.id
      ? { ...item, data: { ...item.data, cards: insertAtColumnDropSlot(item.data.cards || [], cardsToInsert, drop.columnDropSlot) } }
      : item);
  }
  if (drop.section === SECTION_UNSORTED) {
    let next = targetItems;
    for (let index = movedItems.length - 1; index >= 0; index -= 1) {
      const moved = movedItems[index];
      Object.assign(moved, { section: SECTION_UNSORTED, x: 0, y: 0 });
      next = prependUnsorted(next, moved);
    }
    return next;
  }
  for (const moved of movedItems) {
    const pos = drop.canvasPositions?.[moved.id];
    Object.assign(moved, {
      section: SECTION_CANVAS,
      x: Number.isFinite(pos?.x) ? pos!.x : 0,
      y: Number.isFinite(pos?.y) ? pos!.y : 0
    });
  }
  return [...targetItems, ...movedItems];
}

/** Write items to the open view when it shows the board, otherwise to the coordinator. */
function applyDropOnSourceBoard(operationCoordinator: any, setAllItems: any, entries: MoveItemEntry[], drop: SameBoardDrop) {
  const token = operationCoordinator.beginInteraction();
  try {
    setAllItems((previous: any[]) => applySameBoardDrop(previous, entries, drop));
  } finally {
    operationCoordinator.endInteraction(token);
  }
}

async function saveMoveOrRollback(operationCoordinator: any, targetKey: string, movedItems: any[], rollbackMove: () => void) {
  try {
    await operationCoordinator.flush();
  } catch (flushError) {
    rollbackMove();
    throw flushError;
  }
  const savedIds = collectSavedItemIds(operationCoordinator.getBoard(targetKey)?.payload?.items);
  const allArrived = movedItems.every(moved => savedIds.has(moved.id));
  if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending || !allArrived) {
    if (!allArrived) rollbackMove();
    throw new Error(operationCoordinator.error || 'The move was not saved.');
  }
}

function writeBoardItems(current: any, operationCoordinator: any, setAllItems: any, key: string, items: any[]) {
  if (current?.boardKey === key && current?.loadedBoardKey === key) setAllItems(items);
  else operationCoordinator.observeBoard(key, items);
}

function collectSavedItemIds(items: any) {
  const savedIds = new Set<string>();
  for (const candidate of items || []) {
    if (candidate?.id) savedIds.add(candidate.id);
    if (candidate?.type === 'column' && Array.isArray(candidate.data?.cards)) {
      for (const card of candidate.data.cards) {
        if (card?.id) savedIds.add(card.id);
      }
    }
  }
  return savedIds;
}

function getMoveSource(request: MoveToBoardRequest, currentView: any) {
  return {
    sourceBoardId: request.sourceBoardId || currentView.stableBoardId,
    shared: String(request.sourceBoardKey || currentView.boardKey || '').startsWith('shared:')
  };
}

/**
 * Move one or more items to another board of the same owner. Supports moving
 * from the currently open board or from a previously visited source board
 * (for example after a 2-second dwell navigation). The move is saved as one
 * atomic batch so IDs, data, and shared board state stay intact.
 */
export function useMoveToBoard({ stateRef, operationCoordinator, setAllItems, onNotice }: any) {
  return useCallback(async (request: MoveToBoardRequest) => {
    const {
      boardId,
      section = SECTION_UNSORTED,
      canvasPositions,
      targetColumnId = null,
      columnDropSlot
    } = request;
    const entries = normalizeEntries(request);
    const currentView = stateRef.current;
    const fail = (message: string) => { onNotice?.(message); return false; };
    if (!entries.length) return false;
    if (!sourceCanSave(currentView)) return fail('You cannot move items out of this board.');

    const { sourceBoardId, shared } = getMoveSource(request, currentView);
    // Map a stable board ID to the key the coordinator and the open view use for it.
    const resolveBoardKey = (stableId: string) => resolveMoveBoardKey(stateRef.current, operationCoordinator, stableId, shared);
    const sourceBoardKey = resolveBoardKey(sourceBoardId);
    const isSourceOpen = currentView.boardKey === sourceBoardKey;
    const actorIdentity = currentView.actorIdentity;
    const ownerUserId = currentView.ownerUserId;

    const handleSourceDrop = () => {
      if (!request.sourceBoardId) return fail('The item is already on this board.');
      // A cross-board drag came back to its source board. Apply the drop locally when
      // that board is open; otherwise the items are already where they belong.
      if (isSourceOpen && currentView.loadedBoardKey === sourceBoardKey) {
        applyDropOnSourceBoard(operationCoordinator, setAllItems, entries, { section, canvasPositions, targetColumnId, columnDropSlot });
      }
      return true;
    };
    if (sourceBoardId === boardId) return handleSourceDrop();

    const resolveFound = (items: any[]) => {
      const resolved: Array<{ item: any; containerId: string | null }> = [];
      for (const entry of entries) {
        const match = findMovable(items, entry.itemId, entry.containerId);
        if (!match) return null;
        resolved.push(match);
      }
      return resolved;
    };

    const ensureFreshBoard = async (key: string, stableId: string, role: 'source' | 'target') => {
      const accessMessage = role === 'source'
        ? 'This board can no longer send the item.'
        : 'This board cannot receive the item.';
      const actorIsCurrent = () => stateRef.current?.actorIdentity === actorIdentity;
      const assertBoardAccess = (payload: any) => {
        if (!canEditPayload(payload, stableId) || payload.ownerUserId !== ownerUserId) {
          throw new Error(accessMessage);
        }
      };
      let payload = await api.get(`${sharedBoardPath(stableId)}?intent=drop`, { cache: 'no-store' });
      if (!actorIsCurrent()) return null;
      assertBoardAccess(payload);
      let board = operationCoordinator.getBoard(key);
      if (!board) {
        operationCoordinator.registerBoard(key, payload);
      } else {
        if (board.hasLocalChanges) {
          await operationCoordinator.flush();
          if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
            throw new Error(operationCoordinator.error || 'Finish saving the board before moving an item.');
          }
          payload = await api.get(`${sharedBoardPath(stableId)}?intent=drop`, { cache: 'no-store' });
          if (!actorIsCurrent()) return null;
          assertBoardAccess(payload);
        }
        await operationCoordinator.applyRemotePayload(key, payload);
      }
      operationCoordinator.setBoardAccess?.(key, payload.accessRole, payload);
      board = operationCoordinator.getBoard(key);
      if (!board || board.hasLocalChanges || !canEditPayload(board.payload, stableId)) {
        throw new Error('The board changed before the item could be moved.');
      }
      return board;
    };

    const loadMoveBoards = async () => {
      await operationCoordinator.flush();
      if (stateRef.current?.actorIdentity !== actorIdentity) return null;
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
        throw new Error(operationCoordinator.error || 'Finish saving this board before moving an item.');
      }
      const targetKey = resolveBoardKey(boardId);
      const sourceBoard = isSourceOpen
        ? operationCoordinator.getBoard(sourceBoardKey)
        : await ensureFreshBoard(sourceBoardKey, sourceBoardId, 'source');
      if (!sourceBoard) return null;
      const targetIsOpen = stateRef.current?.boardKey === targetKey;
      const targetBoard = targetIsOpen
        ? operationCoordinator.getBoard(targetKey)
        : await ensureFreshBoard(targetKey, boardId, 'target');
      if (!targetBoard) return null;
      if (stateRef.current?.actorIdentity !== actorIdentity) return null;
      return { targetKey, sourceBoard, targetBoard };
    };

    const findMoveBlocker = (liveFound: Array<{ item: any }> | null) => {
      if (!liveFound) return 'The item is no longer on this board.';
      if (liveFound.some(entry => entry.item.type === 'arrow')) return 'Lines cannot be moved to another board.';
      if (collectMovedBoardIds(liveFound.map(entry => entry.item)).has(boardId)) return 'A board cannot be moved into itself.';
      return null;
    };

    try {
      const boards = await loadMoveBoards();
      if (!boards) return false;
      const { targetKey, sourceBoard, targetBoard } = boards;

      const liveSourceItems = sourceBoard.items || [];
      const liveFound = resolveFound(liveSourceItems);
      const blocker = findMoveBlocker(liveFound);
      if (blocker) return fail(blocker);
      if (!liveFound) return false;

      const previousSourceItems = structuredClone(liveSourceItems);
      const previousTargetItems = structuredClone(targetBoard.items || []);
      if (targetColumnId && (!previousTargetItems.some((item: any) => item.id === targetColumnId
        && item.type === 'column' && !item.data?.locked) || !liveFound.every(entry => canBeColumnCard(entry.item)))) {
        return fail('The destination column is no longer available.');
      }
      const nextSourceItems = removeMovedFromSource(structuredClone(previousSourceItems), liveFound);

      const movedItems = liveFound.map(({ item }) => structuredClone(item));
      const nextTargetItems = placeMovedItems(structuredClone(previousTargetItems), movedItems,
        { section, canvasPositions, targetColumnId, columnDropSlot });

      const writeBoards = (sourceItems: any[], targetItems: any[]) => {
        const current = stateRef.current;
        const token = operationCoordinator.beginInteraction();
        try {
          writeBoardItems(current, operationCoordinator, setAllItems, sourceBoardKey, sourceItems);
          writeBoardItems(current, operationCoordinator, setAllItems, targetKey, targetItems);
        } finally {
          operationCoordinator.endInteraction(token);
        }
      };
      const rollbackMove = () => writeBoards(previousSourceItems, previousTargetItems);

      writeBoards(nextSourceItems, nextTargetItems);

      await saveMoveOrRollback(operationCoordinator, targetKey, movedItems, rollbackMove);
      return true;
    } catch (error: any) {
      return fail(error?.message || 'The item could not be moved to the other board.');
    }
  }, [onNotice, operationCoordinator, setAllItems, stateRef]);
}
