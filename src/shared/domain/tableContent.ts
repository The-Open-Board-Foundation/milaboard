import type { TableData, TableCell } from './tableStructure';
import { createId } from '../id';
import { isItemAccentColor } from './itemColor';
import { MAX_ITEM_DATA_BYTES } from './limits';
import { getNoteText, validateNoteContent } from './noteContent';
import { NOTE_HIGHLIGHT_COLORS, NOTE_TEXT_COLORS } from './noteContent';
import { createUniqueTableLocalIds, isValidTableLocalId } from './tableIds';
import { validateTableCellFormat } from './tableCellFormat';
import { replaceTableCellText, withTableCellContent } from './tableTextStyle';
import { isCanonicalTableNumber } from './tableNumericInput';
export { isValidTableLocalId } from './tableIds';

export const MAX_TABLE_ROWS = 1_000;
export const MAX_TABLE_COLUMNS = 100;
export const MAX_TABLE_CELLS = 10_000;
export const MAX_TABLE_CELL_TEXT_BYTES = 16_000;

export const TABLE_DEFAULT_ROWS = 4;
export const TABLE_DEFAULT_COLUMNS = 3;
export const TABLE_DEFAULT_COLUMN_WIDTH = 338 / 3;
export const TABLE_NEW_COLUMN_WIDTH = 120;
export const TABLE_MIN_COLUMN_WIDTH = 1;
export const TABLE_MIN_RESIZE_COLUMN_WIDTH = 30;
export const TABLE_MAX_COLUMN_WIDTH = 10_000;
export const TABLE_MIN_ROW_HEIGHT = 23;
export const TABLE_MAX_ROW_HEIGHT = 10_000;
export const TABLE_DEFAULT_ROW_HEIGHT = 29.5;
export const TABLE_NEW_ROW_HEIGHT = 30;
export const MAX_TABLE_METADATA_TEXT_BYTES = 16_000;
export const TABLE_HEADER_BACKGROUND = '#d1d3d6';
export const TABLE_CELL_TYPES = Object.freeze(['auto', 'number', 'currency', 'percentage', 'text', 'datetime', 'checkbox']);

const CELL_TYPES = new Set<unknown>(TABLE_CELL_TYPES);
const TEXT_ALIGNS = new Set<unknown>(['left', 'center', 'right']);
const VERTICAL_ALIGNS = new Set<unknown>(['top', 'middle', 'bottom']);
const CELL_KEYS = ['content', 'type', 'format', 'backgroundColor', 'textAlign', 'verticalAlign', 'emptyBold', 'emptyTextColor', 'emptyHighlight', 'autoValueType'];
const isObject = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
};
const hasOwn = (value: object, key: PropertyKey) => Object.hasOwn(value, key);
const utf8Length = (value: string) => new TextEncoder().encode(value).byteLength;
const EMPTY_CELL: Readonly<TableCell> = Object.freeze({});
const sameValue = (left: unknown, right: unknown) => Object.is(left, right) || (
  left !== undefined && right !== undefined && typeof left === 'object' && typeof right === 'object'
  && JSON.stringify(left) === JSON.stringify(right)
);

const cellTextWithinLimit = (content: unknown) => {
  if (content === undefined) return true;
  if (validateNoteContent(content)) return false;
  return utf8Length(getNoteText({ content })) <= MAX_TABLE_CELL_TEXT_BYTES;
};

const validateCellStyle = (cell: Record<string, unknown>) => {
  if (hasOwn(cell, 'backgroundColor') && cell.backgroundColor !== null && !isItemAccentColor(cell.backgroundColor)) {
    return 'Table cell background color is invalid.';
  }
  if (hasOwn(cell, 'textAlign') && !TEXT_ALIGNS.has(cell.textAlign)) return 'Table cell text alignment is invalid.';
  if (hasOwn(cell, 'verticalAlign') && !VERTICAL_ALIGNS.has(cell.verticalAlign)) return 'Table cell vertical alignment is invalid.';
  if (hasOwn(cell, 'emptyBold') && typeof cell.emptyBold !== 'boolean') return 'Table cell empty bold state is invalid.';
  if (hasOwn(cell, 'emptyTextColor') && (typeof cell.emptyTextColor !== 'string'
      || !hasOwn(NOTE_TEXT_COLORS, cell.emptyTextColor) || (NOTE_TEXT_COLORS as Record<string, unknown>)[cell.emptyTextColor] === null)) {
    return 'Table cell empty text color is invalid.';
  }
  if (hasOwn(cell, 'emptyHighlight') && (typeof cell.emptyHighlight !== 'string'
      || !hasOwn(NOTE_HIGHLIGHT_COLORS, cell.emptyHighlight) || (NOTE_HIGHLIGHT_COLORS as Record<string, unknown>)[cell.emptyHighlight] === null)) {
    return 'Table cell empty highlight is invalid.';
  }
  return null;
};

