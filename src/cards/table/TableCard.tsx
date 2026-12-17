import { tableCellBackground } from './tableCellBackground';
import NoteRichEditor from '../../frontend/features/notes/OnDemandNoteRichEditor';
import SearchHighlightText from '../../frontend/features/search/SearchHighlightText';
import { useLinkLabelContext } from '../../frontend/features/labels/LabelContext';
import { getCardTextSearchQuery } from '../../frontend/features/search/canvasSearchQuery';
import LinkLabelChips from '../../frontend/features/labels/LinkLabelChips';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { CardProps, ItemData } from '../../frontend/tools/cardConfiguration';
import { getSetEditing, getUpdateItemData } from '../../frontend/tools/toolContext';
import type { NoteNode } from '../../frontend/features/notes/noteTypes';
import type { EditingCell, TableCell, TableColumn, TableData, TableLatestState, TableRow } from './tableTypes';
import { getItemDimensions } from '../../shared/domain/itemGeometry';
import { createNoteContent, getNoteText, validateNoteContent } from '../../shared/domain/noteContent';
import { getTableDimensions, TABLE_DEFAULT_ROW_HEIGHT, toggleTableCheckbox, toggleTableCaptionVisibility, toggleTableTitleVisibility, validateTableContent } from '../../shared/domain/tableContent';
import { useOptionalItemPresentationActions } from '../../frontend/features/items/ItemPresentationActionsContext';
import { useNoteEditing } from '../../frontend/features/notes/useNoteEditing';
import { isPrintableEditorKey } from '../../frontend/features/notes/useNoteEditorFocusIntent';
import { getTableCellPresentation } from './tableCellPresentation';
import { formatTableCellValue } from './tableCellFormatting';
import { getTableCellTextStyle, normalizeTableCellTextStyle, replaceTableCellText } from '../../shared/domain/tableTextStyle';
import useTableFormulaValues from './useTableFormulaValues';
import { useTableCellActions } from './useTableCellActions';
import { getLocalTableToday, useTableDateEditing } from './useTableDateEditing';
import { handleTableDateEditorKey } from './tableDateEditorKeys';
import { useTableSelection } from './useTableSelection';
import { useTableResize } from './useTableResize';
import { useTableRowLayout } from './useTableRowLayout';
import { resolveTableSelection, tableSelectionSignature } from '../../shared/domain/tableSelection';
import TableFormulaHelp from './TableFormulaHelp';
import TableCellContextMenu from './TableCellContextMenu';
import NoteContentView from '../../frontend/features/notes/NoteContentView';
import AttachedComments from '../comment/AttachedComments';
import TableMetadata from './TableMetadata';
import { getTableColumnScale, getTableFrameInset } from './tableDisplayGeometry';
import {
  applyCellDraft, cellJustifyContent, getTableCellAt, hasTableCellPosition, initialCellEditContent,
  isAxisIndexSelected, isBoldShortcut, isEditingOtherCell, isSameTableScope, selectedCellFields, snapshotCell, stepGridIndex,
  summarizeSelectedBold, summarizeSelectedDateFormat, summarizeSelectedNumberFormat, summarizeSelectedTextStyle, tableCellText
} from './tableCardModel';
import './tables.css';
import { resolveTableLocale } from '../../shared/domain/tableLocale';
import ItemReactionControl from '../../frontend/features/items/ItemReactionControl';
import { OwnerPreviewItemReactionControl } from '../../frontend/features/public-sharing/OwnerPreviewControls';

const TableDateEditor = lazy(() => import('./TableDateEditor'));
// An empty table has no rows. validateTableContent reports it as an error.
const EMPTY_TABLE_DATA = Object.freeze({}) as TableData;

const isSingleCell = (bounds: ReturnType<typeof resolveTableSelection>) =>
  Boolean(bounds && bounds.startRow === bounds.endRow && bounds.startColumn === bounds.endColumn);

const cellKey = (rowId: string, columnId: string) => `${rowId}\u0000${columnId}`;
const TYPED_CELL_BUFFER_LIMIT = 1024;
type CellEditStart = { content: TableCell['content']; formulaEntry?: boolean; typedReplacement?: boolean };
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

const findAxisIndex = (data: TableData, axis: 'row' | 'column', id: string) =>
  data?.[axis === 'row' ? 'rows' : 'columns']?.findIndex(entry => entry?.id === id) ?? -1;

const matchesCell = (cell: { rowId: string; columnId: string } | null, rowId: string, columnId: string) =>
  cell?.rowId === rowId && cell.columnId === columnId;

const isBoundsCell = (bounds: ReturnType<typeof resolveTableSelection>, point: 'anchor' | 'focus', row: number, column: number) =>
  point === 'anchor'
    ? bounds?.anchorRow === row && bounds.anchorColumn === column
    : bounds?.focusRow === row && bounds.focusColumn === column;

function asFormulaDraft(content: NoteNode | string | null) {
  const text = getNoteText({ content });
  return text.startsWith('=') ? text : '';
}

function resolveTableCardData(item: CardProps['item'], resolveDimensions: CardProps['ctx']['getItemDimensions']) {
  return {
    data: (item.data || EMPTY_TABLE_DATA) as TableData,
    dimensions: resolveDimensions?.(item) || getItemDimensions(item)
  };
}

function resolvePreviewGrid(preview: { rows: TableRow[]; columns: TableColumn[] } | null, baseRows: TableRow[], baseColumns: TableColumn[]) {
  return { rows: preview?.rows || baseRows, columns: preview?.columns || baseColumns };
}

