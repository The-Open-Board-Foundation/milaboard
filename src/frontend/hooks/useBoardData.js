import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api.js';

const HOME_CRUMB = { id: 'home', title: 'Home', color: null, icon: 'home' };

const SAVE_DEBOUNCE_MS = 400;

// Owns the current board's server-backed state: items, breadcrumbs, child
// counts, loading, and the debounced autosave. Navigation/URL handling stays
// with the caller — this hook only reacts to `currentBoardId` changing.
export function useBoardData({ initialBoardId, authState, onUnauthorized, onBoardWillLoad, interactionRef }) {
  const [currentBoardId, setCurrentBoardId] = useState(initialBoardId || 'home');
  const [items, setItems] = useState([]);
  const [breadcrumbs, setBreadcrumbs] = useState([HOME_CRUMB]);
  const [childCounts, setChildCounts] = useState({});

  const hasLoadedBoardRef = useRef(false);
  const saveTimerRef = useRef(null);
  // The exact array last loaded from / saved to the server — if `items` still
  // points at it, there's nothing new to persist.
  const lastSavedItemsRef = useRef(null);
  // Most recent unsaved change, so a board switch can flush it instead of the
  // debounce cleanup silently dropping it (e.g. opening a board right after
  // creating it).
  const pendingSaveRef = useRef(null);

  const loadBoard = useCallback(async (boardId) => {
    hasLoadedBoardRef.current = false;

    const pending = pendingSaveRef.current;
    if (pending && pending.items !== lastSavedItemsRef.current) {
      pendingSaveRef.current = null;
      try {
        await api.put(`/api/boards/${encodeURIComponent(pending.boardId)}`, { items: pending.items });
      } catch (error) {
        console.error(error);
      }
    }

    try {
      const payload = await api.get(`/api/boards/${encodeURIComponent(boardId)}`);
      const loadedItems = payload.items || [];
      // Reset selection/editing/context-menu/canvas transform now, right before
      // swapping in the new board's items, so the old board never visibly jumps
      // to the origin while the GET is in flight.
      onBoardWillLoad?.();
      setItems(loadedItems);
      lastSavedItemsRef.current = loadedItems;
      setBreadcrumbs(payload.breadcrumbs || [HOME_CRUMB]);
      setChildCounts(payload.childCounts || {});
      window.requestAnimationFrame(() => {
        hasLoadedBoardRef.current = true;
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onUnauthorized?.();
        return;
      }
      throw error;
    }
  }, [onBoardWillLoad, onUnauthorized]);

  useEffect(() => {
    if (!authState) return; // don't fetch before session is confirmed
    loadBoard(currentBoardId).catch((error) => console.error(error));
  }, [currentBoardId, loadBoard, authState]);

  // Debounced autosave whenever items change after the initial load
  useEffect(() => {
    if (!hasLoadedBoardRef.current) return;
    if (items === lastSavedItemsRef.current) return; // nothing changed since the last save/load
    window.clearTimeout(saveTimerRef.current);
    pendingSaveRef.current = { boardId: currentBoardId, items };

    const attemptSave = async () => {
      // Mid-drag positions are transient; hold the save until pointer-up
      if (interactionRef?.current) {
        saveTimerRef.current = window.setTimeout(attemptSave, SAVE_DEBOUNCE_MS);
        return;
      }
      try {
        const payload = await api.put(`/api/boards/${encodeURIComponent(currentBoardId)}`, { items });
        lastSavedItemsRef.current = items;
        if (pendingSaveRef.current?.items === items) pendingSaveRef.current = null;
        setBreadcrumbs(payload.breadcrumbs || []);
        setChildCounts(payload.childCounts || {});
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          onUnauthorized?.();
          return;
        }
        console.error(error);
      }
    };

    saveTimerRef.current = window.setTimeout(attemptSave, SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(saveTimerRef.current);
  }, [items, currentBoardId]);

  return {
    currentBoardId,
    setCurrentBoardId,
    items,
    setItems,
    breadcrumbs,
    childCounts
  };
}
