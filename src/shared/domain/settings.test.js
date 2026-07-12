import { describe, expect, test } from 'bun:test';
import { DEFAULT_SETTINGS, normalizeSettings } from './settings.js';

describe('settings', () => {
  test('uses the smaller default grid', () => {
    expect(DEFAULT_SETTINGS.canvas.gridSize).toBe(8);
    expect(normalizeSettings().canvas.gridSize).toBe(8);
  });

  test('preserves custom grid sizes', () => {
    expect(normalizeSettings({ canvas: { gridSize: 20 } }).canvas.gridSize).toBe(20);
  });
});
