import { useCallback } from 'react';

import { SECTION_CANVAS, SECTION_UNSORTED } from '../../../shared/domain/itemSections';
import { keepRenderableArrows, removeItems } from '../../../shared/domain/boardItems';
import { canBeColumnCard } from '../../../shared/domain/itemTypes';
import { sharedBoardPath } from '../../../shared/api/routes';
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
}

/** Find the item on a board, either top level or inside a column. */
function findMovable(items: any[], itemId: string, containerId: string | null | undefined) {
  if (containerId) {
    const column = items.find(item => item?.id === containerId && item.type === 'column');
    const card = column?.data?.cards?.find((candidate: any) => candidate?.id === itemId);
    return card ? { item: card, containerId } : null;
  }
  const item = items.find(candidate => candidate?.id === itemId);
  return item ? { item, containerId: null } : null;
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
      targetColumnId = null
    } = request;
    const entries = normalizeEntries(request);
    const currentView = stateRef.current;
    const fail = (message: string) => { onNotice?.(message); return false; };
    if (!entries.length) return false;
    if (!sourceCanSave(currentView)) return fail('You cannot move items out of this board.');

    const sourceBoardId = request.sourceBoardId || currentView.stableBoardId;
    const sourceBoardKey = request.sourceBoardKey || currentView.boardKey;
    const isSourceOpen = sourceBoardId === currentView.stableBoardId
      && sourceBoardKey.startsWith('shared:') === Boolean(currentView.boardKey?.startsWith('shared:'));
    const actorIdentity = currentView.actorIdentity;
    const ownerUserId = currentView.ownerUserId;

    if (sourceBoardId === boardId) {
      // Allow dropping back onto the same board after dwelling back via breadcrumb.
      if (section === SECTION_CANVAS && canvasPositions && isSourceOpen) {
        setAllItems((previous: any[]) => previous.map(item => {
          const pos = canvasPositions[item.id];
          if (!pos) return item;
          return { ...item, section: SECTION_CANVAS, x: pos.x, y: pos.y };
        }));
        return true;
      }
      if (request.sourceBoardId) {
        // Cross-board drag dropped back onto its original source board; item is already there.
        return true;
      }
      return fail('The item is already on this board.');
    }

    const resolveFound = (items: any[]) => {
      const resolved: Array<{ item: any; containerId: string | null }> = [];
      for (const entry of entries) {
        const match = findMovable(items, entry.itemId, entry.containerId);
        if (!match) return null;
        resolved.push(match);
      }
      return resolved;
    };

    const ensureFreshBoard = async (key: string, stableId: string) => {
      let payload = await api.get(`${sharedBoardPath(stableId)}?intent=drop`, { cache: 'no-store' });
      if (stateRef.current?.actorIdentity !== actorIdentity) return null;
      if (!canEditPayload(payload, stableId) || payload.ownerUserId !== ownerUserId) {
        throw new Error('This board cannot receive the item.');
      }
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
          if (stateRef.current?.actorIdentity !== actorIdentity) return null;
          if (!canEditPayload(payload, stableId) || payload.ownerUserId !== ownerUserId) {
            throw new Error('This board cannot receive the item.');
          }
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

    try {
      await operationCoordinator.flush();
      if (stateRef.current?.actorIdentity !== actorIdentity) return false;
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
        throw new Error(operationCoordinator.error || 'Finish saving this board before moving an item.');
      }

      const targetKey = sourceBoardKey.startsWith('shared:') ? `shared:${boardId}` : boardId;
      const sourceBoard = isSourceOpen
        ? operationCoordinator.getBoard(sourceBoardKey)
        : await ensureFreshBoard(sourceBoardKey, sourceBoardId);
      if (!sourceBoard) return false;

      const targetIsOpen = stateRef.current?.boardKey === targetKey && stateRef.current?.stableBoardId === boardId;
      const targetBoard = targetIsOpen
        ? operationCoordinator.getBoard(targetKey)
        : await ensureFreshBoard(targetKey, boardId);
      if (!targetBoard) return false;

      if (stateRef.current?.actorIdentity !== actorIdentity) return false;

      const liveSourceItems = sourceBoard.items || [];
      const liveFound = resolveFound(liveSourceItems);
      if (!liveFound) return fail('The item is no longer on this board.');
      if (liveFound.some(entry => entry.item.type === 'arrow')) return fail('Lines cannot be moved to another board.');
      if (collectMovedBoardIds(liveFound.map(entry => entry.item)).has(boardId)) {
        return fail('A board cannot be moved into itself.');
      }

      const previousSourceItems = structuredClone(liveSourceItems);
      const previousTargetItems = structuredClone(targetBoard.items || []);
      const nextSourceItems = removeMovedFromSource(structuredClone(previousSourceItems), liveFound);

      const movedItems = liveFound.map(({ item }) => structuredClone(item));
      let nextTargetItems = structuredClone(previousTargetItems);
      const destinationColumn = targetColumnId
        ? nextTargetItems.find((item: any) => item?.id === targetColumnId && item.type === 'column')
        : null;
      if (destinationColumn && movedItems.every(canBeColumnCard)) {
        const cardsToInsert = movedItems.map(item => {
          const card = { ...item };
          delete card.x;
          delete card.y;
          delete card.section;
          return card;
        });
        nextTargetItems = nextTargetItems.map((item: any) => item.id === destinationColumn.id
          ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), ...cardsToInsert] } }
          : item);
      } else if (section === SECTION_UNSORTED) {
        for (let index = movedItems.length - 1; index >= 0; index -= 1) {
          const moved = movedItems[index];
          Object.assign(moved, { section: SECTION_UNSORTED, x: 0, y: 0 });
          nextTargetItems = prependUnsorted(nextTargetItems, moved);
        }
      } else {
        for (const moved of movedItems) {
          const pos = canvasPositions?.[moved.id];
          Object.assign(moved, {
            section: SECTION_CANVAS,
            x: Number.isFinite(pos?.x) ? pos!.x : 0,
            y: Number.isFinite(pos?.y) ? pos!.y : 0
          });
        }
        nextTargetItems = [...nextTargetItems, ...movedItems];
      }

      const rollbackMove = () => {
        const current = stateRef.current;
        const rollbackToken = operationCoordinator.beginInteraction();
        try {
          if (current?.boardKey === sourceBoardKey && current?.loadedBoardKey === sourceBoardKey) {
            setAllItems(previousSourceItems);
          } else {
            operationCoordinator.observeBoard(sourceBoardKey, previousSourceItems);
          }
          if (current?.boardKey === targetKey && current?.loadedBoardKey === targetKey) {
            setAllItems(previousTargetItems);
          } else {
            operationCoordinator.observeBoard(targetKey, previousTargetItems);
          }
        } finally {
          operationCoordinator.endInteraction(rollbackToken);
        }
      };

      const token = operationCoordinator.beginInteraction();
      try {
        const current = stateRef.current;
        if (current?.boardKey === sourceBoardKey && current?.loadedBoardKey === sourceBoardKey) {
          setAllItems(nextSourceItems);
        } else {
          operationCoordinator.observeBoard(sourceBoardKey, nextSourceItems);
        }
        if (current?.boardKey === targetKey && current?.loadedBoardKey === targetKey) {
          setAllItems(nextTargetItems);
        } else {
          operationCoordinator.observeBoard(targetKey, nextTargetItems);
        }
      } finally {
        operationCoordinator.endInteraction(token);
      }

      try {
        await operationCoordinator.flush();
      } catch (flushError) {
        rollbackMove();
        throw flushError;
      }
      const saved = operationCoordinator.getBoard(targetKey);
      const savedIds = new Set<string>();
      for (const candidate of saved?.payload?.items || []) {
        if (candidate?.id) savedIds.add(candidate.id);
        if (candidate?.type === 'column' && Array.isArray(candidate.data?.cards)) {
          for (const card of candidate.data.cards) {
            if (card?.id) savedIds.add(card.id);
          }
        }
      }
      const allArrived = movedItems.every(moved => savedIds.has(moved.id));
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending || !allArrived) {
        if (!allArrived) rollbackMove();
        throw new Error(operationCoordinator.error || 'The move was not saved.');
      }
      return true;
    } catch (error: any) {
      return fail(error?.message || 'The item could not be moved to the other board.');
    }
  }, [onNotice, operationCoordinator, setAllItems, stateRef]);
}
