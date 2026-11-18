import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { getSearchSnippet, normalizeSearchQuery, normalizeSearchText } from '../../../shared/domain/search.js';
import { isValidLabelId } from '../../../shared/domain/linkLabels.js';

const PAGE_SIZE = 20;
const MATCH_PAGE_SIZE = 20;

function resultKey(actorKey, query, sort, currentBoardId, labelId) {
  return `${actorKey || ''}\u0000${query}\u0000${sort}\u0000${currentBoardId || ''}\u0000${labelId || ''}`;
}

function boardResultKey(group) {
  return `${group.namespace}:${group.boardId}`;
}

function mergeMatches(current, next) {
  const merged = [...current];
  const seen = new Set(merged.map(match => `${match.itemId}:${match.containerId || ''}`));
  for (const match of next) {
    const key = `${match.itemId}:${match.containerId || ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(match);
    }
  }
  return merged;
}

function mergeGroups(current, next) {
  const merged = [...current];
  const positions = new Map(merged.map((group, index) => [`${group.namespace}:${group.boardId}`, index]));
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
    const seen = new Set(matches.map(match => `${match.itemId}:${match.containerId || ''}`));
    for (const match of group.matches || []) {
      const matchKey = `${match.itemId}:${match.containerId || ''}`;
      if (!seen.has(matchKey)) matches.push(match);
    }
    merged[index] = { ...previous, ...group, matches, matchCount: Math.max(previous.matchCount || 0, group.matchCount || 0) };
  }
  return merged;
}

function makeOptimisticGroup(optimisticBoard, actorKey, query, titleEligible, labelId) {
  if (!optimisticBoard || optimisticBoard.actorKey !== actorKey || !Array.isArray(optimisticBoard.documents)) return null;
  const parsedQuery = normalizeSearchQuery(query);
  const itemMatches = parsedQuery.error ? [] : optimisticBoard.documents.filter(document => {
    if (labelId) return Array.isArray(document.labelIds) && document.labelIds.includes(labelId);
    return parsedQuery.terms.length > 0
      && parsedQuery.terms.every(term => normalizeSearchText(document.text).includes(term));
  });
  const title = typeof optimisticBoard.title === 'string' ? optimisticBoard.title : '';
  const titleMatches = !labelId && titleEligible && parsedQuery.terms.length > 0
    && parsedQuery.terms.every(term => normalizeSearchText(title).includes(term));
  const titleMatch = titleMatches ? [{
    itemId: null,
    containerId: null,
    section: null,
    type: 'board',
    label: title,
    snippet: getSearchSnippet(title, parsedQuery.terms)
  }] : [];
  const allMatches = [...titleMatch, ...itemMatches.map(document => ({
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

function overlayCurrentBoard(groups, optimisticGroup, query, labelId) {
  if (!optimisticGroup) return groups;
  const identity = `${optimisticGroup.namespace}:${optimisticGroup.boardId}`;
  const index = groups.findIndex(group => `${group.namespace}:${group.boardId}` === identity);
  if (!query.trim() && !labelId) {
    if (index < 0) return groups;
    return groups.map((group, groupIndex) => groupIndex === index ? {
      ...optimisticGroup,
      pathLabel: optimisticGroup.pathLabel || groups[index].pathLabel,
      lastViewedAt: group.lastViewedAt ?? optimisticGroup.lastViewedAt,
      updatedAt: group.updatedAt ?? optimisticGroup.updatedAt
    } : group);
  }
  if (optimisticGroup.matchCount === 0) return index < 0 ? groups : groups.filter((_, groupIndex) => groupIndex !== index);
  if (index < 0) return [optimisticGroup, ...groups];
  return groups.map((group, groupIndex) => groupIndex === index ? {
    ...optimisticGroup,
    pathLabel: optimisticGroup.pathLabel || group.pathLabel,
    lastViewedAt: group.lastViewedAt ?? optimisticGroup.lastViewedAt,
    updatedAt: group.updatedAt ?? optimisticGroup.updatedAt
  } : group);
}

function getOverlayTotals(groups, optimisticGroup, query, totalMatches, totalBoards, currentBoardEligible, currentBoardMatchCount, labelId) {
  if (!optimisticGroup || (!query.trim() && !labelId)) return { totalMatches, totalBoards };
  const previous = groups.find(group => group.namespace === optimisticGroup.namespace && group.boardId === optimisticGroup.boardId);
  const previousCount = currentBoardEligible === true ? currentBoardMatchCount || 0 : (previous?.matchCount || 0);
  const nextCount = optimisticGroup.matchCount || 0;
  const hadBoard = currentBoardEligible === true ? previousCount > 0 : Boolean(previous);
  const boardDelta = hadBoard ? (nextCount > 0 ? 0 : -1) : (nextCount > 0 ? 1 : 0);
  return {
    totalMatches: Math.max(0, totalMatches - previousCount + nextCount),
    totalBoards: Math.max(0, (totalBoards ?? groups.length) + boardDelta)
  };
}

export function useWorkspaceSearch({ actorKey, query, sort, sharedWith, optimisticBoard, labelId: requestedLabelId = null }) {
  const trimmedQuery = query.trim();
  const labelId = isValidLabelId(requestedLabelId) ? requestedLabelId : null;
  const normalizedQuery = useMemo(() => normalizeSearchQuery(trimmedQuery), [trimmedQuery]);
  const currentBoardId = optimisticBoard?.boardId || '';
  const key = `${resultKey(actorKey, trimmedQuery, sort, currentBoardId, labelId)}\u0000${sharedWith || ''}`;
  const [searchState, setSearchState] = useState(null);
  const [matchStates, setMatchStates] = useState({});
  const [accessRevision, setAccessRevision] = useState(0);
  const generationRef = useRef(0);
  const searchControllerRef = useRef(null);
  const loadMoreControllerRef = useRef(null);
  const matchControllersRef = useRef(new Map());
  const visibleState = searchState?.key === key
    ? searchState
    : { key, loading: true, loadingMore: false, error: '', groups: [], totalMatches: 0, totalBoards: 0, hasMore: false, nextCursor: null };

  useEffect(() => {
    const handleAccessChange = event => {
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
        setSearchState({ key, loading: false, loadingMore: false, error: normalizedQuery.error, groups: [], totalMatches: 0, totalBoards: 0, hasMore: false, nextCursor: null });
        return;
      }
      setSearchState({ key, loading: true, loadingMore: false, error: '', groups: [], totalMatches: 0, totalBoards: 0, hasMore: false, nextCursor: null });
      const params = new URLSearchParams({ q: normalizedQuery.normalized, sort, limit: String(PAGE_SIZE) });
      if (currentBoardId) params.set('currentBoardId', currentBoardId);
      if (sharedWith) params.set('sharedWith', sharedWith);
      if (labelId) params.set('labelId', labelId);
      try {
        const data = await api.get(`/api/search?${params}`, { signal: controller.signal });
        if (generation !== generationRef.current || controller.signal.aborted) return;
        setSearchState({
          key,
          loading: false,
          loadingMore: false,
          error: '',
          groups: Array.isArray(data?.boards) ? data.boards : [],
          totalMatches: Number.isSafeInteger(data?.totalMatches) ? data.totalMatches : 0,
          totalBoards: Number.isSafeInteger(data?.totalBoards) ? data.totalBoards : null,
          currentBoardEligible: data?.currentBoardEligible === true,
          currentBoardTitleEligible: data?.currentBoardTitleEligible === true,
          currentBoardMatchCount: Number.isSafeInteger(data?.currentBoardMatchCount) ? data.currentBoardMatchCount : 0,
          hasMore: data?.hasMore === true,
          nextCursor: typeof data?.nextCursor === 'string' ? data.nextCursor : null
        });
      } catch (error) {
        if (generation !== generationRef.current || controller.signal.aborted) return;
      setSearchState({ key, loading: false, loadingMore: false, error: error?.message || 'Search failed. Try again.', groups: [], totalMatches: 0, totalBoards: 0, hasMore: false, nextCursor: null });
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
    const current = searchState;
    if (!current || current.key !== key || !current.nextCursor || current.loadingMore) return;
    const generation = generationRef.current;
    const controller = new AbortController();
    loadMoreControllerRef.current?.abort();
    loadMoreControllerRef.current = controller;
    setSearchState(value => value?.key === key ? { ...value, loadingMore: true, error: '' } : value);
    const params = new URLSearchParams({ q: normalizedQuery.normalized, sort, limit: String(PAGE_SIZE), cursor: current.nextCursor });
    if (currentBoardId) params.set('currentBoardId', currentBoardId);
    if (sharedWith) params.set('sharedWith', sharedWith);
    if (labelId) params.set('labelId', labelId);
    try {
      const data = await api.get(`/api/search?${params}`, { signal: controller.signal });
      if (generation !== generationRef.current || controller.signal.aborted) return;
      setSearchState(value => value?.key === key ? {
        ...value,
        loadingMore: false,
        groups: mergeGroups(value.groups, Array.isArray(data?.boards) ? data.boards : []),
        totalMatches: Number.isSafeInteger(data?.totalMatches) ? data.totalMatches : value.totalMatches,
        totalBoards: Number.isSafeInteger(data?.totalBoards) ? data.totalBoards : value.totalBoards,
        currentBoardEligible: typeof data?.currentBoardEligible === 'boolean' ? data.currentBoardEligible : value.currentBoardEligible,
        currentBoardTitleEligible: typeof data?.currentBoardTitleEligible === 'boolean' ? data.currentBoardTitleEligible : value.currentBoardTitleEligible,
        currentBoardMatchCount: Number.isSafeInteger(data?.currentBoardMatchCount) ? data.currentBoardMatchCount : value.currentBoardMatchCount,
        hasMore: data?.hasMore === true,
        nextCursor: typeof data?.nextCursor === 'string' ? data.nextCursor : null
      } : value);
    } catch (error) {
      if (generation !== generationRef.current || controller.signal.aborted) return;
      setSearchState(value => value?.key === key ? labelId && [403, 404].includes(error?.status)
        ? { ...value, loadingMore: false, error: error?.message || 'This label is no longer available.', groups: [], totalMatches: 0, totalBoards: 0, currentBoardEligible: false, currentBoardTitleEligible: false, hasMore: false, nextCursor: null }
        : { ...value, loadingMore: false, error: error?.message || 'Could not load more results.' } : value);
    }
  }, [currentBoardId, key, labelId, normalizedQuery, searchState, sharedWith, sort]);

  const loadMoreMatches = useCallback(async group => {
    if (!group?.boardId || normalizedQuery.error || (!trimmedQuery && !labelId)) return;
    const boardKey = boardResultKey(group);
    const existing = matchStates[boardKey]?.key === key ? matchStates[boardKey] : null;
    if (existing?.loading || (existing?.hasMore === false && !group.localOverlay)) return;
    if (group.localOverlay && Array.isArray(group.localMatches)) {
      const shownCount = existing?.localShownCount ?? group.matches?.length ?? 0;
      setMatchStates(previous => ({
        ...previous,
        [boardKey]: {
          key,
          loading: false,
          error: '',
          localShownCount: Math.min(group.localMatches.length, shownCount + MATCH_PAGE_SIZE)
        }
      }));
      return;
    }
    const controller = new AbortController();
    const requestGeneration = generationRef.current;
    matchControllersRef.current.get(boardKey)?.abort();
    matchControllersRef.current.set(boardKey, controller);
    setMatchStates(previous => ({
      ...previous,
      [boardKey]: {
        key,
        loading: true,
        error: '',
        matches: existing?.matches || group.matches || [],
        totalMatches: existing?.totalMatches ?? group.matchCount ?? 0,
        hasMore: existing?.hasMore ?? (group.matchesHasMore ?? group.truncated === true),
        nextCursor: existing && Object.hasOwn(existing, 'nextCursor') ? existing.nextCursor : (group.matchesNextCursor || null)
      }
    }));
    const params = new URLSearchParams({ q: normalizedQuery.normalized, boardId: group.boardId, limit: String(MATCH_PAGE_SIZE) });
    if (sharedWith) params.set('sharedWith', sharedWith);
    if (labelId) params.set('labelId', labelId);
    const cursor = existing && Object.hasOwn(existing, 'nextCursor') ? existing.nextCursor : group.matchesNextCursor;
    if (cursor) params.set('cursor', cursor);
    try {
      const data = await api.get(`/api/search/matches?${params}`, { signal: controller.signal });
      if (controller.signal.aborted || generationRef.current !== requestGeneration) return;
      setMatchStates(previous => previous[boardKey]?.key === key ? {
        ...previous,
        [boardKey]: {
          key,
          loading: false,
          error: '',
          matches: mergeMatches(previous[boardKey].matches, Array.isArray(data?.matches) ? data.matches : []),
          totalMatches: Number.isSafeInteger(data?.totalMatches) ? data.totalMatches : previous[boardKey].totalMatches,
          hasMore: data?.hasMore === true,
          nextCursor: typeof data?.nextCursor === 'string' ? data.nextCursor : null
        }
      } : previous);
    } catch (error) {
      if (controller.signal.aborted || generationRef.current !== requestGeneration) return;
      if (labelId && [403, 404].includes(error?.status)) {
        setSearchState(value => value?.key === key ? {
          ...value, error: error?.message || 'This label is no longer available.', groups: [], totalMatches: 0,
          totalBoards: 0, currentBoardEligible: false, currentBoardTitleEligible: false, hasMore: false, nextCursor: null
        } : value);
      }
      setMatchStates(previous => previous[boardKey]?.key === key ? {
        ...previous,
        [boardKey]: error?.status === 409
          ? { ...previous[boardKey], loading: false, error: 'The board changed. Load matches again to refresh.', matches: [], hasMore: true, nextCursor: null }
          : { ...previous[boardKey], loading: false, error: error?.message || 'Could not load more matches.' }
      } : previous);
    }
  }, [key, labelId, matchStates, normalizedQuery, sharedWith, trimmedQuery]);

  const getMatchState = useCallback(group => {
    const state = matchStates[boardResultKey(group)];
    return state?.key === key ? state : null;
  }, [key, matchStates]);

  const optimisticGroup = useMemo(() => makeOptimisticGroup(optimisticBoard, actorKey, trimmedQuery, visibleState.currentBoardTitleEligible, labelId), [optimisticBoard, actorKey, trimmedQuery, visibleState.currentBoardTitleEligible, labelId]);
  const eligibleOptimisticGroup = visibleState.currentBoardEligible === true && !visibleState.error ? optimisticGroup : null;
  const baseGroups = useMemo(() => overlayCurrentBoard(visibleState.groups, eligibleOptimisticGroup, trimmedQuery, labelId), [visibleState.groups, eligibleOptimisticGroup, trimmedQuery, labelId]);
  const groups = useMemo(() => baseGroups.map(group => {
    const matchState = matchStates[boardResultKey(group)];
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
