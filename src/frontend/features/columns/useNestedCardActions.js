import { useCallback } from 'react';
import { keepSectionRenderableArrows } from '../../../shared/domain/boardItems.js';

export function useNestedCardActions({
  updateAllItemsForCurrentScope,
  stateRef,
  isReadOnly,
  setNestedSelection,
  setSelectedItemIds
}) {
  const deleteNestedCard = useCallback((target = stateRef.current?.nestedSelection) => {
    if (!target || isReadOnly) return;
    updateAllItemsForCurrentScope(prev => {
      let changed = false;
      const next = prev.map(item => {
        if (item.id !== target.columnId || item.type !== 'column') return item;
        const cards = Array.isArray(item.data?.cards) ? item.data.cards : [];
        const nextCards = cards.filter(card => card.id !== target.cardId);
        if (nextCards.length === cards.length) return item;
        changed = true;
        return { ...item, data: { ...item.data, cards: nextCards } };
      });
      return changed ? keepSectionRenderableArrows(next) : prev;
    });
    setNestedSelection(null);
    setSelectedItemIds([]);
  }, [isReadOnly, setNestedSelection, setSelectedItemIds, stateRef, updateAllItemsForCurrentScope]);

  const toggleNestedCardLock = useCallback((target) => {
    const matchesSelection = (selection) => selection?.columnId === target?.columnId
      && selection?.cardId === target?.cardId;
    if (!target || isReadOnly || !matchesSelection(stateRef.current?.nestedSelection)) return false;
    return updateAllItemsForCurrentScope(prev => {
      if (isReadOnly || !matchesSelection(stateRef.current?.nestedSelection)) return prev;
      let changed = false;
      const next = prev.map(item => {
        if (item.id !== target.columnId || item.type !== 'column') return item;
        const cards = Array.isArray(item.data?.cards) ? item.data.cards : [];
        const cardIndex = cards.findIndex(card => card.id === target.cardId);
        if (cardIndex < 0) return item;
        const card = cards[cardIndex];
        const nextCard = { ...card, data: { ...(card.data || {}), locked: card.data?.locked !== true } };
        const nextCards = [...cards];
        nextCards[cardIndex] = nextCard;
        changed = true;
        return { ...item, data: { ...item.data, cards: nextCards } };
      });
      return changed ? next : prev;
    });
  }, [isReadOnly, stateRef, updateAllItemsForCurrentScope]);

  return { deleteNestedCard, toggleNestedCardLock };
}

export default useNestedCardActions;
