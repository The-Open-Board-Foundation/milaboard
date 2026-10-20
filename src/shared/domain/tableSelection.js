import { isValidTableLocalId } from './tableIds.js';

const getTableAxes = data => {
  if (!data || !Array.isArray(data.rows) || !Array.isArray(data.columns)
      || data.rows.length === 0 || data.columns.length === 0) return null;
  return { rows: data.rows, columns: data.columns };
};

const getSelectionIds = selection => {
  if (!selection || !isValidTableLocalId(selection.rowId) || !isValidTableLocalId(selection.columnId)) return null;
  const endRowId = selection.endRowId === undefined ? selection.rowId : selection.endRowId;
  const endColumnId = selection.endColumnId === undefined ? selection.columnId : selection.endColumnId;
  if (!isValidTableLocalId(endRowId) || !isValidTableLocalId(endColumnId)) return null;
  return { rowId: selection.rowId, columnId: selection.columnId, endRowId, endColumnId };
};

const indexById = (values, id) => values.findIndex(value => value?.id === id);
const clamp = (value, max) => Math.max(0, Math.min(max, value));

/** Resolve stable row/column IDs into a normalized rectangle and anchor/focus indices. */
export const resolveTableSelection = (data, selection) => {
  const axes = getTableAxes(data);
  const ids = getSelectionIds(selection);
  if (!axes || !ids) return null;
  const anchorRow = indexById(axes.rows, ids.rowId);
  const anchorColumn = indexById(axes.columns, ids.columnId);
  const focusRow = indexById(axes.rows, ids.endRowId);
  const focusColumn = indexById(axes.columns, ids.endColumnId);
  if ([anchorRow, anchorColumn, focusRow, focusColumn].some(index => index < 0)) return null;
  return {
    startRow: Math.min(anchorRow, focusRow),
    startColumn: Math.min(anchorColumn, focusColumn),
    endRow: Math.max(anchorRow, focusRow),
    endColumn: Math.max(anchorColumn, focusColumn),
    anchorRow,
    anchorColumn,
    focusRow,
    focusColumn
  };
};

/** Create a selection using stable row and column IDs. */
export const createTableSelection = (data, rowIndex, columnIndex, endRowIndex = rowIndex, endColumnIndex = columnIndex) => {
  const axes = getTableAxes(data);
  if (!axes || !Number.isSafeInteger(rowIndex) || !Number.isSafeInteger(columnIndex)
      || !Number.isSafeInteger(endRowIndex) || !Number.isSafeInteger(endColumnIndex)
      || rowIndex < 0 || rowIndex >= axes.rows.length
      || endRowIndex < 0 || endRowIndex >= axes.rows.length
      || columnIndex < 0 || columnIndex >= axes.columns.length
      || endColumnIndex < 0 || endColumnIndex >= axes.columns.length) return null;
  return {
    rowId: axes.rows[rowIndex]?.id,
    columnId: axes.columns[columnIndex]?.id,
    endRowId: axes.rows[endRowIndex]?.id,
    endColumnId: axes.columns[endColumnIndex]?.id
  };
};

/** Stable signature for a selection; omitted endpoints resolve to the anchor IDs. */
export const tableSelectionSignature = selection => {
  const ids = getSelectionIds(selection);
  return ids ? JSON.stringify([ids.rowId, ids.columnId, ids.endRowId, ids.endColumnId]) : '';
};

/** Return whether a cell index is within a resolved inclusive rectangle. */
export const isTableCellSelected = (bounds, rowIndex, columnIndex) => (
  Boolean(bounds)
  && Number.isSafeInteger(rowIndex)
  && Number.isSafeInteger(columnIndex)
  && rowIndex >= bounds.startRow && rowIndex <= bounds.endRow
  && columnIndex >= bounds.startColumn && columnIndex <= bounds.endColumn
);

/** Move from the current focus. Without extension, collapse to that moved cell. */
export const moveTableSelection = (data, selection, rowDelta, columnDelta, { extend = false } = {}) => {
  const axes = getTableAxes(data);
  const bounds = resolveTableSelection(data, selection);
  if (!axes || !bounds || !Number.isSafeInteger(rowDelta) || !Number.isSafeInteger(columnDelta)) return null;
  const focusRow = clamp(bounds.focusRow + rowDelta, axes.rows.length - 1);
  const focusColumn = clamp(bounds.focusColumn + columnDelta, axes.columns.length - 1);
  const anchorRow = extend ? bounds.anchorRow : focusRow;
  const anchorColumn = extend ? bounds.anchorColumn : focusColumn;
  return createTableSelection(data, anchorRow, anchorColumn, focusRow, focusColumn);
};

/** Select the complete table, anchored at the first cell. */
export const selectAllTableCells = data => {
  const axes = getTableAxes(data);
  if (!axes) return null;
  return createTableSelection(data, 0, 0, axes.rows.length - 1, axes.columns.length - 1);
};
