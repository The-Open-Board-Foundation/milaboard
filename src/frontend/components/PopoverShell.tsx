import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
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

const ALIGN_CLASS: Record<PopoverAlign, string> = {
  left: '',
  center: '-translate-x-1/2',
  right: '-translate-x-full'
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
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (ref.current?.contains(event.target as Node)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      role={role}
      aria-label={ariaLabel}
      className={`mila-popover-enter fixed flex flex-col rounded-ui-md border ${ALIGN_CLASS[align]} ${className}`}
      style={{
        left: anchor.x,
        top: anchor.y,
        zIndex: LAYER_Z_INDEX[layer],
        backgroundColor: 'var(--mila-menu-bg)',
        borderColor: 'var(--mila-edge)',
        boxShadow: 'var(--mila-ctx-shadow)',
        ...style
      }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {caret && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-l border-t"
          style={{ backgroundColor: 'var(--mila-menu-bg)', borderColor: 'var(--mila-edge)' }}
        />
      )}
      {children}
    </div>
  );
}