const validateCell = (cell: unknown) => {
  if (!isObject(cell) || Object.keys(cell).some(key => !CELL_KEYS.includes(key))) return 'A table cell is invalid.';
  if (hasOwn(cell, 'content') && !cellTextWithinLimit(cell.content)) return 'Table cell content is invalid or too large.';
  const type = cell.type === undefined ? 'auto' : cell.type;
  if (!CELL_TYPES.has(type)) return 'Table cell type is invalid.';
  if (hasOwn(cell, 'autoValueType') && (type !== 'auto' || cell.autoValueType !== 'text'
      || !isCanonicalTableNumber(getNoteText({ content: cell.content })))) {
    return 'Table cell Auto value type is invalid.';
  }
  if (type === 'checkbox' && cell.content !== undefined && !['TRUE', 'FALSE'].includes(getNoteText({ content: cell.content }))) {
    return 'Checkbox cells must contain TRUE or FALSE.';
  }
  if (hasOwn(cell, 'format')) {
    const formatError = validateTableCellFormat(cell.format, type);
    if (formatError) return formatError;
  }
  return validateCellStyle(cell);
};

const validateIdList = (values: unknown, limit: number, label: string, checkEntry: (entry: Record<string, unknown>) => string | null) => {
  if (!Array.isArray(values) || values.length === 0 || values.length > limit) return `Table ${label} are invalid.`;
  const ids = new Set<unknown>();
  for (const value of values) {
    if (!isObject(value) || !isValidTableLocalId(value.id) || ids.has(value.id)) return `Table ${label} IDs are invalid.`;
    ids.add(value.id);
    const error = checkEntry(value);
    if (error) return error;
  }
  return null;
};

const validateSparseCells = (rows: { id: unknown }[], columns: { id: unknown }[], cellData: Record<string, unknown>) => {
  const rowIds = new Set<unknown>(rows.map((row) => row.id));
  const columnIds = new Set<unknown>(columns.map((column) => column.id));
  const cellRows = Object.keys(cellData);
  if (cellRows.length > rows.length || cellRows.some(rowId => !isValidTableLocalId(rowId) || !rowIds.has(rowId))) {
    return 'Table contains an unknown row of cells.';
  }
  let sparseCellCount = 0;
  for (const rowId of cellRows) {
    const cells = cellData[rowId];
    if (!isObject(cells)) return 'A table cell row is invalid.';
    const cellIds = Object.keys(cells);
    sparseCellCount += cellIds.length;
    if (sparseCellCount > MAX_TABLE_CELLS || cellIds.some(columnId => !isValidTableLocalId(columnId) || !columnIds.has(columnId))) {
      return 'Table contains an unknown or excessive cell.';
    }
    for (const columnId of cellIds) {
      const cellError = validateCell(cells[columnId]);
      if (cellError) return cellError;
    }
  }
  return null;
};

