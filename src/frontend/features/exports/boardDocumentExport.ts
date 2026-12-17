import { getBoardTitle, getColumnTitle } from '../../../shared/domain/containerContent';
import { itemSection, SECTION_CANVAS } from '../../../shared/domain/itemSections';
import { getTodoTaskText } from '../../../shared/domain/todoContent';
import { markdownLink, noteToMarkdown, noteToPlainText, escapeMarkdownText } from '../../../shared/domain/noteTextExport';
import { evaluateTableFormulas } from '../../../cards/table/tableFormulaEngine';
import { getTableCellValue } from '../../../cards/table/tableCellValues';
import { formatTableCellValue } from '../../../cards/table/tableCellFormatting';
import { getColorSwatchValueText } from '../../../shared/domain/itemText';
import { getLinkCaptionContent, hasLinkCaption } from '../../../shared/domain/linkContent';
import { MAX_EXPORT_OUTPUT_BYTES } from './collectExportBoards';

const clean = (value: any) => typeof value === 'string' ? value.trim() : '';
const boardTitle = (board: any) => clean(getBoardTitle(board?.title));
const itemTitle = (item: any) => clean(item?.type === 'column' ? getColumnTitle(item?.data?.title) : getBoardTitle(item?.data?.label));
const markdownHeading = (title: any, level: any) => `${'#'.repeat(Math.min(6, Math.max(1, level)))} ${escapeMarkdownText(title)}`;
const orderItems = (items: any) => (Array.isArray(items) ? items : [])
  .map((item, index) => ({ item, index }))
  .filter(({ item }: any) => item && itemSection(item) === SECTION_CANVAS)
  .sort((left, right) => {
    const xDelta = (Number.isFinite(left.item.x) ? left.item.x : 0) - (Number.isFinite(right.item.x) ? right.item.x : 0);
    const yDelta = (Number.isFinite(left.item.y) ? left.item.y : 0) - (Number.isFinite(right.item.y) ? right.item.y : 0);
    return xDelta || yDelta || left.index - right.index;
  })
  .map(({ item }: any) => item);

const listLines = (item: any, format: any) => {
  const lines: any[] = [];
  let bytes = 0;
  for (const task of Array.isArray(item.data?.tasks) ? item.data.tasks : []) {
    const text = format === 'markdown'
      ? noteToMarkdown({ content: task?.content })
      : getTodoTaskText(task);
    const marker = format === 'markdown'
      ? (task?.completed ? '- [x] ' : '- [ ] ')
      : (task?.completed ? '[x] ' : '[ ] ');
    const depth = Number.isSafeInteger(task?.depth) && task.depth > 0 ? '  '.repeat(task.depth) : '';
    const continuation = ' '.repeat(depth.length + marker.length);
    const line = text.split('\n').map((part: any, index: any) => `${index === 0 ? depth + marker : continuation}${part}`).join('\n');
    bytes += new TextEncoder().encode(line).byteLength;
    if (bytes > MAX_EXPORT_OUTPUT_BYTES) throw new RangeError('This document exceeds the 10 MiB export limit.');
    lines.push(line);
  }
  return lines;
};

