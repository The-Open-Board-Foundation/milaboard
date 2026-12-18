import type { NestedSelection } from '../tools/toolContext';
import { useCallback } from 'react';
import { getSelectionTargets, type SelectionTarget } from '../features/boards/nestedSelection';
import { SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections';
import type { useWorkspaceCardPresentation } from './useWorkspaceCardPresentation';

interface WorkspaceUnsortedPanelOptions {
  isReadOnly: boolean;
  setEditingItemId: React.Dispatch<any>;
  canSelectItems: boolean;
  stateRef: React.RefObject<any>;
  coordinatorBoardKey: string;
  itemPresentationActorIdentity: string | null;
  finishActiveEditor: any;
  clearAttachedThreadSelection: () => void;
  contextMenu: any;
  closeContextMenu: () => void;
  setSelectedItemIds: React.Dispatch<any>;
  setNestedSelection: React.Dispatch<React.SetStateAction<NestedSelection | null>>;
  itemPresentationActions: any;
  activeEditorActions: any;
  activeEditorMode: any;
  selectedItemPresentation: any;
  selectedPresentationDefinition: ReturnType<typeof useWorkspaceCardPresentation>['selectedPresentationDefinition'];
  setItemActionNotice: React.Dispatch<any>;
  setSelectionTargets: (targets: SelectionTarget[], includeTopLevel?: boolean) => void;
  boardRef: React.RefObject<any>;
  setIsUnsortedOpen: (value: boolean) => void;
}

export function useWorkspaceUnsortedPanel({
  isReadOnly, setEditingItemId, canSelectItems, stateRef, coordinatorBoardKey, itemPresentationActorIdentity,
  finishActiveEditor, clearAttachedThreadSelection, contextMenu, closeContextMenu, setSelectedItemIds,
  setNestedSelection, itemPresentationActions, activeEditorActions, activeEditorMode, selectedItemPresentation,
  selectedPresentationDefinition, setItemActionNotice, setSelectionTargets, boardRef, setIsUnsortedOpen
}: WorkspaceUnsortedPanelOptions) {
  const setAnyEditingItem = useCallback((id: any) => {
    if (!isReadOnly || id == null) setEditingItemId(id);
  }, [isReadOnly, setEditingItemId]);
  const prepareUnsortedItemPointerDown = useCallback((event: any, item: any) => {
    if (!canSelectItems) return false;
    const current: any = stateRef.current;
    if (!current || current.boardKey !== coordinatorBoardKey || current.loadedBoardKey !== coordinatorBoardKey
      || current.actorIdentity !== itemPresentationActorIdentity || !current.canSelectItems || !current.boardLoaded
      || !current.allItems.some((candidate: any) => candidate.id === item.id && itemSection(candidate) === SECTION_UNSORTED)) return false;

    finishActiveEditor?.();
    setEditingItemId(null);
    clearAttachedThreadSelection();
    if (contextMenu.visible) closeContextMenu();
    return true;
  }, [canSelectItems, clearAttachedThreadSelection, closeContextMenu, contextMenu.visible, coordinatorBoardKey, finishActiveEditor, itemPresentationActorIdentity, setEditingItemId, stateRef]);
  const clearUnsortedSelection = useCallback(() => {
    if (!canSelectItems) return false;
    const current: any = stateRef.current;
    if (!current || current.boardKey !== coordinatorBoardKey || current.loadedBoardKey !== coordinatorBoardKey
      || current.actorIdentity !== itemPresentationActorIdentity || !current.canSelectItems || !current.boardLoaded) return false;
    finishActiveEditor?.();
    setEditingItemId(null);
    setSelectedItemIds([]);
    clearAttachedThreadSelection();
    setNestedSelection(null);
    if (contextMenu.visible) closeContextMenu();
    return true;
  }, [canSelectItems, clearAttachedThreadSelection, closeContextMenu, contextMenu.visible, coordinatorBoardKey, finishActiveEditor, itemPresentationActorIdentity, setEditingItemId, setNestedSelection, setSelectedItemIds, stateRef]);

  async function closeUnsortedPanel() {
    const source = stateRef.current;
    if (!source?.boardLoaded || source.loadedBoardKey !== source.boardKey) return false;
    const unsortedIds = new Set<string>();
    for (const item of source.allItems) {
      if (itemSection(item) !== SECTION_UNSORTED) continue;
      unsortedIds.add(item.id);
      if (item.type === 'column' && Array.isArray(item.data?.cards)) {
        for (const card of item.data.cards) unsortedIds.add(card.id);
      }
    }

    const presentationInPanel = (key: string | null) => {
      const entry = itemPresentationActions.getItemPresentation(key);
      return entry && (unsortedIds.has(entry.itemId) || (entry.containerId && unsortedIds.has(entry.containerId)));
    };
    const editorInPanel = unsortedIds.has(source.editingItemId) || presentationInPanel(activeEditorActions.itemPresentationKey)
      || (activeEditorMode === 'comment' && unsortedIds.has(source.attachedThreadSelection?.rootItemId));
    if (editorInPanel) {
      try {
        if (await finishActiveEditor(source.boardIdentity) === false) return false;
        const afterEditor = stateRef.current;
        if (afterEditor?.boardIdentity !== source.boardIdentity || afterEditor.actorIdentity !== source.actorIdentity
            || afterEditor.loadedBoardKey !== source.boardKey) return false;
        if (selectedItemPresentation && unsortedIds.has(selectedItemPresentation.itemId)
            && await selectedPresentationDefinition?.finishEditing?.(selectedItemPresentation) === false) return false;
      } catch {
        if (stateRef.current?.boardIdentity === source.boardIdentity) setItemActionNotice('Finish editing before closing Unsorted.');
        return false;
      }
    }

    const current = stateRef.current;
    if (!current?.boardLoaded || current.boardIdentity !== source.boardIdentity || current.actorIdentity !== source.actorIdentity
        || current.loadedBoardKey !== source.boardKey
        || (current.editingItemId !== source.editingItemId && unsortedIds.has(current.editingItemId))) return false;
    if (unsortedIds.has(current.editingItemId)) setEditingItemId(null);
    if (current.selectedItemIds.some((id: string) => unsortedIds.has(id))) {
      setSelectedItemIds((ids: string[]) => ids.filter(id => !unsortedIds.has(id)));
    }
    if (current.nestedSelection) {
      const targets = getSelectionTargets(current.nestedSelection);
      const remaining = targets.filter(target => !unsortedIds.has(target.cardId));
      if (remaining.length !== targets.length) setSelectionTargets(remaining);
    }
    if (unsortedIds.has(current.attachedThreadSelection?.rootItemId)) clearAttachedThreadSelection();
    if (presentationInPanel(itemPresentationActions.getActiveItemPresentationKey())) itemPresentationActions.setActiveItemPresentation(null);
    if (contextMenu.unsorted || unsortedIds.has(contextMenu.columnId || contextMenu.itemId)
        || getSelectionTargets(contextMenu.nestedGroup).some(target => unsortedIds.has(target.cardId))) closeContextMenu();
    const focus = document.activeElement;
    if (focus?.closest('#unsorted-dropzone') && !focus.closest('[data-unsorted-close]')) {
      boardRef.current?.focus({ preventScroll: true });
    }
    setIsUnsortedOpen(false);
    return true;
  }

  return {
    closeUnsortedPanel, prepareUnsortedItemPointerDown, clearUnsortedSelection, setAnyEditingItem
  };
}
