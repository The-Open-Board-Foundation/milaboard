export const ITEM_ACCENT_PRESETS = Object.freeze([
  Object.freeze({ name: 'Gray', value: '#bbbec3' }),
  Object.freeze({ name: 'Cyan', value: '#62dbc8' }),
  Object.freeze({ name: 'Green', value: '#7cd651' }),
  Object.freeze({ name: 'Brown', value: '#d58558' }),
  Object.freeze({ name: 'Yellow', value: '#ffd14d' }),
  Object.freeze({ name: 'Orange', value: '#ff8d48' }),
  Object.freeze({ name: 'Red', value: '#ff5757' }),
  Object.freeze({ name: 'Pink', value: '#ff6ed4' }),
  Object.freeze({ name: 'Purple', value: '#ad6fff' }),
  Object.freeze({ name: 'Blue', value: '#4ebafd' }),
  Object.freeze({ name: 'Deep blue', value: '#5882f8' })
]);

export const ITEM_ACCENT_COLORS = Object.freeze(Object.fromEntries(
  ITEM_ACCENT_PRESETS.map(({ name, value }) => [name, value])
));

const ITEM_ACCENT_COLOR_PATTERN = /^#[\da-f]{6}$/i;
const NOTE_BACKGROUND_COLOR_VALUES = new Set<unknown>(['transparent']);

export const areItemColorsEqual = (left: unknown, right: unknown) => (
  typeof left === 'string' && typeof right === 'string'
    ? left.toLowerCase() === right.toLowerCase()
    : (left ?? null) === (right ?? null)
);

export const isItemAccentColor = (value: unknown): value is string => (
  typeof value === 'string' && ITEM_ACCENT_COLOR_PATTERN.test(value)
);

/** Return a safe CSS hex color, or null when the value is not valid. */
export const getItemAccentColor = (value: unknown) => (
  isItemAccentColor(value) ? value : null
);

export const isNoteBackgroundColor = (value: unknown): value is string | null => (
  value === null || NOTE_BACKGROUND_COLOR_VALUES.has(value) || isItemAccentColor(value)
);

/** Return a safe note background value, or null when it is not valid. */
export const getNoteBackgroundColor = (value: unknown) => (
  isNoteBackgroundColor(value) ? value : null
);

export const isColumnBackgroundColor = (value: unknown): value is string | null => (
  value === null || isItemAccentColor(value)
);

/** Return a safe column background value, or null when it is not valid. */
export const getColumnBackgroundColor = (value: unknown) => (
  isColumnBackgroundColor(value) ? value : null
);

/**
 * Select foreground text by sRGB relative luminance. The 0.29 cutoff matches
 * the note-card palette, including the gray boundary swatches.
 */
export const getNoteForegroundColor = (value: unknown) => {
  if (!isItemAccentColor(value)) return null;
  const channels = [1, 3, 5].map(index => Number.parseInt(value.slice(index, index + 2), 16) / 255);
  const linear = channels.map(channel => (
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  ));
  const luminance = (0.2126 * linear[0]) + (0.7152 * linear[1]) + (0.0722 * linear[2]);
  return luminance <= 0.29 ? '#ffffff' : '#323b4a';
};

export const isLightItemForeground = (value: unknown) => value === '#ffffff';
