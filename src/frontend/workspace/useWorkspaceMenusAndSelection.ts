import type { NestedSelection } from '../tools/toolContext';
import { useCallback } from 'react';
import { useItemActions } from '../hooks/useItemActions';
import { getSelectionTargets } from '../features/boards/nestedSelection';
import { opensInReadOnlyBoard } from '../tools/cardCapabilities';
import type { useWorkspaceClipboard } from './useWorkspaceClipboard';

interface WorkspaceMenusAndSelectionOptions {
  isReadOnly: boolean;
  clearAttachedThreadSelection: () => void;
  stateRef: React.RefObject<any>;
  setNestedSelection: React.Dispatch<React.SetStateAction<NestedSelection | null>>;
  setSelectedItemIds: React.Dispatch<any>;
  setContextMenu: React.Dispatch<any>;
  items: any[];
  allItems: any;
  setItems: (update: any) => any;
  setAllItems: (updater: any, imported?: boolean) => any;
  selectedItemIds: any;
  setEditingItemId: React.Dispatch<any>;
  contextMenu: any;
  closeContextMenu: () => void;
  gridSize: number;
  snapToGrid: (value: any) => any;
  toWorld: (e: any) => { x: number; y: number; };
  deleteItems: (ids: any) => void;
  copyCommands: ReturnType<typeof useWorkspaceClipboard>['copyCommands'];
  boardRef: React.RefObject<any>;
  transform: { x: number; y: number; scale: number; };
  getItemDimensions: (item: any, fallbackSize?: number) => { width: any; height: any; };
  columnLineCache: Map<any, any>;
  interfaceScale: number;
  coordinatorBoardKey: string;
  itemPresentationActorIdentity: string | null;
  currentBoardLoaded: boolean;
  setItemActionNotice: React.Dispatch<any>;
}

export function useWorkspaceMenusAndSelection({
  isReadOnly, clearAttachedThreadSelection, stateRef, setNestedSelection, setSelectedItemIds, setContextMenu,
  items, allItems, setItems, setAllItems, selectedItemIds, setEditingItemId, contextMenu, closeContextMenu,
  gridSize, snapToGrid, toWorld, deleteItems, copyCommands, boardRef, transform, getItemDimensions,
  columnLineCache, interfaceScale, coordinatorBoardKey, itemPresentationActorIdentity, currentBoardLoaded,
  setItemActionNotice
}: WorkspaceMenusAndSelectionOptions) {
  const showItemContextMenu = useCallback((e: any, item: any, isSelected: any) => {
    if (isReadOnly && !opensInReadOnlyBoard(item?.type)) return;
    e.preventDefault();
    e.stopPropagation();
    clearAttachedThreadSelection();
    const selection = stateRef.current?.nestedSelection;
    const targets = getSelectionTargets(selection);
    const nestedGroup = targets.length > 1 && targets.some(target => target.columnId === null && target.cardId === item.id) ? selection : null;
    if (!nestedGroup) {
      setNestedSelection(null);
      if (!isSelected || selection) setSelectedItemIds([item.id]);
    }
    setContextMenu({ visible: true, x: e.clientX, y: e.clientY, fromPoint: true, pointerOpened: e.button === 2, itemId: item.id, columnId: null, nestedGroup });
  }, [clearAttachedThreadSelection, isReadOnly, setContextMenu, setNestedSelection, setSelectedItemIds, stateRef]);

  // --- CONTEXT MENU ACTIONS ---
  const {
    createFromContextMenu,
    selectAllItems,
    sendSelectionToFront,
    sendSelectionToBack,
    moveSelectionForward,
    moveSelectionBackward,
    nudgeSelection,
    duplicateSelection,
    deleteSelection,
    copySelection,
    cutSelection,
    renameItem,
    toggleLockSelection,
    connectSelectionWithLines,
    groupSelectionIntoColumn,
    createShortcut
  } = useItemActions({
    items,
    allItems,
    setItems,
    setAllItems,
    selectedItemIds,
    setSelectedItemIds,
    setEditingItemId,
    contextMenu,
    closeContextMenu,
    gridSize,
    snapToGrid,
    toWorld,
    deleteItems,
    copyCommands,
    stateRef,
    boardRef,
    transform,
    getItemDimensions,
    columnLineCache,
    interfaceScale,
    boardKey: coordinatorBoardKey,
    actorKey: itemPresentationActorIdentity,
    boardLoaded: currentBoardLoaded,
    readOnly: isReadOnly,
    onNotice: setItemActionNotice
  });

  return {
    moveSelectionForward, moveSelectionBackward, nudgeSelection, sendSelectionToFront, sendSelectionToBack,
    duplicateSelection, deleteSelection, selectAllItems, createFromContextMenu, copySelection, cutSelection,
    renameItem, toggleLockSelection, groupSelectionIntoColumn, connectSelectionWithLines, createShortcut,
    showItemContextMenu
  };
}
