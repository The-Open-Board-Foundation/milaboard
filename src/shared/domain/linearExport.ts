import { getNoteContent } from './noteContent';
import { noteToMarkdown, noteToPlainText, escapeMarkdownText } from './noteTextExport';
import type { LinearData } from '../cards/types';

export const MAX_EXPORT_OUTPUT_BYTES = 10 * 1024 * 1024;
export const clean = (value: unknown) => typeof value === 'string' ? value.trim() : '';
export const markdownHeading = (title: string, level: number) => `${'#'.repeat(Math.min(6, Math.max(1, level)))} ${escapeMarkdownText(title)}`;
export const captionText = (content: unknown, format: string) => format === 'markdown' ? noteToMarkdown({ content }) : noteToPlainText({ content });

export const explicitCaption = (data: LinearData, format: string) => (data.showCaption === true && data.caption
  ? captionText(data.caption, format)
  : '');

export const ensureOutputSize = (value: string) => {
  if (new TextEncoder().encode(value).byteLength > MAX_EXPORT_OUTPUT_BYTES) {
    throw new RangeError('This document exceeds the 10 MiB export limit.');
  }
  return value;
};
export const joinWithinLimit = (parts: string[]) => {
  let byteCount = 0;
  for (const part of parts) {
    byteCount += new TextEncoder().encode(part).byteLength;
    if (byteCount > MAX_EXPORT_OUTPUT_BYTES) throw new RangeError('This document exceeds the 10 MiB export limit.');
  }
  return parts.join('\n\n');
};

export const paragraph = (text: string, marks?: unknown[]) => ({ type: 'paragraph', content: text ? [{ type: 'text', text, ...(marks?.length ? { marks } : {}) }] : [] });
export const heading = (text: string, level: number) => ({ type: 'heading', attrs: { level }, content: text ? [{ type: 'text', text }] : [] });
export const noteBlocks = (data: unknown) => {
  const content = getNoteContent(data);
  if (!content) throw new TypeError('A note contains invalid content and cannot be exported.');
  return content.content;
};

export const wordCaption = (data: LinearData) => data.showCaption === true && data.caption ? noteBlocks({ content: data.caption }) : [];
