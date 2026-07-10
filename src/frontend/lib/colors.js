// Shared color helpers for board items.

// Default ink color used by notes/drawings, and its dark-mode counterpart.
export const DEFAULT_INK_COLOR = '#334155';
export const DEFAULT_INK_COLOR_DARK = '#d4d4d8';

// Default board node accent color (used whenever a board/card has no explicit color set).
export const DEFAULT_BOARD_COLOR = '#dc9393';

// Strokes/text stored with the default ink color should flip with the theme
// instead of staying hardcoded to whichever mode they were drawn in.
export const getAdaptiveColor = (color, theme) => {
  if (color === DEFAULT_INK_COLOR || !color) return theme === 'dark' ? DEFAULT_INK_COLOR_DARK : DEFAULT_INK_COLOR;
  return color;
};
