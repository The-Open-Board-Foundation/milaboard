const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Strict Gregorian calendar validation for years 0001 through 9999. */
export const isValidCalendarDate = (year: number, month: number, day: number) => {
  if (!Number.isInteger(year) || year < 1 || year > 9999
      || !Number.isInteger(month) || month < 1 || month > 12
      || !Number.isInteger(day) || day < 1 || day > 31) return false;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

/** Parse a canonical ISO calendar day without applying a timezone. */
export const parseCalendarDate = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const match = DATE_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return isValidCalendarDate(year, month, day) ? { year, month, day } : null;
};

/** Construct a UTC date without JavaScript's special handling of years 0-99. */
export const utcCalendarDate = (year: number, month: number, day: number, hour = 0, minute = 0, second = 0, millisecond = 0) => {
  if (!isValidCalendarDate(year, month, day) || !Number.isInteger(hour) || hour < 0 || hour > 23
      || !Number.isInteger(minute) || minute < 0 || minute > 59
      || !Number.isInteger(second) || second < 0 || second > 59
      || !Number.isInteger(millisecond) || millisecond < 0 || millisecond > 999) return null;
  const date = new Date(0);
  date.setUTCHours(hour, minute, second, millisecond);
  date.setUTCFullYear(year, month - 1, day);
  return date;
};
