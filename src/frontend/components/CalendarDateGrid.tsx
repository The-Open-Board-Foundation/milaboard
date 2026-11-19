import { ChevronLeft, ChevronRight } from 'lucide-react';
import { isValidCalendarDate, utcCalendarDate } from '../../shared/domain/calendarDate';
import { ICON_SIZE } from '../lib/uiScale';

const pad = (value: any) => String(value).padStart(2, '0');
const toIsoDate = (year: any, month: any, day: any) => `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
const fullDateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeZone: 'UTC' });
const monthFormatter = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateLabel = (year: any, month: any, day: any) => fullDateFormatter.format(utcCalendarDate(year, month, day)!);

function monthLabel(year: any, month: any) {
  return monthFormatter.format(utcCalendarDate(year, month, 1)!);
}

function getMonthCells(year: any, month: any) {
  const firstDay = utcCalendarDate(year, month, 1);
  if (!firstDay) return [];
  const lastDay = new Date(0);
  lastDay.setUTCHours(0, 0, 0, 0);
  lastDay.setUTCFullYear(year, month, 0);
  return [...Array(firstDay.getUTCDay()).fill(null), ...Array.from({ length: lastDay.getUTCDate() }, (_, index) => index + 1)];
}

/** A reusable Sunday-first calendar grid. Month numbers are 1 through 12. */
export default function CalendarDateGrid({ month, selectedDate, today, minDate = null, onMonthChange, onSelect,
  initialFocusRef, focusDate = null, navigationEnd = null, showYearNavigation = true, compact = false }: any) {
  if (!month || !isValidCalendarDate(month.year, month.month, 1)) return null;
  const { year, month: monthNumber } = month;
  const cells = getMonthCells(year, monthNumber);
  const monthPrefix = `${String(year).padStart(4, '0')}-${pad(monthNumber)}`;
  const requestedFocusDate = focusDate || (selectedDate?.slice(0, 7) === monthPrefix ? selectedDate : today);
  const safeFocusDate = requestedFocusDate?.slice(0, 7) === monthPrefix
    && (!minDate || requestedFocusDate >= minDate)
    ? requestedFocusDate
    : null;
  const changeMonth = (delta: any) => {
    let nextYear = year;
    let nextMonth = monthNumber + delta;
    if (nextMonth < 1) { nextYear -= 1; nextMonth = 12; }
    if (nextMonth > 12) { nextYear += 1; nextMonth = 1; }
    if (isValidCalendarDate(nextYear, nextMonth, 1)) onMonthChange?.({ year: nextYear, month: nextMonth });
  };
  const moveYear = (delta: any) => {
    const nextYear = year + delta;
    if (isValidCalendarDate(nextYear, monthNumber, 1)) onMonthChange?.({ year: nextYear, month: monthNumber });
  };

  return <>
    <div className="mb-2 flex items-center justify-between gap-2">
      {showYearNavigation && <button type="button" disabled={year === 1} className="rounded p-1 focus-visible:outline focus-visible:outline-2 disabled:opacity-40" aria-label="Previous year" onClick={() => moveYear(-1)}><ChevronLeft size={ICON_SIZE.sm} /><span className="sr-only">Year</span></button>}
      <button type="button" disabled={year === 1 && monthNumber === 1} className="rounded px-1 py-1 text-sm font-semibold focus-visible:outline focus-visible:outline-2 disabled:opacity-40" aria-label="Previous month" onClick={() => changeMonth(-1)}><ChevronLeft size={ICON_SIZE.md} /></button>
      <span className="min-w-0 flex-1 text-center text-sm font-semibold" aria-live="polite">{monthLabel(year, monthNumber)}</span>
      <button type="button" disabled={year === 9999 && monthNumber === 12} className="rounded px-1 py-1 text-sm font-semibold focus-visible:outline focus-visible:outline-2 disabled:opacity-40" aria-label="Next month" onClick={() => changeMonth(1)}><ChevronRight size={ICON_SIZE.md} /></button>
      {showYearNavigation && <button type="button" disabled={year === 9999} className="rounded p-1 focus-visible:outline focus-visible:outline-2 disabled:opacity-40" aria-label="Next year" onClick={() => moveYear(1)}><ChevronRight size={ICON_SIZE.sm} /><span className="sr-only">Year</span></button>}
      {navigationEnd}
    </div>
    <div className="grid grid-cols-7 text-center text-ui-xs" role="grid" aria-label={monthLabel(year, monthNumber)}>
      {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(day =>
        <span key={day} title={day} aria-label={day} className="py-1 font-semibold" role="columnheader">{day[0]}</span>)}
      {cells.map((day, index) => day == null
        ? <span key={`empty-${index}`} aria-hidden="true" />
        : (() => {
          const value = toIsoDate(year, monthNumber, day);
          const isToday = value === today;
          const selected = value === selectedDate;
          return <button key={day} ref={value === safeFocusDate ? initialFocusRef : undefined} type="button" role="gridcell"
            disabled={Boolean(minDate && value < minDate)} aria-label={`${dateLabel(year, monthNumber, day)}${isToday ? ', today' : ''}`}
            aria-pressed={selected}
            className={`my-0.5 mx-auto flex ${compact ? 'h-7 w-7 text-xs' : 'h-8 w-8 text-sm'} items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 disabled:opacity-30 ${selected ? 'bg-[var(--mila-ctx-hover)] font-semibold' : isToday ? 'ring-1 ring-[var(--mila-accent)]' : 'hover:bg-black/5'}`}
            onClick={() => onSelect?.(value)}>{day}</button>;
        })())}
    </div>
  </>;
}
