import { LABEL_SENTIMENT_WORDS } from './labelSentimentWords.js';

const LABEL_PALETTE = [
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
  ['BLUE', '#4ebafd'],
  ['DEEP_BLUE', '#5882f8']
];

const sentimentWords = new Map(Object.entries(LABEL_SENTIMENT_WORDS).map(([locale, words]) => [locale, {
  positive: new Set(words.positive),
  negative: new Set(words.negative)
}]));

const normalizeName = name => String(name || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .replace(/[_-]+/g, ' ')
  .replace(/[^\p{Letter}\p{Number}\s]/gu, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .split(' ')
  .filter(Boolean)
  .slice(0, 12);

const getLocaleWords = locale => {
  const normalizedLocale = String(locale || 'en').toLowerCase();
  return sentimentWords.get(normalizedLocale)
    || sentimentWords.get(normalizedLocale.split('-')[0])
    || sentimentWords.get('en');
};

const tokenVariants = token => {
  if (!/s$/u.test(token) || !/^\p{Script=Latin}+$/u.test(token)) return [token];
  if (token.endsWith('ies')) return [token, `${token.slice(0, -3)}y`];
  if (token.endsWith('es')) return [token, token.slice(0, -2), token.slice(0, -1)];
  return [token, token.slice(0, -1)];
};

const containsWord = (tokens, words) => tokens.some(token => tokenVariants(token).some(variant => words.has(variant)));

export const getKeywordSentiment = (name, locale = 'en') => {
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

export const getDefaultLabelColor = (name, locale = 'en') => {
  const upperName = String(name || '').toUpperCase();
  const matchingPaletteColor = LABEL_PALETTE.find(([word]) => upperName.includes(word));
  if (matchingPaletteColor) return matchingPaletteColor[1];

  const sentiment = getKeywordSentiment(name, locale);
  if (sentiment === 'positive') return '#7cd651';
  if (sentiment === 'negative') return '#ff5757';
  return randomHexColor();
};
