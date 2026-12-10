const CANONICAL_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const MAX_LOCALE_PARTS = 96;
interface LocaleNumberParts {
  decimal: string;
  group: string;
  minus: string;
  plus: string;
  digits: Map<string, string>;
  groupSizes: number[];
}
const localePartsCache = new Map<string, LocaleNumberParts>();

const localeNumberParts = (locale: string) => {
  const key = locale || 'en-US';
  if (localePartsCache.has(key)) {
    const cached = localePartsCache.get(key)!;
    localePartsCache.delete(key);
    localePartsCache.set(key, cached);
    return cached;
  }
  const formatter = new Intl.NumberFormat(key, { useGrouping: true, maximumFractionDigits: 1 });
  const parts = formatter.formatToParts(-1234567890123.5);
  const symbols = {
    decimal: parts.find(part => part.type === 'decimal')?.value || '.',
    group: parts.find(part => part.type === 'group')?.value || ',',
    minus: parts.find(part => part.type === 'minusSign')?.value || '-',
    plus: new Intl.NumberFormat(key, { signDisplay: 'always', useGrouping: false })
      .formatToParts(1).find(part => part.type === 'plusSign')?.value || '+',
    digits: new Map<string, string>(),
    groupSizes: [] as number[]
  };
  for (let digit = 0; digit <= 9; digit += 1) {
    const localized = new Intl.NumberFormat(key, { useGrouping: false }).format(digit);
    symbols.digits.set(localized, String(digit));
  }
  const sampleParts = formatter.formatToParts(1234567890123);
  const integerGroups = sampleParts.filter(part => part.type === 'integer').map(part => part.value);
  symbols.groupSizes = integerGroups.map(group => Array.from(group).length);
  localePartsCache.set(key, symbols);
  if (localePartsCache.size > MAX_LOCALE_PARTS) localePartsCache.delete(localePartsCache.keys().next().value!);
  return symbols;
};

const replaceLocaleDigits = (text: string, symbols: LocaleNumberParts) => {
  let output = '';
  for (const character of text) output += symbols.digits.get(character) ?? character;
  return output;
};

/** Parse one localized table number. Return null when the full input is invalid. */
const ungroupInteger = (integer: string, symbols: LocaleNumberParts) => {
  if (!integer.includes(symbols.group)) return integer;
  const groups = integer.split(symbols.group);
  const sizes = symbols.groupSizes;
  const primary = sizes.at(-1) || 3;
  const secondary = sizes.at(-2) || primary;
  if (groups.length < 2 || !/^\d+$/.test(groups[0]) || groups[0].length > secondary) return null;
  for (let index = 1; index < groups.length; index += 1) {
    const expected = index === groups.length - 1 ? primary : secondary;
    if (!/^\d+$/.test(groups[index]) || groups[index].length !== expected) return null;
  }
  return groups.join('');
};

const splitNumber = (text: string, symbols: LocaleNumberParts) => {
  const exponentIndex = text.search(/[eE]/);
  let mantissa = exponentIndex < 0 ? text : text.slice(0, exponentIndex);
  const exponent = exponentIndex < 0 ? '' : text.slice(exponentIndex);
  if (exponent && !/^e[+-]?\d+$/i.test(exponent)) return null;
  let sign = '';
  if (mantissa.startsWith('-') || mantissa.startsWith('+')) {
    sign = mantissa[0];
    mantissa = mantissa.slice(1);
  }
  if (mantissa.includes('+') || mantissa.includes('-')) return null;
  const decimalIndex = mantissa.indexOf(symbols.decimal);
  if (decimalIndex !== -1 && mantissa.indexOf(symbols.decimal, decimalIndex + symbols.decimal.length) !== -1) return null;
  const [integerRaw, fractionRaw = ''] = decimalIndex < 0
    ? [mantissa, '']
    : [mantissa.slice(0, decimalIndex), mantissa.slice(decimalIndex + symbols.decimal.length)];
  if (fractionRaw.includes(symbols.group)) return null;
  return { sign, integerRaw, fractionRaw, decimalIndex, exponent };
};

const normalizeNumberSigns = (input: string, symbols: ReturnType<typeof localeNumberParts>) => {
  let text = replaceLocaleDigits(input, symbols);
  if (symbols.minus !== '-') text = text.replaceAll(symbols.minus, '-');
  if (symbols.plus !== '+') text = text.replaceAll(symbols.plus, '+');
  return text;
};

const validNumberDigits = (integer: string, fraction: string) =>
  Boolean(integer || fraction) && (!integer || /^\d+$/.test(integer)) && (!fraction || /^\d+$/.test(fraction));

export const parseLocalizedTableNumber = (input: unknown, locale = 'en-US') => {
  if (typeof input !== 'string' || !input.trim()) return null;
  let symbols;
  try { symbols = localeNumberParts(locale); }
  catch { return null; }
  const parts = splitNumber(normalizeNumberSigns(input.trim(), symbols), symbols);
  if (!parts) return null;
  const { sign, integerRaw, fractionRaw, decimalIndex, exponent } = parts;
  const integer = ungroupInteger(integerRaw, symbols);
  if (integer === null) return null;
  if (!validNumberDigits(integer, fractionRaw)) return null;
  const canonical = `${sign}${integer || '0'}${decimalIndex < 0 ? '' : `.${fractionRaw}`}${exponent}`;
  if (!CANONICAL_NUMBER.test(canonical)) return null;
  const number = Number(canonical);
  return Number.isFinite(number) ? { number, canonical: String(number) } : null;
};

/** Convert canonical numeric text to an ungrouped localized editor draft without rounding. */
export const formatTableNumberInput = <T>(canonical: T, locale = 'en-US') => {
  if (typeof canonical !== 'string' || !CANONICAL_NUMBER.test(canonical.trim())) return canonical;
  let symbols;
  try { symbols = localeNumberParts(locale); }
  catch { return canonical; }
  let output = '';
  const digits = new Map<string, string>([...symbols.digits].map(([localized, ascii]) => [ascii, localized]));
  for (const character of canonical.trim()) {
    if (character === '.') output += symbols.decimal;
    else if (character === '-') output += symbols.minus;
    else if (character === '+') output += symbols.plus;
    else output += digits.get(character) ?? character;
  }
  return output;
};

export const isCanonicalTableNumber = (value: unknown) => typeof value === 'string' && CANONICAL_NUMBER.test(value.trim());
