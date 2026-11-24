import chroma from 'chroma-js';
import { getBoardTitleColor, resolveLabelLocale } from './labelColor';
import { ITEM_TYPES, canBeColumnCard } from './itemTypes';
import { getDefaultBoardColorPalette, isValidBoardColorPalette } from './boardDefaultColorPalette';

const COLOR_INDEX_MAX = 100;
const MAX_COLOR_LIGHTNESS = 0.8;
const MIN_BG_COLOR_LIGHTNESS = 0.35;
const MAX_PALETTE_SIZE = 18;
type ColorPair = {primary: string, secondary: string};

const isHexColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const LOCAL_CARD_TYPES = new Set<string>(Object.values(ITEM_TYPES).filter((type): boolean =>
  type !== ITEM_TYPES.ARROW && type !== ITEM_TYPES.COLUMN && type !== ITEM_TYPES.BOARD && type !== ITEM_TYPES.SHORTCUT));

const lightness = (color: string) => chroma(color).get('hsl.l');
const saturation = (color: string) => chroma(color).get('hsl.s');
const isColorAccessible = (a: string, b: string) => chroma.contrast(a, b) > 4.5;
const similarity = (primary: string, secondary: string, pairs: ColorPair[]) => {
  let score = 100;
  pairs.forEach((pair: ColorPair) => {
    score = Math.min(score, chroma.deltaE(pair.primary, primary) + chroma.deltaE(pair.secondary, secondary));
  });
  return score;
};
const isSimilar = (primary: string, secondary: string, pairs: ColorPair[]) => similarity(primary, secondary, pairs) < 30;
const pairUp = (base: string, suggestions: string[], pairs: ColorPair[]) => {
  for (const color of suggestions) {
    if (!isColorAccessible(color, base)) continue;
    const primary = lightness(color) > lightness(base) ? color : base;
    const secondary = lightness(color) > lightness(base) ? base : color;
    if (lightness(primary) < MIN_BG_COLOR_LIGHTNESS || isSimilar(primary, secondary, pairs)) continue;
    return { primary, secondary };
  }
};

export function generateDualColorList(suggestions: string[]) {
  if (!Array.isArray(suggestions) || suggestions.length === 0) return [];
  const colors = suggestions.map((color: string) => lightness(color) > MAX_COLOR_LIGHTNESS
    ? chroma(color).set('hsl.l', MAX_COLOR_LIGHTNESS).hex() : color);
  const luminances = colors.map((color: string) => chroma(color).luminance());
  const highestLuminance = Math.max(...luminances);
  const lightest = Math.max(...colors.map(lightness));
  const highestSaturation = Math.max(...colors.map(saturation));
  const isSaturatedPalette = highestLuminance < 0.3 && highestSaturation > 0.5;
  const pairs: ColorPair[] = [];
  colors.forEach((color: string) => { const pair = pairUp(color, colors, pairs); if (pair) pairs.push(pair); });
  const adjustmentsA: string[] = [], adjustmentsB: string[] = [], adjustmentsC: string[] = [];
  colors.forEach((color: string) => {
    const newSaturation = highestSaturation - saturation(color) < 0.3 || isSaturatedPalette ? highestSaturation : 0.5;
    const saturated = chroma(color).set('hsl.s', newSaturation);
    adjustmentsA.push(chroma(saturated).set('hsl.l', Math.min(lightest, MAX_COLOR_LIGHTNESS)).hex(), chroma(saturated).set('hsl.l', 0.3).hex());
    adjustmentsB.push(chroma(saturated).set('hsl.l', 0.8).hex(), chroma(saturated).set('hsl.l', 0.25).hex());
    adjustmentsC.push(chroma(saturated).set('hsl.l', 0.15).hex());
  });
  colors.forEach((color: string) => {
    const pair = pairUp(color, adjustmentsA, pairs) || pairUp(color, adjustmentsB, pairs) || pairUp(color, adjustmentsC, pairs);
    if (pair) { pairs.push(pair); return; }
    const currentSaturation = saturation(color);
    const lowerSaturation = currentSaturation > 0.5 ? currentSaturation + 0.1 : Math.min(highestSaturation, 0.5);
    const newSaturation = isSaturatedPalette ? highestSaturation : lowerSaturation;
    let primary = chroma(color).set('hsl.l', 0.75).set('hsl.s', newSaturation).hex();
    let secondary = chroma(color).set('hsl.l', 0.2).set('hsl.s', newSaturation).hex();
    let count = 0;
    // The native expression passes an array to `||`, so the accessibility
    // fallback is unreachable when the array is present.
    while (isSimilar(primary, secondary, pairs) && count < 2) {
      const nextSaturation = saturation(primary) - 0.1;
      primary = chroma(primary).set('hsl.s', nextSaturation).hex();
      secondary = chroma(secondary).set('hsl.s', nextSaturation).hex();
      count += 1;
    }
    if (similarity(primary, secondary, pairs) > 20) pairs.push({ primary, secondary });
  });
  let index = 0;
  const remaining = [...adjustmentsA, ...adjustmentsB, ...adjustmentsC];
  while (pairs.length < 7 && index < remaining.length && index <= 100) {
    const color = remaining[index];
    const pair = pairUp(color, remaining, pairs);
    if (pair && !isSimilar(pair.primary, pair.secondary, pairs)) {
      remaining.splice(index, 1);
      pairs.push(pair);
    } else index += 1;
  }
  return pairs;
}

