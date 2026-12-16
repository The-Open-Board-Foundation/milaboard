import { useCallback, useLayoutEffect, useRef, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { CARD_PICKUP_THRESHOLD } from '../canvas/interactions/constants';
import { isCanvasNavigationTargetExcluded } from '../canvas/navigationGuards';

export type NoteClickPoint = { left: number; top: number };

const hasModifier = (event: Pick<MouseEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>) =>
  event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;

export const isNoteControl = (target: EventTarget | null) => isCanvasNavigationTargetExcluded(target)
  || (target instanceof Element && Boolean(target.closest('[data-note-toolbar], [data-attached-comment-request]')));

/** Record selection before the board's pointer-down handler can change it. */
export function useSelectedNoteClick<T extends HTMLElement = HTMLDivElement>(
  enabled: boolean,
  scope: string,
  onEdit: (point: NoteClickPoint) => void,
  nativeTarget?: RefObject<T | null>,
) {
  const released = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const tracking = useRef<AbortController | null>(null);

  useLayoutEffect(() => () => {
    tracking.current?.abort();
    released.current = null;
  }, [enabled, scope]);

  const trackPress = useCallback((event: globalThis.PointerEvent, currentTarget: T) => {
    tracking.current?.abort();
    released.current = null;
    if (!enabled || event.defaultPrevented || event.button !== 0 || !event.isPrimary
        || (!nativeTarget && event.pointerType === 'touch') || hasModifier(event) || isNoteControl(event.target)) return;

    const { pointerId, clientX, clientY } = event;
    const doc = currentTarget.ownerDocument;
    const controller = new AbortController();
    tracking.current = controller;
    const options = { capture: true, signal: controller.signal };
    const cancel = () => controller.abort();
    const moved = (pointer: globalThis.PointerEvent) =>
      Math.abs(pointer.clientX - clientX) + Math.abs(pointer.clientY - clientY) >= CARD_PICKUP_THRESHOLD;

    doc.addEventListener('pointermove', pointer => {
      if (pointer.pointerId === pointerId && moved(pointer)) cancel();
    }, options);
    doc.addEventListener('pointerup', pointer => {
      if (pointer.pointerId !== pointerId) return;
      if (!moved(pointer) && pointer.target instanceof Node && currentTarget.contains(pointer.target)) {
        released.current = { pointerId, x: pointer.clientX, y: pointer.clientY };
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
    doc.defaultView?.addEventListener('blur', cancel, { signal: controller.signal });
  }, [enabled, nativeTarget]);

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
    const click = released.current;
    released.current = null;
    if (!enabled || !click || event.defaultPrevented || (nativeTarget ? event.detail < 1 : event.detail !== 1) || event.button !== 0
        || hasModifier(event) || isNoteControl(event.target)
        || Math.abs(event.clientX - click.x) + Math.abs(event.clientY - click.y) >= CARD_PICKUP_THRESHOLD) return;
    if ('pointerId' in event.nativeEvent && event.nativeEvent.pointerId !== click.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    onEdit({ left: event.clientX, top: event.clientY });
  };

  return {
    onPointerDownCapture: (event: PointerEvent<T>) => trackPress(event.nativeEvent, event.currentTarget),
    onClick,
  };
}
