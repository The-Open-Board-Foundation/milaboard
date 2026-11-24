import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { CardProps, ItemData } from '../../tools/cardConfiguration';
import { getSetEditing, getUpdateItemData } from '../../tools/toolContext';
import type { NoteNode } from '../notes/noteTypes';
import type { EditingCell, TableCell, TableColumn, TableData, TableLatestState, TableRow } from './tableTypes';
import { getItemDimensions } from '../../../shared/domain/itemGeometry';
import { createNoteContent, getNoteText, validateNoteContent } from '../../../shared/domain/noteContent';
import { getTableDimensions, TABLE_DEFAULT_ROW_HEIGHT, patchTableCells, setTableCellContent, toggleTableCheckbox, toggleTableCaptionVisibility, toggleTableTitleVisibility, validateTableContent } from '../../../shared/domain/tableContent';
import { useOptionalItemPresentationActions } from '../items/ItemPresentationActionsContext';
import { useNoteEditing } from '../notes/useNoteEditing';
import { getTableCellPresentation } from './tableCellPresentation';
import { formatTableCellValue } from './tableCellFormatting';
import { applyTableDateInput } from '../../../shared/domain/tableDateInputCell';
import { getTableCellBold, getTableCellHighlight, getTableCellTextColor, getTableCellTextStyle, normalizeTableCellTextStyle, replaceTableCellText, withTableCellContent } from '../../../shared/domain/tableTextStyle';
import { getTableCellFormat, isTableNumericCellType, validateTableCellFormat } from '../../../shared/domain/tableCellFormat';
import useTableFormulaValues from './useTableFormulaValues';
import { useTableCellActions } from './useTableCellActions';
import { getLocalTableToday, useTableDateEditing } from './useTableDateEditing';
import { handleTableDateEditorKey } from './tableDateEditorKeys';
import { useTableSelection } from './useTableSelection';
import { useTableResize } from './useTableResize';
import { useTableRowLayout } from './useTableRowLayout';
import { resolveTableSelection, tableSelectionSignature } from '../../../shared/domain/tableSelection';
import TableCellContextMenu from './TableCellContextMenu';
import NoteContentView from '../notes/NoteContentView';
import AttachedComments from '../comments/AttachedComments';
import TableMetadata from './TableMetadata';
import { getTableColumnScale } from './tableDisplayGeometry';
import './tables.css';
import { resolveTableLocale } from '../../../shared/domain/tableLocale';
import { formatTableNumberInput, isCanonicalTableNumber, parseLocalizedTableNumber } from '../../../shared/domain/tableNumericInput';
import ItemReactionControl from '../items/ItemReactionControl';
import OwnerPreviewItemReactionControl from '../public-sharing/OwnerPreviewItemReactionControl';

const NoteRichEditor = lazy(() => import('../notes/NoteRichEditor'));
const TableDateEditor = lazy(() => import('./TableDateEditor'));
// An empty table has no rows. validateTableContent reports it as an error.
const EMPTY_TABLE_DATA = Object.freeze({}) as TableData;

/** The type and number format of one selected cell. */
interface TableFormatEntry {
  type: string;
  format: Record<string, unknown>;
}

const cellKey = (rowId: string, columnId: string) => `${rowId}\u0000${columnId}`;
const snapshotCell = (cell: TableCell | undefined) => {
  try { return JSON.stringify(cell || {}); } catch { return null; }
};

const columnLabel = (index: number) => {
  let value = index + 1;
  let label = '';
  while (value > 0) {
    value -= 1;
    label = String.fromCharCode(65 + value % 26) + label;
    value = Math.floor(value / 26);
  }
  return label;
};

