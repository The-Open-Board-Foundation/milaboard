import { useCallback, useState } from 'react';

/** Reveal cards on entry when a board has content only in Unsorted. */
export function useUnsortedPanelVisibility(boardKey, canvasItems, unsortedItems) {
  const [choice, setChoice] = useState(null);
  const open = choice?.boardKey === boardKey ? choice.open : canvasItems.length === 0 && unsortedItems.length > 0;
  const setOpen = useCallback(value => setChoice({ boardKey, open: Boolean(value) }), [boardKey]);
  return [open, setOpen];
}
