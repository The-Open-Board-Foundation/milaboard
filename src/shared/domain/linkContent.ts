import { getNoteContent, getNoteText, isPlainTextNoteWithinLimits, validateNoteContent } from './noteContent';

const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const hasLinkCaption = (data: any) => isObject(data) && Object.hasOwn(data, 'caption');

/** Return the saved caption doc, or a bounded doc made from legacy description text. */
export const getLinkCaptionContent = (data: any) => {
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

export const getLinkCaptionText = (data: any) => {
  const content = getLinkCaptionContent(data);
  return content ? getNoteText({ content }) : '';
};

export const getVisibleLinkCaptionContent = (data: any) => (
  data?.showCaption === false ? null : getLinkCaptionContent(data)
);
