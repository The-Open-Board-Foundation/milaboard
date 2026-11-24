import { LABEL_SENTIMENT_WORDS } from './labelSentimentWords';

const LABEL_PALETTE = Object.freeze([
  ['WHITE', '#ffffff'],
  ['GREY', '#bbbec3'],
  ['CYAN', '#62dbc8'],
  ['GREEN', '#7cd651'],
  ['BROWN', '#d58558'],
  ['YELLOW', '#ffd14d'],
  ['ORANGE', '#ff8d48'],
  ['RED', '#ff5757'],
  ['PINK', '#ff6ed4'],
  ['PURPLE', '#ad6fff'],
  ['DEEP_BLUE', '#5882f8'],
  ['BLUE', '#4ebafd']
]);

const BOARD_TITLE_COLOR_NAMES = Object.freeze([
  'GREY', 'CYAN', 'GREEN', 'BROWN', 'YELLOW', 'ORANGE', 'RED', 'PINK', 'PURPLE', 'DEEP_BLUE', 'BLUE'
]);
const boardTitleColor = (name: unknown) => LABEL_PALETTE.find(([candidate]) => candidate === name)?.[1] || null;
const sentimentWords = new Map<string, { positive: Set<string>; negative: Set<string> }>(Object.entries(LABEL_SENTIMENT_WORDS).map(([locale, words]) => [locale, {
  positive: new Set<string>(words.positive),
  negative: new Set<string>(words.negative)
}]));

const normalizeName = (name: unknown) => String(name || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
  .normalize('NFC')
  .replace(/[_-]+/g, ' ')
  .replace(/[^\p{Letter}\p{Number}\s]/gu, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .split(' ')
  .filter(Boolean)
  .slice(0, 12);

const getLocaleWords = (locale: unknown) => {
  const normalizedLocale = String(locale || 'en').toLowerCase();
  return sentimentWords.get(normalizedLocale)
    || sentimentWords.get(normalizedLocale.split('-')[0])
    || sentimentWords.get('en')!;
};

const tokenVariants = (token: string) => {
  if (!/s$/u.test(token) || !/^\p{Script=Latin}+$/u.test(token)) return [token];
  if (token.endsWith('ies')) return [token, `${token.slice(0, -3)}y`];
  if (token.endsWith('es')) return [token, token.slice(0, -2), token.slice(0, -1)];
  return [token, token.slice(0, -1)];
};

const containsWord = (tokens: string[], words: Set<string>) => tokens.some((token: string) => tokenVariants(token).some(variant => words.has(variant)));

export const getKeywordSentiment = (name: unknown, locale = 'en') => {
  if (!name) return 'neutral';
  const tokens = normalizeName(name);
  const words = getLocaleWords(locale);
  const positive = containsWord(tokens, words.positive);
  const negative = containsWord(tokens, words.negative);
  if (positive && negative) return 'neutral';
  if (positive) return 'positive';
  if (negative) return 'negative';
  return 'neutral';
};

const randomHexColor = () => {
  const bytes = new Uint8Array(3);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256); });
  return `#${[...bytes].map(value => value.toString(16).padStart(2, '0')).join('')}`;
};

export const getDefaultLabelColor = (name: unknown, locale = 'en') => {
  const upperName = String(name || '').toUpperCase();
  const matchingPaletteColor = LABEL_PALETTE.find(([word]) => upperName.includes(word));
  if (matchingPaletteColor) return matchingPaletteColor[1];

  const sentiment = getKeywordSentiment(name, locale);
  if (sentiment === 'positive') return boardTitleColor('GREEN');
  if (sentiment === 'negative') return boardTitleColor('RED');
  return randomHexColor();
};

// Board conversion uses the native Board token order, which excludes WHITE.
// A null result means the caller must keep its current fallback color.
export const getBoardTitleColor = (title: unknown, locale = 'en') => {
  if (typeof title !== 'string' || !title.trim()) return null;
  const upperName = title.toUpperCase();
  for (const name of BOARD_TITLE_COLOR_NAMES) {
    if (upperName.includes(name)) return boardTitleColor(name);
  }
  const sentiment = getKeywordSentiment(title, locale);
  if (sentiment === 'positive') return boardTitleColor('GREEN');
  if (sentiment === 'negative') return boardTitleColor('RED');
  return null;
};

const LABEL_LOCALE_BY_LANGUAGE: Record<string, string> = Object.freeze({
  english: 'en',
  deutsch: 'de',
  français: 'fr',
  español: 'es'
});

export const resolveLabelLocale = (language: unknown) => {
  const normalized = String(language || '').toLowerCase();
  const mapped = LABEL_LOCALE_BY_LANGUAGE[normalized] || normalized;
  if (sentimentWords.has(mapped)) return mapped;
  const baseLanguage = mapped.split('-')[0];
  return sentimentWords.has(baseLanguage) ? baseLanguage : 'en';
};

export const BOARD_TITLE_COLOR_VALUES = Object.freeze([...new Set<string>(BOARD_TITLE_COLOR_NAMES
  .map(boardTitleColor).filter((color): color is string => Boolean(color)))]);
