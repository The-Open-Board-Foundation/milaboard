import { expect, test } from 'bun:test';
import { convertMilaboardArchive } from './milaboardArchive';
import { getNoteContent, getNoteText } from './noteContent';

test('imports plain note text when no browser parser is available', () => {
  const result = convertMilaboardArchive({ format: 'milaboard-archive', schemaVersion: 1, board: { items: [{ id: 'n', type: 'note', data: { text: 'Imported note' } }] } });
  expect(getNoteText(result.items[0].data)).toBe('Imported note');
});

test('rejects an invalid archive', () => {
  expect(() => convertMilaboardArchive({})).toThrow('Invalid Milaboard archive');
});

test('converts HTML headings, safe links, and lists when a DOM parser is available', () => {
  if (typeof DOMParser === 'undefined') return;
  const result = convertMilaboardArchive({ format: 'milaboard-archive', schemaVersion: 1, board: { items: [{
    id: 'n', type: 'note', data: { html: '<h1>One</h1><h3>Three</h3><h6>Six</h6><p><a href="https://example.com">safe</a> <a href="javascript:alert(1)">bad</a></p><ul><li>First</li><li>Second</li></ul>' }
  }] } });
  const content: Array<{ type: string; attrs?: { level: number }; content?: Array<{ marks?: unknown }> }> = getNoteContent(result.items[0].data)!.content as Array<{ type: string; attrs?: { level: number }; content?: Array<{ marks?: unknown }> }>;
  expect(content.filter((node) => node.type === 'heading').map((node) => node.attrs?.level)).toEqual([1, 2, 2]);
  expect(content[3].content?.[0].marks).toContainEqual({ type: 'link', attrs: { href: 'https://example.com' } });
  expect(content[3].content?.[2].marks).toBeUndefined();
  expect(content[4].type).toBe('bulletList');
});

test('resolves shortcut targets independently of item ordering and frees dangling arrow ends', () => {
  const archive = { format: 'milaboard-archive', schemaVersion: 1, board: { id: 'root', title: 'Root', items: [
    { id: 'shortcut', type: 'shortcut', data: { title: 'Child', childBoardId: 'child' } },
    { id: 'arrow', type: 'arrow', x: 0, y: 0, data: { startItemId: 'gone', endItemId: 'gone-too' } },
    { id: 'board', type: 'board', data: { title: 'Child', childBoardId: 'child' } }
  ] }, boards: { child: { id: 'child', title: 'Child board', items: [{ id: 'inside', type: 'note', data: { text: 'inside' } }] } } };
  const result = convertMilaboardArchive(archive);
  const shortcut = result.items.find((item) => item.type === 'shortcut');
  const childBoardItem = result.items.find((item) => item.type === 'board');
  expect((shortcut?.data as { targetBoardId?: unknown })?.targetBoardId).toBe(childBoardItem?.id);
  const arrow = result.items.find((item) => item.type === 'arrow');
  expect(arrow?.data).toMatchObject({ startId: null, endId: null });
  expect((arrow?.data as { startPoint?: unknown })?.startPoint).toBeTruthy();
  expect((arrow?.data as { endPoint?: unknown })?.endPoint).toBeTruthy();
  const nested = convertMilaboardArchive({ ...archive, board: { ...archive.board, items: [archive.board.items[2]] } });
  expect(nested.childBoards).toHaveLength(1);
  expect(nested.childBoards[0].items.map((item) => (item.data as { content: { content: { content: { text: string }[] }[] } }).content.content[0].content[0].text)).toEqual(['inside']);
});
