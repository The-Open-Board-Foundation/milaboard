import { useRef } from 'react';
import { useBoardTitleRename } from '../features/boards/useBoardTitleRename';
import { applyBoardAutoStyleOnName } from './workspacePlacement';

interface WorkspaceBoardMenusOptions {
  isHomeBoard: any;
  canWriteLoadedBoard: boolean;
  drawingMode: any;
  presentationActive: boolean;
  stateRef: React.RefObject<any>;
  operationCoordinator: any;
  finishActiveEditor: any;
  refreshBoard: any;
  setItemActionNotice: React.Dispatch<any>;
  showUnsortedPanel: boolean;
  contextMenu: any;
  coordinatorBoardKey: string;
  itemPresentationActorIdentity: string | null;
  setContextMenu: React.Dispatch<any>;
  closeContextMenu: () => void;
  prepareEditorNavigationTicket: () => Promise<{ requestId: number; scope: any; } | null>;
  isEditorNavigationCurrent: (ticket: any) => boolean;
}

export function useWorkspaceBoardMenus({
  isHomeBoard, canWriteLoadedBoard, drawingMode, presentationActive, stateRef, operationCoordinator,
  finishActiveEditor, refreshBoard, setItemActionNotice, showUnsortedPanel, contextMenu, coordinatorBoardKey,
  itemPresentationActorIdentity, setContextMenu, closeContextMenu, prepareEditorNavigationTicket,
  isEditorNavigationCurrent
}: WorkspaceBoardMenusOptions) {
  const renameTitleTriggerRef = useRef<HTMLButtonElement>(null);
  const canRenameCurrentBoard = !isHomeBoard && canWriteLoadedBoard && !drawingMode && !presentationActive;
  const renameBoardTitle = useBoardTitleRename({
    stateRef, coordinator: operationCoordinator, finishActiveEditor, refreshBoard,
    styleBoardTitle: applyBoardAutoStyleOnName, onNotice: setItemActionNotice
  });

  const canOpenUnsortedMenu = canWriteLoadedBoard && showUnsortedPanel && !drawingMode && !presentationActive;
  if (contextMenu.unsorted && (!canOpenUnsortedMenu || contextMenu.boardKey !== coordinatorBoardKey
      || contextMenu.actor !== itemPresentationActorIdentity)) {
    setContextMenu({ visible: false, x: 0, y: 0, itemId: null, columnId: null });
  }
  const showUnsortedMenu = (event: React.MouseEvent<HTMLElement>) => {
    if (!canOpenUnsortedMenu) return;
    event.preventDefault();
    event.stopPropagation();
    setContextMenu({
      visible: true, x: event.clientX, y: event.clientY, fromPoint: true, pointerOpened: event.button === 2,
      itemId: null, columnId: null, unsorted: true, boardKey: coordinatorBoardKey, actor: itemPresentationActorIdentity,
      creationFocusTarget: event.currentTarget
    });
  };

  const runUnsortedAction = async (action: () => void) => {
    closeContextMenu();
    const isCurrentUnsortedMenu = () => {
      const current: any = stateRef.current;
      return current?.boardKey === contextMenu.boardKey && current.actorIdentity === contextMenu.actor
        && current.canWriteBoardItems && !current.drawingMode && !current.presentationActive;
    };
    if (!isCurrentUnsortedMenu()) return;
    const ticket = await prepareEditorNavigationTicket();
    if (ticket && isEditorNavigationCurrent(ticket) && isCurrentUnsortedMenu()) action();
  };

  return {
    canRenameCurrentBoard, renameTitleTriggerRef, renameBoardTitle, canOpenUnsortedMenu, runUnsortedAction,
    showUnsortedMenu
  };
}
