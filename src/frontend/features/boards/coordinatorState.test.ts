import { describe, expect, test } from 'bun:test';
import { collectSyncedNoteChanges, diffBoard, overlay, rebaseItems } from './coordinatorState';

const note = (id: string, data: any = {}) => ({ id, type: 'note', x: 0, y: 0, data, revision: 1 });

describe('coordinator state', () => {
  test('compares nested objects without depending on key order', () => {
    const baseline = [note('a', { title: 'Title', nested: { x: 2, y: [3, 4] } })];
    const edits = (x: number) => diffBoard('board', { baseline, revision: 1,
      desired: [note('a', { nested: { y: [3, 4], x }, title: 'Title' })] });
    expect(edits(2)).toEqual([]);
    expect(edits(3)).toMatchObject([{ type: 'item.patch', changes: { data: { nested: { x: 3 } } } }]);
  });
  test('creates, patches, deletes and reorders items', () => {
    const baseline = [note('a'), note('b')];
    const desired = [note('c'), { ...note('a'), x: 2 }];
    const operations = diffBoard('board', { baseline, desired, revision: 4 });
    const items = new Map(baseline.map(item => [item.id, item]));
    let order = baseline.map(item => item.id);
    for (const op of operations) {
      if (op.type === 'item.reorder') {
        expect(op.expectedBoardRevision).toBe(4);
        order = op.itemIds;
      } else if (op.type === 'item.create') items.set(op.item.id, op.item);
      else {
        expect(op.expectedItemRevision).toBe(items.get(op.itemId)!.revision);
        if (op.type === 'item.delete') items.delete(op.itemId);
        else if (op.type === 'item.patch') items.set(op.itemId, { ...items.get(op.itemId), ...op.changes });
        else throw new Error(op.type);
      }
    }
    expect(items.size).toBe(2);
    expect(order.map(id => items.get(id))).toMatchObject(desired.map(({ id, type, x, y, data }) => ({ id, type, x, y, data })));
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
    const copies = (text: string) => ['a', 'b'].map(id => note(id, {
      syncedNote: { groupId: 'group', revision: 7 },
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }
    }));
    const desired = copies('new');
    const groups = collectSyncedNoteChanges(new Map([['board', { baseline: copies('old'), desired }]]));
    expect(groups).toMatchObject([{ groupId: 'group', expectedGroupRevision: 7, changes: { content: desired[0].data.content } }]);
  });

  test('rebases arrow position follow-ups with translated endpoints', () => {
    const arrow = { id: 'arrow', type: 'arrow', x: 0, y: 0, data: { startPoint: { x: 1, y: 2 }, endPoint: { x: 5, y: 6 } } };
    const moved = { ...arrow, x: 4, y: -2, data: { startPoint: { x: 5, y: 0 }, endPoint: { x: 9, y: 4 } } };
    expect(rebaseItems([arrow], [moved], [arrow])[0]).toEqual(moved);
  });
});