const tableText = (data: any, format: any) => {
  const rows = Array.isArray(data?.rows) ? data.rows : [];
  const columns = Array.isArray(data?.columns) ? data.columns : [];
  if (!rows.length || !columns.length) return '';
  let formulas;
  try { formulas = evaluateTableFormulas(data); }
  catch (error: any) { throw new TypeError('A table is invalid and cannot be exported.', { cause: error }); }
  const matrix = rows.map((row: any) => columns.map((column: any) => {
    const cell = data.cells?.[row.id]?.[column.id] || {};
    const value = getTableCellValue(cell, formulas?.[row.id]?.[column.id]);
    const text = formatTableCellValue(cell, value);
    return format === 'markdown'
      ? escapeMarkdownText(text).replace(/\r?\n/g, '<br>')
      : text.replace(/\t/g, ' ').replace(/\r?\n/g, ' ');
  }));
  if (format === 'text') return matrix.map((row: any) => row.join('\t')).join('\n');
  const separator = columns.map(() => '---');
  return [
    `| ${matrix[0].join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
    ...matrix.slice(1).map((row: any) => `| ${row.join(' | ')} |`)
  ].join('\n');
};

function linkBody(data: any, format: string) {
  const title = clean(data.title) || clean(data.label) || clean(data.url);
  const description = clean(data.description);
  const captionContent = data.showCaption === false ? null : getLinkCaptionContent(data);
  const hasCaption = hasLinkCaption(data);
  if (format === 'markdown') {
    const linked = data.url ? markdownLink(title || data.url, data.url) : escapeMarkdownText(title);
    const caption = hasCaption
      ? (captionContent ? noteToMarkdown({ content: captionContent }) : '')
      : (data.showCaption === false ? '' : (description ? escapeMarkdownText(description) : ''));
    return [linked, caption].filter(Boolean).join('\n\n');
  }
  const caption = hasCaption
    ? (captionContent ? noteToPlainText({ content: captionContent }) : '')
    : (data.showCaption === false ? '' : description);
  return [title, caption].filter(Boolean).join('\n');
}

const captionText = (content: any, format: string) => format === 'markdown' ? noteToMarkdown({ content }) : noteToPlainText({ content });

const explicitCaption = (data: any, format: string) => (data.showCaption === true && data.caption
  ? captionText(data.caption, format)
  : '');

const ITEM_BODIES: Record<string, (data: any, format: string) => string> = {
  note: (data, format) => (format === 'markdown' ? noteToMarkdown(data) : noteToPlainText(data)),
  link: linkBody,
  table: (data, format) => {
    const caption = data.caption ? captionText(data.caption, format) : '';
    return [caption, tableText(data, format)].filter(Boolean).join('\n\n');
  },
  color: (data, format) => [explicitCaption(data, format), getColorSwatchValueText(data)].filter(Boolean).join('\n\n'),
  file: (data, format) => {
    const title = clean(data.title) || clean(data.label) || 'File';
    const label = format === 'markdown' ? `File: ${escapeMarkdownText(title)}` : `File: ${title}`;
    return [label, explicitCaption(data, format)].filter(Boolean).join('\n\n');
  },
};
ITEM_BODIES.document = ITEM_BODIES.note;

const itemBody = (item: any, format: any) => {
  const data = item?.data || {};
  return Object.hasOwn(ITEM_BODIES, item.type) ? ITEM_BODIES[item.type](data, format) : '';
};

const ensureOutputSize = (value: any) => {
  if (new TextEncoder().encode(value).byteLength > MAX_EXPORT_OUTPUT_BYTES) {
    throw new RangeError('This document exceeds the 10 MiB export limit.');
  }
  return value;
};
const joinWithinLimit = (parts: any) => {
  let byteCount = 0;
  for (const part of parts) {
    byteCount += new TextEncoder().encode(part).byteLength;
    if (byteCount > MAX_EXPORT_OUTPUT_BYTES) throw new RangeError('This document exceeds the 10 MiB export limit.');
  }
  return parts.join('\n\n');
};

const renderBoard = (board: any, boards: any, format: any, state: any, titleOverride?: any) => {
  if (!board) return '';
  const title = clean(titleOverride) || boardTitle(board);
  if (state.active.has(board.boardId) || state.emitted.has(board.boardId)) {
    return format === 'markdown' ? markdownHeading(title, 1) : title;
  }
  state.active.add(board.boardId);
  state.emitted.add(board.boardId);
  const parts = [
    format === 'markdown' ? markdownHeading(title, 1) : title,
  ];
  for (const item of orderItems(board.items)) {
    const rendered = renderItem(item, boards, format, 3, state);
    if (rendered) parts.push(rendered);
  }
  state.active.delete(board.boardId);
  return ensureOutputSize(joinWithinLimit(parts.filter(Boolean)));
};

function renderItemBody(item: any, format: string, headingLevel: number) {
  const body = itemBody(item, format);
  if (item.type === 'document') {
    const title = clean(item.data?.title);
    const heading = title
      ? (format === 'markdown' ? markdownHeading(title, headingLevel) : title)
      : '';
    return [heading, body].filter(Boolean).join('\n\n');
  }
  if (!body) return '';
  if (item.type === 'table' && clean(item.data?.title)) {
    return [format === 'markdown' ? markdownHeading(clean(item.data.title), headingLevel) : clean(item.data.title), body]
      .filter(Boolean).join('\n\n');
  }
  return body;
}

function renderTodo(item: any, format: string, headingLevel: number) {
  const tasks = listLines(item, format).join('\n');
  const title = clean(item.data?.title);
  if (item.data?.showTitle === true && title) {
    return [format === 'markdown' ? markdownHeading(title, headingLevel) : title, tasks].filter(Boolean).join('\n\n');
  }
  return tasks;
}

const renderColumn = (item: any, boards: any, format: any, headingLevel: any, state: any) => {
  const title = itemTitle(item);
  const children = (Array.isArray(item.data?.cards) ? item.data.cards : [])
    .map((card: any) => renderItem(card, boards, format, headingLevel, state)).filter(Boolean);
  return joinWithinLimit([format === 'markdown' ? markdownHeading(title, 2) : title, ...children]);
};

const renderBoardReference = (item: any, boards: any, format: any, state: any) => {
  const child = item.type === 'board' ? boards.get(item.id) : null;
  if (child) return renderBoard(child, boards, format, state, item.data?.label);
  const title = itemTitle(item);
  return format === 'markdown' ? markdownHeading(title, 1) : title;
};

const SKIPPED_EXPORT_TYPES = ['comment', 'arrow', 'draw'];

function renderItem(item: any, boards: any, format: any, headingLevel: any, state: any): string {
  if (!item || itemSection(item) !== SECTION_CANVAS || SKIPPED_EXPORT_TYPES.includes(item.type)) return '';
  if (item.type === 'column') return renderColumn(item, boards, format, headingLevel, state);
  if (item.type === 'todo') return renderTodo(item, format, headingLevel);
  if (item.type === 'board' || item.type === 'shortcut') return renderBoardReference(item, boards, format, state);
  return renderItemBody(item, format, headingLevel);
}

/** Serialize a board map using canonical item content. Does not mutate its input. */
export const serializeBoardDocument = ({ rootBoardId, boards }: any, format: any) => {
  if (format !== 'markdown' && format !== 'text') throw new TypeError('Export format must be markdown or text.');
  if (!(boards instanceof Map) || typeof rootBoardId !== 'string') throw new TypeError('Board export data is invalid.');
  const root = boards.get(rootBoardId);
  if (!root) throw new TypeError('The current board is not available for export.');
  const output = renderBoard(root, boards, format, { active: new Set<any>(), emitted: new Set<any>() }).trim();
  const document = `${output}\n`;
  return ensureOutputSize(document);
};
