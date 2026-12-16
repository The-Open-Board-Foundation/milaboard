import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { stepGridIndex } from './tableCardModel';
import type { TableColumn, TableData, TableRow } from './tableTypes';
import {
  createTableSelection,
  isTableCellSelected,
  moveTableSelection,
  resolveTableSelection,
  selectAllTableCells,
  tableSelectionSignature
} from '../../../shared/domain/tableSelection';

type TableSelection = ReturnType<typeof createTableSelection>;

const getCellIndexes = (data: TableData, rowId: string | null | undefined, columnId: string | null | undefined) => ({
  row: data.rows.findIndex((row: TableRow) => row.id === rowId),
  column: data.columns.findIndex((column: TableColumn) => column.id === columnId)
});

/** A pointer press that may become a drag across cells. */
interface PendingPointer {
  pointerId: number;
  x: number;
  y: number;
  anchorRowId: string | undefined;
  anchorColumnId: string | undefined;
  moved: boolean;
}

interface SelectOptions {
  extend?: boolean;
  focus?: boolean;
}

interface KeyOptions {
  readOnly?: boolean;
  isActive?: boolean;
  onEnter?: () => void;
  onTabExit?: () => void;
  onDelete?: () => void;
  onInsertRow?: (where: 'above' | 'below') => void;
  onInsertColumn?: (where: 'left' | 'right') => void;
}

const CLIPBOARD_KEYS = new Set(['c', 'x', 'v']);

const ARROW_DELTAS: Record<string, { row: number; column: number }> = {
  ArrowUp: { row: -1, column: 0 },
  ArrowDown: { row: 1, column: 0 },
  ArrowLeft: { row: 0, column: -1 },
  ArrowRight: { row: 0, column: 1 }
};

type KeyHandler = 'all' | 'clipboard' | 'insert' | 'delete' | 'enter' | 'tab' | 'arrow';

const resolveKeyHandler = (event: ReactKeyboardEvent<HTMLElement>): KeyHandler | null => {
  const key = event.key.toLowerCase();
  if (event.metaKey || event.ctrlKey) {
    if (key === 'a') return 'all';
    if (CLIPBOARD_KEYS.has(key)) return 'clipboard';
  }
  return resolveNavigationKey(event);
};

const resolveNavigationKey = (event: ReactKeyboardEvent<HTMLElement>): KeyHandler | null => {
  const isArrow = Object.hasOwn(ARROW_DELTAS, event.key);
  if (event.altKey && isArrow) return 'insert';
  if (event.key === 'Delete' || event.key === 'Backspace') return 'delete';
  if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) return 'enter';
  if (event.key === 'Tab') return 'tab';
  return isArrow ? 'arrow' : null;
};

const runInsertShortcut = (key: string, { onInsertRow, onInsertColumn }: KeyOptions) => {
  if (key === 'ArrowUp') onInsertRow?.('above');
  if (key === 'ArrowDown') onInsertRow?.('below');
  if (key === 'ArrowLeft') onInsertColumn?.('left');
  if (key === 'ArrowRight') onInsertColumn?.('right');
};

const resolveFocusCell = (data: TableData, selection: TableSelection | null, row: number, column: number) => {
  const currentBounds = resolveTableSelection(data, selection);
  return { row: currentBounds?.focusRow ?? row, column: currentBounds?.focusColumn ?? column };
};

const resolveTabTarget = (data: TableData, selection: TableSelection | null, row: number, column: number, backwards: boolean) => {
  const base = resolveFocusCell(data, selection, row, column);
  return stepGridIndex(base.row, base.column, backwards ? -1 : 1, data.rows.length, data.columns.length);
};

const getJumpDistance = (data: TableData, row: number, column: number, delta: { row: number; column: number }) =>
  delta.row < 0 ? row : delta.row > 0 ? data.rows.length - row - 1
    : delta.column < 0 ? column : data.columns.length - column - 1;