/** Validate table-owned data. Parent item fields such as width and modifiedAt are ignored. */
export const validateTableContent = (data: unknown) => {
  if (!isObject(data)) return 'Table data must be an object.';
  let serialized;
  try {
    serialized = JSON.stringify(data);
  } catch {
    return 'Table data cannot be serialized.';
  }
  if (typeof serialized !== 'string' || utf8Length(serialized) > MAX_ITEM_DATA_BYTES) return 'Table data is too large.';
  const rowError = validateIdList(data.rows, MAX_TABLE_ROWS, 'rows', (row: Record<string, unknown>) => {
    if (Object.keys(row).some(key => !['id', 'height'].includes(key))) return 'A table row has an unsupported field.';
    if (hasOwn(row, 'height') && (typeof row.height !== 'number' || !Number.isFinite(row.height) || row.height < TABLE_MIN_ROW_HEIGHT || row.height > TABLE_MAX_ROW_HEIGHT)) {
      return 'Table row height is invalid.';
    }
    return null;
  });
  if (rowError) return rowError;

const validateTableMetadata = (data: Record<string, unknown>) => {
  if (hasOwn(data, 'title') && (typeof data.title !== 'string' || utf8Length(data.title) > MAX_TABLE_METADATA_TEXT_BYTES)) return 'Table title is invalid.';
  if (hasOwn(data, 'caption') && (validateNoteContent(data.caption)
      || utf8Length(getNoteText({ content: data.caption })) > MAX_TABLE_METADATA_TEXT_BYTES)) return 'Table caption is invalid.';
  for (const field of ['showTitle', 'showCaption']) {
    if (hasOwn(data, field) && typeof data[field] !== 'boolean') return `Table ${field} is invalid.`;
  }
  return null;
};

  const columnError = validateIdList(data.columns, MAX_TABLE_COLUMNS, 'columns', (column: Record<string, unknown>) => {
    if (Object.keys(column).some(key => !['id', 'width'].includes(key))) return 'A table column has an unsupported field.';
    if (typeof column.width !== 'number' || !Number.isFinite(column.width) || column.width < TABLE_MIN_COLUMN_WIDTH || column.width > TABLE_MAX_COLUMN_WIDTH) return 'Table column width is invalid.';
    return null;
  });
  if (columnError) return columnError;
  if (!Array.isArray(data.rows) || !Array.isArray(data.columns)) return 'Table dimensions are invalid.';
  if (data.rows.length * data.columns.length > MAX_TABLE_CELLS) return 'Table has too many cells.';
  if (!isObject(data.cells)) return 'Table cells must be an object.';

  const cellsError = validateSparseCells(data.rows, data.columns, data.cells);
  if (cellsError) return cellsError;

  return validateTableMetadata(data);
};

/** Create a small blank table. IDs are local to this table. */
export const createTableContent = ({
  rows = TABLE_DEFAULT_ROWS,
  columns = TABLE_DEFAULT_COLUMNS,
  columnWidth = TABLE_DEFAULT_COLUMN_WIDTH,
  rowHeight = TABLE_DEFAULT_ROW_HEIGHT,
  createLocalId = createId
}: { rows?: number; columns?: number; columnWidth?: number; rowHeight?: number; createLocalId?: typeof createId } = {}) => {
  if (!Number.isSafeInteger(rows) || rows < 1 || rows > MAX_TABLE_ROWS
      || !Number.isSafeInteger(columns) || columns < 1 || columns > MAX_TABLE_COLUMNS
      || rows * columns > MAX_TABLE_CELLS) throw new RangeError('Table dimensions exceed the supported limits.');
  if (!Number.isFinite(columnWidth) || columnWidth < TABLE_MIN_COLUMN_WIDTH || columnWidth > TABLE_MAX_COLUMN_WIDTH
      || !Number.isFinite(rowHeight) || rowHeight < TABLE_MIN_ROW_HEIGHT || rowHeight > TABLE_MAX_ROW_HEIGHT) {
    throw new TypeError('Table defaults are invalid.');
  }

  const rowIds = createUniqueTableLocalIds(rows, [], createLocalId);
  const columnIds = createUniqueTableLocalIds(columns, [], createLocalId);
  const rowEntries = rowIds.map(id => ({ id, height: rowHeight }));
  const columnEntries = columnIds.map(id => ({ id, width: columnWidth }));
  const cells: Record<string, Record<string, TableCell>> = { [rowEntries[0].id]: {} };
  for (const column of columnEntries) cells[rowEntries[0].id][column.id] = { backgroundColor: TABLE_HEADER_BACKGROUND, emptyBold: true };
  return { rows: rowEntries, columns: columnEntries, cells, showTitle: false, showCaption: false };
};

/** Return an empty canonical cell for a missing sparse entry. */
export const getTableCell = (data: TableData, rowId: string, columnId: string) => {
  if (!data || !isValidTableLocalId(rowId) || !isValidTableLocalId(columnId)) return null;
  if (!data.rows?.some((row: Record<string, unknown>) => row.id === rowId) || !data.columns?.some((column: Record<string, unknown>) => column.id === columnId)) return null;
  const cell = data.cells?.[rowId]?.[columnId];
  return cell || EMPTY_CELL;
};

