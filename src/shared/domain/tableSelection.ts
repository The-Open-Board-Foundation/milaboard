import { isValidTableLocalId } from './tableIds';

type TableAxes = { rows?: { id: string }[]; columns?: { id: string }[] };
type SelectionBounds = { startRow: number; endRow: number; startColumn: number; endColumn: number };

const getTableAxes = (data: TableAxes | null | undefined) => {
  if (!data || !Array.isArray(data.rows) || !Array.isArray(data.columns)
      || data.rows.length === 0 || data.columns.length === 0) return null;
  return { rows: data.rows, columns: data.columns };
};

const getSelectionIds = (selection: unknown) => {
  if (!selection || typeof selection !== 'object') return null;
  const value = selection as Record<string, unknown>;
  if (!isValidTableLocalId(value.rowId) || !isValidTableLocalId(value.columnId)) return null;
  const endRowId = value.endRowId === undefined ? value.rowId : value.endRowId;
  const endColumnId = value.endColumnId === undefined ? value.columnId : value.endColumnId;
  const focusRowId = value.focusRowId === undefined ? endRowId : value.focusRowId;
  const focusColumnId = value.focusColumnId === undefined ? endColumnId : value.focusColumnId;
  if (!isValidTableLocalId(endRowId) || !isValidTableLocalId(endColumnId)
      || !isValidTableLocalId(focusRowId) || !isValidTableLocalId(focusColumnId)) return null;
  return { rowId: value.rowId, columnId: value.columnId, endRowId, endColumnId, focusRowId, focusColumnId };
};

const indexById = (values: { id: string }[], id: unknown) => values.findIndex((value) => value?.id === id);
const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));

/** Resolve stable row/column IDs into a normalized rectangle and anchor/focus indices. */
export const resolveTableSelection = (data: TableAxes | null | undefined, selection: unknown) => {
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
export const createTableSelection = (data: TableAxes | null | undefined, rowIndex: number, columnIndex: number, endRowIndex = rowIndex, endColumnIndex = columnIndex,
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
export const tableSelectionSignature = (selection: unknown) => {
  const ids = getSelectionIds(selection);
  return ids ? JSON.stringify([ids.rowId, ids.columnId, ids.endRowId, ids.endColumnId, ids.focusRowId, ids.focusColumnId]) : '';
};

/** Return whether a cell index is within a resolved inclusive rectangle. */
export const isTableCellSelected = (bounds: SelectionBounds | null | undefined, rowIndex: number, columnIndex: number) => (
  bounds != null
  && Number.isSafeInteger(rowIndex)
  && Number.isSafeInteger(columnIndex)
  && rowIndex >= bounds.startRow && rowIndex <= bounds.endRow
  && columnIndex >= bounds.startColumn && columnIndex <= bounds.endColumn
);

/** Move from the current focus. Without extension, collapse to that moved cell. */
export const moveTableSelection = (data: TableAxes | null | undefined, selection: unknown, rowDelta: number, columnDelta: number, { extend = false }: { extend?: boolean } = {}) => {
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
export const selectAllTableCells = (data: TableAxes | null | undefined, focusRow = 0, focusColumn = 0) => {
  const axes = getTableAxes(data);
  if (!axes || !Number.isSafeInteger(focusRow) || focusRow < 0 || focusRow >= axes.rows.length
      || !Number.isSafeInteger(focusColumn) || focusColumn < 0 || focusColumn >= axes.columns.length) return null;
  return createTableSelection(data, 0, 0, axes.rows.length - 1, axes.columns.length - 1, focusRow, focusColumn);
};
