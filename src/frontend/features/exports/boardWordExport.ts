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

function appendWordTodo(item: any, blocks: any) {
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
}

function appendWordLinkCaption(data: any, blocks: any) {
  if (data?.showCaption === false) return;
  if (hasLinkCaption(data)) {
    const caption = getLinkCaptionContent(data);
    if (caption) blocks.push(...noteBlocks({ content: caption }));
  } else if (data?.description?.trim()) blocks.push(paragraph(data.description.trim()));
}

function appendWordLink(item: any, blocks: any) {
  const title = item.data?.title?.trim() || item.data?.label?.trim() || item.data?.url?.trim() || '';
  const url = item.data?.url;
  blocks.push(paragraph(title, url && isSafeNoteLink(url) ? [{ type: 'link', attrs: { href: url } }] : undefined));
  appendWordLinkCaption(item.data, blocks);
}

function appendWordTable(item: any, blocks: any) {
  if (item.data?.title?.trim()) blocks.push(heading(item.data.title.trim(), 3));
  if (item.data?.caption) blocks.push(...noteBlocks({ content: item.data.caption }));
  blocks.push(...tableBlocks());
}

function appendWordCaption(item: any, blocks: any) {
  if (item.data?.showCaption === true && item.data.caption) blocks.push(...noteBlocks({ content: item.data.caption }));
}

function appendWordBoardReference(item: any, boards: any, blocks: any, state: any) {
  const child = boards.get(item.id);
  const cardTitle = typeof item.data?.label === 'string' && item.data.label.trim() ? item.data.label : undefined;
  pushBoard(child, boards, blocks, state, cardTitle || (!child ? itemTitle(item) : undefined));
}

type WordItemAppender = (item: any, boards: any, blocks: any, state: any) => void;

const WORD_ITEM_APPENDERS: Record<string, WordItemAppender> = {
  column: (item, boards, blocks, state) => {
    blocks.push(heading(itemTitle(item), 2));
    for (const card of Array.isArray(item.data?.cards) ? item.data.cards : []) pushItem(card, boards, blocks, state);
  },
  board: appendWordBoardReference,
  shortcut: (item, _boards, blocks) => { blocks.push(heading(itemTitle(item), 1)); },
  note: (item, _boards, blocks) => { blocks.push(...noteBlocks(item.data)); },
  document: (item, _boards, blocks) => {
    if (item.data?.title) blocks.push(heading(item.data.title, 3));
    blocks.push(...noteBlocks(item.data));
  },
  todo: (item, _boards, blocks) => appendWordTodo(item, blocks),
  link: (item, _boards, blocks) => appendWordLink(item, blocks),
  table: (item, _boards, blocks) => appendWordTable(item, blocks),
  color: (item, _boards, blocks) => {
    appendWordCaption(item, blocks);
    const value = getColorSwatchValueText(item.data);
    if (value) blocks.push(paragraph(value));
  },
  file: (item, _boards, blocks) => {
    const title = item.data?.title?.trim() || item.data?.label?.trim() || 'File';
    blocks.push(paragraph(`File: ${title}`));
    appendWordCaption(item, blocks);
  },
};

const pushItem: WordItemAppender = (item, boards, blocks, state) => {
  if (!item || itemSection(item) !== SECTION_CANVAS || ['comment', 'arrow', 'draw'].includes(item.type)) return;
  if (Object.hasOwn(WORD_ITEM_APPENDERS, item.type)) WORD_ITEM_APPENDERS[item.type](item, boards, blocks, state);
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
