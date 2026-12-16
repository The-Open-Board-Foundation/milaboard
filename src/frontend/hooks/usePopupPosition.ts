import { useLayoutEffect, type RefObject } from 'react';

type Placement = 'right-start' | 'right-center' | 'bottom-start' | 'bottom-center' | 'bottom-end' | 'top-center' | 'point';

interface PopupPositionOptions {
  open?: boolean;
  popupRef: RefObject<HTMLElement | null>;
  anchorRef?: RefObject<HTMLElement | null>;
  anchorElement?: HTMLElement | null;
  x?: number;
  y?: number;
  placement?: Placement;
  narrowPlacement?: Placement;
  gap?: number;
  margin?: number;
  topOffset?: number;
  positionKey?: string;
  arrow?: boolean;
  scaleGap?: boolean;
  stayBelowAnchor?: boolean;
  minimumRightSideWidth?: number;
  viewportEndOffset?: number | ((layoutWidth: number) => number);
  viewportBottomInset?: number;
}

/** Position a fixed popup within the visible part of the layout viewport. */
export function usePopupPosition({
  open = true, popupRef, anchorRef, anchorElement, x = 8, y = 8,
  placement = 'right-start', gap = 8, topOffset = 0, positionKey, arrow = false,
  narrowPlacement, margin = 8, scaleGap = false, stayBelowAnchor = false, minimumRightSideWidth, viewportEndOffset, viewportBottomInset
}: PopupPositionOptions) {
  useLayoutEffect(() => {
    if (!open) return undefined;
    const viewport = window.visualViewport;
    const update = () => {
      const popup = popupRef.current;
      if (!popup) return;
      const anchor = (anchorElement ?? anchorRef?.current)?.getBoundingClientRect();
      const viewportWidth = viewport?.width ?? window.innerWidth;
      const minLeft = (viewport?.offsetLeft ?? 0) + margin;
      const minTop = (viewport?.offsetTop ?? 0) + margin;
      const right = minLeft + viewportWidth - margin * 2;
      const bottom = minTop + (viewport?.height ?? window.innerHeight) - margin - Math.max(margin, viewportBottomInset ?? margin);
      const side = narrowPlacement && viewportWidth < 640 ? narrowPlacement : placement;
      const distance = scaleGap ? gap * (Number.parseFloat(getComputedStyle(popup).getPropertyValue('--mila-ui-scale')) || 1) : gap;
      const belowTop = anchor ? Math.max(minTop, anchor.bottom + distance) : null;
      const fixedBelowTop = stayBelowAnchor && side.startsWith('bottom-') ? belowTop : null;
      const rightSideWidth = anchor ? Math.floor(right - Math.max(minLeft, anchor.right + distance)) : 0;
      const canFitOnRight = minimumRightSideWidth !== undefined && rightSideWidth >= minimumRightSideWidth
        && (side === 'right-start' || side === 'right-center') && viewportEndOffset === undefined;
      const maxWidth = canFitOnRight ? rightSideWidth : right - minLeft;
      popup.style.setProperty('--mila-popup-max-width', `${Math.max(1, maxWidth)}px`);
      popup.style.setProperty('--mila-popup-max-height', `${Math.max(fixedBelowTop === null ? 1 : 0, bottom - (fixedBelowTop ?? minTop))}px`);
      // Opening animations can scale the popup before it reaches its layout size.
      const width = popup.offsetWidth;
      const height = popup.offsetHeight;
      let left = x;
      let top = y;
      let above = false;
      let leftSide = false;
      if (anchor) {
        if (side.startsWith('bottom-') || side === 'top-center') {
          left = anchor.left;
          if (side === 'bottom-end') left = anchor.right - width;
          if (side === 'bottom-center' || side === 'top-center') left += (anchor.width - width) / 2;
          const proposedTop = anchor.bottom + distance;
          const roomAbove = anchor.top - distance - minTop;
          const roomBelow = bottom - proposedTop;
          above = fixedBelowTop === null && (
            (side === 'top-center' && roomAbove >= height)
            || (roomBelow < height && roomAbove > roomBelow)
          );
          top = above ? anchor.top - distance - height : proposedTop;
        } else {
          left = anchor.right + distance;
          top = anchor.top + topOffset;
          if (side === 'right-center') top += (anchor.height - height) / 2;
          leftSide = left + width > right && anchor.left - minLeft > right - anchor.right;
          if (leftSide) left = anchor.left - distance - width;
        }
      } else if (side === 'point' && y + height > bottom && y - height >= minTop) {
        top = y - height;
      }
      if (viewportEndOffset !== undefined) {
        const endOffset = typeof viewportEndOffset === 'function' ? viewportEndOffset(window.innerWidth) : viewportEndOffset;
        left = right - width - Math.max(0, endOffset - margin);
      }
      left = Math.max(minLeft, Math.min(left, right - width));
      popup.style.left = `${left}px`;
      if (viewportBottomInset !== undefined) top = bottom - height;
      top = fixedBelowTop ?? Math.max(minTop, Math.min(top, bottom - height));
      popup.style.top = `${top}px`;
      if (anchor && arrow) {
        if (side === 'right-center') {
          const center = anchor.top + anchor.height / 2 - top;
          popup.style.setProperty('--mila-popup-arrow-top', `${Math.max(14, Math.min(center, height - 14))}px`);
          popup.dataset.popupLeft = String(leftSide);
        }
        const center = anchor.left + anchor.width / 2 - left;
        popup.style.setProperty('--mila-popup-arrow-left', `${Math.max(8, Math.min(center - 6.5, width - 21))}px`);
        popup.dataset.popupAbove = String(above);
      }
    };

    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    const anchorNode = anchorElement ?? anchorRef?.current;
    if (anchorNode) observer?.observe(anchorNode);
    const header = stayBelowAnchor ? anchorNode?.closest('[data-presentation-topbar], header') : null;
    if (header && header !== anchorNode) observer?.observe(header);
    if (popupRef.current) observer?.observe(popupRef.current);
    const board = anchorNode?.closest('[data-board-surface]');
    const movementObserver = board && typeof MutationObserver === 'function' ? new MutationObserver(update) : null;
    // Canvas pan and zoom change ancestor transforms without resizing the anchor.
    if (movementObserver) {
      for (let node = anchorNode; node; node = node.parentElement) {
        movementObserver.observe(node, { attributes: true, attributeFilter: ['style'] });
        if (node === board) break;
      }
    }
    return () => {
      movementObserver?.disconnect();
      observer?.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
    };
  }, [anchorElement, anchorRef, arrow, gap, margin, minimumRightSideWidth, narrowPlacement, open, placement, popupRef, positionKey, scaleGap, stayBelowAnchor, topOffset, viewportEndOffset, viewportBottomInset, x, y]);
}
