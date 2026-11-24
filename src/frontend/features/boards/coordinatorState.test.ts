import { describe, expect, test } from 'bun:test';
import { collectSyncedNoteChanges, deepEqual, diffBoard, overlay, rebaseItems } from './coordinatorState';

const note = (id: string, data: any = {}) => ({ id, type: 'note', x: 0, y: 0, data, revision: 1 });

describe('coordinator state', () => {
  test('compares nested objects without depending on key order', () => {
    expect(deepEqual({ a: 1, nested: { x: 2, y: [3, 4] } }, { nested: { y: [3, 4], x: 2 }, a: 1 })).toBe(true);
    expect(deepEqual({ a: 1, b: undefined }, { a: 1 })).toBe(false);
    expect(deepEqual([1, 2], [2, 1])).toBe(false);
    expect(deepEqual({ a: { x: 1 } }, { a: { x: 2 } })).toBe(false);
  });
  test('creates, patches, deletes and reorders items', () => {
    const operations = diffBoard('board', { baseline: [note('a'), note('b')], desired: [{ ...note('a'), x: 2 }, note('c')], revision: 4 });
    expect(operations.map((operation: any) => operation.type)).toEqual(['item.patch', 'item.create', 'item.delete', 'item.reorder']);
    expect(operations[0].changes).toEqual({ x: 2 });
  });

  test('strips synced note metadata from created cards', () => {
    const data = { syncedNote: { groupId: 'group', revision: 1 }, content: {} };
    const [operation] = diffBoard('board', { baseline: [], desired: [note('a', data)], revision: 1 });
    expect(operation.item.data).toEqual({ content: {} });
  });

  test('overlays only local changes and rejects deleted edited items', () => {
    expect(overlay({ x: 0, data: { a: 1, b: 1 } }, { x: 0, data: { a: 2, b: 1 } }, { x: 3, data: { a: 1, b: 4 } })).toEqual({ x: 3, data: { a: 2, b: 4 } });
    expect(() => rebaseItems([note('a')], [{ ...note('a'), x: 1 }], [])).toThrow('deleted');
  });

  test('collects shared note changes', () => {
    const old = note('a', { syncedNote: { groupId: 'group', revision: 1 }, content: 'old' });
    const next = note('a', { ...old.data, content: 'new' });
    const groups = collectSyncedNoteChanges(new Map([['board', { baseline: [old], desired: [next] }]]));
    expect(groups[0].changes.content).toBe('new');
  });

  test('rebases arrow position follow-ups with translated endpoints', () => {
    const arrow = { id: 'arrow', type: 'arrow', x: 0, y: 0, data: { startPoint: { x: 1, y: 2 }, endPoint: { x: 5, y: 6 } } };
    const moved = { ...arrow, x: 4, y: -2, data: { startPoint: { x: 5, y: 0 }, endPoint: { x: 9, y: 4 } } };
    expect(rebaseItems([arrow], [moved], [arrow])[0]).toEqual(moved);
  });

  test('preserves concurrent fields when local fields change', () => {
    expect(overlay({ x: 0, y: 0, data: { color: 'red', title: 'old' } },
      { x: 5, y: 0, data: { color: 'blue', title: 'old' } },
      { x: 0, y: 9, data: { color: 'red', title: 'server' } }))
      .toEqual({ x: 5, y: 9, data: { color: 'blue', title: 'server' } });
    expect(() => rebaseItems([note('gone')], [{ ...note('gone'), x: 1 }], [])).toThrow('deleted');
  });
});
