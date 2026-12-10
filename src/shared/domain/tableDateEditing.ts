import { getNoteText } from './noteContent';
import { parseCalendarDate } from './calendarDate';
import { parseTableDateValue, tableDateFromSerial } from './tableDate';
import { getTableCellFormat, validateTableCellFormat } from './tableCellFormat';
import { replaceTableCellText } from './tableTextStyle';

type DateCell = { type?: string; content?: unknown; format?: Record<string, unknown> };

const TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;

const textOf = (cell: DateCell | null | undefined) => cell?.content ? getNoteText({ content: cell.content }) : '';
const isFormula = (text: string) => text.startsWith('=');
const pad = (value: number, width = 2) => String(value).padStart(width, '0');

const parsedCellDate = (cell: DateCell | null | undefined) => {
  if (!cell || cell.type !== 'datetime') return null;
  const text = textOf(cell);
  if (!text || isFormula(text)) return null;
  const parsed = parseTableDateValue(text);
  if ('error' in parsed) return null;
  const date = tableDateFromSerial(parsed.value);
  return date ? { date, hasTime: text.includes('T') } : null;
};

const partsFromDate = (parsed: { date: Date; hasTime: boolean } | null) => {
  if (!parsed) return null;
  const { date, hasTime } = parsed;
  const dateText = `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  const millis = date.getUTCMilliseconds();
  const time = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}${millis ? `.${pad(millis, 3)}` : ''}`;
  return { date: dateText, time: hasTime ? time : '' };
};

/** Read a datetime cell into stable calendar-picker fields. */
export const getTableDatePickerParts = (cell: DateCell | null | undefined) => partsFromDate(parsedCellDate(cell));

const parseTime = (value: unknown) => {
  if (typeof value !== 'string' || value === '') return null;
  const match = TIME_RE.exec(value);
  if (!match) return undefined;
  const [, hourText, minuteText, secondText = '0', fraction = ''] = match;
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  if (hour > 23 || minute > 59 || second > 59) return undefined;
  const millisecond = fraction ? Number(fraction.padEnd(3, '0')) : 0;
  const normalized = `${hourText}:${minuteText}:${pad(second)}${fraction ? `.${pad(millisecond, 3)}` : ''}`;
  return normalized;
};

/** Apply an explicit calendar-date/time edit without changing other cell fields. */
const editedDateFormat = (cell: DateCell, patch: { date?: unknown; time?: unknown }, time: string) => {
  const hasTimePatch = Object.hasOwn(patch, 'time');
  const format = { ...cell.format };
  if (hasTimePatch && patch.time === '') {
    format.timeFormat = 'none';
    if (getTableCellFormat('datetime', format).dateFormat === 'none') format.dateFormat = 'wordsShort';
  } else if (hasTimePatch && time && getTableCellFormat('datetime', format).timeFormat === 'none') {
    format.timeFormat = 'twelveHour';
  }
  const formatError = validateTableCellFormat(format, 'datetime');
  if (formatError) throw new TypeError(formatError);
  return format;
};

export const changeTableDateCell = (cell: DateCell | null | undefined, patch: { date?: unknown; time?: unknown }) => {
  if (!cell || typeof cell !== 'object' || Array.isArray(cell) || cell.type !== 'datetime') {
    throw new TypeError('A Date & Time cell is required.');
  }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)
      || Object.keys(patch).some(key => !['date', 'time'].includes(key))) {
    throw new TypeError('Date & Time changes are invalid.');
  }
  const currentText = textOf(cell);
  if (isFormula(currentText)) throw new TypeError('A formula cell cannot be replaced by a date edit.');
  const currentParts = getTableDatePickerParts(cell);
  const date = Object.hasOwn(patch, 'date') ? patch.date : currentParts?.date;
  if (typeof date !== 'string' || !parseCalendarDate(date)) {
    throw new TypeError('A valid calendar date is required.');
  }

  const hasTimePatch = Object.hasOwn(patch, 'time');
  const requestedTime = hasTimePatch ? patch.time : currentParts?.time || '';
  if (typeof requestedTime !== 'string') throw new TypeError('Time must be text.');
  let time = requestedTime;
  if (time !== '') {
    const parsedTime = parseTime(time);
    if (!parsedTime) throw new TypeError('Time is invalid.');
    time = parsedTime;
  }

  const format = editedDateFormat(cell, patch, time);
  const nextText = time ? `${date}T${time}` : date;
  const result = { ...replaceTableCellText(cell, nextText), format };
  const parsedResult = parseTableDateValue(nextText);
  if ('error' in parsedResult) throw new TypeError('Date & Time value is invalid.');
  return result;
};
