import { usePopupPosition } from './usePopupPosition';

/** Place a portal popup to the right of its anchor and keep it in the viewport. */
export function useAnchoredPopupPosition(open: any, anchorRef: any, popupRef: any, gap = 8, topOffset = 0) {
  usePopupPosition({ open, anchorRef, popupRef, gap, topOffset });
}
