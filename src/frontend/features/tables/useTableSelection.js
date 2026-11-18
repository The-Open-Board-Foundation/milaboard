import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  createTableSelection,
  isTableCellSelected,
  moveTableSelection,
  resolveTableSelection,
  selectAllTableCells,
  tableSelectionSignature
} from '../../../shared/domain/tableSelection.js';

const getCellIndexes = (data, rowId, columnId) => ({
  row: data.rows.findIndex(row => row.id === rowId),
  column: data.columns.findIndex(column => column.id === columnId)
});

/** Owns the selected table rectangle and pointer/keyboard movement. */
export function useTableSelection(data, rootRef) {
  const [selection, setSelection] = useState(null);
  const selectionRef = useRef(selection);
  const dataRef = useRef(data);
  const pendingPointerRef = useRef(null);
  const suppressClickRef = useRef(null);
  const suppressClickTimerRef = useRef(null);
  const cleanupPointerRef = useRef(null);
  useLayoutEffect(() => {
    dataRef.current = data;
    selectionRef.current = selection;
  }, [data, selection]);

  const bounds = useMemo(() => resolveTableSelection(data, selection), [data, selection]);
  const signature = tableSelectionSignature(selection);

  const commitSelection = useCallback((next, focusRow = null, focusColumn = null) => {
    if (!next) return;
    const nextSignature = tableSelectionSignature(next);
    if (nextSignature !== tableSelectionSignature(selectionRef.current)) {
      selectionRef.current = next;
      setSelection(next);
    }
    if (Number.isSafeInteger(focusRow) && Number.isSafeInteger(focusColumn)) requestAnimationFrame(() => {
      rootRef?.current?.querySelector(`[aria-rowindex="${focusRow + 1}"][aria-colindex="${focusColumn + 1}"]`)?.focus?.({ preventScroll: true });
    });
  }, [rootRef]);

  const selectCell = useCallback((row, column, { extend = false, focus = false } = {}) => {
    const currentData = dataRef.current;
    const current = resolveTableSelection(currentData, selectionRef.current);
    const anchorRow = extend && current ? current.anchorRow : row;
    const anchorColumn = extend && current ? current.anchorColumn : column;
    const next = createTableSelection(currentData, anchorRow, anchorColumn, row, column);
    commitSelection(next, focus ? row : null, focus ? column : null);
  }, [commitSelection]);

  const selectRow = useCallback((row, { extend = false, focus = false } = {}) => {
    const currentData = dataRef.current;
    if (!currentData.rows[row] || !currentData.columns.length) return;
    const current = resolveTableSelection(currentData, selectionRef.current);
    const anchorRow = extend && current ? current.anchorRow : row;
    const next = createTableSelection(currentData, anchorRow, 0, row, currentData.columns.length - 1);
    commitSelection(next, focus ? row : null, focus ? currentData.columns.length - 1 : null);
  }, [commitSelection]);

  const selectColumn = useCallback((column, { extend = false, focus = false } = {}) => {
    const currentData = dataRef.current;
    if (!currentData.columns[column] || !currentData.rows.length) return;
    const current = resolveTableSelection(currentData, selectionRef.current);
    const anchorColumn = extend && current ? current.anchorColumn : column;
    const next = createTableSelection(currentData, 0, anchorColumn, currentData.rows.length - 1, column);
    commitSelection(next, focus ? currentData.rows.length - 1 : null, focus ? column : null);
  }, [commitSelection]);

  const handlePointerDown = useCallback((event, row, column, root, enabled) => {
    if (!enabled || event.button !== 0 || event.target instanceof Element && event.target.closest('[contenteditable="true"]')) return;
    event.stopPropagation();
    if (event.target instanceof Element && event.target.closest('button, a, input, select, textarea, [data-note-toolbar]')) return;
    event.preventDefault();
    const currentData = dataRef.current;
    const prior = resolveTableSelection(currentData, selectionRef.current);
    const anchorRowId = event.shiftKey && prior ? selectionRef.current.rowId : currentData.rows[row]?.id;
    const anchorColumnId = event.shiftKey && prior ? selectionRef.current.columnId : currentData.columns[column]?.id;
    const anchor = getCellIndexes(currentData, anchorRowId, anchorColumnId);
    const anchorRow = anchor.row;
    const anchorColumn = anchor.column;
    const next = createTableSelection(currentData, anchorRow, anchorColumn, row, column);
    if (!next) return;
    commitSelection(next);
    pendingPointerRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, anchorRowId, anchorColumnId, moved: false };
    cleanupPointerRef.current?.();
    const cancelTracking = () => {
      pendingPointerRef.current = null;
      cleanupPointerRef.current?.();
      cleanupPointerRef.current = null;
    };
    const onMove = moveEvent => {
      const pointer = pendingPointerRef.current;
      if (!pointer || pointer.pointerId !== moveEvent.pointerId) return;
      if ((moveEvent.pointerType === 'mouse' || moveEvent.pointerType === 'pen') && !(moveEvent.buttons & 1)) {
        cancelTracking();
        return;
      }
      if (!pointer.moved && Math.hypot(moveEvent.clientX - pointer.x, moveEvent.clientY - pointer.y) < 3) return;
      pointer.moved = true;
      const target = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const cell = target instanceof Element ? target.closest('[data-row-id][data-column-id]') : null;
      if (!cell || !root.contains(cell)) return;
      const indexes = getCellIndexes(dataRef.current, cell.getAttribute('data-row-id'), cell.getAttribute('data-column-id'));
      const anchor = getCellIndexes(dataRef.current, pointer.anchorRowId, pointer.anchorColumnId);
      const movedSelection = createTableSelection(dataRef.current, anchor.row, anchor.column, indexes.row, indexes.column);
      if (!movedSelection) return;
      commitSelection(movedSelection);
    };
    const onUp = upEvent => {
      const pointer = pendingPointerRef.current;
      if (!pointer || pointer.pointerId !== upEvent.pointerId) return;
      if (pointer.moved && upEvent.type === 'pointerup') {
        const target = document.elementFromPoint(upEvent.clientX, upEvent.clientY);
        const cell = target instanceof Element ? target.closest('[data-row-id][data-column-id]') : null;
        suppressClickRef.current = { pointerId: upEvent.pointerId, cell };
        if (suppressClickTimerRef.current) clearTimeout(suppressClickTimerRef.current);
        // The browser dispatches the click generated by this pointerup before the next task.
        suppressClickTimerRef.current = setTimeout(() => {
          suppressClickRef.current = null;
          suppressClickTimerRef.current = null;
        }, 0);
        const finalBounds = resolveTableSelection(dataRef.current, selectionRef.current);
        commitSelection(selectionRef.current, finalBounds?.focusRow, finalBounds?.focusColumn);
      }
      cancelTracking();
    };
    const onWindowBlur = () => cancelTracking();
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    window.addEventListener('blur', onWindowBlur);
    cleanupPointerRef.current = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [commitSelection]);

  useEffect(() => () => {
    cleanupPointerRef.current?.();
    pendingPointerRef.current = null;
    if (suppressClickTimerRef.current) clearTimeout(suppressClickTimerRef.current);
  }, []);

  const consumeSuppressedClick = useCallback(event => {
    const suppressed = suppressClickRef.current;
    if (!suppressed) return false;
    suppressClickRef.current = null;
    if (suppressClickTimerRef.current) clearTimeout(suppressClickTimerRef.current);
    suppressClickTimerRef.current = null;
    const targetCell = event?.target instanceof Element ? event.target.closest('[data-row-id][data-column-id]') : null;
    return event?.detail > 0 && event.pointerId === suppressed.pointerId && targetCell === suppressed.cell;
  }, []);

  /** @param {any} event @param {number} row @param {number} column @param {{readOnly?: boolean, isActive?: boolean, onEnter?: () => void, onDelete?: () => void, onInsertRow?: (where: string) => void, onInsertColumn?: (where: string) => void}} [options] */
  const handleKeyDown = useCallback((event, row, column, options = {}) => {
    const { readOnly, isActive, onEnter, onDelete, onInsertRow, onInsertColumn } = options;
    if (isActive) return;
    const command = event.metaKey || event.ctrlKey;
    if (command && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      event.stopPropagation();
      const currentData = dataRef.current;
      const currentBounds = resolveTableSelection(currentData, selectionRef.current);
      const focusRow = currentBounds?.focusRow ?? row;
      const focusColumn = currentBounds?.focusColumn ?? column;
      const next = selectAllTableCells(currentData, focusRow, focusColumn);
      commitSelection(next, focusRow, focusColumn);
      return;
    }
    if (command && ['c', 'x', 'v'].includes(event.key.toLowerCase())) {
      event.stopPropagation();
      return;
    }
    if (event.altKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'ArrowUp') onInsertRow?.('above');
      if (event.key === 'ArrowDown') onInsertRow?.('below');
      if (event.key === 'ArrowLeft') onInsertColumn?.('left');
      if (event.key === 'ArrowRight') onInsertColumn?.('right');
      return;
    }
    if (['Delete', 'Backspace'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      if (!readOnly) onDelete?.();
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      onEnter?.();
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      const currentData = dataRef.current;
      const currentBounds = resolveTableSelection(currentData, selectionRef.current);
      const baseRow = currentBounds?.focusRow ?? row;
      const baseColumn = currentBounds?.focusColumn ?? column;
      const index = baseRow * currentData.columns.length + baseColumn + (event.shiftKey ? -1 : 1);
      const total = currentData.rows.length * currentData.columns.length;
      if (index >= 0 && index < total) {
        const nextRow = Math.floor(index / currentData.columns.length);
        const nextColumn = index % currentData.columns.length;
        selectCell(nextRow, nextColumn, { focus: true });
      }
      return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const deltaRow = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
      const deltaColumn = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      const next = moveTableSelection(dataRef.current, selectionRef.current || createTableSelection(dataRef.current, row, column), deltaRow, deltaColumn, { extend: event.shiftKey });
      const nextBounds = resolveTableSelection(dataRef.current, next);
      commitSelection(next, nextBounds?.focusRow, nextBounds?.focusColumn);
    }
  }, [commitSelection, selectCell]);

  const isCellSelected = useCallback((row, column) => isTableCellSelected(bounds, row, column), [bounds]);

  return { selection, bounds, signature, setSelection, selectCell, selectRow, selectColumn, handlePointerDown, handleKeyDown, consumeSuppressedClick, isCellSelected };
}
