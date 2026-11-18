import { isValidTableLocalId } from './tableIds';

const getTableAxes = (data: any) => {
  if (!data || !Array.isArray(data.rows) || !Array.isArray(data.columns)
      || data.rows.length === 0 || data.columns.length === 0) return null;
  return { rows: data.rows, columns: data.columns };
};

const getSelectionIds = (selection: any) => {
  if (!selection || !isValidTableLocalId(selection.rowId) || !isValidTableLocalId(selection.columnId)) return null;
  const endRowId = selection.endRowId === undefined ? selection.rowId : selection.endRowId;
  const endColumnId = selection.endColumnId === undefined ? selection.columnId : selection.endColumnId;
  const focusRowId = selection.focusRowId === undefined ? endRowId : selection.focusRowId;
  const focusColumnId = selection.focusColumnId === undefined ? endColumnId : selection.focusColumnId;
  if (!isValidTableLocalId(endRowId) || !isValidTableLocalId(endColumnId)
      || !isValidTableLocalId(focusRowId) || !isValidTableLocalId(focusColumnId)) return null;
  return { rowId: selection.rowId, columnId: selection.columnId, endRowId, endColumnId, focusRowId, focusColumnId };
};

const indexById = (values: any, id: any) => values.findIndex((value: any) => value?.id === id);
const clamp = (value: any, max: any) => Math.max(0, Math.min(max, value));

/** Resolve stable row/column IDs into a normalized rectangle and anchor/focus indices. */
export const resolveTableSelection = (data: any, selection: any) => {
  const axes = getTableAxes(data);
  const ids = getSelectionIds(selection);
  if (!axes || !ids) return null;
  const anchorRow = indexById(axes.rows, ids.rowId);
  const anchorColumn = indexById(axes.columns, ids.columnId);
  const endRow = indexById(axes.rows, ids.endRowId);
  const endColumn = indexById(axes.columns, ids.endColumnId);
  const focusRow = indexById(axes.rows, ids.focusRowId);
  const focusColumn = indexById(axes.columns, ids.focusColumnId);
  if ([anchorRow, anchorColumn, endRow, endColumn, focusRow, focusColumn].some(index => index < 0)) return null;
  return {
    startRow: Math.min(anchorRow, endRow),
    startColumn: Math.min(anchorColumn, endColumn),
    endRow: Math.max(anchorRow, endRow),
    endColumn: Math.max(anchorColumn, endColumn),
    anchorRow,
    anchorColumn,
    focusRow,
    focusColumn
  };
};

/** Create a selection using stable row and column IDs. */
export const createTableSelection = (data: any, rowIndex: any, columnIndex: any, endRowIndex = rowIndex, endColumnIndex = columnIndex,
  focusRowIndex = endRowIndex, focusColumnIndex = endColumnIndex) => {
  const axes = getTableAxes(data);
  if (!axes || !Number.isSafeInteger(rowIndex) || !Number.isSafeInteger(columnIndex)
      || !Number.isSafeInteger(endRowIndex) || !Number.isSafeInteger(endColumnIndex)
      || !Number.isSafeInteger(focusRowIndex) || !Number.isSafeInteger(focusColumnIndex)
      || rowIndex < 0 || rowIndex >= axes.rows.length
      || endRowIndex < 0 || endRowIndex >= axes.rows.length
      || focusRowIndex < 0 || focusRowIndex >= axes.rows.length
      || columnIndex < 0 || columnIndex >= axes.columns.length
      || endColumnIndex < 0 || endColumnIndex >= axes.columns.length) return null;
  if (focusColumnIndex < 0 || focusColumnIndex >= axes.columns.length) return null;
  return {
    rowId: axes.rows[rowIndex]?.id,
    columnId: axes.columns[columnIndex]?.id,
    endRowId: axes.rows[endRowIndex]?.id,
    endColumnId: axes.columns[endColumnIndex]?.id,
    focusRowId: axes.rows[focusRowIndex]?.id,
    focusColumnId: axes.columns[focusColumnIndex]?.id
  };
};

/** Stable signature for a selection; omitted endpoints resolve to the anchor IDs. */
export const tableSelectionSignature = (selection: any) => {
  const ids = getSelectionIds(selection);
  return ids ? JSON.stringify([ids.rowId, ids.columnId, ids.endRowId, ids.endColumnId, ids.focusRowId, ids.focusColumnId]) : '';
};

/** Return whether a cell index is within a resolved inclusive rectangle. */
export const isTableCellSelected = (bounds: any, rowIndex: any, columnIndex: any) => (
  Boolean(bounds)
  && Number.isSafeInteger(rowIndex)
  && Number.isSafeInteger(columnIndex)
  && rowIndex >= bounds.startRow && rowIndex <= bounds.endRow
  && columnIndex >= bounds.startColumn && columnIndex <= bounds.endColumn
);

/** Move from the current focus. Without extension, collapse to that moved cell. */
export const moveTableSelection = (data: any, selection: any, rowDelta: any, columnDelta: any, { extend = false }: any = {}) => {
  const axes = getTableAxes(data);
  const bounds = resolveTableSelection(data, selection);
  if (!axes || !bounds || !Number.isSafeInteger(rowDelta) || !Number.isSafeInteger(columnDelta)) return null;
  const focusRow = clamp(bounds.focusRow + rowDelta, axes.rows.length - 1);
  const focusColumn = clamp(bounds.focusColumn + columnDelta, axes.columns.length - 1);
  const anchorRow = extend ? bounds.anchorRow : focusRow;
  const anchorColumn = extend ? bounds.anchorColumn : focusColumn;
  return createTableSelection(data, anchorRow, anchorColumn, focusRow, focusColumn);
};

/** Select the complete table while keeping the active cell as the focus. */
export const selectAllTableCells = (data: any, focusRow = 0, focusColumn = 0) => {
  const axes = getTableAxes(data);
  if (!axes || !Number.isSafeInteger(focusRow) || focusRow < 0 || focusRow >= axes.rows.length
      || !Number.isSafeInteger(focusColumn) || focusColumn < 0 || focusColumn >= axes.columns.length) return null;
  return createTableSelection(data, 0, 0, axes.rows.length - 1, axes.columns.length - 1, focusRow, focusColumn);
};
