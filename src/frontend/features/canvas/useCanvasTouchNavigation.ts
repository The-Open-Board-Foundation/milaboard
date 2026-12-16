import { useLayoutEffect, useRef, type RefObject } from 'react';
import { isCanvasNavigationTargetExcluded } from './navigationGuards';
import { canvasTouchTaps, movedCanvasTouch } from './canvasTouchGestures';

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
    firstId: first.identifier,
    secondId: second.identifier,
    center: { x: (first.clientX + second.clientX) / 2, y: (first.clientY + second.clientY) / 2 },
    distance: Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY)
  };
}

/** Touch events keep their original targets, including when a finger leaves the canvas. */
export function useCanvasTouchNavigation(boardRef: RefObject<HTMLElement | null>, enabled: boolean, scope: string,
  onMove?: CanvasTouchMove, onStart?: () => void, isTouchDragActive?: (claimIfHeld?: boolean) => boolean) {
  const callbacks = useRef({ onMove, onStart, isTouchDragActive });
  useLayoutEffect(() => { callbacks.current = { onMove, onStart, isTouchDragActive }; }, [onMove, onStart, isTouchDragActive]);

  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board || !enabled) return;
    let single: (TouchPoint & { identifier: number }) | null = null;
    let pair: ReturnType<typeof readPair> | null = null;
    let phase: 'idle' | 'pending' | 'pan' | 'pair' | 'blocked' = 'idle';
    let pinching = false;
    let tap: { pointerId: number; x: number; y: number; run: () => void } | null = null;
    let suppressTouchClick = false;

    canvasTouchTaps.set(board, (event, run) => {
      if (!permitsCanvasTouch(board, event.target)) return false;
      tap = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, run };
      return true;
    });

    const point = (touch: Touch) => ({ x: touch.clientX, y: touch.clientY, identifier: touch.identifier });
    const claim = (event: TouchEvent) => {
      event.preventDefault();
      tap = null;
      if (!suppressTouchClick) callbacks.current.onStart?.();
      suppressTouchClick = true;
    };

    const start = (event: TouchEvent) => {
      if (phase === 'pair' && pair && event.touches.length === 2) {
        const [first, second] = [event.touches[0].identifier, event.touches[1].identifier];
        if ((first === pair.firstId && second === pair.secondId)
            || (first === pair.secondId && second === pair.firstId)) {
          if (event.cancelable) event.preventDefault();
          return;
        }
      }
      if (event.touches.length === 1 && event.changedTouches.length === 1
          && event.changedTouches[0].identifier === event.touches[0].identifier) {
        const touch = event.touches[0];
        single = permitsCanvasTouch(board, touch.target) ? point(touch) : null;
        phase = single ? 'pending' : 'idle';
        suppressTouchClick = false;
      } else if (phase === 'pair' || phase === 'blocked' || event.touches.length > 2) {
        if (phase === 'idle') return;
        tap = null;
        single = null;
        pair = null;
        phase = 'blocked';
        if (suppressTouchClick && event.cancelable) event.preventDefault();
      } else if (event.touches.length === 2 && event.cancelable) {
        const touches = Array.from(event.touches);
        const changedIds = new Set(Array.from(event.changedTouches, touch => touch.identifier));
        // A scope change can leave fingers on the screen. Only take over
        // when both contacts are new here, or the second joins our first.
        const newPair = touches.every(touch => changedIds.has(touch.identifier));
        const joinsFirst = changedIds.size === 1 && touches.some(touch => touch.identifier === single?.identifier
          && !changedIds.has(touch.identifier)) && touches.some(touch => changedIds.has(touch.identifier));
        tap = null;
        if ((!newPair && !joinsFirst) || !touches.every(touch => permitsCanvasTouch(board, touch.target))) {
          single = null;
          phase = 'blocked';
          return;
        }
        claim(event);
        phase = 'pair';
        single = null;
        pinching = false;
        pair = readPair(event.touches);
      }
    };
    const move = (event: TouchEvent) => {
      if (!event.cancelable) {
        if (phase === 'idle') return;
        tap = null;
        pair = null;
        single = null;
        phase = 'blocked';
        return;
      }
      if (phase === 'blocked') {
        if (suppressTouchClick) event.preventDefault();
        return;
      }
      if ((phase === 'pending' || phase === 'pan') && single && event.touches.length === 1) {
        const next = point(event.touches[0]);
        if (next.identifier !== single.identifier) return;
        if (phase === 'pending') {
          if (!movedCanvasTouch(single.x, single.y, next.x, next.y)) return;
          tap = null;
          if (callbacks.current.isTouchDragActive?.(true)) {
            phase = 'idle';
            return;
          }
          claim(event);
          phase = 'pan';
        } else event.preventDefault();
        callbacks.current.onMove?.(single, next, 1);
        single = next;
        return;
      }
      if (phase !== 'pair' || !pair || event.touches.length !== 2) return;
      event.preventDefault();
      const next = readPair(event.touches);
      if (!pinching && Math.abs(next.distance - pair.distance) >= 2) pinching = true;
      const factor = pinching && pair.distance > 0 && next.distance > 0 ? next.distance / pair.distance : 1;
      callbacks.current.onMove?.(pair.center, next.center, factor);
      pair = { ...next, distance: pinching ? next.distance : pair.distance };
    };
    const end = (event: TouchEvent) => {
      if (suppressTouchClick && event.cancelable) event.preventDefault();
      if (phase === 'pair' && event.type === 'touchend' && event.touches.length === 1) {
        single = point(event.touches[0]);
        pair = null;
        phase = 'pan';
        return;
      }
      pair = null;
      single = null;
      if (event.type === 'touchcancel' || phase !== 'pending') tap = null;
      phase = event.touches.length ? 'blocked' : 'idle';
    };
    const blockAdditionalPointer = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      if (event.isPrimary) {
        tap = null;
        suppressTouchClick = false;
      } else if (phase === 'pan' || phase === 'pair' || (single && permitsCanvasTouch(board, event.target))) event.stopPropagation();
    };
    const finishTap = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || tap?.pointerId !== event.pointerId) return;
      const current = tap;
      tap = null;
      if (event.type === 'pointerup' && !suppressTouchClick && !callbacks.current.isTouchDragActive?.()
          && !movedCanvasTouch(current.x, current.y, event.clientX, event.clientY)) current.run();
    };
    const blockSwipeClick = (event: MouseEvent) => {
      const touchClick = ('pointerType' in event && event.pointerType === 'touch')
        || (event as MouseEvent & { sourceCapabilities?: { firesTouchEvents: boolean } }).sourceCapabilities?.firesTouchEvents;
      if (!suppressTouchClick || !touchClick) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const reset = () => {
      single = null;
      pair = null;
      tap = null;
      phase = 'idle';
    };

    board.addEventListener('pointerdown', blockAdditionalPointer, true);
    board.addEventListener('click', blockSwipeClick, true);
    board.addEventListener('dblclick', blockSwipeClick, true);
    window.addEventListener('pointerup', finishTap, true);
    window.addEventListener('pointercancel', finishTap, true);
    window.addEventListener('touchstart', start, { passive: false, capture: true });
    window.addEventListener('touchmove', move, { passive: false, capture: true });
    window.addEventListener('touchend', end, { passive: false, capture: true });
    window.addEventListener('touchcancel', end, true);
    for (const type of ['blur', 'pagehide', 'popstate', 'milaboard:navigation-committed']) window.addEventListener(type, reset);
    return () => {
      board.removeEventListener('pointerdown', blockAdditionalPointer, true);
      board.removeEventListener('click', blockSwipeClick, true);
      board.removeEventListener('dblclick', blockSwipeClick, true);
      canvasTouchTaps.delete(board);
      window.removeEventListener('pointerup', finishTap, true);
      window.removeEventListener('pointercancel', finishTap, true);
      window.removeEventListener('touchstart', start, true);
      window.removeEventListener('touchmove', move, true);
      window.removeEventListener('touchend', end, true);
      window.removeEventListener('touchcancel', end, true);
      for (const type of ['blur', 'pagehide', 'popstate', 'milaboard:navigation-committed']) window.removeEventListener(type, reset);
    };
  }, [boardRef, enabled, scope]);
}
