import { useContext, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { ModalLayer } from '@the-open-board-foundation/milaboard-design/react';
import { DialogFocusDepth, useDialogFocus } from '../hooks/useDialogFocus';

export type { ModalLayer };

export interface ModalShellProps {
  ariaLabel?: string;
  ariaLabelledBy?: string;
  onClose: () => void;
  onEscape?: () => boolean;
  closeDisabled?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  portal?: boolean;
  layer?: ModalLayer;
  dimBackdrop?: boolean;
  trapFocus?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  returnFocusRef?: RefObject<HTMLElement | null>;
  className?: string;
  style?: CSSProperties;
  backdropClassName?: string;
  backdropStyle?: CSSProperties;
  companion?: ReactNode;
  children: ReactNode | ((requestClose: () => void) => ReactNode);
}

const LAYER: Record<ModalLayer, string> = {
  modal: 'var(--mila-z-modal)',
  popover: 'var(--mila-z-popover)',
  menu: 'var(--mila-z-menu)'
};

export default function ModalShell({
  ariaLabel, ariaLabelledBy, onClose, onEscape, closeDisabled = false, closeOnBackdrop = true,
  closeOnEscape = true, portal = false, layer = 'modal', dimBackdrop = true, trapFocus = true,
  initialFocusRef, returnFocusRef, className = '', style, backdropClassName = '', backdropStyle, companion, children
}: ModalShellProps) {
  const depth = useContext(DialogFocusDepth);
  const panelRef = useRef<HTMLDivElement>(null);
  const companionRef = useRef<HTMLDivElement>(null);
  const backdropPressed = useRef(false);
  const requestClose = () => {
    if (!closeDisabled) onClose();
  };
  const dialogFocus = useDialogFocus(panelRef, {
    trapFocus, initialFocusRef, returnFocusRef, companionRef,
    onEscape: () => {
      if (!closeDisabled && closeOnEscape && !onEscape?.()) requestClose();
    }
  });

  const node = (
    <div className={`mila-modal-shell mila-modal-backdrop ${dimBackdrop ? 'mila-modal-backdrop-dim' : ''} ${backdropClassName}`.trim()}
      style={{ zIndex: LAYER[layer], ...backdropStyle }}
      onPointerDown={event => {
        event.stopPropagation();
        backdropPressed.current = event.target === event.currentTarget && event.button === 0;
        if (backdropPressed.current) event.preventDefault();
      }}
      onPointerCancel={() => { backdropPressed.current = false; }}
      onClick={event => {
        event.stopPropagation();
        const pressed = backdropPressed.current;
        backdropPressed.current = false;
        if (pressed && event.detail > 0 && closeOnBackdrop && event.target === event.currentTarget) requestClose();
      }}
      {...dialogFocus}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label={ariaLabel} aria-labelledby={ariaLabelledBy}
        tabIndex={-1} className={`mila-modal mila-modal-md ${className}`.trim()} style={style}>
        {typeof children === 'function' ? children(requestClose) : children}
      </div>
      {companion && <div ref={companionRef} className="contents">{companion}</div>}
    </div>
  );
  return <DialogFocusDepth.Provider value={depth + 1}>{portal ? createPortal(node, document.body) : node}</DialogFocusDepth.Provider>;
}
