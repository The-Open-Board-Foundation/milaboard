import { useLayoutEffect, useRef, type RefObject } from 'react';
import { isCanvasNavigationTargetExcluded } from './navigationGuards';

export interface TouchPoint {
  x: number;
  y: number;
}

export type CanvasTouchMove = (from: TouchPoint, to: TouchPoint, factor: number) => void;

function permitsCanvasTouch(board: HTMLElement, target: EventTarget | null) {
  if (!(target instanceof Element) || !board.contains(target) || isCanvasNavigationTargetExcluded(target)) return false;
  for (let node: Element | null = target; node && node !== board; node = node.parentElement) {
    if (node.matches('[contenteditable]:not([contenteditable="false"]), [data-note-toolbar], [role="grid"], [role="scrollbar"], [data-ignore-touch-scroll], video, audio')) return false;
    const style = getComputedStyle(node);
    if ((node.scrollHeight > node.clientHeight && /auto|scroll/.test(style.overflowY))
        || (node.scrollWidth > node.clientWidth && /auto|scroll/.test(style.overflowX))) return false;
  }
  return true;
}

function readPair(touches: TouchList) {
  const [first, second] = [touches[0], touches[1]];
  return {
    center: { x: (first.clientX + second.clientX) / 2, y: (first.clientY + second.clientY) / 2 },
    distance: Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY)
  };
}

/** Touch events keep their original targets, including when a finger leaves the canvas. */
export function useCanvasTouchNavigation(boardRef: RefObject<HTMLElement | null>, enabled: boolean, scope: string,
  onMove?: CanvasTouchMove, onStart?: () => void) {
  const callbacks = useRef({ onMove, onStart });
  useLayoutEffect(() => { callbacks.current = { onMove, onStart }; }, [onMove, onStart]);

  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board || !enabled) return;
    let firstTouch: number | null = null;
    let pair: ReturnType<typeof readPair> | null = null;
    let claimed = false;
    let pinching = false;

    const start = (event: TouchEvent) => {
      if (event.touches.length === 1) {
        const touch = event.touches[0];
        firstTouch = permitsCanvasTouch(board, touch.target) ? touch.identifier : null;
      } else if (claimed) {
        pair = null;
        if (event.cancelable) event.preventDefault();
      } else if (event.touches.length === 2 && event.cancelable) {
        const touches = Array.from(event.touches);
        const changedIds = new Set(Array.from(event.changedTouches, touch => touch.identifier));
        // A scope change can leave fingers on the screen. Only take over
        // when both contacts are new here, or the second joins our first.
        const newPair = touches.every(touch => changedIds.has(touch.identifier));
        const joinsFirst = changedIds.size === 1 && touches.some(touch => touch.identifier === firstTouch
          && !changedIds.has(touch.identifier)) && touches.some(touch => changedIds.has(touch.identifier));
        if ((!newPair && !joinsFirst) || !touches.every(touch => permitsCanvasTouch(board, touch.target))) return;
        event.preventDefault();
        claimed = true;
        pinching = false;
        pair = readPair(event.touches);
        callbacks.current.onStart?.();
      }
    };
    const move = (event: TouchEvent) => {
      if (!claimed) return;
      if (!event.cancelable) {
        pair = null;
        return;
      }
      event.preventDefault();
      if (!pair || event.touches.length !== 2) {
        pair = null;
        return;
      }
      const next = readPair(event.touches);
      if (!pinching && Math.abs(next.distance - pair.distance) >= 2) pinching = true;
      const factor = pinching && pair.distance > 0 && next.distance > 0 ? next.distance / pair.distance : 1;
      callbacks.current.onMove?.(pair.center, next.center, factor);
      pair = { center: next.center, distance: pinching ? next.distance : pair.distance };
    };
    const end = (event: TouchEvent) => {
      if (claimed && event.cancelable) event.preventDefault();
      pair = null;
      firstTouch = null;
      if (!event.touches.length) claimed = false;
    };
    const blockAdditionalPointer = (event: PointerEvent) => {
      if (event.pointerType === 'touch' && (claimed || (firstTouch !== null && !event.isPrimary
          && permitsCanvasTouch(board, event.target)))) {
        event.stopPropagation();
      }
    };

    board.addEventListener('pointerdown', blockAdditionalPointer, true);
    window.addEventListener('touchstart', start, { passive: false, capture: true });
    window.addEventListener('touchmove', move, { passive: false, capture: true });
    window.addEventListener('touchend', end, { passive: false, capture: true });
    window.addEventListener('touchcancel', end, true);
    return () => {
      board.removeEventListener('pointerdown', blockAdditionalPointer, true);
      window.removeEventListener('touchstart', start, true);
      window.removeEventListener('touchmove', move, true);
      window.removeEventListener('touchend', end, true);
      window.removeEventListener('touchcancel', end, true);
    };
  }, [boardRef, enabled, scope]);
}
