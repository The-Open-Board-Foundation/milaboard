import { cardsByType } from '../cards';
import type { SearchAttachments } from '../cards/types';
import { getBoardTitle } from './containerContent';
import { asText } from './searchFields';
import { getItemDisplayText, getItemSearchText } from './itemText';
import { itemSection } from './itemSections';
import { collectItemLabelIds, isValidLabelId } from './itemLabels';

export const MAX_SEARCH_QUERY_LENGTH = 256;
export const MAX_SEARCH_QUERY_TERMS = 12;
export const MAX_SEARCH_SNIPPET_LENGTH = 160;
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const itemData = (item: Record<string, unknown>): Record<string, unknown> => isObject(item.data) ? item.data : {};
export function normalizeSearchText(value: unknown) {
  return (typeof value === 'string' ? value : '').normalize('NFKC').toLowerCase();
}

/** Match the same board title that the board header and picker display. */
export function matchesBoardTitle(value: unknown, terms: readonly string[]) {
  const title = normalizeSearchText(getBoardTitle(value));
  return terms.every(term => title.includes(term));
}

export function normalizeSearchQuery(value: unknown) {
  const normalized = normalizeSearchText(value).trim();
  const terms = normalized.split(/\s+/).filter(Boolean);
  const hasUnsupportedControl = [...normalized].some(char => {
    const code = char.codePointAt(0)!;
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

/** Project one searchable document per item, with nested cards kept distinct. */
export function collectSearchDocuments(items: unknown, { attachments }: { attachments?: SearchAttachments } = {}) {
  if (!Array.isArray(items)) return [];
  const documents: Array<{ itemId: string; containerId: unknown; section: unknown; type: unknown; label: string; text: string; labelIds: string[] }> = [];
  const add = (item: unknown, containerId: unknown, section: unknown) => {
    if (!isObject(item) || typeof item.id !== 'string' || typeof item.type !== 'string') return;
    const card = cardsByType.get(item.type);
    if (!card?.searchLabel) return;
    const data = itemData(item);
    documents.push({
      itemId: item.id,
      containerId,
      section,
      type: item.type,
      label: card.searchLabel(data, () => getItemDisplayText(item), attachments),
      text: card.indexText?.(data, fields => getItemSearchText({ ...item, data: fields })) ?? getItemSearchText(item, { attachments }),
      labelIds: [...collectItemLabelIds([item])].filter(isValidLabelId)
    });
  };

  for (const item of items) {
    if (!isObject(item)) continue;
    const section = itemSection(item);
    add(item, null, section);
    const data = itemData(item);
    if (typeof item.type === 'string' && cardsByType.get(item.type)?.capabilities.container && Array.isArray(data.cards)) {
      for (const card of data.cards) add(card, item.id, section);
    }
  }
  return documents;
}

/** Return a short plain-text excerpt that starts near the earliest match. */
export function getSearchSnippet(value: unknown, terms: unknown = [], maxLength = MAX_SEARCH_SNIPPET_LENGTH) {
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
