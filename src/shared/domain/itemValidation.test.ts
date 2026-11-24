import { expect, test } from 'bun:test';
import { normalizeItemContent } from './itemContent';
import { validateItemData } from './itemValidation';
import { BOARD_ITEM_TYPES } from './itemTypes';

test('checks item data for all supported types', () => {
  for (const type of BOARD_ITEM_TYPES) {
    const item = { id: 'item', type, data: {} };
    expect(typeof validateItemData(item) === 'string' || validateItemData(item) === null).toBe(true);
    expect(normalizeItemContent(item) === null || typeof normalizeItemContent(item) === 'object').toBe(true);
  }
});

test('rejects invalid nested cards and unsafe note links', () => {
  expect(normalizeItemContent({ type: 'column', data: { cards: [{ type: 'column', data: { cards: [] } }] } })).toBeNull();
  const content = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] };
  expect(validateItemData({ id: 'n', type: 'note', data: { content } })).toBeTruthy();
});

test('enforces item byte and nested depth bounds', () => {
  const oversized = { id: 'large', type: 'note', x: 0, y: 0, data: { content: { type: 'doc', content: [{
    type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(260_000) }]
  }] } } };
  expect(validateItemData(oversized)).toBeTruthy();
  const deep: { id: string; type: string; data: { text?: string; cards?: unknown[] } } = { id: 'leaf', type: 'note', data: { text: 'leaf' } };
  let card = deep;
  for (let index = 0; index < 70; index += 1) {
    card = { id: `column-${index}`, type: 'column', data: { cards: [card] } };
  }
  expect(normalizeItemContent(card)).toBeNull();
});

test('rejects unsafe link schemes across notes, documents, links, and captions', () => {
  const unsafe = { type: 'doc', content: [{ type: 'paragraph', content: [{
    type: 'text', text: 'unsafe', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]
  }] }] };
  expect(validateItemData({ id: 'note', type: 'note', x: 0, y: 0, data: { content: unsafe } })).toBeTruthy();
  expect(validateItemData({ id: 'document', type: 'document', x: 0, y: 0, data: { content: unsafe } })).toBeTruthy();
  expect(validateItemData({ id: 'caption', type: 'link', x: 0, y: 0, data: { url: 'https://example.com', caption: unsafe } })).toBeTruthy();
});
