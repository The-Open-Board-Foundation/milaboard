import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api.js';

const SAVE_DEBOUNCE_MS = 400;

// Owns the "unsorted" area's server-backed state. This deliberately keeps a
// separate, simple save lifecycle because moving an item between a board and
// Unsorted updates both stores in the same React event.
export function useUnsortedData({ authState, onUnauthorized, interactionRef }) {
  const [unsortedItems, setUnsortedItems] = useState([]);
  const [unsortedChildCounts, setUnsortedChildCounts] = useState({});
  const [saveStatus, setSaveStatus] = useState('saved');

  const hasLoadedRef = useRef(false);
  const saveTimerRef = useRef(null);
  const lastSavedItemsRef = useRef(null);

  useEffect(() => {
    if (!authState) return;
    let cancelled = false;
    api.get('/api/boards/unsorted')
      .then((payload) => {
        if (cancelled) return;
        const loadedItems = payload.items || [];
        setUnsortedItems(loadedItems);
        setUnsortedChildCounts(payload.childCounts || {});
        lastSavedItemsRef.current = loadedItems;
        hasLoadedRef.current = true;
        setSaveStatus('saved');
      })
      .catch((error) => {
        if (error instanceof ApiError && error.status === 401) {
          onUnauthorized?.();
          return;
        }
        setSaveStatus('error');
        console.error(error);
      });
    return () => { cancelled = true; };
  }, [authState, onUnauthorized]);

  useEffect(() => {
    if (!hasLoadedRef.current || unsortedItems === lastSavedItemsRef.current) return;
    window.clearTimeout(saveTimerRef.current);
    setSaveStatus('saving');

    const attemptSave = async () => {
      if (interactionRef?.current) {
        saveTimerRef.current = window.setTimeout(attemptSave, SAVE_DEBOUNCE_MS);
        return;
      }
      try {
        const payload = await api.put('/api/boards/unsorted', { items: unsortedItems });
        lastSavedItemsRef.current = unsortedItems;
        setUnsortedChildCounts(payload.childCounts || {});
        setSaveStatus('saved');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          onUnauthorized?.();
          return;
        }
        setSaveStatus('error');
        console.error(error);
      }
    };

    saveTimerRef.current = window.setTimeout(attemptSave, SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(saveTimerRef.current);
  }, [unsortedItems, interactionRef, onUnauthorized]);

  return { unsortedItems, setUnsortedItems, unsortedChildCounts, saveStatus };
}
