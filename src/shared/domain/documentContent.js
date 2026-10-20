import { getNoteContent, getNoteText, normalizeNoteData } from './noteContent.js';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Normalize a document body with the same rich-text rules used by notes. */
export const normalizeDocumentData = data => {
  if (!isObject(data) || (data.title !== undefined && typeof data.title !== 'string')) return null;
  return normalizeNoteData(data);
};

/** Return the validated rich-text body for a document. */
export const getDocumentContent = data => getNoteContent(data);

/** Return the document body as searchable plain text. */
export const getDocumentText = data => getNoteText(data);

const inlineText = nodes => (nodes || []).map(node => (
  node?.type === 'text' ? node.text
    : node?.type === 'hardBreak' ? '\n'
      : node?.type === 'mention' ? `@${node.attrs?.label || ''}`
      : node?.type === 'boardLink' ? node.attrs.label
      : ''
)).join('');

const firstTextBlock = nodes => {
  for (const node of nodes || []) {
    if (['paragraph', 'heading', 'codeBlock'].includes(node?.type)) return inlineText(node.content);
    const nested = firstTextBlock(node?.content);
    if (nested !== null) return nested;
  }
  return null;
};

/** Create a conversion title from the first rich-text block. */
export const createInitialDocumentTitle = noteData => {
  const content = getNoteContent(noteData);
  const first = content ? firstTextBlock(content.content) : null;
  const title = (first || '').trim();
  if (!title) return 'New Document';
  return title.length > 60 ? `${title.substring(0, 59)}…` : title;
};
