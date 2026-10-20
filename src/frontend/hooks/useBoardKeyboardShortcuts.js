import { useEffect } from 'react';
import { SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections.js';
import { isCanvasNavigationTargetExcluded } from '../features/canvas/navigationGuards.js';

// Canonical distances match the observed 8px/40px moves at Small and 10px/50px
// moves at Large.
const CANVAS_NUDGE_DISTANCE = 10;
const CANVAS_NUDGE_SHIFT_DISTANCE = 50;

// Global board shortcuts read through a live state ref so the listener remains
// stable while still operating on the latest selection and item snapshot.
export function useBoardKeyboardShortcuts({
  stateRef,
  clipboardRef,
  copyCommands,
  deleteItems,
  deleteNestedCard,
  setSelectedItemIds,
  setNestedSelection,
  setEditingItemId,
  closeContextMenu,
  moveSelectionForward,
  moveSelectionBackward,
  nudgeSelection,
  dragState,
  undo,
  redo,
  copyOnly = false,
  allowHistory = false,
  disabled = false
}) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (disabled || event.defaultPrevented) return;
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'd') return;
      const activeElement = document.activeElement;
      const activeTag = activeElement?.tagName;
      const contentEditable = activeElement?.getAttribute('contenteditable');
      const eventTarget = event.target instanceof Element ? event.target : null;
      const targetTag = eventTarget?.tagName;
      const targetContentEditable = eventTarget?.getAttribute('contenteditable');
      const isEditingText = activeTag === 'TEXTAREA'
        || activeTag === 'INPUT'
        || contentEditable === 'true'
        || contentEditable === 'plaintext-only'
        || targetTag === 'TEXTAREA'
        || targetTag === 'INPUT'
        || targetContentEditable === 'true'
        || targetContentEditable === 'plaintext-only'
        || eventTarget?.isContentEditable;
      if (isEditingText || stateRef.current.drawingMode) return;

      const key = event.key.toLowerCase();
      const hasCommandModifier = event.ctrlKey || event.metaKey;

      if (copyOnly) {
        if (!hasCommandModifier || event.altKey || (key !== 'c' && key !== 'a' && !(allowHistory && (key === 'z' || key === 'y')))) return;
      }

      const {
        items,
        allItems,
        selectedItemIds,
        nestedSelection,
        editingItemId
      } = stateRef.current;
      const isUnsortedFocus = [event.target, activeElement].some(target => (
        target instanceof Element && target.closest('#unsorted-dropzone')
      ));

      if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey
          && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        const hasCanvasSelection = selectedItemIds.length > 0
          && selectedItemIds.every(id => items.some(item => item.id === id));
        const editingOverlay = isCanvasNavigationTargetExcluded(activeElement)
          || isCanvasNavigationTargetExcluded(event.target);
        if (event.repeat || event.isComposing || event.keyCode === 229 || copyOnly
            || stateRef.current.drawingMode || dragState?.current || nestedSelection
            || isUnsortedFocus || editingOverlay || !hasCanvasSelection) return;

        event.preventDefault();
        if (event.key === 'ArrowUp') moveSelectionForward?.();
        else moveSelectionBackward?.();
        return;
      }

      if (!event.ctrlKey && !event.metaKey && !event.altKey
          && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
        const hasCanvasSelection = selectedItemIds.length > 0
          && selectedItemIds.every(id => items.some(item => item.id === id));
        const editingOverlay = isCanvasNavigationTargetExcluded(activeElement)
          || isCanvasNavigationTargetExcluded(event.target);
        if (event.isComposing || event.keyCode === 229 || copyOnly
            || stateRef.current.drawingMode || dragState?.current || nestedSelection
            || isUnsortedFocus || editingOverlay || !hasCanvasSelection) return;
        const distance = event.shiftKey ? CANVAS_NUDGE_SHIFT_DISTANCE : CANVAS_NUDGE_DISTANCE;
        const delta = event.key === 'ArrowUp' ? { dx: 0, dy: -distance }
          : event.key === 'ArrowDown' ? { dx: 0, dy: distance }
            : event.key === 'ArrowLeft' ? { dx: -distance, dy: 0 }
              : { dx: distance, dy: 0 };
        if (nudgeSelection?.(delta.dx, delta.dy)) event.preventDefault();
        return;
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (copyOnly) return;
        event.preventDefault();
        if (nestedSelection) {
          deleteNestedCard(nestedSelection);
          closeContextMenu();
          return;
        }
        deleteItems(selectedItemIds);
        closeContextMenu();
        return;
      }

      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (copyOnly) return;
        if (!editingItemId && nestedSelection) {
          const column = allItems.find(candidate => candidate.id === nestedSelection.columnId && candidate.type === 'column');
          const item = column?.data?.cards?.find(candidate => candidate.id === nestedSelection.cardId);
          if (item?.type === 'board' || item?.type === 'shortcut' || item?.type === 'file') {
            event.preventDefault();
            setEditingItemId(item.id);
          }
        } else if (!editingItemId && selectedItemIds.length === 1) {
          const item = allItems.find((candidate) => candidate.id === selectedItemIds[0]);
          if (item?.type === 'board' || item?.type === 'shortcut' || item?.type === 'column' || item?.type === 'file') {
            event.preventDefault();
            setEditingItemId(item.id);
          }
        }
      }

      if (!event.ctrlKey && !event.metaKey) return;

      if (key === 'v' && event.altKey) {
        if (copyOnly) return;
        event.preventDefault();
        if (copyCommands.canPasteStyles()) {
          copyCommands.run(copyCommands.pasteStyles());
          closeContextMenu();
        }
        return;
      }

      if (key === 'a' && !event.altKey) {
        event.preventDefault();
        const selectionItems = isUnsortedFocus
          ? (allItems || []).filter(item => itemSection(item) === SECTION_UNSORTED && item.type !== 'arrow')
          : items;
        setSelectedItemIds(selectionItems.map(item => item.id));
        setNestedSelection?.(null);
        closeContextMenu();
        return;
      }

      if (key === 'z') {
        if (copyOnly && !allowHistory) return;
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        closeContextMenu();
        return;
      }

      if (key === 'y') {
        if (copyOnly && !allowHistory) return;
        event.preventDefault();
        redo();
        closeContextMenu();
        return;
      }

      if (key === 'c' || key === 'x') {
        if (copyOnly && key !== 'c') return;
        event.preventDefault();
        if (key === 'c') copyCommands?.copy();
        else copyCommands?.cut();
        closeContextMenu();
        return;
      }

      if (key === 'd') {
        if (copyOnly) return;
        event.preventDefault();
        copyCommands?.run(copyCommands.duplicate());
        closeContextMenu();
        return;
      }

      if (key === 'v' && clipboardRef.current?.version === 1) {
        if (copyOnly) return;
        event.preventDefault();
        copyCommands?.run(copyCommands.paste(isUnsortedFocus ? { section: SECTION_UNSORTED } : undefined));
        closeContextMenu();
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [clipboardRef, closeContextMenu, copyCommands, deleteItems, deleteNestedCard, dragState, moveSelectionBackward, moveSelectionForward, nudgeSelection, redo, setEditingItemId, setSelectedItemIds, setNestedSelection, stateRef, undo, copyOnly, allowHistory, disabled]);
}
