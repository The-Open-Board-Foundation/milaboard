import { parseCalendarDate as parseDate } from './calendarDate.js';

const INSTANT_PATTERN = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})$/;
const FORMATTER_CACHE = new Map();

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const dateString = ({ year, month, day }) => `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const utcCalendarTime = ({ year, month, day }, hour = 0, minute = 0, second = 0) => {
  const date = new Date(0);
  date.setUTCHours(hour, minute, second, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getTime();
};
const getFormatter = (locale, timeZone, options) => {
  const key = JSON.stringify([locale, timeZone, options]);
  let formatter = FORMATTER_CACHE.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone });
    if (FORMATTER_CACHE.size >= 64) FORMATTER_CACHE.clear();
    FORMATTER_CACHE.set(key, formatter);
  }
  return formatter;
};
const partsFor = (timestamp, timeZone) => {
  const parts = getFormatter('en-GB', timeZone, {
    era: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [
    part.type, part.type === 'era' ? part.value : Number(part.value)
  ]));
  if (values.era !== 'AD' || values.year < 1 || values.year > 9999) throw new RangeError('Local date is outside the supported range.');
  return { year: values.year, month: values.month, day: values.day, hour: values.hour, minute: values.minute, second: values.second };
};
const sameLocalParts = (left, right) => left.year === right.year && left.month === right.month
  && left.day === right.day && left.hour === right.hour && left.minute === right.minute && left.second === 0;
const zoneOffsetAt = (timestamp, timeZone) => {
  const wholeSecond = Math.floor(timestamp / 1000) * 1000;
  const local = partsFor(wholeSecond, timeZone);
  return utcCalendarTime(local, local.hour, local.minute, local.second) - wholeSecond;
};

export const resolveTaskTimeZone = timeZone => timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const localInstant = (date, hour, minute, timeZone) => {
  let naive;
  try { naive = utcCalendarTime(date, hour, minute); } catch { return null; }
  const offsets = new Set();
  for (const delta of [-36, -12, 0, 12, 36]) {
    try { offsets.add(zoneOffsetAt(naive + delta * 60 * 60 * 1000, timeZone)); }
    catch { /* Samples outside years 0001..9999 do not define a usable offset. */ }
  }
  if (!offsets.size) return null;
  const candidates = [];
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

export const isValidTaskDue = due => {
  if (!isObject(due)) return false;
  const keys = Reflect.ownKeys(due);
  if (keys.length !== 1) return false;
  if (keys[0] === 'date') return Boolean(parseDate(due.date));
  if (keys[0] !== 'at' || typeof due.at !== 'string') return false;
  const match = INSTANT_PATTERN.exec(due.at);
  if (!match || !parseDate(due.at.slice(0, 10))) return false;
  const timestamp = Date.parse(due.at);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === due.at;
};

export const createTaskDue = (dateValue, time = '', timeZone) => {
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

export const getLocalTaskDate = (now = new Date(), timeZone) => {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
  try { return dateString(partsFor(now.getTime(), resolveTaskTimeZone(timeZone))); }
  catch { return null; }
};

export const getTaskDuePickerParts = (due, timeZone) => {
  if (!isValidTaskDue(due)) return null;
  if (Object.hasOwn(due, 'date')) return { date: due.date, time: '' };
  try {
    const parts = partsFor(Date.parse(due.at), resolveTaskTimeZone(timeZone));
    return { date: dateString(parts), time: `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}` };
  } catch { return null; }
};

const calendarOrdinal = date => Math.floor(utcCalendarTime(date) / 86_400_000);
const relativeDateLabel = (date, nowDate) => {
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
const timeLabel = (timestamp, timeZone, use24HourTime = false) => {
  if (use24HourTime) {
    return getFormatter('en-GB', timeZone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .format(new Date(timestamp));
  }
  const parts = getFormatter('en-US', timeZone, { hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(timestamp));
  const hour = parts.find(part => part.type === 'hour')?.value;
  const minute = parts.find(part => part.type === 'minute')?.value;
  const dayPeriod = parts.find(part => part.type === 'dayPeriod')?.value?.toLowerCase();
  return `${hour}${minute && minute !== '00' ? `:${minute}` : ''}${dayPeriod || ''}`;
};

export const formatTaskDue = (due, now = new Date(), timeZone, use24HourTime = false) => {
  if (!isValidTaskDue(due) || !(now instanceof Date) || !Number.isFinite(now.getTime())) return '';
  try {
    timeZone = resolveTaskTimeZone(timeZone);
    const dueDate = Object.hasOwn(due, 'date') ? parseDate(due.date) : partsFor(Date.parse(due.at), timeZone);
    const nowDate = partsFor(now.getTime(), timeZone);
    if (Object.hasOwn(due, 'at') && Date.parse(due.at) < now.getTime()
        && dueDate.year === nowDate.year && dueDate.month === nowDate.month && dueDate.day === nowDate.day) {
      const minutes = Math.max(1, Math.floor((now.getTime() - Date.parse(due.at)) / 60_000));
      if (minutes < 60) return `Due ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return `Due ${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
    }
    const dateLabel = relativeDateLabel(dueDate, nowDate);
    return Object.hasOwn(due, 'at') ? `${dateLabel} (${timeLabel(Date.parse(due.at), timeZone, use24HourTime)})` : dateLabel;
  } catch { return ''; }
};

export const getTaskDueStatus = (due, now = new Date(), timeZone) => {
  if (!isValidTaskDue(due) || !(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
  try {
    timeZone = resolveTaskTimeZone(timeZone);
    if (Object.hasOwn(due, 'at')) {
      const timestamp = Date.parse(due.at);
      if (timestamp < now.getTime()) return 'due-past';
      const today = partsFor(now.getTime(), timeZone);
      const dueDate = partsFor(timestamp, timeZone);
      return today.year === dueDate.year && today.month === dueDate.month && today.day === dueDate.day
        ? 'due-today' : 'due-future';
    }
    const dueDate = parseDate(due.date);
    const today = partsFor(now.getTime(), timeZone);
    const difference = calendarOrdinal(dueDate) - calendarOrdinal(today);
    return difference < 0 ? 'due-past' : difference === 0 ? 'due-today' : 'due-future';
  } catch { return null; }
};

