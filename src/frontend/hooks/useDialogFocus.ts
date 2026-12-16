import { createContext, useContext, useLayoutEffect, useRef, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';

const TAB_STOP = 'a[href], button, input, select, textarea, summary, [contenteditable="true"], [tabindex]';
const openDialogs: { panel: HTMLElement; depth: number }[] = [];
export const DialogFocusDepth = createContext(0);

function topDialog() {
  let top = openDialogs.at(-1);
  if (!top) return;
  for (let index = openDialogs.length - 2; index >= 0; index--) {
    const candidate = openDialogs[index];
    if (candidate.depth > top.depth || top.panel.contains(candidate.panel)) top = candidate;
  }
  return top.panel;
}

function canFocus(element: HTMLElement) {
  return element.isConnected && !element.matches(':disabled') && !element.closest('[inert], [hidden], [aria-hidden="true"]')
    && element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
}

function focus(element: HTMLElement | null | undefined) {
  if (element && canFocus(element)) element.focus({ preventScroll: true });
}

function contains(roots: readonly (HTMLElement | null)[], target: EventTarget | null) {
  return target instanceof Node && roots.some(root => root?.contains(target));
}

function tabStops(roots: readonly (HTMLElement | null)[]) {
  return roots.flatMap(root => Array.from(root?.querySelectorAll<HTMLElement>(TAB_STOP) ?? []))
    .filter(element => (element.tabIndex >= 0 || (element.isContentEditable && !element.hasAttribute('tabindex'))) && canFocus(element));
}

type Options = {
  enabled?: boolean;
  trapFocus?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  returnFocusRef?: RefObject<HTMLElement | null>;
  companionRef?: RefObject<HTMLElement | null>;
  onEscape: () => void;
};

function focusWithin(panel: HTMLElement, roots: readonly (HTMLElement | null)[], options: Options, previous?: HTMLElement | null) {
  if (previous && contains(roots, previous)) focus(previous);
  if (!contains(roots, document.activeElement)) focus(options.initialFocusRef?.current);
  if (!contains(roots, document.activeElement)) focus(tabStops(roots)[0] ?? panel);
}

function getFocusRoots(panel: HTMLElement, options: Options, popup: HTMLElement | null) {
  return [panel, options.companionRef?.current ?? null, popup?.isConnected ? popup : null];
}

export function useDialogFocus(panelRef: RefObject<HTMLElement | null>, options: Options) {
  const { enabled = true } = options;
  const depth = useContext(DialogFocusDepth);
  const latest = useRef(options);
  const popupRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => { latest.current = options; });

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!enabled || !panel) return;
    const active = document.activeElement;
    const opener = latest.current.returnFocusRef?.current ?? (active instanceof HTMLElement ? active : null);
    let lastFocused: HTMLElement | null = null;
    const entry = { panel, depth };
    openDialogs.push(entry);

    const roots = () => getFocusRoots(panel, latest.current, popupRef.current);
    if (topDialog() === panel) {
      focus(latest.current.initialFocusRef?.current);
      if (!contains(roots(), document.activeElement)) focusWithin(panel, roots(), latest.current);
    }

    const onFocus = (event: FocusEvent) => {
      if (topDialog() !== panel) return;
      if (contains(roots(), event.target)) {
        if (event.target instanceof HTMLElement) lastFocused = event.target;
      } else if (latest.current.trapFocus !== false) {
        focusWithin(panel, roots(), latest.current, lastFocused);
      }
    };
    const onOutsideKey = (event: KeyboardEvent) => {
      if (topDialog() !== panel || contains(roots(), event.target)) return;
      event.stopImmediatePropagation();
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!event.repeat) latest.current.onEscape();
      } else if (latest.current.trapFocus !== false) {
        event.preventDefault();
        focusWithin(panel, roots(), latest.current, lastFocused);
      }
    };
    document.addEventListener('focusin', onFocus);
    window.addEventListener('keydown', onOutsideKey, true);
    return () => {
      const wasTop = topDialog() === panel;
      const closingRoots = roots();
      openDialogs.splice(openDialogs.indexOf(entry), 1);
      popupRef.current = null;
      const shouldRestore = wasTop && (contains(closingRoots, document.activeElement) || document.activeElement === document.body);
      const next = topDialog();
      document.removeEventListener('focusin', onFocus);
      window.removeEventListener('keydown', onOutsideKey, true);
      if (shouldRestore) queueMicrotask(() => {
        if (topDialog() !== next) return;
        const current = document.activeElement;
        if (current !== document.body && current !== opener && !contains(closingRoots, current)) return;
        focus(opener);
        if (next && !next.contains(document.activeElement)) focus(next);
      });
    };
  }, [depth, enabled, panelRef]);

  return {
    onFocusCapture(event: ReactFocusEvent<HTMLElement>) {
      const panel = panelRef.current;
      const target = event.target;
      if (!panel || topDialog() !== panel) return;
      if (contains([panel, latest.current.companionRef?.current ?? null], target)) {
        popupRef.current = null;
      } else if (target instanceof HTMLElement) {
        // React focus events from a child portal still reach its owning dialog.
        const popup = target.closest<HTMLElement>('[role="dialog"], [role="menu"], [role="listbox"], [role="grid"]');
        popupRef.current = popup && !popup.contains(panel) ? popup : target;
      }
    },
    onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
      const panel = panelRef.current;
      if (!panel || topDialog() !== panel) return;
      event.stopPropagation();
      if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!event.repeat) latest.current.onEscape();
      }
      if (event.key !== 'Tab' || latest.current.trapFocus === false) return;
      const stops = tabStops(getFocusRoots(panel, latest.current, popupRef.current));
      const target = document.activeElement;
      const index = stops.indexOf(target as HTMLElement);
      if (!stops.length || index === -1 || (event.shiftKey ? index === 0 : index === stops.length - 1)) {
        event.preventDefault();
        focus((event.shiftKey ? stops.at(-1) : stops[0]) ?? panel);
      }
    }
  };
}
