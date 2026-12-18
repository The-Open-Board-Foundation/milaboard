import { expect, test } from 'bun:test';
import { normalizeItemContent } from './itemContent';
import { validateImportedItems, validateItemData } from './itemValidation';
import { validateNoteContent } from './noteContent';

test('allows notes but rejects nested columns', () => {
  const column = (type: string) => ({ id: 'outer', type: 'column', data: { cards: [{ id: 'inner', type, data: {} }] } });
  expect(normalizeItemContent(column('note'))).not.toBeNull();
  expect(normalizeItemContent(column('column'))).toBeNull();
});

test('enforces item byte and nested depth bounds', () => {
  const note = (size: number) => ({ id: 'large', type: 'note', x: 0, y: 0, data: { text: 'é'.repeat(size) } });
  expect(validateImportedItems([note(127000)])).toBeNull();
  expect(validateImportedItems([note(128000)])).toContain('contains too much data');
  const nested = (depth: number) => {
    let node: Record<string, unknown> = { type: 'paragraph' };
    for (let i = 0; i < depth; i++) node = { type: 'blockquote', content: [node] };
    return { type: 'doc', content: [node] };
  };
  expect(validateNoteContent(nested(3))).toBeNull();
  expect(validateNoteContent(nested(40))).toContain('deeply nested');
});

test('rejects unsafe link schemes across notes, documents, links, and captions', () => {
  for (const href of ['https://example.com', 'javascript:alert(1)']) {
    const content = { type: 'doc', content: [{ type: 'paragraph', content: [{
      type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href } }]
    }] }] };
    for (const item of [
      { type: 'note', data: { content } }, { type: 'document', data: { content } },
      { type: 'link', data: { url: href } }, { type: 'link', data: { url: 'https://example.com', caption: content } }
    ]) {
      const error = validateItemData({ id: 'item', x: 0, y: 0, ...item });
      if (href.startsWith('https')) expect(error).toBeNull();
      else expect(error).toBeTruthy();
    }
  }
});
