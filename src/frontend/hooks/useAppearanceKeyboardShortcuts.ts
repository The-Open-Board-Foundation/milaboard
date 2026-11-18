import { useEffect } from 'react';

const isTextEntryTarget = (target: any) => {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName;
  return tag === 'INPUT'
    || tag === 'TEXTAREA'
    || tag === 'SELECT'
    || (target instanceof HTMLElement && target.isContentEditable)
    || Boolean(target.closest('[contenteditable]:not([contenteditable="false"])'));
};

const interfaceSizeDirection = (event: any) => {
  if (!event.shiftKey) return 0;
  if (event.key === '<' || event.code === 'Comma') return -1;
  if (event.key === '>' || event.code === 'Period') return 1;
  return 0;
};

export function useAppearanceKeyboardShortcuts({ enabled, drawingMode, dragState, toggleTheme, changeInterfaceSize }: any) {
  useEffect(() => {
    if (!enabled) return undefined;

    const handleKeyDown = (event: any) => {
      if (event.defaultPrevented || event.altKey || event.repeat || event.isComposing || event.keyCode === 229) return;
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) return;
      const isThemeShortcut = event.key.toLowerCase() === 'd';
      const sizeDirection = interfaceSizeDirection(event);
      if (!isThemeShortcut && sizeDirection === 0) return;
      if (isTextEntryTarget(event.target) || isTextEntryTarget(document.activeElement)) return;
      if (drawingMode || dragState?.current) return;

      event.preventDefault();
      if (isThemeShortcut) toggleTheme?.();
      else changeInterfaceSize?.(sizeDirection);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [changeInterfaceSize, dragState, drawingMode, enabled, toggleTheme]);
}
