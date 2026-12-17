import type { ItemData } from '../../frontend/tools/cardConfiguration';
import type { NoteNode } from '../../frontend/features/notes/noteTypes';
import type { EditingCell, SelectionBounds, TableCell, TableColumn, TableData, TableRow } from './tableTypes';
import { createNoteContent, getNoteText } from '../../shared/domain/noteContent';
import { MAX_TABLE_CELLS, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, patchTableCells, setTableCellContent } from '../../shared/domain/tableContent';
import { applyTableDateInput } from '../../shared/domain/tableDateInputCell';
import { getTableCellBold, getTableCellHighlight, getTableCellTextColor, getTableCellTextStyle, normalizeTableCellTextStyle, replaceTableCellText, withTableCellContent } from '../../shared/domain/tableTextStyle';
import { getTableCellFormat, isTableNumericCellType, validateTableCellFormat } from '../../shared/domain/tableCellFormat';
import { formatTableNumberInput, isCanonicalTableNumber, parseLocalizedTableNumber } from '../../shared/domain/tableNumericInput';

export interface EmptyTextStyle {
  bold: boolean;
  textColor: string | null;
  highlight: string | null;
}

/** The type and number format of one selected cell. */
interface TableFormatEntry {
  type: string;
  format: Record<string, unknown>;
}

interface ScopedState {
  item: { id: string };
  itemPresentationKey: string | undefined;
}

/** True when the state still belongs to the same item and presentation scope. */
export const isSameTableScope = (state: ScopedState | null | undefined, itemId: string, scopeKey: string | undefined) =>
  state?.item.id === itemId && state.itemPresentationKey === scopeKey;

export const getTableCellAt = (data: TableData | ItemData, rowId: string | undefined, columnId: string | undefined): TableCell =>
  data.cells?.[rowId as string]?.[columnId as string] || {};

export const snapshotCell = (cell: TableCell | undefined) => {
  try { return JSON.stringify(cell || {}); } catch { return null; }
};

export const tableCellText = (cell: TableCell | null | undefined) => cell?.content ? getNoteText({ content: cell.content }) : '';

export const hasTableCellPosition = (data: TableData | ItemData | null | undefined, rowId: string, columnId: string) =>
  Boolean(data?.rows?.some((row: TableRow) => row?.id === rowId) && data.columns?.some((column: TableColumn) => column?.id === columnId));

export const isEditingOtherCell = (editing: EditingCell | null | undefined, rowId: string, columnId: string) =>
  Boolean(editing && (editing.rowId !== rowId || editing.columnId !== columnId));

/** Returns the grid cell index after moving by `direction`, or null outside the grid. */
export const stepGridIndex = (rowIndex: number, columnIndex: number, direction: number, rowCount: number, columnCount: number) => {
  const nextIndex = rowIndex * columnCount + columnIndex + direction;
  if (nextIndex < 0 || nextIndex >= rowCount * columnCount) return null;
  return { row: Math.floor(nextIndex / columnCount), column: nextIndex % columnCount };
};

const isEditableNumberCell = (cell: TableCell | undefined, text: string) => {
  const type = cell?.type || 'auto';
  if (type === 'number') return true;
  return type === 'auto' && cell?.autoValueType !== 'text' && !/^(?:TRUE|FALSE)$/i.test(text);
};

/** The editor content for a cell. Canonical numbers show in the table locale. */
export const initialCellEditContent = (cell: TableCell | undefined, contentOverride: TableCell['content'] | null, locale: string) => {
  if (contentOverride) return contentOverride;
  const content = cell?.content || createNoteContent();
  const text = tableCellText(cell);
  if (!isEditableNumberCell(cell, text) || text.startsWith('=') || !isCanonicalTableNumber(text)) return content;
  const localizedText = formatTableNumberInput(text, locale);
  return localizedText === text ? content : replaceTableCellText(cell || {}, localizedText).content as NoteNode;
};

/** Keeps the stored canonical text when the draft is its unchanged localized form. */
const keepCanonicalText = (originalText: string, draftText: string, canonical: string, locale: string) =>
  isCanonicalTableNumber(originalText) && draftText === formatTableNumberInput(originalText, locale) ? originalText : canonical;

const replaceEditedCell = (data: ItemData, activeCell: EditingCell, patch: unknown) =>
  patchTableCells(data as TableData, [{ rowId: activeCell.rowId, columnId: activeCell.columnId, replace: true, patch }]);

const sameTextStyle = (left: EmptyTextStyle, right: EmptyTextStyle) =>
  left.bold === right.bold && left.textColor === right.textColor && left.highlight === right.highlight;

