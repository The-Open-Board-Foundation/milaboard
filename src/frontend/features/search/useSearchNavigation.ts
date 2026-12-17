import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../../shared/domain/itemSections';
import { normalizeSearchQuery } from '../../../shared/domain/search';
import { isValidLabelId } from '../../../shared/domain/linkLabels';
import { getItemDimensions } from '../../../shared/domain/itemGeometry';
import { buildArrowEndpointIndex, getArrowBounds } from '../canvas/canvasBounds';
import { replaceWorkspaceHistoryEntry } from '../../lib/workspaceHistory';

const identity = (namespace: any, boardId: any) => `${namespace}:${boardId}`;

const getSearchResultItem = (items: any, itemId: any, containerId: any) => {
  if (!Array.isArray(items) || typeof itemId !== 'string') return null;
  if (containerId == null) {
    const item = items.find(candidate => candidate?.id === itemId);
    return item ? { item, container: item, section: itemSection(item) } : null;
  }
  const container = items.find(candidate => candidate?.id === containerId && candidate?.type === 'column');
  const item = container?.data?.cards?.find((candidate: any) => candidate?.id === itemId) || null;
  return item ? { item, container, section: itemSection(container) } : null;
};

const getSingleSearchResultItemId = (params: any) => {
  if (params.getAll('filter_id').length === 1 && !params.has('filter_ids')) return params.get('filter_id');
  if (params.has('filter_id') || params.getAll('filter_ids').length !== 1) return null;
  const ids = params.get('filter_ids').split(',').filter(Boolean);
  return ids.length === 1 ? ids[0] : null;
};

const isLoadedTodoSearchResult = (items: any, params: any) => {
  if (!params.has('filter_query') || params.has('filter_label')) return false;
  const itemId = getSingleSearchResultItemId(params);
  if (!itemId) return false;
  const resolved = getSearchResultItem(items, itemId, params.get('filter_container'));
  return resolved?.item.type === 'todo'
    && (!params.has('filter_section') || params.get('filter_section') === resolved.section);
};

const resolveMatch = (items: any, match: any) => {
  if (!match || typeof match.itemId !== 'string') return null;
  const resolved = getSearchResultItem(items, match.itemId, match.containerId);
  if (!resolved || (match.type && match.type !== resolved.item.type)) return null;
  if (resolved.section !== SECTION_CANVAS && resolved.section !== SECTION_UNSORTED) return null;
  if (match.section !== resolved.section) return null;
  return resolved;
};

const currentLocationWithHash = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

const buildQueryContext = (current: any, query: any, labelId: any) => ({
  actorKey: current.actorKey,
  boardId: current.stableBoardId,
  namespace: current.namespace,
  itemId: null,
  containerId: null,
  section: null,
  query,
  ...(labelId ? { labelId } : {})
});

const getArrowFocusCenter = (item: any, allItems: any, gridSize: any, revealColumn: any) => {
  const endpoints = new Set<any>([item.data?.startId, item.data?.endId]);
  for (const column of allItems) {
    if (column.type === 'column' && column.data?.cards?.some((card: any) => endpoints.has(card.id))) revealColumn?.(column.id);
  }
  const endpointIndex = buildArrowEndpointIndex(allItems, new Map<any, any>(), getItemDimensions, { isColumnCollapsed: () => false });
  const bounds = getArrowBounds(item, endpointIndex, gridSize, getItemDimensions);
  return bounds ? { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 } : null;
};

const focusCanvasCard = (itemId: string, attribute: 'data-board-item-id' | 'data-column-card-id', boardRef: any) => {
  const board: HTMLElement | null = boardRef.current;
  const card = board?.querySelector<HTMLElement>(`[${attribute}="${CSS.escape(itemId)}"]`);
  if (!card || card.closest('[inert]')) return null;
  if (!card.hasAttribute('tabindex')) card.tabIndex = -1;
  card.focus({ preventScroll: true });
  return card;
};

