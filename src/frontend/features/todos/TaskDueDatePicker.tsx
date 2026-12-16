import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button, Select } from '@the-open-board-foundation/milaboard-design/react';
import { createTaskDue, getLocalTaskDate, getTaskDuePickerParts, getTaskDueReminderTimestamp, getTaskDueReminderTypes, isValidTaskDue, withTaskDueReminder } from '../../../shared/domain/taskDueDate';
import ContextMenuSurface from '../../components/ContextMenuSurface';
import CalendarDateGrid from '../../components/CalendarDateGrid';
import CalendarTimeFields from '../../components/CalendarTimeFields';
import { useTaskDueClock } from './useTaskDueClock';
import { ICON_SIZE } from '../../lib/uiScale';
import type { TaskDue } from '../../../shared/domain/todoContent';

function dateParts(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return { year, month, day };
}

function validReminderTypes(due: TaskDue | null | undefined, now: number, timeZone: string) {
  return getTaskDueReminderTypes(due).filter(type => {
    if (type === 'none') return true;
    const timestamp = getTaskDueReminderTimestamp(due, type, timeZone);
    return timestamp !== null && Date.parse(timestamp) >= now;
  });
}

interface TaskDueDatePickerProps {
  due: TaskDue | null | undefined;
  anchor: HTMLElement | null | undefined;
  onSave: (due: TaskDue | null) => unknown;
  onClose: (restoreFocus: boolean) => void;
  use24HourTime?: boolean;
}

function getPickerReminder(due: TaskDueDatePickerProps['due'], pickerParts: ReturnType<typeof getTaskDuePickerParts>,
  selectedDate: string | null, taskTime: string, { minute, timeZone }: ReturnType<typeof useTaskDueClock>) {
  const dueMatchesPicker = Boolean(pickerParts && pickerParts.date === selectedDate && pickerParts.time === taskTime);
  // Keep the original instant when the user changes only the reminder. This
  // preserves which occurrence was selected during a repeated DST hour.
  const pickerDue = selectedDate
    ? dueMatchesPicker ? due : createTaskDue(selectedDate, taskTime, timeZone)
    : null;
  const reminderTypes = due
    ? validReminderTypes(pickerDue, minute, timeZone)
    : getTaskDueReminderTypes(pickerDue);
  const reminderType = due?.reminder && reminderTypes.includes(due.reminder.type) ? due.reminder.type : 'none';
  return { dueMatchesPicker, pickerDue, reminderTypes, reminderType };
}

function getPickerDate(due: TaskDueDatePickerProps['due'], pickerParts: ReturnType<typeof getTaskDuePickerParts>, today: string | null) {
  const utcFallback = Boolean(due?.at && isValidTaskDue(due) && !pickerParts);
  const selectedDate = utcFallback ? null : pickerParts?.date || today;
  return { utcFallback, selectedDate };
}

function getPickerState(due: TaskDueDatePickerProps['due'], clock: ReturnType<typeof useTaskDueClock>) {
  const { minute, timeZone } = clock;
  const pickerParts = getTaskDuePickerParts(due, timeZone);
  const today = getLocalTaskDate(new Date(minute), timeZone);
  const { utcFallback, selectedDate } = getPickerDate(due, pickerParts, today);
  const visibleInitialDate = selectedDate && today && selectedDate < today ? today : selectedDate;
  const selected = selectedDate ? dateParts(selectedDate) : null;
  const dueKey = pickerParts?.date || due?.at || '';
  const taskTime = pickerParts?.time || '';
  const timed = Boolean(taskTime);
  return { pickerParts, today, utcFallback, selectedDate, visibleInitialDate, selected, dueKey, taskTime, timed,
    ...getPickerReminder(due, pickerParts, selectedDate, taskTime, clock) };
}

