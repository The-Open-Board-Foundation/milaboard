import { useCallback, useEffect, useRef, useState } from 'react';

const HISTORY_LIMIT = 100;
const COALESCE_MS = 350;

// Adds undo/redo semantics to React's setState API. Rapid consecutive writes
// (dragging, resizing, typing) share one starting snapshot and therefore form
// one useful undo step.
export function useUndoRedoHistory(items, rawSetItems, historyKey) {
  const itemsRef = useRef(items);
  const pastRef = useRef([]);
  const futureRef = useRef([]);
  const lastChangeAtRef = useRef(0);
  const expectedItemsRef = useRef(items);
  const [, renderAvailability] = useState(0);

  itemsRef.current = items;

  const refresh = useCallback(() => renderAvailability(value => value + 1), []);

  const resetHistory = useCallback(() => {
    pastRef.current = [];
    futureRef.current = [];
    lastChangeAtRef.current = 0;
    refresh();
  }, [refresh]);

  useEffect(() => resetHistory(), [historyKey, resetHistory]);

  // A server load bypasses the wrapped setter. Treat it as a new baseline even
  // when the same board is reloaded after signing in again.
  useEffect(() => {
    if (expectedItemsRef.current !== items) resetHistory();
    expectedItemsRef.current = items;
  }, [items, resetHistory]);

  const setItems = useCallback((nextOrUpdater) => {
    const previous = itemsRef.current;
    const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(previous) : nextOrUpdater;
    if (Object.is(previous, next)) return;

    const now = Date.now();
    if (!lastChangeAtRef.current || now - lastChangeAtRef.current > COALESCE_MS) {
      pastRef.current = [...pastRef.current.slice(-(HISTORY_LIMIT - 1)), previous];
    }
    lastChangeAtRef.current = now;
    futureRef.current = [];
    itemsRef.current = next;
    expectedItemsRef.current = next;
    rawSetItems(next);
    refresh();
  }, [rawSetItems, refresh]);

  const undo = useCallback(() => {
    if (!pastRef.current.length) return false;
    const previous = pastRef.current[pastRef.current.length - 1];
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [itemsRef.current, ...futureRef.current].slice(0, HISTORY_LIMIT);
    lastChangeAtRef.current = 0;
    itemsRef.current = previous;
    expectedItemsRef.current = previous;
    rawSetItems(previous);
    refresh();
    return true;
  }, [rawSetItems, refresh]);

  const redo = useCallback(() => {
    if (!futureRef.current.length) return false;
    const next = futureRef.current[0];
    futureRef.current = futureRef.current.slice(1);
    pastRef.current = [...pastRef.current.slice(-(HISTORY_LIMIT - 1)), itemsRef.current];
    lastChangeAtRef.current = 0;
    itemsRef.current = next;
    expectedItemsRef.current = next;
    rawSetItems(next);
    refresh();
    return true;
  }, [rawSetItems, refresh]);

  return {
    setItems,
    undo,
    redo,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
    resetHistory
  };
}
