// Shared color helpers for board items.

// Default ink color used by notes/drawings, and its dark-mode counterpart.
export const DEFAULT_INK_COLOR = '#334155';
export const DEFAULT_INK_COLOR_DARK = '#d4d4d8';

// Drawings keep the existing default marker in storage, with native display colors.
export const getDrawingColor = (color: any, theme: any) => {
  if (color === DEFAULT_INK_COLOR || !color) return theme === 'dark' ? '#f2f2f2' : '#323b4a';
  return color;
};

// The drawing toolbar uses a fixed dark chip for the default color in both themes.
export const getDrawingToolbarColor = (color: any) => getDrawingColor(color, 'light');

// Strokes/text stored with the default ink color should flip with the theme
// instead of staying hardcoded to whichever mode they were drawn in.
export const getAdaptiveColor = (color: any, theme: any) => {
  if (color === DEFAULT_INK_COLOR || !color) return theme === 'dark' ? DEFAULT_INK_COLOR_DARK : DEFAULT_INK_COLOR;
  return color;
};

// Hex values for places that need a literal color (canvas math, color inputs). Keep in sync with the base colors in styles.css.
export const DEFAULT_BOARD_BACKGROUND = { light: '#e8e8e8', dark: '#292929' };
export const DEFAULT_COLOR_SWATCH_HEX = '#6592c5';
export const FALLBACK_PICKER_HEX = '#000000';
