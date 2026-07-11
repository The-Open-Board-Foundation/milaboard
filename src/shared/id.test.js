import { describe, expect, test } from 'bun:test';
import { BOARD_ID_ALPHABET, createId } from './id.js';

describe('createId', () => {
  test('uses the requested length and URL-safe alphabet', () => {
    const id = createId(32);
    expect(id).toHaveLength(32);
    expect([...id].every((character) => BOARD_ID_ALPHABET.includes(character))).toBe(true);
  });

  test('does not produce repeated ids in a representative sample', () => {
    const ids = new Set(Array.from({ length: 1_000 }, () => createId()));
    expect(ids.size).toBe(1_000);
  });
});
