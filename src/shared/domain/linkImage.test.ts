import { describe, expect, test } from 'bun:test';
import { isValidLinkImageSize, MAX_LINK_IMAGE_DIMENSION } from './linkImage';

describe('isValidLinkImageSize', () => {
  test('accepts positive sizes within the limit', () => {
    expect(isValidLinkImageSize({ width: 100, height: 50 })).toBe(true);
  });

  test('rejects missing, zero, non-finite and oversized values', () => {
    expect(isValidLinkImageSize(null)).toBe(false);
    expect(isValidLinkImageSize({ width: 0, height: 50 })).toBe(false);
    expect(isValidLinkImageSize({ width: NaN, height: 50 })).toBe(false);
    expect(isValidLinkImageSize({ width: MAX_LINK_IMAGE_DIMENSION + 1, height: 50 })).toBe(false);
  });
});

test('accepts the maximum dimensions and rejects negative heights', () => {
  expect(isValidLinkImageSize({ width: MAX_LINK_IMAGE_DIMENSION, height: MAX_LINK_IMAGE_DIMENSION })).toBe(true);
  expect(isValidLinkImageSize({ width: 1, height: -1 })).toBe(false);
});
