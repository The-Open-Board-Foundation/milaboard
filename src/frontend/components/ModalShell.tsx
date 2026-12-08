import type { CSSProperties, ReactNode, RefObject } from 'react';
import { Modal, type ModalLayer } from '@the-open-board-foundation/milaboard-design/react';

export type { ModalLayer };

export interface ModalShellProps {
  ariaLabel?: string;
  ariaLabelledBy?: string;
  onClose: () => void;
  closeDisabled?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  portal?: boolean;
  layer?: ModalLayer;
  dimBackdrop?: boolean;
  trapFocus?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  className?: string;
  style?: CSSProperties;
  backdropClassName?: string;
  backdropStyle?: CSSProperties;
  children: ReactNode | ((requestClose: () => void) => ReactNode);
}

export default function ModalShell({
  ariaLabel,
  ariaLabelledBy,
  onClose,
  closeDisabled = false,
  closeOnBackdrop = true,
  closeOnEscape = true,
  portal = false,
  layer = 'modal',
  dimBackdrop = true,
  trapFocus = true,
  initialFocusRef,
  className = '',
  style,
  children
}: ModalShellProps) {
  return (
    <Modal
      open
      ariaLabel={ariaLabel}
      ariaLabelledBy={ariaLabelledBy}
      onClose={onClose}
      closeDisabled={closeDisabled}
      closeOnBackdrop={closeOnBackdrop}
      closeOnEscape={closeOnEscape}
      portal={portal}
      layer={layer}
      dimBackdrop={dimBackdrop}
      trapFocus={trapFocus}
      initialFocusRef={initialFocusRef}
      className={className}
      style={style}
    >
      {children}
    </Modal>
  );
}
