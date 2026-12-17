import { useLayoutEffect, type RefObject } from 'react';

const TASK_POPUP_OPEN = 'milaboard:task-popup-open';

export function dismissTaskPopups() {
  document.dispatchEvent(new CustomEvent(TASK_POPUP_OPEN));
}

export function useTaskPopupDismiss(
  popupRef: RefObject<HTMLElement | null>, open: boolean, opener: HTMLElement | null | undefined,
  onClose: (restoreFocus: boolean) => void, canDismiss?: () => boolean
) {
  useLayoutEffect(() => {
    if (!open) return;
    const onOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && (popupRef.current?.contains(event.target) || opener?.contains(event.target))) return;
      if (canDismiss?.() !== false) onClose(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      if (canDismiss?.() !== false) onClose(true);
    };
    const onOtherPopup = (event: Event) => {
      if ((event as CustomEvent).detail !== popupRef.current) onClose(false);
    };
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onEscape, true);
    document.addEventListener(TASK_POPUP_OPEN, onOtherPopup);
    return () => {
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('keydown', onEscape, true);
      document.removeEventListener(TASK_POPUP_OPEN, onOtherPopup);
    };
  }, [canDismiss, onClose, open, opener, popupRef]);

  useLayoutEffect(() => {
    if (open && popupRef.current) document.dispatchEvent(new CustomEvent(TASK_POPUP_OPEN, { detail: popupRef.current }));
  }, [open, popupRef]);
}
