import type { TableData, TableCell, ValidTableData } from './tableStructure';
import { createNoteContent, getNoteText } from './noteContent';
import { MAX_ITEM_DATA_BYTES } from './limits';
import {
  MAX_TABLE_CELLS,
  MAX_TABLE_CELL_TEXT_BYTES,
  MAX_TABLE_COLUMNS,
  MAX_TABLE_ROWS,
  TABLE_DEFAULT_COLUMN_WIDTH,
  patchTableCells,
  validateTableContent
} from './tableContent';
import { expandTableToSize } from './tableStructure';
import { MAX_TABLE_FORMULA_LENGTH } from './tableFormulaLimits';
import { shiftFormulaReferences } from './tableReferences';
import { replaceTableCellText, withTableCellContent } from './tableTextStyle';

export const TABLE_CLIPBOARD_TYPE = 'milaboard/table-cells';
export const TABLE_CLIPBOARD_VERSION = 1;

const utf8Length = (value: string) => new TextEncoder().encode(value).byteLength;
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const cellText = (cell: TableCell) => cell?.content ? getNoteText({ content: cell.content }) : '';

const requireValidTable: (table: TableData) => asserts table is ValidTableData = (table) => {
  const error = validateTableContent(table);
  if (error) throw new TypeError(error);
};

const validateSelection = (table: ValidTableData, selection: { startRow: number; startColumn: number; endRow?: number; endColumn?: number }) => {
  const tableError = validateTableContent(table);
  if (tableError) throw new TypeError(tableError);
  const { startRow, startColumn, endRow = startRow, endColumn = startColumn } = selection || {};
  if (![startRow, startColumn, endRow, endColumn].every(Number.isSafeInteger)
      || startRow < 0 || startColumn < 0 || endRow < startRow || endColumn < startColumn
      || endRow >= table.rows.length || endColumn >= table.columns.length) {
    throw new RangeError('Table selection is outside the table.');
  }
  const rowCount = endRow - startRow + 1;
  const columnCount = endColumn - startColumn + 1;
  if (rowCount * columnCount > MAX_TABLE_CELLS) throw new RangeError('Table selection is too large.');
  return { startRow, startColumn, rowCount, columnCount };
};

