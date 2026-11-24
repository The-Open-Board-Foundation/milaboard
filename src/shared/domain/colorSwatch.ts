import ntc from 'ntcjs';
import { validateNoteContent } from './noteContent';

export const COLOR_SWATCH_SPACES = Object.freeze(['HEX', 'RGB', 'HSL']);
export const COLOR_SWATCH_DEFAULT_WIDTH_GU = 17;
export const COLOR_SWATCH_MIN_WIDTH_GU = 4;
export const COLOR_SWATCH_MIN_HEIGHT_GU = 4;

type RGB = {r: number; g: number; b: number};
type SwatchInput = {space?: string; value?: string; r?: number; g?: number; b?: number; h?: number; s?: number; l?: number};

const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));
const roundChannel = (value: number) => Math.round(clamp(value, 0, 255));

const fromRgb = (r: number, g: number, b: number) => ({ r: roundChannel(r), g: roundChannel(g), b: roundChannel(b) });

const hslToRgb = (hue: number, saturation: number, lightness: number) => {
  const h = ((hue % 360) + 360) % 360 / 360;
  const s = clamp(saturation, 0, 100) / 100;
  const l = clamp(lightness, 0, 100) / 100;
  if (s === 0) {
    const value = l * 255;
    return fromRgb(value, value, value);
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    let value = t;
    if (value < 0) value += 1;
    if (value > 1) value -= 1;
    if (value < 1 / 6) return p + (q - p) * 6 * value;
    if (value < 1 / 2) return q;
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
    return p;
  };
  return fromRgb(channel(h + 1 / 3) * 255, channel(h) * 255, channel(h - 1 / 3) * 255);
};

const rgbToHsl = ({ r, g, b }: RGB) => {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const delta = maximum - minimum;
  let hue = 0;
  let saturation = 0;
  const lightness = (maximum + minimum) / 2;
  if (delta !== 0) {
    saturation = delta / (1 - Math.abs(2 * lightness - 1));
    if (maximum === red) hue = ((green - blue) / delta) % 6;
    else if (maximum === green) hue = (blue - red) / delta + 2;
    else hue = (red - green) / delta + 4;
    hue *= 60;
  }
  return {
    h: Math.round(((hue % 360) + 360) % 360),
    s: Math.round(saturation * 100),
    l: Math.round(lightness * 100)
  };
};

