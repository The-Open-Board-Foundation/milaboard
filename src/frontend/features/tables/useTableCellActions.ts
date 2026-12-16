import { useCallback, useLayoutEffect, useRef, type ClipboardEvent } from 'react';
import { getTableCellAt } from './tableCardModel';
import type { CommentActions, ItemData, ToolItem, UpdateItemData } from '../../tools/cardConfiguration';
import { asTableData, errorMessage, type SelectionBounds, type TableCell, type TableCellFormat, type TableCellPatch, type TableData } from './tableTypes';

/** Names the selection a command started for, so a late result can be dropped. */
interface CommandTicket {
  itemId: string;
  scopeKey: string | undefined;
  selectionKey: string;
  revision: number;
}

type ClipboardPayload = string | { text: string; internal: unknown };

interface SelectedCell {
  rowId: string;
  columnId: string;
  cell: TableCell;
  type: string;
}

interface TableCellActionsOptions {
  getPlainText?: (cell: TableCell, rowId: string, columnId: string) => string;
  item: ToolItem;
  itemPresentationKey: string | undefined;
  selection: unknown;
  readOnly: boolean | undefined;
  updateItemData: UpdateItemData;
  finishActiveEditor?: () => Promise<boolean>;
  onError?: (message: string) => void;
  currencyDefault?: string;
  commentActions?: CommentActions | null;
  containerId?: string | null;
}

interface ActionsLatest {
  getPlainText?: (cell: TableCell, rowId: string, columnId: string) => string;
  item: ToolItem;
  selection: unknown;
  readOnly: boolean | undefined;
  updateItemData: UpdateItemData;
  itemPresentationKey: string | undefined;
  currencyDefault: string;
  commentActions: CommentActions | null;
  containerId: string | null;
}
import { getNoteText } from '../../../shared/domain/noteContent';
import { clearTableSelection, copyTableSelection, createTableValuesClipboard, validateInternalTableClipboard } from '../../../shared/domain/tableClipboard';
import { patchTableCells } from '../../../shared/domain/tableContent';
import { isTableNumericCellType, validateTableCellFormat } from '../../../shared/domain/tableCellFormat';
import { insertTableColumns, insertTableRows, deleteTableColumns, deleteTableRows } from '../../../shared/domain/tableStructure';
import { resolveTableSelection, tableSelectionSignature } from '../../../shared/domain/tableSelection';
import { getTableCellBold, replaceTableCellText, setTableCellBold, setTableCellHighlight, setTableCellTextColor } from '../../../shared/domain/tableTextStyle';
import { TABLE_CELLS_CLIPBOARD_MIME } from '../../../shared/domain/clipboardTypes';
export { TABLE_CELLS_CLIPBOARD_MIME };

const TABLE_CELLS_CLIPBOARD_WEB_MIME = `web ${TABLE_CELLS_CLIPBOARD_MIME}`;
const parseInternalClipboard = (text: string) => {
  try { return validateInternalTableClipboard(JSON.parse(text)); }
  catch { return null; }
};

const resolveSelection = resolveTableSelection;

const snapshotCells = (data: TableData, bounds: SelectionBounds) => {
  const cells: unknown[] = [];
  for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
    for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
      const rowId = data.rows[row].id;
      const columnId = data.columns[column].id;
      cells.push({ rowId, columnId, cell: structuredClone(data.cells?.[rowId]?.[columnId] || {}) });
    }
  }
  return JSON.stringify(cells);
};

const selectedCellsMatch = (data: TableData, bounds: SelectionBounds, snapshot: string) => snapshotCells(data, bounds) === snapshot;

const isClipboardTypeSupported = (type: string) => typeof ClipboardItem?.supports === 'function' && ClipboardItem.supports(type);

