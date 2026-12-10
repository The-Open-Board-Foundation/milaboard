export const MAX_TABLE_DECIMALS = 20;
export const TABLE_CURRENCY_DISPLAYS = Object.freeze(['symbol', 'code', 'name']);
export const TABLE_DATE_FORMATS = Object.freeze(['none', 'wordsLong', 'wordsShort', 'numericLong', 'numericShort', 'numericDashed', 'weekday']);
export const TABLE_TIME_FORMATS = Object.freeze(['none', 'twelveHourSeconds', 'twelveHour', 'twentyFourHourSeconds', 'twentyFourHour']);
export const TABLE_NUMERIC_CELL_TYPES = Object.freeze(['number', 'currency', 'percentage']);

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const NUMERIC_TYPES = new Set<unknown>(TABLE_NUMERIC_CELL_TYPES);
const FORMAT_KEYS: Record<string, Set<unknown>> = Object.freeze({
  number: new Set<unknown>(['decimals', 'useGrouping']),
  currency: new Set<unknown>(['decimals', 'useGrouping', 'currency', 'currencyDisplay', 'accountingStyle']),
  percentage: new Set<unknown>(['decimals', 'useGrouping']),
  datetime: new Set<unknown>(['dateFormat', 'timeFormat'])
});
const isCurrencyCode = (value: unknown): value is string => typeof value === 'string' && /^[A-Z]{3}$/.test(value);
const validDecimals = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_TABLE_DECIMALS;

export const isTableNumericCellType = (type: unknown) => NUMERIC_TYPES.has(type);

const isFormatOption = (value: unknown, options: readonly string[]): value is string =>
  typeof value === 'string' && options.includes(value);

/** Return applicable persisted format fields with source-aligned defaults. */
export const getTableCellFormat = (type: unknown, format: unknown = {}) => {
  const source = isRecord(format) ? format : {};
  if (type === 'currency') {
    return {
      decimals: validDecimals(source.decimals) ? source.decimals : 2,
      useGrouping: source.useGrouping !== false,
      currency: isCurrencyCode(source.currency) ? source.currency : 'USD',
      currencyDisplay: isFormatOption(source.currencyDisplay, TABLE_CURRENCY_DISPLAYS) ? source.currencyDisplay : 'symbol',
      accountingStyle: source.accountingStyle === true
    };
  }
  if (type === 'percentage') {
    return {
      decimals: validDecimals(source.decimals) ? source.decimals : 2,
      useGrouping: source.useGrouping !== false
    };
  }
  if (type === 'number') {
    return {
      decimals: source.decimals === null || validDecimals(source.decimals) ? source.decimals : null,
      useGrouping: source.useGrouping !== false
    };
  }
  if (type === 'datetime') return {
    dateFormat: isFormatOption(source.dateFormat, TABLE_DATE_FORMATS) ? source.dateFormat : 'wordsShort',
    timeFormat: isFormatOption(source.timeFormat, TABLE_TIME_FORMATS) ? source.timeFormat : 'none'
  };
  return {};
};

const validateFormatApplicability = (format: Record<string, unknown>, type: unknown) => {
  if (Object.hasOwn(format, 'decimals') && !NUMERIC_TYPES.has(type)) return 'Decimal places do not apply to this table cell type.';
  if (Object.hasOwn(format, 'useGrouping') && !NUMERIC_TYPES.has(type)) return 'Grouping does not apply to this table cell type.';
  if (Object.hasOwn(format, 'currency') && type !== 'currency') return 'Currency does not apply to this table cell type.';
  if (Object.hasOwn(format, 'currencyDisplay') && type !== 'currency') return 'Currency display does not apply to this table cell type.';
  if (Object.hasOwn(format, 'accountingStyle') && type !== 'currency') return 'Accounting style does not apply to this table cell type.';
  if (Object.hasOwn(format, 'dateFormat') && type !== 'datetime') return 'Date format does not apply to this table cell type.';
  if (Object.hasOwn(format, 'timeFormat') && type !== 'datetime') return 'Time format does not apply to this table cell type.';
  return null;
};

const validateFormatFields = (format: Record<string, unknown>) => {
  if (Object.hasOwn(format, 'decimals') && format.decimals !== null
      && (!validDecimals(format.decimals))) {
    return 'Table cell decimal places are invalid.';
  }
  if (Object.hasOwn(format, 'useGrouping') && typeof format.useGrouping !== 'boolean') {
    return 'Table cell grouping setting is invalid.';
  }
  if (Object.hasOwn(format, 'currency') && !isCurrencyCode(format.currency)) return 'Table cell currency is invalid.';
  if (Object.hasOwn(format, 'currencyDisplay') && !isFormatOption(format.currencyDisplay, TABLE_CURRENCY_DISPLAYS)) {
    return 'Table currency display is invalid.';
  }
  if (Object.hasOwn(format, 'accountingStyle') && typeof format.accountingStyle !== 'boolean') {
    return 'Table currency accounting setting is invalid.';
  }
  if (Object.hasOwn(format, 'dateFormat') && !isFormatOption(format.dateFormat, TABLE_DATE_FORMATS)) {
    return 'Table cell date format is invalid.';
  }
  if (Object.hasOwn(format, 'timeFormat') && !isFormatOption(format.timeFormat, TABLE_TIME_FORMATS)) {
    return 'Table cell time format is invalid.';
  }
  return null;
};

/** Return an error when the cell format has fields that do not fit its type. */
export const validateTableCellFormat = (format: unknown, type: unknown) => {
  if (!isRecord(format)) return 'Table cell format must be an object.';
  const allowed = FORMAT_KEYS[typeof type === 'string' ? type : ''] || new Set<unknown>();
  if (Object.keys(format).some(key => !allowed.has(key))) return 'Table cell format has an unsupported field.';
  const fieldError = validateFormatFields(format);
  if (fieldError) return fieldError;
  const applicabilityError = validateFormatApplicability(format, type);
  if (applicabilityError) return applicabilityError;
  if (type === 'datetime') {
    const resolved = getTableCellFormat(type, format);
    if (resolved.dateFormat === 'none' && resolved.timeFormat === 'none') return 'Table date and time cannot both be hidden.';
  }
  return null;
};