const applyAutoCellDraft = (data: ItemData, currentCell: TableCell, styledCell: TableCell, draftText: string, activeCell: EditingCell) => {
  const originalText = tableCellText(currentCell);
  const keepMarkedText = currentCell.autoValueType === 'text' && draftText === originalText;
  const numeric = keepMarkedText ? null : parseLocalizedTableNumber(draftText, activeCell.locale);
  if (numeric) {
    const canonical = keepCanonicalText(originalText, draftText, numeric.canonical, activeCell.locale);
    const numericCell: Record<string, unknown> = { ...replaceTableCellText(styledCell, canonical), type: 'number' };
    delete numericCell.autoValueType;
    return replaceEditedCell(data, activeCell, numericCell);
  }
  if (keepMarkedText || isCanonicalTableNumber(draftText)) return replaceEditedCell(data, activeCell, { ...styledCell, autoValueType: 'text' });
  return replaceEditedCell(data, activeCell, applyTableDateInput(styledCell, styledCell.content, { today: activeCell.today, locale: activeCell.locale }));
};

const applyNumberCellDraft = (data: ItemData, currentCell: TableCell, styledCell: TableCell, draftText: string, activeCell: EditingCell) => {
  const numeric = parseLocalizedTableNumber(draftText, activeCell.locale);
  if (!numeric) return setTableCellContent(data as TableData, activeCell.rowId, activeCell.columnId, styledCell.content);
  const canonical = keepCanonicalText(tableCellText(currentCell), draftText, numeric.canonical, activeCell.locale);
  return replaceEditedCell(data, activeCell, replaceTableCellText(styledCell, canonical));
};

/** Applies an editor draft to the edited cell. Returns `data` when nothing changes. */
export const applyCellDraft = (data: ItemData, currentCell: TableCell, content: unknown, emptyTextStyle: EmptyTextStyle, activeCell: EditingCell) => {
  const draftText = getNoteText({ content });
  const contentOptions = { emptyBold: emptyTextStyle.bold, emptyTextColor: emptyTextStyle.textColor, emptyHighlight: emptyTextStyle.highlight };
  if (!draftText) {
    const currentStyle = normalizeTableCellTextStyle(getTableCellTextStyle(currentCell));
    if (!tableCellText(currentCell) && sameTextStyle(currentStyle, emptyTextStyle)) return data;
    return replaceEditedCell(data, activeCell, withTableCellContent(currentCell, content, contentOptions));
  }
  const styledCell = withTableCellContent(currentCell, content, contentOptions) as TableCell;
  const cellType = currentCell.type || 'auto';
  if (activeCell.formulaEntry && draftText.startsWith('=') && (cellType === 'text' || cellType === 'checkbox')) {
    const formulaCell = { ...styledCell };
    delete formulaCell.type;
    delete formulaCell.format;
    delete formulaCell.autoValueType;
    return replaceEditedCell(data, activeCell, formulaCell);
  }
  if (activeCell.typedReplacement && cellType === 'datetime') {
    return replaceEditedCell(data, activeCell, applyTableDateInput(styledCell, styledCell.content, { today: activeCell.today, locale: activeCell.locale }));
  }
  if (!draftText.startsWith('=') && cellType === 'auto') return applyAutoCellDraft(data, currentCell, styledCell, draftText, activeCell);
  if (!draftText.startsWith('=') && cellType === 'number') return applyNumberCellDraft(data, currentCell, styledCell, draftText, activeCell);
  return setTableCellContent(data as TableData, activeCell.rowId, activeCell.columnId, styledCell.content);
};

/** The cells inside the selection bounds, row by row. */
const getSelectedCells = (data: TableData, bounds: SelectionBounds) => {
  const cells: TableCell[] = [];
  for (let rowIndex = bounds.startRow; rowIndex <= bounds.endRow; rowIndex += 1) {
    const row = data.rows[rowIndex];
    for (let columnIndex = bounds.startColumn; columnIndex <= bounds.endColumn; columnIndex += 1) {
      cells.push(getTableCellAt(data, row?.id, data.columns[columnIndex]?.id));
    }
  }
  return cells;
};

/** Returns the shared value, `'mixed'` for different values, or `fallback` for no values. */
const summarizeValues = <T>(values: T[], fallback: T): T | 'mixed' => {
  if (!values.length) return fallback;
  return values.some(value => value !== values[0]) ? 'mixed' : values[0];
};

export const summarizeSelectedBold = (data: TableData, bounds: SelectionBounds | null) =>
  bounds ? summarizeValues(getSelectedCells(data, bounds).map(getTableCellBold), false) : false;

export const summarizeSelectedTextStyle = (data: TableData, bounds: SelectionBounds | null) => {
  if (!bounds) return { textColor: null, highlight: null };
  const cells = getSelectedCells(data, bounds);
  return {
    textColor: summarizeValues(cells.map(getTableCellTextColor), null) ?? null,
    highlight: summarizeValues(cells.map(getTableCellHighlight), null) ?? null
  };
};

const getFormatEntry = (cell: TableCell): TableFormatEntry => {
  const type = cell.type || 'auto';
  return { type, format: getTableCellFormat(type, cell.format || {}) };
};

const anchorCellFormat = (selectedCell: TableCell | null) => getTableCellFormat(selectedCell?.type || 'auto', selectedCell?.format || {});