export function TableCard({ item, ctx }: CardProps) {
  const {
    isSelected, isEditing, readOnly,
    itemPresentationKey, getItemDimensions: resolveDimensions
  } = ctx;
  const setItemEditing = getSetEditing(ctx);
  const updateItemData = getUpdateItemData(ctx);
  const tableLocale = resolveTableLocale(ctx.tableLocale);
  // Saved table data. validateTableContent checks it before the rows are used.
  const data = (item.data || EMPTY_TABLE_DATA) as TableData;
  const dimensions = resolveDimensions?.(item) || getItemDimensions(item);
  const tableError = validateTableContent(data);
  const baseRows = useMemo(() => tableError ? [] : data.rows, [data.rows, tableError]);
  const baseColumns = useMemo(() => tableError ? [] : data.columns, [data.columns, tableError]);
  const formulas = useTableFormulaValues(data, item.id);
  const [editing, setEditingCell] = useState<EditingCell | null>(null);
  const [editingMetadata, setEditingMetadata] = useState<'title' | 'caption' | null>(null);
  const [draft, setDraft] = useState<NoteNode | string | null>(null);
  const [draftEmptyTextStyle, setDraftEmptyTextStyle] = useState<{ bold: boolean; textColor: string | null; highlight: string | null }>({ bold: false, textColor: null, highlight: null });
  const [error, setError] = useState('');
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef(null);
  const editSessionRef = useRef(0);
  const latestDraftRef = useRef<NoteNode | string | null>(null);
  const latestEmptyTextStyleRef = useRef<{ bold: boolean; textColor: string | null; highlight: string | null }>({ bold: false, textColor: null, highlight: null });
  const finishCellRef = useRef<(() => Promise<boolean> | boolean) | null>(null);
  const finishPromiseRef = useRef<Promise<boolean> | null>(null);
  const tableDateInputRef = useRef<HTMLInputElement | null>(null);
  const latestRef = useRef<TableLatestState>({
    item, data, selected: null, editing: null, editingMetadata: null, draft: null,
    draftEmptyTextStyle: null, readOnly, updateItemData, setItemEditing, itemPresentationKey, isSelected
  });
  const headerSelectionRef = useRef(0);
  const metadataToggleRef = useRef(0);
  const metadataLifecycleRef = useRef(0);
  const metadataEditorRef = useRef<Partial<Record<'title' | 'caption', (field: 'title' | 'caption') => unknown>>>({});
  const tableSelection = useTableSelection(data, rootRef);
  const {
    selection: selected, bounds: selectedBounds, setSelection: setTableSelection,
    selectCell: setSelectedTableCell, selectRow: selectSelectedTableRow, selectColumn: selectSelectedTableColumn,
    handlePointerDown: handleCellPointerDown,
    handleKeyDown: handleCellKeyDown, consumeSuppressedClick,
    isCellSelected: isTableCellSelected
  } = tableSelection;
  useLayoutEffect(() => {
    latestRef.current = { item, data, selected, editing, editingMetadata, draft, draftEmptyTextStyle, readOnly, updateItemData, setItemEditing, itemPresentationKey, isSelected };
    latestDraftRef.current = draft;
    latestEmptyTextStyleRef.current = draftEmptyTextStyle;
  }, [data, draft, draftEmptyTextStyle, editing, editingMetadata, isSelected, item, itemPresentationKey, readOnly, selected, setItemEditing, updateItemData]);
  useLayoutEffect(() => {
    metadataLifecycleRef.current += 1;
    return () => {
      metadataLifecycleRef.current += 1;
      metadataToggleRef.current += 1;
    };
  }, [item.id, itemPresentationKey]);

  const itemPresentationActions = useOptionalItemPresentationActions();
  useLayoutEffect(() => {
    if (itemPresentationActions && !isSelected && !editing && !editingMetadata
        && itemPresentationActions.getActiveItemPresentationKey() === (itemPresentationKey ?? null)) {
      itemPresentationActions.setActiveItemPresentation(null);
    }
  }, [editing, editingMetadata, isSelected, itemPresentationActions, itemPresentationKey]);
  const { finishActiveEditor } = useNoteEditing();
  const { active: activeDateEditing, error: dateEditingError, begin: beginDateEditing, finish: finishDateEditing,
    cancel: cancelDateEditing, updateParts: updateDateParts, updateText: updateDateText } = useTableDateEditing({
    item, itemPresentationKey, readOnly, updateItemData, setItemEditing, finishActiveEditor, tableLocale
  });
  const rowLayout = useTableRowLayout({ gridRef, rows: baseRows, scopeKey: itemPresentationKey || item.id });
  const onMetadataBeginEditReady = useCallback((field: 'title' | 'caption', callback: ((field: 'title' | 'caption') => unknown) | null) => {
    if (callback) metadataEditorRef.current[field] = callback;
    else delete metadataEditorRef.current[field];
  }, []);

  const resize = useTableResize({
    data,
    itemId: item.id,
    itemPresentationKey,
    updateItemData,
    readOnly,
    enabled: isSelected,
    availableWidth: ctx.availableWidth,
    isColumnCard: ctx.isColumnCard,
    resizeContext: ctx.resizeContext,
    beginContentInteraction: ctx.beginContentInteraction,
    endContentInteraction: ctx.endContentInteraction,
    finishActiveEditor,
    readRowHeights: rowLayout.readRowHeights,
    onError: setError
  });
  const rows = resize.preview?.rows || baseRows;
  const columns = resize.preview?.columns || baseColumns;
  const layoutDimensions = getTableDimensions({ rows, columns });
  const columnScale = getTableColumnScale(layoutDimensions.width, ctx);
  const displayColumnWidths = useMemo(() => columns.map((column: TableColumn) => column.width * columnScale), [columnScale, columns]);
  const displayWidth = displayColumnWidths.reduce((total: number, width: number) => total + width, 0);

  const selectCell = useCallback((rowIndex: number, columnIndex: number, rowId: string, columnId: string, focus = false, extend = false) => {
    if (readOnly) setItemEditing(false);
    itemPresentationActions?.setActiveItemPresentation(itemPresentationKey);
    setSelectedTableCell(rowIndex, columnIndex, { focus, extend });
  }, [itemPresentationActions, itemPresentationKey, readOnly, setItemEditing, setSelectedTableCell]);

  const selectHeaderAxis = useCallback(async (axis: 'row' | 'column', axisId: string, extend = false) => {
    const initial = latestRef.current;
    if (!initial) return;
    const ticket = ++headerSelectionRef.current;
    const ownerId = initial.item.id;
    const scopeKey = initial.itemPresentationKey;
    if (!initial.readOnly && (await finishActiveEditor()) === false) return;
    const current = latestRef.current;
    if (headerSelectionRef.current !== ticket || !rootRef.current || !current || current.item.id !== ownerId || current.itemPresentationKey !== scopeKey
        || (!current.readOnly && itemPresentationActions && itemPresentationActions.getActiveItemPresentationKey() !== scopeKey)) return;
    const index = current.data?.[axis === 'row' ? 'rows' : 'columns']?.findIndex((entry: { id: string }) => entry?.id === axisId) ?? -1;
    if (index < 0) return;
    itemPresentationActions?.setActiveItemPresentation(scopeKey);
    if (axis === 'row') selectSelectedTableRow(index, { extend, focus: true });
    else selectSelectedTableColumn(index, { extend, focus: true });
  }, [finishActiveEditor, itemPresentationActions, selectSelectedTableColumn, selectSelectedTableRow]);

  const toggleMetadataVisibility = useCallback(async (field: 'title' | 'caption') => {
    const initial = latestRef.current;
    if (!rootRef.current?.isConnected || !initial || initial.readOnly || !initial.isSelected || !['title', 'caption'].includes(field)) return false;
    const lifecycle = metadataLifecycleRef.current;
    const ticket = ++metadataToggleRef.current;
    const itemId = initial.item.id;
    const scopeKey = initial.itemPresentationKey;
    if ((await finishActiveEditor()) === false) return false;
    const current = latestRef.current;
    if (!rootRef.current?.isConnected || metadataLifecycleRef.current !== lifecycle || metadataToggleRef.current !== ticket
        || !current || current.readOnly || !current.isSelected || current.item.id !== itemId
        || current.itemPresentationKey !== scopeKey) return false;
    const wasHidden = current.data[field === 'title' ? 'showTitle' : 'showCaption'] !== true;
    itemPresentationActions?.setActiveItemPresentation(scopeKey);
    await current.updateItemData(itemId, (currentData: ItemData) => {
      const latest = latestRef.current;
      if (!rootRef.current?.isConnected || metadataLifecycleRef.current !== lifecycle || metadataToggleRef.current !== ticket
          || !latest || latest.readOnly || !latest.isSelected || latest.item.id !== itemId
          || latest.itemPresentationKey !== scopeKey) return currentData;
      return field === 'title' ? toggleTableTitleVisibility(currentData) : toggleTableCaptionVisibility(currentData);
    });
    const latest = latestRef.current;
    if (wasHidden && rootRef.current?.isConnected && metadataLifecycleRef.current === lifecycle
        && metadataToggleRef.current === ticket && latest?.isSelected && latest.item.id === itemId
        && latest.itemPresentationKey === scopeKey) await metadataEditorRef.current[field]?.(field);
    return true;
  }, [finishActiveEditor, itemPresentationActions]);

  const openCell = useCallback(async (rowIndex: number, columnIndex: number, rowId: string, columnId: string, contentOverride: TableCell['content'] | null = null) => {
    if (latestRef.current.readOnly) return;
    const ownerId = latestRef.current.item.id;
    const scopeKey = latestRef.current.itemPresentationKey;
    const session = editSessionRef.current;
    if (latestRef.current.editingMetadata && (await finishActiveEditor()) === false) return;
    if (activeDateEditing && (await finishDateEditing()) === false) return;
    if (latestRef.current.readOnly || latestRef.current.item.id !== ownerId || latestRef.current.itemPresentationKey !== scopeKey) return;
    if (latestRef.current.editing && (latestRef.current.editing.rowId !== rowId || latestRef.current.editing.columnId !== columnId)) {
      if (!(await finishCellRef.current?.()) || editSessionRef.current !== session) return;
    }
    if (latestRef.current.readOnly || latestRef.current.item.id !== ownerId || latestRef.current.itemPresentationKey !== scopeKey) return;
    if (editSessionRef.current !== session) return;
    const current = latestRef.current.data.cells?.[rowId]?.[columnId];
    let content = contentOverride || current?.content || createNoteContent();
    const currentText = current?.content ? getNoteText({ content: current.content }) : '';
    const currentType = current?.type || 'auto';
    const isEditableNumber = currentType === 'number'
      || (currentType === 'auto' && current?.autoValueType !== 'text' && !/^(?:TRUE|FALSE)$/i.test(currentText));
    if (!contentOverride && isEditableNumber && !currentText.startsWith('=') && isCanonicalTableNumber(currentText)) {
      const localizedText = formatTableNumberInput(currentText, tableLocale);
      if (localizedText !== currentText) content = replaceTableCellText(current || {}, localizedText).content as NoteNode;
    }
    editSessionRef.current += 1;
    setSelectedTableCell(rowIndex, columnIndex);
    latestDraftRef.current = content;
    setDraft(content);
    setError('');
    const baselineCell = latestRef.current.data.cells?.[rowId]?.[columnId] || {};
    const initialEmptyTextStyle = normalizeTableCellTextStyle(getTableCellTextStyle(baselineCell));
    latestEmptyTextStyleRef.current = initialEmptyTextStyle;
    setDraftEmptyTextStyle(initialEmptyTextStyle);
    setEditingCell({ rowIndex, columnIndex, rowId, columnId, baselineCell: snapshotCell(baselineCell), today: getLocalTableToday(), locale: tableLocale });
    setItemEditing(true);
  }, [activeDateEditing, finishActiveEditor, finishDateEditing, setItemEditing, setSelectedTableCell, tableLocale]);

  const openCellEditor = useCallback(async (rowIndex: number, columnIndex: number, rowId: string, columnId: string, anchor: HTMLElement | null) => {
    const initial = latestRef.current;
    if (!initial || initial.readOnly) return;
    const itemId = initial.item.id;
    const scopeKey = initial.itemPresentationKey;
    if (initial.editing && (initial.editing.rowId !== rowId || initial.editing.columnId !== columnId)
        && !(await finishCellRef.current?.())) return;
    const current = latestRef.current;
    if (!current || current.readOnly || current.item.id !== itemId || current.itemPresentationKey !== scopeKey) return;
    const cell = current.data.cells?.[rowId]?.[columnId] || {};
    const text = cell.content ? getNoteText({ content: cell.content }) : '';
    if ((cell.type || 'auto') === 'datetime' && !text.startsWith('=')) {
      const opened = await beginDateEditing(rowId, columnId, anchor);
      if (opened) setSelectedTableCell(rowIndex, columnIndex);
      return;
    }
    await openCell(rowIndex, columnIndex, rowId, columnId);
  }, [beginDateEditing, openCell, setSelectedTableCell]);

  const finishCell = useCallback(() => {
    if (finishPromiseRef.current) return finishPromiseRef.current;
    const current = latestRef.current;
    if (!current.editing) return true;
    if (current.readOnly) {
      setEditingCell(null);
      current.setItemEditing(false);
      return true;
    }
    const session = editSessionRef.current;
    const content = latestDraftRef.current ?? current.draft;
    const emptyTextStyle = latestEmptyTextStyleRef.current;
    const validationError = validateNoteContent(content);
    if (validationError) {
      setError(validationError);
      return false;
    }
    const { item: activeItem, editing: activeCell, updateItemData } = current;
    if (latestRef.current.item.id !== activeItem.id || latestRef.current.itemPresentationKey !== current.itemPresentationKey) return false;
    if (!current.data.rows?.some((row: TableRow) => row?.id === activeCell.rowId)
        || !current.data.columns?.some((column: TableColumn) => column?.id === activeCell.columnId)) {
      setError('This cell no longer exists. Your text is still available in the editor.');
      return false;
    }
    let applied = false;
    let applyError: Error | null = null;
    const result: Promise<boolean> = Promise.resolve().then(() => updateItemData(activeItem.id, (currentData: ItemData) => {
      const latest = latestRef.current;
      if (!rootRef.current?.isConnected || editSessionRef.current !== session || !latest || latest.readOnly
          || latest.item.id !== activeItem.id || latest.itemPresentationKey !== current.itemPresentationKey) return currentData;
      if (!currentData || !currentData.rows?.some((row: TableRow) => row.id === activeCell.rowId)
          || !currentData.columns?.some((column: TableColumn) => column.id === activeCell.columnId)) return currentData;
      const currentCell = currentData.cells?.[activeCell.rowId]?.[activeCell.columnId] || {};
      if (snapshotCell(currentCell) !== activeCell.baselineCell) return currentData;
      try {
        const draftText = getNoteText({ content });
        let nextData;
        if (!draftText) {
          const currentText = currentCell.content ? getNoteText({ content: currentCell.content }) : '';
          const currentStyle = normalizeTableCellTextStyle(getTableCellTextStyle(currentCell));
          if (!currentText && currentStyle.bold === emptyTextStyle.bold
              && currentStyle.textColor === emptyTextStyle.textColor && currentStyle.highlight === emptyTextStyle.highlight) {
            applied = true;
            return currentData;
          }
          nextData = patchTableCells(currentData, [{ rowId: activeCell.rowId, columnId: activeCell.columnId,
            replace: true, patch: withTableCellContent(currentCell, content, {
              emptyBold: emptyTextStyle.bold, emptyTextColor: emptyTextStyle.textColor, emptyHighlight: emptyTextStyle.highlight
            }) }]);
          applied = true;
          return nextData;
        }
        const styledCell = withTableCellContent(currentCell, content, {
          emptyBold: emptyTextStyle.bold, emptyTextColor: emptyTextStyle.textColor, emptyHighlight: emptyTextStyle.highlight
        });
        const cellType = currentCell.type || 'auto';
        if (cellType === 'auto' && !draftText.startsWith('=')) {
          const originalText = currentCell.content ? getNoteText({ content: currentCell.content }) : '';
          const keepMarkedText = currentCell.autoValueType === 'text' && draftText === originalText;
          const numeric = keepMarkedText ? null : parseLocalizedTableNumber(draftText, activeCell.locale);
          if (numeric) {
            const canonical = isCanonicalTableNumber(originalText) && draftText === formatTableNumberInput(originalText, activeCell.locale)
              ? originalText : numeric.canonical;
            const numericCell: Record<string, unknown> = { ...replaceTableCellText(styledCell, canonical), type: 'number' };
            delete numericCell.autoValueType;
            nextData = patchTableCells(currentData, [{ rowId: activeCell.rowId, columnId: activeCell.columnId, replace: true, patch: numericCell }]);
          } else if (keepMarkedText || isCanonicalTableNumber(draftText)) {
            const textCell = { ...styledCell, autoValueType: 'text' };
            nextData = patchTableCells(currentData, [{ rowId: activeCell.rowId, columnId: activeCell.columnId, replace: true, patch: textCell }]);
          } else {
            const convertedCell = applyTableDateInput(styledCell, styledCell.content, { today: activeCell.today, locale: activeCell.locale });
            nextData = patchTableCells(currentData, [{ rowId: activeCell.rowId, columnId: activeCell.columnId, replace: true, patch: convertedCell }]);
          }
        } else if (cellType === 'number' && !draftText.startsWith('=')) {
          const numeric = parseLocalizedTableNumber(draftText, activeCell.locale);
          if (numeric) {
            const originalText = currentCell.content ? getNoteText({ content: currentCell.content }) : '';
            const canonical = isCanonicalTableNumber(originalText) && draftText === formatTableNumberInput(originalText, activeCell.locale)
              ? originalText : numeric.canonical;
            const numericCell = replaceTableCellText(styledCell, canonical);
            nextData = patchTableCells(currentData, [{ rowId: activeCell.rowId, columnId: activeCell.columnId, replace: true, patch: numericCell }]);
          } else {
            nextData = setTableCellContent(currentData, activeCell.rowId, activeCell.columnId, styledCell.content);
          }
        } else {
          nextData = setTableCellContent(currentData, activeCell.rowId, activeCell.columnId, styledCell.content);
        }
        applied = true;
        return nextData;
      } catch (saveError) {
        // A thrown value is usually an Error. The message shows only when it exists.
        applyError = saveError as Error;
        return currentData;
      }
    })).then(() => {
      if (!applied) {
        if (editSessionRef.current === session) setError(applyError?.message || 'This cell changed while you were editing it. Your text is still available in the editor.');
        return false;
      }
      if (latestRef.current.item.id === activeItem.id && latestRef.current.itemPresentationKey === current.itemPresentationKey
          && editSessionRef.current === session) {
        setEditingCell(null);
        current.setItemEditing(false);
        setError('');
      }
      return true;
    }).catch(saveError => {
      if (latestRef.current.item.id === activeItem.id && latestRef.current.itemPresentationKey === current.itemPresentationKey) setError(saveError?.message || 'This cell could not be saved.');
      return false;
    }).finally(() => {
      if (finishPromiseRef.current === result) finishPromiseRef.current = null;
    });
    finishPromiseRef.current = result;
    return result;
  }, []);

  useLayoutEffect(() => {
    finishCellRef.current = finishCell;
  }, [finishCell]);

  const navigateCell = useCallback(async (direction: number) => {
    const current = latestRef.current;
    if (!current.editing) return;
    const { rowIndex, columnIndex } = current.editing;
    const nextIndex = rowIndex * columns.length + columnIndex + direction;
    if (nextIndex < 0 || nextIndex >= rows.length * columns.length) {
      if (!(await finishCell())) return;
      requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>(`[aria-rowindex="${rowIndex + 1}"][aria-colindex="${columnIndex + 1}"]`)?.focus());
      return;
    }
    if (!(await finishCell())) return;
    const nextRowIndex = Math.floor(nextIndex / columns.length);
    const nextColumnIndex = nextIndex % columns.length;
    const row = rows[nextRowIndex];
    const column = columns[nextColumnIndex];
    selectCell(nextRowIndex, nextColumnIndex, row.id, column.id, true);
  }, [columns, finishCell, rows, selectCell]);

  const navigateFromDate = useCallback((direction: number, target: { rowId?: string; columnId?: string } | null | undefined) => {
    const rowIndex = rows.findIndex((row: TableRow) => row.id === target?.rowId);
    const columnIndex = columns.findIndex((column: TableColumn) => column.id === target?.columnId);
    if (rowIndex < 0 || columnIndex < 0) return;
    const nextIndex = rowIndex * columns.length + columnIndex + direction;
    if (nextIndex < 0 || nextIndex >= rows.length * columns.length) {
      requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>(`[aria-rowindex="${rowIndex + 1}"][aria-colindex="${columnIndex + 1}"]`)?.focus());
      return;
    }
    const nextRowIndex = Math.floor(nextIndex / columns.length);
    const nextColumnIndex = nextIndex % columns.length;
    const row = rows[nextRowIndex];
    const column = columns[nextColumnIndex];
    selectCell(nextRowIndex, nextColumnIndex, row.id, column.id, true);
  }, [columns, rows, selectCell]);

  useEffect(() => {
    if (!isEditing && activeDateEditing) void finishDateEditing();
  }, [activeDateEditing, finishDateEditing, isEditing]);

  const cellActions = useTableCellActions({
    item,
    itemPresentationKey,
    selection: selected,
    currencyDefault: ctx.currencyDefault || 'USD',
    readOnly,
    updateItemData,
    finishActiveEditor,
    commentActions: ctx.commentActions,
    containerId: ctx.columnId || null,
    onError: setError
  });
  const selectionRowIndex = selectedBounds?.focusRow ?? -1;
  const selectionColumnIndex = selectedBounds?.focusColumn ?? -1;
  const selectionRowId = data.rows[selectionRowIndex]?.id;
  const selectionColumnId = data.columns[selectionColumnIndex]?.id;
  const selectedCell = useMemo(() => selectionRowIndex >= 0 && selectionColumnIndex >= 0
    ? data.cells?.[selectionRowId]?.[selectionColumnId] || {}
    : null, [data.cells, selectionColumnId, selectionColumnIndex, selectionRowId, selectionRowIndex]);
  const selectedCellBold = useMemo(() => {
    if (!selectedBounds) return false;
    let first;
    for (let rowIndex = selectedBounds.startRow; rowIndex <= selectedBounds.endRow; rowIndex += 1) {
      const row = data.rows[rowIndex];
      for (let columnIndex = selectedBounds.startColumn; columnIndex <= selectedBounds.endColumn; columnIndex += 1) {
        const column = data.columns[columnIndex];
        const bold = getTableCellBold(data.cells?.[row?.id]?.[column?.id] || {});
        if (first === undefined) first = bold;
        else if (bold !== first) return 'mixed';
      }
    }
    return first === undefined ? false : first;
  }, [data.cells, data.columns, data.rows, selectedBounds]);
  const selectedCellTextStyle = useMemo(() => {
    if (!selectedBounds) return { textColor: null, highlight: null };
    let firstColor;
    let firstHighlight;
    let mixedColor = false;
    let mixedHighlight = false;
    for (let rowIndex = selectedBounds.startRow; rowIndex <= selectedBounds.endRow; rowIndex += 1) {
      const row = data.rows[rowIndex];
      for (let columnIndex = selectedBounds.startColumn; columnIndex <= selectedBounds.endColumn; columnIndex += 1) {
        const column = data.columns[columnIndex];
        const cell = data.cells?.[row?.id]?.[column?.id] || {};
        const color = getTableCellTextColor(cell);
        const highlight = getTableCellHighlight(cell);
        if (firstColor === undefined) firstColor = color;
        else if (firstColor !== color) mixedColor = true;
        if (firstHighlight === undefined) firstHighlight = highlight;
        else if (firstHighlight !== highlight) mixedHighlight = true;
      }
    }
    return { textColor: mixedColor ? 'mixed' : firstColor ?? null, highlight: mixedHighlight ? 'mixed' : firstHighlight ?? null };
  }, [data.cells, data.columns, data.rows, selectedBounds]);
  const selectedNumberFormat = useMemo(() => {
    const anchorType = selectedCell?.type || 'auto';
    const anchorFormat = getTableCellFormat(anchorType, selectedCell?.format || {});
    if (!selectedBounds) return { cellFormat: anchorFormat, numberFormatMixed: false, mixedNumberFormatFields: [], numericFormatEnabled: false, currencyFormatEnabled: false };
    const selectedFormats: TableFormatEntry[] = [];
    const mixedFields = new Set<string>();
    let numericFormatEnabled = true;
    let currencyFormatEnabled = true;
    for (let rowIndex = selectedBounds.startRow; rowIndex <= selectedBounds.endRow; rowIndex += 1) {
      const row = data.rows[rowIndex];
      for (let columnIndex = selectedBounds.startColumn; columnIndex <= selectedBounds.endColumn; columnIndex += 1) {
        const column = data.columns[columnIndex];
        const cell = data.cells?.[row?.id]?.[column?.id] || {};
        const type = cell.type || 'auto';
        const format = getTableCellFormat(type, cell.format || {});
        selectedFormats.push({ type, format });
        if (!isTableNumericCellType(type)) numericFormatEnabled = false;
        if (type !== 'currency') currencyFormatEnabled = false;
      }
    }
    const firstEntry = selectedFormats[0];
    if (firstEntry && selectedFormats.some(entry => entry.type !== firstEntry.type)) mixedFields.add('type');
    const fields = new Set<string>(selectedFormats.flatMap(entry => Object.keys(entry.format)));
    for (const field of fields) {
      const firstValue = firstEntry?.format[field];
      if (selectedFormats.some(entry => !Object.hasOwn(entry.format, field) || !Object.is(entry.format[field], firstValue))) {
        mixedFields.add(field);
      }
    }
    const mixedNumberFormatFields = [...mixedFields];
    return { cellFormat: anchorFormat, numberFormatMixed: mixedNumberFormatFields.length > 0, mixedNumberFormatFields, numericFormatEnabled, currencyFormatEnabled };
  }, [data.cells, data.columns, data.rows, selectedBounds, selectedCell]);
  const selectedDateFormat = useMemo(() => {
    const anchorType = selectedCell?.type || 'auto';
    const cellFormat = getTableCellFormat(anchorType, selectedCell?.format || {});
    if (!selectedBounds) return { cellFormat, dateFormatEnabled: false, mixedDateFormatFields: [], canSetDateFormatNone: false, canSetTimeFormatNone: false };
    const selectedFormats: TableFormatEntry[] = [];
    let dateFormatEnabled = true;
    for (let rowIndex = selectedBounds.startRow; rowIndex <= selectedBounds.endRow; rowIndex += 1) {
      const row = data.rows[rowIndex];
      for (let columnIndex = selectedBounds.startColumn; columnIndex <= selectedBounds.endColumn; columnIndex += 1) {
        const column = data.columns[columnIndex];
        const cell = data.cells?.[row?.id]?.[column?.id] || {};
        const type = cell.type || 'auto';
        if (type !== 'datetime') dateFormatEnabled = false;
        selectedFormats.push({ type, format: getTableCellFormat(type, cell.format || {}) });
      }
    }
    const first = selectedFormats[0];
    const mixed = new Set<string>();
    for (const field of ['type', 'dateFormat', 'timeFormat']) {
      const readValue = (entry: TableFormatEntry) => field === 'type' ? entry.type : entry.format[field];
      const firstValue = first ? readValue(first) : undefined;
      if (selectedFormats.some(entry => !Object.is(readValue(entry), firstValue))) mixed.add(field);
    }
    const canSetDateFormatNone = dateFormatEnabled && selectedFormats.every(entry =>
      validateTableCellFormat({ ...entry.format, dateFormat: 'none' }, 'datetime') === null);
    const canSetTimeFormatNone = dateFormatEnabled && selectedFormats.every(entry =>
      validateTableCellFormat({ ...entry.format, timeFormat: 'none' }, 'datetime') === null);
    return { cellFormat, dateFormatEnabled, mixedDateFormatFields: [...mixed], canSetDateFormatNone, canSetTimeFormatNone };
  }, [data.cells, data.columns, data.rows, selectedBounds, selectedCell]);
  useEffect(() => {
    if (selected && !selectedBounds) setTableSelection(null);
  }, [selected, selectedBounds, setTableSelection]);
  const entryCallbacksRef = useRef<Record<string, unknown> | null>(null);
  const editFormula = useCallback(async () => {
    if (readOnly || !selected || selectionRowIndex < 0 || selectionColumnIndex < 0) return false;
    const scope = itemPresentationKey;
    const itemId = item.id;
    if ((await finishActiveEditor()) === false) return false;
    const current = latestRef.current;
    if (!current || current.readOnly || current.item.id !== itemId || current.itemPresentationKey !== scope) return false;
    const currentBounds = resolveTableSelection(current.data, current.selected);
    const rowIndex = currentBounds?.focusRow ?? -1;
    const columnIndex = currentBounds?.focusColumn ?? -1;
    if (rowIndex < 0 || columnIndex < 0) return false;
    const rowId = current.data.rows[rowIndex]?.id;
    const columnId = current.data.columns[columnIndex]?.id;
    const cell = current.data.cells?.[rowId]?.[columnId] || {};
    const formula = cell.content ? getNoteText({ content: cell.content }) : '';
    const content = formula.startsWith('=') ? cell.content : replaceTableCellText(cell, '=').content as NoteNode;
    await openCell(rowIndex, columnIndex, rowId, columnId, content);
    return true;
  }, [finishActiveEditor, item.id, itemPresentationKey, openCell, readOnly, selected, selectionColumnIndex, selectionRowIndex]);

  const cellPresentation = useMemo(() => ({
    type: 'table',
    tableLocale,
    itemId: item.id,
    containerId: ctx.columnId || null,
    editingMetadata,
    titleVisible: data.showTitle === true,
    captionVisible: data.showCaption === true,
    toggleTitle: readOnly || !isSelected ? null : () => toggleMetadataVisibility('title'),
    toggleCaption: readOnly || !isSelected ? null : () => toggleMetadataVisibility('caption'),
    selectionSignature: tableSelection.signature,
    focusSelection: () => {
      requestAnimationFrame(() => {
        const selectedCell = rootRef.current?.querySelector('[role="gridcell"][tabindex="0"]');
        if (selectedCell instanceof HTMLElement) selectedCell.focus({ preventScroll: true });
      });
    },
    cellSelected: Boolean(selectedBounds) && !editingMetadata,
    cellType: selectedCell?.type || 'auto',
    cellBold: selectedCellBold,
    cellTextColor: selectedCellTextStyle.textColor,
    cellHighlight: selectedCellTextStyle.highlight,
    editingCell: Boolean(editing || activeDateEditing),
    cellFormat: selectedNumberFormat.cellFormat,
    dateFormatEnabled: selectedDateFormat.dateFormatEnabled,
    mixedDateFormatFields: selectedDateFormat.mixedDateFormatFields,
    canSetDateFormatNone: selectedDateFormat.canSetDateFormatNone,
    canSetTimeFormatNone: selectedDateFormat.canSetTimeFormatNone,
    numberFormatMixed: selectedNumberFormat.numberFormatMixed,
    mixedNumberFormatFields: selectedNumberFormat.mixedNumberFormatFields,
    numericFormatEnabled: selectedNumberFormat.numericFormatEnabled,
    currencyFormatEnabled: selectedNumberFormat.currencyFormatEnabled,
    backgroundColor: selectedCell?.backgroundColor || null,
    textAlign: selectedCell?.textAlign || 'left',
    verticalAlign: selectedCell?.verticalAlign || 'top',
    canDeleteRow: rows.length > (selectedBounds ? selectedBounds.endRow - selectedBounds.startRow + 1 : 0) && selectionRowIndex >= 0,
    canDeleteColumn: columns.length > (selectedBounds ? selectedBounds.endColumn - selectedBounds.startColumn + 1 : 0) && selectionColumnIndex >= 0,
    ...cellActions,
    editFormula: readOnly ? null : editFormula
  }), [activeDateEditing, cellActions, columns.length, ctx.columnId, data.showCaption, data.showTitle, editing, editingMetadata, editFormula, isSelected, item.id, readOnly, rows.length, selectedBounds, selectedCell, selectedCellBold, selectedCellTextStyle, selectedDateFormat, selectedNumberFormat, selectionColumnIndex, selectionRowIndex, tableLocale, tableSelection.signature, toggleMetadataVisibility]);
  useLayoutEffect(() => { entryCallbacksRef.current = cellPresentation; }, [cellPresentation]);
  const presentationEntry = useMemo(() => ({
    type: 'table', itemId: item.id, containerId: ctx.columnId || null,
    get selectionSignature() { return entryCallbacksRef.current?.selectionSignature || ''; },
    get editingMetadata() { return entryCallbacksRef.current?.editingMetadata || null; },
    get titleVisible() { return entryCallbacksRef.current?.titleVisible === true; },
    get captionVisible() { return entryCallbacksRef.current?.captionVisible === true; },
    get toggleTitle() { return entryCallbacksRef.current?.toggleTitle; },
    get toggleCaption() { return entryCallbacksRef.current?.toggleCaption; },
    get focusSelection() { return entryCallbacksRef.current?.focusSelection; },
    get cellSelected() { return entryCallbacksRef.current?.cellSelected || false; },
    get cellType() { return entryCallbacksRef.current?.cellType || 'auto'; },
    get cellBold() { return entryCallbacksRef.current?.cellBold ?? false; },
    get cellTextColor() { return entryCallbacksRef.current?.cellTextColor ?? null; },
    get cellHighlight() { return entryCallbacksRef.current?.cellHighlight ?? null; },
    get editingCell() { return entryCallbacksRef.current?.editingCell || false; },
    get cellFormat() { return entryCallbacksRef.current?.cellFormat || {}; },
    get tableLocale() { return entryCallbacksRef.current?.tableLocale || 'en-US'; },
    get dateFormatEnabled() { return entryCallbacksRef.current?.dateFormatEnabled || false; },
    get mixedDateFormatFields() { return entryCallbacksRef.current?.mixedDateFormatFields || []; },
    get canSetDateFormatNone() { return entryCallbacksRef.current?.canSetDateFormatNone || false; },
    get canSetTimeFormatNone() { return entryCallbacksRef.current?.canSetTimeFormatNone || false; },
    get numberFormatMixed() { return entryCallbacksRef.current?.numberFormatMixed || false; },
    get mixedNumberFormatFields() { return entryCallbacksRef.current?.mixedNumberFormatFields || []; },
    get numericFormatEnabled() { return entryCallbacksRef.current?.numericFormatEnabled || false; },
    get currencyFormatEnabled() { return entryCallbacksRef.current?.currencyFormatEnabled || false; },
    get backgroundColor() { return entryCallbacksRef.current?.backgroundColor || null; },
    get textAlign() { return entryCallbacksRef.current?.textAlign || 'left'; },
    get verticalAlign() { return entryCallbacksRef.current?.verticalAlign || 'top'; },
    get canDeleteRow() { return entryCallbacksRef.current?.canDeleteRow || false; },
    get canDeleteColumn() { return entryCallbacksRef.current?.canDeleteColumn || false; },
    get setCellType() { return entryCallbacksRef.current?.setCellType; },
    get setCellNumberFormat() { return entryCallbacksRef.current?.setCellNumberFormat; },
    get setCellDateFormat() { return entryCallbacksRef.current?.setCellDateFormat; },
    get setCellBold() { return entryCallbacksRef.current?.setCellBold; },
    get setCellTextColor() { return entryCallbacksRef.current?.setCellTextColor; },
    get setCellHighlight() { return entryCallbacksRef.current?.setCellHighlight; },
    get setCellBackground() { return entryCallbacksRef.current?.setCellBackground; },
    get setCellAlignment() { return entryCallbacksRef.current?.setCellAlignment; },
    get insertRow() { return entryCallbacksRef.current?.insertRow; },
    get insertColumn() { return entryCallbacksRef.current?.insertColumn; },
    get deleteRow() { return entryCallbacksRef.current?.deleteRow; },
    get deleteColumn() { return entryCallbacksRef.current?.deleteColumn; },
    get clearCells() { return entryCallbacksRef.current?.clearCells; },
    get copyCells() { return entryCallbacksRef.current?.copyCells; },
    get cutCells() { return entryCallbacksRef.current?.cutCells; },
    get pasteCells() { return entryCallbacksRef.current?.pasteCells; },
    get editFormula() { return entryCallbacksRef.current?.editFormula; }
  }), [ctx.columnId, item.id]);
  useLayoutEffect(() => {
    if (!itemPresentationActions || !itemPresentationKey) return undefined;
    itemPresentationActions.registerItemPresentation(itemPresentationKey, presentationEntry);
    return () => itemPresentationActions.unregisterItemPresentation(itemPresentationKey, presentationEntry);
  }, [itemPresentationActions, itemPresentationKey, presentationEntry]);
  const selectedCellKey = tableSelectionSignature(selected);
  useLayoutEffect(() => {
    if (itemPresentationActions && itemPresentationKey) itemPresentationActions.registerItemPresentation(itemPresentationKey, presentationEntry);
  }, [cellPresentation.backgroundColor, cellPresentation.canDeleteColumn, cellPresentation.canDeleteRow,
    cellPresentation.captionVisible, cellPresentation.editingMetadata, cellPresentation.titleVisible,
    cellPresentation.cellSelected, cellPresentation.cellType, cellPresentation.cellBold, cellPresentation.cellTextColor, cellPresentation.cellHighlight, cellPresentation.editingCell, cellPresentation.cellFormat, cellPresentation.dateFormatEnabled,
    cellPresentation.mixedDateFormatFields, cellPresentation.canSetDateFormatNone, cellPresentation.canSetTimeFormatNone,
    cellPresentation.numberFormatMixed,
    cellPresentation.mixedNumberFormatFields, cellPresentation.tableLocale,
    cellPresentation.toggleTitle, cellPresentation.toggleCaption, isSelected,
    cellPresentation.numericFormatEnabled, cellPresentation.currencyFormatEnabled, cellPresentation.textAlign, cellPresentation.verticalAlign,
    itemPresentationActions, itemPresentationKey, presentationEntry, selectedCellKey]);

  const openContextMenu = useCallback((event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    const rowId = target.getAttribute('data-row-id');
    const columnId = target.getAttribute('data-column-id');
    if (rowId === null || columnId === null) return;
    const rowIndex = rows.findIndex((row: TableRow) => row.id === rowId);
    const columnIndex = columns.findIndex((column: TableColumn) => column.id === columnId);
    if (rowIndex < 0 || columnIndex < 0) return;
    if (!isTableCellSelected(rowIndex, columnIndex)) selectCell(rowIndex, columnIndex, rowId, columnId);
    else itemPresentationActions?.setActiveItemPresentation(itemPresentationKey);
    setMenuPoint({ x: event.clientX, y: event.clientY });
  }, [columns, itemPresentationActions, itemPresentationKey, rows, selectCell, isTableCellSelected]);
  const closeContextMenu = useCallback(({ restoreFocus = false }: { restoreFocus?: boolean } = {}) => {
    setMenuPoint(null);
    if (!restoreFocus) return;
    requestAnimationFrame(() => {
      const selectedCell = rootRef.current?.querySelector('[role="gridcell"][tabindex="0"]');
      if (selectedCell instanceof HTMLElement) selectedCell.focus({ preventScroll: true });
    });
  }, []);

  useEffect(() => {
    if (!isEditing && editing) void finishCell();
  }, [editing, finishCell, isEditing]);

  const activeDateIdentity = activeDateEditing
    ? `${activeDateEditing.scopeKey}:${activeDateEditing.itemId}:${activeDateEditing.rowId}:${activeDateEditing.columnId}`
    : '';
  useEffect(() => {
    if (!activeDateIdentity) return;
    const frame = requestAnimationFrame(() => {
      const input = tableDateInputRef.current;
      if (input instanceof HTMLInputElement) {
        input.focus({ preventScroll: true });
        input.select();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [activeDateIdentity]);

  const visibleEditing = readOnly ? null : editing;
  const showAxisLabels = isSelected || Boolean(visibleEditing) || Boolean(activeDateEditing);
  const discardRichDraft = () => {
    if (finishPromiseRef.current || !rootRef.current?.isConnected) return;
    const current = latestRef.current;
    const activeCell = current?.editing;
    if (!activeCell || current.readOnly || current.item.id !== item.id || current.itemPresentationKey !== itemPresentationKey) return;
    editSessionRef.current += 1;
    latestDraftRef.current = null;
    latestRef.current = { ...current, editing: null, draft: null };
    setDraft(null);
    setEditingCell(null);
    setError('');
    current.setItemEditing(false);
    requestAnimationFrame(() => {
      const cell = rootRef.current?.querySelector(`[aria-rowindex="${activeCell.rowIndex + 1}"][aria-colindex="${activeCell.columnIndex + 1}"]`);
      if (cell instanceof HTMLElement) cell.focus({ preventScroll: true });
    });
  };

  if (tableError) {
    return <div className="table-card table-card-error" style={{ width: dimensions.width, height: dimensions.height }} role="alert">This table cannot be displayed because its data is invalid.</div>;
  }

  return (
    <div ref={rootRef} data-item-presentation-owner-id={item.id} onFocusCapture={() => {
      if (!readOnly) itemPresentationActions?.setActiveItemPresentation(itemPresentationKey);
    }} className={`table-card ${isSelected ? 'table-card-selected mila-card-selected' : ''}`} data-table-owner-id={item.id} style={{ width: displayWidth, minHeight: layoutDimensions.height }}>
      <TableMetadata key={`${item.id}:title`} field="title" item={item} data={data} itemPresentationKey={itemPresentationKey} isSelected={isSelected} readOnly={readOnly}
        setItemEditing={setItemEditing} updateItemData={updateItemData} onEditingChange={setEditingMetadata}
        onBeginEditReady={onMetadataBeginEditReady} />
      {ctx.ownerPreviewReaction ? <OwnerPreviewItemReactionControl key={`owner-preview:${itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
        item={item} containerId={ctx.columnId || null} actions={ctx.ownerPreviewReaction} /> : <ItemReactionControl key={`${ctx.commentActions?.scopeToken || ''}:${itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
        itemId={item.id} containerId={ctx.columnId || null} reactions={data.reactions}
        actorId={ctx.commentActions?.actorId}
        canReact={!readOnly && ctx.commentActions?.canWriteItems === true}
        pending={ctx.commentActions?.hasPending === true}
        scopeKey={`${ctx.commentActions?.scopeToken || ''}:${itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
        showAdd={false}
        onToggleReaction={(emoji: string) => ctx.commentActions?.sendItemReaction?.({ itemId: ctx.columnId || item.id, cardId: ctx.columnId ? item.id : undefined, emoji })} />}
      <div ref={gridRef} className="table-grid-frame">
        <div className="table-grid" role="grid" aria-label="Table" style={{ gridTemplateColumns: displayColumnWidths.map((width: number) => `${width}px`).join(' '), gridTemplateRows: rows.map((row: TableRow) => `minmax(${row.height || TABLE_DEFAULT_ROW_HEIGHT}px, max-content)`).join(' ') }}>
        {rows.map((row: TableRow, rowIndex: number) => (
          <div className="table-grid-row" role="row" key={row.id}>
            {columns.map((column: TableColumn, columnIndex: number) => {
              const cell = data.cells?.[row.id]?.[column.id] || {};
              const activeDate = !readOnly && activeDateEditing?.rowId === row.id && activeDateEditing?.columnId === column.id;
              const displayCell = activeDate ? activeDateEditing.previewCell || cell : cell;
              const { textStyleCss, value, isFormula, hasScalarValue } = getTableCellPresentation(
                displayCell, formulas.values?.[row.id]?.[column.id], formulas.pending
              );
              const isActive = visibleEditing?.rowId === row.id && visibleEditing?.columnId === column.id || activeDate;
              const isCellSelected = isTableCellSelected(rowIndex, columnIndex);
              const isAnchorCell = selectedBounds?.anchorRow === rowIndex && selectedBounds?.anchorColumn === columnIndex;
              const isFocusCell = selectedBounds?.focusRow === rowIndex && selectedBounds?.focusColumn === columnIndex;
              const label = `Row ${rowIndex + 1}, column ${columnLabel(columnIndex)}`;
              const background = cell.backgroundColor || 'var(--mila-card-bg)';
              const verticalAlign = cell.verticalAlign || 'top';
              const justifyContent = verticalAlign === 'bottom' ? 'flex-end' : verticalAlign === 'middle' ? 'center' : 'flex-start';
              const rangeShadows = isCellSelected && selectedBounds ? [
                rowIndex === selectedBounds.startRow && 'inset 0 2px var(--mila-card-text)',
                rowIndex === selectedBounds.endRow && 'inset 0 -2px var(--mila-card-text)',
                columnIndex === selectedBounds.startColumn && 'inset 2px 0 var(--mila-card-text)',
                columnIndex === selectedBounds.endColumn && 'inset -2px 0 var(--mila-card-text)'
              ].filter(Boolean).join(', ') : undefined;
              return (
                <div key={column.id} role="gridcell" data-row-id={row.id} data-column-id={column.id} aria-label={label} aria-rowindex={rowIndex + 1} aria-colindex={columnIndex + 1}
                  aria-selected={isCellSelected} tabIndex={isFocusCell ? 0 : -1}
                  className={`table-cell table-cell-align-${cell.textAlign || 'left'} ${isCellSelected ? 'table-cell-range-selected' : ''} ${isAnchorCell ? 'table-cell-anchor' : ''} ${isActive ? 'table-cell-editing' : ''}`}
                  style={{ width: displayColumnWidths[columnIndex], minHeight: row.height || TABLE_DEFAULT_ROW_HEIGHT, backgroundColor: background, justifyContent, ...(rangeShadows ? { boxShadow: rangeShadows } : {}) }}
                  onPointerDown={event => {
                    if (isActive || event.target instanceof Element && event.target.closest('[contenteditable="true"]')) event.stopPropagation();
                    else handleCellPointerDown(event, rowIndex, columnIndex, rootRef.current, isSelected);
                  }}
                  onClick={event => {
                    if (consumeSuppressedClick(event)) return;
                    const interactive = event.target instanceof Element && event.target.closest('[contenteditable="true"], button, a, input, select, textarea');
                    if (isActive || interactive) return;
                    selectCell(rowIndex, columnIndex, row.id, column.id, false, event.shiftKey && isSelected);
                    event.currentTarget.focus();
                  }}
                  onDoubleClick={event => { event.stopPropagation(); if (!isActive) void openCellEditor(rowIndex, columnIndex, row.id, column.id, event.currentTarget); }}
                  onContextMenu={openContextMenu}
                  onCopy={event => { if (!isActive) cellActions.handleCopyEvent(event); }}
                  onCut={event => { if (!isActive) cellActions.handleCutEvent(event); }}
                  onPaste={event => { if (!isActive) cellActions.handlePasteEvent(event); }}
                  onKeyDown={event => {
                    const checkboxControl = event.target instanceof Element && event.target.closest('.table-checkbox');
                    if (checkboxControl) return;
                    if (event.key === 'Escape' && !event.defaultPrevented && !isActive && selectedBounds) {
                      event.preventDefault();
                      event.stopPropagation();
                      setTableSelection(null);
                      itemPresentationActions?.setActiveItemPresentation(itemPresentationKey);
                      return;
                    }
                    const boldShortcut = !event.defaultPrevented && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
                      && event.key.toLowerCase() === 'b' && !event.nativeEvent?.isComposing && event.keyCode !== 229;
                    if (boldShortcut && !readOnly && !isActive && selectedBounds) {
                      event.preventDefault();
                      event.stopPropagation();
                      void cellActions.setCellBold?.(selectedCellBold !== true);
                      return;
                    }
                    handleCellKeyDown(event, rowIndex, columnIndex, {
                      readOnly,
                      isActive,
                      onEnter: () => {
                        const focusRow = selectedBounds?.focusRow ?? rowIndex;
                        const focusColumn = selectedBounds?.focusColumn ?? columnIndex;
                        const focusCellRow = rows[focusRow];
                        const focusCellColumn = columns[focusColumn];
                        const focusElement = rootRef.current?.querySelector(`[aria-rowindex="${focusRow + 1}"][aria-colindex="${focusColumn + 1}"]`);
                        if (focusCellRow && focusCellColumn) void openCellEditor(focusRow, focusColumn, focusCellRow.id, focusCellColumn.id,
                          focusElement instanceof HTMLElement ? focusElement : event.currentTarget);
                      },
                      onDelete: () => cellActions.clearCells?.(),
                      onInsertRow: (where: 'above' | 'below') => cellActions.insertRow?.(where),
                      onInsertColumn: (where: 'left' | 'right') => cellActions.insertColumn?.(where)
                    });
                  }}>
                  {activeDate ? <input ref={tableDateInputRef} type="text" aria-label={`${label}: Date and time value`}
                    className="table-cell-value table-date-text-input"
                    style={textStyleCss}
                    value={activeDateEditing.text ?? ''} onChange={event => updateDateText(event.target.value)}
                    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
                    onKeyDown={event => {
                      handleTableDateEditorKey(event, {
                        inside: true,
                        target: activeDateEditing,
                        onFinish: finishDateEditing,
                        onCancel: cancelDateEditing,
                        onNavigate: navigateFromDate,
                        onFocusAfterFinish: (target: { anchor?: HTMLElement | null } | null | undefined) => target?.anchor?.focus?.({ preventScroll: true })
                      });
                    }} />
                    : isActive && !readOnly ? (
                    <Suspense fallback={<NoteContentView data={{ content: draft }} />}>
                      <NoteRichEditor key={cellKey(row.id, column.id)} mode="table" itemPresentationKey={itemPresentationKey} recoveryRowId={row.id} recoveryColumnId={column.id} recoverySourceData={item.data}
                        content={draft} editable emptyTextStyle={draftEmptyTextStyle}
                        onEmptyTextStyleChange={style => {
                          const normalized = normalizeTableCellTextStyle(style);
                          latestEmptyTextStyleRef.current = normalized;
                          setDraftEmptyTextStyle(normalized);
                        }}
                        onChange={content => { latestDraftRef.current = content; setDraft(content); }} onFinish={finishCell} onNavigateCell={navigateCell} />
                    </Suspense>
                  ) : (cell.type || 'auto') === 'checkbox' ? (
                    <button type="button" className="table-checkbox" disabled={readOnly} aria-label={`${label}: ${value.value ? 'checked' : 'not checked'}`}
                      aria-pressed={Boolean(value.value)} onClick={event => {
                        event.stopPropagation();
                        if (readOnly) return;
                        updateItemData(item.id, (currentData: ItemData) => toggleTableCheckbox(currentData, row.id, column.id));
                      }}>
                      <span aria-hidden="true" className={value.value ? 'table-checkbox-checked' : ''}>{value.value ? '✓' : ''}</span>
                    </button>
                  ) : (
                    <div className={`table-cell-value ${value.error ? 'table-cell-error' : ''}`} aria-label={value.error ? `${label}: ${value.error}` : undefined}>
                      {isFormula && formulas.pending ? '…' : hasScalarValue
                        ? <span style={textStyleCss}>{formatTableCellValue(cell, value, tableLocale)}</span>
                        : <NoteContentView data={cell} />}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {!readOnly && activeDateEditing && <Suspense fallback={null}>
        <TableDateEditor key={`${activeDateEditing.scopeKey}:${activeDateEditing.itemId}:${activeDateEditing.rowId}:${activeDateEditing.columnId}`}
          active={activeDateEditing} error={dateEditingError} use24HourTime={ctx.use24HourTime === true} onChange={updateDateParts} onFinish={finishDateEditing}
          onCancel={cancelDateEditing} onNavigate={navigateFromDate} />
      </Suspense>}
        {showAxisLabels && <div className="table-row-labels" role="rowheader" aria-label="Table rows" style={{ gridTemplateRows: rows.map((row: TableRow) => `${rowLayout.rowHeights[row.id] || row.height || TABLE_DEFAULT_ROW_HEIGHT}px`).join(' ') }}>
          {rows.map((row: TableRow, index: number) => <button type="button" key={row.id}
            className={selectedBounds && index >= selectedBounds.startRow && index <= selectedBounds.endRow ? 'table-axis-selected' : ''}
            aria-label={`Select row ${index + 1}`} title={`Select row ${index + 1}`}
            onPointerDown={event => event.stopPropagation()}
            onClick={event => {
              event.stopPropagation();
              void selectHeaderAxis('row', row.id, event.shiftKey);
            }}>{index + 1}</button>)}
        </div>}
      </div>
      {showAxisLabels && <>
        <div className="table-column-labels" role="row" aria-label="Table columns" style={{ gridTemplateColumns: displayColumnWidths.map((width: number) => `${width}px`).join(' ') }}>
          {columns.map((column: TableColumn, index: number) => <div className="table-column-header" key={column.id}>
            <button type="button" className={selectedBounds && index >= selectedBounds.startColumn && index <= selectedBounds.endColumn ? 'table-axis-selected' : ''}
              aria-label={`Select column ${columnLabel(index)}`} title={`Select column ${columnLabel(index)}`}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => {
                event.stopPropagation();
                void selectHeaderAxis('column', column.id, event.shiftKey);
              }}>{columnLabel(index)}</button>
            {!readOnly && isSelected && <button type="button" className="table-column-resize-handle" aria-label={`Resize column ${columnLabel(index)}`}
              onPointerDown={event => resize.startColumnResize(event, column.id)}
              onKeyDown={event => {
                if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                event.preventDefault();
                event.stopPropagation();
                const step = ctx.resizeContext?.snapEnabled ? Number(ctx.resizeContext.gridSize) : 8;
                void resize.resizeColumnBy(column.id, event.key === 'ArrowLeft' ? -step : step);
              }} />}
          </div>)}
        </div>
      </>}
      {!readOnly && isSelected && <button type="button" className="table-grid-resize-handle" aria-label="Resize table rows and columns"
        title="Resize table rows and columns" onPointerDown={resize.startGridResize}
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'ArrowLeft') void resize.resizeGridAxisBy('column', -1);
          if (event.key === 'ArrowRight') void resize.resizeGridAxisBy('column', 1);
          if (event.key === 'ArrowUp') void resize.resizeGridAxisBy('row', -1);
          if (event.key === 'ArrowDown') void resize.resizeGridAxisBy('row', 1);
        }} />}
      <TableMetadata key={`${item.id}:caption`} field="caption" item={item} data={data} itemPresentationKey={itemPresentationKey} isSelected={isSelected} readOnly={readOnly}
        setItemEditing={setItemEditing} updateItemData={updateItemData} onEditingChange={setEditingMetadata}
        onBeginEditReady={onMetadataBeginEditReady} />
      {formulas.error && <div className="table-formula-error" role="status">Some formulas could not be calculated.</div>}
      {error && <div className="table-formula-error" role="alert">
        <span>{error}</span>
        {visibleEditing && <button type="button" data-note-toolbar className="table-editor-discard"
          onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
          onClick={event => { event.preventDefault(); event.stopPropagation(); discardRichDraft(); }}>
          Discard draft
        </button>}
      </div>}
      {menuPoint && <TableCellContextMenu x={menuPoint.x} y={menuPoint.y} sessionKey={menuPoint} presentation={cellPresentation} onClose={closeContextMenu} />}
      <AttachedComments item={item} ctx={ctx} />
    </div>
  );
}
