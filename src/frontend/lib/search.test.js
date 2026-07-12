import { describe, expect, test } from 'bun:test';
import { getSearchResultLabel, searchBoardItems } from './search.js';

const items = [
  { id: 'n1', type: 'note', data: { text: 'Launch checklist' } },
  { id: 'b1', type: 'board', data: { label: 'Product roadmap' } },
  { id: 'c1', type: 'column', data: { title: 'Ideas', cards: [{ data: { text: 'Customer interview notes' } }] } },
  { id: 't1', type: 'todo', data: { tasks: [{ text: 'Send event invitation' }] } },
  { id: 'a1', type: 'arrow', data: {} }
];

describe('searchBoardItems', () => {
  test('searches item and nested column-card text', () => {
    expect(searchBoardItems(items, 'launch').map(({ item }) => item.id)).toEqual(['n1']);
    expect(searchBoardItems(items, 'interview').map(({ item }) => item.id)).toEqual(['c1']);
    expect(searchBoardItems(items, 'invitation').map(({ item }) => item.id)).toEqual(['t1']);
  });

  test('is case-insensitive, supports multiple terms, and ignores arrows', () => {
    expect(searchBoardItems(items, 'PRODUCT road').map(({ item }) => item.id)).toEqual(['b1']);
    expect(searchBoardItems(items, 'arrow')).toEqual([]);
  });

  test('uses a useful display label', () => {
    expect(getSearchResultLabel(items[0])).toBe('Launch checklist');
    expect(getSearchResultLabel(items[3])).toBe('Send event invitation');
  });
});
