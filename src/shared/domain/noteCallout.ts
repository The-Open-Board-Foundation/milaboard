import calloutEmojiSequences from './calloutEmojiSequences.json' with { type: 'json' };

export const DEFAULT_CALLOUT_ICON = '⚠️';

const NAMED_ICONS: Record<string, string> = Object.freeze({
  info: 'ℹ', note: 'ℹ', important: '❗', tip: '💡', idea: '💡',
  question: '❓', success: '✅', warning: DEFAULT_CALLOUT_ICON, error: '❌'
});
const EMOJI_SEQUENCE = '\\p{Emoji}(?:\\p{Emoji_Modifier}|\uFE0F|\u200D\\p{Emoji})*';
const ICON_PATTERN = new RegExp(`^(?:${EMOJI_SEQUENCE})$`, 'u');
const CALLOUT_EMOJI_SEQUENCE_SET = new Set<string>(calloutEmojiSequences);

export const CALLOUT_INPUT_PATTERN = new RegExp(`^!(${Object.keys(NAMED_ICONS).join('|')}|(?:${EMOJI_SEQUENCE})?)\\s`, 'iu');
export const isValidCalloutIcon = (value: unknown): value is string => typeof value === 'string' && value.length <= 64 && (
  ICON_PATTERN.exec(value)?.[0] === value || CALLOUT_EMOJI_SEQUENCE_SET.has(value)
);
export const getCalloutIcon = (value: unknown) => isValidCalloutIcon(value) ? value : DEFAULT_CALLOUT_ICON;
export const getCalloutInputIcon = (value: string) => value ? NAMED_ICONS[value.toLowerCase()] || getCalloutIcon(value) : DEFAULT_CALLOUT_ICON;
