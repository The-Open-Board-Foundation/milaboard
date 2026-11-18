const DIACRITIC_GROUPS = new Map([
  ['a', '[aÀÁÂÃÄ]'],
  ['e', '[eÈÉÊË]'],
  ['i', '[iÌÍÎÏ]'],
  ['o', '[oÒÓÔÕÖ]'],
  ['n', '[nÑ]'],
  ['u', '[uÙÚÛÜ]'],
  ['c', '[cÇ]'],
  ['y', '[yÝ\\u009fÿ]']
]);

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mapDiacritics = value => [...value].map(character => (
  DIACRITIC_GROUPS.get(character.toLowerCase()) || escapeRegExp(character)
)).join('');

/** Compile the shared local canvas matcher and text highlight query. */
export const compileCanvasSearchQuery = (query, mode = 'phrase', flags = 'i') => {
  if (typeof query !== 'string') return null;
  const trimmed = query.trim();
  if (!trimmed) return null;
  try {
    if (mode === 'word') {
      const words = trimmed.split(/ +/).filter(word => word.trim().length > 0);
      const pattern = words.length <= 1
        ? mapDiacritics(trimmed)
        : `(?:${words.map(mapDiacritics).join('|')})`;
      return new RegExp(pattern, flags);
    }

    const phrase = trimmed.replace(/ +/g, ' ');
    const mappedPattern = mapDiacritics(phrase);
    const words = mappedPattern.split(/ +/).filter(word => word.trim().length > 0);
    const pattern = words.length <= 1 ? mappedPattern : words.join(' ');
    return new RegExp(pattern, flags);
  } catch {
    return null;
  }
};

/** Return UTF-16 match ranges for a plain text string. */
export const findCanvasSearchRanges = (value, regex) => {
  if (typeof value !== 'string' || !(regex instanceof RegExp)) return [];
  const matcher = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
  const ranges = [];
  for (const match of value.matchAll(matcher)) {
    if (!match[0].length) continue;
    ranges.push({ from: match.index, to: match.index + match[0].length });
  }
  return ranges;
};
