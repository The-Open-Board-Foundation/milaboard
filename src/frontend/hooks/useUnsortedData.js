import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api.js';

const SAVE_DEBOUNCE_MS = 400;
const SAVE_RETRY_MS = 2_000;

// Owns the "unsorted" area's server-backed state. This deliberately keeps a
// separate, simple save lifecycle because moving an item between a board and
// Unsorted updates both stores in the same React event.
export function useUnsortedData({ authState, onUnauthorized, interactionRef }) {
  const [unsortedItems, setUnsortedItems] = useState([]);
  const [unsortedChildCounts, setUnsortedChildCounts] = useState({});
  const [saveStatus, setSaveStatus] = useState('saved');

  const hasLoadedRef = useRef(false);
  const saveTimerRef = useRef(null);
  const retryTimerRef = useRef(null);
  const lastSavedItemsRef = useRef(null);
  const pendingItemsRef = useRef(null);
  const savePromiseRef = useRef(null);

  const drainSaveQueue = async () => {
    if (savePromiseRef.current) return savePromiseRef.current;

    savePromiseRef.current = (async () => {
      while (pendingItemsRef.current) {
        if (interactionRef?.current) {
          await new Promise((resolve) => window.setTimeout(resolve, SAVE_DEBOUNCE_MS));
          continue;
        }

        const snapshot = pendingItemsRef.current;
        pendingItemsRef.current = null;
        setSaveStatus('saving');
        try {
          const payload = await api.put('/api/boards/unsorted', { items: snapshot });
          lastSavedItemsRef.current = snapshot;
          setUnsortedChildCounts(payload.childCounts || {});
          setSaveStatus(pendingItemsRef.current ? 'saving' : 'saved');
        } catch (error) {
          // Preserve a newer snapshot if one arrived while this request was running.
          if (!pendingItemsRef.current) pendingItemsRef.current = snapshot;
          if (error instanceof ApiError && error.status === 401) onUnauthorized?.();
          setSaveStatus('error');
          console.error(error);
          window.clearTimeout(retryTimerRef.current);
          retryTimerRef.current = window.setTimeout(() => drainSaveQueue(), SAVE_RETRY_MS);
          break;
        }
      }
    })().finally(() => {
      savePromiseRef.current = null;
    });

    return savePromiseRef.current;
  };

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
    pendingItemsRef.current = unsortedItems;
    window.clearTimeout(saveTimerRef.current);
    setSaveStatus('saving');
    saveTimerRef.current = window.setTimeout(() => drainSaveQueue(), SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(saveTimerRef.current);
  }, [unsortedItems, interactionRef, onUnauthorized]);

  useEffect(() => {
    const flushBeforeUnload = () => {
      if (!pendingItemsRef.current) return;
      fetch('/api/boards/unsorted', {
        method: 'PUT', credentials: 'same-origin', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: pendingItemsRef.current })
      }).catch(() => {});
    };
    window.addEventListener('pagehide', flushBeforeUnload);
    return () => {
      window.removeEventListener('pagehide', flushBeforeUnload);
      window.clearTimeout(retryTimerRef.current);
    };
  }, []);

  return { unsortedItems, setUnsortedItems, unsortedChildCounts, saveStatus };
}