const centerColumnCard = (card: HTMLElement | null, boardRef: any, setTransform: any) => {
  const viewport = boardRef.current?.getBoundingClientRect();
  const cardRect = card?.getBoundingClientRect();
  if (viewport && cardRect) {
    const dx = viewport.left + viewport.width / 2 - (cardRect.left + cardRect.width / 2);
    const dy = viewport.top + viewport.height / 2 - (cardRect.top + cardRect.height / 2);
    setTransform((currentTransform: any) => ({ ...currentTransform, x: currentTransform.x + dx, y: currentTransform.y + dy }));
  }
};

const SEARCH_FILTER_PARAMS = ['filter_query', 'filter_id', 'filter_ids', 'filter_container',
  'filter_section', 'filter_label', 'filter_context'];

const removeSearchParams = (url: URL, keys: string[]) => {
  for (const key of keys) url.searchParams.delete(key);
};

const commitUrl = (url: URL, onHistoryCommit?: () => void) => {
  replaceWorkspaceHistoryEntry(`${url.pathname}${url.search}${url.hash}`);
  if (onHistoryCommit) onHistoryCommit();
  else window.dispatchEvent(new Event('milaboard:navigation-committed'));
};

const consumeInitialSearchResult = (consumedRef: any, allItems: any, initialSearchResultLocation: any) => {
  if (consumedRef.current || !initialSearchResultLocation) return false;
  consumedRef.current = true;
  const currentLocation = `${window.location.pathname}${window.location.search}`;
  if (currentLocation !== initialSearchResultLocation) return false;
  if (isLoadedTodoSearchResult(allItems, new URLSearchParams(window.location.search))) return false;
  const url = new URL(window.location.href);
  removeSearchParams(url, ['filter_query', 'filter_id', 'filter_ids', 'filter_container', 'filter_section', 'filter_context']);
  commitUrl(url);
  return true;
};

const getRestoredMatch = (allItems: any, params: any, itemId: any) => {
  const currentItem = getSearchResultItem(allItems, itemId, params.get('filter_container'));
  const section = params.get('filter_section')
    || (currentItem?.item.type === 'todo' && !params.has('filter_label') ? currentItem.section : null);
  return { itemId, containerId: params.get('filter_container') || null, section };
};

const normalizeRestoredQuery = (query: any) => {
  const normalized = query == null ? { error: null as any, normalized: '' } : normalizeSearchQuery(query);
  const invalidMessage = query != null && (normalized.error || !normalized.normalized)
    ? normalized.error || 'This search filter is empty.'
    : null;
  return { normalized: normalized.normalized, invalidMessage };
};

const isContextItemFocused = (context: any, selectedItemIds: any, nestedSelection: any) => {
  if (context.section === SECTION_UNSORTED) {
    return document.activeElement?.closest?.('[data-unsorted-item-id]')?.getAttribute('data-unsorted-item-id')
      === (context.containerId || context.itemId);
  }
  if (context.containerId) {
    return selectedItemIds?.includes(context.containerId)
      && nestedSelection?.columnId === context.containerId && nestedSelection?.cardId === context.itemId;
  }
  return selectedItemIds?.length === 1 && selectedItemIds[0] === context.itemId && !nestedSelection;
};

const isFocusCleanupCandidate = (context: any, current: any, actorKey: any, hasPending: boolean) => Boolean(
  context && !context.query?.trim() && context.itemId && current?.isCurrentBoardLoaded
    && !hasPending && context.actorKey === actorKey
    && identity(context.namespace, context.boardId) === current.identity
);

const resolveLabelId = (requestedLabelId: any) => {
  if (requestedLabelId == null) return { labelId: null, invalid: false };
  return isValidLabelId(requestedLabelId) ? { labelId: requestedLabelId, invalid: false } : { labelId: null, invalid: true };
};

