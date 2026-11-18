import { getBoardTitle, getColumnTitle } from './containerContent.js';
import { getItemDisplayText, getItemSearchText } from './itemText.js';
import { itemSection } from './itemSections.js';
import { getNoteText } from './noteContent.js';
import { getCommentText } from './commentContent.js';
import { getTableText } from './tableContent.js';
import { getLinkCaptionText } from './linkContent.js';
import { collectItemLabelIds, isValidLabelId } from './itemLabels.js';
import { getDocumentText } from './documentContent.js';

const SEARCHABLE_TYPES = new Set(['note', 'board', 'shortcut', 'column', 'todo', 'link', 'file', 'comment', 'table', 'color', 'document', 'draw', 'arrow']);
export const MAX_SEARCH_QUERY_LENGTH = 256;
export const MAX_SEARCH_QUERY_TERMS = 12;
export const MAX_SEARCH_SNIPPET_LENGTH = 160;
const asText = value => typeof value === 'string' ? value.trim() : '';
const itemData = item => item?.data && typeof item.data === 'object' && !Array.isArray(item.data) ? item.data : {};

export function normalizeSearchText(value) {
  return (typeof value === 'string' ? value : '').normalize('NFKC').toLowerCase();
}

export function normalizeSearchQuery(value) {
  const normalized = normalizeSearchText(value).trim();
  const terms = normalized.split(/\s+/).filter(Boolean);
  const hasUnsupportedControl = [...normalized].some(char => {
    const code = char.codePointAt(0);
    return (code < 0x20 && ![0x09, 0x0a, 0x0d].includes(code)) || (code >= 0x7f && code <= 0x9f);
  });
  const error = hasUnsupportedControl
    ? 'Search query contains unsupported control characters.'
    : normalized.length > MAX_SEARCH_QUERY_LENGTH
    ? `Search is limited to ${MAX_SEARCH_QUERY_LENGTH} characters.`
    : terms.length > MAX_SEARCH_QUERY_TERMS
      ? `Search is limited to ${MAX_SEARCH_QUERY_TERMS} words.`
      : null;
  return { normalized, terms, error };
}

const documentText = (item, attachments) => {
  if (item.type === 'column') {
    const data = itemData(item);
    return getItemSearchText({ ...item, data: { title: data.title, attachedComments: data.attachedComments } });
  }
  if (item.type === 'comment') return getCommentText(itemData(item));
  if (item.type === 'table' || item.type === 'document') {
    const data = itemData(item);
    const content = item.type === 'table'
      ? getTableText(data)
      : [asText(data.title), getDocumentText(data), data.showCaption === true ? getNoteText({ content: data.caption }) : ''].filter(Boolean).join(' ');
    const comments = Array.isArray(data.attachedComments)
      ? data.attachedComments.filter(thread => thread?.type === 'comment').map(thread => getCommentText(thread.data))
      : [];
    return [content, ...comments].filter(Boolean).join(' ');
  }
  return getItemSearchText(item, { attachments });
};

const boundedLabel = value => {
  const label = asText(value).split(/\r?\n/, 1)[0];
  return label.length <= 200 ? label : `${label.slice(0, 197).trimEnd()}…`;
};

const documentLabel = (item, attachments) => {
  const data = itemData(item);
  if (item.type === 'column') return boundedLabel(getColumnTitle(data.title));
  if (item.type === 'board' || item.type === 'shortcut') return boundedLabel(getBoardTitle(data.label));
  if (item.type === 'todo') return boundedLabel(data.title) || boundedLabel(getItemDisplayText(item)) || 'To-do list';
  if (item.type === 'link') return boundedLabel(data.title) || boundedLabel(data.siteName) || boundedLabel(getLinkCaptionText(data)) || boundedLabel(data.url) || 'Untitled link';
  if (item.type === 'file') return boundedLabel(data.title) || boundedLabel(attachments instanceof Map ? attachments.get(data.attachmentId)?.name : attachments?.[data.attachmentId]?.name) || 'Untitled file';
  if (item.type === 'note') return boundedLabel(getNoteText(data)) || 'Empty note';
  if (item.type === 'comment') return boundedLabel(getCommentText(data)) || 'Comment';
  if (item.type === 'table') return boundedLabel(data.title) || boundedLabel(getTableText(data)) || 'Table';
  if (item.type === 'draw') return 'Drawing';
  if (item.type === 'arrow') return boundedLabel(getItemDisplayText(item)) || 'Line';
  return boundedLabel(getItemDisplayText(item)) || 'Untitled item';
};

/** Project one searchable document per item, with nested cards kept distinct. */
/** @param {unknown} items @param {{attachments?: Map<string, {name?: string}>|Record<string, {name?: string}>}} [options] */
export function collectSearchDocuments(items, { attachments } = {}) {
  if (!Array.isArray(items)) return [];
  const documents = [];
  const add = (item, containerId, section) => {
    if (!item || typeof item.id !== 'string' || !SEARCHABLE_TYPES.has(item.type)) return;
    documents.push({
      itemId: item.id,
      containerId,
      section,
      type: item.type,
      label: documentLabel(item, attachments),
      text: documentText(item, attachments),
      labelIds: [...collectItemLabelIds([item])].filter(isValidLabelId)
    });
  };

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const section = itemSection(item);
    add(item, null, section);
    if (item.type === 'column' && Array.isArray(item.data?.cards)) {
      for (const card of item.data.cards) add(card, item.id, section);
    }
  }
  return documents;
}

/** Return a short plain-text excerpt that starts near the earliest match. */
export function getSearchSnippet(value, terms = [], maxLength = MAX_SEARCH_SNIPPET_LENGTH) {
  const text = asText(value).replace(/\s+/g, ' ');
  const limit = Number.isSafeInteger(maxLength) ? Math.max(24, Math.min(400, maxLength)) : MAX_SEARCH_SNIPPET_LENGTH;
  if (text.length <= limit) return text;
  const normalizedTerms = Array.isArray(terms) ? terms.map(asText).filter(Boolean) : normalizeSearchQuery(terms).terms;
  const lower = text.toLowerCase();
  const matchIndex = normalizedTerms.reduce((first, term) => {
    const index = lower.indexOf(term.toLowerCase());
    return index >= 0 && (first < 0 || index < first) ? index : first;
  }, -1);
  const start = matchIndex < 0 ? 0 : Math.max(0, Math.min(matchIndex - Math.floor(limit / 3), text.length - limit));
  const end = Math.min(text.length, start + limit);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}
