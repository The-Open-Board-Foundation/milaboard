import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { TABLE_DEFAULT_ROW_HEIGHT } from '../../../shared/domain/tableContent';
import type { TableRow } from './tableTypes';

type RowHeights = Record<string, number>;

const EMPTY_ROWS: TableRow[] = [];

function getMinimumHeight(row: Partial<TableRow> | null | undefined) {
  const height = Number(row?.height);
  return Number.isFinite(height) && height > 0 ? height : TABLE_DEFAULT_ROW_HEIGHT;
}

function measureCell(cell: Element | null | undefined, minimum: number) {
  if (!cell || !cell.isConnected) return minimum;
  const measured = Number.parseFloat(getComputedStyle(cell).height);
  return Number.isFinite(measured) && measured > 0 ? Math.max(minimum, measured) : minimum;
}

function getFirstCells(grid: Element | null | undefined, minimums: Map<string, number>) {
  const cells = new Map<string, Element>();
  if (!grid) return cells;
  for (const cell of grid.querySelectorAll('[role="row"] > [role="gridcell"]:first-child')) {
    const rowId = cell.getAttribute('data-row-id');
    if (rowId && minimums.has(rowId)) cells.set(rowId, cell);
  }
  return cells;
}

function measureRows(grid: Element | null | undefined, minimums: Map<string, number>, prior: RowHeights = {}) {
  const cells = getFirstCells(grid, minimums);
  const heights: RowHeights = Object.create(null);
  for (const [rowId, minimum] of minimums) heights[rowId] = measureCell(cells.get(rowId), minimum);
  for (const [rowId, minimum] of minimums) {
    if (!cells.has(rowId) && Number.isFinite(prior[rowId]) && prior[rowId] >= minimum) heights[rowId] = prior[rowId];
  }
  return { cells, heights };
}

interface RowLayoutOptions {
  gridRef: RefObject<HTMLElement | null>;
  rows: TableRow[] | null | undefined;
  scopeKey: string;
}

export function useTableRowLayout({ gridRef, rows, scopeKey }: RowLayoutOptions) {
  const [snapshot, setSnapshot] = useState<{ scopeKey: string; heights: RowHeights }>(() => ({ scopeKey, heights: Object.create(null) }));
  const snapshotRef = useRef(snapshot);
  const normalizedRows = Array.isArray(rows) ? rows : EMPTY_ROWS;
  const minimums = useMemo(() => new Map<string, number>(normalizedRows
    .filter(row => typeof row?.id === 'string')
    .map((row): [string, number] => [row.id, getMinimumHeight(row)])), [normalizedRows]);

  useLayoutEffect(() => {
    const grid = gridRef?.current;
    if (!grid || typeof scopeKey !== 'string' || !scopeKey) return undefined;

    let active = true;
    let frame = 0;
    const dirtyRows = new Set<string>();
    const previous = snapshotRef.current.scopeKey === scopeKey ? snapshotRef.current.heights : {};
    const { cells: rowElements, heights: initialHeights } = measureRows(grid, minimums, previous);
    const sameKeys = Object.keys(previous).length === Object.keys(initialHeights).length
      && Object.keys(initialHeights).every(rowId => previous[rowId] === initialHeights[rowId]);
    if (snapshotRef.current.scopeKey !== scopeKey || !sameKeys) {
      const value = { scopeKey, heights: initialHeights };
      snapshotRef.current = value;
      setSnapshot(value);
    }

    const publish = () => {
      frame = 0;
      if (!active || !dirtyRows.size) return;
      const current = snapshotRef.current.scopeKey === scopeKey ? snapshotRef.current.heights : initialHeights;
      const next: RowHeights = Object.create(null);
      for (const [rowId, minimum] of minimums) {
        next[rowId] = Number.isFinite(current[rowId]) && current[rowId] >= minimum ? current[rowId] : minimum;
      }
      let changed = false;
      for (const rowId of dirtyRows) {
        const cell = rowElements.get(rowId);
        const minimum = minimums.get(rowId);
        if (!cell || minimum == null || !cell.isConnected) continue;
        const height = measureCell(cell, minimum);
        if (next[rowId] !== height) {
          next[rowId] = height;
          changed = true;
        }
      }
      dirtyRows.clear();
      if (!changed && snapshotRef.current.scopeKey === scopeKey) return;
      const value = { scopeKey, heights: next };
      snapshotRef.current = value;
      setSnapshot(value);
    };

    const schedule = (rowId: string) => {
      if (!active || !rowElements.has(rowId)) return;
      dirtyRows.add(rowId);
      if (!frame) frame = requestAnimationFrame(publish);
    };

    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(entries => {
        for (const entry of entries) {
          const rowId = entry.target.getAttribute('data-row-id');
          if (rowId) schedule(rowId);
        }
      });

    for (const [rowId, cell] of rowElements) {
      observer?.observe(cell);
      schedule(rowId);
    }

    return () => {
      active = false;
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      dirtyRows.clear();
    };
  }, [gridRef, minimums, scopeKey]);

  const visibleHeights = useMemo(() => {
    const prior = snapshot.scopeKey === scopeKey ? snapshot.heights : {};
    const heights: RowHeights = Object.create(null);
    for (const [rowId, minimum] of minimums) {
      heights[rowId] = Number.isFinite(prior[rowId]) && prior[rowId] >= minimum ? prior[rowId] : minimum;
    }
    return heights;
  }, [minimums, scopeKey, snapshot]);
  const readRowHeights = useCallback(() => {
    const grid = gridRef?.current;
    const prior = snapshotRef.current.scopeKey === scopeKey ? snapshotRef.current.heights : {};
    return measureRows(grid, minimums, prior).heights;
  }, [gridRef, minimums, scopeKey]);

  return { rowHeights: visibleHeights, readRowHeights };
}
