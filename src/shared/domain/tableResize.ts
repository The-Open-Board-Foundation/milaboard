import { getNoteText } from './noteContent';
import {
  type TableData,
  type ValidTableData,
  expandTableToSize
} from './tableStructure';
import {
  MAX_TABLE_CELLS,
  MAX_TABLE_COLUMNS,
  MAX_TABLE_ROWS,
  TABLE_MAX_COLUMN_WIDTH,
  TABLE_DEFAULT_ROW_HEIGHT,
  TABLE_MIN_RESIZE_COLUMN_WIDTH,
  TABLE_NEW_COLUMN_WIDTH,
  TABLE_NEW_ROW_HEIGHT,
  validateTableContent
} from './tableContent';

const GESTURE_MIN_ROWS = 2;
const GESTURE_MIN_COLUMNS = 1;

const requireValidTable: (data: TableData) => asserts data is ValidTableData = (data) => {
  const error = validateTableContent(data);
  if (error) throw new TypeError(error);
};

/** Snap a requested width delta to the active grid and clamp it to reachable limits. */
export const getTableResizedColumnWidth = (currentWidth: number, requestedDelta: number, gridSize: number, maxWidth = TABLE_MAX_COLUMN_WIDTH) => {
  if (![currentWidth, requestedDelta, gridSize, maxWidth].every(Number.isFinite)
      || currentWidth < 0 || gridSize < 0 || maxWidth < TABLE_MIN_RESIZE_COLUMN_WIDTH) {
    throw new TypeError('Column resize values are invalid.');
  }
  const minWidth = TABLE_MIN_RESIZE_COLUMN_WIDTH;
  if (gridSize === 0) return Math.max(minWidth, Math.min(maxWidth, currentWidth + requestedDelta));
  const lower = currentWidth + Math.ceil((minWidth - currentWidth) / gridSize) * gridSize;
  const upper = currentWidth + Math.floor((maxWidth - currentWidth) / gridSize) * gridSize;
  if (lower > upper) return Math.max(minWidth, Math.min(maxWidth, currentWidth));
  const snapped = currentWidth + Math.round(requestedDelta / gridSize) * gridSize;
  return Math.max(lower, Math.min(upper, snapped));
};

const getOccupiedExtent = (data: ValidTableData) => {
  let rowCount = 0;
  let columnCount = 0;
  for (let rowIndex = 0; rowIndex < data.rows.length; rowIndex += 1) {
    const rowId = data.rows[rowIndex].id;
    for (let columnIndex = 0; columnIndex < data.columns.length; columnIndex += 1) {
      const cell = data.cells?.[rowId]?.[data.columns[columnIndex].id];
      if (!cell) continue;
      const occupied = cell.type === 'checkbox' || (cell.content && getNoteText({ content: cell.content }) !== '');
      if (!occupied) continue;
      rowCount = Math.max(rowCount, rowIndex + 1);
      columnCount = Math.max(columnCount, columnIndex + 1);
    }
  }
  return { rowCount, columnCount };
};

/** Return the smallest row/column prefix that contains visible or typed cell data. */
export const getTableOccupiedExtent = (data: TableData) => {
  requireValidTable(data);
  return getOccupiedExtent(data);
};

/** Resize trailing axes only. Existing IDs, formulas, and retained cells stay unchanged. */
export const resizeTableGrid = (data: TableData, requestedRows: number, requestedColumns: number) => {
  requireValidTable(data);
  if (!Number.isSafeInteger(requestedRows) || !Number.isSafeInteger(requestedColumns)) {
    throw new TypeError('Table resize dimensions are invalid.');
  }
  const occupied = getOccupiedExtent(data);
  const rowCount = Math.max(GESTURE_MIN_ROWS, occupied.rowCount, Math.min(MAX_TABLE_ROWS, requestedRows));
  const columnCount = Math.max(GESTURE_MIN_COLUMNS, occupied.columnCount, Math.min(MAX_TABLE_COLUMNS, requestedColumns));
  if (requestedRows < 0 || requestedColumns < 0 || rowCount > MAX_TABLE_ROWS || columnCount > MAX_TABLE_COLUMNS
      || rowCount * columnCount > MAX_TABLE_CELLS) {
    throw new RangeError('Table resize exceeds the supported limits.');
  }
  if (rowCount === data.rows.length && columnCount === data.columns.length) return data;

  const rows = data.rows.slice(0, Math.min(rowCount, data.rows.length));
  const columns = data.columns.slice(0, Math.min(columnCount, data.columns.length));
  const rowIds = new Set<string>(rows.map((row) => row.id));
  const columnIds = new Set<string>(columns.map((column) => column.id));
  const cells: TableData['cells'] = {};
  for (const [rowId, rowCells] of Object.entries(data.cells)) {
    if (!rowIds.has(rowId)) continue;
    const retained = Object.fromEntries(Object.entries(rowCells).filter(([columnId]) => columnIds.has(columnId)));
    if (Object.keys(retained).length) cells[rowId] = retained;
  }
  const trimmed = { ...data, rows, columns, cells };
  return expandTableToSize(trimmed, rowCount, columnCount, { inheritStyles: true });
};