const getSelectionOrCell = (data: TableData, selection: TableSelection | null, row: number, column: number) =>
  selection || createTableSelection(data, row, column);

const getPointerAnchor = (data: TableData, selection: TableSelection | null, row: number, column: number, extend: boolean) => {
  const prior = resolveTableSelection(data, selection);
  if (extend && prior) return { anchorRowId: selection?.rowId, anchorColumnId: selection?.columnId };
  return { anchorRowId: data.rows[row]?.id, anchorColumnId: data.columns[column]?.id };
};

/** Owns the selected table rectangle and pointer/keyboard movement. */
export function useTableSelection(data: TableData, rootRef: RefObject<HTMLElement | null>) {
  const [selection, setSelection] = useState<TableSelection | null>(null);
  const selectionRef = useRef<TableSelection | null>(selection);
  const dataRef = useRef(data);
  const pendingPointerRef = useRef<PendingPointer | null>(null);
  const suppressClickRef = useRef<{ pointerId: number; cell: Element | null } | null>(null);
  const suppressClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cleanupPointerRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    dataRef.current = data;
    selectionRef.current = selection;
  }, [data, selection]);

  const bounds = useMemo(() => resolveTableSelection(data, selection), [data, selection]);
  const signature = tableSelectionSignature(selection);

  const commitSelection = useCallback((next: TableSelection | null, focusRow: number | null | undefined = null, focusColumn: number | null | undefined = null) => {
    if (!next) return;
    const nextSignature = tableSelectionSignature(next);
    if (nextSignature !== tableSelectionSignature(selectionRef.current)) {
      selectionRef.current = next;
      setSelection(next);
    }
    if (focusRow != null && focusColumn != null && Number.isSafeInteger(focusRow) && Number.isSafeInteger(focusColumn)) requestAnimationFrame(() => {
      rootRef?.current?.querySelector<HTMLElement>(`[aria-rowindex="${focusRow + 1}"][aria-colindex="${focusColumn + 1}"]`)?.focus?.({ preventScroll: true });
    });
  }, [rootRef]);

  const selectCell = useCallback((row: number, column: number, { extend = false, focus = false }: SelectOptions = {}) => {
    const currentData = dataRef.current;
    const current = resolveTableSelection(currentData, selectionRef.current);
    const anchorRow = extend && current ? current.anchorRow : row;
    const anchorColumn = extend && current ? current.anchorColumn : column;
    const next = createTableSelection(currentData, anchorRow, anchorColumn, row, column);
    commitSelection(next, focus ? row : null, focus ? column : null);
  }, [commitSelection]);

  const selectRow = useCallback((row: number, { extend = false, focus = false }: SelectOptions = {}) => {
    const currentData = dataRef.current;
    if (!currentData.rows[row] || !currentData.columns.length) return;
    const current = resolveTableSelection(currentData, selectionRef.current);
    const anchorRow = extend && current ? current.anchorRow : row;
    const next = createTableSelection(currentData, anchorRow, 0, row, currentData.columns.length - 1);
    commitSelection(next, focus ? row : null, focus ? currentData.columns.length - 1 : null);
  }, [commitSelection]);

  const selectColumn = useCallback((column: number, { extend = false, focus = false }: SelectOptions = {}) => {
    const currentData = dataRef.current;
    if (!currentData.columns[column] || !currentData.rows.length) return;
    const current = resolveTableSelection(currentData, selectionRef.current);
    const anchorColumn = extend && current ? current.anchorColumn : column;
    const next = createTableSelection(currentData, 0, anchorColumn, currentData.rows.length - 1, column);
    commitSelection(next, focus ? currentData.rows.length - 1 : null, focus ? column : null);
  }, [commitSelection]);

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLElement>, row: number, column: number, root: HTMLElement | null, enabled: boolean | undefined) => {
    if (!enabled || event.button !== 0 || event.target instanceof Element && event.target.closest('[contenteditable="true"]')) return;
    event.stopPropagation();
    if (event.target instanceof Element && event.target.closest('button, a, input, select, textarea, [data-note-toolbar]')) return;
    event.preventDefault();
    const currentData = dataRef.current;
    const { anchorRowId, anchorColumnId } = getPointerAnchor(currentData, selectionRef.current, row, column, event.shiftKey);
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
    const onMove = (moveEvent: PointerEvent) => {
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
      if (!cell || !root?.contains(cell)) return;
      const indexes = getCellIndexes(dataRef.current, cell.getAttribute('data-row-id'), cell.getAttribute('data-column-id'));
      const anchor = getCellIndexes(dataRef.current, pointer.anchorRowId, pointer.anchorColumnId);
      const movedSelection = createTableSelection(dataRef.current, anchor.row, anchor.column, indexes.row, indexes.column);
      if (!movedSelection) return;
      commitSelection(movedSelection);
    };
    const onUp = (upEvent: PointerEvent) => {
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

  const consumeSuppressedClick = useCallback((event: ReactMouseEvent<HTMLElement> | ReactPointerEvent<HTMLElement>) => {
    const suppressed = suppressClickRef.current;
    if (!suppressed) return false;
    suppressClickRef.current = null;
    if (suppressClickTimerRef.current) clearTimeout(suppressClickTimerRef.current);
    suppressClickTimerRef.current = null;
    const targetCell = event?.target instanceof Element ? event.target.closest('[data-row-id][data-column-id]') : null;
    const pointerId = (event?.nativeEvent as any)?.pointerId ?? (event as any)?.pointerId;
    return event?.detail > 0 && pointerId === suppressed.pointerId && targetCell === suppressed.cell;
  }, []);

  const handleKeyDown = useCallback((event: ReactKeyboardEvent<HTMLElement>, row: number, column: number, options: KeyOptions = {}) => {
    if (options.isActive || event.defaultPrevented || event.nativeEvent.isComposing) return;
    const handler = resolveKeyHandler(event);
    if (!handler) return;
    if (handler === 'clipboard') {
      event.stopPropagation();
      return;
    }
    if (handler === 'tab') {
      const target = resolveTabTarget(dataRef.current, selectionRef.current, row, column, event.shiftKey);
      if (!target && (!selectionRef.current || !options.onTabExit)) return;
      event.preventDefault();
      event.stopPropagation();
      if (target) selectCell(target.row, target.column, { focus: true });
      else options.onTabExit?.();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (handler === 'all') {
      const focus = resolveFocusCell(dataRef.current, selectionRef.current, row, column);
      commitSelection(selectAllTableCells(dataRef.current, focus.row, focus.column), focus.row, focus.column);
      return;
    }
    if (handler === 'insert') {
      runInsertShortcut(event.key, options);
    } else if (handler === 'delete') {
      if (!options.readOnly) options.onDelete?.();
    } else if (handler === 'enter') {
      options.onEnter?.();
    } else {
      const delta = ARROW_DELTAS[event.key];
      const data = dataRef.current;
      const selection = getSelectionOrCell(data, selectionRef.current, row, column);
      const focus = resolveFocusCell(data, selection, row, column);
      const distance = event.ctrlKey || event.metaKey ? getJumpDistance(data, focus.row, focus.column, delta) : 1;
      const next = moveTableSelection(data, selection, delta.row * distance, delta.column * distance, { extend: event.shiftKey });
      const { focusRow, focusColumn } = resolveTableSelection(dataRef.current, next) ?? {};
      commitSelection(next, focusRow, focusColumn);
    }
  }, [commitSelection, selectCell]);

  const isCellSelected = useCallback((row: number, column: number) => isTableCellSelected(bounds, row, column), [bounds]);

  return { selection, bounds, signature, setSelection, selectCell, selectRow, selectColumn, handlePointerDown, handleKeyDown, consumeSuppressedClick, isCellSelected };
}