/** Return plain text in row-major order for labels and search projection. */
export const getTableText = (data: unknown) => {
  if (!isObject(data) || !Array.isArray(data.rows) || !Array.isArray(data.columns)
      || !isObject(data.cells) || data.rows.length < 1 || data.rows.length > MAX_TABLE_ROWS
      || data.columns.length < 1 || data.columns.length > MAX_TABLE_COLUMNS
      || data.rows.length * data.columns.length > MAX_TABLE_CELLS) return '';
  const rowIds = new Set<unknown>();
  for (const row of data.rows) {
    if (!isObject(row) || !isValidTableLocalId(row.id) || rowIds.has(row.id)) return '';
    rowIds.add(row.id);
  }
  const columnIds = new Set<unknown>();
  for (const column of data.columns) {
    if (!isObject(column) || !isValidTableLocalId(column.id) || columnIds.has(column.id)) return '';
    columnIds.add(column.id);
  }
  const parts: string[] = [];
  if (typeof data.title === 'string' && data.title.trim()) parts.push(data.title.trim());
  if (data.caption && !validateNoteContent(data.caption)) {
    const caption = getNoteText({ content: data.caption }).trim();
    if (caption) parts.push(caption);
  }
  for (const row of data.rows) {
    const cells = data.cells?.[row.id];
    const rowText = data.columns.map((column: Record<string, unknown>) => {
      const cell = isObject(cells) && typeof column.id === 'string' ? cells[column.id] : undefined;
      const content = isObject(cell) ? cell.content : undefined;
      return content ? getNoteText({ content }) : '';
    }).join('\t').trim();
    if (rowText) parts.push(rowText);
  }
  return parts.join('\n');
};

export const getTableDimensions = (data?: TableData) => {
  const width = Array.isArray(data?.columns)
    ? data.columns.reduce((total: number, column: { width?: number }) => total + (typeof column?.width === 'number' && Number.isFinite(column.width) && column.width > 0 ? column.width : TABLE_DEFAULT_COLUMN_WIDTH), 0)
    : TABLE_DEFAULT_COLUMNS * TABLE_DEFAULT_COLUMN_WIDTH;
  const height = Array.isArray(data?.rows)
    ? data.rows.reduce((total: number, row: { height?: number }) => total + Math.max(TABLE_MIN_ROW_HEIGHT, typeof row?.height === 'number' && Number.isFinite(row.height) ? row.height : TABLE_DEFAULT_ROW_HEIGHT), 0)
    : TABLE_DEFAULT_ROWS * TABLE_DEFAULT_ROW_HEIGHT;
  return { width, height };
};

export const setTableCellContent = (data: TableData, rowId: string, columnId: string, content: unknown) => {
  const tableError = validateTableContent(data);
  if (tableError) throw new TypeError(tableError);
  const current = getTableCell(data, rowId, columnId);
  if (!current) throw new TypeError('The table cell does not exist.');
  const replacement = withTableCellContent(current, content);
  return patchTableCells(data, [{ rowId, columnId, replace: true, patch: replacement }]);
};

const setTableMetadata = (data: TableData, patch: Record<string, unknown>) => {
  const currentError = validateTableContent(data);
  if (currentError) throw new TypeError(currentError);
  const next = { ...data, ...patch };
  if (JSON.stringify(next) === JSON.stringify(data)) return data;
  const error = validateTableContent(next);
  if (error) throw new TypeError(error);
  return next;
};

/** Set the plain-text table title. */
export const setTableTitle = (data: TableData, title: unknown) => setTableMetadata(data, { title });

/** Set the rich-text table caption using an independent document copy. */
export const setTableCaption = (data: TableData, caption: unknown) => {
  if (validateNoteContent(caption) || utf8Length(getNoteText({ content: caption })) > MAX_TABLE_METADATA_TEXT_BYTES) {
    throw new TypeError('Table caption is invalid.');
  }
  return setTableMetadata(data, { caption: structuredClone(caption) });
};

export const setTableTitleVisibility = (data: TableData, visible: unknown) => setTableMetadata(data, { showTitle: visible });
export const setTableCaptionVisibility = (data: TableData, visible: unknown) => setTableMetadata(data, { showCaption: visible });
export const toggleTableTitleVisibility = (data: TableData) => setTableTitleVisibility(data, !(data?.showTitle === true));
export const toggleTableCaptionVisibility = (data: TableData) => setTableCaptionVisibility(data, !(data?.showCaption === true));

