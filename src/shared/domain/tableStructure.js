import { createId } from '../id.js';
import { adjustFormulaReferences } from './tableReferences.js';
import { createUniqueTableLocalIds } from './tableIds.js';
import {
  MAX_TABLE_CELLS,
  MAX_TABLE_COLUMNS,
  MAX_TABLE_ROWS,
  TABLE_NEW_COLUMN_WIDTH,
  TABLE_NEW_ROW_HEIGHT,
  TABLE_MAX_COLUMN_WIDTH,
  TABLE_MAX_ROW_HEIGHT,
  TABLE_MIN_COLUMN_WIDTH,
  TABLE_MIN_ROW_HEIGHT,
  validateTableContent
} from './tableContent.js';
import { getNoteText, validateNoteContent } from './noteContent.js';
import { getTableCellBold, getTableCellHighlight, getTableCellTextColor, replaceTableCellText } from './tableTextStyle.js';
import { areItemColorsEqual } from './itemColor.js';

const sameValue = (left, right) => Object.is(left, right);

const requireValidTable = data => {
  const error = validateTableContent(data);
  if (error) throw new TypeError(error);
};

const requireSafeRange = (index, count, length, { insertion = false, minimumLength = 0 } = {}) => {
  if (!Number.isSafeInteger(index) || index < 0 || index > length
      || !Number.isSafeInteger(count) || count < 1
      || (!insertion && index + count > length)
      || (insertion && index > length)
      || (!insertion && length - count < minimumLength)) {
    throw new RangeError('Table structure change is outside the supported range.');
  }
};

/** Rewrite formulas after a structural edit. Computed results are never stored. */
const adjustFormulas = (data, axis, index, count, operation) => {
  let nextCells = data.cells;
  let copiedRows = null;
  for (const [rowId, cells] of Object.entries(data.cells)) {
    for (const [columnId, cell] of Object.entries(cells)) {
      if (cell.type === 'text' || !cell.content) continue;
      const formula = getNoteText({ content: cell.content });
      if (!formula.startsWith('=')) continue;
      const adjusted = adjustFormulaReferences(formula, { axis, index, count, operation });
      if (sameValue(formula, adjusted)) continue;
      if (validateNoteContent(cell.content)) throw new TypeError('A table formula cannot be rewritten safely.');
      // Formulas are expressions, not rich prose. Normalize rewritten formulas
      // while retaining a uniform bold style on their scalar text.
      const replacement = replaceTableCellText(cell, adjusted);
      if (nextCells === data.cells) {
        nextCells = { ...data.cells };
        copiedRows = new Set();
      }
      if (!copiedRows.has(rowId)) {
        nextCells[rowId] = { ...nextCells[rowId] };
        copiedRows.add(rowId);
      }
      nextCells[rowId][columnId] = replacement;
    }
  }
  return nextCells;
};

const finishStructuralChange = (data, rows, columns, cells, axis, index, count, operation) => {
  const adjustedCells = adjustFormulas({ ...data, cells }, axis, index, count, operation);
  if (rows === data.rows && columns === data.columns && adjustedCells === data.cells) return data;
  const next = { ...data, rows, columns, cells: adjustedCells };
  const error = validateTableContent(next);
  if (error) throw new TypeError(error);
  return next;
};

const cellStyle = (data, rowId, columnId) => data.cells?.[rowId]?.[columnId] || {};

const getConsensusStyle = cells => {
  if (!cells.length) return {};
  const background = cells.map(cell => cell.backgroundColor ?? null);
  const backgroundSame = background.every(value => areItemColorsEqual(value, background[0]));
  const alignment = cells.map(cell => cell.textAlign || 'left');
  const alignmentSame = alignment.every(value => value === alignment[0]);
  const bold = cells.map(getTableCellBold);
  const boldSame = bold.every(value => value === bold[0]);
  const textColor = cells.map(getTableCellTextColor);
  const textColorSame = textColor.every(value => value === textColor[0]);
  const highlight = cells.map(getTableCellHighlight);
  const highlightSame = highlight.every(value => value === highlight[0]);
  const style = {};
  if (backgroundSame && background[0] !== null) style.backgroundColor = cells[0].backgroundColor;
  if (alignmentSame && alignment[0] !== 'left') style.textAlign = alignment[0];
  if (boldSame && bold[0] === true) style.emptyBold = true;
  if (textColorSame && typeof textColor[0] === 'string') style.emptyTextColor = textColor[0];
  if (highlightSame && typeof highlight[0] === 'string') style.emptyHighlight = highlight[0];
  return style;
};