const toHex = ({ r, g, b }: RGB) => `#${[r, g, b].map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

const objectToRgb = (value: SwatchInput | null | undefined) => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !(typeof value.space === 'string' && COLOR_SWATCH_SPACES.includes(value.space))) return null;
  if (value.space === 'HEX') {
    if (typeof value.value !== 'string' || !/^#[\da-f]{6}$/i.test(value.value)) return null;
    const hex = value.value;
    const parsed = fromRgb(
      Number.parseInt(hex.slice(1, 3), 16),
      Number.parseInt(hex.slice(3, 5), 16),
      Number.parseInt(hex.slice(5, 7), 16)
    );
    if (value.r !== parsed.r || value.g !== parsed.g || value.b !== parsed.b) return null;
    return parsed;
  }
  if (value.space === 'RGB') {
    if (typeof value.r !== 'number' || typeof value.g !== 'number' || typeof value.b !== 'number') return null;
    if (![value.r, value.g, value.b].every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255)) return null;
    return { r: value.r, g: value.g, b: value.b };
  }
  if (typeof value.h !== 'number' || typeof value.s !== 'number' || typeof value.l !== 'number' || ![value.h, value.s, value.l].every(Number.isFinite)
      || value.h < 0 || value.h > 360 || value.s < 0 || value.s > 100 || value.l < 0 || value.l > 100) return null;
  return hslToRgb(value.h, value.s, value.l);
};

const inPreferredSpace = (rgb: RGB, preferredSpace = 'HEX') => {
  if (preferredSpace === 'RGB') return { space: 'RGB' as const, ...rgb };
  if (preferredSpace === 'HSL') return { space: 'HSL' as const, ...rgbToHsl(rgb) };
  return { space: 'HEX' as const, value: toHex(rgb), ...rgb };
};

// Names mirror the swatch presets accepted by the native color parser.
const presetColors: Record<string, string> = Object.freeze(Object.assign(Object.create(null), {
  GREY: '#bbbec3', CYAN: '#62dbc8', GREEN: '#7cd651', BROWN: '#d58558',
  YELLOW: '#ffd14d', ORANGE: '#ff8d48', RED: '#ff5757', PINK: '#ff6ed4',
  PURPLE: '#ad6fff', BLUE: '#4ebafd', DEEP_BLUE: '#5882f8',
  TRANSPARENT: '#000000'
}));

const parseTextRgb = (value: string) => {
  const match = value.match(/^(?:rgba?\(\s*(\d{1,3}(?:\.\d+)?)(?:\s*,\s*|\s+)(\d{1,3}(?:\.\d+)?)(?:\s*,\s*|\s+)(\d{1,3}(?:\.\d+)?)(?:\s*(?:,\s*|\/\s*)(?:1|0?\.\d+)\s*)?\)|(?!(?:rgba?\())(\d{1,3}(?:\.\d+)?)(?:\s*,\s*|\s+)(\d{1,3}(?:\.\d+)?)(?:\s*,\s*|\s+)(\d{1,3}(?:\.\d+)?))$/i);
  if (!match) return null;
  const channels = match.slice(1).filter(Boolean).slice(0, 3).map(Number);
  return channels.every((channel: number) => channel <= 255) ? fromRgb(...(channels as [number, number, number])) : null;
};

const parseTextHsl = (value: string) => {
  const match = value.match(/^(?:hsla?\(\s*(\d+(?:\.\d*)?)(?:\s*,\s*|\s+)(\d{1,3}(?:\.\d*)?)%(?:\s*,\s*|\s+)(\d{1,3}(?:\.\d*)?)%(?:\s*(?:,\s*|\/\s*)(?:1|0?\.\d+)\s*)?\)|(?!(?:hsla?\())(\d+(?:\.\d*)?)(?:\s*,\s*|\s+)(\d{1,3}(?:\.\d*)?)%(?:\s*,\s*|\s+)(\d{1,3}(?:\.\d*)?)%)$/i);
  if (!match) return null;
  const [hueText, saturationText, lightnessText] = match.slice(1).filter(Boolean);
  const saturation = Number(saturationText);
  const lightness = Number(lightnessText);
  if (saturation > 100 || lightness > 100) return null;
  const hsl = { h: Math.round(Number(hueText)) || 0, s: Math.round(saturation), l: Math.round(lightness) };
  return { rgb: hslToRgb(hsl.h, hsl.s, hsl.l), hsl };
};

/** Parse supported HEX, RGB, HSL, and named color text to the requested storage space. */
export function parseColorSwatchValue(input: unknown, preferredSpace?: string) {
  if (typeof input === 'object' && input !== null) {
    return normalizeColorSwatchColor(input as SwatchInput, preferredSpace || (input as SwatchInput).space);
  }
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (!text || text.length > 80) return null;
  let rgb;
  let inferredSpace = 'HEX';
  if (/^#?(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(text)) {
    const value = text.startsWith('#') ? text : `#${text}`;
    let digits = value.slice(1);
    if (digits.length === 4) digits = digits.slice(0, 3);
    if (digits.length === 8) digits = digits.slice(0, 6);
    if (digits.length === 3) digits = [...digits].map(character => character + character).join('');
    const expanded = `#${digits}`;
    rgb = fromRgb(
      Number.parseInt(expanded.slice(1, 3), 16),
      Number.parseInt(expanded.slice(3, 5), 16),
      Number.parseInt(expanded.slice(5, 7), 16)
    );
  } else {
    const parsedHsl = parseTextHsl(text);
    if (parsedHsl) {
      rgb = parsedHsl.rgb;
      inferredSpace = 'HSL';
    } else {
      rgb = parseTextRgb(text);
      if (rgb) inferredSpace = 'RGB';
    }
    if (!rgb) {
      const namedHex = presetColors[text];
      if (namedHex) rgb = objectToRgb({ space: 'HEX', value: namedHex,
        r: Number.parseInt(namedHex.slice(1, 3), 16),
        g: Number.parseInt(namedHex.slice(3, 5), 16),
        b: Number.parseInt(namedHex.slice(5, 7), 16) });
    }
  }
  if (!rgb) return null;
  const parsed = inferredSpace === 'HSL' ? parseTextHsl(text) : null;
  if (!preferredSpace && parsed) return { space: 'HSL' as const, ...parsed.hsl };
  return inPreferredSpace(rgb, preferredSpace || inferredSpace);
}

