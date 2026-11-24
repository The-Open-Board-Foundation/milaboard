import { DEFAULT_COLOR_PALETTES } from './boardDefaultColorPalettes';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export const isValidBoardColorPalette = (value: unknown): value is string[] => Array.isArray(value)
  && value.length === 7
  && value.every(color => typeof color === 'string' && HEX_COLOR.test(color));

export const parseBoardColorPalette = (value: unknown) => {
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value);
    return isValidBoardColorPalette(parsed) ? [...parsed] : null;
  } catch {
    return null;
  }
};

const timestamp = (value: unknown) => {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return NaN;
  const sqlite = value.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(\.\d{1,3})?$/);
  return Date.parse(sqlite ? `${sqlite[1]}T${sqlite[2]}${sqlite[3] || ''}Z` : value);
};

export const getDefaultBoardColorPalette = (createdAt: unknown) => {
  const time = timestamp(createdAt);
  return Number.isSafeInteger(time) && time >= 0
    ? [...DEFAULT_COLOR_PALETTES[time % DEFAULT_COLOR_PALETTES.length]]
    : [...DEFAULT_COLOR_PALETTES[0]];
};

export const chooseRandomBoardColorPalette = () => {
  const paletteIndex = Math.floor(Math.random() * DEFAULT_COLOR_PALETTES.length);
  return [...DEFAULT_COLOR_PALETTES[paletteIndex]];
};

export const serializeBoardColorPalette = (palette: unknown) => {
  if (!isValidBoardColorPalette(palette)) throw new TypeError('Board color palette is invalid.');
  return JSON.stringify(palette);
};

export const getEffectiveBoardColorPalette = (paletteJson: unknown, createdAt: unknown) =>
  parseBoardColorPalette(paletteJson) || getDefaultBoardColorPalette(createdAt);

export const getRandomStoredBoardColorPalette = () =>
  serializeBoardColorPalette(chooseRandomBoardColorPalette());
