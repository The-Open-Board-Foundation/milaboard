import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { ItemData, ResizeContext, UpdateItemData } from '../../tools/cardConfiguration';
import { asTableData, errorMessage, type TableColumn, type TableData, type TableRow } from './tableTypes';
import { getTableResizeCounts, resizeTableGrid, getTableResizedColumnWidth } from '../../../shared/domain/tableResize';
import { getTableDimensions, TABLE_DEFAULT_ROW_HEIGHT, TABLE_NEW_COLUMN_WIDTH, TABLE_NEW_ROW_HEIGHT } from '../../../shared/domain/tableContent';
import { resizeTableColumn } from '../../../shared/domain/tableStructure';

const axisSignature = (data: TableData) => JSON.stringify({
  rows: data.rows.map((row: TableRow) => [row.id, row.height ?? null]),
  columns: data.columns.map((column: TableColumn) => [column.id, column.width])
});

const getPreviewAxes = (data: TableData, rowCount: number, columnCount: number): ResizePreview => ({
  rows: Array.from({ length: rowCount }, (_, index) => data.rows[index] || { id: `preview-row-${index}`, height: TABLE_NEW_ROW_HEIGHT }),
  columns: Array.from({ length: columnCount }, (_, index) => data.columns[index] || { id: `preview-column-${index}`, width: TABLE_NEW_COLUMN_WIDTH })
});

const snapshotRowHeights = (data: TableData, readRowHeights: ResizeOptions['readRowHeights']) => {
  const measuredRows = readRowHeights?.() || {};
  const renderedRowHeights: Record<string, number> = Object.create(null);
  let totalHeight = 0;
  for (const row of data.rows) {
    const minimum = row.height !== undefined && Number.isFinite(row.height) && row.height > 0 ? row.height : TABLE_DEFAULT_ROW_HEIGHT;
    const measured = measuredRows instanceof Map ? measuredRows.get(row.id) : measuredRows[row.id];
    const height = measured !== undefined && Number.isFinite(measured) && measured >= minimum ? measured : minimum;
    renderedRowHeights[row.id] = height;
    totalHeight += height;
  }
  return { renderedRowHeights, totalHeight };
};

/** Provides transient resize previews and commits one guarded operation on release. */
interface ResizePreview {
  rows: TableRow[];
  columns: TableColumn[];
}

interface ResizeOptions {
  data: TableData;
  itemId: string;
  itemPresentationKey?: string;
  updateItemData: UpdateItemData;
  readOnly?: boolean;
  enabled?: boolean;
  availableWidth?: number;
  isColumnCard?: boolean;
  resizeContext?: ResizeContext;
  beginContentInteraction?: (...args: unknown[]) => unknown;
  endContentInteraction?: (token: unknown) => unknown;
  finishActiveEditor: () => Promise<boolean>;
  onError: (message: string) => void;
  readRowHeights?: () => Map<string, number> | Record<string, number>;
}

/** One pointer drag that resizes a column or the whole grid. */
interface ResizeSession {
  kind: 'column' | 'grid';
  columnId?: string;
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
  released: boolean;
  active: boolean;
  interactionToken: unknown;
  data: TableData;
  signature: string;
  itemId: string;
  itemPresentationKey?: string;
  endContentInteraction?: ResizeOptions['endContentInteraction'];
  resizeContext?: ResizeContext;
  availableWidth?: number;
  isColumnCard?: boolean;
  totalRenderedHeight: number;
  renderedRowHeights: Record<string, number>;
}