export const toggleTableCheckbox = (data: TableData, rowId: string, columnId: string) => {
  const cell = getTableCell(data, rowId, columnId);
  if (!cell) throw new TypeError('The table cell does not exist.');
  if ((cell.type || 'auto') !== 'checkbox') throw new TypeError('The table cell is not a checkbox.');
  const current = cell.content ? getNoteText({ content: cell.content }) : 'FALSE';
  return patchTableCells(data, [{ rowId, columnId, replace: true,
    patch: replaceTableCellText(cell, current === 'TRUE' ? 'FALSE' : 'TRUE') }]);
};

/** Apply a bounded patch batch. `replace:true` replaces a cell and can clear sparse storage. */
const validateCellPatchBatch = (data: TableData, patches: unknown[]) => {
  const rowIds = new Set<unknown>((data.rows || []).map((row) => row.id));
  const columnIds = new Set<unknown>((data.columns || []).map((column) => column.id));
  let patchBytes = 0;
  for (const entry of patches) {
    if (!isObject(entry) || !isValidTableLocalId(entry.rowId) || !isValidTableLocalId(entry.columnId)
        || !isObject(entry.patch) || (hasOwn(entry, 'replace') && typeof entry.replace !== 'boolean')
        || Object.keys(entry).some(key => !['rowId', 'columnId', 'patch', 'replace'].includes(key))
        || Object.keys(entry.patch).some(key => !CELL_KEYS.includes(key))) throw new TypeError('Table cell patch is invalid.');
    if (!rowIds.has(entry.rowId) || !columnIds.has(entry.columnId)) throw new TypeError('The table cell does not exist.');
    let serializedPatch;
    try {
      serializedPatch = JSON.stringify(entry.patch);
    } catch {
      throw new TypeError('Table cell patch cannot be serialized.');
    }
    if (typeof serializedPatch !== 'string') throw new TypeError('Table cell patch cannot be serialized.');
    patchBytes += utf8Length(serializedPatch);
    // Use the existing item-data cap as a conservative budget for a cell batch.
    // This rejects large selections before cloning their rich-text documents.
    if (patchBytes > MAX_ITEM_DATA_BYTES) throw new RangeError('Table cell patch batch is too large.');
  }
};

const writeSparseCell = (cells: NonNullable<TableData['cells']>, rowId: string, columnId: string, cell: TableCell) => {
  if (Object.keys(cell).length > 0) {
    cells[rowId][columnId] = cell;
    return;
  }
  delete cells[rowId][columnId];
  if (Object.keys(cells[rowId]).length === 0) delete cells[rowId];
};

export const patchTableCells = (data: TableData, patches: unknown) => {
  if (!Array.isArray(patches) || patches.length > MAX_TABLE_CELLS) throw new RangeError('Table cell patch batch is invalid.');
  if (patches.length === 0) return data;
  const tableError = validateTableContent(data);
  if (tableError) throw new TypeError(tableError);
  validateCellPatchBatch(data, patches);
  const nextCells = { ...data.cells };
  const copiedRows = new Set<unknown>();
  let changed = false;
  for (const entry of patches) {
    const currentRow = nextCells[entry.rowId] || EMPTY_CELL;
    const currentCell = currentRow[entry.columnId] || EMPTY_CELL;
    const clonedPatch = Object.fromEntries(Object.entries(entry.patch).map(([key, value]) => [key, structuredClone(value)]));
    const nextCell = entry.replace ? clonedPatch : { ...currentCell, ...clonedPatch };
    const cellError = validateCell(nextCell);
    if (cellError) throw new TypeError(cellError);
    const currentKeys = Object.keys(currentCell);
    const nextKeys = Object.keys(nextCell);
    const sameCell = currentKeys.length === nextKeys.length
      && currentKeys.every(key => hasOwn(nextCell, key) && sameValue(currentCell[key], nextCell[key]));
    if (sameCell) continue;
    if (!copiedRows.has(entry.rowId)) {
      nextCells[entry.rowId] = { ...currentRow };
      copiedRows.add(entry.rowId);
    }
    writeSparseCell(nextCells, entry.rowId, entry.columnId, nextCell);
    changed = true;
  }
  if (!changed) return data;
  const next = { ...data, cells: nextCells };
  const finalError = validateTableContent(next);
  if (finalError) throw new TypeError(finalError);
  return next;
};
