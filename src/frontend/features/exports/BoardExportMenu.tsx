import { lazy, Suspense, useRef, useState } from 'react';

const BoardExportMenuPanel = lazy(() => import('./BoardExportMenuPanel'));

export default function BoardExportMenu({ onExport, busy = false, error = '', onDismissError, disabled = false, attachmentCount = 0, className = '' }: any) {
  const triggerRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [includeSubboards, setIncludeSubboards] = useState(false);

  return <>
    <button
      ref={triggerRef}
      type="button"
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls="board-export-menu"
      disabled={disabled}
      className={`flex h-8 items-center gap-1 rounded px-2 text-[calc(13px*var(--mila-ui-scale))] hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      onClick={() => setOpen(value => !value)}
      onKeyDown={event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen(true); } }}
    >Export<span aria-hidden="true">⌄</span></button>
    {open && <Suspense fallback={<span className="sr-only" role="status" aria-live="polite">Loading export options…</span>}>
      <BoardExportMenuPanel
        onExport={onExport}
        busy={busy}
        error={error}
        onDismissError={onDismissError}
        disabled={disabled}
        attachmentCount={attachmentCount}
        includeSubboards={includeSubboards}
        onIncludeSubboardsChange={setIncludeSubboards}
        triggerRef={triggerRef}
        onClose={() => setOpen(false)}
      />
    </Suspense>}
  </>;
}
