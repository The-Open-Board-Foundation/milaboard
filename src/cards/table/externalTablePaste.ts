import { createNoteContent, getNoteText, validateNoteContent } from '../../shared/domain/noteContent';
import {
  createTableContent,
  MAX_TABLE_CELLS,
  MAX_TABLE_CELL_TEXT_BYTES,
  MAX_TABLE_COLUMNS,
  MAX_TABLE_ROWS,
  TABLE_HEADER_BACKGROUND,
  validateTableContent
} from '../../shared/domain/tableContent';
import { MAX_ITEM_DATA_BYTES } from '../../shared/domain/limits';
import { parsePastedNoteHTML } from '../../frontend/features/notes/noteEditorSchema';

const utf8Length = (value: any) => new TextEncoder().encode(value).byteLength;
const normalizeCellText = (value: any) => value.replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n');
const CELL_BLOCK_TAGS = new Set<any>(['ADDRESS', 'BLOCKQUOTE', 'DIV', 'LI', 'OL', 'P', 'PRE', 'UL']);

function getDirectTableRows(table: any) {
  const rows: any[] = [];
  for (const child of table.children) {
    if (child.tagName === 'TR') rows.push(child);
    else if (['THEAD', 'TBODY', 'TFOOT'].includes(child.tagName)) {
      rows.push(...Array.from(child.children).filter((element: any) => element.tagName === 'TR'));
    }
  }
  return rows;
}

function getNestedTableText(table: any): any {
  return getDirectTableRows(table).map(row => Array.from(row.cells || [])
    .map(cell => getCellNodeText(cell)).join(' | ')).join('\n');
}

function getCellNodeText(node: any): any {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  if (node.tagName === 'TABLE') return getNestedTableText(node);
  if (node.tagName === 'BR') return '\n';
  const block = CELL_BLOCK_TAGS.has(node.tagName);
  let text = block ? '\n' : '';
  for (const child of node.childNodes) text += getCellNodeText(child);
  return block && text && !text.endsWith('\n') ? `${text}\n` : text;
}

function needsNestedTableBreak(node: any, edge: any) {
  if (!node) return false;
  const text = getCellNodeText(node);
  if (!text.trim()) return false;
  if (node.nodeType === Node.ELEMENT_NODE
    && (node.tagName === 'BR' || CELL_BLOCK_TAGS.has(node.tagName))) return false;
  const boundaryCharacter = edge === 'before' ? text.at(-1) : text[0];
  return !/\s/u.test(boundaryCharacter || '');
}

function replaceNestedTablesWithText(element: any) {
  const nestedTables = Array.from<any>(element.querySelectorAll('table')).reverse();
  for (const table of nestedTables) {
    const lines = getNestedTableText(table).split('\n');
    const fragment = table.ownerDocument.createDocumentFragment();
    const parent = table.parentNode;
    const previous = table.previousSibling;
    const next = table.nextSibling;
    if (needsNestedTableBreak(previous, 'before')) {
      parent.insertBefore(table.ownerDocument.createElement('br'), table);
    }
    lines.forEach((line: any, index: any) => {
      if (index) fragment.appendChild(table.ownerDocument.createElement('br'));
      if (line) fragment.appendChild(table.ownerDocument.createTextNode(line));
    });
    table.replaceWith(fragment);
    if (needsNestedTableBreak(next, 'after')) {
      parent.insertBefore(table.ownerDocument.createElement('br'), next);
    }
  }
}

function cleanCell(cell: any) {
  const safeCell = cell.cloneNode(true);
  safeCell.querySelectorAll('script, style, noscript, template, iframe, object, embed, svg, math, img, video, audio, canvas')
    .forEach((node: any) => node.remove());
  replaceNestedTablesWithText(safeCell);
  let text = '';
  const visit = (node: any) => {
    if (node.nodeType === Node.TEXT_NODE) { text += node.nodeValue || ''; return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.tagName === 'BR') { text += '\n'; return; }
    const block = CELL_BLOCK_TAGS.has(node.tagName);
    if (block && text && !text.endsWith('\n')) text += '\n';
    for (const child of node.childNodes) visit(child);
    if (block && text && !text.endsWith('\n')) text += '\n';
  };
  visit(safeCell);
  return { html: safeCell.innerHTML, text: normalizeCellText(text).replace(/\n{3,}/g, '\n\n').trim() };
}

function fillPasteGrid(grid: any[][], rowIndex: number, columnIndex: number, rowSpan: number, right: number, html: string, text: string) {
  const source = { html, text };
  for (let coveredRow = rowIndex; coveredRow < rowIndex + rowSpan; coveredRow += 1) {
    for (let coveredColumn = columnIndex; coveredColumn < right; coveredColumn += 1) {
      if (grid[coveredRow][coveredColumn] !== undefined) return false;
      grid[coveredRow][coveredColumn] = coveredRow === rowIndex && coveredColumn === columnIndex ? source : null;
    }
  }
  return true;
}

