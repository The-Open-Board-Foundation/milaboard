import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useInterfaceScale } from '../../hooks/useInterfaceSize.js';

const readViewport = () => ({ width: window.innerWidth, height: window.innerHeight });

/** A local enlarged view of the focused canonical item. */
export default function PresentationFocusLayer({ item, dimensions, renderItem, restoreFocusTarget, onClose }) {
  const dialogRef = useRef(null);
  const contentRef = useRef(null);
  const [viewport, setViewport] = useState(() => (typeof window === 'undefined' ? { width: 1024, height: 768 } : readViewport()));
  const [contentMeasurement, setContentMeasurement] = useState(null);
  const measurementKey = `${item?.id || ''}:${dimensions?.width || 0}:${dimensions?.height || 0}`;
  const contentDimensions = contentMeasurement?.key === measurementKey ? contentMeasurement.value : dimensions;
  const baseWidth = dimensions?.width;
  const baseHeight = dimensions?.height;
  const interfaceScale = useInterfaceScale();
  useEffect(() => {
    const update = () => setViewport(readViewport());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useEffect(() => {
    dialogRef.current?.focus({ preventScroll: true });
    return () => {
      requestAnimationFrame(() => {
        const candidates = document.querySelectorAll('[data-column-card-id], [data-board-item-id], [data-unsorted-item-id]');
        const target = [...candidates].find(element => {
          if (restoreFocusTarget?.containerId) {
            return element.getAttribute('data-column-card-id') === restoreFocusTarget.itemId;
          }
          return element.getAttribute('data-board-item-id') === restoreFocusTarget?.itemId
            || element.getAttribute('data-unsorted-item-id') === restoreFocusTarget?.itemId;
        });
        if (target instanceof HTMLElement) target.focus({ preventScroll: true });
      });
    };
  }, [item?.id, restoreFocusTarget?.containerId, restoreFocusTarget?.itemId]);

  useLayoutEffect(() => {
    if (!Number.isFinite(baseWidth) || !Number.isFinite(baseHeight)) return undefined;
    const content = contentRef.current;
    if (!content || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      const next = {
        width: Math.max(baseWidth, content.offsetWidth),
        height: Math.max(baseHeight, content.scrollHeight, content.offsetHeight)
      };
      setContentMeasurement(current => current?.key === measurementKey
        && current.value.width === next.width && current.value.height === next.height
        ? current
        : { key: measurementKey, value: next });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [baseHeight, baseWidth, item?.id, measurementKey]);

  useEffect(() => {
    if (!item || !dimensions || !renderItem || typeof document === 'undefined') return undefined;
    const handleKeyDown = event => {
      if (event.key !== 'Tab') return;
      if (event.target instanceof Element && event.target.closest('[contenteditable="true"]')) return;
      const selector = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
      /** @type {HTMLElement[]} */
      const candidates = [];
      for (const element of document.querySelectorAll(selector)) {
        if (!(element instanceof HTMLElement) || element.closest('[inert], [hidden]') || element.getClientRects().length === 0) continue;
        if (dialogRef.current?.contains(element) || element.closest('[data-note-toolbar]')) candidates.push(element);
      }
      if (!candidates.length) {
        event.preventDefault();
        dialogRef.current?.focus({ preventScroll: true });
        return;
      }
      const first = candidates[0];
      const last = candidates[candidates.length - 1];
      const activeIsCandidate = candidates.some(candidate => candidate === document.activeElement);
      if (event.shiftKey && (document.activeElement === first || !activeIsCandidate)) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && (document.activeElement === last || !activeIsCandidate)) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    const containFocus = event => {
      const target = event.target;
      if (!(target instanceof Element) || dialogRef.current?.contains(target) || target.closest('[data-note-toolbar]')) return;
      dialogRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', containFocus, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('focusin', containFocus, true);
    };
  }, [item, dimensions, renderItem]);

  if (typeof document === 'undefined') return null;
  if (!item || !dimensions || typeof renderItem !== 'function' || !contentDimensions) return null;
  const maxWidth = Math.max(1, viewport.width - 64);
  const maxHeight = Math.max(1, viewport.height - 64);
  const displayScale = Math.max(0.25 * interfaceScale, Math.min(2 * interfaceScale, maxWidth / contentDimensions.width, maxHeight / contentDimensions.height));
  const scaledWidth = contentDimensions.width * displayScale;
  const scaledHeight = contentDimensions.height * displayScale;

  return createPortal((
    <div
      className="fixed inset-0 z-[85] overflow-auto bg-black/[0.56] p-8"
      data-presentation-focus-layer
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Focused board item"
      tabIndex={-1}
      onPointerDown={event => event.stopPropagation()}
      onWheel={event => event.stopPropagation()}
      onClick={event => { if (event.target === event.currentTarget) onClose?.(); }}
    >
      <button
        type="button"
        className="fixed right-4 top-4 z-[1] rounded bg-black/60 px-3 py-2 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
        aria-label="Close focused item"
        onClick={event => { event.stopPropagation(); onClose?.(); }}
      >
        Close
      </button>
      <div className="flex min-h-full min-w-full items-center justify-center">
        <div
          className="relative shrink-0"
          style={{ width: scaledWidth, height: scaledHeight }}
          onClick={event => event.stopPropagation()}
        >
          <div ref={contentRef} className="mila-world-content" style={{ width: dimensions.width, minHeight: dimensions.height, transform: `scale(${displayScale})`, transformOrigin: 'top left' }}>
            {renderItem(item)}
          </div>
        </div>
      </div>
    </div>
  ), document.body);
}
