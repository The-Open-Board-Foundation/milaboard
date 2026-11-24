import { parseCalendarDate, utcCalendarDate } from './calendarDate';
import { MAX_TABLE_CELL_TEXT_BYTES } from './tableContent';

type DatePattern = { regex: RegExp; monthNames: Map<string, number>; format: string | null };
type DateWordPatterns = { plain: DatePattern; weekday: DatePattern };
type TimePattern = { regex: RegExp; format: string; hasPeriod: boolean };
type LocaleData = { locale: string; baseLocale: string; numberSystem: string; numberOrder: string[]; shortNumberOrder: string[]; numericPatterns: { long: DatePattern; short: DatePattern }; digits: Map<string, string>; monthNames: Record<string, Map<string, number>>; words: { long: DateWordPatterns; short: DateWordPatterns; longStyle: DatePattern; mediumStyle: DatePattern; weekdayStyle: DatePattern }; weekdays: Set<string>; dayPeriods: Record<string, Set<string>>; timePatterns: TimePattern[]; timeSeparators: string[] };

const MONTHS: Record<string, number> = Object.freeze({
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
});
const SHORT_MONTHS = new Set<string>(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec']);
const WEEKDAYS = '(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)';
const TIME_PART = '(\\d{1,2}):(\\d{2})(?::(\\d{2}))?';
const PAREN_SUFFIX = /^(.+?)\s+\(\s*(.*?)\s*\)$/;
const PLAIN_SUFFIX = /^(.*?)\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AaPp][Mm])?)$/;
const PAREN_TIME = /^\(\s*(.*?)\s*\)$/;
const TIME_VALUE = new RegExp(`^${TIME_PART}(?:\\s*([AaPp][Mm]))?$`);
const WEEKDAY_PREFIX = new RegExp(`^${WEEKDAYS}\\s*,\\s*(.+)$`, 'i');
const BIDI_CONTROLS = /[\u061c\u200c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const LOCALE_CACHE_LIMIT = 96;
const localeCache = new Map<string, LocaleData>();

const utf8Length = (value: string) => new TextEncoder().encode(value).byteLength;
const isoDate = (year: number, month: number, day: number) => `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

const overflowDate = (year: number, month: number, day: number) => {
  if (!Number.isInteger(year) || year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const first = utcCalendarDate(year, month, 1);
  if (!first) return null;
  first.setUTCDate(day);
  const normalizedYear = first.getUTCFullYear();
  if (normalizedYear < 1 || normalizedYear > 9999) return null;
  return isoDate(normalizedYear, first.getUTCMonth() + 1, first.getUTCDate());
};

const monthNumber = (value: string) => MONTHS[value.toLocaleLowerCase('en-US')] || null;
const parseDateFields = (value: string) => {
  const text = value.trim();
  let match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (match) return { date: overflowDate(Number(match[3]), Number(match[1]), Number(match[2])), format: 'numericLong' };
  match = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(text);
  if (match) return { date: overflowDate(Number(match[3]), Number(match[1]), Number(match[2])), format: 'numericDashed' };
  match = /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(text);
  if (match) {
    const shortYear = Number(match[3]);
    return { date: overflowDate(shortYear < 50 ? 2000 + shortYear : 1900 + shortYear, Number(match[1]), Number(match[2])), format: 'numericShort' };
  }
  match = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(text);
  if (match) {
    const month = monthNumber(match[1]);
    return month ? { date: overflowDate(Number(match[3]), month, Number(match[2])), format: SHORT_MONTHS.has(match[1].toLowerCase()) ? 'wordsShort' : 'wordsLong' } : null;
  }
  match = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(text);
  if (match) {
    const month = monthNumber(match[2]);
    return month ? { date: overflowDate(Number(match[3]), month, Number(match[1])), format: SHORT_MONTHS.has(match[2].toLowerCase()) ? 'wordsShort' : 'wordsLong' } : null;
  }
  return null;
};

const partsFieldOrder = (parts: Intl.DateTimeFormatPart[]) => parts.filter((part) => ['year', 'month', 'day'].includes(part.type)).map((part) => part.type);

const stripBidi = (value: string) => value.replace(BIDI_CONTROLS, '');
const normalizeLocaleText = (value: string, locale: string) => stripBidi(value.normalize('NFC')).toLocaleLowerCase(locale);
const regexEscape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const localeLiteralPattern = (value: string) => {
  let result = '';
  let flexible = false;
  const flush = () => {
    if (flexible) result += '[\\s\\p{P}\\p{S}]*';
    flexible = false;
  };
  for (const character of normalizeLocaleText(value, 'en-US')) {
    if (/[\s\p{P}\p{S}]/u.test(character)) flexible = true;
    else { flush(); result += regexEscape(character); }
  }
  flush();
  return result;
};

const addMonthName = (names: Map<string, number>, value: string, month: number, locale: string) => {
  const normalized = normalizeLocaleText(value, locale);
  if (!normalized) return;
  names.set(normalized, month);
  const withoutTrailingPunctuation = normalized.replace(/[\p{P}\p{S}]+$/u, '');
  if (withoutTrailingPunctuation) names.set(withoutTrailingPunctuation, month);
};

const monthAlternation = (names: Map<string, number>, locale: string) => {
  const alternatives = [...names.keys()].sort((left, right) => right.length - left.length)
    .map(value => regexEscape(normalizeLocaleText(value, locale)));
  return alternatives.length ? `(?:${alternatives.join('|')})` : '(?!)';
};

const weekdayAlternation = (weekdays: Set<string> | null) => {
  const alternatives = [...(weekdays || [])].sort((left, right) => right.length - left.length).map(regexEscape);
  return alternatives.length ? `(?:${alternatives.join('|')})` : '(?!)';
};

const makeDatePattern = (locale: string, formatter: Intl.DateTimeFormat, monthNames: Map<string, number>, weekdays: Set<string> | null = null, format: string | null = null) => {
  const sample = utcCalendarDate(2024, 7, 17)!;
  const monthPart = formatter.formatToParts(sample).find((part) => part.type === 'month')?.value || '';
  const monthPattern = monthAlternation(monthNames, locale)
    + (/^[\p{N}]+$/u.test(monthPart) ? '|[0-9]{1,2}' : '');
  const weekdayPattern = weekdayAlternation(weekdays);
  const parts = formatter.formatToParts(sample);
  const lastDateField = parts.reduce((last, part, index) => ['year', 'day', 'month'].includes(part.type) ? index : last, -1);
  const pattern = parts.map((part, index) => {
    if (part.type === 'year') return '(?<year>[0-9]{1,4})';
    if (part.type === 'day') return '(?<day>[0-9]{1,2})';
    if (part.type === 'month') return `(?<month>${monthPattern})`;
    if (part.type === 'weekday') return `(?<weekday>${weekdayPattern})`;
    const literal = localeLiteralPattern(part.value);
    if (part.type === 'era') return `(?:${literal})?`;
    return index > lastDateField ? `(?:${literal})?` : literal;
  }).join('');
  return { regex: new RegExp(`^${pattern}$`, 'iu'), monthNames, format };
};

const makeNamedDatePattern = (locale: string, width: 'long' | 'short', monthNames: Map<string, number>, weekdays: Set<string> | null = null) => {
  const options: Intl.DateTimeFormatOptions = { calendar: 'gregory', year: 'numeric', month: width, day: 'numeric', timeZone: 'UTC' };
  if (weekdays) options.weekday = 'long';
  return makeDatePattern(locale, new Intl.DateTimeFormat(locale, options), monthNames, weekdays);
};

const makeDateStylePattern = (locale: string, style: 'long' | 'medium', monthNames: Map<string, number>) => {
  
  const options: Intl.DateTimeFormatOptions = { calendar: 'gregory', dateStyle: style, timeZone: 'UTC' };
  return makeDatePattern(locale, new Intl.DateTimeFormat(locale, options), monthNames, null, style === 'long' ? 'wordsLong' : 'wordsShort');
};

const literalRegex = (value: string) => [...stripBidi(value.normalize('NFC'))].map(character =>
  /\s/u.test(character) ? '\\s+' : regexEscape(character)
).join('');

const makeTimePattern = (locale: string, options: Intl.DateTimeFormatOptions, hour: number, format: string) => {
  const formatter = new Intl.DateTimeFormat(locale, { ...options, calendar: 'gregory', timeZone: 'UTC' });
  const parts = formatter.formatToParts(utcCalendarDate(2024, 1, 1, hour, 24, 56)!);
  const pieces = parts.map(part => {
    if (part.type === 'hour') return '(?<hour>[0-9]{1,2})';
    if (part.type === 'minute') return '(?<minute>[0-9]{2})';
    if (part.type === 'second') return '(?<second>[0-9]{2})';
    if (part.type === 'dayPeriod') return '(?<period>[\\p{L}\\p{M}\\p{P}\\p{S}\\p{Cf}]+(?:\\s+[\\p{L}\\p{M}\\p{P}\\p{S}\\p{Cf}]+)*)';
    return literalRegex(part.value);
  }).join('');
  const periodParts = parts.filter(part => part.type === 'dayPeriod').map(part => part.value);
  return { regex: new RegExp(`^${pieces}$`, 'iu'), format, hasPeriod: periodParts.length > 0 };
};

const localeDateData = (rawLocale: unknown) => {
  if (typeof rawLocale !== 'string' || !rawLocale.trim() || rawLocale.length > 128) return null;
  const key = rawLocale.trim();
  if (localeCache.has(key)) {
    const existing = localeCache.get(key)!;
    localeCache.delete(key);
    localeCache.set(key, existing);
    return existing;
  }
  let data: LocaleData | null;
  try {
    const base = new Intl.DateTimeFormat(key, { calendar: 'gregory', timeZone: 'UTC' });
    const resolved = base.resolvedOptions();
    const locale = resolved.locale;
    const numberSystem = resolved.numberingSystem;
    const digits = new Map<string, string>();
    const digitFormatter = new Intl.NumberFormat(locale, { useGrouping: false });
    for (let digit = 0; digit <= 9; digit += 1) digits.set(digitFormatter.format(digit), String(digit));
    const numericSample = utcCalendarDate(2024, 11, 23)!;
    
    const numericOptions: Intl.DateTimeFormatOptions = {
      calendar: 'gregory', year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC'
    };
    
    const shortNumericOptions: Intl.DateTimeFormatOptions = { ...numericOptions, year: '2-digit' };
    const numberOrder = partsFieldOrder(new Intl.DateTimeFormat(locale, numericOptions).formatToParts(numericSample));
    const shortNumberOrder = partsFieldOrder(new Intl.DateTimeFormat(locale, shortNumericOptions).formatToParts(numericSample));
    if (numberOrder.length !== 3 || new Set<string>(numberOrder).size !== 3
        || shortNumberOrder.length !== 3 || new Set<string>(shortNumberOrder).size !== 3) return null;
    const numericPatterns = {
      long: makeDatePattern(locale, new Intl.DateTimeFormat(locale, numericOptions), new Map<string, number>()),
      short: makeDatePattern(locale, new Intl.DateTimeFormat(locale, shortNumericOptions), new Map<string, number>())
    };
    numericPatterns.short.regex = new RegExp(
      numericPatterns.short.regex.source.replace('(?<year>[0-9]{1,4})', '(?<year>[0-9]{1,2})'), 'iu'
    );

    const monthNames: Record<string, Map<string, number>> = { long: new Map<string, number>(), short: new Map<string, number>() };
    for (const width of (['long', 'short'] as const)) {
      const standalone = new Intl.DateTimeFormat(locale, { calendar: 'gregory', month: width, timeZone: 'UTC' });
      const contextual = new Intl.DateTimeFormat(locale, {
        calendar: 'gregory', year: 'numeric', month: width, day: 'numeric', timeZone: 'UTC'
      });
      for (let month = 1; month <= 12; month += 1) {
        const date = utcCalendarDate(2024, month, 17)!;
        addMonthName(monthNames[width], standalone.formatToParts(date).find(part => part.type === 'month')?.value || '', month, locale);
        addMonthName(monthNames[width], contextual.formatToParts(date).find(part => part.type === 'month')?.value || '', month, locale);
      }
    }

    const weekdayFormatter = new Intl.DateTimeFormat(locale, { calendar: 'gregory', weekday: 'long', timeZone: 'UTC' });
    const contextualWeekdayFormatter = new Intl.DateTimeFormat(locale, {
      calendar: 'gregory', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'
    });
    const weekdays = new Set<string>();
    const weekdayStart = utcCalendarDate(2024, 1, 7)!;
    for (let offset = 0; offset < 7; offset += 1) {
      const date = new Date(weekdayStart.getTime() + offset * 86_400_000);
      weekdays.add(normalizeLocaleText(weekdayFormatter.format(date), locale));
      const contextualName = contextualWeekdayFormatter.formatToParts(date).find(part => part.type === 'weekday')?.value;
      if (contextualName) weekdays.add(normalizeLocaleText(contextualName, locale));
    }

    const words = {} as LocaleData['words'];
    for (const width of (['long', 'short'] as const)) {
      words[width] = {
        plain: makeNamedDatePattern(locale, width, monthNames[width]),
        weekday: makeNamedDatePattern(locale, width, monthNames[width], weekdays)
      };
    }
    const allMonthNames = new Map<string, number>([...monthNames.long, ...monthNames.short]);
    words.longStyle = makeDateStylePattern(locale, 'long', allMonthNames);
    words.mediumStyle = makeDateStylePattern(locale, 'medium', allMonthNames);
    
    const weekdayStyleOptions: Intl.DateTimeFormatOptions = {
      calendar: 'gregory', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'
    };
    words.weekdayStyle = makeDatePattern(locale,
      new Intl.DateTimeFormat(locale, weekdayStyleOptions), allMonthNames, weekdays, 'weekday');

    const dayPeriodFormatter = new Intl.DateTimeFormat(locale, {
      calendar: 'gregory', hour: 'numeric', minute: '2-digit', hourCycle: 'h12', timeZone: 'UTC'
    });
    const dayPeriods: Record<string, Set<string>> = { am: new Set<string>(), pm: new Set<string>() };
    const timeSeparators = new Set<string>([':']);
    const readLocaleTimeParts = (formatter: Intl.DateTimeFormat, hour: number, periodKey: string) => {
      const parts = formatter.formatToParts(utcCalendarDate(2024, 1, 1, hour, 30)!);
      const hourIndex = parts.findIndex((part) => part.type === 'hour');
      const minuteIndex = parts.findIndex((part) => part.type === 'minute');
      if (hourIndex >= 0 && minuteIndex > hourIndex) {
        timeSeparators.add(stripBidi(parts.slice(hourIndex + 1, minuteIndex).map((part) => part.value).join('')));
      }
      const periodIndex = parts.findIndex((part) => part.type === 'dayPeriod');
      if (periodIndex < 0) return;
      const period = parts[periodIndex].value;
      const before = parts[periodIndex - 1]?.type === 'literal' ? parts[periodIndex - 1].value : '';
      const after = parts[periodIndex + 1]?.type === 'literal' ? parts[periodIndex + 1].value : '';
      for (const value of [period, `${before}${period}${after}`, `${before}${period}`, `${period}${after}`]) {
        const normalized = normalizeDayPeriod(value, locale);
        if (normalized) dayPeriods[periodKey].add(normalized);
      }
    };
    readLocaleTimeParts(dayPeriodFormatter, 1, 'am');
    readLocaleTimeParts(dayPeriodFormatter, 13, 'pm');
    for (const hourCycle of (['h12', 'h23'] as const)) {
      
      const timeOptions: Intl.DateTimeFormatOptions = { calendar: 'gregory', hour: 'numeric', minute: '2-digit', hourCycle, timeZone: 'UTC' };
      const formatter = new Intl.DateTimeFormat(locale, timeOptions);
      readLocaleTimeParts(formatter, 20, 'pm');
    }

    const timePatterns: TimePattern[] = [];
    for (const hourCycle of (['h12', 'h23'] as const)) {
      for (const withSeconds of [false, true]) {
        
        const options: Intl.DateTimeFormatOptions = {
          calendar: 'gregory', hour: 'numeric', minute: '2-digit',
          ...(withSeconds ? { second: '2-digit' } : {}), hourCycle, timeZone: 'UTC'
        };
        const format = `${hourCycle === 'h12' ? 'twelveHour' : 'twentyFourHour'}${withSeconds ? 'Seconds' : ''}`;
        timePatterns.push(makeTimePattern(locale, options, 20, format));
        if (hourCycle === 'h12') {
          for (const hour of [1, 13]) {
            const period = new Intl.DateTimeFormat(locale, options).formatToParts(utcCalendarDate(2024, 1, 1, hour, 24, 56)!)
              .find(part => part.type === 'dayPeriod')?.value;
            if (period) {
              const normalized = normalizeDayPeriod(period, locale);
              dayPeriods[hour < 12 ? 'am' : 'pm'].add(normalized);
            }
          }
        }
      }
    }

    data = {
      locale,
      baseLocale: locale.split('-u-')[0],
      numberSystem,
      numberOrder,
      shortNumberOrder,
      numericPatterns,
      digits,
      monthNames,
      words,
      weekdays,
      dayPeriods,
      timePatterns,
      timeSeparators: [...timeSeparators].filter(Boolean)
    };
  } catch {
    data = null;
  }
  if (data) {
    localeCache.set(key, data);
    if (localeCache.size > LOCALE_CACHE_LIMIT) localeCache.delete(localeCache.keys().next().value!);
  }
  return data;
};

const normalizeLocaleDigits = (value: string, localeData: LocaleData) => {
  if (!localeData) return value;
  const parts = [...localeData.digits.entries()].filter(([digit]) => digit !== String(Number(digit)))
    .sort(([left], [right]) => right.length - left.length);
  let normalized = '';
  for (let index = 0; index < value.length;) {
    let matched = false;
    for (const [glyph, digit] of parts) {
      if (value.startsWith(glyph, index)) {
        normalized += digit;
        index += glyph.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    const point = value.codePointAt(index);
    const character = String.fromCodePoint(point!);
    normalized += character;
    index += character.length;
  }
  return normalized;
};

const normalizeDayPeriod = (value: string, locale: string) => normalizeLocaleText(stripBidi(value).trim(), locale)
  .replace(/[\s\p{P}\p{S}]/gu, '');

const parseTime = (value: string, localeData: LocaleData | null = null, referenceTime: number | null = null) => {
  const trimmed = localeData ? normalizeLocaleDigits(stripBidi(value), localeData).trim() : value.trim();
  let match;
  if (localeData) {
    for (const pattern of localeData.timePatterns) {
      match = pattern.regex.exec(trimmed);
      if (!match) continue;
      const { hour: hourText, minute: minuteText, second: secondText, period } = match.groups!;
      let hour = Number(hourText);
      const minute = Number(minuteText);
      const second = Number(secondText || '0');
      if (minute > 59 || second > 59) return null;
      const normalizedMarker = period ? normalizeDayPeriod(period, localeData.locale) : '';
      const isPm = normalizedMarker && (localeData.dayPeriods.pm.has(normalizedMarker) || normalizedMarker === 'pm');
      const isAm = normalizedMarker && (localeData.dayPeriods.am.has(normalizedMarker) || normalizedMarker === 'am');
      if (period && !isPm && !isAm) return null;
      if (isPm || isAm) {
        if (hour < 1 || hour > 12) return null;
        hour = (hour % 12) + (isPm ? 12 : 0);
      } else if (pattern.format.startsWith('twelveHour')) {
        // Some locales omit AM/PM. Only an existing formatted cell can supply that lost half-day.
        if (referenceTime === null || hour < 1 || hour > 12) continue;
        if (referenceTime < 0 || referenceTime > 23) return null;
        hour = (hour % 12) + (referenceTime >= 12 ? 12 : 0);
      } else if (hour > 23) return null;
      const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
      return { time, format: pattern.format };
    }
    const separators = [...new Set<string>(localeData.timeSeparators)].sort((left, right) => right.length - left.length)
      .map(separator => regexEscape(separator));
    const separatorPattern = [...new Set<string>([...separators, ':'])].join('|');
    const marker = '[\\p{L}\\p{M}\\p{P}]+(?:\\s+[\\p{L}\\p{M}\\p{P}]+)*';
    match = new RegExp(`^(?:(${marker})\\s*)?(\\d{1,2})(?:${separatorPattern})(\\d{2})(?::(\\d{2}))?(?:\\s*(${marker}))?$`, 'iu').exec(trimmed);
  } else {
    match = TIME_VALUE.exec(trimmed);
  }
  if (!match) return null;
  let hourText;
  let minuteText;
  let secondText;
  let meridiem;
  let hasSeconds;
  if (localeData) {
    const [, prefix, hour, minute, seconds, suffix] = match;
    if (prefix && suffix) return null;
    hourText = hour;
    minuteText = minute;
    secondText = seconds || '0';
    hasSeconds = seconds !== undefined;
    meridiem = prefix || suffix;
  } else {
    [, hourText, minuteText, secondText = '0', meridiem] = match;
    hasSeconds = match[3] !== undefined;
  }
  let hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  if (minute > 59 || second > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    const normalizedMarker = localeData ? normalizeDayPeriod(meridiem, localeData.locale) : meridiem.toLowerCase();
    const isPm = localeData
      ? localeData.dayPeriods.pm.has(normalizedMarker) || normalizedMarker === 'pm'
      : normalizedMarker === 'pm';
    const isAm = localeData
      ? localeData.dayPeriods.am.has(normalizedMarker) || normalizedMarker === 'am'
      : normalizedMarker === 'am';
    if (!isPm && !isAm) return null;
    hour = (hour % 12) + (isPm ? 12 : 0);
  } else if (hour > 23) return null;
  const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
  return { time, format: meridiem ? (hasSeconds ? 'twelveHourSeconds' : 'twelveHour')
    : (hasSeconds ? 'twentyFourHourSeconds' : 'twentyFourHour') };
};

const localizedNumericDate = (value: string, localeData: LocaleData) => {
  const normalized = normalizeLocaleDigits(stripBidi(value), localeData).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized);
  if (iso && parseCalendarDate(normalized)) return { date: normalized, format: 'numericDashed' };
  if (iso && !(localeData.numberOrder[0] === 'year' && localeData.numberOrder[1] === 'day')) return null;
  const numeric = /^\s*(\d{1,4})([\s./,·\u066b\u066c-]+)(\d{1,4})([\s./,·\u066b\u066c-]+)(\d{1,4})([.·。．]*)\s*$/u.exec(normalized);
  if (!numeric) return null;
  const numberMatches = [numeric[1], numeric[3], numeric[5]];
  if (numberMatches.some(part => part.length > 4)) return null;
  const fields: Record<string, string> = {};
  const longYearIndex = localeData.numberOrder.indexOf('year');
  const shortYearIndex = localeData.shortNumberOrder.indexOf('year');
  const fieldOrder = numberMatches[longYearIndex]?.length > 2
    ? localeData.numberOrder
    : numberMatches[shortYearIndex]?.length > 2
      ? localeData.shortNumberOrder
      : localeData.shortNumberOrder;
  numberMatches.forEach((part, index) => { fields[fieldOrder[index]] = part; });
  const monthText = fields.month;
  const dayText = fields.day;
  const yearText = fields.year;
  if (monthText.length > 2 || dayText.length > 2 || !monthText || !dayText || !yearText) return null;
  const shortYear = yearText.length === 2;
  const yearValue = Number(yearText);
  const year = shortYear ? (yearValue < 50 ? 2000 + yearValue : 1900 + yearValue) : yearValue;
  const date = overflowDate(year, Number(monthText), Number(dayText));
  if (!date) return null;
  const separatorText = `${numeric[2]}${numeric[4]}`.replace(/\s/g, '');
  const format = shortYear ? 'numericShort' : (separatorText.includes('-') ? 'numericDashed' : 'numericLong');
  return { date, format };
};

const getDateFromNamedMatch = (match: RegExpExecArray | null | undefined, pattern: DatePattern | null, format: string) => {
  if (!match?.groups || !pattern) return null;
  const monthName = match.groups.month;
  const month = pattern.monthNames.get(monthName)
    || pattern.monthNames.get(monthName.replace(/[\p{P}\p{S}]+$/u, ''))
    || (/^[0-9]{1,2}$/.test(monthName) ? Number(monthName) : null);
  if (!month) return null;
  const yearText = match.groups.year;
  const dayText = match.groups.day;
  const yearValue = Number(yearText);
  const year = yearText.length === 2 ? (yearValue < 50 ? 2000 + yearValue : 1900 + yearValue) : yearValue;
  const date = overflowDate(year, month, Number(dayText));
  return date ? { date, format } : null;
};

const parseLocaleNumericPattern = (value: string, pattern: DatePattern | null, format: string, localeData: LocaleData) => {
  if (!pattern) return null;
  const normalized = normalizeLocaleText(normalizeLocaleDigits(stripBidi(value), localeData), localeData.locale).trim();
  const match = pattern.regex.exec(normalized);
  return getDateFromNamedMatch(match, pattern, format);
};

const parseLocalizedWords = (value: string, localeData: LocaleData) => {
  const normalized = normalizeLocaleText(normalizeLocaleDigits(stripBidi(value), localeData), localeData.locale).trim();
  for (const [pattern, format] of [
    [localeData.words.weekdayStyle, 'weekday'],
    [localeData.words.longStyle, 'wordsLong'],
    [localeData.words.mediumStyle, 'wordsShort']
  ] as const) {
    const parsed = getDateFromNamedMatch(pattern?.regex.exec(normalized), pattern, format);
    if (parsed) return parsed;
  }
  for (const width of (['long', 'short'] as const)) {
    for (const hasWeekday of [true, false]) {
      const pattern = localeData.words[width][hasWeekday ? 'weekday' : 'plain'];
      const format = hasWeekday ? 'weekday' : (width === 'short' ? 'wordsShort' : 'wordsLong');
      const parsed = getDateFromNamedMatch(pattern?.regex.exec(normalized), pattern, format);
      if (parsed) return parsed;
    }
  }
  return null;
};

const parseLocaleDateFields = (value: string, localeData: LocaleData) => {
  if (localeData.baseLocale === 'en-US' && localeData.numberSystem === 'latn') {
    const legacy = parseDateFields(value);
    if (legacy) return legacy;
  }
  const shortNumeric = parseLocaleNumericPattern(value, localeData.numericPatterns.short, 'numericShort', localeData);
  if (shortNumeric) return shortNumeric;
  const longNumeric = parseLocaleNumericPattern(value, localeData.numericPatterns.long, 'numericLong', localeData);
  if (longNumeric) return longNumeric;
  return localizedNumericDate(value, localeData) || parseLocalizedWords(value, localeData);
};

const findLocalizedTimeSuffix = (text: string, localeData: LocaleData, referenceHour: number | null = null) => {
  const starts: number[] = [];
  const whitespace = /\s+/g;
  let match;
  while ((match = whitespace.exec(text))) starts.push(match.index + match[0].length);
  const candidates = starts.slice(-8);
  for (const start of candidates) {
    const timeText = text.slice(start).trim();
    const parsedTime = parseTime(timeText, localeData, referenceHour);
    if (parsedTime) return { dateText: text.slice(0, start).trim(), parsedTime };
  }
  return null;
};

/** Parse bounded human date input without changing canonical stored dates. */
export const parseTableDateInput = (input: unknown, { today, locale = 'en-US', referenceHour }: { today?: string; locale?: string; referenceHour?: number } = {}) => {
  if (typeof input !== 'string' || utf8Length(input) > MAX_TABLE_CELL_TEXT_BYTES) return null;
  if (/[\r\n\u2028\u2029]/.test(input)) return null;
  const text = input.trim().replace(/\s+/g, ' ');
  if (!text || text.startsWith('=')) return null;

  let dateText = text;
  let time = null;
  let timeFormat = null;
  const localeData = localeDateData(typeof locale === 'string' && locale.trim() ? locale : 'en-US');
  let suffix = PAREN_SUFFIX.exec(text);
  if (suffix) {
    const timeText = suffix[2];
    const parsedTime = parseTime(timeText, localeData, referenceHour ?? null);
    if (!parsedTime) return null;
    dateText = suffix[1].trim();
    time = parsedTime.time;
    timeFormat = parsedTime.format;
  } else if (localeData) {
    const localizedSuffix = findLocalizedTimeSuffix(text, localeData, referenceHour ?? null);
    if (localizedSuffix) {
      dateText = localizedSuffix.dateText;
      time = localizedSuffix.parsedTime.time;
      timeFormat = localizedSuffix.parsedTime.format;
    } else {
      const onlyTime = PAREN_TIME.exec(text);
      if (onlyTime) {
        const parsedTime = parseTime(onlyTime[1], localeData, referenceHour ?? null);
        const currentDate = parseCalendarDate(today) ? today : null;
        if (!parsedTime || !currentDate) return null;
        return {
          value: `${currentDate}T${parsedTime.time}`,
          format: { dateFormat: 'wordsShort', timeFormat: parsedTime.format }
        };
      }
    }
  } else {
    suffix = PLAIN_SUFFIX.exec(text);
    if (suffix) {
      const parsedTime = parseTime(suffix[2]);
      if (!parsedTime) return null;
      dateText = suffix[1].trim();
      time = parsedTime.time;
      timeFormat = parsedTime.format;
    } else {
      const onlyTime = PAREN_TIME.exec(text);
      if (onlyTime) {
        const parsedTime = parseTime(onlyTime[1]);
        const currentDate = parseCalendarDate(today) ? today : null;
        if (!parsedTime || !currentDate) return null;
        return {
          value: `${currentDate}T${parsedTime.time}`,
          format: { dateFormat: 'wordsShort', timeFormat: parsedTime.format }
        };
      }
    }
  }

  let weekday = false;
  const weekdayPrefix = !localeData && WEEKDAY_PREFIX.exec(dateText);
  if (weekdayPrefix) {
    weekday = true;
    dateText = weekdayPrefix[1];
  }
  const parsedDate = localeData ? parseLocaleDateFields(dateText, localeData) : parseDateFields(dateText);
  if (!parsedDate?.date) return null;
  const dateFormat = weekday || parsedDate.format === 'weekday' ? 'weekday' : parsedDate.format;
  return {
    value: time ? `${parsedDate.date}T${time}` : parsedDate.date,
    format: { dateFormat, timeFormat: timeFormat || 'none' }
  };
};
