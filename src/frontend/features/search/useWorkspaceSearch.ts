import { getBoardTitle } from '../../../shared/domain/containerContent';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { getSearchSnippet, normalizeSearchQuery, normalizeSearchText } from '../../../shared/domain/search';
import { isValidLabelId } from '../../../shared/domain/linkLabels';
import { searchMatchesPath, searchPath } from '../../../shared/api/routes';

const PAGE_SIZE = 20;
const MATCH_PAGE_SIZE = 20;

function resultKey(actorKey: any, query: any, sort: any, currentBoardId: any, labelId: any) {
  return `${actorKey || ''}\u0000${query}\u0000${sort}\u0000${currentBoardId || ''}\u0000${labelId || ''}`;
}

function boardResultKey(group: any) {
  return `${group.namespace}:${group.boardId}`;
}

function mergeMatches(current: any, next: any) {
  const merged = [...current];
  const seen = new Set<any>(merged.map(match => `${match.itemId}:${match.containerId || ''}`));
  for (const match of next) {
    const key = `${match.itemId}:${match.containerId || ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(match);
    }
  }
  return merged;
}

function mergeGroups(current: any, next: any) {
  const merged = [...current];
  const positions = new Map<any, any>(merged.map((group, index) => [`${group.namespace}:${group.boardId}`, index]));
  for (const group of next) {
    const key = `${group.namespace}:${group.boardId}`;
    const index = positions.get(key);
    if (index === undefined) {
      positions.set(key, merged.length);
      merged.push(group);
      continue;
    }
    const previous = merged[index];
    const matches = [...(previous.matches || [])];
    const seen = new Set<any>(matches.map(match => `${match.itemId}:${match.containerId || ''}`));
    for (const match of group.matches || []) {
      const matchKey = `${match.itemId}:${match.containerId || ''}`;
      if (!seen.has(matchKey)) matches.push(match);
    }
    merged[index] = { ...previous, ...group, matches, matchCount: Math.max(previous.matchCount || 0, group.matchCount || 0) };
  }
  return merged;
}

function makeOptimisticGroup(optimisticBoard: any, actorKey: any, query: any, titleEligible: any, labelId: any) {
  if (!optimisticBoard || optimisticBoard.actorKey !== actorKey || !Array.isArray(optimisticBoard.documents)) return null;
  const parsedQuery = normalizeSearchQuery(query);
  const itemMatches = parsedQuery.error ? [] : optimisticBoard.documents.filter((document: any) => {
    if (labelId) return Array.isArray(document.labelIds) && document.labelIds.includes(labelId);
    return parsedQuery.terms.length > 0
      && parsedQuery.terms.every(term => normalizeSearchText(document.text).includes(term));
  });
  const title = getBoardTitle(optimisticBoard.title);
  const titleMatches = !labelId && titleEligible && parsedQuery.terms.length > 0
    && parsedQuery.terms.every(term => normalizeSearchText(title).includes(term));
  const titleMatch = titleMatches ? [{
    itemId: null as any,
    containerId: null as any,
    section: null as any,
    type: 'board',
    label: title,
    snippet: getSearchSnippet(title, parsedQuery.terms)
  }] : [];
  const allMatches = [...titleMatch, ...itemMatches.map((document: any) => ({
    itemId: document.itemId,
    containerId: document.containerId || null,
    section: document.section,
    type: document.type,
    label: document.label,
    snippet: getSearchSnippet(document.text, parsedQuery.terms)
  }))];
  const preview = allMatches.slice(0, 5);
  return {
    boardId: optimisticBoard.boardId,
    namespace: optimisticBoard.namespace,
    title: optimisticBoard.title,
    pathLabel: optimisticBoard.pathLabel,
    icon: optimisticBoard.icon,
    color: optimisticBoard.color,
    boardCount: optimisticBoard.boardCount,
    cardCount: optimisticBoard.cardCount,
    fileCount: optimisticBoard.fileCount,
    lastViewedAt: optimisticBoard.lastViewedAt,
    updatedAt: optimisticBoard.updatedAt,
    matches: preview,
    matchCount: allMatches.length,
    truncated: allMatches.length > preview.length,
    localOverlay: true,
    localMatches: allMatches
  };
}

function overlayCurrentBoard(groups: any, optimisticGroup: any, query: any, labelId: any) {
  if (!optimisticGroup) return groups;
  const identity = `${optimisticGroup.namespace}:${optimisticGroup.boardId}`;
  const index = groups.findIndex((group: any) => `${group.namespace}:${group.boardId}` === identity);
  if (!query.trim() && !labelId) {
    if (index < 0) return groups;
    return groups.map((group: any, groupIndex: any) => groupIndex === index ? {
      ...optimisticGroup,
      pathLabel: optimisticGroup.pathLabel || groups[index].pathLabel,
      lastViewedAt: group.lastViewedAt ?? optimisticGroup.lastViewedAt,
      updatedAt: group.updatedAt ?? optimisticGroup.updatedAt
    } : group);
  }
  if (optimisticGroup.matchCount === 0) return index < 0 ? groups : groups.filter((_: any, groupIndex: any) => groupIndex !== index);
  if (index < 0) return [optimisticGroup, ...groups];
  return groups.map((group: any, groupIndex: any) => groupIndex === index ? {
    ...optimisticGroup,
    pathLabel: optimisticGroup.pathLabel || group.pathLabel,
    lastViewedAt: group.lastViewedAt ?? optimisticGroup.lastViewedAt,
    updatedAt: group.updatedAt ?? optimisticGroup.updatedAt
  } : group);
}

function getOverlayTotals(groups: any, optimisticGroup: any, query: any, totalMatches: any, totalBoards: any, currentBoardEligible: any, currentBoardMatchCount: any, labelId: any) {
  if (!optimisticGroup || (!query.trim() && !labelId)) return { totalMatches, totalBoards };
  const previous = groups.find((group: any) => group.namespace === optimisticGroup.namespace && group.boardId === optimisticGroup.boardId);
  const previousCount = currentBoardEligible === true ? currentBoardMatchCount || 0 : (previous?.matchCount || 0);
  const nextCount = optimisticGroup.matchCount || 0;
  const hadBoard = currentBoardEligible === true ? previousCount > 0 : Boolean(previous);
  const boardDelta = hadBoard ? (nextCount > 0 ? 0 : -1) : (nextCount > 0 ? 1 : 0);
  return {
    totalMatches: Math.max(0, totalMatches - previousCount + nextCount),
    totalBoards: Math.max(0, (totalBoards ?? groups.length) + boardDelta)
  };
}

const hasLocalMatchOverlay = (group: any) => group.localOverlay && Array.isArray(group.localMatches);

function matchPageQuery(query: string, group: any, existing: any, sharedWith: string | null, labelId: string | null) {
  const params = new URLSearchParams({ q: query, boardId: group.boardId, limit: String(MATCH_PAGE_SIZE) });
  if (sharedWith) params.set('sharedWith', sharedWith);
  if (labelId) params.set('labelId', labelId);
  const cursor = existing && Object.hasOwn(existing, 'nextCursor') ? existing.nextCursor : group.matchesNextCursor;
  if (cursor) params.set('cursor', cursor);
  return params;
}

const matchLoadBlocked = (existing: any, group: any) => Boolean(existing?.loading
  || (existing?.hasMore === false && !group.localOverlay));
const localOverlayMatchState = (key: any, group: any, existing: any) => {
  const shownCount = existing?.localShownCount ?? group.matches?.length ?? 0;
  return {
    key,
    loading: false,
    error: '',
    localShownCount: Math.min(group.localMatches.length, shownCount + MATCH_PAGE_SIZE)
  };
};
const loadingMatchState = (key: any, group: any, existing: any) => ({
  key,
  loading: true,
  error: '',
  matches: existing?.matches || group.matches || [],
  totalMatches: existing?.totalMatches ?? group.matchCount ?? 0,
  hasMore: existing?.hasMore ?? (group.matchesHasMore ?? group.truncated === true),
  nextCursor: existing && Object.hasOwn(existing, 'nextCursor') ? existing.nextCursor : (group.matchesNextCursor || null)
});

const safeInteger = (value: any, fallback: any) => Number.isSafeInteger(value) ? value : fallback;
const booleanOr = (value: any, fallback: any) => typeof value === 'boolean' ? value : fallback;
const arrayOrEmpty = (value: any) => Array.isArray(value) ? value : [];
const cursorFrom = (data: any) => typeof data?.nextCursor === 'string' ? data.nextCursor : null;

function searchPageParams(query: string, sort: any, currentBoardId: any, sharedWith: any, labelId: any, cursor?: string) {
  const params = new URLSearchParams({ q: query, sort, limit: String(PAGE_SIZE), ...(cursor ? { cursor } : {}) });
  if (currentBoardId) params.set('currentBoardId', currentBoardId);
  if (sharedWith) params.set('sharedWith', sharedWith);
  if (labelId) params.set('labelId', labelId);
  return params;
}

const emptySearchState = (key: any, loading: boolean, error: any) => ({
  key, loading, loadingMore: false, error, groups: [], totalMatches: 0, totalBoards: 0, hasMore: false, nextCursor: null
});

const firstPageState = (key: any, data: any) => ({
  key,
  loading: false,
  loadingMore: false,
  error: '',
  groups: arrayOrEmpty(data?.boards),
  totalMatches: safeInteger(data?.totalMatches, 0),
  totalBoards: safeInteger(data?.totalBoards, null),
  currentBoardEligible: data?.currentBoardEligible === true,
  currentBoardTitleEligible: data?.currentBoardTitleEligible === true,
  currentBoardMatchCount: safeInteger(data?.currentBoardMatchCount, 0),
  hasMore: data?.hasMore === true,
  nextCursor: cursorFrom(data)
});

const nextPageState = (value: any, data: any) => ({
  ...value,
  loadingMore: false,
  groups: mergeGroups(value.groups, arrayOrEmpty(data?.boards)),
  totalMatches: safeInteger(data?.totalMatches, value.totalMatches),
  totalBoards: safeInteger(data?.totalBoards, value.totalBoards),
  currentBoardEligible: booleanOr(data?.currentBoardEligible, value.currentBoardEligible),
  currentBoardTitleEligible: booleanOr(data?.currentBoardTitleEligible, value.currentBoardTitleEligible),
  currentBoardMatchCount: safeInteger(data?.currentBoardMatchCount, value.currentBoardMatchCount),
  hasMore: data?.hasMore === true,
  nextCursor: cursorFrom(data)
});

const isLabelUnavailableError = (labelId: any, error: any) => Boolean(labelId) && [403, 404].includes(error?.status);

const labelUnavailableState = (value: any, error: any) => ({
  ...value, error: error?.message || 'This label is no longer available.', groups: [], totalMatches: 0,
  totalBoards: 0, currentBoardEligible: false, currentBoardTitleEligible: false, hasMore: false, nextCursor: null
});

const loadMoreErrorState = (value: any, error: any, labelId: any) => isLabelUnavailableError(labelId, error)
  ? { ...labelUnavailableState(value, error), loadingMore: false }
  : { ...value, loadingMore: false, error: error?.message || 'Could not load more results.' };

const nextMatchPageState = (key: any, previous: any, data: any) => ({
  key,
  loading: false,
  error: '',
  matches: mergeMatches(previous.matches, arrayOrEmpty(data?.matches)),
  totalMatches: safeInteger(data?.totalMatches, previous.totalMatches),
  hasMore: data?.hasMore === true,
  nextCursor: cursorFrom(data)
});

const matchErrorState = (previous: any, error: any) => error?.status === 409
  ? { ...previous, loading: false, error: 'The board changed. Load matches again to refresh.', matches: [], hasMore: true, nextCursor: null }
  : { ...previous, loading: false, error: error?.message || 'Could not load more matches.' };

const canLoadMatches = (group: any, normalizedQuery: any, trimmedQuery: any, labelId: any) =>
  Boolean(group?.boardId) && !normalizedQuery.error && Boolean(trimmedQuery || labelId);

const keyedMatchState = (matchStates: any, boardKey: any, key: any) => {
  const state = matchStates[boardKey];
  return state?.key === key ? state : null;
};

export function useWorkspaceSearch({ actorKey, query, sort, sharedWith, optimisticBoard, labelId: requestedLabelId = null }: any) {
  const trimmedQuery = query.trim();
  const labelId = isValidLabelId(requestedLabelId) ? requestedLabelId : null;
  const normalizedQuery = useMemo(() => normalizeSearchQuery(trimmedQuery), [trimmedQuery]);
  const currentBoardId = optimisticBoard?.boardId || '';
  const key = `${resultKey(actorKey, trimmedQuery, sort, currentBoardId, labelId)}\u0000${sharedWith || ''}`;
  const [searchState, setSearchState] = useState<any>(null);
  const [matchStates, setMatchStates] = useState<Record<string, any>>({});
  const [accessRevision, setAccessRevision] = useState(0);
  const generationRef = useRef(0);
  const searchControllerRef = useRef<any>(null);
  const loadMoreControllerRef = useRef<any>(null);
  const matchControllersRef = useRef(new Map<any, any>());
  const visibleState: any = searchState?.key === key
    ? searchState
    : { key, loading: true, loadingMore: false, error: '', groups: [], totalMatches: 0, totalBoards: 0, hasMore: false, nextCursor: null };

  useEffect(() => {
    const handleAccessChange = (event: any) => {
      if (event?.detail?.actorKey !== actorKey) return;
      generationRef.current += 1;
      searchControllerRef.current?.abort();
      loadMoreControllerRef.current?.abort();
      for (const controller of matchControllersRef.current.values()) controller.abort();
      matchControllersRef.current.clear();
      setMatchStates({});
      setSearchState({ key, loading: true, loadingMore: false, error: '', groups: [], totalMatches: 0,
        totalBoards: 0, currentBoardEligible: false, currentBoardTitleEligible: false,
        currentBoardMatchCount: 0, hasMore: false, nextCursor: null });
      setAccessRevision(revision => revision + 1);
    };
    window.addEventListener('milaboard:search-access-changed', handleAccessChange);
    return () => window.removeEventListener('milaboard:search-access-changed', handleAccessChange);
  }, [actorKey, key]);

  useEffect(() => {
    const generation = ++generationRef.current;
    const controller = new AbortController();
    searchControllerRef.current = controller;
    const matchControllers = matchControllersRef.current;
    loadMoreControllerRef.current?.abort();
    const timer = window.setTimeout(async () => {
      if (normalizedQuery.error) {
        setSearchState(emptySearchState(key, false, normalizedQuery.error));
        return;
      }
      setSearchState(emptySearchState(key, true, ''));
      const params = searchPageParams(normalizedQuery.normalized, sort, currentBoardId, sharedWith, labelId);
      try {
        const data = await api.get(`${searchPath}?${params}`, { signal: controller.signal });
        if (generation !== generationRef.current || controller.signal.aborted) return;
        setSearchState(firstPageState(key, data));
      } catch (error: any) {
        if (generation !== generationRef.current || controller.signal.aborted) return;
        setSearchState(emptySearchState(key, false, error?.message || 'Search failed. Try again.'));
      }
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      if (searchControllerRef.current === controller) searchControllerRef.current = null;
      loadMoreControllerRef.current?.abort();
      for (const request of matchControllers.values()) request.abort();
      matchControllers.clear();
    };
  }, [accessRevision, actorKey, currentBoardId, key, labelId, normalizedQuery, sharedWith, sort]);

  const loadMore = useCallback(async () => {
    const current: any = searchState;
    if (!current || current.key !== key || !current.nextCursor || current.loadingMore) return;
    const generation = generationRef.current;
    const controller = new AbortController();
    loadMoreControllerRef.current?.abort();
    loadMoreControllerRef.current = controller;
    setSearchState((value: any) => value?.key === key ? { ...value, loadingMore: true, error: '' } : value);
    const params = searchPageParams(normalizedQuery.normalized, sort, currentBoardId, sharedWith, labelId, current.nextCursor);
    try {
      const data = await api.get(`${searchPath}?${params}`, { signal: controller.signal });
      if (generation !== generationRef.current || controller.signal.aborted) return;
      setSearchState((value: any) => value?.key === key ? nextPageState(value, data) : value);
    } catch (error: any) {
      if (generation !== generationRef.current || controller.signal.aborted) return;
      setSearchState((value: any) => value?.key === key ? loadMoreErrorState(value, error, labelId) : value);
    }
  }, [currentBoardId, key, labelId, normalizedQuery, searchState, sharedWith, sort]);

  const loadMoreMatches = useCallback(async (group: any) => {
    if (!canLoadMatches(group, normalizedQuery, trimmedQuery, labelId)) return;
    const boardKey = boardResultKey(group);
    const existing = keyedMatchState(matchStates, boardKey, key);
    if (matchLoadBlocked(existing, group)) return;
    if (hasLocalMatchOverlay(group)) {
      setMatchStates(previous => ({ ...previous, [boardKey]: localOverlayMatchState(key, group, existing) }));
      return;
    }
    const controller = new AbortController();
    const requestGeneration = generationRef.current;
    matchControllersRef.current.get(boardKey)?.abort();
    matchControllersRef.current.set(boardKey, controller);
    setMatchStates(previous => ({ ...previous, [boardKey]: loadingMatchState(key, group, existing) }));
    const params = matchPageQuery(normalizedQuery.normalized, group, existing, sharedWith, labelId);
    try {
      const data = await api.get(`${searchMatchesPath}?${params}`, { signal: controller.signal });
      if (controller.signal.aborted || generationRef.current !== requestGeneration) return;
      setMatchStates(previous => previous[boardKey]?.key === key ? {
        ...previous,
        [boardKey]: nextMatchPageState(key, previous[boardKey], data)
      } : previous);
    } catch (error: any) {
      if (controller.signal.aborted || generationRef.current !== requestGeneration) return;
      if (isLabelUnavailableError(labelId, error)) {
        setSearchState((value: any) => value?.key === key ? labelUnavailableState(value, error) : value);
      }
      setMatchStates(previous => previous[boardKey]?.key === key ? {
        ...previous,
        [boardKey]: matchErrorState(previous[boardKey], error)
      } : previous);
    }
  }, [key, labelId, matchStates, normalizedQuery, sharedWith, trimmedQuery]);

  const getMatchState = useCallback((group: any) => {
    return keyedMatchState(matchStates, boardResultKey(group), key);
  }, [key, matchStates]);

  const optimisticGroup = useMemo(() => makeOptimisticGroup(optimisticBoard, actorKey, trimmedQuery, visibleState.currentBoardTitleEligible, labelId), [optimisticBoard, actorKey, trimmedQuery, visibleState.currentBoardTitleEligible, labelId]);
  const eligibleOptimisticGroup = visibleState.currentBoardEligible === true && !visibleState.error ? optimisticGroup : null;
  const baseGroups = useMemo(() => overlayCurrentBoard(visibleState.groups, eligibleOptimisticGroup, trimmedQuery, labelId), [visibleState.groups, eligibleOptimisticGroup, trimmedQuery, labelId]);
  const groups = useMemo(() => baseGroups.map((group: any) => {
    const matchState = (matchStates as any)[boardResultKey(group)];
    if (group.localOverlay && Array.isArray(group.localMatches)) {
      const requestedCount = matchState?.key === key && Number.isSafeInteger(matchState.localShownCount)
        ? matchState.localShownCount
        : group.matches.length;
      const shownCount = Math.min(requestedCount, group.localMatches.length);
      return { ...group, matches: group.localMatches.slice(0, shownCount), matchCount: group.localMatches.length, truncated: shownCount < group.localMatches.length };
    }
    return matchState?.key === key
      ? { ...group, matches: matchState.matches, matchCount: matchState.totalMatches, truncated: matchState.hasMore }
      : group;
  }), [baseGroups, key, matchStates]);
  const totals = getOverlayTotals(visibleState.groups, eligibleOptimisticGroup, trimmedQuery, visibleState.totalMatches, visibleState.totalBoards, visibleState.currentBoardEligible, visibleState.currentBoardMatchCount, labelId);

  return {
    groups,
    totalMatches: totals.totalMatches,
    totalBoards: totals.totalBoards,
    loading: visibleState.loading,
    loadingMore: visibleState.loadingMore,
    error: normalizedQuery.error || visibleState.error,
    hasMore: visibleState.hasMore,
    loadMore,
    loadMoreMatches,
    getMatchState,
    queryError: normalizedQuery.error
  };
}
