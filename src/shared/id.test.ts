import { validateBoardId } from '../backend/validation';
import { boardPath } from './api/routes';
import { describe, expect, test } from 'bun:test';
import { createId } from './id';

describe('createId', () => {
  test('uses the requested length and URL-safe alphabet', () => {
    const id = createId(32);
    expect(id).toHaveLength(32);
    expect(id).toMatch(/^[a-zA-Z0-9_-]+$/);
  });
});

test('default IDs survive board routing and validation', () => {
  const id = createId();
  expect(validateBoardId(id)).toBeNull();
  expect(new URL(boardPath(id), 'http://localhost').pathname).toBe(`/api/boards/${id}`);
});
