import { parseCalendarDate, utcCalendarDate } from './calendarDate';
import { VALUE_ERROR } from './tableErrors';

export const TABLE_EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
export const TABLE_MILLISECONDS_PER_DAY = 86_400_000;
const DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))?$/;

const error = () => ({ value: null, error: VALUE_ERROR });
const serialFromDate = (date: Date) => ({ value: (date.getTime() - TABLE_EXCEL_EPOCH_MS) / TABLE_MILLISECONDS_PER_DAY });

/** Parse a table date or timestamp into an Excel-style serial using UTC civil arithmetic. */
export const parseTableDateValue = (text: unknown) => {
  if (typeof text !== 'string' || !text) return error();
  const dateParts = parseCalendarDate(text);
  if (dateParts) {
    const date = utcCalendarDate(dateParts.year, dateParts.month, dateParts.day);
    return date ? serialFromDate(date) : error();
  }

  const parts = DATE_TIME_PATTERN.exec(text);
  if (!parts) return error();
  const [, yearText, monthText, dayText, hourText, minuteText, secondText = '0', fraction = '', zone = '', sign, offsetHourText, offsetMinuteText] = parts;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const millisecond = fraction ? Number(fraction.padEnd(3, '0')) : 0;
  const localDate = utcCalendarDate(year, month, day, hour, minute, second, millisecond);
  if (!localDate) return error();

  // A timestamp without a zone is a civil time. Store its wall-clock fields as UTC.
  if (!zone) return serialFromDate(localDate);
  if (zone === 'Z') return serialFromDate(localDate);

  const offsetHour = Number(offsetHourText);
  const offsetMinute = Number(offsetMinuteText);
  if (offsetHour > 23 || offsetMinute > 59) return error();
  const offsetMs = (offsetHour * 60 + offsetMinute) * 60_000 * (sign === '+' ? 1 : -1);
  const instant = new Date(localDate.getTime() - offsetMs);
  const utcYear = instant.getUTCFullYear();
  if (!Number.isFinite(instant.getTime()) || utcYear < 1 || utcYear > 9999) return error();
  return serialFromDate(instant);
};

/** Convert a finite Excel-style serial to its UTC date representation. */
export const tableDateFromSerial = (serial: unknown) => {
  if (typeof serial !== 'number' || !Number.isFinite(serial)) return null;
  const timestamp = TABLE_EXCEL_EPOCH_MS + serial * TABLE_MILLISECONDS_PER_DAY;
  if (!Number.isFinite(timestamp)) return null;
  // Floating-point serial arithmetic can land just below an exact millisecond.
  const date = new Date(Math.round(timestamp));
  const year = date.getUTCFullYear();
  return Number.isFinite(date.getTime()) && year >= 1 && year <= 9999 ? date : null;
};
