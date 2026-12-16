import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ContextMenuSurface from './ContextMenuSurface';
import { ContextMenuRow } from './ContextMenuPrimitives';
import { focusFirstMenuControl, handleContextMenuKeyDown, isContextMenuInput } from './contextMenuKeyboard';
import { usePopupPosition } from '../hooks/usePopupPosition';

/** A side menu stays outside the parent's scroll area and flips at screen edges. */
export default function ContextMenuDisclosure({ children, label, id, className = '', open: controlledOpen, onOpenChange, onEscape }: any) {
  const generatedId = useId();
  const menuId = id || generatedId;
  const triggerRef = useRef<any>(null);
  const popupRef = useRef<any>(null);
  const closeTimer = useRef<any>(null);
  const focusOnOpen = useRef(false);
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = onOpenChange ?? setLocalOpen;
  usePopupPosition({ open, popupRef, anchorRef: triggerRef, gap: 6, topOffset: -6 });

  const cancelClose = () => clearTimeout(closeTimer.current);
  const close = (restoreFocus = false) => {
    cancelClose();
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), 180);
  };
  const openMenu = (focus = false) => {
    cancelClose();
    const activePopup = document.activeElement?.closest('[data-context-disclosure]');
    if (!focus && controlledOpen !== undefined && activePopup && activePopup !== popupRef.current) {
      triggerRef.current?.focus({ preventScroll: true });
    }
    focusOnOpen.current = focus;
    setOpen(true);
    if (open && focus) focusFirstMenuControl(popupRef.current);
  };
  const onBlur = (event: any) => {
    if (triggerRef.current?.contains(event.relatedTarget) || popupRef.current?.contains(event.relatedTarget)) return;
    close();
  };

  useEffect(() => () => clearTimeout(closeTimer.current), []);
  useLayoutEffect(() => {
    if (open && focusOnOpen.current) {
      focusFirstMenuControl(popupRef.current);
      focusOnOpen.current = false;
    }
  }, [open]);

  return (
    <div className={className}>
      <ContextMenuRow
        ref={triggerRef}
        id={`${menuId}-trigger`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className="justify-between"
        onPointerEnter={() => openMenu()}
        onPointerLeave={scheduleClose}
        onBlur={onBlur}
        onClick={(event: any) => openMenu(event.detail === 0)}
        onKeyDown={(event: any) => {
          if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.key !== 'ArrowRight') return;
          event.preventDefault();
          event.stopPropagation();
          openMenu(true);
        }}
      >{label}</ContextMenuRow>
      {open && createPortal(
        <ContextMenuSurface
          ref={popupRef}
          data-context-disclosure
          id={menuId}
          aria-labelledby={`${menuId}-trigger`}
          className="fixed z-menu-top w-60"
          onPointerEnter={cancelClose}
          onPointerLeave={scheduleClose}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}
          onBlur={onBlur}
          onKeyDown={event => {
            if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
              event.stopPropagation();
              return;
            }
            if (event.key === 'ArrowLeft' && !isContextMenuInput(event.target)) {
              event.preventDefault();
              event.stopPropagation();
              close(true);
              return;
            }
            handleContextMenuKeyDown(event, popupRef.current, { onClose: () => close(true), onEscape, onTab: () => close(true) });
          }}
        >{children}</ContextMenuSurface>, document.body
      )}
    </div>
  );
}
