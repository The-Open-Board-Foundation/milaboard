import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { CARD_PICKUP_THRESHOLD } from '../canvas/interactions/constants';

const CLICK_TIMEOUT_MS = 500;

/** Route a completed nested-card click after board drag handling has seen it. */
export function usePresentationClick({ enabled, onFocus, containerId }: any) {
  const optionsRef = useRef({ enabled, onFocus, containerId });
  const pendingRef = useRef<any>(null);
  const cleanupRef = useRef<any>(null);

  useLayoutEffect(() => {
    optionsRef.current = { enabled, onFocus, containerId };
  }, [containerId, enabled, onFocus]);

  const clearPending = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    pendingRef.current = null;
  }, []);

  useEffect(() => {
    if (!enabled) clearPending();
  }, [clearPending, enabled]);
  useEffect(() => () => clearPending(), [clearPending]);

  const begin = useCallback((event: any, cardId: any) => {
    clearPending();
    if (!optionsRef.current.enabled || event.button !== 0 || event.isPrimary === false || !cardId) return;

    const pending: any = {
      cardId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      endX: event.clientX,
      endY: event.clientY,
      released: false,
      timeout: null as any
    };
    pendingRef.current = pending;

    const cleanup = () => {
      document.removeEventListener('pointerdown', cancelOnNextPointerDown, true);
      document.removeEventListener('pointermove', cancelOnDrag, true);
      document.removeEventListener('pointerup', markReleased, true);
      document.removeEventListener('pointercancel', cancelOnPointerCancel, true);
      document.removeEventListener('click', routeClick, true);
      if (pending.timeout !== null) window.clearTimeout(pending.timeout);
    };
    const cancelOnNextPointerDown = () => clearPending();
    const cancelOnDrag = (moveEvent: any) => {
      if (moveEvent.pointerId !== pending.pointerId) return;
      if (Math.abs(moveEvent.clientX - pending.startX) + Math.abs(moveEvent.clientY - pending.startY) >= CARD_PICKUP_THRESHOLD) clearPending();
    };
    const markReleased = (upEvent: any) => {
      if (upEvent.pointerId !== pending.pointerId || pendingRef.current !== pending) return;
      pending.released = true;
      pending.endX = upEvent.clientX;
      pending.endY = upEvent.clientY;
      pending.timeout = window.setTimeout(clearPending, CLICK_TIMEOUT_MS);
    };
    const cancelOnPointerCancel = (cancelEvent: any) => {
      if (cancelEvent.pointerId === pending.pointerId) clearPending();
    };
    const routeClick = (clickEvent: any) => {
      if (pendingRef.current !== pending || !pending.released || clickEvent.detail < 1) return;
      if (Math.abs(clickEvent.clientX - pending.endX) > 3 || Math.abs(clickEvent.clientY - pending.endY) > 3) return;
      const hit = document.elementFromPoint(clickEvent.clientX, clickEvent.clientY);
      const hitCardId = hit instanceof Element ? hit.closest('[data-column-card-id]')?.getAttribute('data-column-card-id') : null;
      if (hitCardId !== pending.cardId) return;
      const current = optionsRef.current;
      clearPending();
      if (!current.enabled) return;
      clickEvent.preventDefault();
      clickEvent.stopImmediatePropagation();
      current.onFocus?.(pending.cardId, current.containerId, clickEvent);
    };

    cleanupRef.current = cleanup;
    document.addEventListener('pointerdown', cancelOnNextPointerDown, true);
    document.addEventListener('pointermove', cancelOnDrag, true);
    document.addEventListener('pointerup', markReleased, true);
    document.addEventListener('pointercancel', cancelOnPointerCancel, true);
    document.addEventListener('click', routeClick, true);
  }, [clearPending]);

  return begin;
}