function readSpan(cell: any, name: any) {
  const raw = cell.getAttribute(name);
  if (raw === null) return 1;
  if (!/^\d+$/.test(raw.trim())) return null;
  const span = Number(raw);
  return Number.isSafeInteger(span) && span > 0 ? span : null;
}

function placePasteRow(grid: any[][], rowIndex: number, cells: any[], rowGroupEnd: number, columnCount: number) {
  let columnIndex = 0;
  for (const cell of cells) {
    const rowSpan = readSpan(cell, 'rowspan');
    const colSpan = readSpan(cell, 'colspan');
    if (rowSpan === null || colSpan === null || rowSpan > rowGroupEnd - rowIndex
      || colSpan > MAX_TABLE_COLUMNS) return null;

    while (grid[rowIndex][columnIndex] !== undefined) columnIndex += 1;
    const right = columnIndex + colSpan;
    if (right > MAX_TABLE_COLUMNS) return null;
    if ((Math.max(columnCount, right) * grid.length) > MAX_TABLE_CELLS) return null;
    const { html, text } = cleanCell(cell);
    if (utf8Length(text) > MAX_TABLE_CELL_TEXT_BYTES) return null;
    if (!fillPasteGrid(grid, rowIndex, columnIndex, rowSpan, right, html, text)) return null;
    columnIndex = right;
    columnCount = Math.max(columnCount, right);
  }
  return columnCount;
}

function getPasteGrid(rows: HTMLTableRowElement[]) {
  const grid = Array.from({ length: rows.length }, (): any => []);
  const rowGroupEnds = rows.map((row, index) => {
    let end = index + 1;
    while (end < rows.length && rows[end].parentElement === row.parentElement) end += 1;
    return end;
  });
  const emptyRows: any[] = [];
  let columnCount = 0;
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const cells = Array.from(rows[rowIndex].cells || []);
    if (!cells.length) {
      emptyRows.push(rowIndex);
      continue;
    }
    const nextCount = placePasteRow(grid, rowIndex, cells, rowGroupEnds[rowIndex], columnCount);
    if (nextCount === null) return null;
    columnCount = nextCount;
  }
  if (columnCount < 2) return null;
  if (emptyRows.some(rowIndex => Array.from({ length: columnCount }, (_, columnIndex) => (
    grid[rowIndex][columnIndex] !== undefined
  )).some(occupied => !occupied))) return null;

  return { grid, columnCount };
}

/** Parse a bounded HTML table for canvas paste. Unsupported tables use the normal text fallback. */
export function parseExternalHtmlTable(html: any) {
  if (typeof html !== 'string' || !html || typeof DOMParser === 'undefined'
    || utf8Length(html) > MAX_ITEM_DATA_BYTES) return null;

  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const allTables = Array.from(parsed.body.querySelectorAll('table'));
  const tables = allTables.filter(candidate => !candidate.parentElement?.closest('table'));
  if (tables.length !== 1) return null;
  const table = tables[0];
  const rows = getDirectTableRows(table);
  if (rows.length < 2 || rows.length > MAX_TABLE_ROWS) return null;

  const layout = getPasteGrid(rows);
  if (!layout) return null;
  const { grid, columnCount } = layout;
  return buildPastedTable(grid, columnCount);
}

function pastedCellContent(source: any) {
  const rich = /<\/?(?:strong|b|em|i|u|s|del|code|a|mark|span|br|p|div|h[1-6])\b/i.test(source.html)
    ? parsePastedNoteHTML(source.html) : null;
  const richText = rich && !validateNoteContent(rich) ? getNoteText({ content: rich }) : '';
  if (utf8Length(richText) > MAX_TABLE_CELL_TEXT_BYTES) return null;
  const content = richText.trim() ? rich : createNoteContent(source.text);
  if (validateNoteContent(content) || utf8Length(getNoteText({ content })) > MAX_TABLE_CELL_TEXT_BYTES) return null;
  return content;
}

function buildPastedTable(grid: any[][], columnCount: number) {
  const data = createTableContent({ rows: grid.length, columns: columnCount });
  const cellsByRow = Object.create(null);
  for (let rowIndex = 0; rowIndex < grid.length; rowIndex += 1) {
    const rowId = data.rows[rowIndex].id;
    const cellRow: Record<string, any> = {};
    for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
      const cellId = data.columns[columnIndex].id;
      const source = grid[rowIndex][columnIndex];
      const headerStyle = rowIndex === 0
        ? { backgroundColor: TABLE_HEADER_BACKGROUND, emptyBold: true }
        : {};
      if (!source || !source.text) {
        if (rowIndex === 0) cellRow[cellId] = headerStyle;
        continue;
      }

      const content = pastedCellContent(source);
      if (!content) return null;
      cellRow[cellId] = { ...headerStyle, content };
    }
    if (Object.keys(cellRow).length) cellsByRow[rowId] = cellRow;
  }
  data.cells = cellsByRow;
  return validateTableContent(data) ? null : data;
}