export function TableCard({ item, ctx }: CardProps) {
  const { searchContext } = useLinkLabelContext();
  const searchQuery = getCardTextSearchQuery(ctx, searchContext);
  const {
    isSelected, isEditing, readOnly,
    itemPresentationKey, getItemDimensions: resolveDimensions
  } = ctx;
  const setItemEditing = getSetEditing(ctx);
  const updateItemData = getUpdateItemData(ctx);
  const tableLocale = resolveTableLocale(ctx.tableLocale);
  // Saved table data. validateTableContent checks it before the rows are used.
  const { data, dimensions } = resolveTableCardData(item, resolveDimensions);
  const tableError = useMemo(() => validateTableContent(data), [data]);
  const baseRows = useMemo(() => tableError ? [] : data.rows, [data.rows, tableError]);
  const baseColumns = useMemo(() => tableError ? [] : data.columns, [data.columns, tableError]);
  const formulas = useTableFormulaValues(data, item.id);
  const [editing, setEditingCell] = useState<EditingCell | null>(null);
  const [editingMetadata, setEditingMetadata] = useState<'title' | 'caption' | null>(null);
  const [draft, setDraft] = useState<NoteNode | string | null>(null);
  const [formulaText, setFormulaText] = useState('');
  const [pendingTypedText, setPendingTypedText] = useState<string | null>(null);
  const [draftEmptyTextStyle, setDraftEmptyTextStyle] = useState<{ bold: boolean; textColor: string | null; highlight: string | null }>({ bold: false, textColor: null, highlight: null });
  const [error, setError] = useState('');
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number; pointerOpened: boolean } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef(null);
  const formulaAnchorRef = useRef<HTMLDivElement>(null);
  const cellPressRef = useRef(false);
  const editSessionRef = useRef(0);
  const latestDraftRef = useRef<NoteNode | string | null>(null);
  const pendingTypedTextRef = useRef<string | null>(null);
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
  const { activeEditor, finishActiveEditor } = useNoteEditing();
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
  const { rows, columns } = resolvePreviewGrid(resize.preview, baseRows, baseColumns);
  const layoutDimensions = getTableDimensions({ rows, columns });
  const columnScale = getTableColumnScale(layoutDimensions.width, ctx);
  const frameInset = getTableFrameInset(ctx);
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
    if (headerSelectionRef.current !== ticket || !rootRef.current || !current || !isSameTableScope(current, ownerId, scopeKey)) return;
    if (!current.readOnly && itemPresentationActions && itemPresentationActions.getActiveItemPresentationKey() !== scopeKey) return;
    const index = findAxisIndex(current.data, axis, axisId);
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
    const isToggleCurrent = (state: TableLatestState | null): state is TableLatestState => Boolean( rootRef.current?.isConnected && metadataLifecycleRef.current === lifecycle
      && metadataToggleRef.current === ticket && state?.isSelected && isSameTableScope(state, itemId, scopeKey));
    if ((await finishActiveEditor()) === false) return false;
    const current = latestRef.current;
    if (!isToggleCurrent(current) || current.readOnly) return false;
    const wasHidden = current.data[field === 'title' ? 'showTitle' : 'showCaption'] !== true;
    itemPresentationActions?.setActiveItemPresentation(scopeKey);
    await current.updateItemData(itemId, (currentData: ItemData) => {
      const latest = latestRef.current;
      if (!isToggleCurrent(latest) || latest.readOnly) return currentData;
      return field === 'title' ? toggleTableTitleVisibility(currentData) : toggleTableCaptionVisibility(currentData);
    });
    if (wasHidden && isToggleCurrent(latestRef.current)) await metadataEditorRef.current[field]?.(field);
    return true;
  }, [finishActiveEditor, itemPresentationActions]);

  const openCell = useCallback(async (rowIndex: number, columnIndex: number, rowId: string, columnId: string, start?: CellEditStart) => {
    if (latestRef.current.readOnly) return;
    const ownerId = latestRef.current.item.id;
    const scopeKey = latestRef.current.itemPresentationKey;
    const session = editSessionRef.current;
    const isOwnerCurrent = () => !latestRef.current.readOnly && isSameTableScope(latestRef.current, ownerId, scopeKey);
    if (latestRef.current.editingMetadata && (await finishActiveEditor()) === false) return;
    if (activeDateEditing && (await finishDateEditing()) === false) return;
    if (!isOwnerCurrent()) return;
    if (isEditingOtherCell(latestRef.current.editing, rowId, columnId)
        && (!(await finishCellRef.current?.()) || editSessionRef.current !== session)) return;
    if (!isOwnerCurrent() || editSessionRef.current !== session) return;
    const content = initialCellEditContent(getTableCellAt(latestRef.current.data, rowId, columnId), start?.content ?? null, tableLocale);
    editSessionRef.current += 1;
    itemPresentationActions?.setActiveItemPresentation(scopeKey);
    setSelectedTableCell(rowIndex, columnIndex);
    latestDraftRef.current = content;
    setDraft(content);
    setFormulaText(asFormulaDraft(content));
    setError('');
    const baselineCell = getTableCellAt(latestRef.current.data, rowId, columnId);
    const initialEmptyTextStyle = normalizeTableCellTextStyle(getTableCellTextStyle(baselineCell));
    latestEmptyTextStyleRef.current = initialEmptyTextStyle;
    setDraftEmptyTextStyle(initialEmptyTextStyle);
    setEditingCell({ rowIndex, columnIndex, rowId, columnId, baselineCell: snapshotCell(baselineCell),
      formulaEntry: start?.formulaEntry, typedReplacement: start?.typedReplacement, today: getLocalTableToday(), locale: tableLocale });
    setItemEditing(true);
  }, [activeDateEditing, finishActiveEditor, finishDateEditing, itemPresentationActions, setItemEditing, setSelectedTableCell, tableLocale]);

  const openCellEditor = useCallback(async (rowIndex: number, columnIndex: number, rowId: string, columnId: string, anchor: HTMLElement | null) => {
    const initial = latestRef.current;
    if (!initial || initial.readOnly) return;
    const itemId = initial.item.id;
    const scopeKey = initial.itemPresentationKey;
    if (isEditingOtherCell(initial.editing, rowId, columnId) && !(await finishCellRef.current?.())) return;
    const current = latestRef.current;
    if (!current || current.readOnly || !isSameTableScope(current, itemId, scopeKey)) return;
    const cell = getTableCellAt(current.data, rowId, columnId);
    if (cell.type === 'datetime' && !tableCellText(cell).startsWith('=')) {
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
    const activeCell = current.editing;
    const pending = activeCell.typedReplacement ? pendingTypedTextRef.current : null;
    const content = pending === null ? latestDraftRef.current ?? current.draft
      : replaceTableCellText(getTableCellAt(current.data, activeCell.rowId, activeCell.columnId), pending).content;
    if (current.readOnly || getNoteText({ content }).trim() === '=') {
      latestRef.current = { ...current, editing: null, draft: null };
      latestDraftRef.current = null;
      pendingTypedTextRef.current = null;
      setPendingTypedText(null);
      setDraft(null);
      setError('');
      setEditingCell(null);
      current.setItemEditing(false);
      return true;
    }
    const session = editSessionRef.current;
    const emptyTextStyle = latestEmptyTextStyleRef.current;
    const validationError = validateNoteContent(content);
    if (validationError) {
      setError(validationError);
      return false;
    }
    const { item: activeItem, updateItemData } = current;
    const scopeKey = current.itemPresentationKey;
    if (!isSameTableScope(latestRef.current, activeItem.id, scopeKey)) return false;
    if (!hasTableCellPosition(current.data, activeCell.rowId, activeCell.columnId)) {
      setError('This cell no longer exists. Your text is still available in the editor.');
      return false;
    }
    let applied = false;
    let applyError: Error | null = null;
    const isSessionCurrent = () => {
      const latest = latestRef.current;
      return Boolean(rootRef.current?.isConnected && editSessionRef.current === session && latest && !latest.readOnly
        && isSameTableScope(latest, activeItem.id, scopeKey));
    };
    const result: Promise<boolean> = Promise.resolve().then(() => isSessionCurrent() && updateItemData(activeItem.id, (currentData: ItemData) => {
      if (!isSessionCurrent() || !hasTableCellPosition(currentData, activeCell.rowId, activeCell.columnId)) return currentData;
      const currentCell = getTableCellAt(currentData, activeCell.rowId, activeCell.columnId);
      if (snapshotCell(currentCell) !== activeCell.baselineCell) return currentData;
      try {
        const nextData = applyCellDraft(currentData, currentCell, content, emptyTextStyle, activeCell);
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
      if (isSameTableScope(latestRef.current, activeItem.id, scopeKey) && editSessionRef.current === session) {
        pendingTypedTextRef.current = null;
        setPendingTypedText(null);
        setEditingCell(null);
        current.setItemEditing(false);
        setError('');
      }
      return true;
    }).catch(saveError => {
      if (isSessionCurrent()) setError(saveError?.message || 'This cell could not be saved.');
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

  const [wasSelected, setWasSelected] = useState(isSelected);
  if (wasSelected !== isSelected) {
    setWasSelected(isSelected);
    if (!isSelected && !readOnly) {
      setTableSelection(null);
      setMenuPoint(null);
    }
  }

  const focusCard = useCallback(() => {
    setTableSelection(null);
    rootRef.current?.focus({ preventScroll: true });
  }, [setTableSelection]);

  /** Selects the next cell, or returns focus to the card at the grid edge. */
  const moveCellFocus = useCallback((rowIndex: number, columnIndex: number, direction: number) => {
    const next = stepGridIndex(rowIndex, columnIndex, direction, rows.length, columns.length);
    if (!next) {
      focusCard();
      return;
    }
    selectCell(next.row, next.column, rows[next.row].id, columns[next.column].id, true);
  }, [columns, focusCard, rows, selectCell]);

  const navigateCell = useCallback(async (direction: number) => {
    const current = latestRef.current;
    if (!current.editing) return;
    const { rowIndex, columnIndex } = current.editing;
    if (!(await finishCell())) return;
    moveCellFocus(rowIndex, columnIndex, direction);
  }, [finishCell, moveCellFocus]);

  const navigateFromDate = useCallback((direction: number, target: { rowId?: string; columnId?: string } | null | undefined) => {
    const rowIndex = rows.findIndex((row: TableRow) => row.id === target?.rowId);
    const columnIndex = columns.findIndex((column: TableColumn) => column.id === target?.columnId);
    if (rowIndex < 0 || columnIndex < 0) return;
    moveCellFocus(rowIndex, columnIndex, direction);
  }, [columns, moveCellFocus, rows]);

  useEffect(() => {
    if (!isEditing && activeDateEditing) void finishDateEditing();
  }, [activeDateEditing, finishDateEditing, isEditing]);

  const getClipboardText = useCallback((cell: TableCell, rowId: string, columnId: string) => {
    const text = tableCellText(cell);
    if (!text.startsWith('=') || cell.type === 'text') return text;
    const result = formulas.values[rowId]?.[columnId];
    if (!result) return text;
    if (typeof result.value === 'boolean') return result.value ? 'TRUE' : 'FALSE';
    return String(result.error ?? result.value ?? '');
  }, [formulas.values]);

  const cellActions = useTableCellActions({
    getPlainText: getClipboardText,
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
  const { focusRow: selectionRowIndex = -1, focusColumn: selectionColumnIndex = -1 } = selectedBounds || {};
  const selectionRowId = baseRows[selectionRowIndex]?.id;
  const selectionColumnId = baseColumns[selectionColumnIndex]?.id;
  const selectedCell = useMemo(() => selectionRowIndex >= 0 && selectionColumnIndex >= 0
    ? data.cells?.[selectionRowId]?.[selectionColumnId] || {}
    : null, [data.cells, selectionColumnId, selectionColumnIndex, selectionRowId, selectionRowIndex]);
  // Only rows, columns, and cells affect the selection summaries.
  const cellGrid = useMemo(() => ({ rows: data.rows, columns: data.columns, cells: data.cells }) as TableData, [data.cells, data.columns, data.rows]);
  const selectedCellBold = useMemo(() => summarizeSelectedBold(cellGrid, selectedBounds), [cellGrid, selectedBounds]);
  const selectedCellTextStyle = useMemo(() => summarizeSelectedTextStyle(cellGrid, selectedBounds), [cellGrid, selectedBounds]);
  const selectedNumberFormat = useMemo(() => summarizeSelectedNumberFormat(cellGrid, selectedBounds, selectedCell), [cellGrid, selectedBounds, selectedCell]);
  const selectedDateFormat = useMemo(() => summarizeSelectedDateFormat(cellGrid, selectedBounds, selectedCell), [cellGrid, selectedBounds, selectedCell]);
  useEffect(() => {
    if (!selected || selectedBounds) return;
    setTableSelection(null);
    if (isSelected && document.activeElement === document.body) rootRef.current?.focus({ preventScroll: true });
  }, [isSelected, selected, selectedBounds, setTableSelection]);
  const entryCallbacksRef = useRef<Record<string, unknown> | null>(null);
  const editFormula = useCallback(async () => {
    if (readOnly || !isSingleCell(selectedBounds)) return false;
    const scope = itemPresentationKey;
    const itemId = item.id;
    const selectionKey = tableSelectionSignature(selected);
    if ((await finishActiveEditor()) === false) return false;
    const current = latestRef.current;
    if (!current || current.readOnly || !isSameTableScope(current, itemId, scope)) return false;
    const currentBounds = resolveTableSelection(current.data, current.selected);
    if (!currentBounds || !isSingleCell(currentBounds) || tableSelectionSignature(current.selected) !== selectionKey) return false;
    const { focusRow: rowIndex, focusColumn: columnIndex } = currentBounds;
    if (rowIndex < 0 || columnIndex < 0) return false;
    const rowId = current.data.rows[rowIndex]?.id;
    const columnId = current.data.columns[columnIndex]?.id;
    const cell = getTableCellAt(current.data, rowId, columnId);
    const content = tableCellText(cell).startsWith('=') ? cell.content : replaceTableCellText(cell, '=').content as NoteNode;
    await openCell(rowIndex, columnIndex, rowId, columnId, { content, formulaEntry: true });
    return true;
  }, [finishActiveEditor, item.id, itemPresentationKey, openCell, readOnly, selected, selectedBounds]);

  const focusSelection = useCallback(() => {
    requestAnimationFrame(() => {
      if (!latestRef.current.isSelected) return;
      const owner = rootRef.current;
      const cell = owner?.querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]');
      (cell ?? owner)?.focus({ preventScroll: true });
    });
  }, []);
  const commitFocusRef = useRef<{ cell: HTMLElement; focused: Element } | null>(null);
  useLayoutEffect(() => {
    if (editing) return;
    const request = commitFocusRef.current;
    commitFocusRef.current = null;
    if (!isSelected || !request || !rootRef.current?.contains(request.cell)) return;
    const active = request.cell.ownerDocument.activeElement;
    if (active === request.focused || active === request.cell.ownerDocument.body) {
      request.cell.focus({ preventScroll: true });
    }
  }, [editing, isSelected]);

  const finishCellAndRestoreFocus = async () => {
    const focused = document.activeElement;
    const cell = focused?.closest<HTMLElement>('.table-cell-editing');
    const request = focused && cell && rootRef.current?.contains(cell) ? { cell, focused } : null;
    if (request) commitFocusRef.current = request;
    const finished = await finishCell();
    if (!finished && commitFocusRef.current === request) commitFocusRef.current = null;
    return finished;
  };
  const toggleTitle = useCallback(() => toggleMetadataVisibility('title'), [toggleMetadataVisibility]);
  const toggleCaption = useCallback(() => toggleMetadataVisibility('caption'), [toggleMetadataVisibility]);

  const cellPresentation = useMemo(() => ({
    type: 'table',
    tableLocale,
    itemId: item.id,
    containerId: ctx.columnId || null,
    editingMetadata,
    titleVisible: data.showTitle === true,
    captionVisible: data.showCaption === true,
    toggleTitle: readOnly || !isSelected ? null : toggleTitle,
    toggleCaption: readOnly || !isSelected ? null : toggleCaption,
    selectionSignature: tableSelection.signature,
    focusSelection,
    finishEditing: activeDateEditing ? finishDateEditing : finishCell,
    cellSelected: Boolean(selectedBounds) && !editingMetadata,
    ...selectedCellFields(selectedCell, selectedBounds, { rows: rows.length, columns: columns.length, focusRow: selectionRowIndex, focusColumn: selectionColumnIndex }),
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
    ...cellActions,
    editFormula: readOnly || !isSingleCell(selectedBounds) ? null : editFormula
  }), [activeDateEditing, cellActions, columns.length, ctx.columnId, data.showCaption, data.showTitle, editing, editingMetadata, editFormula, finishCell, finishDateEditing, focusSelection, isSelected, item.id, readOnly, rows.length, selectedBounds, selectedCell, selectedCellBold, selectedCellTextStyle, selectedDateFormat, selectedNumberFormat, selectionColumnIndex, selectionRowIndex, tableLocale, tableSelection.signature, toggleCaption, toggleTitle]);
  useLayoutEffect(() => { entryCallbacksRef.current = cellPresentation; }, [cellPresentation]);
  const presentationEntry = useMemo(() => ({
    type: 'table', key: itemPresentationKey, itemId: item.id, containerId: ctx.columnId || null,
    get selectionSignature() { return entryCallbacksRef.current?.selectionSignature || ''; },
    get editingMetadata() { return entryCallbacksRef.current?.editingMetadata || null; },
    get titleVisible() { return entryCallbacksRef.current?.titleVisible === true; },
    get captionVisible() { return entryCallbacksRef.current?.captionVisible === true; },
    get toggleTitle() { return entryCallbacksRef.current?.toggleTitle; },
    get toggleCaption() { return entryCallbacksRef.current?.toggleCaption; },
    get focusSelection() { return entryCallbacksRef.current?.focusSelection; },
    get finishEditing() { return entryCallbacksRef.current?.finishEditing; },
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
    get selectedRows() { return entryCallbacksRef.current?.selectedRows ?? 0; },
    get selectedColumns() { return entryCallbacksRef.current?.selectedColumns ?? 0; },
    get canInsertRow() { return entryCallbacksRef.current?.canInsertRow ?? false; },
    get canInsertColumn() { return entryCallbacksRef.current?.canInsertColumn ?? false; },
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
    get pasteValues() { return entryCallbacksRef.current?.pasteValues; },
    get editFormula() { return entryCallbacksRef.current?.editFormula; }
  }), [ctx.columnId, item.id, itemPresentationKey]);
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
    if (!isSelected) return;
    event.stopPropagation();
    if (event.target instanceof Element && event.target.closest('input, [contenteditable="true"]')) return;
    event.preventDefault();
    const target = event.currentTarget;
    const rowId = target.getAttribute('data-row-id');
    const columnId = target.getAttribute('data-column-id');
    if (rowId === null || columnId === null) return;
    const rowIndex = rows.findIndex((row: TableRow) => row.id === rowId);
    const columnIndex = columns.findIndex((column: TableColumn) => column.id === columnId);
    if (rowIndex < 0 || columnIndex < 0) return;
    if (!isTableCellSelected(rowIndex, columnIndex)) selectCell(rowIndex, columnIndex, rowId, columnId);
    else itemPresentationActions?.setActiveItemPresentation(itemPresentationKey);
    const anchor = target.getBoundingClientRect();
    const point = event.clientX || event.clientY
      ? { x: event.clientX, y: event.clientY } : { x: anchor.left, y: anchor.bottom };
    setMenuPoint({ ...point, pointerOpened: event.button === 2 });
  }, [columns, isSelected, itemPresentationActions, itemPresentationKey, rows, selectCell, isTableCellSelected]);
  const closeContextMenu = useCallback(({ restoreFocus = false }: { restoreFocus?: boolean } = {}) => {
    setMenuPoint(null);
    if (restoreFocus) focusSelection();
  }, [focusSelection]);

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
  const showAxisLabels = !ctx.isColumnCard && Boolean(isSelected || visibleEditing || activeDateEditing);
  const columnResizeStep = ctx.resizeContext?.snapEnabled ? Number(ctx.resizeContext.gridSize) : 8;
  const discardRichDraft = () => {
    if (!rootRef.current?.isConnected) return;
    const current = latestRef.current;
    const activeCell = current?.editing;
    if (!activeCell || current.readOnly || current.item.id !== item.id || current.itemPresentationKey !== itemPresentationKey) return;
    editSessionRef.current += 1;
    latestDraftRef.current = null;
    pendingTypedTextRef.current = null;
    setPendingTypedText(null);
    latestRef.current = { ...current, editing: null, draft: null };
    setDraft(null);
    setEditingCell(null);
    setError('');
    current.setItemEditing(false);
    queueMicrotask(() => {
      const cell = rootRef.current?.querySelector(`[aria-rowindex="${activeCell.rowIndex + 1}"][aria-colindex="${activeCell.columnIndex + 1}"]`);
      if (cell instanceof HTMLElement) cell.focus({ preventScroll: true });
    });
  };

  const shouldFocusTypedEditor = useCallback(() => {
    const active = document.activeElement;
    return !latestRef.current.readOnly
      && (active === document.body || Boolean(formulaAnchorRef.current?.contains(active)));
  }, []);

  const takePendingTypedText = useCallback(() => {
    if (!shouldFocusTypedEditor()) {
      void finishCell();
      return '';
    }
    const text = pendingTypedTextRef.current;
    pendingTypedTextRef.current = null;
    setPendingTypedText(null);
    return text ?? '';
  }, [finishCell, shouldFocusTypedEditor]);

  const bufferTypedText = (text: string) => {
    pendingTypedTextRef.current = text.slice(0, TYPED_CELL_BUFFER_LIMIT);
    setPendingTypedText(pendingTypedTextRef.current);
  };

  const formulaDraft = editing ? pendingTypedText ?? formulaText : '';

  const renderCell = (row: TableRow, rowIndex: number, column: TableColumn, columnIndex: number) => {
    const cell = getTableCellAt(data, row.id, column.id);
    const dateEditor = activeDateEditing && !readOnly && matchesCell(activeDateEditing, row.id, column.id) ? activeDateEditing : null;
    const isActive = matchesCell(visibleEditing, row.id, column.id) || Boolean(dateEditor);
    const formulaEditing = isActive && formulaDraft.startsWith('=');
    const isCellSelected = isTableCellSelected(rowIndex, columnIndex);
    const isAnchorCell = isBoundsCell(selectedBounds, 'anchor', rowIndex, columnIndex);
    const isFocusCell = isBoundsCell(selectedBounds, 'focus', rowIndex, columnIndex);
    const label = `Row ${rowIndex + 1}, column ${columnLabel(columnIndex)}`;
    const renderValue = () => {
      const { textStyleCss, value, isFormula, hasScalarValue } = getTableCellPresentation(
        dateEditor?.previewCell || cell, formulas.values?.[row.id]?.[column.id], formulas.pending
      );
      const renderStoredValue = () => (cell.type || 'auto') === 'checkbox' ? (
          <button type="button" className="table-checkbox" disabled={readOnly || !isSelected} aria-label={`${label}: ${value.value ? 'checked' : 'not checked'}`}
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
              ? <span style={textStyleCss}><SearchHighlightText value={formatTableCellValue(cell, value, tableLocale)} query={searchQuery} mode="word" /></span>
              : <NoteContentView data={cell} searchQuery={searchQuery} />}
          </div>
        );
      return dateEditor ? <input ref={tableDateInputRef} type="text" aria-label={`${label}: Date and time value`}
          className="table-cell-value table-date-text-input"
          style={textStyleCss}
          value={dateEditor.text ?? ''} onChange={event => updateDateText(event.target.value)}
          onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
          onKeyDown={event => {
            handleTableDateEditorKey(event, {
              inside: true,
              target: dateEditor,
              onFinish: finishDateEditing,
              onCancel: cancelDateEditing,
              onNavigate: navigateFromDate,
              onFocusAfterFinish: (target: { anchor?: HTMLElement | null } | null | undefined) => target?.anchor?.focus?.({ preventScroll: true })
            });
          }} />
          : isActive && !readOnly ? (
          <NoteRichEditor loading={<NoteContentView data={{ content: pendingTypedText === null ? draft : replaceTableCellText(cell, pendingTypedText).content }} />}
              key={cellKey(row.id, column.id)} mode="table" itemPresentationKey={itemPresentationKey} recoveryRowId={row.id} recoveryColumnId={column.id} recoverySourceData={item.data}
              content={draft} editable emptyTextStyle={draftEmptyTextStyle}
              shouldFocusOnMount={editing?.typedReplacement ? shouldFocusTypedEditor : undefined}
              takePendingText={editing?.typedReplacement ? takePendingTypedText : undefined}
              onEmptyTextStyleChange={style => {
                const normalized = normalizeTableCellTextStyle(style);
                latestEmptyTextStyleRef.current = normalized;
                setDraftEmptyTextStyle(normalized);
              }}
              onChange={content => {
                latestDraftRef.current = content;
                setFormulaText(asFormulaDraft(content));
              }} onFinish={finishCellAndRestoreFocus} onEscape={discardRichDraft} onNavigateCell={navigateCell} />
        ) : renderStoredValue();
    };
    return (
      <div key={column.id} ref={(editing ? matchesCell(editing, row.id, column.id) : isFocusCell) ? formulaAnchorRef : undefined} role="gridcell" data-row-id={row.id} data-column-id={column.id} aria-label={label} aria-rowindex={rowIndex + 1} aria-colindex={columnIndex + 1}
        aria-selected={isCellSelected} tabIndex={isFocusCell || ((!selectedBounds && readOnly) && rowIndex === 0 && columnIndex === 0) ? 0 : -1}
        className={`table-cell table-cell-align-${cell.textAlign || 'left'} ${isCellSelected ? 'table-cell-range-selected' : ''} ${isAnchorCell ? 'table-cell-anchor' : ''} ${isActive ? 'table-cell-editing' : ''} ${formulaEditing ? 'table-cell-formula-editing' : ''}`}
        style={{ width: displayColumnWidths[columnIndex], minHeight: row.height || TABLE_DEFAULT_ROW_HEIGHT, backgroundColor: tableCellBackground(cell, rowIndex) || 'var(--mila-card-bg)', justifyContent: cellJustifyContent(cell.verticalAlign) }}
        onPointerDown={event => {
          cellPressRef.current = Boolean(isSelected || readOnly);
          if (!cellPressRef.current && event.button === 0) event.preventDefault();
          if (isActive || event.target instanceof Element && event.target.closest('[contenteditable="true"]')) event.stopPropagation();
          else handleCellPointerDown(event, rowIndex, columnIndex, rootRef.current, isSelected || readOnly);
        }}
        onClick={event => {
          if (consumeSuppressedClick(event)) return;
          const interactive = event.target instanceof Element && event.target.closest('[contenteditable="true"], button, a, input, select, textarea');
          if (isActive || interactive) return;
          if (!readOnly && (!isSelected || (event.detail > 0 && !cellPressRef.current))) {
            requestAnimationFrame(() => {
              if (latestRef.current.isSelected && !latestRef.current.selected) rootRef.current?.focus({ preventScroll: true });
            });
            return;
          }
          if (!readOnly) event.stopPropagation();
          selectCell(rowIndex, columnIndex, row.id, column.id, false, event.shiftKey && isSelected);
          event.currentTarget.focus();
        }}
        onDoubleClick={event => { event.stopPropagation(); if (isSelected && !isActive) void openCellEditor(rowIndex, columnIndex, row.id, column.id, event.currentTarget); }}
        onContextMenu={openContextMenu}
        onCopy={event => { if (!isActive) cellActions.handleCopyEvent(event); }}
        onCut={event => { if (!isActive) cellActions.handleCutEvent(event); }}
        onPaste={event => {
          if (!isActive) cellActions.handlePasteEvent(event);
          else if (event.target === event.currentTarget && pendingTypedTextRef.current !== null) {
            const text = event.clipboardData.getData('text/plain');
            if (!text) return;
            event.preventDefault();
            event.stopPropagation();
            bufferTypedText(pendingTypedTextRef.current + text);
          }
        }}
        onBlur={event => {
          if (isActive && event.target === event.currentTarget && pendingTypedTextRef.current !== null
              && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) void finishCell();
        }}
        onKeyDown={event => {
          const checkboxControl = event.target instanceof Element && event.target.closest('.table-checkbox');
          if (checkboxControl) return;
          if (!readOnly && event.target === event.currentTarget
              && event.currentTarget.ownerDocument.activeElement === event.currentTarget && !event.defaultPrevented) {
            const printable = isPrintableEditorKey(event.nativeEvent);
            const pending = pendingTypedTextRef.current;
            const unmodified = !event.ctrlKey && !event.metaKey && !event.altKey
              && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229;
            const finishOrBackspace = !event.shiftKey && (event.key === 'Enter' || event.key === 'Backspace');
            if (isActive && pending !== null && (printable || unmodified && (event.key === 'Tab' || finishOrBackspace))) {
              event.preventDefault();
              event.stopPropagation();
              if (!finishPromiseRef.current) {
                if (event.key === 'Enter') void finishCellAndRestoreFocus();
                else if (event.key === 'Tab') void navigateCell(event.shiftKey ? -1 : 1);
                else bufferTypedText(event.key === 'Backspace' ? Array.from(pending).slice(0, -1).join('') : pending + event.key);
              }
              return;
            }
            if (printable && !editing && !editingMetadata && !activeDateEditing && !isActive
                && (cell.type !== 'checkbox' || event.key === '=')) {
              event.preventDefault();
              event.stopPropagation();
              bufferTypedText(event.key);
              void openCell(rowIndex, columnIndex, row.id, column.id, {
                content: createNoteContent(),
                formulaEntry: event.key === '=',
                typedReplacement: true
              });
              return;
            }
          }
          if (event.key === 'Escape' && !event.defaultPrevented && !isActive && selectedBounds) {
            event.preventDefault();
            event.stopPropagation();
            focusCard();
            return;
          }
          if (isBoldShortcut(event) && !readOnly && !isActive && selectedBounds) {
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
            onTabExit: focusCard,
            onDelete: () => cellActions.clearCells?.(),
            onInsertRow: (where: 'above' | 'below') => cellActions.insertRow?.(where),
            onInsertColumn: (where: 'left' | 'right') => cellActions.insertColumn?.(where)
          });
        }}>
        {renderValue()}
        {formulaEditing && <TableFormulaHelp anchorRef={formulaAnchorRef} draft={formulaDraft} onInsert={(start, end, text) => {
          const editor = activeEditor;
          if (!editor || editor.isDestroyed || !formulaAnchorRef.current?.contains(editor.view.dom)) return;
          editor.chain().insertContentAt({ from: start + 1, to: end + 1 }, text).focus().run();
        }} />}
      </div>
    );
  };

  const renderReaction = () => {
    const { columnId, commentActions, ownerPreviewReaction } = ctx;
    if (ownerPreviewReaction) {
      return <OwnerPreviewItemReactionControl key={`owner-preview:${itemPresentationKey}:${columnId || ''}:${item.id}`}
        item={item} containerId={columnId || null} actions={ownerPreviewReaction} />;
    }
    const scopeKey = `${commentActions?.scopeToken || ''}:${itemPresentationKey}:${columnId || ''}:${item.id}`;
    return <ItemReactionControl key={scopeKey}
      itemId={item.id} containerId={columnId || null} reactions={data.reactions}
      actorId={commentActions?.actorId}
      canReact={!readOnly && commentActions?.canWriteItems === true}
      pending={commentActions?.hasPending === true}
      scopeKey={scopeKey}
      showAdd={false}
      onToggleReaction={(emoji: string) => commentActions?.sendItemReaction?.({ itemId: columnId || item.id, cardId: columnId ? item.id : undefined, emoji })} />;
  };

  const gridTemplateColumns = displayColumnWidths.map(width => `${width}px`).join(' ');
  const renderColumnLabels = () => showAxisLabels && (
    <div className="table-column-labels" role="row" aria-label="Table columns" style={{ gridTemplateColumns }}>
      {columns.map((column, index) => {
        const label = columnLabel(index);
        return <div className="table-column-header" key={column.id}>
          <button type="button" className={isAxisIndexSelected(selectedBounds, 'column', index) ? 'table-axis-selected' : ''}
            aria-label={`Select column ${label}`} title={`Select column ${label}`}
            onPointerDown={event => event.stopPropagation()}
            onClick={event => {
              event.stopPropagation();
              void selectHeaderAxis('column', column.id, event.shiftKey);
            }}>{label}</button>
          {!readOnly && isSelected && <button type="button" className="table-column-resize-handle" aria-label={`Resize column ${label}`}
            onPointerDown={event => resize.startColumnResize(event, column.id)}
            onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
              event.preventDefault();
              event.stopPropagation();
              void resize.resizeColumnBy(column.id, event.key === 'ArrowLeft' ? -columnResizeStep : columnResizeStep);
            }} />}
        </div>;
      })}
    </div>
  );

  const renderGridResize = () => !readOnly && isSelected && (
    <button type="button" className="table-grid-resize-handle" aria-label="Resize table rows and columns"
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
      title="Resize table rows and columns" onPointerDown={resize.startGridResize}
      onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'ArrowLeft') void resize.resizeGridAxisBy('column', -1);
        if (event.key === 'ArrowRight') void resize.resizeGridAxisBy('column', 1);
        if (event.key === 'ArrowUp') void resize.resizeGridAxisBy('row', -1);
        if (event.key === 'ArrowDown') void resize.resizeGridAxisBy('row', 1);
      }} />
  );

  const getContextMenuPresentation = () => {
    if (!ctx.isColumnCard || !selectedBounds) return cellPresentation;
    const row = rows[selectedBounds.focusRow];
    const column = columns[selectedBounds.focusColumn];
    if (!row || !column) return cellPresentation;
    return {
      ...cellPresentation,
      selectRow: () => selectHeaderAxis('row', row.id),
      selectColumn: () => selectHeaderAxis('column', column.id),
      narrowColumn: readOnly || !isSelected ? null : () => resize.resizeColumnBy(column.id, -columnResizeStep),
      widenColumn: readOnly || !isSelected ? null : () => resize.resizeColumnBy(column.id, columnResizeStep),
      focusGridResize: readOnly || !isSelected ? null : () => {
        const handle = rootRef.current?.querySelector<HTMLButtonElement>('.table-grid-resize-handle');
        if (!handle) return false;
        handle.focus();
        return true;
      }
    };
  };

  const renderFeedback = () => <>
    {formulas.error && <div className="table-formula-error" role="status">Some formulas could not be calculated.</div>}
    {error && <div className="table-formula-error" role="alert">
      <span>{error}</span>
      {visibleEditing && <button type="button" data-note-toolbar className="table-editor-discard"
        onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
        onClick={event => { event.preventDefault(); event.stopPropagation(); discardRichDraft(); }}>
        Discard draft
      </button>}
    </div>}
    {menuPoint && <TableCellContextMenu x={menuPoint.x} y={menuPoint.y} sessionKey={menuPoint} pointerOpened={menuPoint.pointerOpened} presentation={getContextMenuPresentation()} onClose={closeContextMenu} />}
  </>;

  const renderGrid = () => (
    <div ref={gridRef} className="table-grid-frame">
      <div className="table-grid" role="grid" aria-label="Table" style={{ gridTemplateColumns, gridTemplateRows: rows.map((row: TableRow) => `minmax(${row.height || TABLE_DEFAULT_ROW_HEIGHT}px, max-content)`).join(' ') }}>
        {selectedBounds && !resize.preview && <div className="table-selection-outline" aria-hidden="true" style={{
          gridRow: `${selectedBounds.startRow + 1} / ${selectedBounds.endRow + 2}`,
          gridColumn: `${selectedBounds.startColumn + 1} / ${selectedBounds.endColumn + 2}`
        }} />}
        {rows.map((row: TableRow, rowIndex: number) => (
          <div className="table-grid-row" role="row" key={row.id}>
            {columns.map((column, columnIndex) => renderCell(row, rowIndex, column, columnIndex))}
          </div>
        ))}
      </div>
      {!readOnly && activeDateEditing && <Suspense fallback={null}>
        <TableDateEditor key={activeDateIdentity}
          active={activeDateEditing} error={dateEditingError} use24HourTime={ctx.use24HourTime === true} onChange={updateDateParts} onFinish={finishDateEditing}
          onCancel={cancelDateEditing} onNavigate={navigateFromDate} />
      </Suspense>}
      {renderGridResize()}
      {showAxisLabels && <div className="table-row-labels" role="rowheader" aria-label="Table rows" style={{ gridTemplateRows: rows.map((row: TableRow) => `${rowLayout.rowHeights[row.id] || row.height || TABLE_DEFAULT_ROW_HEIGHT}px`).join(' ') }}>
        {rows.map((row: TableRow, index: number) => <button type="button" key={row.id}
          className={isAxisIndexSelected(selectedBounds, 'row', index) ? 'table-axis-selected' : ''}
          aria-label={`Select row ${index + 1}`} title={`Select row ${index + 1}`}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => {
            event.stopPropagation();
            void selectHeaderAxis('row', row.id, event.shiftKey);
          }}>{index + 1}</button>)}
      </div>}
    </div>
  );

  if (tableError) {
    return <div className="table-card table-card-error" style={{ width: dimensions.width, height: dimensions.height }} role="alert">This table cannot be displayed because its data is invalid.</div>;
  }

  return (
    <div ref={rootRef} tabIndex={selectedBounds ? -1 : 0} aria-label="Table card"
      onKeyDownCapture={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || !editing) return;
        event.preventDefault();
        event.stopPropagation();
        discardRichDraft();
      }}
      onKeyDown={event => {
        if (event.target !== event.currentTarget || (!isSelected && !readOnly)) return;
        if (event.key !== 'Enter' && (event.key !== 'Tab' || event.shiftKey)) return;
        if (!rows[0] || !columns[0]) return;
        event.preventDefault();
        event.stopPropagation();
        selectCell(0, 0, rows[0].id, columns[0].id, true);
      }}
      data-item-presentation-owner-id={item.id} onFocusCapture={() => {
      if (!readOnly) itemPresentationActions?.setActiveItemPresentation(itemPresentationKey);
    }} className={`table-card ${frameInset ? 'table-card-column mila-card-inset' : 'mila-card-framed'} ${isSelected ? 'table-card-selected' : ''} ${isSelected && !selectedBounds ? 'mila-card-selected' : ''}`} data-table-owner-id={item.id} style={{ width: displayWidth + 2 * frameInset, minHeight: layoutDimensions.height + 2 * frameInset }}>
      <TableMetadata key={`${item.id}:title`} field="title" searchQuery={searchQuery} item={item} data={data} itemPresentationKey={itemPresentationKey} isSelected={isSelected} readOnly={readOnly}
        setItemEditing={setItemEditing} updateItemData={updateItemData} onEditingChange={setEditingMetadata}
        onBeginEditReady={onMetadataBeginEditReady} />
      {renderReaction()}
      {renderGrid()}
      {renderColumnLabels()}
      <TableMetadata key={`${item.id}:caption`} field="caption" searchQuery={searchQuery} item={item} data={data} itemPresentationKey={itemPresentationKey} isSelected={isSelected} readOnly={readOnly}
        setItemEditing={setItemEditing} updateItemData={updateItemData} onEditingChange={setEditingMetadata}
        onBeginEditReady={onMetadataBeginEditReady} />
      <LinkLabelChips item={item} className="px-3 py-2" searchEnabled={!ctx.isPreview && !ctx.isTrashPreview} />
      {renderFeedback()}
      <AttachedComments item={item} ctx={ctx} />
    </div>
  );
}
