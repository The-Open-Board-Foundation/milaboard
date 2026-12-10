import { getTableCellFormat, MAX_TABLE_DECIMALS } from '../../../shared/domain/tableCellFormat';
import { tableDateFromSerial } from '../../../shared/domain/tableDate';
import type { TableCell, TableCellFormat } from './tableTypes';

/** A plain value, or an object with a value, an error or an inferred type. */
type TableValueResult = unknown;

const MAX_FORMATTER_CACHE_SIZE = 96;
const numberFormatters = new Map<string, Intl.NumberFormat>();
const dateFormatters = new Map<string, Intl.DateTimeFormat>();

const cachedFormatter = <F extends Intl.NumberFormat | Intl.DateTimeFormat>(cache: Map<string, F>, key: string, create: (locale?: string) => F): F => {
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }
  let formatter: F;
  try { formatter = create(); }
  catch { formatter = create('en-US'); }
  cache.set(key, formatter);
  if (cache.size > MAX_FORMATTER_CACHE_SIZE) cache.delete(String(cache.keys().next().value));
  return formatter;
};

const numberFormatter = (locale: string, type: string, format: TableCellFormat = {}) => {
  const resolved = getTableCellFormat(type, format);
  const currency = resolved.currency;
  const decimals = typeof resolved.decimals === 'number' && Number.isInteger(resolved.decimals) && resolved.decimals >= 0 && resolved.decimals <= MAX_TABLE_DECIMALS
    ? resolved.decimals
    : null;
  const fractionDigits = decimals === null
    ? { minimumFractionDigits: 0, maximumFractionDigits: MAX_TABLE_DECIMALS }
    : { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
  
  const options: Intl.NumberFormatOptions = type === 'currency'
    ? {
      style: 'currency', currency, currencyDisplay: resolved.currencyDisplay as Intl.NumberFormatOptions['currencyDisplay'],
      currencySign: resolved.accountingStyle ? 'accounting' : 'standard',
      ...fractionDigits, useGrouping: resolved.useGrouping
    }
    : type === 'percentage'
      ? { style: 'percent', ...fractionDigits, useGrouping: resolved.useGrouping }
      : { ...fractionDigits, useGrouping: resolved.useGrouping };
  const key = JSON.stringify([locale, options]);
  return cachedFormatter(numberFormatters, key, (currentLocale?: string) => {
    try { return new Intl.NumberFormat(currentLocale || locale, options); }
    catch (error) {
      if (type !== 'currency' || !(error instanceof RangeError)) throw error;
      try { return new Intl.NumberFormat(currentLocale || locale, { ...options, currency: 'USD' }); }
      catch { return new Intl.NumberFormat(currentLocale || locale, fractionDigits); }
    }
  });
};

const dateFormatter = (locale: string, format: string) => {
  
  const dateOptions: Record<string, Intl.DateTimeFormatOptions> = {
    wordsLong: { dateStyle: 'long' },
    wordsShort: { dateStyle: 'medium' },
    numericLong: { year: 'numeric', month: 'numeric', day: 'numeric' },
    numericShort: { year: '2-digit', month: 'numeric', day: 'numeric' },
    numericDashed: { year: 'numeric', month: 'numeric', day: 'numeric' },
    weekday: { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }
  };
  
  const timeOptions: Record<string, Intl.DateTimeFormatOptions> = {
    twelveHourSeconds: { hour: 'numeric', minute: '2-digit', second: '2-digit', hourCycle: 'h12' },
    twelveHour: { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' },
    twentyFourHourSeconds: { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' },
    twentyFourHour: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
  };
  const options = { ...dateOptions[format], ...timeOptions[format], calendar: 'gregory', timeZone: 'UTC' };
  const key = JSON.stringify([locale, options]);
  return cachedFormatter(dateFormatters, key, (currentLocale?: string) => new Intl.DateTimeFormat(currentLocale || locale, options));
};

const formatDateTimeValue = (date: Date, dateFormat: string, timeFormat: string, locale: string) => {
  const dateText = dateFormat === 'none' ? '' : dateFormat === 'numericDashed'
    ? dateFormatter(locale, 'numericLong').format(date).replaceAll('/', '-')
    : dateFormatter(locale, dateFormat).format(date);
  const timeText = timeFormat === 'none' ? '' : dateFormatter(locale, timeFormat).format(date);
  if (dateText && timeText) return `${dateText} (${timeText})`;
  if (dateText) return dateText;
  return timeText ? `(${timeText})` : '';
};

function formatDateSerial(value: number, format: TableCell['format'], locale: string) {
  const date = tableDateFromSerial(value);
  if (!date) return '#VALUE!';
  const resolved = getTableCellFormat('datetime', format || {});
  return formatDateTimeValue(date, resolved.dateFormat || 'wordsShort', resolved.timeFormat || 'none', locale);
}

function formatNumericTableValue(cell: TableCell | null | undefined, value: number, inferredType: string | undefined, locale: string) {
  const storedType = cell?.type || 'auto';
  const type = storedType === 'auto' && inferredType === 'datetime'
    ? 'datetime'
    : storedType;
  if (type === 'currency' || type === 'percentage' || type === 'number') {
    return numberFormatter(locale, type, cell?.format || {}).format(value);
  }
  if (type === 'datetime') return formatDateSerial(value, cell?.format, locale);
  return numberFormatter(locale, 'number').format(value);
}

const getValueRecord = (result: TableValueResult) =>
  typeof result === 'object' && result !== null ? result as { value?: unknown; error?: string; inferredType?: string } : null;

/** Format a cell value without importing the formula parser or evaluator. */
export const formatTableCellValue = (cell: TableCell | null | undefined, result: TableValueResult, locale = 'en-US') => {
  const record = getValueRecord(result);
  if (record?.error) return record.error;
  const value = record && Object.hasOwn(record, 'value') ? record.value : result;
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'string') return value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return '#VALUE!';

  return formatNumericTableValue(cell, value, record?.inferredType, locale);
};
