import { describe, expect, test } from 'bun:test';
import {
  MAX_BOARD_ID_LENGTH,
  MAX_BOARD_DATA_BYTES,
  MAX_BOARD_ITEMS,
  validateBoardId,
  validateBoardItems,
  validateEmail,
  validateFirstName
} from './validation';

const validItem = (overrides: Record<string, any> = {}) => ({
  id: 'valid_Item-1',
  type: 'note',
  x: 10,
  y: -20,
  data: { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }] } },
  ...overrides
});

describe('auth validation', () => {
  test('requires a valid email address', () => {
    expect(validateEmail('person@example.com')).toBeNull();
    expect(validateEmail('not-an-email')).toContain('valid email');
  });

  test('requires only a first name', () => {
    expect(validateFirstName('Mila')).toBeNull();
    expect(validateFirstName('')).toContain('required');
  });
});

describe('validateBoardId', () => {
  test('accepts a normal id', () => {
    expect(validateBoardId('home')).toBeNull();
  });

  test('rejects empty, control-character, and oversized ids', () => {
    expect(validateBoardId('')).toBeTruthy();
    expect(validateBoardId('bad\nid')).toBeTruthy();
    expect(validateBoardId('x'.repeat(MAX_BOARD_ID_LENGTH + 1))).toBeTruthy();
  });
});

describe('validateBoardItems', () => {
  test('accepts a valid board snapshot', () => {
    expect(validateBoardItems([validItem()])).toBeNull();
    expect(validateBoardItems([validItem({ type: 'todo', data: { tasks: [] } })])).toBeNull();
  });

  test('rejects duplicate ids and unsupported types', () => {
    expect(validateBoardItems([validItem(), validItem()])).toContain('Duplicate');
    expect(validateBoardItems([validItem({ type: 'script' })])).toContain('Unsupported');
  });

  test('rejects non-finite coordinates and non-object data', () => {
    expect(validateBoardItems([validItem({ x: Infinity })])).toContain('coordinates');
    expect(validateBoardItems([validItem({ data: [] })])).toContain('data field');
  });

  test('limits the number of items', () => {
    expect(validateBoardItems(new Array(MAX_BOARD_ITEMS + 1))).toContain('at most');
  });

  test('limits aggregate board data even when individual items are valid', () => {
    const chunk = 'x'.repeat(250_000);
    const count = Math.ceil(MAX_BOARD_DATA_BYTES / chunk.length) + 1;
    const items = Array.from({ length: count }, (_, index) => validItem({
      id: `item-${index}`,
      data: { text: chunk }
    }));
    expect(validateBoardItems(items)).toContain('too large');
  });
});

import { validateItemData } from '../shared/domain/itemValidation';
import { validateOperationGraph } from './boards/operation-graph';

test('validates current note content and graph references', () => {
  expect(validateItemData(validItem())).toBeNull();
  const home = { kind: 'home' };
  const itemsByBoard = { home: [validItem(), validItem({ id: 'child', type: 'board', data: { title: 'Child' } })] };
  expect(() => validateOperationGraph({ boards: { home }, itemsByBoard })).toThrow('Nested board child was not found.');
  expect(() => validateOperationGraph({ boards: { home, child: { kind: 'board' } }, itemsByBoard })).not.toThrow();
});