const inheritRowStyles = (data, addedRows) => {
  if (!addedRows.length || data.columns.length === 0) return data.cells;
  // Missing sparse cells count as default visual values. Each new row copies
  // only properties that are unanimous in the corresponding existing column.
  const columnStyles = data.columns.map(column => getConsensusStyle(
    data.rows.map(existing => cellStyle(data, existing.id, column.id))
  ));
  const hasInheritedStyle = columnStyles.some(style => Object.keys(style).length > 0);
  if (!hasInheritedStyle) return data.cells;
  let cells = data.cells;
  for (const row of addedRows) {
    const rowCells = {};
    for (let index = 0; index < data.columns.length; index += 1) {
      const style = columnStyles[index];
      if (Object.keys(style).length) rowCells[data.columns[index].id] = { ...style };
    }
    if (Object.keys(rowCells).length) {
      if (cells === data.cells) cells = { ...data.cells };
      cells[row.id] = rowCells;
    }
  }
  return cells;
};

const inheritColumnStyles = (data, addedColumns) => {
  if (!addedColumns.length || data.rows.length === 0) return data.cells;
  let cells = data.cells;
  const rowsWithStyle = new Map();
  for (const row of data.rows) {
    const style = getConsensusStyle(data.columns.map(column => cellStyle(data, row.id, column.id)));
    if (Object.keys(style).length) rowsWithStyle.set(row.id, style);
  }
  if (!rowsWithStyle.size) return cells;
  cells = { ...data.cells };
  for (const [rowId, style] of rowsWithStyle) {
    const rowCells = { ...(data.cells[rowId] || {}) };
    for (const column of addedColumns) rowCells[column.id] = { ...style };
    cells[rowId] = rowCells;
  }
  return cells;
};

export const insertTableRows = (data, index, count = 1, { height = TABLE_NEW_ROW_HEIGHT, createLocalId = createId } = {}) => {
  requireValidTable(data);
  requireSafeRange(index, count, data.rows.length, { insertion: true });
  if (data.rows.length + count > MAX_TABLE_ROWS || (data.rows.length + count) * data.columns.length > MAX_TABLE_CELLS) {
    throw new RangeError('Table row limit would be exceeded.');
  }
  if (!Number.isFinite(height) || height < TABLE_MIN_ROW_HEIGHT || height > TABLE_MAX_ROW_HEIGHT || typeof createLocalId !== 'function') {
    throw new TypeError('New table row settings are invalid.');
  }
  const ids = createUniqueTableLocalIds(count, data.rows.map(row => row.id), createLocalId);
  const rows = [...data.rows.slice(0, index), ...ids.map(id => ({ id, height })), ...data.rows.slice(index)];
  const addedRows = rows.slice(index, index + count);
  const cells = inheritRowStyles(data, addedRows);
  return finishStructuralChange(data, rows, data.columns, cells, 'row', index, count, 'insert');
};

export const insertTableColumns = (data, index, count = 1, { width = TABLE_NEW_COLUMN_WIDTH, createLocalId = createId } = {}) => {
  requireValidTable(data);
  requireSafeRange(index, count, data.columns.length, { insertion: true });
  if (data.columns.length + count > MAX_TABLE_COLUMNS || data.rows.length * (data.columns.length + count) > MAX_TABLE_CELLS) {
    throw new RangeError('Table column limit would be exceeded.');
  }
  if (!Number.isFinite(width) || width < TABLE_MIN_COLUMN_WIDTH || width > TABLE_MAX_COLUMN_WIDTH || typeof createLocalId !== 'function') {
    throw new TypeError('New table column settings are invalid.');
  }
  const ids = createUniqueTableLocalIds(count, data.columns.map(column => column.id), createLocalId);
  const columns = [...data.columns.slice(0, index), ...ids.map(id => ({ id, width })), ...data.columns.slice(index)];
  const addedColumns = columns.slice(index, index + count);
  const cells = inheritColumnStyles(data, addedColumns);
  return finishStructuralChange(data, data.rows, columns, cells, 'column', index, count, 'insert');
};

