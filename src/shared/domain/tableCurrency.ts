import currencyOptions from './currencyOptions.json';

export const TABLE_CURRENCY_OPTIONS = Object.freeze(currencyOptions.map(option => Object.freeze(option)));
const currencyValues = new Set<string>(TABLE_CURRENCY_OPTIONS.map(option => option.value));
const legacyCurrencyValues = new Map<string, string>(TABLE_CURRENCY_OPTIONS.map(option => [
  `${option.label} ${option.value}`,
  option.value
]));

/** Resolve a supported ISO currency code or a former combined menu label. */
export const normalizeTableCurrency = (value: unknown) => {
  if (typeof value !== 'string') return 'USD';
  if (currencyValues.has(value)) return value;
  return legacyCurrencyValues.get(value) || 'USD';
};
