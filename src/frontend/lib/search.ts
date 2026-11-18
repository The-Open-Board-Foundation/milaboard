import { getItemDisplayText, getItemSearchText } from '../../shared/domain/itemText';

const SEARCHABLE_TYPES = new Set<any>(['note', 'board', 'shortcut', 'column', 'todo', 'link']);

export function searchBoardItems(items: any, query: any) {
  const input = typeof query === 'string' ? query : '';
  const terms = input.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0 || !Array.isArray(items)) return [];

  return items
    .filter((item) => item && SEARCHABLE_TYPES.has(item.type))
    .map((item) => ({ item, text: getItemSearchText(item) }))
    .filter(({ text }: any) => {
      const normalized = text.toLocaleLowerCase();
      return terms.every((term) => normalized.includes(term));
    });
}

export function getSearchResultLabel(item: any) {
  const preferred = getItemDisplayText(item);
  return preferred.split('\n')[0] || (item?.type === 'note' ? 'Empty note' : 'Untitled');
}
