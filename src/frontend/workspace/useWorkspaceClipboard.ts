import type { NestedSelection } from '../tools/toolContext';
import { useTrashClipboard } from '../features/trash/useTrashClipboard';
import { useBoardCopyCommands } from '../features/boards/useBoardCopyCommands';
import { SECTION_UNSORTED } from '../../shared/domain/itemSections';
import { useBulkItemColorTarget } from '../features/items/useBulkItemColorTarget';
import type { useWorkspacePreferences } from './useWorkspacePreferences';

interface WorkspaceClipboardOptions {
  selectedItemIds: any;
  nestedSelection: NestedSelection | null;
  allItems: any;
  setAllItems: (updater: any, imported?: boolean) => any;
  coordinatorBoardKey: string;
  itemPresentationActorIdentity: string | null;
  isReadOnly: boolean;
  boardLoaded: boolean;
  loadedBoardKey: any;
  stateRef: React.RefObject<any>;
  coordinatorBoard: any;
  stableBoardId: string;
  clipboardRef: React.RefObject<null>;
  uploadFilesRef: React.RefObject<any>;
  setSelectedItemIds: React.Dispatch<any>;
  setNestedSelection: React.Dispatch<React.SetStateAction<NestedSelection | null>>;
  setIsUnsortedOpen: (value: boolean) => void;
  closeContextMenu: () => void;
  operationCoordinator: any;
  getItemDimensions: (item: any, fallbackSize?: number) => { width: any; height: any; };
  userSettings: ReturnType<typeof useWorkspacePreferences>['userSettings'];
  canAccessTrash: boolean;
  canWriteLoadedBoard: boolean;
  sharedBoardMode: boolean;
  accessRole: any;
  drawingMode: any;
  presentationActive: boolean;
  trashIdentity: string;
  prepareEditorNavigationTicket: () => Promise<{ requestId: number; scope: any; } | null>;
  isEditorNavigationCurrent: (ticket: any) => boolean;
  setItemActionNotice: React.Dispatch<any>;
  handleUnauthorized: () => any;
  contextMenu: any;
}

export function useWorkspaceClipboard({
  selectedItemIds, nestedSelection, allItems, setAllItems, coordinatorBoardKey, itemPresentationActorIdentity,
  isReadOnly, boardLoaded, loadedBoardKey, stateRef, coordinatorBoard, stableBoardId, clipboardRef,
  uploadFilesRef, setSelectedItemIds, setNestedSelection, setIsUnsortedOpen, closeContextMenu,
  operationCoordinator, getItemDimensions, userSettings, canAccessTrash, canWriteLoadedBoard, sharedBoardMode,
  accessRole, drawingMode, presentationActive, trashIdentity, prepareEditorNavigationTicket,
  isEditorNavigationCurrent, setItemActionNotice, handleUnauthorized, contextMenu
}: WorkspaceClipboardOptions) {
  const bulkItemColorTarget = useBulkItemColorTarget({
    selectedIds: selectedItemIds,
    nestedSelection,
    items: allItems,
    setItems: setAllItems,
    scopeKey: coordinatorBoardKey,
    actorKey: itemPresentationActorIdentity,
    isReadOnly,
    boardReady: (() => boardLoaded && loadedBoardKey === coordinatorBoardKey)(),
    liveStateRef: stateRef
  });

  function getStylePasteScope() {
    const stylePasteAvailabilityState = {
      allItems,
      selectedItemIds,
      nestedSelection,
      actorIdentity: itemPresentationActorIdentity,
      ownerUserId: coordinatorBoard?.payload?.ownerUserId,
      boardKey: coordinatorBoardKey,
      stableBoardId,
      loadedBoardKey,
      boardLoaded,
      isReadOnly
    };
    return { stylePasteAvailabilityState };
  }

  const { stylePasteAvailabilityState } = getStylePasteScope();
  const copyCommands = useBoardCopyCommands({
    stateRef,
    promptState: {
      actorIdentity: itemPresentationActorIdentity, boardKey: coordinatorBoardKey, stableBoardId,
      loadedBoardKey, boardLoaded, isReadOnly, allItems
    },
    clipboardRef, uploadFilesRef, setAllItems, setSelectedItemIds, setNestedSelection, setIsUnsortedOpen, closeContextMenu,
    operationCoordinator, readOnly: isReadOnly, getItemDimensions, renderState: stylePasteAvailabilityState,
    syncDuplicateNotes: userSettings.syncDuplicateNotes
  });
  const trashClipboard = useTrashClipboard({
    scopeKey: canAccessTrash && canWriteLoadedBoard && !sharedBoardMode && accessRole === 'owner'
      && !drawingMode && !presentationActive ? trashIdentity : null,
    clipboardRevision: copyCommands.clipboardRevision,
    stateRef, coordinator: operationCoordinator, prepareNavigation: prepareEditorNavigationTicket,
    isNavigationCurrent: isEditorNavigationCurrent, setAllItems, setSelectedItemIds, setNestedSelection,
    getItemDimensions, onNotice: setItemActionNotice, onUnauthorized: handleUnauthorized
  });
  function getContextMenuPasteActions() {
    const canPasteContextMenu = contextMenu.visible
      ? (trashClipboard.canPaste && !contextMenu.itemId && !contextMenu.columnId)
        || copyCommands.canPasteItems(stylePasteAvailabilityState, contextMenu.unsorted ? SECTION_UNSORTED : undefined)
      : false;
    const canPasteStyles = contextMenu.visible
      ? copyCommands.canPasteStyles(stylePasteAvailabilityState)
      : false;
    return { canPasteContextMenu, canPasteStyles };
  }

  const { canPasteContextMenu, canPasteStyles } = getContextMenuPasteActions();

  return {
    copyCommands, trashClipboard, canPasteContextMenu, canPasteStyles, bulkItemColorTarget
  };
}