const prefixSizes = (entries: number[], fallbackSize: number, maximumCount: number) => {
  const sizes: number[] = [];
  for (let index = 0; index < maximumCount; index += 1) {
    sizes.push(index < entries.length ? entries[index] : fallbackSize);
  }
  const prefixes = new Array(maximumCount + 1);
  prefixes[0] = 0;
  for (let index = 1; index <= maximumCount; index += 1) prefixes[index] = prefixes[index - 1] + sizes[index - 1];
  return prefixes;
};

const nearestPrefixIndex = (prefixes: number[], minimum: number, maximum: number, target: number) => {
  let low = minimum;
  let high = maximum + 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (prefixes[middle] < target) low = middle + 1;
    else high = middle;
  }
  const candidates = [Math.max(minimum, Math.min(maximum, low)), Math.max(minimum, Math.min(maximum, low - 1))];
  let best = candidates[0];
  for (const candidate of candidates.slice(1)) {
    const candidateDistance = Math.abs(prefixes[candidate] - target);
    const bestDistance = Math.abs(prefixes[best] - target);
    if (candidateDistance < bestDistance || (candidateDistance === bestDistance && candidate > best)) best = candidate;
  }
  return best;
};

/** Choose the nearest valid grid size for requested outer width and height.
 */
export const getTableResizeCounts = (data: TableData, requestedWidth: number, requestedHeight: number, { renderedRowHeights, retainIntersected = false }: {
  renderedRowHeights?: Map<string, number> | Record<string, number>;
  retainIntersected?: boolean;
} = {}) => {
  requireValidTable(data);
  if (![requestedWidth, requestedHeight].every(Number.isFinite) || requestedWidth < 0 || requestedHeight < 0) {
    throw new TypeError('Requested table size is invalid.');
  }
  const occupied = getOccupiedExtent(data);
  const minRows = Math.max(GESTURE_MIN_ROWS, occupied.rowCount);
  const minColumns = Math.max(GESTURE_MIN_COLUMNS, occupied.columnCount);
  const hasMeasuredRowHeights = renderedRowHeights instanceof Map
    || (renderedRowHeights && typeof renderedRowHeights === 'object' && !Array.isArray(renderedRowHeights));
  const existingRowHeights = data.rows.map((row) => {
    const canonicalMinimum = row.height ?? TABLE_DEFAULT_ROW_HEIGHT;
    if (!hasMeasuredRowHeights) return canonicalMinimum;
    const measured = renderedRowHeights instanceof Map
      ? renderedRowHeights.get(row.id)
      : Object.hasOwn(renderedRowHeights, row.id) ? renderedRowHeights[row.id] : undefined;
    return typeof measured === 'number' && Number.isFinite(measured) && measured >= canonicalMinimum ? measured : canonicalMinimum;
  });
  const rowSizes = prefixSizes(existingRowHeights, TABLE_NEW_ROW_HEIGHT, MAX_TABLE_ROWS);
  const columnSizes = prefixSizes(data.columns.map((column) => column.width), TABLE_NEW_COLUMN_WIDTH, MAX_TABLE_COLUMNS);

  // A corner drag inside an existing cell keeps that cell in the preview.
  const rowTarget = retainIntersected && requestedHeight < rowSizes[data.rows.length]
    ? rowSizes.find(size => size >= requestedHeight) ?? requestedHeight : requestedHeight;
  const columnTarget = retainIntersected && requestedWidth < columnSizes[data.columns.length]
    ? columnSizes.find(size => size >= requestedWidth) ?? requestedWidth : requestedWidth;
  let best = null;
  let bestDistance = Infinity;
  const maxColumns = Math.min(MAX_TABLE_COLUMNS, Math.floor(MAX_TABLE_CELLS / minRows));
  for (let columns = minColumns; columns <= maxColumns; columns += 1) {
    const maxRows = Math.min(MAX_TABLE_ROWS, Math.floor(MAX_TABLE_CELLS / columns));
    const rows = nearestPrefixIndex(rowSizes, minRows, maxRows, rowTarget);
    const distance = Math.abs(rowSizes[rows] - rowTarget)
      + Math.abs(columnSizes[columns] - columnTarget);
    if (distance < bestDistance || (distance === bestDistance && (!best || rows + columns > best.rows + best.columns))) {
      best = { rows, columns };
      bestDistance = distance;
    }
  }
  return best ? { rowCount: best.rows, columnCount: best.columns } : { rowCount: minRows, columnCount: minColumns };
};

