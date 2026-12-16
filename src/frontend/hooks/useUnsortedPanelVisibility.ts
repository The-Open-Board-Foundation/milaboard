import { useCallback, useState } from 'react';

/** Reveal cards on entry when a board has content only in Unsorted. */
export function useUnsortedPanelVisibility(
  boardKey: string | null, canvasCount: number, unsortedCount: number, dragging: boolean
) {
  const [choice, setChoice] = useState<{ boardKey: string | null; open: boolean } | null>(null);
  const [previous, setPrevious] = useState<{
    boardKey: string | null;
    open: boolean;
    hadItems: boolean;
    dragging: boolean;
  } | null>(null);
  const current = previous?.boardKey === boardKey ? previous : null;
  const hasItems = unsortedCount > 0;
  const emptiedDuringDrag = current?.dragging && !dragging && current.hadItems && !hasItems;
  const preferred = choice?.boardKey === boardKey ? choice.open : canvasCount === 0 && hasItems;
  // A pickup promotes the card to the canvas before the pointer is released.
  // Keep the drop target and canvas bounds stable until the gesture settles.
  const open = dragging && current ? current.open : !emptiedDuringDrag && preferred;

  const hadItems = dragging ? current?.hadItems ?? hasItems : hasItems;
  if (!current || current.open !== open || current.hadItems !== hadItems || current.dragging !== dragging) {
    setPrevious({ boardKey, open, hadItems, dragging });
    if (emptiedDuringDrag) setChoice({ boardKey, open: false });
  }

  const setOpen = useCallback((value: boolean) => setChoice({ boardKey, open: value }), [boardKey]);
  return [open, setOpen] as const;
}
