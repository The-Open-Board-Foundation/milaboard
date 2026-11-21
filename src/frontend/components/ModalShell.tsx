import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { uiPx } from '../lib/uiScale';

const FOCUSABLE_SELECTOR = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
const EXIT_DURATION_MS = 400;

export type ModalLayer = 'modal' | 'popover' | 'menu';

const LAYER_Z_INDEX: Record<ModalLayer, string> = {
  modal: 'var(--z-modal)',
  popover: 'var(--z-popover)',
  menu: 'var(--z-menu)'
};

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
  backdropClassName = '',
  backdropStyle,
  children
}: ModalShellProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const closingRef = useRef(false);
  const [closing, setClosing] = useState(false);

  const requestClose = useCallback(() => {
    if (closingRef.current || closeDisabled) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      onClose();
      return;
    }
    closingRef.current = true;
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, EXIT_DURATION_MS);
  }, [closeDisabled, onClose]);

  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

  useEffect(() => {
    if (!trapFocus) return undefined;
    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = initialFocusRef
      ? requestAnimationFrame(() => initialFocusRef.current?.focus({ preventScroll: true }))
      : 0;
    return () => {
      if (focusFrame) cancelAnimationFrame(focusFrame);
      const prior = priorFocusRef.current;
      requestAnimationFrame(() => {
        if (prior?.isConnected) prior.focus({ preventScroll: true });
      });
    };
  }, [initialFocusRef, trapFocus]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === 'Escape' && closeOnEscape && !event.defaultPrevented) {
      event.preventDefault();
      requestClose();
      return;
    }
    if (!trapFocus || event.key !== 'Tab') return;
    const controls = [...(dialogRef.current?.querySelectorAll(FOCUSABLE_SELECTOR) || [])]
      .filter((element): element is HTMLElement => element instanceof HTMLElement && element.offsetParent !== null);
    if (!controls.length) return;
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  };

  const content = (
    <div
      className={`${closing ? 'mila-backdrop-exit' : 'mila-backdrop-enter'} fixed inset-0 flex items-center justify-center ${dimBackdrop ? 'bg-black/70' : ''} ${backdropClassName}`}
      style={{ zIndex: LAYER_Z_INDEX[layer], padding: uiPx(12), ...backdropStyle }}
      onPointerDown={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget && closeOnBackdrop) requestClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className={`${closing ? 'mila-modal-exit' : 'mila-modal-enter'} relative flex max-h-[calc(100dvh-24px)] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-ui-xl border shadow-2xl ${className}`}
        style={{
          backgroundColor: 'var(--mila-surface)',
          borderColor: 'var(--mila-edge)',
          color: 'var(--mila-topbar-crumb)',
          ...style
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {typeof children === 'function' ? children(requestClose) : children}
      </div>
    </div>
  );

  return portal && typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