const mixedFormatFields = (entries: TableFormatEntry[]) => {
  const mixedFields = new Set<string>();
  const firstEntry = entries[0];
  if (firstEntry && entries.some(entry => entry.type !== firstEntry.type)) mixedFields.add('type');
  const fields = new Set<string>(entries.flatMap(entry => Object.keys(entry.format)));
  for (const field of fields) {
    const firstValue = firstEntry?.format[field];
    if (entries.some(entry => !Object.hasOwn(entry.format, field) || !Object.is(entry.format[field], firstValue))) mixedFields.add(field);
  }
  return [...mixedFields];
};

export const summarizeSelectedNumberFormat = (data: TableData, bounds: SelectionBounds | null, selectedCell: TableCell | null) => {
  const cellFormat = anchorCellFormat(selectedCell);
  if (!bounds) return { cellFormat, numberFormatMixed: false, mixedNumberFormatFields: [], numericFormatEnabled: false, currencyFormatEnabled: false };
  const entries = getSelectedCells(data, bounds).map(getFormatEntry);
  const mixedNumberFormatFields = mixedFormatFields(entries);
  return {
    cellFormat,
    numberFormatMixed: mixedNumberFormatFields.length > 0,
    mixedNumberFormatFields,
    numericFormatEnabled: entries.every(entry => isTableNumericCellType(entry.type)),
    currencyFormatEnabled: entries.every(entry => entry.type === 'currency')
  };
};

const readDateFormatField = (entry: TableFormatEntry, field: string) => field === 'type' ? entry.type : entry.format[field];

const canSetFormatNone = (entries: TableFormatEntry[], field: 'dateFormat' | 'timeFormat') =>
  entries.every(entry => validateTableCellFormat({ ...entry.format, [field]: 'none' }, 'datetime') === null);

export const summarizeSelectedDateFormat = (data: TableData, bounds: SelectionBounds | null, selectedCell: TableCell | null) => {
  const cellFormat = anchorCellFormat(selectedCell);
  if (!bounds) return { cellFormat, dateFormatEnabled: false, mixedDateFormatFields: [], canSetDateFormatNone: false, canSetTimeFormatNone: false };
  const entries = getSelectedCells(data, bounds).map(getFormatEntry);
  const dateFormatEnabled = entries.every(entry => entry.type === 'datetime');
  const first = entries[0];
  const mixedDateFormatFields = ['type', 'dateFormat', 'timeFormat'].filter(field => {
    const firstValue = first ? readDateFormatField(first, field) : undefined;
    return entries.some(entry => !Object.is(readDateFormatField(entry, field), firstValue));
  });
  return {
    cellFormat,
    dateFormatEnabled,
    mixedDateFormatFields,
    canSetDateFormatNone: dateFormatEnabled && canSetFormatNone(entries, 'dateFormat'),
    canSetTimeFormatNone: dateFormatEnabled && canSetFormatNone(entries, 'timeFormat')
  };
};

/** Presentation fields that describe the focused cell and the selection size. */
export const selectedCellFields = (selectedCell: TableCell | null, bounds: SelectionBounds | null, counts: { rows: number; columns: number; focusRow: number; focusColumn: number }) => {
  const selectedRows = bounds ? bounds.endRow - bounds.startRow + 1 : 0;
  const selectedColumns = bounds ? bounds.endColumn - bounds.startColumn + 1 : 0;
  return {
    cellType: selectedCell?.type || 'auto',
    backgroundColor: selectedCell?.backgroundColor || null,
    textAlign: selectedCell?.textAlign || 'left',
    verticalAlign: selectedCell?.verticalAlign || 'top',
    selectedRows,
    selectedColumns,
    canInsertRow: selectedRows > 0 && counts.rows + selectedRows <= MAX_TABLE_ROWS
      && (counts.rows + selectedRows) * counts.columns <= MAX_TABLE_CELLS,
    canInsertColumn: selectedColumns > 0 && counts.columns + selectedColumns <= MAX_TABLE_COLUMNS
      && counts.rows * (counts.columns + selectedColumns) <= MAX_TABLE_CELLS,
    canDeleteRow: counts.rows > selectedRows && counts.focusRow >= 0,
    canDeleteColumn: counts.columns > selectedColumns && counts.focusColumn >= 0
  };
};

export const cellJustifyContent = (verticalAlign: string | undefined) => {
  if (verticalAlign === 'bottom') return 'flex-end';
  return verticalAlign === 'middle' ? 'center' : 'flex-start';
};

/** Ctrl or Cmd + B without other modifiers or composition. */
export const isBoldShortcut = (event: { defaultPrevented: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; key: string; keyCode: number; nativeEvent?: { isComposing?: boolean } }) =>
  !event.defaultPrevented && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
    && event.key.toLowerCase() === 'b' && !event.nativeEvent?.isComposing && event.keyCode !== 229;

export const isAxisIndexSelected = (bounds: SelectionBounds | null, axis: 'row' | 'column', index: number) => {
  if (!bounds) return false;
  return axis === 'row'
    ? index >= bounds.startRow && index <= bounds.endRow
    : index >= bounds.startColumn && index <= bounds.endColumn;
};