const serializeTsvCell = (value: string) => /[\t\r\n"]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

const validateMatrix = (matrix: unknown, rowCount: number, columnCount: number) => {
  if (!Array.isArray(matrix) || matrix.length !== rowCount || rowCount < 1
      || rowCount > MAX_TABLE_ROWS || columnCount < 1 || columnCount > MAX_TABLE_COLUMNS
      || rowCount * columnCount > MAX_TABLE_CELLS) {
    throw new TypeError('Table clipboard dimensions are invalid.');
  }
  const rows = Array.from({ length: rowCount }, (_, index) => ({ id: `r${index}` }));
  const columns = Array.from({ length: columnCount }, (_, index) => ({ id: `c${index}`, width: TABLE_DEFAULT_COLUMN_WIDTH }));
  const cells = Object.create(null);
  matrix.forEach((row, rowIndex) => {
    if (!Array.isArray(row) || row.length !== columnCount) throw new TypeError('Table clipboard rows are invalid.');
    const cellRow = Object.create(null);
    row.forEach((cell, columnIndex) => {
      if (!isRecord(cell)) throw new TypeError('A table clipboard cell is invalid.');
      if (Object.keys(cell).length) cellRow[`c${columnIndex}`] = cell;
    });
    if (Object.keys(cellRow).length) cells[`r${rowIndex}`] = cellRow;
  });
  const error = validateTableContent({ rows, columns, cells });
  if (error) throw new TypeError(error);
};

export const validateInternalTableClipboard = (payload: unknown) => {
  if (!isRecord(payload) || Object.keys(payload).some(key => !['type', 'version', 'sourceRow', 'sourceColumn', 'rowCount', 'columnCount', 'cells'].includes(key))
      || payload.type !== TABLE_CLIPBOARD_TYPE || payload.version !== TABLE_CLIPBOARD_VERSION
      || typeof payload.sourceRow !== 'number' || !Number.isSafeInteger(payload.sourceRow) || payload.sourceRow < 0 || payload.sourceRow >= MAX_TABLE_ROWS
      || typeof payload.sourceColumn !== 'number' || !Number.isSafeInteger(payload.sourceColumn) || payload.sourceColumn < 0 || payload.sourceColumn >= MAX_TABLE_COLUMNS
      || typeof payload.rowCount !== 'number' || !Number.isSafeInteger(payload.rowCount) || payload.rowCount < 1 || payload.rowCount > MAX_TABLE_ROWS
      || typeof payload.columnCount !== 'number' || !Number.isSafeInteger(payload.columnCount) || payload.columnCount < 1 || payload.columnCount > MAX_TABLE_COLUMNS
      || payload.sourceRow + payload.rowCount > MAX_TABLE_ROWS
      || payload.sourceColumn + payload.columnCount > MAX_TABLE_COLUMNS
      || payload.rowCount * payload.columnCount > MAX_TABLE_CELLS) {
    throw new TypeError('Internal table clipboard data is invalid.');
  }
  validateMatrix(payload.cells, payload.rowCount, payload.columnCount);
  let serialized;
  try { serialized = JSON.stringify(payload); }
  catch { throw new TypeError('Internal table clipboard data is invalid.'); }
  if (typeof serialized !== 'string' || utf8Length(serialized) > MAX_ITEM_DATA_BYTES) {
    throw new RangeError('Internal table clipboard data is too large.');
  }
  return payload as typeof payload & { sourceRow: number; sourceColumn: number; rowCount: number; columnCount: number; cells: TableCell[][] };
};

/** Parse bounded plain TSV. Quoted cells support escaped quotes and line breaks. */
const readTsvQuotedCharacter = (character: string, next: string | undefined) => {
  if (character !== '"') return { value: character, skip: 0, closed: false };
  return next === '"' ? { value: '"', skip: 1, closed: false } : { value: '', skip: 0, closed: true };
};

const isTsvDelimiter = (character: string) => ['\t', '\r', '\n'].includes(character);

const padTsvMatrix = (matrix: TableCell[][]) => {
  const columnCount = matrix.reduce((count, current) => Math.max(count, current.length), 0);
  if (columnCount < 1 || columnCount > MAX_TABLE_COLUMNS || matrix.length * columnCount > MAX_TABLE_CELLS) {
    throw new RangeError('Clipboard table dimensions exceed the supported limits.');
  }
  for (const current of matrix) while (current.length < columnCount) current.push({});
  validateMatrix(matrix, matrix.length, columnCount);
  return matrix;
};

export const parseTableTsv = (text: unknown) => {
  if (typeof text !== 'string' || utf8Length(text) > MAX_ITEM_DATA_BYTES) {
    throw new RangeError('Clipboard text is invalid or too large.');
  }
  const matrix: TableCell[][] = [];
  let row: TableCell[] = [];
  let field = '';
  let inQuotes = false;
  let afterQuote = false;
  let endedRow = false;
  const appendField = () => {
    if (utf8Length(field) > MAX_TABLE_CELL_TEXT_BYTES) throw new RangeError('A clipboard cell is too large.');
    row.push(field === '' ? {} : { content: createNoteContent(field) });
    field = '';
    afterQuote = false;
    if (row.length > MAX_TABLE_COLUMNS || (matrix.length + 1) * row.length > MAX_TABLE_CELLS) {
      throw new RangeError('Clipboard table dimensions exceed the supported limits.');
    }
  };
  const appendRow = () => {
    appendField();
    matrix.push(row);
    row = [];
    endedRow = true;
    if (matrix.length > MAX_TABLE_ROWS) throw new RangeError('Clipboard table dimensions exceed the supported limits.');
  };

  const finish = () => {
    if (inQuotes) throw new TypeError('A quoted clipboard cell is not closed.');
    if (!endedRow || row.length || field || afterQuote || matrix.length === 0) {
      appendField();
      matrix.push(row);
    }
    return padTsvMatrix(matrix);
  };

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (inQuotes) {
      const quoted = readTsvQuotedCharacter(character, text[index + 1]);
      field += quoted.value;
      index += quoted.skip;
      afterQuote = quoted.closed;
      inQuotes = !quoted.closed;
      endedRow = false;
      continue;
    }
    if (afterQuote && !isTsvDelimiter(character)) throw new TypeError('Quoted clipboard cells have invalid trailing text.');
    if (character === '"' && field === '' && !afterQuote) {
      inQuotes = true;
      endedRow = false;
    } else if (character === '\t') {
      appendField();
      endedRow = false;
    } else if (character === '\r' || character === '\n') {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      appendRow();
    } else {
      field += character;
      endedRow = false;
    }
  }
  return finish();
};

