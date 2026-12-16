import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { isCanvasNavigationTargetExcluded } from '../canvas/navigationGuards';

const INPUT_LIMIT = 1024;
const NOTE_CARD_ROOT = '[data-board-item-id], [data-column-card-id], [data-unsorted-item-id]';

type FocusIntent = {
  initialFocus: Element | null;
  cancelled: boolean;
  text: string;
  stopBuffering: () => void;
};

export function isPrintableEditorKey(event: KeyboardEvent) {
  return !event.defaultPrevented && !event.isComposing && event.keyCode !== 229
    && !event.altKey && !event.ctrlKey && !event.metaKey
    && Array.from(event.key).length === 1 && !/[\p{C}\p{Zl}\p{Zp}]/u.test(event.key);
}

function useEditorFocusIntent(
  enabled: boolean, editorHost: RefObject<HTMLElement | null>, scope: string | number | null, bufferText: boolean
) {
  const focusIntent = useRef<FocusIntent | null>(null);
  const shouldFocusOnMount = useCallback(() => {
    const intent = focusIntent.current;
    const active = document.activeElement;
    return Boolean(intent && !intent.cancelled && (
      !active || active === document.body || active === document.documentElement
      || editorHost.current?.contains(active)
      || (active === intent.initialFocus && !(active instanceof HTMLElement && active.isContentEditable))
    ));
  }, [editorHost]);

  const takePendingText = useCallback(() => {
    const intent = focusIntent.current;
    if (!intent) return '';
    intent.stopBuffering();
    const text = shouldFocusOnMount() ? intent.text : '';
    intent.text = '';
    return text;
  }, [shouldFocusOnMount]);

  useLayoutEffect(() => {
    if (!enabled) return;
    const doc = editorHost.current?.ownerDocument ?? document;
    const win = doc.defaultView;
    const intent: FocusIntent = { initialFocus: doc.activeElement, cancelled: false, text: '', stopBuffering };
    focusIntent.current = intent;

    function stopBuffering() {
      if (!bufferText) return;
      doc.removeEventListener('keydown', onKeyDown, true);
      doc.removeEventListener('compositionstart', cancel, true);
      win?.removeEventListener('blur', cancel);
    }
    function cancel() {
      intent.cancelled = true;
      intent.text = '';
      stopBuffering();
    }
    const cancelOutside = (event: Event) => {
      if (event.target instanceof Node && !editorHost.current?.contains(event.target)) cancel();
    };
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' || event.isComposing || event.keyCode === 229 || event.key === 'Dead') {
        cancel();
        return;
      }
      if (!isPrintableEditorKey(event) || !shouldFocusOnMount()) return;
      const active = doc.activeElement;
      const host = editorHost.current;
      if (!host?.isConnected || isCanvasNavigationTargetExcluded(event.target) || isCanvasNavigationTargetExcluded(active)) return;
      const owner = host.closest(NOTE_CARD_ROOT) ?? host.closest('[data-item-presentation-owner-id]');
      if (active && active !== doc.body && active !== doc.documentElement
          && !owner?.contains(active) && !active.matches('[data-board-surface], #unsorted-dropzone')) return;
      if (intent.text.length + event.key.length > INPUT_LIMIT) return;
      intent.text += event.key;
      event.preventDefault();
      event.stopPropagation();
    }

    doc.addEventListener('pointerdown', cancelOutside, true);
    doc.addEventListener('focusin', cancelOutside, true);
    if (bufferText) {
      doc.addEventListener('keydown', onKeyDown, true);
      doc.addEventListener('compositionstart', cancel, true);
      win?.addEventListener('blur', cancel);
    }
    return () => {
      cancel();
      doc.removeEventListener('pointerdown', cancelOutside, true);
      doc.removeEventListener('focusin', cancelOutside, true);
      focusIntent.current = null;
    };
  }, [editorHost, enabled, scope, bufferText, shouldFocusOnMount]);

  return { shouldFocusOnMount, takePendingText };
}

/** Keep the requested editor focus unless the user interacts elsewhere while it loads. */
export function useNoteEditorFocusIntent(
  enabled: boolean, editorHost: RefObject<HTMLElement | null>, scope: string | number | null
) {
  return useEditorFocusIntent(enabled, editorHost, scope, false).shouldFocusOnMount;
}

export function useBufferedNoteEditorFocusIntent(
  enabled: boolean, editorHost: RefObject<HTMLElement | null>, scope: string | number | null
) {
  return useEditorFocusIntent(enabled, editorHost, scope, true);
}
