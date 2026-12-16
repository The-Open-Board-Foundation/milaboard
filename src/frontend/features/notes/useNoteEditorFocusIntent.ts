import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

/** Keep the requested editor focus unless the user interacts elsewhere while it loads. */
export function useNoteEditorFocusIntent(
  enabled: boolean, editorHost: RefObject<HTMLElement | null>, scope: string | number | null
) {
  const focusIntent = useRef<{ initialFocus: Element | null; cancelled: boolean } | null>(null);
  useLayoutEffect(() => {
    if (!enabled) return;
    const intent = { initialFocus: document.activeElement, cancelled: false };
    focusIntent.current = intent;
    const cancelOutside = (event: Event) => {
      if (event.target instanceof Node && !editorHost.current?.contains(event.target)) intent.cancelled = true;
    };
    document.addEventListener('pointerdown', cancelOutside, true);
    document.addEventListener('focusin', cancelOutside, true);
    return () => {
      document.removeEventListener('pointerdown', cancelOutside, true);
      document.removeEventListener('focusin', cancelOutside, true);
      focusIntent.current = null;
    };
  }, [editorHost, enabled, scope]);

  return useCallback(() => {
    const intent = focusIntent.current;
    const active = document.activeElement;
    return Boolean(intent && !intent.cancelled && (
      !active || active === document.body || active === document.documentElement
      || editorHost.current?.contains(active)
      || (active === intent.initialFocus && !(active instanceof HTMLElement && active.isContentEditable))
    ));
  }, [editorHost]);
}
