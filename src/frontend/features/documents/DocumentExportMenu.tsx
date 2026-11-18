import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenuDivider, ContextMenuRow, ContextMenuSurface } from '../../components/ContextMenuPrimitives';
import { focusFirstMenuControl } from '../../components/contextMenuKeyboard';
import { usePopupPosition } from '../../hooks/usePopupPosition';

const FORMATS = [
  ['pdf', 'PDF'],
  ['docx', 'Word document'],
  ['markdown', 'Markdown'],
  ['text', 'Plain text']
];

function ExportMenuPanel({ triggerRef, onClose, onExport, busy, busyPhase, error, onDismissError }: any) {
  const menuRef = useRef<any>(null);
  usePopupPosition({ popupRef: menuRef, anchorRef: triggerRef, placement: 'bottom-end', gap: 4 });

  useLayoutEffect(() => {
    menuRef.current?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const outside = (event: any) => {
      if (menuRef.current?.contains(event.target) || triggerRef.current?.contains(event.target)) return;
      onClose(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [onClose, triggerRef]);

  const onKeyDown = (event: any) => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose(true);
      return;
    }
    if (!['Tab', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const controls = [...(menuRef.current?.querySelectorAll('button:not(:disabled)') || [])];
    if (!controls.length) return;
    const index = controls.indexOf(document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + controls.length) % controls.length;
      controls[next]?.focus();
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      const next = index < 0
        ? (event.shiftKey ? controls.length - 1 : 0)
        : (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
      controls[next]?.focus();
    }
  };

  if (typeof document === 'undefined') return null;
  return createPortal(
    <ContextMenuSurface
      ref={menuRef}
      id="document-export-menu"
      data-document-export-menu
      role="menu"
      aria-label="Export document"
      className="fixed w-[calc(220px*var(--mila-ui-scale))]"
      style={{ zIndex: 110 }}
      onKeyDown={onKeyDown}
      onPointerDown={event => event.stopPropagation()}
    >
      <div className="px-[calc(16px*var(--mila-ui-scale))] pb-1 pt-2 text-[calc(11px*var(--mila-ui-scale))] font-semibold opacity-65">Export as…</div>
      <ContextMenuDivider margin={4} />
      {FORMATS.map(([format, label]) => <ContextMenuRow key={format} onClick={() => { void onExport(format); }}>
        {label}
      </ContextMenuRow>)}
      {busy && <div className="px-4 py-2 text-xs opacity-70" role="status" aria-live="polite">{busyPhase === 'downloading' ? 'Downloading…' : 'Preparing download…'}</div>}
      {error && <>
        <ContextMenuDivider margin={4} />
        <div className="px-4 py-2 text-xs text-danger" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Dismiss export error" className="ml-2 underline" onClick={() => {
            onDismissError?.();
            requestAnimationFrame(() => {
              if (menuRef.current?.isConnected) focusFirstMenuControl(menuRef.current);
            });
          }}>Dismiss</button>
        </div>
      </>}
    </ContextMenuSurface>, document.body
  );
}

export default function DocumentExportMenu({ onExport, busy = false, busyPhase = '', error = '', onDismissError, disabled = false }: any) {
  const triggerRef = useRef<any>(null);
  const [open, setOpen] = useState(false);
  const close = (focusTrigger: any) => {
    setOpen(false);
    if (focusTrigger) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  };

  return <>
    <button
      ref={triggerRef}
      type="button"
      aria-haspopup="menu"
      aria-expanded={open && !disabled}
      aria-controls="document-export-menu"
      disabled={disabled}
      className="rounded px-3 py-2 text-sm hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current disabled:cursor-not-allowed disabled:opacity-50"
      onClick={() => setOpen(value => !value)}
      onKeyDown={event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen(true); } }}
    >Export<span aria-hidden="true" className="ml-1">⌄</span></button>
    {open && !disabled && <ExportMenuPanel triggerRef={triggerRef} onClose={close} onExport={onExport} busy={busy} busyPhase={busyPhase} error={error} onDismissError={onDismissError} />}
  </>;
}
