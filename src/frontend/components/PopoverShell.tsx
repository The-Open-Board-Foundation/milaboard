import type { CSSProperties, ReactNode } from 'react';
import { Popover, type PopupPlacement } from '@the-open-board-foundation/milaboard-design/react';
import type { ModalLayer } from './ModalShell';

export interface PopoverAnchor {
  x: number;
  y: number;
}

export type PopoverAlign = 'left' | 'center' | 'right';

export interface PopoverShellProps {
  anchor: PopoverAnchor;
  align?: PopoverAlign;
  caret?: boolean;
  role?: 'menu' | 'dialog';
  ariaLabel?: string;
  layer?: ModalLayer;
  onClose: () => void;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

const ALIGN_PLACEMENT: Record<PopoverAlign, PopupPlacement> = {
  left: 'bottom-start',
  center: 'bottom-center',
  right: 'bottom-end'
};

const LAYER_Z_INDEX: Record<ModalLayer, string> = {
  modal: 'var(--z-modal-top)',
  popover: 'var(--z-popover-high)',
  menu: 'var(--z-menu-top)'
};

export default function PopoverShell({
  anchor,
  align = 'center',
  caret = false,
  role = 'menu',
  ariaLabel,
  layer = 'modal',
  onClose,
  className = '',
  style,
  children
}: PopoverShellProps) {
  return (
    <Popover
      open
      anchor={anchor}
      placement={ALIGN_PLACEMENT[align]}
      gap={0}
      caret={caret}
      role={role}
      ariaLabel={ariaLabel}
      portal={false}
      onClose={onClose}
      className={className}
      style={{ zIndex: LAYER_Z_INDEX[layer], ...style }}
    >
      {children}
    </Popover>
  );
}