const isTitleOnlySearchMatch = (match: any) => match?.itemId === null && match?.containerId === null
  && (match?.section === null || match?.section === SECTION_CANVAS) && match?.type === 'board';

const isValidSearchTarget = (target: any, match: any, isTitleOnlyMatch: boolean) => {
  if (typeof target.boardId !== 'string' || !target.boardId || !['owner', 'shared'].includes(target.namespace)) return false;
  if (!match || isTitleOnlyMatch) return true;
  return typeof match.itemId === 'string' && [SECTION_CANVAS, SECTION_UNSORTED].includes(match.section);
};

const resolveSearchTarget = (boardResult: any, match: any) => {
  const isTitleOnlyMatch = isTitleOnlySearchMatch(match);
  const isBoardCardMatch = match?.type === 'board' && typeof match.itemId === 'string' && match.itemId.length > 0;
  const target = isBoardCardMatch
    ? { boardId: match.itemId, namespace: boardResult?.namespace, title: match.label || 'Board' }
    : { boardId: boardResult?.boardId, namespace: boardResult?.namespace, title: boardResult?.title };
  if (!isValidSearchTarget(target, match, isTitleOnlyMatch)) return null;
  const opensBoard = isTitleOnlyMatch || isBoardCardMatch;
  return { target, focusMatch: opensBoard ? null : match, context: opensBoard ? 'search' : null };
};

