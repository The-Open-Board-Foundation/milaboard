import { getNoteContent, getNoteText, isPlainTextNoteWithinLimits, validateNoteContent } from './noteContent';

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

export const hasLinkCaption = (data: unknown) => isObject(data) && Object.hasOwn(data, 'caption');

/** Return the saved caption doc, or a bounded doc made from legacy description text. */
export const getLinkCaptionContent = (data: unknown) => {
  if (!isObject(data)) return null;
  if (hasLinkCaption(data)) {
    if (typeof data.caption === 'string') {
      return isPlainTextNoteWithinLimits(data.caption) ? getNoteContent({ text: data.caption }) : null;
    }
    return validateNoteContent(data.caption) ? null : data.caption;
  }
  if (typeof data.description !== 'string' || !isPlainTextNoteWithinLimits(data.description)) return null;
  return getNoteContent({ text: data.description });
};

export const getLinkCaptionText = (data: unknown) => {
  const content = getLinkCaptionContent(data);
  return content ? getNoteText({ content }) : '';
};

export const getVisibleLinkCaptionContent = (data: unknown) => (
  isObject(data) && data.showCaption === false ? null : getLinkCaptionContent(data)
);


export const MAX_MAP_LOCATION_LENGTH = 200;

export const isValidMapLocation = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_MAP_LOCATION_LENGTH
    && Array.from(value).every(character => {
      const code = character.codePointAt(0) || 0;
      return code >= 32 && code !== 127;
    });

/** Build a map search address without fetching location data. */
export function getMapSearchUrl(location: unknown) {
  if (!isValidMapLocation(location) || !location.trim()) return null;
  const url = new URL('https://www.openstreetmap.org/search');
  url.searchParams.set('query', location.trim());
  return url.href;
}