export const deleteTableRows = (data, index, count = 1) => {
  requireValidTable(data);
  requireSafeRange(index, count, data.rows.length, { minimumLength: 1 });
  const deletedIds = new Set(data.rows.slice(index, index + count).map(row => row.id));
  const rows = [...data.rows.slice(0, index), ...data.rows.slice(index + count)];
  const cells = Object.fromEntries(Object.entries(data.cells).filter(([rowId]) => !deletedIds.has(rowId)));
  return finishStructuralChange(data, rows, data.columns, cells, 'row', index, count, 'delete');
};

export const deleteTableColumns = (data, index, count = 1) => {
  requireValidTable(data);
  requireSafeRange(index, count, data.columns.length, { minimumLength: 1 });
  const deletedIds = new Set(data.columns.slice(index, index + count).map(column => column.id));
  const columns = [...data.columns.slice(0, index), ...data.columns.slice(index + count)];
  const cells = {};
  for (const [rowId, row] of Object.entries(data.cells)) {
    const remaining = Object.fromEntries(Object.entries(row).filter(([columnId]) => !deletedIds.has(columnId)));
    if (Object.keys(remaining).length) cells[rowId] = remaining;
  }
  return finishStructuralChange(data, data.rows, columns, cells, 'column', index, count, 'delete');
};

/**
 * Append axes without rewriting existing formulas. Clipboard growth uses the
 * default sparse cells; resize may request unanimous visual-style inheritance.
 */
export const expandTableToSize = (data, rowCount, columnCount, { createLocalId = createId, inheritStyles = false } = {}) => {
  requireValidTable(data);
  if (!Number.isSafeInteger(rowCount) || rowCount < data.rows.length || rowCount > MAX_TABLE_ROWS
      || !Number.isSafeInteger(columnCount) || columnCount < data.columns.length || columnCount > MAX_TABLE_COLUMNS
      || rowCount * columnCount > MAX_TABLE_CELLS || typeof createLocalId !== 'function'
      || typeof inheritStyles !== 'boolean') {
    throw new RangeError('Table dimensions exceed the supported limits.');
  }
  if (rowCount === data.rows.length && columnCount === data.columns.length) return data;
  const rows = rowCount === data.rows.length
    ? data.rows
    : [...data.rows, ...createUniqueTableLocalIds(rowCount - data.rows.length, data.rows.map(row => row.id), createLocalId)
      .map(id => ({ id, height: TABLE_NEW_ROW_HEIGHT }))];
  let expanded = { ...data, rows, cells: inheritStyles ? inheritRowStyles(data, rows.slice(data.rows.length)) : data.cells };
  const columns = columnCount === data.columns.length
    ? data.columns
    : [...data.columns, ...createUniqueTableLocalIds(columnCount - data.columns.length, data.columns.map(column => column.id), createLocalId)
      .map(id => ({ id, width: TABLE_NEW_COLUMN_WIDTH }))];
  if (inheritStyles) {
    const addedColumns = columns.slice(data.columns.length);
    expanded = { ...expanded, columns, cells: inheritColumnStyles(expanded, addedColumns) };
  }
  const next = { ...expanded, rows, columns };
  const error = validateTableContent(next);
  if (error) throw new TypeError(error);
  return next;
};

const resizeEntry = (data, collection, id, field, value, minimum, maximum) => {
  requireValidTable(data);
  if (!Number.isFinite(value) || value < minimum || value > maximum) throw new RangeError('Table size is outside the supported range.');
  const index = data[collection].findIndex(entry => entry.id === id);
  if (index < 0) throw new TypeError('The table row or column does not exist.');
  if (data[collection][index][field] === value) return data;
  const entries = data[collection].map((entry, entryIndex) => entryIndex === index ? { ...entry, [field]: value } : entry);
  const next = { ...data, [collection]: entries };
  const error = validateTableContent(next);
  if (error) throw new TypeError(error);
  return next;
};

export const resizeTableRow = (data, rowId, height) => resizeEntry(data, 'rows', rowId, 'height', height, TABLE_MIN_ROW_HEIGHT, TABLE_MAX_ROW_HEIGHT);
export const resizeTableColumn = (data, columnId, width) => resizeEntry(data, 'columns', columnId, 'width', width, TABLE_MIN_COLUMN_WIDTH, TABLE_MAX_COLUMN_WIDTH);
