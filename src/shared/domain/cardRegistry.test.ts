import { expect, test } from 'bun:test';
import { serializeBoardDocument } from '../../frontend/features/exports/boardDocumentExport';
import { cardsByType, getCardSurface, sharedCards } from '../cards';
import { createColorSwatchData } from './colorSwatch';
import { BOARD_ITEM_TYPES, canBeColumnCard, hasItemCapability } from './itemTypes';
import { validateItemData } from './itemValidation';
import { createNoteContent } from './noteContent';
import { collectSearchDocuments } from './search';
import { createTableContent } from './tableContent';
import { createTodoTask } from './todoContent';

const marker = 'Check*me*';
const content = createNoteContent(marker);
const table = createTableContent({ rows: 1, columns: 1 });
table.cells[table.rows[0].id] = { [table.columns[0].id]: { content } };
const fixtures = {
  arrow: ['line', { startId: null, endId: null, startPoint: { x: 1, y: 1 }, endPoint: { x: 4, y: 4 },
    lineLabelEnabled: true, lineLabel: marker }],
  board: ['icon', { label: marker }],
  color: ['swatch', { ...createColorSwatchData('#ff0000', 'HEX'), caption: content, captionModified: true }],
  column: ['framed', { title: marker, cards: ['first', 'second'].map(id => ({ id, type: 'note', data: { text: id } })) }],
  comment: ['comment', { messages: [{ id: 'm', content, authorId: 'owner', authorName: 'Owner', createdAt: '2026-01-01T00:00:00.000Z' }] }],
  document: ['icon', { content }],
  draw: ['raised', { width: 100, height: 80, originalWidth: 100, originalHeight: 80, strokes: [] }],
  file: ['icon', { attachmentId: null, title: marker }],
  link: ['elevated', { title: marker, url: 'https://example.com' }],
  note: ['framed', { content }],
  shortcut: ['icon', { label: marker, targetBoardId: 'target' }],
  table: ['framed', table],
  todo: ['framed', { tasks: [createTodoTask({ id: 'task', text: marker })] }]
} as const;

test('discovers the same independent definitions in a clean server process', () => {
  const expected = Object.keys(fixtures).sort();
  const files = [...new Bun.Glob('*/shared.ts').scanSync('src/cards')];
  expect(files.map(file => file.split('/')[0]).sort()).toEqual(expected);
  expect([...cardsByType.keys()].sort()).toEqual(expected);
  expect(expected).toEqual([...BOARD_ITEM_TYPES].sort());
  expect(expected).toEqual(sharedCards.map(card => card.type).sort());
  const child = Bun.spawnSync([process.execPath, '-e', `
    globalThis.fetch = () => { throw new Error('Unexpected network request'); };
    if (typeof document !== 'undefined') throw new Error('Unexpected DOM');
    const { sharedCards } = await import('./src/shared/cards/index.ts');
    const forbidden = Object.keys(require.cache).filter(path =>
      /frontend|backend|react-dom|node_modules\\/react\\/|\\.tsx$/.test(path));
    console.log(JSON.stringify({ forbidden, types: sharedCards.map(card => card.type).sort() }));
  `]);
  expect(child.exitCode, child.stderr.toString()).toBe(0);
  expect(JSON.parse(child.stdout.toString())).toEqual({ forbidden: [], types: expected });
});

for (const [type, [surface, data]] of Object.entries(fixtures)) {
  test(`${type} validation, placement, search and export`, () => {
    const item = { id: type, type, x: 0, y: 0, data };
    expect(validateItemData(item)).toBeNull();
    expect(validateItemData({ ...item, data: { ...data, width: -1 } })).toBeTruthy();
    expect(getCardSurface(item)).toBe(surface);
    expect(canBeColumnCard(item)).toBe(!['arrow', 'column'].includes(type));
    expect(hasItemCapability(type, 'unsorted')).toBe(!['arrow', 'draw', 'shortcut'].includes(type));
    const docs = collectSearchDocuments([item]);
    expect(docs[0].text.split(marker).length - 1).toBe(type === 'draw' ? 0 : 1);
    if (type === 'column') expect(docs.map(doc => doc.text)).toEqual([marker, 'first', 'second']);
    const board = { boardId: 'root', title: 'Root', items: [item] };
    for (const format of ['text', 'markdown']) {
      const result = serializeBoardDocument({ rootBoardId: 'root', boards: new Map([['root', board]]) }, format);
      if (['arrow', 'comment', 'draw'].includes(type)) expect(result.trim()).toBe(format === 'text' ? 'Root' : '# Root');
      else {
        const label = format === 'text' ? marker : 'Check\\*me\\*';
        expect(result.split(label)).toHaveLength(2);
        if (format === 'markdown') expect(result).not.toContain(marker);
        if (type === 'column') expect(result.match(/first|second/g)).toEqual(['first', 'second']);
      }
    }
  });
}
