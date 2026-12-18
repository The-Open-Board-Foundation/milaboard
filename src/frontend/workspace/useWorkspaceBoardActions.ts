import type { NestedSelection } from '../tools/toolContext';
import { useCallback } from 'react';
import { useBoardReferenceActions } from '../features/navigation/useBoardReferenceActions';
import { useColumnConversion } from '../../cards/column/useColumnConversion';

interface WorkspaceBoardActionsOptions {
  stateRef: React.RefObject<any>;
  prepareBoardNavigation: (boardId: any) => Promise<any>;
  setItemActionNotice: React.Dispatch<any>;
  closeContextMenu: () => void;
  boardIdentity: string;
  operationCoordinator: any;
  prepareEditorNavigationTicket: () => Promise<{ requestId: number; scope: any; } | null>;
  isEditorNavigationCurrent: (ticket: any) => boolean;
  setSelectedItemIds: React.Dispatch<any>;
  setEditingItemId: React.Dispatch<any>;
  setNestedSelection: React.Dispatch<React.SetStateAction<NestedSelection | null>>;
}

export function useWorkspaceBoardActions({
  stateRef, prepareBoardNavigation, setItemActionNotice, closeContextMenu, boardIdentity, operationCoordinator,
  prepareEditorNavigationTicket, isEditorNavigationCurrent, setSelectedItemIds, setEditingItemId,
  setNestedSelection
}: WorkspaceBoardActionsOptions) {
  const { openBoardInNewTab, openBoardInNewWindow, copyBoardLink } = useBoardReferenceActions({
    stateRef, prepareBoardNavigation, onNotice: setItemActionNotice, onClose: closeContextMenu
  });
  const handleBoardReferenceGesture = useCallback((item: any, event: any, phase: any) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest('input, textarea, select, a, [contenteditable="true"], [contenteditable="plaintext-only"], [data-note-toolbar], [data-board-reference-ignore], button:not([data-board-reference-item])')) return false;
    const command = event.ctrlKey || event.metaKey;
    if (!command) return false;

    if (phase === 'click') {
      event.preventDefault();
      event.stopPropagation();
      if (event.altKey && event.detail === 1) void openBoardInNewWindow(item);
      return true;
    }

    if (phase === 'doubleClick') {
      event.preventDefault();
      event.stopPropagation();
      if (!event.altKey) void openBoardInNewTab(item);
      return true;
    }
    return false;
  }, [openBoardInNewTab, openBoardInNewWindow]);
  const convertColumn = useColumnConversion({
    boardScope: boardIdentity, stateRef, operationCoordinator, prepareNavigation: prepareEditorNavigationTicket,
    isNavigationCurrent: isEditorNavigationCurrent, onClose: closeContextMenu, onNotice: setItemActionNotice,
    onConverted: useCallback((id: any) => {
      setSelectedItemIds([id]);
      setEditingItemId(null);
      setNestedSelection(null);
    }, [setEditingItemId, setNestedSelection, setSelectedItemIds])
  });
  const convertNoteOrDocument = useCallback(async (item: any) => {
    const source: any = stateRef.current;
    if (!source || source.isReadOnly || !['note', 'document'].includes(item?.type) || !item.id) return false;
    const { actorIdentity, boardKey } = source;
    const targetType = item.type === 'note' ? 'document' : 'note';
    closeContextMenu();
    const ticket = await prepareEditorNavigationTicket();
    const isCurrent = () => Boolean(ticket && isEditorNavigationCurrent(ticket)
      && stateRef.current?.actorIdentity === actorIdentity
      && stateRef.current?.boardKey === boardKey
      && stateRef.current?.boardLoaded && stateRef.current?.loadedBoardKey === boardKey);
    if (!isCurrent()) return false;
    try {
      await operationCoordinator.convertNote(boardKey, item.id, targetType, { isCurrent });
      return true;
    } catch (error: any) {
      if (isCurrent()) setItemActionNotice(error.message || 'The item could not be converted.');
      return false;
    }
  }, [closeContextMenu, isEditorNavigationCurrent, operationCoordinator, prepareEditorNavigationTicket, setItemActionNotice, stateRef]);

  const getBoardTemplateState = useCallback(async (targetBoardId: any) => {
    const source: any = stateRef.current;
    if (!source || source.namespace !== 'owner' || source.accessRole !== 'owner' || source.isReadOnly
        || typeof targetBoardId !== 'string') return null;
    const { actorIdentity, boardKey } = source;
    const isCurrent = () => stateRef.current?.actorIdentity === actorIdentity
      && stateRef.current?.boardKey === boardKey
      && stateRef.current?.boardLoaded && stateRef.current?.loadedBoardKey === boardKey;
    try { return await operationCoordinator.getBoardTemplateState(boardKey, targetBoardId, { isCurrent }); }
    catch { return null; }
  }, [operationCoordinator, stateRef]);

  const setBoardTemplate = useCallback(async (targetBoardId: any, isTemplate: any, expectedCurrent: any) => {
    const source: any = stateRef.current;
    if (!source || source.namespace !== 'owner' || source.accessRole !== 'owner' || source.isReadOnly
        || typeof targetBoardId !== 'string') return false;
    const { actorIdentity, boardKey } = source;
    closeContextMenu();
    const ticket = await prepareEditorNavigationTicket();
    const isCurrent = () => Boolean(ticket && isEditorNavigationCurrent(ticket)
      && stateRef.current?.actorIdentity === actorIdentity
      && stateRef.current?.boardKey === boardKey
      && stateRef.current?.boardLoaded && stateRef.current?.loadedBoardKey === boardKey);
    if (!isCurrent()) return false;
    try {
      await operationCoordinator.setBoardTemplate(boardKey, targetBoardId, isTemplate, { isCurrent, expectedCurrent });
      return true;
    } catch (error: any) {
      if (isCurrent()) setItemActionNotice(error.message || 'The board template status could not be changed.');
      return false;
    }
  }, [closeContextMenu, isEditorNavigationCurrent, operationCoordinator, prepareEditorNavigationTicket, setItemActionNotice, stateRef]);

  return {
    openBoardInNewTab, copyBoardLink, getBoardTemplateState, setBoardTemplate, convertColumn, convertNoteOrDocument,
    handleBoardReferenceGesture
  };
}
