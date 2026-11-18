import { useLayoutEffect } from 'react';

/** Keep a fixed popup inside the viewport, including after its contents change. */
export function usePopupPosition({ open = true, popupRef, anchorRef = undefined, x = 8, y = 8, placement = 'right-start', gap = 8, topOffset = 0 }: any) {
  useLayoutEffect(() => {
    if (!open) return undefined;
    const update = () => {
      const popup = popupRef.current;
      if (!popup) return;
      const bounds = popup.getBoundingClientRect();
      const anchor = anchorRef?.current?.getBoundingClientRect();
      const right = window.innerWidth - 8;
      const bottom = window.innerHeight - 8;
      let left = x;
      let top = y;
      if (anchor) {
        if (placement === 'bottom-end') {
          left = anchor.right - bounds.width;
          top = anchor.bottom + gap;
          if (top + bounds.height > bottom) top = anchor.top - gap - bounds.height;
        } else {
          left = anchor.right + gap;
          top = anchor.top + topOffset;
          if (left + bounds.width > right) left = anchor.left - gap - bounds.width;
        }
      }
      popup.style.left = `${Math.max(8, Math.min(left, right - bounds.width))}px`;
      popup.style.top = `${Math.max(8, Math.min(top, bottom - bounds.height))}px`;
    };

    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    if (anchorRef?.current) observer?.observe(anchorRef.current);
    if (popupRef.current) observer?.observe(popupRef.current);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [anchorRef, gap, open, placement, popupRef, topOffset, x, y]);
}
