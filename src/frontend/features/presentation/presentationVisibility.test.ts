import { describe, expect, test } from 'bun:test';
import { clampFocusScale, getPresentationFocusScaleLimit, getPresentationHiddenItemIds, isPresentationFocusableItem } from './presentationVisibility';

describe('presentation visibility', () => {
  const items = [
    { id: 'c1', type: 'comment' },
    { id: 'col', type: 'column', data: { cards: [{ id: 'c2', type: 'comment' }, { id: 'n1', type: 'note' }] } },
    { id: 'n2', type: 'note' }
  ];

  test('hides comments, including nested ones, only when requested', () => {
    expect([...getPresentationHiddenItemIds(items, true, { hideComments: true })].sort()).toEqual(['c1', 'c2']);
    expect(getPresentationHiddenItemIds(items, true, { hideComments: false }).size).toBe(0);
    expect(getPresentationHiddenItemIds(items, false, { hideComments: true }).size).toBe(0);
  });

  test('knows which item types can be focused', () => {
    const limit = getPresentationFocusScaleLimit('note');
    expect(Number.isFinite(limit)).toBe(true);
    expect(limit).toBeGreaterThan(1.5);
    expect(clampFocusScale('note', 1000)).toBe(limit);
    expect(clampFocusScale('note', 1.5)).toBeLessThan(limit);
    expect(getPresentationFocusScaleLimit('arrow')).toBeNull();
    expect(isPresentationFocusableItem({ type: 'table' })).toBe(true);
    expect(isPresentationFocusableItem({ type: 'arrow' })).toBe(false);
  });
});

test('does not focus a missing item', () => {
  expect(isPresentationFocusableItem(null)).toBe(false);
});