const replaceFormulaContent = (cell: TableCell, rowDelta: number, columnDelta: number) => {
  if (cell?.type === 'text') return cell;
  const text = cellText(cell);
  if (!text.startsWith('=')) return cell;
  if (text.length - 1 > MAX_TABLE_FORMULA_LENGTH) throw new RangeError('A copied formula exceeds the supported length.');
  const shifted = shiftFormulaReferences(text, { rowDelta, colDelta: columnDelta });
  if (shifted === text) return cell;
  const doc = cell.content as { content?: { type?: string; content?: { type?: string; text?: string }[] }[] };
  if (doc.content?.length === 1 && doc.content[0]?.type === 'paragraph'
      && doc.content[0].content?.length === 1 && doc.content[0].content[0]?.type === 'text') {
    const content = { ...doc, content: [{ ...doc.content[0], content: [{ ...doc.content[0].content[0], text: shifted }] }] };
    return withTableCellContent({ ...cell, content }, content);
  }
  return replaceTableCellText(cell, shifted);
};

/** Copy a rectangular cell selection as plain TSV plus a validated internal rich-cell payload. */
export const copyTableSelection = (table: TableData,
  selection: { startRow: number; startColumn: number; endRow?: number; endColumn?: number },
  getPlainText?: (cell: TableCell, rowId: string, columnId: string) => string
) => {
  requireValidTable(table);
  const { startRow, startColumn, rowCount, columnCount } = validateSelection(table, selection);
  const cells: TableCell[][] = [];
  const textRows: string[] = [];
  for (let rowOffset = 0; rowOffset < rowCount; rowOffset += 1) {
    const cellRow: TableCell[] = [];
    const textRow: string[] = [];
    for (let columnOffset = 0; columnOffset < columnCount; columnOffset += 1) {
      const rowId = table.rows[startRow + rowOffset].id;
      const columnId = table.columns[startColumn + columnOffset].id;
      const cell = table.cells?.[rowId]?.[columnId] || {};
      const copy = structuredClone(cell);
      cellRow.push(copy);
      textRow.push(serializeTsvCell(getPlainText ? getPlainText(cell, rowId, columnId) : cellText(cell)));
    }
    cells.push(cellRow);
    textRows.push(textRow.join('\t'));
  }
  const internal = {
    type: TABLE_CLIPBOARD_TYPE,
    version: TABLE_CLIPBOARD_VERSION,
    sourceRow: startRow,
    sourceColumn: startColumn,
    rowCount,
    columnCount,
    cells
  };
  validateInternalTableClipboard(internal);
  const text = textRows.join('\n');
  if (utf8Length(text) > MAX_ITEM_DATA_BYTES) throw new RangeError('Copied table text is too large.');
  return { text, internal };
};

/** Convert plain clipboard text to cells without creating formulas. */
export const createTableValuesClipboard = (text: string) => {
  const cells = parseTableTsv(text).map(row => row.map(cell =>
    cellText(cell).startsWith('=') ? { ...cell, type: 'text' } : cell));
  return {
    text,
    internal: {
      type: TABLE_CLIPBOARD_TYPE,
      version: TABLE_CLIPBOARD_VERSION,
      sourceRow: 0,
      sourceColumn: 0,
      rowCount: cells.length,
      columnCount: cells[0].length,
      cells
    }
  };
};

