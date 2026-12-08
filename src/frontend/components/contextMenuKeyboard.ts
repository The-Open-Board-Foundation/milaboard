import type { KeyboardEvent } from 'react';
import {
  focusFirstMenuControl,
  handleContextMenuKeyDown as designHandleContextMenuKeyDown,
  type ContextMenuKeyOptions
} from '@the-open-board-foundation/milaboard-design/react';

export { focusFirstMenuControl };

export function handleContextMenuKeyDown(
  event: KeyboardEvent<HTMLElement>,
  menu: HTMLElement | null,
  { onClose, onEscape, onTab }: ContextMenuKeyOptions = {}
) {
  const handleTab = onTab ?? (() => {
    onClose?.();
    requestAnimationFrame(() => {
      const boardSurface = document.querySelector('[data-board-surface]');
      if (boardSurface instanceof HTMLElement) boardSurface.focus({ preventScroll: true });
    });
  });

  designHandleContextMenuKeyDown(event, menu, {
    onClose,
    onEscape,
    onTab: handleTab
  });
}
