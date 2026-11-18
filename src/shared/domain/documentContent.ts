import { getNoteContent, getNoteText, normalizeNoteData, validateNoteContent } from './noteContent';

const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const DOCUMENT_DISPLAY_MODES = Object.freeze({
  ICON_VIEW: 'ICON_VIEW',
  DETAIL_VIEW: 'DETAIL_VIEW'
});
const MAX_DOCUMENT_PREVIEW_BLOCKS = 20;
const DOCUMENT_PREVIEW_CHARS_PER_LINE = 120;
export const DOCUMENT_DETAIL_PREVIEW_HEIGHT = 390;
export const DOCUMENT_DETAIL_FALLBACK_HEIGHT = 478;
export const EMPTY_DOCUMENT_CAPTION = Object.freeze({ type: 'doc', content: Object.freeze([{ type: 'paragraph' }]) });

export const isDocumentDetailView = (data: any) => data?.displayMode === DOCUMENT_DISPLAY_MODES.DETAIL_VIEW;

/** Normalize a document body with the same rich-text rules used by notes. */
export const normalizeDocumentData = (data: any) => {
  if (!isObject(data) || (data.title !== undefined && typeof data.title !== 'string')) return null;
  if (data.displayMode !== undefined
      && !Object.values(DOCUMENT_DISPLAY_MODES).includes(data.displayMode)) return null;
  if (data.showCaption !== undefined && typeof data.showCaption !== 'boolean') return null;
  if (data.caption !== undefined && (!data.caption || typeof data.caption !== 'object'
      || Array.isArray(data.caption) || validateNoteContent(data.caption))) return null;
  return normalizeNoteData(data);
};

/** Return the validated rich-text body for a document. */
export const getDocumentContent = (data: any) => getNoteContent(data);

/** Return the document body as searchable plain text. */
export const getDocumentText = (data: any) => getNoteText(data);

/** Return a bounded, immutable preview of a document body. */
export const getDocumentPreviewContent = (data: any) => {
  const content = getDocumentContent(data);
  if (!content || !Array.isArray(content.content) || content.content.length <= MAX_DOCUMENT_PREVIEW_BLOCKS) return content;

  let limit = MAX_DOCUMENT_PREVIEW_BLOCKS;
  for (let index = 0; index < MAX_DOCUMENT_PREVIEW_BLOCKS; index += 1) {
    const node = content.content[index];
    if (node?.type !== 'paragraph' || !Array.isArray(node.content)) continue;
    const textLength = node.content.reduce((total: any, child: any) => total + (typeof child?.text === 'string' ? child.text.length : 0), 0);
    const currentNodeCount = index + 1;
    limit = Math.max(currentNodeCount, limit - Math.floor(textLength / DOCUMENT_PREVIEW_CHARS_PER_LINE));
    if (limit === currentNodeCount) break;
  }

  return { ...content, content: content.content.slice(0, limit) };
};

const inlineText = (nodes: any) => (nodes || []).map((node: any) => (
  node?.type === 'text' ? node.text
    : node?.type === 'hardBreak' ? '\n'
      : node?.type === 'mention' ? `@${node.attrs?.label || ''}`
      : node?.type === 'boardLink' ? node.attrs.label
      : ''
)).join('');

const firstTextBlock = (nodes: any) => {
  for (const node of nodes || []) {
    if (['paragraph', 'heading', 'codeBlock'].includes(node?.type)) return inlineText(node.content);
    const nested: any = firstTextBlock(node?.content);
    if (nested !== null) return nested;
  }
  return null;
};

/** Create a conversion title from the first rich-text block. */
export const createInitialDocumentTitle = (noteData: any) => {
  const content = getNoteContent(noteData);
  const first = content ? firstTextBlock(content.content) : null;
  const title = (first || '').trim();
  if (!title) return 'New Document';
  return title.length > 60 ? `${title.substring(0, 59)}…` : title;
};