/** Commands for the current rectangular table selection. */
function getInternalClipboardType(item: ClipboardItem) {
  return item.types.includes(TABLE_CELLS_CLIPBOARD_WEB_MIME) ? TABLE_CELLS_CLIPBOARD_WEB_MIME
    : item.types.includes(TABLE_CELLS_CLIPBOARD_MIME) ? TABLE_CELLS_CLIPBOARD_MIME : null;
}

/**
 * Reads one clipboard item. Returns null when the item has no usable data,
 * and false when the paste target changed during the read.
 */
async function readClipboardItemPayload(item: ClipboardItem, isCurrent: () => boolean): Promise<ClipboardPayload | null | false> {
  const plain = item.types.includes('text/plain') ? await (await item.getType('text/plain')).text() : '';
  const internalType = getInternalClipboardType(item);
  if (!internalType) {
    if (!plain) return null;
    return isCurrent() ? plain : false;
  }
  const internal = parseInternalClipboard(await (await item.getType(internalType)).text());
  if (!isCurrent()) return false;
  if (internal) return { text: plain, internal };
  if (plain) return plain;
  throw new Error('The internal Table clipboard data is invalid and no plain text is available.');
}

const isSameCommandTarget = (left: CommandTicket, right: CommandTicket) =>
  left.itemId === right.itemId && left.scopeKey === right.scopeKey && left.revision === right.revision;

const READ_ONLY_ACTIONS = {
  setCellType: null,
  setCellNumberFormat: null,
  setCellDateFormat: null,
  setCellBackground: null,
  setCellBold: null,
  setCellTextColor: null,
  setCellHighlight: null,
  setCellAlignment: null,
  insertRow: null,
  insertColumn: null,
  deleteRow: null,
  deleteColumn: null,
  clearCells: null,
  cutCells: null,
  pasteCells: null,
  pasteValues: null
};

