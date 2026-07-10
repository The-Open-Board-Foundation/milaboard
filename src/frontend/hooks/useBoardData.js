import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api.js';

const HOME_CRUMB = { id: 'home', title: 'Home', color: null, icon: 'home' };

// Owns the current board's server-backed state: items, breadcrumbs, child
// counts, loading, and the debounced autosave. Navigation/URL handling stays
// with the caller — this hook only reacts to `currentBoardId` changing.
export function useBoardData({ initialBoardId, authState, onUnauthorized, onBoardWillLoad }) {
  const [currentBoardId, setCurrentBoardId] = useState(initialBoardId || 'home');
  const [items, setItems] = useState([]);
  const [breadcrumbs, setBreadcrumbs] = useState([HOME_CRUMB]);
  const [childCounts, setChildCounts] = useState({});

  const hasLoadedBoardRef = useRef(false);
  const saveTimerRef = useRef(null);

  const loadBoard = useCallback(async (boardId) => {
    hasLoadedBoardRef.current = false;
    onBoardWillLoad?.();

    try {
      const payload = await api.get(`/api/boards/${encodeURIComponent(boardId)}`);
      setItems(payload.items || []);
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
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      try {
        const payload = await api.put(`/api/boards/${encodeURIComponent(currentBoardId)}`, { items });
        setBreadcrumbs(payload.breadcrumbs || []);
        setChildCounts(payload.childCounts || {});
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          onUnauthorized?.();
          return;
        }
        console.error(error);
      }
    }, 350);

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
