import { getTableCellFormat, MAX_TABLE_DECIMALS } from '../../../shared/domain/tableCellFormat.js';
import { tableDateFromSerial } from '../../../shared/domain/tableDate.js';

const MAX_FORMATTER_CACHE_SIZE = 96;
const numberFormatters = new Map();
const dateFormatters = new Map();

const cachedFormatter = (cache, key, create) => {
  if (cache.has(key)) {
    const formatter = cache.get(key);
    cache.delete(key);
    cache.set(key, formatter);
    return formatter;
  }
  let formatter;
  try { formatter = create(); }
  catch { formatter = create('en-US'); }
  cache.set(key, formatter);
  if (cache.size > MAX_FORMATTER_CACHE_SIZE) cache.delete(cache.keys().next().value);
  return formatter;
};

const numberFormatter = (locale, type, format = {}) => {
  const resolved = getTableCellFormat(type, format);
  const currency = resolved.currency;
  const decimals = Number.isInteger(resolved.decimals) && resolved.decimals >= 0 && resolved.decimals <= MAX_TABLE_DECIMALS
    ? resolved.decimals
    : null;
  const fractionDigits = decimals === null
    ? { minimumFractionDigits: 0, maximumFractionDigits: MAX_TABLE_DECIMALS }
    : { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
  /** @type {Intl.NumberFormatOptions} */
  const options = type === 'currency'
    ? {
      style: 'currency', currency, currencyDisplay: resolved.currencyDisplay,
      currencySign: resolved.accountingStyle ? 'accounting' : 'standard',
      ...fractionDigits, useGrouping: resolved.useGrouping
    }
    : type === 'percentage'
      ? { style: 'percent', ...fractionDigits, useGrouping: resolved.useGrouping }
      : { ...fractionDigits, useGrouping: resolved.useGrouping };
  const key = JSON.stringify([locale, options]);
  return cachedFormatter(numberFormatters, key, currentLocale => new Intl.NumberFormat(currentLocale || locale, options));
};

const dateFormatter = (locale, format) => {
  /** @type {Record<string, Intl.DateTimeFormatOptions>} */
  const dateOptions = {
    wordsLong: { dateStyle: 'long' },
    wordsShort: { dateStyle: 'medium' },
    numericLong: { year: 'numeric', month: 'numeric', day: 'numeric' },
    numericShort: { year: '2-digit', month: 'numeric', day: 'numeric' },
    numericDashed: { year: 'numeric', month: 'numeric', day: 'numeric' },
    weekday: { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }
  };
  /** @type {Record<string, Intl.DateTimeFormatOptions>} */
  const timeOptions = {
    twelveHourSeconds: { hour: 'numeric', minute: '2-digit', second: '2-digit', hourCycle: 'h12' },
    twelveHour: { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' },
    twentyFourHourSeconds: { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' },
    twentyFourHour: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
  };
  const options = { ...(dateOptions[format] || {}), ...(timeOptions[format] || {}), calendar: 'gregory', timeZone: 'UTC' };
  const key = JSON.stringify([locale, options]);
  return cachedFormatter(dateFormatters, key, currentLocale => new Intl.DateTimeFormat(currentLocale || locale, options));
};

const formatDateTimeValue = (date, dateFormat, timeFormat, locale) => {
  const dateText = dateFormat === 'none' ? '' : dateFormat === 'numericDashed'
    ? dateFormatter(locale, 'numericLong').format(date).replaceAll('/', '-')
    : dateFormatter(locale, dateFormat).format(date);
  const timeText = timeFormat === 'none' ? '' : dateFormatter(locale, timeFormat).format(date);
  if (dateText && timeText) return `${dateText} (${timeText})`;
  if (dateText) return dateText;
  return timeText ? `(${timeText})` : '';
};

/** Format a cell value without importing the formula parser or evaluator. */
export const formatTableCellValue = (cell, result, locale = 'en-US') => {
  if (result?.error) return result.error;
  const value = result && Object.hasOwn(result, 'value') ? result.value : result;
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'string') return value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return '#VALUE!';

  const storedType = cell?.type || 'auto';
  const type = storedType === 'auto' && result?.inferredType === 'datetime'
    ? 'datetime'
    : storedType;
  if (type === 'currency' || type === 'percentage' || type === 'number') {
    return numberFormatter(locale, type, cell?.format || {}).format(value);
  }
  if (type === 'datetime') {
    const date = tableDateFromSerial(value);
    if (!date) return '#VALUE!';
    const resolved = getTableCellFormat(type, cell?.format || {});
    return formatDateTimeValue(date, resolved.dateFormat, resolved.timeFormat, locale);
  }
  return numberFormatter(locale, 'number').format(value);
};
