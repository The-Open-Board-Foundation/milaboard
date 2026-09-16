import { useEffect } from 'react';
import { createId } from '../../shared/id.js';

// Global board shortcuts read through a live state ref so the listener remains
// stable while still operating on the latest selection and item snapshot.
export function useBoardKeyboardShortcuts({
  stateRef,
  clipboardRef,
  deleteItems,
  deleteNestedCard,
  setItems,
  setSelectedItemIds,
  setEditingItemId,
  closeContextMenu,
  undo,
  redo,
  disabled = false
}) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (disabled) return;
      const activeElement = document.activeElement;
      const activeTag = activeElement?.tagName;
      const contentEditable = activeElement?.getAttribute('contenteditable');
      const isEditingText = activeTag === 'TEXTAREA'
        || activeTag === 'INPUT'
        || contentEditable === 'true'
        || contentEditable === 'plaintext-only';
      if (isEditingText || stateRef.current.drawingMode) return;

      const {
        items,
        selectedItemIds,
        nestedSelection,
        gridSize,
        editingItemId
      } = stateRef.current;
      const selectedSet = new Set(selectedItemIds);

      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (nestedSelection) {
          event.preventDefault();
          deleteNestedCard(nestedSelection);
          closeContextMenu();
          return;
        }
        deleteItems(selectedItemIds);
        closeContextMenu();
      }

      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (selectedItemIds.length === 1 && !editingItemId) {
          const item = items.find((candidate) => candidate.id === selectedItemIds[0]);
          if (item?.type === 'board' || item?.type === 'shortcut') {
            event.preventDefault();
            setEditingItemId(item.id);
          }
        }
      }

      if (!event.ctrlKey && !event.metaKey) return;

      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        closeContextMenu();
        return;
      }

      if (key === 'y') {
        event.preventDefault();
        redo();
        closeContextMenu();
        return;
      }

      if (key === 'c' || key === 'x') {
        clipboardRef.current = items.filter((item) => selectedSet.has(item.id) && item.type !== 'arrow');
        if (key === 'x') deleteItems(selectedItemIds);
      }

      if (key === 'd') {
        event.preventDefault();
        const duplicates = items
          .filter((item) => selectedSet.has(item.id))
          .map((item) => cloneOffsetItem(item, gridSize));
        if (duplicates.length) {
          setItems((previous) => [...previous, ...duplicates]);
          setSelectedItemIds(duplicates.map((item) => item.id));
        }
      }

      if (key === 'v' && clipboardRef.current.length) {
        const clones = clipboardRef.current.map((item) => cloneOffsetItem(item, gridSize));
        setItems((previous) => [...previous, ...clones]);
        setSelectedItemIds(clones.map((item) => item.id));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [clipboardRef, closeContextMenu, deleteItems, deleteNestedCard, redo, setEditingItemId, setItems, setSelectedItemIds, stateRef, undo, disabled]);
}

const cloneOffsetItem = (item, offset) => ({
  ...item,
  id: createId(),
  x: item.x + offset,
  y: item.y + offset,
  data: { ...item.data, createdAt: Date.now() }
});
