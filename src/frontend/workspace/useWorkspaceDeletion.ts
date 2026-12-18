import type { NestedSelection } from '../tools/toolContext';
import { useCallback } from 'react';
import { getSelectionTargets, makeNestedSelection } from '../features/boards/nestedSelection';
import { useNestedCardActions } from '../../cards/column/useNestedCardActions';
import { removeItems } from '../../shared/domain/boardItems';
import { opensInReadOnlyBoard } from '../tools/cardCapabilities';

interface WorkspaceDeletionOptions {
  isReadOnly: boolean;
  boardLoaded: boolean;
  stateRef: React.RefObject<any>;
  coordinatorBoardKey: string;
  itemPresentationActorIdentity: string | null;
  setAllItems: (updater: any, imported?: boolean) => any;
  setSelectedItemIds: React.Dispatch<any>;
  setEditingItemId: React.Dispatch<any>;
  setNestedSelection: React.Dispatch<React.SetStateAction<NestedSelection | null>>;
  closeContextMenu: () => void;
  setItemActionNotice: React.Dispatch<any>;
  clearAttachedThreadSelection: () => void;
  setColumnCardSelection: (selection: NestedSelection | null) => void;
  setContextMenu: React.Dispatch<any>;
}

export function useWorkspaceDeletion({
  isReadOnly, boardLoaded, stateRef, coordinatorBoardKey, itemPresentationActorIdentity, setAllItems,
  setSelectedItemIds, setEditingItemId, setNestedSelection, closeContextMenu, setItemActionNotice,
  clearAttachedThreadSelection, setColumnCardSelection, setContextMenu
}: WorkspaceDeletionOptions) {
  const deleteItems = useCallback((ids: any) => {
    if (isReadOnly || !boardLoaded || !Array.isArray(ids) || ids.length === 0) return;
    const current: any = stateRef.current;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
      || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded) return;
    const targetIds = new Set<any>(ids);
    setAllItems((prev: any) => {
      const live: any = stateRef.current;
      if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded) return prev;
      return removeItems(prev, targetIds);
    });
    setSelectedItemIds((selected: any) => selected.filter((id: any) => !targetIds.has(id)));
    setEditingItemId((editing: any) => targetIds.has(editing) ? null : editing);
    setNestedSelection((selection: any) => selection && targetIds.has(selection.columnId) ? null : selection);
    closeContextMenu();
  }, [boardLoaded, closeContextMenu, coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, setAllItems, setEditingItemId, setNestedSelection, setSelectedItemIds, stateRef]);
  const deleteItem = useCallback((id: any) => {
    if (isReadOnly) return;
    deleteItems([id]);
  }, [deleteItems, isReadOnly]);

  const updateAllItemsForCurrentScope = useCallback((updater: any) => {
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const current: any = stateRef.current;
    if (isReadOnly || !boardLoaded || !current || current.boardKey !== expectedBoardKey
      || current.loadedBoardKey !== expectedBoardKey || current.actorIdentity !== expectedActor
      || current.isReadOnly || !current.boardLoaded) return false;
    return setAllItems((prev: any) => {
      const live: any = stateRef.current;
      if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded) return prev;
      return updater(prev);
    });
  }, [boardLoaded, coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, setAllItems, stateRef]);

  const { deleteNestedCard, toggleNestedCardLock } = useNestedCardActions({
    updateAllItemsForCurrentScope, stateRef, isReadOnly, setNestedSelection, setSelectedItemIds,
    setEditingItemId, onNotice: setItemActionNotice
  });

  const showCardContextMenu = useCallback((e: any, column: any, card: any, onRenameNested: any) => {
    if (isReadOnly && !opensInReadOnlyBoard(card?.type)) return;
    e.preventDefault();
    e.stopPropagation();
    clearAttachedThreadSelection();
    const selection = stateRef.current?.nestedSelection;
    const targets = getSelectionTargets(selection);
    const nestedGroup = targets.length > 1 && targets.some(target => target.columnId === column.id && target.cardId === card.id) ? selection : null;
    if (!nestedGroup) setColumnCardSelection(makeNestedSelection(column.id, [card.id]));
    setContextMenu({
      visible: true,
      x: e.clientX,
      y: e.clientY,
      fromPoint: true,
      pointerOpened: e.button === 2,
      itemId: card.id,
      columnId: column.id,
      nestedGroup,
      onRenameNested: isReadOnly || nestedGroup ? undefined : () => {
        closeContextMenu();
        onRenameNested?.();
      }
    });
  }, [clearAttachedThreadSelection, closeContextMenu, isReadOnly, setColumnCardSelection, setContextMenu, stateRef]);

  return {
    updateAllItemsForCurrentScope, deleteItems, deleteNestedCard, toggleNestedCardLock, deleteItem,
    showCardContextMenu
  };
}
