import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { createTaskDue, getLocalTaskDate, getTaskDuePickerParts, isValidTaskDue } from '../../../shared/domain/taskDueDate.js';
import ContextMenuSurface from '../../components/ContextMenuSurface.jsx';
import CalendarDateGrid from '../../components/CalendarDateGrid.jsx';
import CalendarTimeFields from '../../components/CalendarTimeFields.jsx';
import { useTaskDueClock } from './useTaskDueClock.js';

function dateParts(value) {
  const [year, month, day] = value.split('-').map(Number);
  return { year, month, day };
}

export default function TaskDueDatePicker({ due, anchor, onSave, onClose, use24HourTime = false }) {
  const dueClock = useTaskDueClock();
  const surfaceRef = useRef(null);
  const firstDayRef = useRef(null);
  const pickerParts = getTaskDuePickerParts(due, dueClock.timeZone);
  const today = getLocalTaskDate(new Date(dueClock.minute), dueClock.timeZone);
  const utcFallback = Boolean(due?.at && isValidTaskDue(due) && !pickerParts);
  const selectedDate = utcFallback ? null : pickerParts?.date || today;
  const visibleInitialDate = selectedDate && today && selectedDate < today ? today : selectedDate;
  const selected = selectedDate ? dateParts(selectedDate) : null;
  const dueKey = pickerParts?.date || due?.at || '';
  const [monthState, setMonthState] = useState(() => ({ key: dueKey, month: visibleInitialDate ? { year: dateParts(visibleInitialDate).year, month: dateParts(visibleInitialDate).month } : null }));
  const displayMonth = monthState.key === dueKey ? monthState.month : visibleInitialDate ? { year: dateParts(visibleInitialDate).year, month: dateParts(visibleInitialDate).month } : null;
  const setDisplayMonth = month => setMonthState({ key: dueKey, month });
  const taskTime = pickerParts?.time || '';
  const timed = Boolean(taskTime);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!anchor || !surfaceRef.current) return undefined;
    const update = () => {
      if (!anchor.isConnected || !surfaceRef.current) return;
      const rect = anchor.getBoundingClientRect();
      const panel = surfaceRef.current.getBoundingClientRect();
      surfaceRef.current.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - panel.width - 8))}px`;
      surfaceRef.current.style.top = `${Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - panel.height - 8))}px`;
    };
    update();
    const resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(surfaceRef.current);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [anchor, error, timed, utcFallback, displayMonth?.month, displayMonth?.year]);

  useEffect(() => {
    const outside = event => {
      if (surfaceRef.current?.contains(event.target) || anchor?.contains(event.target)) return;
      onClose(false);
    };
    const keydown = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose(true);
        return;
      }
      if (event.key !== 'Tab' || !surfaceRef.current) return;
      const controls = [...surfaceRef.current.querySelectorAll('button:not(:disabled), select:not(:disabled)')]
        .filter(control => control instanceof HTMLElement && control.getClientRects().length > 0);
      if (!controls.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', keydown, true);
    requestAnimationFrame(() => firstDayRef.current?.focus({ preventScroll: true }));
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', keydown, true);
    };
  }, [anchor, onClose]);

  const saveDate = chosen => {
    const nextDue = createTaskDue(chosen, timed ? taskTime : '', dueClock.timeZone);
    if (nextDue) { setError(''); onSave(nextDue); }
    else setError('This local time is not valid on the selected date.');
  };
  const saveTime = nextTime => {
    const nextDue = createTaskDue(selectedDate, nextTime, dueClock.timeZone);
    if (nextDue) { setError(''); onSave(nextDue); }
    else setError('This local time does not exist because of a clock change.');
  };

  if (!today || !selected || !displayMonth) {
    return createPortal(
      <ContextMenuSurface ref={surfaceRef} role="dialog" aria-label="Task due date" data-note-toolbar className="fixed z-[110] w-[calc(286px*var(--mila-ui-scale))] p-3 shadow-lg" style={{ left: 8, top: 8 }} onPointerDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
        <p className="text-sm" role="alert">{utcFallback && due?.at ? `This date is outside the local calendar range. Due ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', hourCycle: use24HourTime ? 'h23' : 'h12', timeZone: 'UTC' }).format(new Date(due.at))} UTC.` : 'The local date is unavailable.'}</p>
        {utcFallback && <button type="button" className="mt-3 rounded px-2 py-1 text-sm underline focus-visible:outline focus-visible:outline-2" onClick={() => onSave(null)}>Clear date</button>}
        <button ref={!utcFallback ? firstDayRef : undefined} type="button" className="mt-3 rounded px-2 py-1 text-sm focus-visible:outline focus-visible:outline-2" onClick={() => onClose(true)}>Close</button>
      </ContextMenuSurface>, document.body
    );
  }

  return createPortal(
    <ContextMenuSurface ref={surfaceRef} role="dialog" aria-label="Task due date" data-note-toolbar className="fixed z-[110] w-[calc(286px*var(--mila-ui-scale))] p-3 shadow-lg" style={{ left: 8, top: 8, maxHeight: 'min(90vh, 600px)', overflowY: 'auto' }} onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      <CalendarDateGrid month={displayMonth} selectedDate={selectedDate} today={today} minDate={today}
        focusDate={visibleInitialDate} initialFocusRef={firstDayRef} onMonthChange={setDisplayMonth} onSelect={saveDate}
        navigationEnd={<button type="button" className="rounded p-1 opacity-70 hover:opacity-100 focus-visible:outline focus-visible:outline-2" aria-label="Close due date picker" onClick={() => onClose(true)}><X size={15} /></button>} />
      {timed ? <div className="mt-3"><CalendarTimeFields idPrefix="task-due" value={taskTime} onChange={saveTime} onClear={() => saveTime('')} use24HourTime={use24HourTime} /></div>
        : <button type="button" className="mt-2 border-t pt-3 text-left text-sm underline focus-visible:outline focus-visible:outline-2" style={{ borderColor: 'var(--mila-ctx-divider)' }} onClick={() => saveTime('17:00')}>Add due time…</button>}
      {error && <p className="mt-2 text-xs" style={{ color: 'var(--mila-danger)' }} role="alert">{error}</p>}
      <div className="mt-3 flex justify-between border-t pt-2" style={{ borderColor: 'var(--mila-ctx-divider)' }}>
        <button type="button" className="text-xs underline focus-visible:outline focus-visible:outline-2" onClick={() => { const next = today && createTaskDue(today, timed ? taskTime : '', dueClock.timeZone); if (next) { setError(''); onSave(next); } else setError('This local time does not exist because of a clock change.'); }}>Today</button>
        <button type="button" className="text-xs underline focus-visible:outline focus-visible:outline-2" onClick={() => onSave(null)}>Clear date</button>
      </div>
    </ContextMenuSurface>, document.body
  );
}
