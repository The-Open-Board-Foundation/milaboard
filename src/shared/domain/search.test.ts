import { expect, test } from 'bun:test';
import { createTableContent } from './tableContent';
import { collectSearchDocuments, getSearchSnippet, normalizeSearchQuery } from './search';

const rich = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

test('normalizes and bounds search queries', () => {
  expect(normalizeSearchQuery('  Ｈｅｌｌｏ  WORLD ').terms).toEqual(['hello', 'world']);
  expect(normalizeSearchQuery('a\u0001').error).toBeTruthy();
  expect(normalizeSearchQuery('x'.repeat(257)).error).toBeTruthy();
});

test('indexes rich notes and nested cards separately', () => {
  const documents = collectSearchDocuments([
    { id: 'n', type: 'note', data: { content: rich('Rich note') } },
    { id: 'c', type: 'column', data: { title: 'Column', cards: [{ id: 'child', type: 'note', data: { content: rich('Nested text') } }] } }
  ]);
  expect(documents.find((doc: any) => doc.itemId === 'n').text).toContain('Rich note');
  expect(documents.find((doc: any) => doc.itemId === 'child')).toMatchObject({ containerId: 'c', text: 'Nested text' });
});

test('finds a match in a bounded snippet', () => {
  const snippet = getSearchSnippet(`${'before '.repeat(30)}needle ${'after '.repeat(30)}`, ['needle'], 40);
  expect(snippet).toContain('needle');
  expect(snippet.startsWith('…')).toBe(true);
});

test('indexes nested column cards, tables, documents, and labels', () => {
  const documents = collectSearchDocuments([
    { id: 'column', type: 'column', data: { title: 'Work', cards: [{ id: 'nested', type: 'note', data: { content: rich('nested card') } }] } },
    { id: 'table', type: 'table', data: createTableContent({ rows: 1, columns: 1 }) },
    { id: 'doc', type: 'document', data: { title: 'Project brief', content: rich('document body'), labels: ['lbl_project'] } },
    { id: 'label-note', type: 'note', data: { content: rich('labeled'), labels: ['lbl_project'] } }
  ]);
  expect(documents.find((entry: any) => entry.itemId === 'nested')?.text).toContain('nested card');
  expect(documents.find((entry: any) => entry.itemId === 'table')).toBeTruthy();
  expect(documents.find((entry: any) => entry.itemId === 'doc')?.text).toContain('document body');
  expect(documents.find((entry: any) => entry.itemId === 'doc')?.labelIds).toEqual(['lbl_project']);
  expect(documents.find((entry: any) => entry.itemId === 'label-note')?.labelIds).toEqual(['lbl_project']);
});
