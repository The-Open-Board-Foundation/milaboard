import { lazy, Suspense, useRef, useState } from 'react';

const BoardExportMenuPanel = lazy(() => import('./BoardExportMenuPanel'));

export default function BoardExportMenu({ onExport, busy = false, error = '', onDismissError, disabled = false, attachmentCount = 0, className = '' }: any) {
  const triggerRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [includeSubboards, setIncludeSubboards] = useState(false);
  const [quality, setQuality] = useState<'normal' | 'high'>('normal');
  const [notice, setNotice] = useState('');
  const exportTicket = useRef(0);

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
      aria-controls="board-export-menu"
      disabled={disabled}
      className={`flex h-8 items-center gap-1 rounded px-2 text-ui-sm hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      onClick={() => setOpen(value => !value)}
      onKeyDown={event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen(true); } }}
    >Export<span aria-hidden="true">⌄</span></button>
    {open && <Suspense fallback={<span className="sr-only" role="status" aria-live="polite">Loading export options…</span>}>
      <BoardExportMenuPanel
        onExport={runExport}
        notice={notice}
        quality={quality}
        onQualityChange={setQuality}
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
