import { describe, expect, test } from 'bun:test';
import { keepRenderableArrows, keepSectionRenderableArrows, moveSelectionToColumn, removeItems } from './boardItems';

const note = (id: string) => ({ id, type: 'note', x: 0, y: 0, data: {} });

describe('board item operations', () => {
  test('removing an endpoint also removes dangling arrows', () => {
    const items = [note('a'), note('b'), { id: 'line', type: 'arrow', x: 0, y: 0, data: { startId: 'a', endId: 'b' } }];
    expect(removeItems(items, ['a']).map((item) => item.id)).toEqual(['b']);
    expect(keepRenderableArrows(items)).toHaveLength(3);
  });

  test('moves eligible items into a column without coordinates', () => {
    const column = { id: 'column', type: 'column', x: 0, y: 0, data: { cards: [] as ReturnType<typeof note>[] } };
    const result = moveSelectionToColumn([note('a'), column], ['a'], 'column');
    expect(result).toHaveLength(1);
    expect(result[0].data.cards?.[0]).toEqual({ id: 'a', type: 'note', data: {} });
  });
});

test('removes arrows that cross sections', () => {
  const items = [note('a'), { ...note('b'), section: 'unsorted' }, { id: 'line', type: 'arrow', x: 0, y: 0, data: { startId: 'a', endId: 'b' } }];
  expect(keepSectionRenderableArrows(items).map((item) => item.id)).toEqual(['a', 'b']);
});
