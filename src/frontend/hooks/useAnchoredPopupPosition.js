import { usePopupPosition } from './usePopupPosition.js';

/** Place a portal popup to the right of its anchor and keep it in the viewport. */
export function useAnchoredPopupPosition(open, anchorRef, popupRef, gap = 8, topOffset = 0) {
  usePopupPosition({ open, anchorRef, popupRef, gap, topOffset });
}
