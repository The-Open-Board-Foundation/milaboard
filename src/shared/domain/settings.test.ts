import { describe, expect, test } from 'bun:test';
import { normalizeSettings } from './settings';

describe('settings', () => {
  test('preserves custom grid sizes', () => {
    expect(normalizeSettings({ canvas: { gridSize: 20 } }).canvas.gridSize).toBe(20);
  });
});

test('fills defaults for missing settings', () => {
  expect(normalizeSettings({}).canvas).toMatchObject({ gridSize: 10, snapToGrid: true, gridStyle: 'dots' });
  expect(normalizeSettings({ canvas: { snapToGrid: false } }).canvas).toMatchObject({ snapToGrid: false, gridSize: 10 });
});
