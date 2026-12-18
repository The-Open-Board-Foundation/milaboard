import { describe, expect, test } from 'bun:test';
import { getColorSwatchHex, parseColorSwatchValue } from './colorSwatch';

describe('color swatch parsing', () => {
  test('parses hex and rgb text to the same color', () => {
    const hex = parseColorSwatchValue('#ff0000');
    const rgb = parseColorSwatchValue('rgb(255, 0, 0)');
    for (const color of [hex, rgb]) expect(getColorSwatchHex(color)?.toLowerCase()).toBe('#ff0000');
  });

  test('rejects rgb channels above 255 and unknown text', () => {
    expect(parseColorSwatchValue('rgb(300, 0, 0)')).toBeNull();
    expect(parseColorSwatchValue('not a color')).toBeNull();
  });
});

test('rejects prototype keys and unbalanced functions', () => {
  for (const value of ['toString', 'constructor', 'rgb(1, 2, 3', 'rgb1, 2, 3)', 'hsl(1, 2%, 3%']) {
    expect(parseColorSwatchValue(value)).toBeNull();
  }
});
