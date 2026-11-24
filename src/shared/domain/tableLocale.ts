import localeOptions from './localeOptions.json';

export const TABLE_LOCALE_OPTIONS = Object.freeze(localeOptions.map(option => Object.freeze(option)));
const tableLocaleValues = new Set<string>(TABLE_LOCALE_OPTIONS.map(option => option.value));
export const isTableLocale = (value: unknown) => typeof value === 'string' && tableLocaleValues.has(value);

export const normalizeTableLocale = (value: unknown) => {
  if (typeof value !== 'string') return '';
  if (value === '') return '';
  const legacy: Record<string, string> = {
    'Use browser language en-US': '',
    'English (United States)': 'en-US',
    'Deutsch (Deutschland)': 'de-DE',
    'Français (France)': 'fr-FR',
    'Español (España)': 'es-ES'
  };
  if (Object.hasOwn(legacy, value)) return legacy[value];
  if (isTableLocale(value)) return value;
  try {
    const canonical = Intl.getCanonicalLocales(value)[0];
    return isTableLocale(canonical) ? canonical : '';
  } catch {
    return '';
  }
};

export const getBrowserLocale = () => {
  const canonicalize = (value: string | null) => {
    try { return Intl.getCanonicalLocales(value as string)[0] || null; }
    catch { return null; }
  };
  if (typeof navigator !== 'undefined' && navigator.language) {
    const browserLocale = canonicalize(navigator.language);
    if (browserLocale) return browserLocale;
  }
  let resolvedLocale = null;
  try { resolvedLocale = Intl.DateTimeFormat().resolvedOptions().locale; }
  catch { /* Use the stable fallback below. */ }
  return canonicalize(resolvedLocale) || 'en-US';
};

export const resolveTableLocale = (selection: unknown, browserLocale?: unknown) => {
  const selected = normalizeTableLocale(selection);
  if (selected) return selected;
  if (typeof selection === 'string' && selection) {
    try {
      const canonicalSelection = Intl.getCanonicalLocales(selection)[0];
      if (canonicalSelection) return canonicalSelection;
    } catch { /* Resolve the browser language below. */ }
  }
  const requestedBrowserLocale = browserLocale || getBrowserLocale();
  try {
    return Intl.getCanonicalLocales(requestedBrowserLocale as string)[0] || 'en-US';
  } catch {
    return 'en-US';
  }
};

