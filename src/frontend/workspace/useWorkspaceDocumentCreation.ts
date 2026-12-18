import { useCallback } from 'react';
import { SECTION_UNSORTED } from '../../shared/domain/itemSections';
import { toolRegistry } from '../tools/registry';
import { createId } from '../../shared/id';
import { findWorkspaceItem } from './workspaceDrop';

interface WorkspaceDocumentCreationOptions {
  stateRef: React.RefObject<any>;
  isReadOnly: boolean;
  boardLoaded: boolean;
  prepareEditorNavigationTicket: () => Promise<{ requestId: number; scope: any; } | null>;
  isEditorNavigationCurrent: (ticket: any) => boolean;
  setAllItems: (updater: any, imported?: boolean) => any;
  setIsUnsortedOpen: (value: boolean) => void;
  operationCoordinator: any;
  filePreviewNavigationRef: React.RefObject<any>;
  setItemActionNotice: React.Dispatch<any>;
}

export function useWorkspaceDocumentCreation({
  stateRef, isReadOnly, boardLoaded, prepareEditorNavigationTicket, isEditorNavigationCurrent, setAllItems,
  setIsUnsortedOpen, operationCoordinator, filePreviewNavigationRef, setItemActionNotice
}: WorkspaceDocumentCreationOptions) {
  const createDocumentFromSidebar = useCallback(async () => {
    const source: any = stateRef.current;
    if (!source || source.isReadOnly || isReadOnly || !boardLoaded || !source.boardLoaded
        || source.loadedBoardKey !== source.boardKey) return false;
    const { actorIdentity, boardKey } = source;
    const ticket = await prepareEditorNavigationTicket();
    const isCurrent = () => Boolean(ticket && isEditorNavigationCurrent(ticket)
      && stateRef.current?.actorIdentity === actorIdentity
      && stateRef.current?.boardKey === boardKey
      && stateRef.current?.loadedBoardKey === boardKey
      && stateRef.current?.boardLoaded && !stateRef.current?.isReadOnly);
    if (!isCurrent()) return false;

    const id = createId();
    const item = {
      id,
      type: 'document',
      section: SECTION_UNSORTED,
      x: 0,
      y: 0,
      data: { ...toolRegistry.document.getInitialData(), createdAt: Date.now() }
    };
    setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.actorIdentity !== actorIdentity || current.boardKey !== boardKey
          || current.loadedBoardKey !== boardKey || current.isReadOnly || !current.boardLoaded) return previous;
      return [item, ...previous];
    });
    setIsUnsortedOpen(true);

    try {
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (!isCurrent()) return false;
      await operationCoordinator.flush();
      if (!isCurrent()) return false;
      const savedBoard = operationCoordinator.getBoard(boardKey);
      const savedItem = findWorkspaceItem(savedBoard?.payload?.items, id);
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending || savedItem?.type !== 'document') {
        throw new Error(operationCoordinator.error || 'Save the new document before opening it.');
      }
      return await (filePreviewNavigationRef.current?.openFile(savedItem) || false);
    } catch (error: any) {
      if (isCurrent()) setItemActionNotice(error?.message || 'The new document could not be opened.');
      return false;
    }
  }, [boardLoaded, filePreviewNavigationRef, isEditorNavigationCurrent, isReadOnly, operationCoordinator, prepareEditorNavigationTicket, setAllItems, setIsUnsortedOpen, setItemActionNotice, stateRef]);

  return {
    createDocumentFromSidebar
  };
}