const dedupePairs = (pairs: ColorPair[]) => pairs.filter((pair: ColorPair, index: number) => pairs.findIndex((other: ColorPair) => other.primary === pair.primary && other.secondary === pair.secondary) === index);
export const combineDualColorAndSuggestionLists = (suggested: string[], dualColors: ColorPair[]) => {
  const rotated = [...suggested.slice(4), ...suggested.slice(0, 4)];
  const combined: (string | ColorPair)[] = [];
  const length = Math.min(suggested.length, dualColors.length);
  for (let index = 0; index < length; index += 1) combined.push(dualColors[index], rotated[index]);
  combined.push(...rotated.slice(length), ...dualColors.slice(length));
  return combined;
};

type AutoColorItem = {
  type?: string;
  id?: string;
  data?: {color?: unknown, backgroundColor?: unknown, secondaryColor?: unknown, cards?: AutoColorItem[]};
};


const visibleDualColors = (items: AutoColorItem[]) => {
  const pairs: ColorPair[] = [];
  const visit = (item: AutoColorItem) => {
    const data = item?.data || {};
    const primary = item?.type === 'board' || item?.type === 'shortcut' ? data.color : data.backgroundColor;
    if ((item?.type === 'board' || item?.type === 'shortcut'
        || (LOCAL_CARD_TYPES.has(item?.type ?? '') && canBeColumnCard(item)))
        && isHexColor(primary) && isHexColor(data.secondaryColor)) {
      pairs.push({ primary, secondary: data.secondaryColor });
    }
    if (Array.isArray(data.cards)) data.cards.forEach(visit);
  };
  items.forEach(visit);
  return dedupePairs(pairs);
};

/**
 * Select a Board color from the no-image fallback palettes.
*/
export function selectBoardAutoColor({ title = '', locale = 'en', createdAt, palette, items = [], advance = true }: {title?: string, locale?: string, createdAt?: string | number, palette?: string[], items?: AutoColorItem[], advance?: boolean} = {}): {color: string, secondaryColor?: string, autoColorIndex: number} {
  const colorIndex = String(createdAt ?? title).split('').reduce((index, character) =>
    (index * 31 + character.charCodeAt(0)) % COLOR_INDEX_MAX, 0);
  const named = getBoardTitleColor(title || null, resolveLabelLocale(locale));
  if (named) return { color: named, autoColorIndex: colorIndex };
  const selectedIndex = (colorIndex + (advance ? 1 : 0)) % COLOR_INDEX_MAX;
  const suggested = isValidBoardColorPalette(palette) ? palette : getDefaultBoardColorPalette(createdAt);
  const generated = generateDualColorList(suggested);
  const dual = dedupePairs([...generated, ...visibleDualColors(items)]).slice(-MAX_PALETTE_SIZE);
  const selection = combineDualColorAndSuggestionLists(suggested, dual);
  const selected = selection[selectedIndex % selection.length];
  return typeof selected === 'string'
    ? { color: selected, autoColorIndex: selectedIndex }
    : { color: selected.primary, secondaryColor: selected.secondary, autoColorIndex: selectedIndex };
}

export function selectBoardAutoIcon(title = ''): string {
  const normalized = title.trim().toLowerCase();
  if (!normalized) return 'pen';
  if (/\b(game|games|gaming|play|rpg|quest|level|minecraft|steam)\b/.test(normalized)) return 'gamepad';
  if (/\b(folder|files|archive|docs|documents|assets|resources|storage|media)\b/.test(normalized)) return 'folder';
  if (/\b(board|plan|planning|project|roadmap|sprint|brief|mood|moodboard|design|testing|test|tasks|workflow)\b/.test(normalized)) return 'layout';
  return 'pen';
}