export function useTableCellActions({ getPlainText, item, itemPresentationKey, selection, readOnly, updateItemData, finishActiveEditor, onError, currencyDefault = 'USD', commentActions = null, containerId = null }: TableCellActionsOptions) {
  const latestRef = useRef<ActionsLatest | null>(null);
  const revisionRef = useRef(0);
  const priorSelectionRef = useRef('');
  const mountedRef = useRef(false);
  const errorCallbackRef = useRef(onError);

  useLayoutEffect(() => {
    const signature = `${itemPresentationKey || ''}\u0001${tableSelectionSignature(selection)}`;
    if (signature !== priorSelectionRef.current) {
      priorSelectionRef.current = signature;
      revisionRef.current += 1;
    }
    errorCallbackRef.current = onError;
    latestRef.current = { getPlainText, item, selection, readOnly, updateItemData, itemPresentationKey, currencyDefault, commentActions, containerId };
  }, [getPlainText, item, itemPresentationKey, onError, readOnly, selection, updateItemData, currencyDefault, commentActions, containerId]);

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      revisionRef.current += 1;
    };
  }, []);

  const reportError = useCallback((error: unknown) => {
    errorCallbackRef.current?.(errorMessage(error, String(error || 'The table action failed.')));
  }, []);
  const captureTarget = useCallback(() => {
    const current = latestRef.current;
    if (!current?.selection) return null;
    return {
      itemId: current.item.id,
      scopeKey: current.itemPresentationKey,
      selectionKey: tableSelectionSignature(current.selection),
      revision: revisionRef.current
    };
  }, []);
  const isTargetCurrent = useCallback((ticket: CommandTicket | null) => {
    const live = latestRef.current;
    return Boolean(mountedRef.current && ticket && live && !live.readOnly && live.item.id === ticket.itemId
      && live.itemPresentationKey === ticket.scopeKey && revisionRef.current === ticket.revision
      && tableSelectionSignature(live.selection) === ticket.selectionKey);
  }, []);
  const clearErrorIfCurrent = useCallback((ticket: CommandTicket | null) => {
    if (!isTargetCurrent(ticket)) return false;
    errorCallbackRef.current?.('');
    return true;
  }, [isTargetCurrent]);
  const writeClipboard = useCallback(async (payload: { text: string; internal: unknown }) => {
    if (navigator.clipboard?.write && typeof ClipboardItem === 'function'
        && isClipboardTypeSupported(TABLE_CELLS_CLIPBOARD_WEB_MIME)) {
      const clipboardItem = new ClipboardItem({
        'text/plain': new Blob([payload.text], { type: 'text/plain' }),
        [TABLE_CELLS_CLIPBOARD_WEB_MIME]: new Blob([JSON.stringify(payload.internal)], { type: TABLE_CELLS_CLIPBOARD_MIME })
      });
      await navigator.clipboard.write([clipboardItem]);
      return;
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(payload.text);
      return;
    }
    throw new Error('Clipboard access is not available.');
  }, []);

  const prepare = useCallback(async () => {
    const initial = latestRef.current;
    if (!mountedRef.current || !initial || initial.readOnly) return null;
    const selectionKey = tableSelectionSignature(initial.selection);
    const revision = revisionRef.current;
    const itemId = initial.item.id;
    const scopeKey = initial.itemPresentationKey;
    try {
      if (finishActiveEditor && (await finishActiveEditor()) === false) return null;
    } catch (error) {
      reportError(error);
      return null;
    }
    const current = latestRef.current;
      if (!mountedRef.current || !current || current.readOnly || current.item.id !== itemId || current.itemPresentationKey !== scopeKey
        || revisionRef.current !== revision || tableSelectionSignature(current.selection) !== selectionKey) return null;
    const bounds = resolveSelection(asTableData(current.item.data), current.selection);
    return bounds ? { current, bounds, itemId, scopeKey, revision, selectionKey } : null;
  }, [finishActiveEditor, reportError]);

  const apply = useCallback(async (transform: (data: TableData, bounds: SelectionBounds) => ItemData) => {
    const target = await prepare();
    if (!target) return false;
    let applied = false;
    try {
      await target.current.updateItemData(target.itemId, (currentData: ItemData) => {
        const live = latestRef.current;
        if (!mountedRef.current || !live || live.readOnly || live.item.id !== target.itemId || live.itemPresentationKey !== target.scopeKey
            || revisionRef.current !== target.revision || tableSelectionSignature(live.selection) !== target.selectionKey) return currentData;
        const bounds = resolveSelection(asTableData(currentData), live.selection);
        if (!bounds) return currentData;
        applied = true;
        return transform(asTableData(currentData), bounds);
      });
      if (applied) clearErrorIfCurrent(target);
      return applied;
    } catch (error) {
      reportError(error);
      return false;
    }
  }, [clearErrorIfCurrent, prepare, reportError]);

  const setCellType = useCallback((type: string) => apply((data: TableData, bounds: SelectionBounds) => {
    const patches: TableCellPatch[] = [];
    for (let rowIndex = bounds.startRow; rowIndex <= bounds.endRow; rowIndex += 1) {
      for (let columnIndex = bounds.startColumn; columnIndex <= bounds.endColumn; columnIndex += 1) {
        const row = data.rows[rowIndex];
        const column = data.columns[columnIndex];
        const currentCell = getTableCellAt(data, row.id, column.id);
        if ((currentCell.type || 'auto') === type) continue;
        let replacement: TableCell = { ...currentCell, type };
        if (type === 'checkbox') {
          const text = currentCell.content ? getNoteText({ content: currentCell.content }).trim() : '';
          if (text && !['TRUE', 'FALSE'].includes(text.toUpperCase())) throw new TypeError('Only TRUE or FALSE cells can become checkboxes.');
          replacement = { ...replaceTableCellText(currentCell, text ? text.toUpperCase() : 'FALSE'), type };
        }
        delete replacement.format;
        delete replacement.autoValueType;
        if (type === 'currency') {
          replacement.format = { currency: latestRef.current?.currencyDefault || 'USD' };
        }
        patches.push({ rowId: row.id, columnId: column.id, replace: true, patch: replacement });
      }
    }
    return patchTableCells(data, patches);
  }), [apply]);

  const setCellNumberFormat = useCallback((patch: TableCellFormat) => apply((data: TableData, bounds: SelectionBounds) => {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new TypeError('Number format is invalid.');
    }
    const selected: SelectedCell[] = [];
    for (let rowIndex = bounds.startRow; rowIndex <= bounds.endRow; rowIndex += 1) {
      for (let columnIndex = bounds.startColumn; columnIndex <= bounds.endColumn; columnIndex += 1) {
        const row = data.rows[rowIndex];
        const column = data.columns[columnIndex];
        const cell: TableCell = data.cells?.[row?.id]?.[column?.id] || {};
        const type = cell.type || 'auto';
        if (!isTableNumericCellType(type)) throw new TypeError('Number formatting applies only to numeric cells.');
        selected.push({ rowId: row.id, columnId: column.id, cell, type });
      }
    }

    const patches = selected.map(({ rowId, columnId, cell, type }: SelectedCell) => {
      const format: Record<string, unknown> = { ...cell.format };
      for (const [key, value] of Object.entries(patch)) {
        if (key === 'decimals' && value === null) format.decimals = null;
        else format[key] = value;
      }
      const error = validateTableCellFormat(format, type);
      if (error) throw new TypeError(error);
      const replacement = { ...cell };
      if (Object.keys(format).length) replacement.format = format;
      else delete replacement.format;
      return { rowId, columnId, replace: true, patch: replacement };
    });
    return patchTableCells(data, patches);
  }), [apply]);

  const setCellDateFormat = useCallback((patch: TableCellFormat) => apply((data: TableData, bounds: SelectionBounds) => {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)
        || Object.keys(patch).some(key => !['dateFormat', 'timeFormat'].includes(key))) {
      throw new TypeError('Date format is invalid.');
    }
    const patches: TableCellPatch[] = [];
    for (let rowIndex = bounds.startRow; rowIndex <= bounds.endRow; rowIndex += 1) {
      for (let columnIndex = bounds.startColumn; columnIndex <= bounds.endColumn; columnIndex += 1) {
        const row = data.rows[rowIndex];
        const column = data.columns[columnIndex];
        const cell: TableCell = data.cells?.[row?.id]?.[column?.id] || {};
        if (cell.type !== 'datetime') {
          throw new TypeError('Date formatting applies only to date and time cells.');
        }
        const format = { ...cell.format, ...patch };
        const error = validateTableCellFormat(format, 'datetime');
        if (error) throw new TypeError(error);
        const replacement = { ...cell };
        if (Object.keys(format).length) replacement.format = format;
        else delete replacement.format;
        patches.push({ rowId: row.id, columnId: column.id, replace: true, patch: replacement });
      }
    }
    return patchTableCells(data, patches);
  }), [apply]);

  const setCellBackground = useCallback((backgroundColor: string | null) => apply((data: TableData, bounds: SelectionBounds) => {
    const patches: TableCellPatch[] = [];
    for (let rowIndex = bounds.startRow; rowIndex <= bounds.endRow; rowIndex += 1) {
      for (let columnIndex = bounds.startColumn; columnIndex <= bounds.endColumn; columnIndex += 1) {
        patches.push({ rowId: data.rows[rowIndex].id, columnId: data.columns[columnIndex].id, patch: { backgroundColor } });
      }
    }
    return patchTableCells(data, patches);
  }), [apply]);

  const setCellBold = useCallback((bold: boolean) => apply((data: TableData, bounds: SelectionBounds) => {
    if (typeof bold !== 'boolean') throw new TypeError('Cell bold state is invalid.');
    const patches: TableCellPatch[] = [];
    for (let rowIndex = bounds.startRow; rowIndex <= bounds.endRow; rowIndex += 1) {
      const row = data.rows[rowIndex];
      for (let columnIndex = bounds.startColumn; columnIndex <= bounds.endColumn; columnIndex += 1) {
        const column = data.columns[columnIndex];
        const cell: TableCell = data.cells?.[row?.id]?.[column?.id] || {};
        if (getTableCellBold(cell) === bold) continue;
        patches.push({ rowId: row.id, columnId: column.id, replace: true, patch: setTableCellBold(cell, bold) });
      }
    }
    return patchTableCells(data, patches);
  }), [apply]);

  const setCellTextColor = useCallback((color: string | null) => apply((data: TableData, bounds: SelectionBounds) => {
    const patches: TableCellPatch[] = [];
    for (let rowIndex = bounds.startRow; rowIndex <= bounds.endRow; rowIndex += 1) {
      const row = data.rows[rowIndex];
      for (let columnIndex = bounds.startColumn; columnIndex <= bounds.endColumn; columnIndex += 1) {
        const column = data.columns[columnIndex];
        const cell: TableCell = data.cells?.[row?.id]?.[column?.id] || {};
        const replacement = setTableCellTextColor(cell, color);
        if (replacement !== cell) patches.push({ rowId: row.id, columnId: column.id, replace: true, patch: replacement });
      }
    }
    return patchTableCells(data, patches);
  }), [apply]);

  const setCellHighlight = useCallback((color: string | null) => apply((data: TableData, bounds: SelectionBounds) => {
    const patches: TableCellPatch[] = [];
    for (let rowIndex = bounds.startRow; rowIndex <= bounds.endRow; rowIndex += 1) {
      const row = data.rows[rowIndex];
      for (let columnIndex = bounds.startColumn; columnIndex <= bounds.endColumn; columnIndex += 1) {
        const column = data.columns[columnIndex];
        const cell: TableCell = data.cells?.[row?.id]?.[column?.id] || {};
        const replacement = setTableCellHighlight(cell, color);
        if (replacement !== cell) patches.push({ rowId: row.id, columnId: column.id, replace: true, patch: replacement });
      }
    }
    return patchTableCells(data, patches);
  }), [apply]);

  const setCellAlignment = useCallback((axis: 'textAlign' | 'verticalAlign', value: string) => apply((data: TableData, bounds: SelectionBounds) => {
    if (!['textAlign', 'verticalAlign'].includes(axis)) throw new TypeError('Cell alignment is invalid.');
    const patches: TableCellPatch[] = [];
    for (let rowIndex = bounds.startRow; rowIndex <= bounds.endRow; rowIndex += 1) {
      for (let columnIndex = bounds.startColumn; columnIndex <= bounds.endColumn; columnIndex += 1) {
        patches.push({ rowId: data.rows[rowIndex].id, columnId: data.columns[columnIndex].id, patch: { [axis]: value } });
      }
    }
    return patchTableCells(data, patches);
  }), [apply]);

  const insertRow = useCallback((where: string) => apply((data: TableData, bounds: SelectionBounds) => {
    const index = where === 'below' ? bounds.endRow + 1 : bounds.startRow;
    return insertTableRows(data, index, bounds.endRow - bounds.startRow + 1);
  }), [apply]);
  const insertColumn = useCallback((where: string) => apply((data: TableData, bounds: SelectionBounds) => {
    const index = where === 'right' ? bounds.endColumn + 1 : bounds.startColumn;
    return insertTableColumns(data, index, bounds.endColumn - bounds.startColumn + 1);
  }), [apply]);
  const deleteRow = useCallback(() => apply((data: TableData, bounds: SelectionBounds) => deleteTableRows(data, bounds.startRow, bounds.endRow - bounds.startRow + 1)), [apply]);
  const deleteColumn = useCallback(() => apply((data: TableData, bounds: SelectionBounds) => deleteTableColumns(data, bounds.startColumn, bounds.endColumn - bounds.startColumn + 1)), [apply]);
  const clearCells = useCallback(() => apply((data: TableData, bounds: SelectionBounds) => clearTableSelection(data, bounds)), [apply]);

  const clearCopiedCells = useCallback(async (ticket: CommandTicket, sourceSnapshot: string) => {
    if (!isTargetCurrent(ticket)) return false;
    const current = latestRef.current;
    let applied = false;
    let sourceChanged = false;
    try {
      await current?.updateItemData(ticket.itemId, (currentData: ItemData) => {
        const live = latestRef.current;
        if (!mountedRef.current || !live || live.readOnly || live.item.id !== ticket.itemId
            || live.itemPresentationKey !== ticket.scopeKey || revisionRef.current !== ticket.revision
            || tableSelectionSignature(live.selection) !== ticket.selectionKey) return currentData;
        const bounds = resolveSelection(asTableData(currentData), live.selection);
        if (!bounds) return currentData;
        if (!selectedCellsMatch(asTableData(currentData), bounds, sourceSnapshot)) {
          sourceChanged = true;
          return currentData;
        }
        applied = true;
        return clearTableSelection(asTableData(currentData), bounds);
      });
      if (applied) clearErrorIfCurrent(ticket);
      else if (sourceChanged && isTargetCurrent(ticket)) {
        reportError(new Error('The selected cells changed before they could be cleared. The copied values remain on the clipboard.'));
      }
      return applied;
    } catch (error) {
      reportError(error);
      return false;
    }
  }, [clearErrorIfCurrent, isTargetCurrent, reportError]);

  const copyCells = useCallback(async () => {
    let current = latestRef.current;
    if (!current || !current.selection) return false;
    let ticket;
    if (!current.readOnly) {
      const target = await prepare();
      if (!target) return false;
      current = target.current;
      ticket = target;
    } else {
      ticket = captureTarget();
    }
    const bounds = resolveSelection(asTableData(current.item.data), current.selection);
    if (!bounds) return false;
    try {
      const payload = copyTableSelection(current.item.data, bounds, current.getPlainText);
      await writeClipboard(payload);
      clearErrorIfCurrent(ticket);
      return true;
    } catch (error) {
      reportError(error);
      return false;
    }
  }, [captureTarget, clearErrorIfCurrent, prepare, reportError, writeClipboard]);

  const cutCells = useCallback(async () => {
    const target = await prepare();
    if (!target) return false;
    try {
      const payload = copyTableSelection(target.current.item.data, target.bounds, target.current.getPlainText);
      const sourceSnapshot = snapshotCells(asTableData(target.current.item.data), target.bounds);
      await writeClipboard(payload);
      const cleared = await clearCopiedCells(target, sourceSnapshot);
      if (cleared) clearErrorIfCurrent(target);
      return cleared;
    } catch (error) {
      reportError(error);
      return false;
    }
  }, [clearCopiedCells, clearErrorIfCurrent, prepare, reportError, writeClipboard]);

  const pastePayload = useCallback(async (clipboard: ClipboardPayload, ticket: CommandTicket | null = captureTarget()) => {
    if (!ticket || !isTargetCurrent(ticket)) return false;
    const { itemId } = ticket;
    try {
      const target = await prepare();
      if (!target || !isSameCommandTarget(target, ticket)) return false;
      const live = latestRef.current;
      if (!live || !isTargetCurrent(ticket)) return false;
      const bounds = resolveSelection(live.item.data, live.selection);
      if (!bounds) return false;
      if (typeof live.commentActions?.sendTablePaste !== 'function') throw new Error('Table paste is unavailable on this board.');
      await live.commentActions.sendTablePaste({
        itemId: live.containerId || itemId,
        ...(live.containerId ? { cardId: itemId } : {}),
        destination: { row: bounds.startRow, column: bounds.startColumn, endRow: bounds.endRow, endColumn: bounds.endColumn },
        clipboard
      });
      clearErrorIfCurrent(ticket);
      return true;
    } catch (error) {
      reportError(error);
      return false;
    }
  }, [captureTarget, clearErrorIfCurrent, isTargetCurrent, prepare, reportError]);

  const pasteCells = useCallback(async (valuesOnly = false) => {
    const ticket = captureTarget();
    if (!isTargetCurrent(ticket)) return false;
    try {
      if (!valuesOnly && navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        if (!isTargetCurrent(ticket)) return false;
        for (const item of items) {
          const payload = await readClipboardItemPayload(item, () => isTargetCurrent(ticket));
          if (payload === false) return false;
          if (payload !== null) return pastePayload(payload, ticket);
        }
      }
      if (navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        return isTargetCurrent(ticket) ? pastePayload(valuesOnly ? createTableValuesClipboard(text) : text, ticket) : false;
      }
      throw new Error('Clipboard access is not available.');
    } catch (error) {
      reportError(error);
      return false;
    }
  }, [captureTarget, isTargetCurrent, pastePayload, reportError]);

  const handleCopyEvent = useCallback((event: ClipboardEvent<HTMLElement>, cut = false) => {
    const current = latestRef.current;
    if (!current?.selection) return;
    const bounds = resolveSelection(asTableData(current.item.data), current.selection);
    if (!bounds) return;
    try {
      const payload = copyTableSelection(current.item.data, bounds, current.getPlainText);
      const ticket = captureTarget();
      const sourceSnapshot = cut && !current.readOnly ? snapshotCells(asTableData(current.item.data), bounds) : null;
      event.clipboardData?.setData('text/plain', payload.text);
      event.clipboardData?.setData(TABLE_CELLS_CLIPBOARD_MIME, JSON.stringify(payload.internal));
      event.preventDefault();
      if (cut && !current.readOnly && ticket && sourceSnapshot !== null) void clearCopiedCells(ticket, sourceSnapshot);
    } catch (error) {
      event.preventDefault();
      reportError(error);
    }
  }, [captureTarget, clearCopiedCells, reportError]);

  const handlePasteEvent = useCallback((event: ClipboardEvent<HTMLElement>) => {
    const current = latestRef.current;
    if (!current || current.readOnly || !current.selection) return;
    event.preventDefault();
    const internalText = event.clipboardData?.getData(TABLE_CELLS_CLIPBOARD_MIME) || '';
    const plain = event.clipboardData?.getData('text/plain') || '';
    let payload: ClipboardPayload = plain;
    if (internalText) {
      const internal = parseInternalClipboard(internalText);
      if (internal) payload = { text: plain, internal };
      else if (!plain) {
        reportError(new Error('The internal Table clipboard data is invalid and no plain text is available.'));
        return;
      }
    }
    const itemId = current.item.id;
    const scopeKey = current.itemPresentationKey;
    const selectionKey = tableSelectionSignature(current.selection);
    const revision = revisionRef.current;
    const ticket = { itemId, scopeKey, selectionKey, revision };
    if (isTargetCurrent(ticket)) void pastePayload(payload, ticket);
  }, [isTargetCurrent, pastePayload, reportError]);

  return {
    ...(readOnly ? READ_ONLY_ACTIONS : {
      setCellType, setCellNumberFormat, setCellDateFormat, setCellBackground, setCellBold, setCellTextColor,
      setCellHighlight, setCellAlignment, insertRow, insertColumn, deleteRow, deleteColumn, clearCells, cutCells, pasteCells,
      pasteValues: () => pasteCells(true)
    }),
    copyCells,
    handleCopyEvent,
    handleCutEvent: (event: ClipboardEvent<HTMLElement>) => handleCopyEvent(event, true),
    handlePasteEvent
  };
}