const isSameSession = (state: any, token: any, requestId: any, actorKey: any, sessionIdentity: any) =>
  requestId === token && Boolean(state) && state.actorKey === actorKey && state.identity === sessionIdentity;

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
  selectedItemIds,
  nestedSelection,
  setNestedSelection,
  setEditingItemId,
  setIsUnsortedOpen,
  revealColumn,
  navigateToBoard,
  prepareNavigation,
  isNavigationCurrent,
  setIsSearchOpen,
  onHistoryCommit,
  loadError
}: any) {
  const currentRef = useRef<any>(null);
  const requestIdRef = useRef(0);
  const pendingRef = useRef<any>(null);
  const focusFrameRef = useRef<any>(null);
  const [searchContext, setSearchContext] = useState<any>(null);
  const [navigationMessage, setNavigationMessage] = useState('');
  const [locationRevision, setLocationRevision] = useState(0);
  const [initialSearchResultLocation] = useState(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const isOrdinarySearchResult = params.has('filter_query')
      && !params.has('filter_label')
      && (params.has('filter_id') || params.has('filter_ids'));
    return isOrdinarySearchResult ? `${window.location.pathname}${window.location.search}` : null;
  });
  const initialSearchResultConsumedRef = useRef(false);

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

  const focusResolvedItem = useCallback((target: any, match: any, query: any, token: any, labelId: any = null) => {
    const current: any = currentRef.current;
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
      const center = resolved.item.type === 'arrow'
        ? getArrowFocusCenter(resolved.item, current.allItems, gridSize, revealColumn)
        : null;
      centerOnItem(resolved.item, gridSize, center);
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
    setIsSearchOpen(false);
    setNavigationMessage('');
    if (focusFrameRef.current != null) cancelAnimationFrame(focusFrameRef.current);
    const focusUnsortedRow = (rowId: any, attemptsRemaining: any) => {
      const live: any = currentRef.current;
      if (!live || live.identity !== identity(target.namespace, target.boardId) || requestIdRef.current !== token) return;
      const row = [...document.querySelectorAll('[data-unsorted-item-id]')]
        .find(element => element.getAttribute('data-unsorted-item-id') === rowId);
      if (row instanceof HTMLElement) {
        row.focus({ preventScroll: true });
        row.scrollIntoView({ block: 'nearest' });
      } else if (attemptsRemaining > 0) {
        focusFrameRef.current = requestAnimationFrame(() => {
          focusFrameRef.current = null;
          focusUnsortedRow(rowId, attemptsRemaining - 1);
        });
      }
    };
    focusFrameRef.current = requestAnimationFrame(() => {
      focusFrameRef.current = null;
      const live: any = currentRef.current;
      if (!live || live.identity !== identity(target.namespace, target.boardId) || requestIdRef.current !== token) return;
      if (resolved.section === SECTION_UNSORTED) {
        const rowId = match.containerId || match.itemId;
        focusUnsortedRow(rowId, 3);
      } else if (match.containerId) {
        centerColumnCard(focusCanvasCard(match.itemId, 'data-column-card-id', boardRef), boardRef, setTransform);
      } else {
        const card = focusCanvasCard(match.itemId, 'data-board-item-id', boardRef);
        if (!card) boardRef.current?.focus({ preventScroll: true });
      }
    });
    return true;
  }, [boardRef, centerOnItem, gridSize, revealColumn, setEditingItemId, setIsUnsortedOpen, setNestedSelection, setSelectedItemIds, setIsSearchOpen, setTransform]);

  const finishPending = useCallback(() => {
    const pending: any = pendingRef.current;
    const current: any = currentRef.current;
    if (!pending || !current || current.identity !== identity(pending.target.namespace, pending.target.boardId)
        || !current.isCurrentBoardLoaded) return false;
    if (pending.expectedUrl && currentLocationWithHash() !== pending.expectedUrl) {
      pendingRef.current = null;
      requestIdRef.current += 1;
      setNavigationMessage('Search navigation was canceled because the route changed.');
      return false;
    }
    pendingRef.current = null;
    if (pending.match) focusResolvedItem(pending.target, pending.match, pending.query, pending.token, pending.labelId);
    else {
      setSearchContext(pending.query
        ? buildQueryContext(current, pending.query, isValidLabelId(pending.labelId) ? pending.labelId : null)
        : null);
      setIsSearchOpen(Boolean(pending.query));
      setNavigationMessage('');
    }
    return true;
  }, [focusResolvedItem, setIsSearchOpen]);

  useEffect(() => {
    const pending: any = pendingRef.current;
    const current: any = currentRef.current;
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
          const latest: any = currentRef.current;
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
    } else if (pending.expectedUrl && currentLocationWithHash() !== pending.expectedUrl) {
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
    const current: any = currentRef.current;
    if (!current?.isCurrentBoardLoaded || pendingRef.current) return;
    if (consumeInitialSearchResult(initialSearchResultConsumedRef, current.allItems, initialSearchResultLocation)) return;
    const params = new URLSearchParams(window.location.search);
    const query = params.get('filter_query');
    const itemId = getSingleSearchResultItemId(params);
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
    if (query == null && !itemId) {
      restoredLocationRef.current = '';
      if (searchContext) queueMicrotask(() => setSearchContext(null));
      return;
    }
    const locationKey = `${current.identity}\u0000${window.location.pathname}\u0000${window.location.search}`;
    if (restoredLocationRef.current === locationKey) return;
    restoredLocationRef.current = locationKey;
    const normalized = normalizeRestoredQuery(query);
    if (normalized.invalidMessage) {
      const invalidMessage = normalized.invalidMessage;
      queueMicrotask(() => setNavigationMessage(invalidMessage));
      return;
    }
    if (!itemId) {
      setSearchContext(buildQueryContext(current, normalized.normalized, labelId));
      if (params.get('filter_context') === 'search') setIsSearchOpen(true);
      return;
    }
    const match = getRestoredMatch(allItems, params, itemId);
    const resolved = resolveMatch(current.allItems, match);
    if (!resolved) {
      setSearchContext(null);
      setNavigationMessage('This saved search result is no longer available.');
      return;
    }
    focusResolvedItem({ boardId: current.stableBoardId, namespace: current.namespace }, match, normalized.normalized, ++requestIdRef.current, labelId);
  }, [allItems, boardLoaded, boardId, namespace, stableBoardId, loadedBoardKey, focusResolvedItem, initialSearchResultLocation, setIsSearchOpen, locationRevision, searchContext]);

  useEffect(() => {
    const context: any = searchContext;
    const current: any = currentRef.current;
    if (!isFocusCleanupCandidate(context, current, actorKey, Boolean(pendingRef.current))) return;

    const itemIsFocused = isContextItemFocused(context, selectedItemIds, nestedSelection);
    const params = new URLSearchParams(window.location.search);
    if (params.get('filter_id') !== context.itemId) return;
    const clearFocusLocation = () => {
      const live: any = currentRef.current;
      const url = new URL(window.location.href);
      if (!live?.isCurrentBoardLoaded || live.identity !== current.identity
          || url.searchParams.get('filter_id') !== context.itemId) return;
      removeSearchParams(url, ['filter_id', 'filter_container', 'filter_section']);
      if (!url.searchParams.has('filter_query')) url.searchParams.delete('filter_label');
      commitUrl(url);
      setSearchContext(null);
    };
    if (context.section === SECTION_UNSORTED) {
      const frames = new Set<any>();
      const checkFocusedRow = () => {
        const frame = requestAnimationFrame(() => {
          frames.delete(frame);
          if (focusFrameRef.current != null) {
            checkFocusedRow();
            return;
          }
          const focusedRowId = document.activeElement?.closest?.('[data-unsorted-item-id]')
            ?.getAttribute('data-unsorted-item-id');
          if (focusedRowId === (context.containerId || context.itemId)) return;
          clearFocusLocation();
        });
        frames.add(frame);
      };
      if (!itemIsFocused) checkFocusedRow();
      document.addEventListener('focusin', checkFocusedRow);
      document.addEventListener('focusout', checkFocusedRow);
      return () => {
        document.removeEventListener('focusin', checkFocusedRow);
        document.removeEventListener('focusout', checkFocusedRow);
        for (const frame of frames) cancelAnimationFrame(frame);
      };
    }
    if (itemIsFocused) return;
    queueMicrotask(clearFocusLocation);
  }, [actorKey, nestedSelection, searchContext, selectedItemIds]);

  const openOnCurrentBoard = useCallback((current: any, resolvedTarget: any, query: any, labelId: any, token: any) => {
    const { target, focusMatch, context } = resolvedTarget;
    const expectedUrl = navigateToBoard(target, { query, match: focusMatch, labelId, context, sameBoard: true });
    if (current.isCurrentBoardLoaded) {
      if (focusMatch) {
        focusResolvedItem(target, focusMatch, query, token, labelId);
        return;
      }
      setSearchContext(query ? buildQueryContext(current, query, labelId) : null);
      setIsSearchOpen(Boolean(query));
      return;
    }
    pendingRef.current = { token, target, match: focusMatch, query, labelId, actorKey: current.actorKey, sourceIdentity: current.identity, expectedUrl };
  }, [focusResolvedItem, navigateToBoard, setIsSearchOpen]);

  const flushBeforeLeaving = useCallback(async (token: any) => {
    try {
      await operationCoordinator.flush();
    } catch (error: any) {
      if (requestIdRef.current === token) setNavigationMessage(error?.message || 'This board could not be saved. Your changes are kept.');
      return false;
    }
    return true;
  }, [operationCoordinator]);

  const openOnOtherBoard = useCallback(async ({ token, resolvedTarget, query, labelId, sourceActorKey, sourceIdentity, isTicketCurrent, isSourceCurrent }: any) => {
    const { target, focusMatch, context } = resolvedTarget;
    setNavigationMessage('Saving this board before opening the result…');
    if (!await flushBeforeLeaving(token)) return;
    if (!isTicketCurrent() || !isSourceCurrent()) return;
    if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
      setNavigationMessage(operationCoordinator.error || 'This board could not be saved. Your changes are kept.');
      return;
    }
    if (!isSourceCurrent()) return;
    pendingRef.current = { token, target, match: focusMatch, query, labelId, actorKey: sourceActorKey, sourceIdentity };
    setNavigationMessage(`Opening ${target.title || 'board'}…`);
    pendingRef.current.expectedUrl = navigateToBoard(target, { query, match: focusMatch, labelId, context, sameBoard: false }) || '';
  }, [flushBeforeLeaving, navigateToBoard, operationCoordinator]);

  const chooseSearchResult = useCallback(async (boardResult: any, match: any, query = '', requestedLabelId: any = null) => {
    const { labelId, invalid } = resolveLabelId(requestedLabelId);
    if (invalid) {
      setNavigationMessage('This search result has an invalid label filter.');
      return;
    }
    const resolvedTarget = resolveSearchTarget(boardResult, match);
    if (!resolvedTarget) {
      setNavigationMessage('This search result is invalid.');
      return;
    }
    const token = ++requestIdRef.current;
    pendingRef.current = null;
    if (focusFrameRef.current != null) cancelAnimationFrame(focusFrameRef.current);
    const current: any = currentRef.current;
    if (!current || !current.actorKey) return;
    const navigationTicket = prepareNavigation ? await prepareNavigation() : true;
    const isTicketCurrent = () => !isNavigationCurrent || isNavigationCurrent(navigationTicket);
    if (!navigationTicket || !isTicketCurrent()) return;
    const sourceIdentity = current.identity;
    const sourceActorKey = current.actorKey;
    const isSourceCurrent = () => isSameSession(currentRef.current, token, requestIdRef.current, sourceActorKey, sourceIdentity);
    if (!isSourceCurrent()) return;
    if (sourceIdentity === identity(resolvedTarget.target.namespace, resolvedTarget.target.boardId)) {
      openOnCurrentBoard(current, resolvedTarget, query, labelId, token);
      return;
    }

    await openOnOtherBoard({ token, resolvedTarget, query, labelId, sourceActorKey, sourceIdentity, isTicketCurrent, isSourceCurrent });
  }, [isNavigationCurrent, openOnCurrentBoard, openOnOtherBoard, prepareNavigation]);

  const clearSearchContext = useCallback(() => {
    pendingRef.current = null;
    requestIdRef.current += 1;
    const url = new URL(window.location.href);
    removeSearchParams(url, SEARCH_FILTER_PARAMS);
    if (url.href !== window.location.href) commitUrl(url, onHistoryCommit);
    setSearchContext(null);
  }, [onHistoryCommit]);

  const applyLiveSearchQuery = useCallback((input: string, expectedUrl: string) => {
    const current = currentRef.current;
    if (!current?.actorKey || !current.isCurrentBoardLoaded || current.loadError
        || pendingRef.current || currentLocationWithHash() !== expectedUrl) return;
    const query = input.trim();
    if (query && normalizeSearchQuery(query).error) return;

    const url = new URL(window.location.href);
    removeSearchParams(url, SEARCH_FILTER_PARAMS);
    if (query) url.searchParams.set('filter_query', query);
    if (url.href === window.location.href) return;

    // Live filtering changes only the URL and highlight context.
    requestIdRef.current += 1;
    restoredLocationRef.current = query ? `${current.identity}\u0000${url.pathname}\u0000${url.search}` : '';
    setSearchContext(query ? buildQueryContext(current, query, null) : null);
    setNavigationMessage('');
    commitUrl(url, onHistoryCommit);
  }, [onHistoryCommit]);

  const visibleSearchContext = searchContext
    && searchContext.actorKey === actorKey
    && identity(namespace, stableBoardId || boardId) === identity(searchContext.namespace, searchContext.boardId)
    ? searchContext
    : null;
  return { chooseSearchResult, searchContext: visibleSearchContext, navigationMessage, clearSearchContext, applyLiveSearchQuery };
}
