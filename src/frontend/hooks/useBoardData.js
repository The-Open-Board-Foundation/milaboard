import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api.js';

const HOME_CRUMB = { id: 'home', title: 'Home', color: null, icon: 'home' };

// Owns the current board's server-backed state. Saves are serialized across
// boards, so a slow, older snapshot can never overwrite a newer one.
export function useBoardData({ initialBoardId, authState, onUnauthorized, onBoardWillLoad, readOnly = false, operationCoordinator }) {
  const [currentBoardId, setCurrentBoardId] = useState(initialBoardId || 'home');
  const [items, setItems] = useState([]);
  const [breadcrumbs, setBreadcrumbs] = useState([HOME_CRUMB]);
  const [childCounts, setChildCounts] = useState({});
  const [saveStatus, setSaveStatus] = useState('saved');
  const [loadError, setLoadError] = useState(null);
  const [isLoaded, setIsLoaded] = useState(false);

  const hasLoadedBoardRef = useRef(false);
  const lastSavedItemsRef = useRef(null);
  const currentBoardIdRef = useRef(currentBoardId);
  const loadGenerationRef = useRef(0);
  const loadAbortRef = useRef(null);
  const coordinatorRef = useRef(operationCoordinator);
  const itemsRef = useRef(items);
  useEffect(() => { itemsRef.current = items; }, [items]);
  useEffect(() => { coordinatorRef.current = operationCoordinator; }, [operationCoordinator]);
  useEffect(() => { currentBoardIdRef.current = currentBoardId; }, [currentBoardId]);

  useEffect(() => {
    const coordinator = coordinatorRef.current;
    if (!coordinator?.subscribe) return undefined;
    return coordinator.subscribe((event) => {
      if (event?.boardId && event.boardId !== currentBoardIdRef.current) return;
      const current = coordinator.getBoard?.(currentBoardIdRef.current);
      if (readOnly) return;
      if (current) {
        itemsRef.current = current.items || [];
        setItems(itemsRef.current);
        if (current.payload?.breadcrumbs) setBreadcrumbs(current.payload.breadcrumbs);
        if (current.payload?.childCounts) setChildCounts(current.payload.childCounts);
      }
      setSaveStatus(coordinator.status || 'saved');
    });
  }, [operationCoordinator, readOnly]);

  const loadBoard = useCallback(async (boardId) => {
    hasLoadedBoardRef.current = false;
    setIsLoaded(false);

    const generation = ++loadGenerationRef.current;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    setItems([]);
    setLoadError(null);

    try {
      if (!readOnly && coordinatorRef.current?.flush) {
        await coordinatorRef.current.flush();
        if (controller.signal.aborted || generation !== loadGenerationRef.current) return;
      }
      const endpoint = readOnly ? `/api/shared-boards/${encodeURIComponent(boardId)}` : `/api/boards/${encodeURIComponent(boardId)}`;
      const payload = await api.get(endpoint, { signal: controller.signal });
      if (generation !== loadGenerationRef.current || boardId !== currentBoardIdRef.current) return;
      const loadedItems = payload.items || [];
      onBoardWillLoad?.();
      if (!readOnly) coordinatorRef.current?.registerBoard(boardId, payload);
      const coordinated = !readOnly ? coordinatorRef.current?.getBoard?.(boardId) : null;
      itemsRef.current = coordinated?.items || loadedItems;
      setItems(itemsRef.current);
      setLoadError(null);
      lastSavedItemsRef.current = loadedItems;
      setBreadcrumbs(payload.breadcrumbs || [HOME_CRUMB]);
      setChildCounts(payload.childCounts || {});
      // The effect caused by setItems sees the exact last-saved array and is a
      // no-op; enabling autosave immediately avoids losing an edit made before
      // the next animation frame.
      hasLoadedBoardRef.current = true;
      setIsLoaded(true);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) {
        onUnauthorized?.();
        return;
      }
      console.error(error);
      const local = !readOnly ? coordinatorRef.current?.getBoard?.(currentBoardIdRef.current) : null;
      if (local) { itemsRef.current = local.items || []; setItems(itemsRef.current); }
      else setItems([]);
      if (!local) { setBreadcrumbs([]); setChildCounts({}); }
      setLoadError(error?.message || 'Board is no longer available.');
      setIsLoaded(false);
    }
    }, [onBoardWillLoad, onUnauthorized, readOnly]);

  useEffect(() => {
    if (!authState) return;
    // Board loading is an external fetch. It must start here so navigation
    // cannot render stale content while the request is in flight.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadBoard(currentBoardId);
    return () => loadAbortRef.current?.abort();
  }, [currentBoardId, loadBoard, authState]);

  const coordinatedSetItems = useCallback((updater) => {
    if (readOnly || !hasLoadedBoardRef.current) return;
    const next = typeof updater === 'function' ? updater(itemsRef.current) : updater;
    itemsRef.current = next;
    setItems(next);
    coordinatorRef.current?.observeBoard(currentBoardIdRef.current, next);
  }, [readOnly]);

  return { currentBoardId, setCurrentBoardId, items, setItems: coordinatedSetItems, breadcrumbs, childCounts, saveStatus: operationCoordinator?.status || saveStatus, loadError, isLoaded };
}
