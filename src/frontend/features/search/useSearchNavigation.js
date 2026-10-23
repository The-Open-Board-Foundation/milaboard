import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../../shared/domain/itemSections.js';
import { normalizeSearchQuery } from '../../../shared/domain/search.js';
import { isValidLabelId } from '../../../shared/domain/linkLabels.js';

const identity = (namespace, boardId) => `${namespace}:${boardId}`;

const resolveMatch = (items, match) => {
  if (!Array.isArray(items) || !match || typeof match.itemId !== 'string') return null;
  let container;
  let item;
  if (match.containerId == null) {
    item = items.find(candidate => candidate?.id === match.itemId);
    container = item;
  } else {
    container = items.find(candidate => candidate?.id === match.containerId && candidate?.type === 'column');
    item = container?.data?.cards?.find(candidate => candidate?.id === match.itemId) || null;
  }
  if (!item || !container || (match.type && match.type !== item.type)) return null;
  const section = itemSection(container);
  if (section !== SECTION_CANVAS && section !== SECTION_UNSORTED) return null;
  if (match.section !== section) return null;
  return { item, container, section };
};

export function useSearchNavigation({
  actorKey,
  boardId,
  namespace,
  stableBoardId,
  loadedBoardKey,
  boardKey,
  boardLoaded,
  allItems,
  operationCoordinator,
  centerOnItem,
  gridSize,
  boardRef,
  setTransform,
  setSelectedItemIds,
  setNestedSelection,
  setEditingItemId,
  setIsUnsortedOpen,
  revealColumn,
  navigateToBoard,
  prepareNavigation,
  isNavigationCurrent,
  setIsSearchOpen,
  loadError
}) {
  const currentRef = useRef(null);
  const requestIdRef = useRef(0);
  const pendingRef = useRef(null);
  const focusFrameRef = useRef(null);
  const [searchContext, setSearchContext] = useState(null);
  const [navigationMessage, setNavigationMessage] = useState('');
  const [locationRevision, setLocationRevision] = useState(0);

  useEffect(() => {
    const updateLocation = () => setLocationRevision(revision => revision + 1);
    const cancelPendingOnPopState = () => {
      if (!pendingRef.current) return;
      pendingRef.current = null;
      requestIdRef.current += 1;
      if (focusFrameRef.current != null) cancelAnimationFrame(focusFrameRef.current);
      focusFrameRef.current = null;
      setNavigationMessage('Search navigation was canceled.');
    };
    window.addEventListener('milaboard:navigation-committed', updateLocation);
    window.addEventListener('popstate', cancelPendingOnPopState);
    return () => {
      window.removeEventListener('milaboard:navigation-committed', updateLocation);
      window.removeEventListener('popstate', cancelPendingOnPopState);
    };
  }, []);

  useLayoutEffect(() => {
    currentRef.current = {
      actorKey,
      boardId,
      namespace,
      stableBoardId: stableBoardId || boardId,
      identity: identity(namespace, stableBoardId || boardId),
      boardKey,
      boardLoaded,
      loadedBoardKey,
      isCurrentBoardLoaded: boardLoaded && loadedBoardKey === boardKey,
      loadError,
      allItems
    };
  }, [actorKey, boardId, namespace, stableBoardId, loadedBoardKey, boardKey, boardLoaded, loadError, allItems]);

  const focusResolvedItem = useCallback((target, match, query, token, labelId = null) => {
    const current = currentRef.current;
    const resolved = resolveMatch(current?.allItems, match);
    if (!resolved) {
      setSearchContext(null);
      setNavigationMessage('This search result is no longer available.');
      return false;
    }

    setEditingItemId(null);
    if (resolved.section === SECTION_UNSORTED) {
      setIsUnsortedOpen(true);
      setSelectedItemIds([]);
      setNestedSelection(match.containerId ? { columnId: resolved.container.id, cardId: resolved.item.id } : null);
    } else if (match.containerId) {
      revealColumn?.(resolved.container.id);
      setSelectedItemIds([resolved.container.id]);
      setNestedSelection({ columnId: resolved.container.id, cardId: resolved.item.id });
      centerOnItem(resolved.container, gridSize);
    } else {
      setSelectedItemIds([resolved.item.id]);
      setNestedSelection(null);
      centerOnItem(resolved.item, gridSize);
    }

    const context = {
      actorKey: current.actorKey,
      boardId: target.boardId,
      namespace: target.namespace,
      itemId: match.itemId,
      containerId: match.containerId || null,
      section: resolved.section,
      query,
      ...(isValidLabelId(labelId) ? { labelId } : {})
    };
    setSearchContext(context);
    setNavigationMessage('');
    if (focusFrameRef.current != null) cancelAnimationFrame(focusFrameRef.current);
    focusFrameRef.current = requestAnimationFrame(() => {
      focusFrameRef.current = null;
      const live = currentRef.current;
      if (!live || live.identity !== identity(target.namespace, target.boardId) || requestIdRef.current !== token) return;
      if (resolved.section === SECTION_UNSORTED) {
        const rowId = match.containerId || match.itemId;
        const row = [...document.querySelectorAll('[data-unsorted-item-id]')]
          .find(element => element.getAttribute('data-unsorted-item-id') === rowId);
        if (row instanceof HTMLElement) {
          row.focus({ preventScroll: true });
          row.scrollIntoView({ block: 'nearest' });
        }
      } else if (match.containerId) {
        const card = [...document.querySelectorAll('[data-column-card-id]')]
          .find(element => element.getAttribute('data-column-card-id') === match.itemId);
        const viewport = boardRef.current?.getBoundingClientRect();
        const cardRect = card?.getBoundingClientRect();
        if (card instanceof HTMLElement) {
          card.tabIndex = -1;
          card.focus({ preventScroll: true });
        }
        if (viewport && cardRect) {
          const dx = viewport.left + viewport.width / 2 - (cardRect.left + cardRect.width / 2);
          const dy = viewport.top + viewport.height / 2 - (cardRect.top + cardRect.height / 2);
          setTransform(currentTransform => ({ ...currentTransform, x: currentTransform.x + dx, y: currentTransform.y + dy }));
        }
      }
    });
    return true;
  }, [boardRef, centerOnItem, gridSize, revealColumn, setEditingItemId, setIsUnsortedOpen, setNestedSelection, setSelectedItemIds, setTransform]);

  const finishPending = useCallback(() => {
    const pending = pendingRef.current;
    const current = currentRef.current;
    if (!pending || !current || current.identity !== identity(pending.target.namespace, pending.target.boardId)
        || !current.isCurrentBoardLoaded) return false;
    if (pending.expectedUrl && `${window.location.pathname}${window.location.search}${window.location.hash}` !== pending.expectedUrl) {
      pendingRef.current = null;
      requestIdRef.current += 1;
      setNavigationMessage('Search navigation was canceled because the route changed.');
      return false;
    }
    pendingRef.current = null;
    if (pending.match) focusResolvedItem(pending.target, pending.match, pending.query, pending.token, pending.labelId);
    else {
      setSearchContext(pending.query
        ? { actorKey: current.actorKey, boardId: current.stableBoardId, namespace: current.namespace, itemId: null, containerId: null, section: null, query: pending.query, ...(isValidLabelId(pending.labelId) ? { labelId: pending.labelId } : {}) }
        : null);
      setIsSearchOpen(Boolean(pending.query));
      setNavigationMessage('');
    }
    return true;
  }, [focusResolvedItem, setIsSearchOpen]);

  useEffect(() => {
    const pending = pendingRef.current;
    const current = currentRef.current;
    if (!pending || !current) return;
    if (current.actorKey !== pending.actorKey) {
      pendingRef.current = null;
      requestIdRef.current += 1;
      setNavigationMessage('Search was canceled because the account changed.');
      return;
    }
    if (current.identity === identity(pending.target.namespace, pending.target.boardId)) {
      if (loadError) {
        const pendingToken = pending.token;
        queueMicrotask(() => {
          const latest = currentRef.current;
          if (pendingRef.current?.token !== pendingToken || !latest
              || latest.identity !== identity(pending.target.namespace, pending.target.boardId)
              || latest.isCurrentBoardLoaded || !latest.loadError) return;
          pendingRef.current = null;
          requestIdRef.current += 1;
          setNavigationMessage('This search result board is not available.');
        });
        return;
      }
      if (current.isCurrentBoardLoaded) finishPending();
      return;
    }
    if (current.identity !== pending.sourceIdentity) {
      pendingRef.current = null;
      requestIdRef.current += 1;
      setNavigationMessage('Search was canceled because the board changed.');
    } else if (pending.expectedUrl && `${window.location.pathname}${window.location.search}${window.location.hash}` !== pending.expectedUrl) {
      pendingRef.current = null;
      requestIdRef.current += 1;
      setNavigationMessage('Search navigation was canceled because the route changed.');
    }
  }, [actorKey, boardLoaded, boardId, namespace, stableBoardId, allItems, finishPending, loadError, locationRevision]);

  useEffect(() => () => {
    requestIdRef.current += 1;
    if (focusFrameRef.current != null) cancelAnimationFrame(focusFrameRef.current);
  }, []);

  const restoredLocationRef = useRef('');
  useEffect(() => {
    const current = currentRef.current;
    if (!current?.isCurrentBoardLoaded || pendingRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const query = params.get('filter_query');
    const labelId = params.get('filter_label');
    if (labelId && !isValidLabelId(labelId)) {
      const invalidLocation = `${window.location.pathname}${window.location.search}`;
      queueMicrotask(() => {
        if (`${window.location.pathname}${window.location.search}` !== invalidLocation) return;
        setSearchContext(null);
        setNavigationMessage('This label search filter is invalid.');
      });
      return;
    }
    if (query == null) {
      restoredLocationRef.current = '';
      if (searchContext) queueMicrotask(() => setSearchContext(null));
      return;
    }
    const locationKey = `${current.identity}\u0000${window.location.pathname}\u0000${window.location.search}`;
    if (restoredLocationRef.current === locationKey) return;
    restoredLocationRef.current = locationKey;
    const normalized = normalizeSearchQuery(query);
    if (normalized.error || !normalized.normalized) {
      const invalidMessage = normalized.error || 'This search filter is empty.';
      queueMicrotask(() => setNavigationMessage(invalidMessage));
      return;
    }
    const itemId = params.get('filter_id');
    if (!itemId) {
      setSearchContext({ actorKey: current.actorKey, boardId: current.stableBoardId, namespace: current.namespace, itemId: null, containerId: null, section: null, query: normalized.normalized, ...(labelId ? { labelId } : {}) });
      return;
    }
    const match = {
      itemId,
      containerId: params.get('filter_container') || null,
      section: params.get('filter_section')
    };
    const resolved = resolveMatch(current.allItems, match);
    if (!resolved) {
      setSearchContext(null);
      setNavigationMessage('This saved search result is no longer available.');
      return;
    }
    focusResolvedItem({ boardId: current.stableBoardId, namespace: current.namespace }, match, normalized.normalized, ++requestIdRef.current, labelId);
  }, [allItems, boardLoaded, boardId, namespace, stableBoardId, loadedBoardKey, focusResolvedItem, setIsSearchOpen, locationRevision, searchContext]);

  const chooseSearchResult = useCallback(async (boardResult, match, query = '', requestedLabelId = null) => {
    const labelId = requestedLabelId == null ? null : isValidLabelId(requestedLabelId) ? requestedLabelId : null;
    if (requestedLabelId != null && !labelId) {
      setNavigationMessage('This search result has an invalid label filter.');
      return;
    }
    const target = {
      boardId: boardResult?.boardId,
      namespace: boardResult?.namespace,
      title: boardResult?.title
    };
    const isTitleOnlyMatch = match?.itemId === null && match?.containerId === null
      && (match?.section === null || match?.section === SECTION_CANVAS) && match?.type === 'board';
    const focusMatch = isTitleOnlyMatch ? null : match;
    if (typeof target.boardId !== 'string' || !target.boardId || !['owner', 'shared'].includes(target.namespace)
        || (match && !isTitleOnlyMatch && (typeof match.itemId !== 'string'
          || ![SECTION_CANVAS, SECTION_UNSORTED].includes(match.section)))) {
      setNavigationMessage('This search result is invalid.');
      return;
    }
    const token = ++requestIdRef.current;
    pendingRef.current = null;
    if (focusFrameRef.current != null) cancelAnimationFrame(focusFrameRef.current);
    const current = currentRef.current;
    if (!current || !current.actorKey) return;
    const navigationTicket = prepareNavigation ? await prepareNavigation() : true;
    if (!navigationTicket || (isNavigationCurrent && !isNavigationCurrent(navigationTicket))) return;
    const afterFinish = currentRef.current;
    if (requestIdRef.current !== token || !afterFinish || afterFinish.actorKey !== current.actorKey
        || afterFinish.identity !== current.identity) return;
    const targetIdentity = identity(target.namespace, target.boardId);
    if (current.identity === targetIdentity) {
      const expectedUrl = navigateToBoard(target, { query, match: focusMatch, labelId, sameBoard: true });
      if (!focusMatch) {
        if (current.isCurrentBoardLoaded) {
          if (query) setSearchContext({ actorKey: current.actorKey, boardId: current.stableBoardId, namespace: current.namespace, itemId: null, containerId: null, section: null, query, ...(labelId ? { labelId } : {}) });
          else setSearchContext(null);
          setIsSearchOpen(Boolean(query));
        } else pendingRef.current = { token, target, match: null, query, labelId, actorKey: current.actorKey, sourceIdentity: current.identity, expectedUrl };
      } else if (current.isCurrentBoardLoaded) focusResolvedItem(target, focusMatch, query, token, labelId);
      else pendingRef.current = { token, target, match: focusMatch, query, labelId, actorKey: current.actorKey, sourceIdentity: current.identity, expectedUrl };
      return;
    }

    const sourceIdentity = current.identity;
    const sourceActorKey = current.actorKey;
    setNavigationMessage('Saving this board before opening the result…');
    try {
      await operationCoordinator.flush();
    } catch (error) {
      if (requestIdRef.current === token) setNavigationMessage(error?.message || 'This board could not be saved. Your changes are kept.');
      return;
    }
    if (isNavigationCurrent && !isNavigationCurrent(navigationTicket)) return;
    const latest = currentRef.current;
    if (requestIdRef.current !== token || !latest || latest.actorKey !== sourceActorKey || latest.identity !== sourceIdentity) return;
    if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
      setNavigationMessage(operationCoordinator.error || 'This board could not be saved. Your changes are kept.');
      return;
    }
    const afterFinishState = currentRef.current;
    if (requestIdRef.current !== token || !afterFinishState || afterFinishState.actorKey !== sourceActorKey
        || afterFinishState.identity !== sourceIdentity) return;
    pendingRef.current = { token, target, match: focusMatch, query, labelId, actorKey: sourceActorKey, sourceIdentity };
    setNavigationMessage(`Opening ${target.title || 'board'}…`);
    pendingRef.current.expectedUrl = navigateToBoard(target, { query, match: focusMatch, labelId, sameBoard: false }) || '';
  }, [focusResolvedItem, isNavigationCurrent, navigateToBoard, operationCoordinator, prepareNavigation, setIsSearchOpen]);

  const clearSearchContext = useCallback(() => {
    pendingRef.current = null;
    requestIdRef.current += 1;
    setSearchContext(null);
  }, []);

  const visibleSearchContext = searchContext
    && searchContext.actorKey === actorKey
    && identity(namespace, stableBoardId || boardId) === identity(searchContext.namespace, searchContext.boardId)
    ? searchContext
    : null;
  return { chooseSearchResult, searchContext: visibleSearchContext, navigationMessage, clearSearchContext };
}
