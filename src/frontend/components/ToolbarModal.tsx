import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const controls = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

export default function ToolbarModal({ label, labelId, surfaceClass, style, onClose, children }: {
  label: string;
  labelId?: string;
  surfaceClass: string;
  style?: CSSProperties;
  onClose: () => void;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const previous = document.activeElement;
    panel.showModal();
    panel.querySelector<HTMLElement>('[data-toolbar-modal-close]')?.focus({ preventScroll: true });
    const guardBoardKeys = (event: KeyboardEvent) => {
      if (panel.open && event.target instanceof Node && !panel.contains(event.target)) event.stopPropagation();
    };
    document.addEventListener('keydown', guardBoardKeys, true);
    return () => {
      document.removeEventListener('keydown', guardBoardKeys, true);
      panel.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <dialog ref={panelRef} role="dialog" aria-modal="true" aria-label={labelId ? undefined : label}
      aria-labelledby={labelId} className={surfaceClass} style={style}
      onCancel={event => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onPointerDown={event => {
        event.stopPropagation();
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key !== 'Tab') return;
        const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>(controls)].filter(control => control.getClientRects().length);
        const first = focusable[0];
        const last = focusable.at(-1);
        const focused = document.activeElement;
        if (!focusable.some(control => control === focused) || (event.shiftKey ? focused === first : focused === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}>
      {children}
    </dialog>,
    document.body
  );
}
