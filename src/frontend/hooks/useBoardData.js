import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api.js';

const HOME_CRUMB = { id: 'home', title: 'Home', color: null, icon: 'home' };
const SAVE_DEBOUNCE_MS = 400;
const SAVE_RETRY_MS = 2_000;

// Owns the current board's server-backed state. Saves are serialized across
// boards, so a slow, older snapshot can never overwrite a newer one.
export function useBoardData({ initialBoardId, authState, onUnauthorized, onBoardWillLoad, interactionRef, readOnly = false }) {
  const [currentBoardId, setCurrentBoardId] = useState(initialBoardId || 'home');
  const [items, setItems] = useState([]);
  const [breadcrumbs, setBreadcrumbs] = useState([HOME_CRUMB]);
  const [childCounts, setChildCounts] = useState({});
  const [saveStatus, setSaveStatus] = useState('saved');
  const [loadError, setLoadError] = useState(null);

  const hasLoadedBoardRef = useRef(false);
  const saveTimerRef = useRef(null);
  const retryTimerRef = useRef(null);
  const lastSavedItemsRef = useRef(null);
  const pendingSavesRef = useRef(new Map());
  const drainPromiseRef = useRef(null);
  const currentBoardIdRef = useRef(currentBoardId);
  const loadGenerationRef = useRef(0);
  const loadAbortRef = useRef(null);
  currentBoardIdRef.current = currentBoardId;

  const drainSaveQueue = useCallback(() => {
    if (drainPromiseRef.current) return drainPromiseRef.current;

    drainPromiseRef.current = (async () => {
      while (pendingSavesRef.current.size > 0) {
        if (interactionRef?.current) {
          await new Promise((resolve) => window.setTimeout(resolve, SAVE_DEBOUNCE_MS));
          continue;
        }

        const [boardId, snapshot] = pendingSavesRef.current.entries().next().value;
        pendingSavesRef.current.delete(boardId);
        setSaveStatus('saving');
        try {
          const payload = await api.put(`/api/boards/${encodeURIComponent(boardId)}`, { items: snapshot });
          if (currentBoardIdRef.current === boardId) {
            lastSavedItemsRef.current = snapshot;
            setBreadcrumbs(payload.breadcrumbs || [HOME_CRUMB]);
            setChildCounts(payload.childCounts || {});
          }
          setSaveStatus(pendingSavesRef.current.size ? 'saving' : 'saved');
        } catch (error) {
          // Do not replace a newer queued snapshot with this older one.
          if (!pendingSavesRef.current.has(boardId)) pendingSavesRef.current.set(boardId, snapshot);
          if (error instanceof ApiError && error.status === 401) onUnauthorized?.();
          setSaveStatus('error');
          console.error(error);
          window.clearTimeout(retryTimerRef.current);
          retryTimerRef.current = window.setTimeout(() => drainSaveQueue(), SAVE_RETRY_MS);
          break;
        }
      }
    })().finally(() => {
      drainPromiseRef.current = null;
    });

    return drainPromiseRef.current;
  }, [interactionRef, onUnauthorized]);

  const loadBoard = useCallback(async (boardId) => {
    hasLoadedBoardRef.current = false;
    window.clearTimeout(saveTimerRef.current);
    await drainSaveQueue();

    const generation = ++loadGenerationRef.current;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    setItems([]);
    setLoadError(null);

    try {
      const endpoint = readOnly ? `/api/shared-boards/${encodeURIComponent(boardId)}` : `/api/boards/${encodeURIComponent(boardId)}`;
      const payload = await api.get(endpoint, { signal: controller.signal });
      if (generation !== loadGenerationRef.current || boardId !== currentBoardIdRef.current) return;
      const loadedItems = payload.items || [];
      onBoardWillLoad?.();
      setItems(loadedItems);
      setLoadError(null);
      lastSavedItemsRef.current = loadedItems;
      setBreadcrumbs(payload.breadcrumbs || [HOME_CRUMB]);
      setChildCounts(payload.childCounts || {});
      // The effect caused by setItems sees the exact last-saved array and is a
      // no-op; enabling autosave immediately avoids losing an edit made before
      // the next animation frame.
      hasLoadedBoardRef.current = true;
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) {
        onUnauthorized?.();
        return;
      }
      console.error(error);
      setItems([]);
      setBreadcrumbs([]);
      setChildCounts({});
      setLoadError(error?.message || 'Board is no longer available.');
    }
    }, [drainSaveQueue, onBoardWillLoad, onUnauthorized, readOnly]);

  useEffect(() => {
    if (!authState) return;
    loadBoard(currentBoardId);
    return () => loadAbortRef.current?.abort();
  }, [currentBoardId, loadBoard, authState]);

  useEffect(() => {
    if (readOnly || !hasLoadedBoardRef.current || items === lastSavedItemsRef.current) return;
    pendingSavesRef.current.set(currentBoardId, items);
    setSaveStatus('saving');
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => drainSaveQueue(), SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(saveTimerRef.current);
  }, [items, currentBoardId, drainSaveQueue, readOnly]);

  // keepalive allows the browser to finish a final small snapshot during reload.
  useEffect(() => {
    const flushBeforeUnload = () => {
      if (readOnly) return;
      for (const [boardId, snapshot] of pendingSavesRef.current) {
        fetch(`/api/boards/${encodeURIComponent(boardId)}`, {
          method: 'PUT', credentials: 'same-origin', keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: snapshot })
        }).catch(() => {});
      }
    };
    window.addEventListener('pagehide', flushBeforeUnload);
    return () => {
      window.removeEventListener('pagehide', flushBeforeUnload);
      window.clearTimeout(retryTimerRef.current);
    };
  }, [readOnly]);

  return { currentBoardId, setCurrentBoardId, items, setItems, breadcrumbs, childCounts, saveStatus, loadError };
}
