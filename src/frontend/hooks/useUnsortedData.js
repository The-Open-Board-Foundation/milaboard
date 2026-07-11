import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api.js';

const SAVE_DEBOUNCE_MS = 400;

// Owns the "unsorted" area's server-backed state. Unsorted is a reserved
// per-user board id (like 'home'), so it reuses the normal board endpoints —
// but it renders as a side panel, never as a canvas, and is loaded eagerly
// so the pill's item count is available without opening the panel.
export function useUnsortedData({ authState, onUnauthorized, interactionRef }) {
  const [unsortedItems, setUnsortedItems] = useState([]);
  const [unsortedChildCounts, setUnsortedChildCounts] = useState({});

  const hasLoadedRef = useRef(false);
  const saveTimerRef = useRef(null);
  // The exact array last loaded from / saved to the server — if
  // `unsortedItems` still points at it, there's nothing new to persist.
  const lastSavedItemsRef = useRef(null);

  useEffect(() => {
    if (!authState) return; // don't fetch before session is confirmed
    let cancelled = false;
    api.get('/api/boards/unsorted')
      .then((payload) => {
        if (cancelled) return;
        const loadedItems = payload.items || [];
        setUnsortedItems(loadedItems);
        setUnsortedChildCounts(payload.childCounts || {});
        lastSavedItemsRef.current = loadedItems;
        hasLoadedRef.current = true;
      })
      .catch((error) => {
        if (error instanceof ApiError && error.status === 401) {
          onUnauthorized?.();
          return;
        }
        console.error(error);
      });
    return () => { cancelled = true; };
  }, [authState, onUnauthorized]);

  // Debounced autosave whenever the unsorted items change after the initial load
  useEffect(() => {
    if (!hasLoadedRef.current) return;
    if (unsortedItems === lastSavedItemsRef.current) return;
    window.clearTimeout(saveTimerRef.current);

    const attemptSave = async () => {
      // Mid-drag state is transient; hold the save until pointer-up
      if (interactionRef?.current) {
        saveTimerRef.current = window.setTimeout(attemptSave, SAVE_DEBOUNCE_MS);
        return;
      }
      try {
        const payload = await api.put('/api/boards/unsorted', { items: unsortedItems });
        lastSavedItemsRef.current = unsortedItems;
        setUnsortedChildCounts(payload.childCounts || {});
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
  }, [unsortedItems, interactionRef, onUnauthorized]);

  return {
    unsortedItems,
    setUnsortedItems,
    unsortedChildCounts
  };
}