export function useTableResize({
  data, itemId, itemPresentationKey, updateItemData, readOnly, enabled, availableWidth, isColumnCard,
  resizeContext, beginContentInteraction, endContentInteraction, finishActiveEditor, onError, readRowHeights
}: ResizeOptions) {
  const [preview, setPreview] = useState<ResizePreview | null>(null);
  const latestRef = useRef<ResizeOptions | null>(null);
  const sessionRef = useRef<ResizeSession | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(false);

  useLayoutEffect(() => {
    latestRef.current = {
      data, itemId, itemPresentationKey, updateItemData, readOnly, enabled, availableWidth, isColumnCard,
      resizeContext, beginContentInteraction, endContentInteraction, finishActiveEditor, onError, readRowHeights
    };
  }, [availableWidth, beginContentInteraction, data, enabled, endContentInteraction, finishActiveEditor, isColumnCard, itemId, itemPresentationKey, onError, readOnly, readRowHeights, resizeContext, updateItemData]);

  const cancel = useCallback(() => {
    const session = sessionRef.current;
    sessionRef.current = null;
    cleanupRef.current?.();
    cleanupRef.current = null;
    setPreview(null);
    if (session?.interactionToken != null) session.endContentInteraction?.(session.interactionToken);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const session = sessionRef.current;
      sessionRef.current = null;
      cleanupRef.current?.();
      cleanupRef.current = null;
      if (session?.interactionToken != null) session.endContentInteraction?.(session.interactionToken);
    };
  }, []);

  const getScreenScales = useCallback((session: ResizeSession) => {
    const viewportScale = session.resizeContext?.viewportScale;
    const totalWidth = getTableDimensions(session.data).width;
    const fitScale = session.isColumnCard && session.availableWidth !== undefined && Number.isFinite(session.availableWidth) && totalWidth > session.availableWidth
      ? Math.max(1, session.availableWidth) / totalWidth
      : 1;
    const vertical = viewportScale !== undefined && Number.isFinite(viewportScale) && viewportScale > 0 ? viewportScale : 1;
    return { horizontal: vertical * fitScale, vertical };
  }, []);

  const updatePreview = useCallback((session: ResizeSession, clientX: number, clientY: number) => {
    const screenScales = getScreenScales(session);
    const deltaX = (clientX - session.startX) / screenScales.horizontal;
    const deltaY = (clientY - session.startY) / screenScales.vertical;
    const snapDelta = session.resizeContext?.snapDelta;
    const snappedX = session.resizeContext?.snapEnabled && typeof snapDelta === 'function' ? snapDelta(deltaX) : deltaX;
    const snappedY = session.resizeContext?.snapEnabled && typeof snapDelta === 'function' ? snapDelta(deltaY) : deltaY;

    if (session.kind === 'column') {
      const columnIndex = session.data.columns.findIndex((column: TableColumn) => column.id === session.columnId);
      if (columnIndex < 0) return;
      const column = session.data.columns[columnIndex];
      const gridSize = session.resizeContext?.snapEnabled ? session.resizeContext?.gridSize || 1 : 0;
      const width = getTableResizedColumnWidth(column.width, snappedX, gridSize);
      const columns = session.data.columns.map((entry: TableColumn, index: number) => index === columnIndex ? { ...entry, width } : entry);
      setPreview({ rows: session.data.rows, columns });
      return;
    }

    const dimensions = getTableDimensions(session.data);
    const counts = getTableResizeCounts(session.data, Math.max(0, dimensions.width + snappedX), Math.max(0, session.totalRenderedHeight + snappedY), {
      renderedRowHeights: session.renderedRowHeights
    });
    setPreview(getPreviewAxes(session.data, counts.rowCount, counts.columnCount));
  }, [getScreenScales]);

  const resizeColumnByKeyboard = useCallback(async (columnId: string, delta: number) => {
    cancel();
    const initial = latestRef.current;
    if (!mountedRef.current || !initial || initial.readOnly || !initial.enabled) return false;
    const snapshot = {
      data: initial.data,
      signature: axisSignature(initial.data),
      itemId: initial.itemId,
      itemPresentationKey: initial.itemPresentationKey,
      resizeContext: initial.resizeContext
    };
    try {
      if ((await finishActiveEditor?.()) === false) return false;
      const current = latestRef.current;
      if (!mountedRef.current || !current || current.readOnly || !current.enabled || current.itemId !== snapshot.itemId
          || current.itemPresentationKey !== snapshot.itemPresentationKey || axisSignature(current.data) !== snapshot.signature) return false;
      const token = current.beginContentInteraction?.() ?? null;
      try {
        await current.updateItemData(snapshot.itemId, (latestData: ItemData) => {
          const latest = latestRef.current;
          if (!mountedRef.current || !latest || latest.readOnly || !latest.enabled || latest.itemId !== snapshot.itemId
              || latest.itemPresentationKey !== snapshot.itemPresentationKey || axisSignature(asTableData(latestData)) !== snapshot.signature) return latestData;
          const snapDelta = snapshot.resizeContext?.snapEnabled ? snapshot.resizeContext?.snapDelta : null;
          const requestedDelta = typeof snapDelta === 'function' ? snapDelta(delta) : delta;
          const column = snapshot.data.columns.find((entry: TableColumn) => entry.id === columnId);
          if (!column) return latestData;
          const gridSize = snapshot.resizeContext?.snapEnabled ? snapshot.resizeContext?.gridSize || 1 : 0;
          const width = getTableResizedColumnWidth(column.width, requestedDelta, gridSize);
          return resizeTableColumn(latestData, columnId, width);
        });
        return true;
      } finally {
        current.endContentInteraction?.(token);
      }
    } catch (error) {
      const current = latestRef.current;
      if (mountedRef.current && current?.itemId === snapshot.itemId && current?.itemPresentationKey === snapshot.itemPresentationKey) {
        current.onError?.(errorMessage(error, 'The table size could not be saved.') || 'The table size could not be saved.');
      }
      return false;
    }
  }, [cancel, finishActiveEditor]);

  const resizeGridAxisBy = useCallback(async (axis: 'row' | 'column', direction: number) => {
    cancel();
    const initial = latestRef.current;
    if (!mountedRef.current || !initial || initial.readOnly || !initial.enabled || !['row', 'column'].includes(axis)
        || ![-1, 1].includes(direction)) return false;
    const snapshot = {
      data: initial.data,
      signature: axisSignature(initial.data),
      itemId: initial.itemId,
      itemPresentationKey: initial.itemPresentationKey
    };
    try {
      if ((await finishActiveEditor?.()) === false) return false;
      const current = latestRef.current;
      if (!mountedRef.current || !current || current.readOnly || !current.enabled || current.itemId !== snapshot.itemId
          || current.itemPresentationKey !== snapshot.itemPresentationKey || axisSignature(current.data) !== snapshot.signature) return false;
      const token = current.beginContentInteraction?.() ?? null;
      try {
        await current.updateItemData(snapshot.itemId, (latestData: ItemData) => {
          const latest = latestRef.current;
          if (!mountedRef.current || !latest || latest.readOnly || !latest.enabled || latest.itemId !== snapshot.itemId
              || latest.itemPresentationKey !== snapshot.itemPresentationKey || axisSignature(asTableData(latestData)) !== snapshot.signature) return latestData;
          const rowCount = snapshot.data.rows.length + (axis === 'row' ? direction : 0);
          const columnCount = snapshot.data.columns.length + (axis === 'column' ? direction : 0);
          return resizeTableGrid(latestData, rowCount, columnCount);
        });
        return true;
      } finally {
        current.endContentInteraction?.(token);
      }
    } catch (error) {
      const current = latestRef.current;
      if (mountedRef.current && current?.itemId === snapshot.itemId && current?.itemPresentationKey === snapshot.itemPresentationKey) {
        current.onError?.(errorMessage(error, 'The table size could not be saved.') || 'The table size could not be saved.');
      }
      return false;
    }
  }, [cancel, finishActiveEditor]);

  const start = useCallback(async (event: ReactPointerEvent<HTMLElement>, options: { kind: 'column' | 'grid'; columnId?: string }) => {
    const current = latestRef.current;
    if (!mountedRef.current || !current || current.readOnly || !current.enabled || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    cancel();

    const session: ResizeSession = {
      kind: options.kind,
      columnId: options.columnId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
      released: false,
      active: false,
      interactionToken: null,
      data: current.data,
      signature: axisSignature(current.data),
      itemId: current.itemId,
      itemPresentationKey: current.itemPresentationKey,
      endContentInteraction: current.endContentInteraction,
      resizeContext: current.resizeContext,
      availableWidth: current.availableWidth,
      isColumnCard: current.isColumnCard,
      totalRenderedHeight: 0,
      renderedRowHeights: {}
    };
    sessionRef.current = session;

    const clearListeners = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('blur', onCancel);
      window.removeEventListener('keydown', onEscape, true);
    };
    const finishSession = () => {
      if (sessionRef.current !== session) return;
      sessionRef.current = null;
      clearListeners();
      cleanupRef.current = null;
    };
    const onMove = (moveEvent: PointerEvent) => {
      if (sessionRef.current !== session || moveEvent.pointerId !== session.pointerId) return;
      if ((moveEvent.pointerType === 'mouse' || moveEvent.pointerType === 'pen') && !(moveEvent.buttons & 1)) {
        onCancel();
        return;
      }
      session.lastX = moveEvent.clientX;
      session.lastY = moveEvent.clientY;
      if (Math.hypot(session.lastX - session.startX, session.lastY - session.startY) < 2) return;
      session.moved = true;
      if (session.active) updatePreview(session, session.lastX, session.lastY);
    };
    const onUp = (upEvent: PointerEvent) => {
      if (sessionRef.current !== session || upEvent.pointerId !== session.pointerId) return;
      session.released = true;
      if (!session.active || !session.moved) {
        finishSession();
        setPreview(null);
        if (session.interactionToken != null) session.endContentInteraction?.(session.interactionToken);
        return;
      }
      const live = latestRef.current;
      if (!live || live.readOnly || !live.enabled || live.itemId !== session.itemId
          || live.itemPresentationKey !== session.itemPresentationKey
          || axisSignature(live.data) !== session.signature || live.resizeContext?.viewportScale !== session.resizeContext?.viewportScale
          || live.resizeContext?.gridSize !== session.resizeContext?.gridSize || live.resizeContext?.snapEnabled !== session.resizeContext?.snapEnabled
          || live.resizeContext?.snapDelta !== session.resizeContext?.snapDelta || live.availableWidth !== session.availableWidth
          || live.isColumnCard !== session.isColumnCard) {
        onCancel();
        return;
      }
      const screenScales = getScreenScales(session);
      const snapDelta = session.resizeContext?.snapDelta;
      const deltaX = (upEvent.clientX - session.startX) / screenScales.horizontal;
      const deltaY = (upEvent.clientY - session.startY) / screenScales.vertical;
      const snappedX = session.resizeContext?.snapEnabled && typeof snapDelta === 'function' ? snapDelta(deltaX) : deltaX;
      const snappedY = session.resizeContext?.snapEnabled && typeof snapDelta === 'function' ? snapDelta(deltaY) : deltaY;
      const signature = session.signature;
      const columnId = session.columnId;
      const dataAtStart = session.data;
      const endInteraction = session.endContentInteraction;
      const token = session.interactionToken;
      finishSession();
      setPreview(null);
      Promise.resolve().then(() => {
        const latest = latestRef.current;
        if (!mountedRef.current || !latest || latest.readOnly || !latest.enabled || latest.itemId !== session.itemId
            || latest.itemPresentationKey !== session.itemPresentationKey) return false;
        return latest.updateItemData(session.itemId, (currentData: ItemData) => {
        if (!mountedRef.current || latestRef.current?.readOnly || !latestRef.current?.enabled
            || latestRef.current?.itemId !== session.itemId || latestRef.current?.itemPresentationKey !== session.itemPresentationKey
            || axisSignature(asTableData(currentData)) !== signature) return currentData;
        if (session.kind === 'column') {
          const column = dataAtStart.columns.find((entry: TableColumn) => entry.id === columnId);
          if (!column || !columnId) return currentData;
          const gridSize = session.resizeContext?.snapEnabled ? session.resizeContext?.gridSize || 1 : 0;
          const width = getTableResizedColumnWidth(column.width, snappedX, gridSize);
          return resizeTableColumn(currentData, columnId, width);
        }
        const dimensions = getTableDimensions(dataAtStart);
        const counts = getTableResizeCounts(dataAtStart, Math.max(0, dimensions.width + snappedX), Math.max(0, session.totalRenderedHeight + snappedY), {
          renderedRowHeights: session.renderedRowHeights
        });
        return resizeTableGrid(currentData, counts.rowCount, counts.columnCount);
      });
      }).catch(error => {
        const latest = latestRef.current;
        if (mountedRef.current && latest?.itemId === session.itemId && latest?.itemPresentationKey === session.itemPresentationKey) {
          latest.onError?.(errorMessage(error, 'The table size could not be saved.') || 'The table size could not be saved.');
        }
      }).finally(() => endInteraction?.(token));
    };
    const onCancel = () => {
      if (sessionRef.current !== session) return;
      finishSession();
      setPreview(null);
      if (session.interactionToken != null) session.endContentInteraction?.(session.interactionToken);
    };
    const onEscape = (escapeEvent: KeyboardEvent) => {
      if (escapeEvent.key !== 'Escape' || sessionRef.current !== session) return;
      escapeEvent.preventDefault();
      escapeEvent.stopPropagation();
      onCancel();
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('blur', onCancel);
    window.addEventListener('keydown', onEscape, true);
    cleanupRef.current = clearListeners;

    try {
      if ((await finishActiveEditor?.()) === false) {
        onCancel();
        return;
      }
      const latest = latestRef.current;
      if (!mountedRef.current || sessionRef.current !== session || session.released || !latest || latest.readOnly || !latest.enabled
          || latest.itemId !== session.itemId || latest.itemPresentationKey !== session.itemPresentationKey
          || axisSignature(latest.data) !== session.signature || latest.resizeContext?.viewportScale !== session.resizeContext?.viewportScale
          || latest.resizeContext?.gridSize !== session.resizeContext?.gridSize || latest.resizeContext?.snapEnabled !== session.resizeContext?.snapEnabled
          || latest.resizeContext?.snapDelta !== session.resizeContext?.snapDelta || latest.availableWidth !== session.availableWidth
          || latest.isColumnCard !== session.isColumnCard) {
        onCancel();
        return;
      }
      session.interactionToken = latest.beginContentInteraction?.() ?? null;
      const renderedRows = snapshotRowHeights(session.data, latest.readRowHeights);
      session.renderedRowHeights = renderedRows.renderedRowHeights;
      session.totalRenderedHeight = renderedRows.totalHeight;
      session.active = true;
      if (session.moved) updatePreview(session, session.lastX, session.lastY);
    } catch (error) {
      if (mountedRef.current && latestRef.current?.itemId === session.itemId
          && latestRef.current?.itemPresentationKey === session.itemPresentationKey) {
        latestRef.current?.onError?.(errorMessage(error, 'Finish editing before resizing the table.') || 'Finish editing before resizing the table.');
      }
      onCancel();
    }
  }, [cancel, finishActiveEditor, getScreenScales, updatePreview]);

  useEffect(() => {
    const session = sessionRef.current;
    if (!session) return;
    if (readOnly || !enabled || itemId !== session.itemId || itemPresentationKey !== session.itemPresentationKey
        || axisSignature(data) !== session.signature || resizeContext?.viewportScale !== session.resizeContext?.viewportScale
        || resizeContext?.gridSize !== session.resizeContext?.gridSize || resizeContext?.snapEnabled !== session.resizeContext?.snapEnabled
        || resizeContext?.snapDelta !== session.resizeContext?.snapDelta || availableWidth !== session.availableWidth || isColumnCard !== session.isColumnCard) cancel();
  }, [availableWidth, cancel, data, enabled, isColumnCard, itemId, itemPresentationKey, readOnly, resizeContext]);

  return {
    preview,
    startColumnResize: (event: ReactPointerEvent<HTMLElement>, columnId: string) => start(event, { kind: 'column', columnId }),
    startGridResize: (event: ReactPointerEvent<HTMLElement>) => start(event, { kind: 'grid' }),
    resizeColumnBy: (columnId: string, delta: number) => resizeColumnByKeyboard(columnId, delta),
    resizeGridAxisBy
  };
}
