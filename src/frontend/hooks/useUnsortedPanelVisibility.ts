import { useCallback, useState } from 'react';

/** Reveal cards on entry when a board has content only in Unsorted. */
export function useUnsortedPanelVisibility(boardKey: any, canvasItems: any, unsortedItems: any) {
  const [choice, setChoice] = useState<any>(null);
  const open = choice?.boardKey === boardKey ? choice.open : canvasItems.length === 0 && unsortedItems.length > 0;
  const setOpen = useCallback((value: any) => setChoice({ boardKey, open: Boolean(value) }), [boardKey]);
  return [open, setOpen];
}
