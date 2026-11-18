import localeOptions from './localeOptions.json';

export const TABLE_LOCALE_OPTIONS = Object.freeze(localeOptions.map(option => Object.freeze(option)));
const tableLocaleValues = new Set<any>(TABLE_LOCALE_OPTIONS.map(option => option.value));
export const isTableLocale = (value: any) => typeof value === 'string' && tableLocaleValues.has(value);

export const normalizeTableLocale = (value: any) => {
  if (typeof value !== 'string') return '';
  if (value === '') return '';
  const legacy: Record<string, any> = {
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
  const canonicalize = (value: any) => {
    try { return Intl.getCanonicalLocales(value)[0] || null; }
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

export const resolveTableLocale = (selection: any, browserLocale?: any) => {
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
    return Intl.getCanonicalLocales(requestedBrowserLocale)[0] || 'en-US';
  } catch {
    return 'en-US';
  }
};

