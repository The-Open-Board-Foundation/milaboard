import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenuDivider, ContextMenuRow, ContextMenuSurface } from '../../frontend/components/ContextMenuPrimitives';
import { focusFirstMenuControl } from '../../frontend/components/contextMenuKeyboard';
import { usePopupPosition } from '../../frontend/hooks/usePopupPosition';
import { Button, Spinner } from '@the-open-board-foundation/milaboard-design/react';

const FORMATS = [
  ['pdf', 'PDF'],
  ['docx', 'Word document'],
  ['markdown', 'Markdown'],
  ['text', 'Plain text']
];

interface ExportMenuProps {
  onExport: (format: string) => Promise<boolean>;
  busy?: boolean;
  busyPhase?: string;
  error?: string;
  onDismissError?: () => void;
  disabled?: boolean;
}

interface ExportMenuPanelProps extends ExportMenuProps {
  triggerRef: RefObject<HTMLButtonElement | null>;
  onClose: (focusTrigger: boolean) => void;
}

function ExportMenuPanel({ triggerRef, onClose, onExport, busy, busyPhase, error, onDismissError }: ExportMenuPanelProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  usePopupPosition({ popupRef: menuRef, anchorRef: triggerRef, placement: 'bottom-end', gap: 4 });

  useLayoutEffect(() => {
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && (menuRef.current?.contains(event.target) || triggerRef.current?.contains(event.target))) return;
      onClose(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [onClose, triggerRef]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose(true);
      return;
    }
    if (!['Tab', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const controls = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [])];
    if (!controls.length) return;
    const index = document.activeElement instanceof HTMLButtonElement ? controls.indexOf(document.activeElement) : -1;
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
      className="fixed w-55"
      style={{ zIndex: 'var(--z-popover-high)' }}
      onKeyDown={onKeyDown}
      onPointerDown={event => event.stopPropagation()}
    >
      <div className="px-4 pb-1 pt-2 text-ui-xs font-semibold opacity-65">Export as…</div>
      <ContextMenuDivider margin={4} />
      {FORMATS.map(([format, label]) => <ContextMenuRow key={format} onClick={() => { void onExport(format); }}>
        {label}
      </ContextMenuRow>)}
      {busy && <div className="flex items-center gap-2 px-4 py-2 text-xs opacity-70" role="status" aria-live="polite"><Spinner size="sm" />{busyPhase === 'downloading' ? 'Downloading…' : 'Preparing download…'}</div>}
      {error && <>
        <ContextMenuDivider margin={4} />
        <div className="text-danger-text px-4 py-2 text-xs" role="alert">
          <span>{error}</span>
          <Button type="button" variant="link" size="small" aria-label="Dismiss export error" className="ml-2 underline" onClick={() => {
            onDismissError?.();
            requestAnimationFrame(() => {
              if (menuRef.current?.isConnected) focusFirstMenuControl(menuRef.current);
            });
          }}>Dismiss</Button>
        </div>
      </>}
    </ContextMenuSurface>, document.body
  );
}

export default function DocumentExportMenu({ onExport, busy = false, busyPhase = '', error = '', onDismissError, disabled = false }: ExportMenuProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = (focusTrigger: boolean) => {
    setOpen(false);
    if (focusTrigger) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  };

  return <>
    <Button
      ref={triggerRef}
      type="button"
      variant="ghost"
      aria-haspopup="menu"
      aria-expanded={open && !disabled}
      aria-controls="document-export-menu"
      disabled={disabled}
      className="rounded px-3 py-2 text-sm hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current disabled:cursor-not-allowed disabled:opacity-50"
      onClick={() => setOpen(value => !value)}
      onKeyDown={event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen(true); } }}
    >Export<span aria-hidden="true" className="ml-1">⌄</span></Button>
    {open && !disabled && <ExportMenuPanel triggerRef={triggerRef} onClose={close} onExport={onExport} busy={busy} busyPhase={busyPhase} error={error} onDismissError={onDismissError} />}
  </>;
}
