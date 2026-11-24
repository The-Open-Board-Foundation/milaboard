import { parseCalendarDate as parseDate } from './calendarDate';

const INSTANT_PATTERN = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})$/;
export const TASK_DUE_REMINDER_TYPES = Object.freeze(['none', '9am', '9am_-1_day', '0', '-10', '-60']);
type CalendarDate = { year: number; month: number; day: number };
type LocalParts = CalendarDate & { hour: number; minute: number; second: number };
type ValidDue = ({ date: string; at?: never } | { at: string; date?: never }) & { reminder?: { type: string; at: string | null } };
const REMINDER_TYPES = new Set<string>(TASK_DUE_REMINDER_TYPES);
const FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>();

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const dateString = ({ year, month, day }: CalendarDate) => `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const utcCalendarTime = ({ year, month, day }: CalendarDate, hour = 0, minute = 0, second = 0) => {
  const date = new Date(0);
  date.setUTCHours(hour, minute, second, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getTime();
};
const getFormatter = (locale: string, timeZone: string, options: Intl.DateTimeFormatOptions) => {
  const key = JSON.stringify([locale, timeZone, options]);
  let formatter = FORMATTER_CACHE.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone });
    if (FORMATTER_CACHE.size >= 64) FORMATTER_CACHE.clear();
    FORMATTER_CACHE.set(key, formatter);
  }
  return formatter;
};
const partsFor = (timestamp: number, timeZone: string) => {
  const parts = getFormatter('en-GB', timeZone, {
    era: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [
    part.type, part.type === 'era' ? part.value : Number(part.value)
  ])) as Record<string, number> & { era: string };
  if (values.era !== 'AD' || values.year < 1 || values.year > 9999) throw new RangeError('Local date is outside the supported range.');
  return { year: values.year, month: values.month, day: values.day, hour: values.hour, minute: values.minute, second: values.second };
};
const sameLocalParts = (left: LocalParts, right: Omit<LocalParts, 'second'>) => left.year === right.year && left.month === right.month
  && left.day === right.day && left.hour === right.hour && left.minute === right.minute && left.second === 0;
const zoneOffsetAt = (timestamp: number, timeZone: string) => {
  const wholeSecond = Math.floor(timestamp / 1000) * 1000;
  const local = partsFor(wholeSecond, timeZone);
  return utcCalendarTime(local, local.hour, local.minute, local.second) - wholeSecond;
};

export const resolveTaskTimeZone = (timeZone?: string | null) => timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const isValidInstant = (value: unknown) => {
  if (typeof value !== 'string') return false;
  const match = INSTANT_PATTERN.exec(value);
  if (!match || !parseDate(value.slice(0, 10))) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
};

export const isValidTaskDueReminder = (reminder: unknown) => {
  if (!isObject(reminder)) return false;
  const keys = Reflect.ownKeys(reminder);
  if (keys.length !== 2 || keys.some(key => typeof key !== 'string' || !['type', 'at'].includes(key))
    || (typeof reminder.type !== 'string' || !REMINDER_TYPES.has(reminder.type))) return false;
  if (reminder.type === 'none') return reminder.at === null;
  return isValidInstant(reminder.at);
};

/** Return the reminder types supported by this due date shape. */
export const getTaskDueReminderTypes = (due: unknown) => {
  if (!isValidTaskDue(due)) return [];
  return Object.hasOwn(due, 'at')
    ? ['none', '0', '-10', '-60', '9am', '9am_-1_day']
    : ['none', '9am', '9am_-1_day'];
};

const localInstant = (date: CalendarDate, hour: number, minute: number, timeZone: string) => {
  let naive;
  try { naive = utcCalendarTime(date, hour, minute); } catch { return null; }
  const offsets = new Set<number>();
  for (const delta of [-36, -12, 0, 12, 36]) {
    try { offsets.add(zoneOffsetAt(naive + delta * 60 * 60 * 1000, timeZone)); }
    catch { /* Samples outside years 0001..9999 do not define a usable offset. */ }
  }
  if (!offsets.size) return null;
  const candidates: number[] = [];
  for (const offset of offsets) {
    const candidate = naive - offset;
    try {
      if (sameLocalParts(partsFor(candidate, timeZone), { ...date, hour, minute })) candidates.push(candidate);
    } catch { /* Ignore candidates outside the supported calendar range. */ }
  }
  // A daylight-saving gap has no matching instant. In a repeated fall-back hour,
  // choose the earlier instant in a deterministic way.
  return candidates.length ? Math.min(...candidates) : null;
};

const shiftCalendarDate = (date: CalendarDate, amount: number) => {
  const timestamp = utcCalendarTime(date);
  const shifted = new Date(timestamp);
  shifted.setUTCDate(shifted.getUTCDate() + amount);
  const result = { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
  return parseDate(dateString(result)) ? result : null;
};

/** Compute a reminder instant from a due date in the user's local timezone. */
export const getTaskDueReminderTimestamp = (due: unknown, reminderType: string, timeZone: string | null | undefined) => {
  if (!isValidTaskDue(due) || !REMINDER_TYPES.has(reminderType)) return null;
  if (reminderType === 'none') return null;

  const isTimed = Object.hasOwn(due, 'at');
  if (!isTimed && ['0', '-10', '-60'].includes(reminderType)) return null;

  let timestamp;
  if (reminderType === '0') timestamp = Date.parse(due.at!);
  else if (reminderType === '-10') timestamp = Date.parse(due.at!) - 10 * 60_000;
  else if (reminderType === '-60') timestamp = Date.parse(due.at!) - 60 * 60_000;
  else {
    const zone = resolveTaskTimeZone(timeZone);
    let date;
    try { date = isTimed ? partsFor(Date.parse(due.at!), zone) : parseDate(due.date); }
    catch { return null; }
    if (!date) return null;
    const reminderDate = reminderType === '9am_-1_day' ? shiftCalendarDate(date, -1) : date;
    if (!reminderDate) return null;
    timestamp = localInstant(reminderDate, 9, 0, zone);
  }

  return Number.isFinite(timestamp) ? new Date(timestamp as number).toISOString() : null;
};

/** Attach a validated reminder selection to a due date. */
export const withTaskDueReminder = (due: unknown, reminderType: string, timeZone: string | null | undefined) => {
  if (!isValidTaskDue(due)) return null;
  const availableTypes = getTaskDueReminderTypes(due);
  if (!availableTypes.includes(reminderType)) return null;
  const reminderAt = getTaskDueReminderTimestamp(due, reminderType, timeZone);
  if (reminderType !== 'none' && !reminderAt) return null;
  const result = { ...due, reminder: { type: reminderType, at: reminderAt } };
  return isValidTaskDue(result) ? result : null;
};

export const isValidTaskDue = (due: unknown): due is ValidDue => {
  if (!isObject(due)) return false;
  const keys = Reflect.ownKeys(due);
  if (keys.some(key => typeof key !== 'string' || !['date', 'at', 'reminder'].includes(key))
    || Object.hasOwn(due, 'date') === Object.hasOwn(due, 'at')) return false;
  if (Object.hasOwn(due, 'date') ? !parseDate(due.date) : !isValidInstant(due.at)) return false;
  if (!Object.hasOwn(due, 'reminder')) return true;
  return isValidTaskDueReminder(due.reminder);
};

export const createTaskDue = (dateValue: unknown, time = '', timeZone: string | null | undefined) => {
  const date = parseDate(dateValue);
  if (!date) return null;
  if (time === '' || time === null || time === undefined) return { date: dateString(date) };
  if (typeof time !== 'string') return null;
  const match = TIME_PATTERN.exec(time);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  const timestamp = localInstant(date, hour, minute, resolveTaskTimeZone(timeZone));
  if (timestamp === null) return null;
  const instant = new Date(timestamp).toISOString();
  const result = { at: instant };
  return isValidTaskDue(result) ? result : null;
};

export const getLocalTaskDate = (now = new Date(), timeZone: string | null | undefined) => {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
  try { return dateString(partsFor(now.getTime(), resolveTaskTimeZone(timeZone))); }
  catch { return null; }
};

export const getTaskDuePickerParts = (due: unknown, timeZone: string | null | undefined) => {
  if (!isValidTaskDue(due)) return null;
  if (Object.hasOwn(due, 'date')) return { date: due.date, time: '' };
  try {
    const parts = partsFor(Date.parse(due.at!), resolveTaskTimeZone(timeZone));
    return { date: dateString(parts), time: `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}` };
  } catch { return null; }
};

const calendarOrdinal = (date: CalendarDate) => Math.floor(utcCalendarTime(date) / 86_400_000);
const relativeDateLabel = (date: CalendarDate, nowDate: CalendarDate) => {
  const difference = calendarOrdinal(date) - calendarOrdinal(nowDate);
  if (difference === 0) return 'Due today';
  if (difference === 1) return 'Due tomorrow';
  if (difference === -1) return 'Due yesterday';
  const dateValue = new Date(utcCalendarTime(date, 12));
  const includeYear = date.year !== nowDate.year;
  const formatted = getFormatter('en-GB', 'UTC', {
    day: 'numeric', month: 'short', ...(includeYear ? { year: 'numeric' } : {})
  }).format(dateValue);
  return `Due ${formatted}`;
};
const timeLabel = (timestamp: number, timeZone: string, use24HourTime = false) => {
  if (use24HourTime) {
    return getFormatter('en-GB', timeZone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .format(new Date(timestamp));
  }
  const parts = getFormatter('en-US', timeZone, { hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(timestamp));
  const hour = parts.find((part) => part.type === 'hour')?.value;
  const minute = parts.find((part) => part.type === 'minute')?.value;
  const dayPeriod = parts.find((part) => part.type === 'dayPeriod')?.value?.toLowerCase();
  return `${hour}${minute && minute !== '00' ? `:${minute}` : ''}${dayPeriod || ''}`;
};

export const formatTaskDue = (due: unknown, now = new Date(), timeZone: string | null | undefined, use24HourTime = false) => {
  if (!isValidTaskDue(due) || !(now instanceof Date) || !Number.isFinite(now.getTime())) return '';
  try {
    timeZone = resolveTaskTimeZone(timeZone);
    const dueDate = Object.hasOwn(due, 'date') ? parseDate(due.date) : partsFor(Date.parse(due.at!), timeZone);
    const nowDate = partsFor(now.getTime(), timeZone);
    if (!dueDate) return '';
    if (Object.hasOwn(due, 'at') && Date.parse(due.at!) < now.getTime()
        && dueDate.year === nowDate.year && dueDate.month === nowDate.month && dueDate.day === nowDate.day) {
      const minutes = Math.max(1, Math.floor((now.getTime() - Date.parse(due.at!)) / 60_000));
      if (minutes < 60) return `Due ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return `Due ${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
    }
    const dateLabel = relativeDateLabel(dueDate, nowDate);
    return Object.hasOwn(due, 'at') ? `${dateLabel} (${timeLabel(Date.parse(due.at!), timeZone, use24HourTime)})` : dateLabel;
  } catch { return ''; }
};

export const getTaskDueStatus = (due: unknown, now = new Date(), timeZone: string | null | undefined) => {
  if (!isValidTaskDue(due) || !(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
  try {
    timeZone = resolveTaskTimeZone(timeZone);
    if (Object.hasOwn(due, 'at')) {
      const timestamp = Date.parse(due.at!);
      if (timestamp < now.getTime()) return 'due-past';
      const today = partsFor(now.getTime(), timeZone);
      const dueDate = partsFor(timestamp, timeZone);
      return today.year === dueDate.year && today.month === dueDate.month && today.day === dueDate.day
        ? 'due-today' : 'due-future';
    }
    const dueDate = parseDate(due.date);
    const today = partsFor(now.getTime(), timeZone);
    if (!dueDate) return null;
    const difference = calendarOrdinal(dueDate) - calendarOrdinal(today);
    return difference < 0 ? 'due-past' : difference === 0 ? 'due-today' : 'due-future';
  } catch { return null; }
};

