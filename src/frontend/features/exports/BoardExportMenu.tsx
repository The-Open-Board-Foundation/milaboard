import { useEffect, useId, useRef, useState } from 'react';
import { onDemandDialog } from '../../components/onDemandDialog';

const BoardExportMenuPanel = onDemandDialog(
  () => import('./BoardExportMenuPanel'),
  'Export options',
  props => props.onClose(true),
  <span className="sr-only" role="status" aria-live="polite">Loading export options…</span>
);

export default function BoardExportMenu({ onExport, busy = false, error = '', onDismissError, disabled = false, attachmentCount = 0, attachmentBytes, className = '', compact = false }: any) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const anchorRef = useRef<HTMLElement>(null);
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [includeSubboards, setIncludeSubboards] = useState(false);
  const [notice, setNotice] = useState('');
  const exportTicket = useRef(0);

  useEffect(() => {
    if (!open) return;
    const narrow = window.matchMedia('(max-width: 600px)');
    const closeIfHidden = () => { if (narrow.matches !== compact) setOpen(false); };
    narrow.addEventListener('change', closeIfHidden);
    return () => narrow.removeEventListener('change', closeIfHidden);
  }, [compact, open]);

  const openMenu = () => {
    anchorRef.current = compact
      ? document.querySelector<HTMLElement>('[data-compact-board-actions-trigger]') ?? triggerRef.current
      : triggerRef.current;
    setOpen(true);
  };

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      const trigger = triggerRef.current;
      (trigger?.getClientRects().length ? trigger : anchorRef.current)?.focus({ preventScroll: true });
    }
  };

  const runExport = async (options: Record<string, unknown>) => {
    const ticket = ++exportTicket.current;
    setNotice('');
    const result = await onExport?.(options);
    if (ticket !== exportTicket.current || !result?.missing) return;
    setNotice(result.missing === 1 ? 'One image was unavailable. The export contains a placeholder.'
      : `${result.missing} images were unavailable. The export contains placeholders.`);
  };

  return <>
    <button
      ref={triggerRef}
      type="button"
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? menuId : undefined}
      disabled={disabled}
      className={`flex h-8 items-center gap-1 rounded px-2 text-ui-sm hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      onClick={() => { if (open) closeMenu(); else openMenu(); }}
      onKeyDown={event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); openMenu(); } }}
    >Export<span aria-hidden="true">⌄</span></button>
    {open && <BoardExportMenuPanel
        id={menuId}
        onExport={runExport}
        notice={notice}
        busy={busy}
        error={error}
        onDismissError={onDismissError}
        disabled={disabled}
        attachmentCount={attachmentCount}
        attachmentBytes={attachmentBytes}
        includeSubboards={includeSubboards}
        onIncludeSubboardsChange={setIncludeSubboards}
        triggerRef={triggerRef}
        anchorRef={anchorRef}
        onClose={closeMenu}
      />}
  </>;
}
