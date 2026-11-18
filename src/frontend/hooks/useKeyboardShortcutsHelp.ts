import { useEffect } from 'react';

const EXCLUDED_TARGETS = 'input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"], [role="dialog"], [role="menu"], [role="menuitem"]';
const isExcludedTarget = target => target instanceof Element
  && (Boolean(target.closest(EXCLUDED_TARGETS)) || (target instanceof HTMLElement && target.isContentEditable));

export function useKeyboardShortcutsHelp({ enabled, disabled = false, open, isOpen, drawingMode, dragState }) {
  useEffect(() => {
    if (!enabled) return undefined;
    const handleKeyDown = event => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229
          || event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || isOpen
          || disabled || drawingMode || dragState?.current
          || isExcludedTarget(event.target) || isExcludedTarget(document.activeElement)) return;
      event.preventDefault();
      open?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [disabled, dragState, drawingMode, enabled, isOpen, open]);
}