/** Paste and tile clipboard cells within a selected rectangle, growing the grid when needed. */
const readTableClipboard = (clipboard: unknown) => {
  let matrix;
  let internal = null;
  if (typeof clipboard === 'string') matrix = parseTableTsv(clipboard);
  else if (isRecord(clipboard) && Object.keys(clipboard).every(key => ['text', 'internal'].includes(key))
      && typeof clipboard.text === 'string' && utf8Length(clipboard.text) <= MAX_ITEM_DATA_BYTES
      && Object.hasOwn(clipboard, 'internal') && clipboard.internal !== null) {
    internal = validateInternalTableClipboard(clipboard.internal);
    matrix = internal.cells;
  } else if (isRecord(clipboard) && Object.keys(clipboard).every((key): boolean => key === 'text')
      && typeof clipboard.text === 'string') matrix = parseTableTsv(clipboard.text);
  else throw new TypeError('Table clipboard data is invalid.');
  return { matrix, internal };
};

const validPasteAxis = (start: number, end: number, length: number) =>
  Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && end >= start && end < length;

export const pasteTableClipboard = (table: TableData, clipboard: unknown, destination: { row: number; column: number; endRow?: number; endColumn?: number }) => {
  requireValidTable(table);
  const { row, column, endRow = row, endColumn = column } = destination || {};
  if (!validPasteAxis(row, endRow, table.rows.length) || !validPasteAxis(column, endColumn, table.columns.length)) {
    throw new RangeError('Table paste destination is outside the table.');
  }

  const { matrix, internal } = readTableClipboard(clipboard);
  const rowCount = matrix.length;
  const columnCount = matrix[0]?.length || 0;
  if (!rowCount || !columnCount) {
    throw new RangeError('Clipboard cells do not fit at the destination.');
  }
  const outputRows = Math.max(endRow - row + 1, rowCount);
  const outputColumns = Math.max(endColumn - column + 1, columnCount);
  if (outputRows * outputColumns > MAX_TABLE_CELLS) throw new RangeError('Pasted table cells exceed the supported limit.');
  const expanded = expandTableToSize(table, Math.max(table.rows.length, row + outputRows),
    Math.max(table.columns.length, column + outputColumns));
  const patches: { rowId: string; columnId: string; replace: boolean; patch: TableCell }[] = [];
  for (let rowOffset = 0; rowOffset < outputRows; rowOffset += 1) {
    for (let columnOffset = 0; columnOffset < outputColumns; columnOffset += 1) {
      const sourceRow = rowOffset % rowCount;
      const sourceColumn = columnOffset % columnCount;
      const sourceCell = matrix[sourceRow][sourceColumn];
      const patch = internal ? replaceFormulaContent(sourceCell,
        row + rowOffset - (internal.sourceRow + sourceRow),
        column + columnOffset - (internal.sourceColumn + sourceColumn))
        : structuredClone(sourceCell);
      patches.push({
        rowId: expanded.rows[row + rowOffset].id,
        columnId: expanded.columns[column + columnOffset].id,
        replace: true,
        patch
      });
    }
  }
  return patchTableCells(expanded, patches);
};

/** Clear selected content but keep cell types and formatting. Checkboxes become FALSE. */
export const clearTableSelection = (table: TableData, selection: { startRow: number; startColumn: number; endRow?: number; endColumn?: number }) => {
  requireValidTable(table);
  const { startRow, startColumn, rowCount, columnCount } = validateSelection(table, selection);
  const patches: { rowId: string; columnId: string; replace: boolean; patch: TableCell }[] = [];
  for (let rowOffset = 0; rowOffset < rowCount; rowOffset += 1) {
    for (let columnOffset = 0; columnOffset < columnCount; columnOffset += 1) {
      const rowId = table.rows[startRow + rowOffset].id;
      const columnId = table.columns[startColumn + columnOffset].id;
      const cell = table.cells?.[rowId]?.[columnId] || {};
      const value = cell.type === 'checkbox' ? 'FALSE' : '';
      const currentText = cell.content ? cellText(cell) : (cell.type === 'checkbox' ? 'FALSE' : '');
      if (currentText === value) continue;
      patches.push({ rowId, columnId, replace: true, patch: replaceTableCellText(cell, value) });
    }
  }
  return patchTableCells(table, patches);
};
