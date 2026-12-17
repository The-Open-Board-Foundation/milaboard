import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, MenuSurface } from '@the-open-board-foundation/milaboard-design/react';
import CalendarDateGrid from '../../frontend/components/CalendarDateGrid';
import CalendarTimeFields from '../../frontend/components/CalendarTimeFields';
import { handleTableDateEditorKey } from './tableDateEditorKeys';
import type { DateDraft, DatePickerParts } from './useTableDateEditing';

const dateParts = (value: string | null) => {
  const [year, month] = String(value || '0001-01-01').split('-').map(Number);
  return { year, month };
};
const getActiveIdentity = (current: DateDraft | null) => current
  ? JSON.stringify([current.scopeKey, current.itemId, current.rowId, current.columnId])
  : '';

interface TableDateEditorProps {
  active: DateDraft | null;
  error: string;
  onChange: (patch: Partial<DatePickerParts>) => void;
  onFinish: () => boolean | Promise<boolean>;
  onCancel: () => void;
  onNavigate: (direction: number, target: { rowId?: string; columnId?: string } | null | undefined) => void;
  use24HourTime?: boolean;
}

export default function TableDateEditor({ active, error, onChange, onFinish, onCancel, onNavigate, use24HourTime = false }: TableDateEditorProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const firstDayRef = useRef<HTMLButtonElement | null>(null);
  const activeRef = useRef(active);
  const [position, setPosition] = useState({ left: 8, top: 8 });
  const [today] = useState(() => active?.today || null);
  const [monthSelection, setMonthSelection] = useState<{ date: string | null; month: { year: number; month: number } } | null>(null);
  const activeIdentity = getActiveIdentity(active);
  const isActive = Boolean(active);
  const anchor = active?.anchor;
  useLayoutEffect(() => { activeRef.current = active; }, [active]);

  useLayoutEffect(() => {
    if (!isActive || !surfaceRef.current) return undefined;
    const update = () => {
      const surface = surfaceRef.current;
      if (!surface) return;
      if (!anchor?.isConnected) {
        setPosition({ left: 8, top: 8 });
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const panel = surface.getBoundingClientRect();
      setPosition({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - panel.width - 8)),
        top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - panel.height - 8))
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(surfaceRef.current);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [isActive, anchor]);

  useEffect(() => {
    if (!isActive) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const current = activeRef.current;
      if (event.target instanceof Node && (surfaceRef.current?.contains(event.target) || current?.anchor?.contains(event.target))) return;
      void onFinish();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const target = activeRef.current;
      const inside = event.target instanceof Node && Boolean(surfaceRef.current?.contains(event.target) || target?.anchor?.contains(event.target));
      handleTableDateEditorKey(event, {
        inside,
        target,
        onFinish,
        onCancel,
        onNavigate,
        onFocusAfterFinish: current => current?.anchor?.focus?.({ preventScroll: true })
      });
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isActive, onCancel, onFinish, onNavigate]);

  if (!active || typeof document === 'undefined') return null;
  const date = active.parts.date || today;
  const selectedMonth = dateParts(date);
  const month = monthSelection?.date === date ? monthSelection.month : selectedMonth;
  const time = active.parts.time || '';
  const visibleTime = time ? time.slice(0, 5) : '';
  const focusAfterDraftUpdate = (selector: 'calendar' | 'time') => {
    requestAnimationFrame(() => {
      if (getActiveIdentity(activeRef.current) !== activeIdentity) return;
      const target = selector === 'calendar'
        ? firstDayRef.current || surfaceRef.current?.querySelector('button[role="gridcell"]:not(:disabled)')
        : surfaceRef.current?.querySelector('select[aria-label="Hour"]');
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    });
  };
  return createPortal(
    <MenuSurface ref={surfaceRef} role="dialog" aria-label="Date and time cell editor"
      data-note-toolbar className="fixed z-menu-high w-55 max-h-[min(90vh,calc(560px*var(--mila-ui-scale)))] overflow-y-auto p-2 shadow-lg"
      style={{ left: position.left, top: position.top }}
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}>
      <div onPointerDownCapture={event => {
        if (event.target instanceof Element && event.target.closest('button[role="gridcell"]')) event.preventDefault();
      }}>
        <CalendarDateGrid month={month} selectedDate={date} today={today} onMonthChange={(value: { year: number; month: number }) => setMonthSelection({ date, month: value })}
          onSelect={(value: string) => {
            setMonthSelection(null);
            onChange({ date: value });
            requestAnimationFrame(() => {
              const currentAnchor = activeRef.current?.anchor;
              const input = currentAnchor?.querySelector?.('input.table-date-text-input');
              (input instanceof HTMLElement ? input : currentAnchor)?.focus?.({ preventScroll: true });
            });
          }} initialFocusRef={firstDayRef} showYearNavigation={false} compact />
      </div>
      {time ? <CalendarTimeFields value={visibleTime} idPrefix={`table-date-${active.rowId}-${active.columnId}`}
        onChange={(value: string) => onChange({ time: value })} onClear={() => { onChange({ time: '' }); focusAfterDraftUpdate('calendar'); }} compact use24HourTime={use24HourTime} />
          : <Button type="button" variant="link" size="small" className="mt-1 w-full border-t pt-2 text-left text-xs underline focus-visible:outline focus-visible:outline-2"
          style={{ borderColor: 'var(--mila-ctx-divider)' }} onClick={() => { onChange({ time: '00:00' }); focusAfterDraftUpdate('time'); }}>Add time…</Button>}
      {error && <p className="mt-2 text-xs" role="alert" style={{ color: 'var(--mila-danger)' }}>{error}</p>}
    </MenuSurface>, document.body
  );
}
