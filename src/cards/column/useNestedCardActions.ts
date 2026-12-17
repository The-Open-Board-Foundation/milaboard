import { useCallback } from 'react';
import { getNestedCardIds } from '../../frontend/features/boards/nestedSelection';
import { mapNestedCommandSelection, resolveNestedCommandSelection, sameNestedCommandSelection } from '../../frontend/features/boards/nestedSelectionCommands';
import { hasProtectedNoteContent } from '../../frontend/lib/noteTrashProtection';
import { keepSectionRenderableArrows } from '../../shared/domain/boardItems';

export function useNestedCardActions({
  updateAllItemsForCurrentScope,
  stateRef,
  isReadOnly,
  setNestedSelection,
  setSelectedItemIds,
  setEditingItemId,
  onNotice
}: any) {
  const deleteNestedCard = useCallback((target = stateRef.current?.nestedSelection, { protectNotes = false } = {}) => {
    if (!target || isReadOnly || !sameNestedCommandSelection(target, stateRef.current?.nestedSelection)) return false;
    const updated = updateAllItemsForCurrentScope((prev: any) => {
      if (!sameNestedCommandSelection(target, stateRef.current?.nestedSelection)) return prev;
      const selection = resolveNestedCommandSelection(prev, target);
      if (!selection) return prev;
      if (protectNotes && selection.cards.some(hasProtectedNoteContent)) {
        onNotice?.('This selection contains note content. To delete it, open the context menu and choose Move to Trash.');
        return prev;
      }
      return keepSectionRenderableArrows(mapNestedCommandSelection(prev, selection, () => null));
    });
    if (!updated) return false;
    const removed = new Set(getNestedCardIds(target));
    setNestedSelection((current: any) => sameNestedCommandSelection(target, current) ? null : current);
    setEditingItemId?.((current: any) => removed.has(current) ? null : current);
    setSelectedItemIds([]);
    return true;
  }, [isReadOnly, onNotice, setEditingItemId, setNestedSelection, setSelectedItemIds, stateRef, updateAllItemsForCurrentScope]);

  const toggleNestedCardLock = useCallback((target: any) => {
    if (!target || isReadOnly || !sameNestedCommandSelection(target, stateRef.current?.nestedSelection)) return false;
    return updateAllItemsForCurrentScope((prev: any) => {
      if (!sameNestedCommandSelection(target, stateRef.current?.nestedSelection)) return prev;
      const selection = resolveNestedCommandSelection(prev, target);
      if (!selection || selection.hasLockedContainer) return prev;
      const locked = !selection.cards.every(card => card.data?.locked === true);
      return mapNestedCommandSelection(prev, selection, item => Boolean(item.data?.locked) === locked
        ? item : { ...item, data: { ...item.data, locked } });
    });
  }, [isReadOnly, stateRef, updateAllItemsForCurrentScope]);

  return { deleteNestedCard, toggleNestedCardLock };
}

export default useNestedCardActions;