/** Return a canonical color object, or null when its fields are invalid. */
export const normalizeColorSwatchColor = (value: SwatchInput | null | undefined, preferredSpace = value?.space) => {
  if (value?.space === 'HSL'
      && typeof value.h === 'number' && typeof value.s === 'number' && typeof value.l === 'number'
      && [value.h, value.s, value.l].every(Number.isInteger)
      && value.h >= 0 && value.h <= 360 && value.s >= 0 && value.s <= 100
      && value.l >= 0 && value.l <= 100
      && (!preferredSpace || preferredSpace === 'HSL')) {
    return { space: 'HSL' as const, h: value.h, s: value.s, l: value.l };
  }
  const rgb = objectToRgb(value);
  return rgb ? inPreferredSpace(rgb, preferredSpace) : null;
};

/** Return the CSS hex value for a valid persisted color. */
export const getColorSwatchHex = (value: SwatchInput | null | undefined) => {
  const rgb = objectToRgb(value);
  return rgb ? toHex(rgb) : null;
};

export const getColorSwatchDisplayValue = (value: SwatchInput | null | undefined, displaySpace = value?.space) => {
  const color = normalizeColorSwatchColor(value, displaySpace);
  if (!color) return '';
  if (color.space === 'RGB') return `${color.r},${color.g},${color.b}`;
  if (color.space === 'HSL') return `${color.h},${color.s}%,${color.l}%`;
  return color.value;
};

/** Return the closest recognized color name. */
export const getColorSwatchName = (value: SwatchInput | null | undefined) => {
  const hex = getColorSwatchHex(value);
  if (!hex) return '';
  const rawName = ntc.name(hex)[1];
  const shortNames: Record<string, string> = {
    'Double Colonial White': 'Double Colonial',
    'Double Spanish White': 'Double Spanish',
    'International Klein Blue': 'International Klein',
    'Macaroni and Cheese': 'Macaroni & Cheese',
    "Purple Mountain's Majesty": 'Purple Mountain',
    'Quarter Spanish White': 'Quarter Spanish',
    'School bus Yellow': 'School Bus Yellow',
    'Beauty Bush': 'Beauty Blush'
  };
  return shortNames[rawName] || rawName;
};

/** Build a plain Tiptap caption from the recognized color name. */
export const createColorSwatchCaption = (value: SwatchInput | null | undefined) => {
  const name = getColorSwatchName(value);
  return {
    type: 'doc',
    content: [{ type: 'paragraph', ...(name ? { content: [{ type: 'text', text: name }] } : {}) }]
  };
};

/** Create native-shaped local data for one Color Swatch. */
export function createColorSwatchData(color: unknown, preferredColorDisplay: string) {
  const display = COLOR_SWATCH_SPACES.includes(preferredColorDisplay) ? preferredColorDisplay : 'HEX';
  const normalizedColor = parseColorSwatchValue(color, display);
  if (!normalizedColor) return null;
  return {
    width: COLOR_SWATCH_DEFAULT_WIDTH_GU,
    media: { width: 170, height: 120 },
    color: normalizedColor,
    caption: createColorSwatchCaption(normalizedColor),
    captionModified: false,
    showCaption: true,
    showColorValue: preferredColorDisplay !== 'Off'
  };
}

/** Check the bounded persisted color data shared by the card, editor, and server validator. */
export function isValidColorSwatchData(data: unknown) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const fields = data as Record<string, unknown>;
  if (!normalizeColorSwatchColor(fields.color as SwatchInput)) return false;
  if (typeof fields.showCaption !== 'boolean' || typeof fields.showColorValue !== 'boolean') return false;
  if (typeof fields.width !== 'number' || !Number.isFinite(fields.width) || fields.width < COLOR_SWATCH_MIN_WIDTH_GU) return false;
  if (!fields.media || typeof fields.media !== 'object' || Array.isArray(fields.media)) return false;
  const media = fields.media as Record<string, unknown>;
  if (typeof media.width !== 'number' || typeof media.height !== 'number'
      || !Number.isFinite(media.width) || media.width <= 0
      || !Number.isFinite(media.height) || media.height <= 0) return false;
  if (fields.captionModified !== undefined && typeof fields.captionModified !== 'boolean') return false;
  const caption = fields.caption;
  if (validateNoteContent(caption)) return false;
  return true;
}
