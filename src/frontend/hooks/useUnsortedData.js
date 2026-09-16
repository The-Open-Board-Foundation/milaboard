import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api.js';

// Owns the "unsorted" area's server-backed state. This deliberately keeps a
// separate, simple save lifecycle because moving an item between a board and
// Unsorted updates both stores in the same React event.
export function useUnsortedData({ authState, onUnauthorized, operationCoordinator }) {
  const [unsortedItems, setUnsortedItems] = useState([]);
  const [unsortedChildCounts, setUnsortedChildCounts] = useState({});
  const [saveStatus, setSaveStatus] = useState('saved');
  const [isLoaded, setIsLoaded] = useState(false);

  const hasLoadedRef = useRef(false);
  const lastSavedItemsRef = useRef(null);
  const itemsRef = useRef(unsortedItems);
  const coordinatorRef = useRef(operationCoordinator);
  useEffect(() => { itemsRef.current = unsortedItems; }, [unsortedItems]);
  useEffect(() => { coordinatorRef.current = operationCoordinator; }, [operationCoordinator]);

  useEffect(() => {
    const coordinator = coordinatorRef.current;
    if (!coordinator?.subscribe) return undefined;
    return coordinator.subscribe((event) => {
      if (event?.boardId && event.boardId !== 'unsorted') return;
      const current = coordinator.getBoard?.('unsorted');
      if (current) {
        itemsRef.current = current.items || [];
        setUnsortedItems(itemsRef.current);
        if (current.payload?.childCounts) setUnsortedChildCounts(current.payload.childCounts);
      }
      setSaveStatus(coordinator.status || 'saved');
    });
  }, [operationCoordinator]);

  useEffect(() => {
    if (!authState) return;
    // Disable transfers while the new account's Unsorted data loads.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsLoaded(false);
    let cancelled = false;
    api.get('/api/boards/unsorted')
      .then((payload) => {
        if (cancelled) return;
        const loadedItems = payload.items || [];
        coordinatorRef.current?.registerBoard('unsorted', payload);
        const coordinated = coordinatorRef.current?.getBoard?.('unsorted');
        itemsRef.current = coordinated?.items || loadedItems;
        setUnsortedItems(itemsRef.current);
        setUnsortedChildCounts(payload.childCounts || {});
        lastSavedItemsRef.current = loadedItems;
        hasLoadedRef.current = true;
        setIsLoaded(true);
        setSaveStatus('saved');
      })
      .catch((error) => {
        if (error instanceof ApiError && error.status === 401) {
          onUnauthorized?.();
          return;
        }
        setSaveStatus('error');
        setIsLoaded(false);
        console.error(error);
      });
    return () => { cancelled = true; };
  }, [authState, onUnauthorized]);

  const coordinatedSetItems = (updater) => {
    if (!hasLoadedRef.current) return;
    const next = typeof updater === 'function' ? updater(itemsRef.current) : updater;
    itemsRef.current = next;
    setUnsortedItems(next);
    coordinatorRef.current?.observeBoard('unsorted', next);
  };

  return { unsortedItems, setUnsortedItems: coordinatedSetItems, unsortedChildCounts, saveStatus: operationCoordinator?.status || saveStatus, isLoaded };
}
