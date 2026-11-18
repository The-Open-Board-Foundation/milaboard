import { describe, expect, test } from 'bun:test';
import { BOARD_ID_ALPHABET, createId } from './id';

describe('createId', () => {
  test('uses the requested length and URL-safe alphabet', () => {
    const id = createId(32);
    expect(id).toHaveLength(32);
    expect([...id].every((character) => BOARD_ID_ALPHABET.includes(character))).toBe(true);
  });
});
