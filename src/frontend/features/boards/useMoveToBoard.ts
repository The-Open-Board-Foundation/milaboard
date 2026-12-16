import { useCallback } from 'react';

import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../../shared/domain/itemSections';
import { keepRenderableArrows, keepSectionRenderableArrows } from '../../../shared/domain/boardItems';
import { canBeColumnCard } from '../../../shared/domain/itemTypes';
import { sharedBoardPath } from '../../../shared/api/routes';
import { insertAtColumnDropSlot, type ColumnDropSlot } from '../canvas/interactions/geometry';
import { api } from '../../lib/api';
import { canEditPayload, sourceCanSave } from './useBoardReferenceToolbarDrop';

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
  /** Insert before this Unsorted row, or append when null. Omit to use the default position. */
  unsortedBeforeId?: string | null;
}

type FoundItem = { item: any; containerId: string | null };

/** Resolve all items in drag order. A missing or locked item invalidates the batch. */
function resolveMovableEntries(items: any[], entries: MoveItemEntry[]): FoundItem[] | null {
  const sources = new Map(entries.map(({ itemId, containerId }) => [itemId, containerId ?? null]));
  const found = new Map<string, FoundItem>();
  for (const item of items) {
    if (item.data?.locked) continue;
    if (sources.get(item.id) === null) {
      found.set(item.id, { item, containerId: null });
    } else if (item.type === 'column') {
      for (const card of item.data?.cards || []) {
        if (!card.data?.locked && sources.get(card.id) === item.id) found.set(card.id, { item: card, containerId: item.id });
      }
    }
  }
  return found.size === entries.length ? entries.map(({ itemId }) => found.get(itemId)!) : null;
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

function removeMovedFromSource(sourceItems: any[], found: FoundItem[], pruneArrows = true) {
  const topLevelIds = new Set<string>();
  const nestedByColumn = new Map<string, Set<string>>();
  for (const { item, containerId } of found) {
    if (!containerId) {
      topLevelIds.add(item.id);
      continue;
    }
    const ids = nestedByColumn.get(containerId) ?? new Set<string>();
    ids.add(item.id);
    nestedByColumn.set(containerId, ids);
  }
  const remaining = sourceItems.filter(item => !topLevelIds.has(item.id)).map(item => {
    const ids = nestedByColumn.get(item.id);
    return ids ? { ...item, data: { ...item.data, cards: item.data.cards.filter((card: any) => !ids.has(card.id)) } } : item;
  });
  return pruneArrows ? keepRenderableArrows(remaining) : remaining;
}

function toColumnCard(item: any) {
  const card = { ...item };
  delete card.x;
  delete card.y;
  delete card.section;
  return card;
}

type SameBoardDrop = Pick<MoveToBoardRequest, 'canvasPositions' | 'columnDropSlot' | 'unsortedBeforeId'> & {
  section: typeof SECTION_UNSORTED | typeof SECTION_CANVAS;
  targetColumnId: string | null;
};

function matchesUnsortedAnchor(items: any[], beforeId: string | null | undefined) {
  return beforeId == null || items.some(item => item.id === beforeId && itemSection(item) === SECTION_UNSORTED);
}

function insertIntoUnsorted(items: any[], moved: any[], beforeId: string | null | undefined) {
  const rows = items.filter(item => itemSection(item) === SECTION_UNSORTED);
  const anchor = beforeId === undefined ? rows[0] : beforeId === null ? undefined : rows.find(item => item.id === beforeId);
  const index = anchor ? items.indexOf(anchor) : rows.length ? items.lastIndexOf(rows[rows.length - 1]) + 1 : items.length;
  return [...items.slice(0, index), ...moved, ...items.slice(index)];
}

function moveToUnsorted(previous: any[], found: FoundItem[], beforeId: string | null | undefined) {
  const toMove = beforeId === undefined
    ? found.filter(entry => entry.containerId || itemSection(entry.item) !== SECTION_UNSORTED)
    : found;
  if (!toMove.length || toMove.some(entry => entry.item.type === 'arrow')) return previous;
  const remaining = removeMovedFromSource(previous, toMove, false);
  if (!matchesUnsortedAnchor(remaining, beforeId)) return previous;
  const rows = toMove.map(({ item, containerId }) => !containerId && itemSection(item) === SECTION_UNSORTED
    ? item : { ...item, section: SECTION_UNSORTED, x: 0, y: 0 });
  const next = insertIntoUnsorted(remaining, rows, beforeId);
  if (rows.every((item, index) => item === toMove[index].item)) {
    const originalRows = previous.filter(item => itemSection(item) === SECTION_UNSORTED);
    const nextRows = next.filter(item => itemSection(item) === SECTION_UNSORTED);
    if (originalRows.every((item, index) => item === nextRows[index])) return previous;
  }
  return keepSectionRenderableArrows(next);
}

/** Apply a drop on the board the items already belong to. Returns the input array when nothing changes. */
function applySameBoardDrop(previous: any[], entries: MoveItemEntry[], drop: SameBoardDrop): any[] {
  const found = resolveMovableEntries(previous, entries);
  if (!found?.length) return previous;

  if (drop.targetColumnId) {
    const target = previous.find(item => item.id === drop.targetColumnId && item.type === 'column');
    if (!target || target.data?.locked || !found.every(entry => canBeColumnCard(entry.item))) return previous;
    const slot = drop.columnDropSlot;
    const moving = slot ? found : found.filter(entry => entry.containerId !== target.id);
    if (!moving.length) return previous;
    const existing = target.data.cards || [];
    const movingIds = new Set(moving.map(entry => entry.item.id));
    const remaining = existing.filter((card: any) => !movingIds.has(card.id));
    const anchorId = slot?.beforeCardId ?? slot?.afterCardId;
    if (anchorId && !remaining.some((card: any) => card.id === anchorId)) return previous;
    const incoming = moving.map(entry => entry.containerId === target.id ? entry.item : toColumnCard(entry.item));
    const cards = insertAtColumnDropSlot(remaining, incoming, slot);
    if (cards.length === existing.length && cards.every((card, index) => card === existing[index])) return previous;

    const sources = moving.filter(entry => entry.containerId !== target.id);
    const otherItems = sources.length ? removeMovedFromSource(previous, sources, false) : previous;
    const next = otherItems.map(item => item === target ? { ...item, data: { ...item.data, cards } } : item);
    return sources.length ? keepSectionRenderableArrows(next) : next;
  }

  if (drop.section === SECTION_UNSORTED) return moveToUnsorted(previous, found, drop.unsortedBeforeId);

  const positionFor = (id: string) => {
    const pos = drop.canvasPositions?.[id];
    return pos && Number.isFinite(pos.x) && Number.isFinite(pos.y) ? pos : null;
  };
  if (drop.canvasPositions && found.some(({ item }) => !positionFor(item.id))) return previous;
  const nested = found.filter(entry => entry.containerId);
  const positions = new Map(found.filter(entry => !entry.containerId).map(({ item }) => [item.id, positionFor(item.id)]));
  let next = nested.length ? removeMovedFromSource(previous, nested, false) : previous;
  next = next.map(item => {
    const pos = positions.get(item.id);
    return pos && (itemSection(item) !== SECTION_CANVAS || pos.x !== item.x || pos.y !== item.y)
      ? { ...item, section: SECTION_CANVAS, x: pos.x, y: pos.y } : item;
  });
  const placed = nested.map(({ item }) => {
    const pos = positionFor(item.id);
    return { ...item, section: SECTION_CANVAS, x: pos?.x ?? 0, y: pos?.y ?? 0 };
  });
  if (!placed.length && next.every((item, index) => item === previous[index])) return previous;
  return keepSectionRenderableArrows([...next, ...placed]);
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
    for (const moved of movedItems) Object.assign(moved, { section: SECTION_UNSORTED, x: 0, y: 0 });
    return insertIntoUnsorted(targetItems, movedItems, drop.unsortedBeforeId);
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
      columnDropSlot,
      unsortedBeforeId
    } = request;
    const drop = { section, canvasPositions, targetColumnId, columnDropSlot, unsortedBeforeId };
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
        applyDropOnSourceBoard(operationCoordinator, setAllItems, entries, drop);
      }
      return true;
    };
    if (sourceBoardId === boardId) return handleSourceDrop();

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
      const liveFound = resolveMovableEntries(liveSourceItems, entries);
      const blocker = findMoveBlocker(liveFound);
      if (blocker) return fail(blocker);
      if (!liveFound) return false;

      const previousSourceItems = structuredClone(liveSourceItems);
      const previousTargetItems = structuredClone(targetBoard.items || []);
      if (targetColumnId && (!previousTargetItems.some((item: any) => item.id === targetColumnId
        && item.type === 'column' && !item.data?.locked) || !liveFound.every(entry => canBeColumnCard(entry.item)))) {
        return fail('The destination column is no longer available.');
      }
      if (!targetColumnId && section === SECTION_UNSORTED && !matchesUnsortedAnchor(previousTargetItems, unsortedBeforeId)) {
        return fail('The destination in Unsorted is no longer available.');
      }
      const nextSourceItems = removeMovedFromSource(structuredClone(previousSourceItems), liveFound);

      const movedItems = liveFound.map(({ item }) => structuredClone(item));
      const nextTargetItems = placeMovedItems(structuredClone(previousTargetItems), movedItems, drop);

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