export default function TaskDueDatePicker({ due, anchor, onSave, onClose, use24HourTime = false }: TaskDueDatePickerProps) {
  const dueClock = useTaskDueClock();
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const firstDayRef = useRef<HTMLButtonElement | null>(null);
  const { pickerParts, today, utcFallback, selectedDate, visibleInitialDate, selected, dueKey, taskTime, timed, dueMatchesPicker, pickerDue, reminderTypes, reminderType } = getPickerState(due, dueClock);
  const [monthState, setMonthState] = useState(() => ({ key: dueKey, month: visibleInitialDate ? { year: dateParts(visibleInitialDate).year, month: dateParts(visibleInitialDate).month } : null }));
  const displayMonth = monthState.key === dueKey ? monthState.month : visibleInitialDate ? { year: dateParts(visibleInitialDate).year, month: dateParts(visibleInitialDate).month } : null;
  const setDisplayMonth = (month: { year: number; month: number }) => setMonthState({ key: dueKey, month });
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

  useLayoutEffect(() => {
    const active = document.activeElement;
    if (anchor?.isConnected && (!anchor.isContentEditable || anchor.contains(active))) {
      firstDayRef.current?.focus({ preventScroll: true });
    }
  }, [anchor]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && (surfaceRef.current?.contains(event.target) || anchor?.contains(event.target))) return;
      onClose(false);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose(true);
        return;
      }
      if (event.key !== 'Tab' || !surfaceRef.current) return;
      const controls = [...surfaceRef.current.querySelectorAll('button:not(:disabled), select:not(:disabled)')]
        .filter((control): control is HTMLElement => control instanceof HTMLElement && control.getClientRects().length > 0);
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
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', keydown, true);
    };
  }, [anchor, onClose]);

  const saveDue = (nextDue: TaskDue | null | undefined) => {
    if (!nextDue) {
      setError('This local time is not valid on the selected date.');
      return;
    }
    const nextReminderTypes = validReminderTypes(nextDue, dueClock.minute, dueClock.timeZone);
    const preferredReminder = due
      ? (due.reminder?.type || reminderType)
      : (nextReminderTypes.includes('9am') ? '9am' : nextReminderTypes.at(-1) || 'none');
    const preferredTimestamp = preferredReminder === 'none'
      ? null : getTaskDueReminderTimestamp(nextDue, preferredReminder, dueClock.timeZone);
    const selectedReminder = getTaskDueReminderTypes(nextDue).includes(preferredReminder)
      && (preferredReminder === 'none' || (preferredTimestamp && Date.parse(preferredTimestamp) >= dueClock.minute))
      ? preferredReminder : 'none';
    const dueWithReminder = withTaskDueReminder(nextDue, selectedReminder, dueClock.timeZone);
    if (!dueWithReminder) {
      setError('This local time is not valid on the selected date.');
      return;
    }
    setError('');
    onSave(dueWithReminder);
  };
  const saveDate = (chosen: string) => saveDue(chosen === pickerParts?.date && dueMatchesPicker
    ? due
    : createTaskDue(chosen, timed ? taskTime : '', dueClock.timeZone));
  const saveTime = (nextTime: string) => {
    const nextDue = nextTime === pickerParts?.time && selectedDate === pickerParts?.date && dueMatchesPicker
      ? due : createTaskDue(selectedDate, nextTime, dueClock.timeZone);
    if (!nextDue) {
      setError('This local time does not exist because of a clock change.');
      return;
    }
    saveDue(nextDue);
  };
  const saveReminder = (type: string) => {
    if (!pickerDue) return;
    const nextDue = withTaskDueReminder(pickerDue, type, dueClock.timeZone);
    if (!nextDue) return;
    setError('');
    onSave(nextDue);
  };

  const reminderLabelId = useId();
  const reminderRecipientId = useId();
  const renderReminders = () => (
    <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--mila-ctx-divider)' }}>
      {due && <label htmlFor={reminderLabelId} className="mb-1 block text-xs" style={{ color: 'var(--mila-ctx-text)' }}>In-app reminder</label>}
      <Select id={reminderLabelId} aria-describedby={due ? reminderRecipientId : undefined} aria-label={due ? 'In-app reminder' : 'Reminder'} value={reminderType} onChange={event => saveReminder(event.target.value)} disabled={!due}
        className="h-8 w-full rounded border px-2 disabled:opacity-70"
        style={{ color: 'var(--mila-ctx-text)', backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }}>
        {reminderTypes.includes('none') && <option value="none">No reminder</option>}
        {reminderTypes.includes('0') && <option value="0">At due time</option>}
        {reminderTypes.includes('-10') && <option value="-10">10 minutes before</option>}
        {reminderTypes.includes('-60') && <option value="-60">1 hour before</option>}
        {reminderTypes.includes('9am') && <option value="9am">9 AM the day it's due</option>}
        {reminderTypes.includes('9am_-1_day') && <option value="9am_-1_day">9 AM the day before</option>}
      </Select>
      {due && <p id={reminderRecipientId} className="mt-1 text-ui-xs" style={{ color: 'var(--mila-text-muted)' }}>The board owner receives reminders in their inbox.</p>}
    </div>
  );

  const renderUnavailable = () => createPortal(
    <ContextMenuSurface ref={surfaceRef} role="dialog" aria-label="Task due date" data-note-toolbar className="fixed z-popover-high w-71.5 p-3 shadow-lg" style={{ left: 8, top: 8 }} onPointerDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      <p className="text-sm" role="alert">{utcFallback && due?.at ? `This date is outside the local calendar range. Due ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', hourCycle: use24HourTime ? 'h23' : 'h12', timeZone: 'UTC' }).format(new Date(due.at))} UTC.` : 'The local date is unavailable.'}</p>
      {utcFallback && <Button type="button" variant="link" size="small" className="mt-3 rounded px-2 py-1 text-sm underline focus-visible:outline focus-visible:outline-2" onClick={() => onSave(null)}>Clear date</Button>}
      <Button ref={!utcFallback ? firstDayRef : undefined} type="button" variant="ghost" size="small" className="mt-3 rounded px-2 py-1 text-sm focus-visible:outline focus-visible:outline-2" onClick={() => onClose(true)}>Close</Button>
    </ContextMenuSurface>, document.body
  );

  if (!today || !selected || !displayMonth) return renderUnavailable();

  return createPortal(
    <ContextMenuSurface ref={surfaceRef} role="dialog" aria-label="Task due date" data-note-toolbar className="fixed z-popover-high w-71.5 p-3 shadow-lg" style={{ left: 8, top: 8, maxHeight: 'min(90vh, 600px)', overflowY: 'auto' }} onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      <CalendarDateGrid month={displayMonth} selectedDate={selectedDate} today={today} minDate={today}
        focusDate={visibleInitialDate} initialFocusRef={firstDayRef} onMonthChange={setDisplayMonth} onSelect={saveDate}
        navigationEnd={<Button type="button" variant="ghost" size="small" className="rounded p-1 opacity-70 hover:opacity-100 focus-visible:outline focus-visible:outline-2" aria-label="Close due date picker" onClick={() => onClose(true)}><X size={ICON_SIZE.md} /></Button>} />
      {timed ? <div className="mt-3"><CalendarTimeFields idPrefix="task-due" value={taskTime} onChange={saveTime} onClear={() => saveTime('')} use24HourTime={use24HourTime} /></div>
        : <Button type="button" variant="link" size="small" className="mt-2 border-t pt-3 text-left text-sm underline focus-visible:outline focus-visible:outline-2" style={{ borderColor: 'var(--mila-ctx-divider)' }} onClick={() => saveTime('17:00')}>Add due time…</Button>}
      {renderReminders()}
      {error && <p className="mt-2 text-xs" style={{ color: 'var(--mila-danger)' }} role="alert">{error}</p>}
      <div className="mt-3 flex justify-between border-t pt-2" style={{ borderColor: 'var(--mila-ctx-divider)' }}>
        <Button type="button" variant="link" size="small" className="text-xs underline focus-visible:outline focus-visible:outline-2" onClick={() => saveDue(today ? createTaskDue(today, timed ? taskTime : '', dueClock.timeZone) : null)}>Today</Button>
        <Button type="button" variant="link" size="small" className="text-xs underline focus-visible:outline focus-visible:outline-2" onClick={() => onSave(null)}>Clear date</Button>
      </div>
    </ContextMenuSurface>, document.body
  );
}
