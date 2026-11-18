import * as docx from 'docx';
import { getBoardTitle, getColumnTitle } from '../../../shared/domain/containerContent';
import { getNoteContent } from '../../../shared/domain/noteContent';
import { isSafeNoteLink } from '../../../shared/domain/noteContent';
import { itemSection, SECTION_CANVAS } from '../../../shared/domain/itemSections';
import { getTodoTaskContent } from '../../../shared/domain/todoContent';
import { MAX_EXPORT_OUTPUT_BYTES } from './collectExportBoards';
import { buildDocx } from './documentDocx';
import { getColorSwatchValueText } from '../../../shared/domain/itemText';
import { getLinkCaptionContent, hasLinkCaption } from '../../../shared/domain/linkContent';

const paragraph = (text: any, marks?: any) => ({ type: 'paragraph', content: text ? [{ type: 'text', text, ...(marks?.length ? { marks } : {}) }] : [] });
const heading = (text: any, level: any) => ({ type: 'heading', attrs: { level }, content: text ? [{ type: 'text', text }] : [] });
const noteBlocks = (data: any) => {
  const content = getNoteContent(data);
  if (!content) throw new TypeError('A note contains invalid content and cannot be exported.');
  return content.content;
};

const orderedCanvasItems = (items: any) => (Array.isArray(items) ? items : [])
  .map((item, index) => ({ item, index }))
  .filter(({ item }: any) => item && itemSection(item) === SECTION_CANVAS)
  .sort((left, right) => ((Number.isFinite(left.item.x) ? left.item.x : 0) - (Number.isFinite(right.item.x) ? right.item.x : 0))
    || ((Number.isFinite(left.item.y) ? left.item.y : 0) - (Number.isFinite(right.item.y) ? right.item.y : 0))
    || left.index - right.index)
  .map(({ item }: any) => item);

const tablePlaceholder = () => paragraph('Table element string placeholder');
const boardTitle = (board: any) => getBoardTitle(board?.title);
const itemTitle = (item: any) => item.type === 'column'
  ? getColumnTitle(item.data?.title)
  : getBoardTitle(item.data?.label);

const tableBlocks = () => {
  // Native Word export currently represents table items with this literal text.
  // Keep the observed behavior until a reference export establishes a table layout.
  return [tablePlaceholder()];
};

const pushItem = (item: any, boards: any, blocks: any, state: any) => {
  if (!item || itemSection(item) !== SECTION_CANVAS || ['comment', 'arrow', 'draw'].includes(item.type)) return;
  if (item.type === 'column') {
    blocks.push(heading(itemTitle(item), 2));
    for (const card of Array.isArray(item.data?.cards) ? item.data.cards : []) pushItem(card, boards, blocks, state);
    return;
  }
  if (item.type === 'board') {
    const child = boards.get(item.id);
    const cardTitle = typeof item.data?.label === 'string' && item.data.label.trim() ? item.data.label : undefined;
    pushBoard(child, boards, blocks, state, cardTitle || (!child ? itemTitle(item) : undefined));
    return;
  }
  if (item.type === 'shortcut') {
    blocks.push(heading(itemTitle(item), 1));
    return;
  }
  if (item.type === 'note') {
    blocks.push(...noteBlocks(item.data));
    return;
  }
  if (item.type === 'document') {
    if (item.data?.title) blocks.push(heading(item.data.title, 3));
    blocks.push(...noteBlocks(item.data));
    return;
  }
  if (item.type === 'todo') {
    const tasks = Array.isArray(item.data?.tasks) ? item.data.tasks : [];
    if (item.data?.showTitle === true && item.data.title) blocks.push(heading(item.data.title, 3));
    const content = tasks.map((task: any) => {
      const taskContent = getTodoTaskContent(task);
      if (!taskContent) throw new TypeError('A task contains invalid content and cannot be exported.');
      return {
        type: 'taskItem',
        attrs: { checked: task.completed === true, depth: Number.isSafeInteger(task.depth) ? Math.max(0, task.depth) : 0 },
        content: taskContent.content
      };
    });
    if (content.length) blocks.push({ type: 'taskList', content });
    return;
  }
  if (item.type === 'link') {
    const title = item.data?.title?.trim() || item.data?.label?.trim() || item.data?.url?.trim() || '';
    const url = item.data?.url;
    blocks.push(paragraph(title, url && isSafeNoteLink(url) ? [{ type: 'link', attrs: { href: url } }] : undefined));
    if (item.data?.showCaption !== false) {
      if (hasLinkCaption(item.data)) {
        const caption = getLinkCaptionContent(item.data);
        if (caption) blocks.push(...noteBlocks({ content: caption }));
      } else if (item.data?.description?.trim()) blocks.push(paragraph(item.data.description.trim()));
    }
    return;
  }
  if (item.type === 'table') {
    if (item.data?.title?.trim()) blocks.push(heading(item.data.title.trim(), 3));
    if (item.data?.caption) blocks.push(...noteBlocks({ content: item.data.caption }));
    blocks.push(...tableBlocks());
    return;
  }
  if (item.type === 'color') {
    if (item.data?.showCaption === true && item.data.caption) {
      blocks.push(...noteBlocks({ content: item.data.caption }));
    }
    const value = getColorSwatchValueText(item.data);
    if (value) blocks.push(paragraph(value));
    return;
  }
  if (item.type === 'file') {
    const title = item.data?.title?.trim() || item.data?.label?.trim() || 'File';
    blocks.push(paragraph(`File: ${title}`));
    if (item.data?.showCaption === true && item.data.caption) blocks.push(...noteBlocks({ content: item.data.caption }));
  }
};

const pushBoard = (board: any, boards: any, blocks: any, state: any, titleOverride?: any) => {
  if (!board) {
    if (titleOverride) blocks.push(heading(titleOverride, 1));
    return;
  }
  if (state.active.has(board.boardId) || state.emitted.has(board.boardId)) {
    blocks.push(heading(titleOverride || boardTitle(board), 1));
    return;
  }
  state.active.add(board.boardId);
  state.emitted.add(board.boardId);
  blocks.push(heading(titleOverride || boardTitle(board), 1));
  for (const item of orderedCanvasItems(board.items)) pushItem(item, boards, blocks, state);
  state.active.delete(board.boardId);
};

/** Build a Word document from the same bounded board map used by linear exports. */
export async function createBoardWordBlob(documentData: any) {
  const { rootBoardId, boards } = documentData || {};
  if (!(boards instanceof Map) || typeof rootBoardId !== 'string' || !boards.has(rootBoardId)) {
    throw new TypeError('Board export data is invalid.');
  }
  const blocks: any[] = [];
  pushBoard(boards.get(rootBoardId), boards, blocks, { active: new Set<any>(), emitted: new Set<any>() });
  const document = buildDocx({ type: 'doc', content: blocks.length ? blocks : [paragraph('')] }, docx, { boardTasks: true });
  const blob = await docx.Packer.toBlob(document);
  if (blob.size > MAX_EXPORT_OUTPUT_BYTES) throw new RangeError('This document exceeds the 10 MiB export limit.');
  return blob;
}
