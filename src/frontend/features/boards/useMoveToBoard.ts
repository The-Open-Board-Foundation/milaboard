import { useCallback } from 'react';

import { SECTION_UNSORTED } from '../../../shared/domain/itemSections';
import { removeItems } from '../../../shared/domain/boardItems';
import { sharedBoardPath } from '../../../shared/api/routes';
import { api } from '../../lib/api';
import { canEditPayload, prependUnsorted, sourceCanSave } from './useBoardReferenceToolbarDrop';

interface MoveRequest {
  itemId: string;
  /** Column that holds the card, when the card is nested. */
  containerId?: string | null;
  boardId: string;
}

/** Find the item on the current board, either top level or inside a column. */
function findMovable(items: any[], itemId: string, containerId: string | null | undefined) {
  if (containerId) {
    const column = items.find(item => item?.id === containerId && item.type === 'column');
    const card = column?.data?.cards?.find((candidate: any) => candidate?.id === itemId);
    return card ? { item: card, containerId } : null;
  }
  const item = items.find(candidate => candidate?.id === itemId);
  return item ? { item, containerId: null } : null;
}

/**
 * Move one item to another board of the same owner. The item lands in the
 * unsorted area of the target board. The move is saved as one batch.
 */
export function useMoveToBoard({ stateRef, operationCoordinator, setAllItems, onNotice }: any) {
  return useCallback(async ({ itemId, containerId = null, boardId }: MoveRequest) => {
    const source = stateRef.current;
    const fail = (message: string) => { onNotice?.(message); return false; };
    if (!sourceCanSave(source) || source.accessRole !== 'owner') return fail('You can only move items out of boards that you own.');
    if (source.stableBoardId === boardId) return fail('The item is already on this board.');
    const found = findMovable(source.allItems || [], itemId, containerId);
    if (!found) return fail('The item is no longer on this board.');
    if (found.item.type === 'arrow') return fail('Lines cannot be moved to another board.');

    const isSourceCurrent = () => {
      const current = stateRef.current;
      return Boolean(sourceCanSave(current) && current.actorIdentity === source.actorIdentity
        && current.boardKey === source.boardKey && current.stableBoardId === source.stableBoardId
        && current.loadedBoardKey === source.loadedBoardKey
        && findMovable(current.allItems || [], itemId, containerId));
    };

    try {
      await operationCoordinator.flush();
      if (!isSourceCurrent()) return false;
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
        throw new Error(operationCoordinator.error || 'Finish saving this board before moving an item.');
      }
      let payload = await api.get(`${sharedBoardPath(boardId)}?intent=drop`, { cache: 'no-store' });
      if (!isSourceCurrent()) return false;
      if (!canEditPayload(payload, boardId) || payload.accessRole !== 'owner'
          || payload.ownerUserId !== source.ownerUserId) {
        throw new Error('This board cannot receive the item.');
      }

      const targetKey = boardId;
      let target = operationCoordinator.getBoard(targetKey);
      if (!target) {
        operationCoordinator.registerBoard(targetKey, payload);
      } else {
        if (target.hasLocalChanges) {
          await operationCoordinator.flush();
          if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
            throw new Error(operationCoordinator.error || 'Finish saving the target board before moving an item.');
          }
          payload = await api.get(`${sharedBoardPath(boardId)}?intent=drop`, { cache: 'no-store' });
          if (!isSourceCurrent() || !canEditPayload(payload, boardId) || payload.accessRole !== 'owner'
              || payload.ownerUserId !== source.ownerUserId) throw new Error('This board cannot receive the item.');
        }
        await operationCoordinator.applyRemotePayload(targetKey, payload);
      }
      operationCoordinator.setBoardAccess?.(targetKey, payload.accessRole, payload);
      if (!isSourceCurrent()) return false;
      target = operationCoordinator.getBoard(targetKey);
      if (!target || target.hasLocalChanges || !canEditPayload(target.payload, boardId)) {
        throw new Error('The target board changed before the item could be moved.');
      }

      const moved = structuredClone(found.item);
      Object.assign(moved, { section: SECTION_UNSORTED, x: 0, y: 0 });
      const previousSourceItems = structuredClone(stateRef.current.allItems || []);
      const previousTargetItems = structuredClone(target.items || []);
      const targetItems = prependUnsorted(structuredClone(previousTargetItems), moved);

      const rollbackMove = () => {
        const current = stateRef.current;
        if (current.boardKey !== source.boardKey || current.loadedBoardKey !== source.loadedBoardKey) return;
        const rollbackToken = operationCoordinator.beginInteraction();
        try {
          setAllItems(previousSourceItems);
          operationCoordinator.observeBoard(targetKey, previousTargetItems);
        } finally {
          operationCoordinator.endInteraction(rollbackToken);
        }
      };

      const token = operationCoordinator.beginInteraction();
      try {
        let applied = false;
        setAllItems((previous: any[]) => {
          if (!isSourceCurrent()) return previous;
          applied = true;
          if (!found.containerId) return removeItems(previous, [itemId]);
          return previous.map(item => item.id === found.containerId
            ? { ...item, data: { ...item.data, cards: (item.data.cards || []).filter((card: any) => card.id !== itemId) } }
            : item);
        });
        if (!applied) throw new Error('The board changed before the item could be moved.');
        operationCoordinator.observeBoard(targetKey, targetItems);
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
      const arrived = saved?.payload?.items?.some((candidate: any) => candidate?.id === itemId);
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending || !arrived) {
        if (!arrived) rollbackMove();
        throw new Error(operationCoordinator.error || 'The move was not saved.');
      }
      return true;
    } catch (error: any) {
      return fail(error?.message || 'The item could not be moved to the other board.');
    }
  }, [onNotice, operationCoordinator, setAllItems, stateRef]);
}
