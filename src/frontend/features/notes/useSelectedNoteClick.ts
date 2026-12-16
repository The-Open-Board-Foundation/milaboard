import { useCallback, useLayoutEffect, useRef, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { CARD_PICKUP_THRESHOLD } from '../canvas/interactions/constants';
import { isCanvasNavigationTargetExcluded } from '../canvas/navigationGuards';
import { CANVAS_TOUCH_HOLD_MS, movedCanvasTouch } from '../canvas/canvasTouchGestures';

export type NoteClickPoint = { left: number; top: number };
type PointerPoint = Pick<globalThis.PointerEvent, 'clientX' | 'clientY' | 'pointerId' | 'pointerType'>;
type ReleasedPress = PointerPoint & { timeStamp: number };

const TOUCH_CLICK_TIMEOUT_MS = 700;

const hasModifier = (event: Pick<MouseEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>) =>
  event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;

export const isNoteControl = (target: EventTarget | null) => isCanvasNavigationTargetExcluded(target)
  || (target instanceof Element && Boolean(target.closest('[data-note-toolbar], [data-attached-comment-request]')));

function withinDistance(start: PointerPoint, end: Pick<PointerPoint, 'clientX' | 'clientY'>) {
  const x = Math.abs(start.clientX - end.clientX);
  const y = Math.abs(start.clientY - end.clientY);
  return start.pointerType === 'touch' ? !movedCanvasTouch(start.clientX, start.clientY, end.clientX, end.clientY)
    : x + y < CARD_PICKUP_THRESHOLD;
}

export function matchesReleasedCardPress(press: ReleasedPress, event: MouseEvent) {
  const native = event.nativeEvent as globalThis.PointerEvent;
  const matchesPointer = !(native.pointerId > 0) || native.pointerId === press.pointerId
    || (press.pointerType === 'touch' && !native.pointerType);
  return matchesPointer && withinDistance(press, event)
    && (press.pointerType !== 'touch' || event.timeStamp - press.timeStamp < TOUCH_CLICK_TIMEOUT_MS);
}

export function trackCardPress(event: ReleasedPress, target: HTMLElement, onRelease: (press: ReleasedPress) => void) {
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  const cancel = () => controller.abort();
  const doc = target.ownerDocument;
  const isTouch = event.pointerType === 'touch';
  doc.addEventListener('pointermove', move => {
    if (move.pointerId === event.pointerId && !withinDistance(event, move)) cancel();
  }, options);
  doc.addEventListener('pointerup', up => {
    if (up.pointerId !== event.pointerId) return;
    if ((!isTouch || up.timeStamp - event.timeStamp < CANVAS_TOUCH_HOLD_MS)
        && withinDistance(event, up) && up.target instanceof Node && target.contains(up.target)) {
      onRelease({ pointerId: up.pointerId, pointerType: event.pointerType, clientX: up.clientX, clientY: up.clientY, timeStamp: up.timeStamp });
    }
    cancel();
  }, options);
  doc.addEventListener('pointerdown', cancel, options);
  doc.addEventListener('pointercancel', cancel, options);
  doc.addEventListener('contextmenu', cancel, options);
  doc.addEventListener('dragstart', cancel, options);
  doc.addEventListener('keydown', key => {
    if (key.key === 'Escape') cancel();
  }, options);
  if (isTouch) {
    doc.addEventListener('touchstart', touch => {
      if (touch.touches.length > 1) cancel();
    }, options);
    doc.addEventListener('scroll', cancel, options);
  }
  doc.defaultView?.addEventListener('blur', cancel, { signal: controller.signal });
  return controller;
}

/** Record selection before the board's pointer-down handler can change it. */
export function useSelectedNoteClick<T extends HTMLElement = HTMLDivElement>(
  enabled: boolean,
  scope: string,
  onEdit: (point: NoteClickPoint) => void,
  nativeTarget?: RefObject<T | null>,
) {
  const released = useRef<ReleasedPress | null>(null);
  const tracking = useRef<AbortController | null>(null);
  const lastPointerType = useRef('');

  useLayoutEffect(() => () => {
    tracking.current?.abort();
    released.current = null;
  }, [enabled, scope]);

  const trackPress = useCallback((event: globalThis.PointerEvent, currentTarget: T) => {
    tracking.current?.abort();
    released.current = null;
    lastPointerType.current = event.pointerType;
    if (!enabled || event.defaultPrevented || event.button !== 0 || !event.isPrimary
        || hasModifier(event) || isNoteControl(event.target)) return;
    tracking.current = trackCardPress(event, currentTarget, press => { released.current = press; });
  }, [enabled]);

  // Unsorted can stop React capture while handling pickup.
  useLayoutEffect(() => {
    const target = nativeTarget?.current;
    if (!enabled || !target) return;
    const doc = target.ownerDocument;
    const onPress = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && target.contains(event.target)) trackPress(event, target);
      else released.current = null;
    };
    doc.addEventListener('pointerdown', onPress, true);
    return () => doc.removeEventListener('pointerdown', onPress, true);
  }, [enabled, nativeTarget, scope, trackPress]);

  const onClick = (event: MouseEvent<T>) => {
    const press = released.current;
    released.current = null;
    if (!enabled || !press || event.defaultPrevented || event.detail < 1
        || (press.pointerType !== 'touch' && !nativeTarget && event.detail !== 1)
        || event.button !== 0 || hasModifier(event) || isNoteControl(event.target)
        || !matchesReleasedCardPress(press, event)) return;
    event.preventDefault();
    event.stopPropagation();
    onEdit({ left: event.clientX, top: event.clientY });
  };

  const isTouchDoubleClick = (event: MouseEvent) => {
    const native = event.nativeEvent as globalThis.PointerEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } };
    return native.pointerType === 'touch' || native.sourceCapabilities?.firesTouchEvents === true
      || (!native.pointerType && lastPointerType.current === 'touch');
  };

  return {
    onPointerDownCapture: (event: PointerEvent<T>) => trackPress(event.nativeEvent, event.currentTarget),
    onClick,
    isTouchDoubleClick,
  };
}
