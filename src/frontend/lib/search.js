import { getItemDisplayText, getItemSearchText } from '../../shared/domain/itemText.js';

const SEARCHABLE_TYPES = new Set(['note', 'board', 'shortcut', 'column', 'todo', 'link']);

export function searchBoardItems(items, query) {
  const input = typeof query === 'string' ? query : '';
  const terms = input.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0 || !Array.isArray(items)) return [];

  return items
    .filter((item) => item && SEARCHABLE_TYPES.has(item.type))
    .map((item) => ({ item, text: getItemSearchText(item) }))
    .filter(({ text }) => {
      const normalized = text.toLocaleLowerCase();
      return terms.every((term) => normalized.includes(term));
    });
}

export function getSearchResultLabel(item) {
  const preferred = getItemDisplayText(item);
  return preferred.split('\n')[0] || (item?.type === 'note' ? 'Empty note' : 'Untitled');
}
