import { describe, expect, test } from 'bun:test';
import { normalizeSettings } from './settings';

describe('settings', () => {
  test('preserves custom grid sizes', () => {
    expect(normalizeSettings({ canvas: { gridSize: 20 } }).canvas.gridSize).toBe(20);
  });
});

test('fills defaults for missing settings', () => {
  expect(normalizeSettings({}).canvas).toEqual(normalizeSettings().canvas);
});
