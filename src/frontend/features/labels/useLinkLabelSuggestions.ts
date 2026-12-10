import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { collectItemLabelIds } from '../../../shared/domain/itemLabels';
import { api } from '../../lib/api';
import { boardPathFor } from '../../../shared/api/routes';

const MAX_RECENT_LABELS = 5;
const GENERIC_ERROR = 'Could not load label suggestions.';
const EMPTY_BOARDS = Object.freeze({});

const makeRecentGroup = (labels: any, actorId: any) => {
  const createdTime = (value: any) => {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const recent = labels
    .filter((label: any) => label.readOnly !== true && label.creatorId === actorId)
    .sort((left: any, right: any) => createdTime(right.createdAt) - createdTime(left.createdAt))
    .slice(0, MAX_RECENT_LABELS);
  return recent.length ? [{ id: 'recent-labels', title: 'Recently created', labels: recent }] : [];
};

const refreshGroup = (group: any, labelsById: any) => ({
  ...group,
  labels: group.labels.map((label: any) => labelsById.get(label.id)).filter(Boolean)
});

// Keep rows in their original groups. Add new rows and groups at the end.
const mergePathGroups = (existing: any, latest: any, labelsById: any) => {
  const next = existing.map((group: any) => refreshGroup(group, labelsById)).filter((group: any) => group.labels.length);
  const seen = new Set<any>();
  for (const group of next) {
    group.labels = group.labels.filter((label: any) => {
      if (seen.has(label.id)) return false;
      seen.add(label.id);
      return true;
    });
  }
  const latestById = new Map<any, any>(latest.map((group: any) => [group.id, group]));
  for (const group of latest) {
    let target = next.find((candidate: any) => candidate.id === group.id);
    if (target) target.title = group.title;
    const additions = group.labels.map((label: any) => labelsById.get(label.id)).filter((label: any) => label && !seen.has(label.id));
    if (!target && additions.length) {
      target = { id: group.id, title: group.title, labels: [] };
      next.push(target);
    }
    if (target) {
      target.labels.push(...additions);
      additions.forEach((label: any) => seen.add(label.id));
    }
  }
  for (const group of next) {
    const latestGroup = latestById.get(group.id);
    if (latestGroup) group.title = latestGroup.title;
  }
  return next.filter((group: any) => group.labels.length);
};

const sameGroups = (left: any[] = [], right: any[] = []) => left.length === right.length && left.every((group, groupIndex) => {
  const next = right[groupIndex];
  return group.id === next.id && group.title === next.title
    && group.labels.length === next.labels.length
    && group.labels.every((label: any, labelIndex: any) => {
      const updated = next.labels[labelIndex];
      return label.id === updated.id && label.name === updated.name && label.color === updated.color
        && label.createdAt === updated.createdAt && label.creatorId === updated.creatorId;
    });
});

const isValidBoardPayload = (payload: any, boardId: any, actorId: any, shared: any) => Boolean(payload
  && payload.boardId === boardId
  && Array.isArray(payload.items)
  && !payload.trashed
  && (shared
    ? ['owner', 'editor', 'viewer'].includes(payload.accessRole)
    : payload.ownerUserId === actorId && payload.accessRole === 'owner'));

function resolveSuggestionError(catalogError: string, requestError: boolean) {
  return catalogError || (requestError ? GENERIC_ERROR : '');
}

function suggestionScope(scopeKey: string, actorId: string, boardKey: string, boardId: string) {
  return `${scopeKey || ''}\u0000${actorId || ''}\u0000${boardKey || ''}\u0000${boardId || ''}`;
}

function ownedAncestorItems(current: any, id: string, actorId: string) {
  const payload = current?.payload;
  const items = current?.items || payload?.items;
  if (Array.isArray(items) && payload?.boardId === id
      && payload.ownerUserId === actorId && payload.accessRole === 'owner' && !payload.trashed) {
    return items;
  }
  return null;
}

export function useLinkLabelSuggestions({
  actorId,
  boardId,
  boardKey,
  breadcrumbs = [],
  allItems = [],
  labels = [],
  operationCoordinator,
  shared = false,
  scopeKey,
  open = false,
  catalogError = '',
  catalogLoading = false,
  refreshCatalog,
  onUnauthorized
}: any) {
  const crumbList = useMemo(() => (Array.isArray(breadcrumbs) ? breadcrumbs : [])
    .filter(crumb => typeof crumb?.id === 'string' && crumb.id), [breadcrumbs]);
  const activeScope = suggestionScope(scopeKey, actorId, boardKey, boardId);
  const scopeRef = useRef(activeScope);
  const requestRef = useRef(0);
  const [boardCache, setBoardCache] = useState({ scope: '', boards: {} });
  const [requestState, setRequestState] = useState({ scope: '', loading: false, error: false, retry: 0 });
  const [session, setSession] = useState({ scope: '', groups: [], source: 'none' });
  const sessionWasOpenRef = useRef(false);

  useLayoutEffect(() => { scopeRef.current = activeScope; }, [activeScope]);

  const coordinatorChangeVersion = operationCoordinator?.changeVersion;
  // The coordinator's external-store version changes when cached ancestor boards change.
  const localBoards = useMemo(() => {
    const result = new Map<any, any>();
    for (const crumb of crumbList) {
      if (crumb.id === boardId) {
        result.set(crumb.id, { items: allItems, title: crumb.title || 'Board' });
        continue;
      }
      const current = operationCoordinator?.getBoard?.(crumb.id);
      const items = ownedAncestorItems(current, crumb.id, actorId);
      if (items) result.set(crumb.id, { items, title: crumb.title || 'Board' });
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actorId, allItems, boardId, crumbList, coordinatorChangeVersion, operationCoordinator]);
  const localBoardIds = crumbList.filter(crumb => localBoards.has(crumb.id)).map(crumb => crumb.id).join('\u0000');
  const cachedBoards: Record<string, any> = boardCache.scope === activeScope ? boardCache.boards : EMPTY_BOARDS;
  const cachedBoardsRef = useRef(cachedBoards);
  useLayoutEffect(() => { cachedBoardsRef.current = cachedBoards; }, [cachedBoards]);

  useEffect(() => {
    if (!open || !actorId || !boardId || !crumbList.length) return undefined;
    const requestId = ++requestRef.current;
    const requestScope = activeScope;
    const controller = new AbortController();
    let active = true;
    const isCurrent = () => active && requestRef.current === requestId && scopeRef.current === requestScope;
    const localIds = new Set<any>(localBoardIds ? localBoardIds.split('\u0000') : []);
    const currentCache: Record<string, any> = cachedBoardsRef.current;
    const needed = crumbList.filter(crumb => crumb.id !== boardId && !localIds.has(crumb.id) && !currentCache[crumb.id]);

    if (!needed.length) {
      setRequestState(current => ({ scope: requestScope, loading: false, error: false, retry: current.scope === requestScope ? current.retry : 0 }));
      return () => { active = false; controller.abort(); };
    }

    setRequestState(current => ({ ...current, scope: requestScope, loading: true, error: false }));
    const failedIds = new Set<any>();
    Promise.all(needed.map(async crumb => {
      try {
        const payload = await api.get(boardPathFor(shared, crumb.id), { signal: controller.signal, cache: 'no-store' });
        if (!isCurrent()) return;
        if (!isValidBoardPayload(payload, crumb.id, actorId, shared)) throw new Error('Could not load board suggestions.');
        setBoardCache(current => ({
          scope: requestScope,
          boards: { ...(current.scope === requestScope ? current.boards : {}), [crumb.id]: { items: payload.items, title: crumb.title || 'Board' } }
        }));
      } catch (error: any) {
        if (!isCurrent() || controller.signal.aborted) return;
        failedIds.add(crumb.id);
        if (error.status === 401) onUnauthorized?.();
      }
    })).then(() => {
      if (isCurrent()) setRequestState(current => ({
        ...current,
        scope: requestScope,
        loading: false,
        error: failedIds.size > 0
      }));
    });
    return () => { active = false; controller.abort(); };
  }, [activeScope, actorId, boardId, crumbList, localBoardIds, onUnauthorized, open, requestState.retry, shared]);

  const labelsById = useMemo(() => new Map<any, any>(labels
    .filter((label: any) => label?.id && label.readOnly !== true)
    .map((label: any) => [label.id, label])), [labels]);
  const latestPathGroups = useMemo(() => {
    const seen = new Set<any>();
    const result: any[] = [];
    for (const crumb of crumbList) {
      const board = localBoards.get(crumb.id) || cachedBoards[crumb.id];
      if (!board) continue;
      const groupLabels: any[] = [];
      for (const id of collectItemLabelIds(board.items)) {
        const label = labelsById.get(id);
        if (!label || seen.has(id)) continue;
        seen.add(id);
        groupLabels.push(label);
      }
      if (groupLabels.length) result.push({ id: crumb.id, title: crumb.title || board.title || 'Board', labels: groupLabels });
    }
    return result;
  }, [cachedBoards, crumbList, labelsById, localBoards]);

  const pathComplete = crumbList.every(crumb => crumb.id === boardId || localBoards.has(crumb.id) || cachedBoards[crumb.id]);
  const recentGroups = useMemo(() => makeRecentGroup(labels, actorId), [actorId, labels]);
  const loading = !pathComplete || catalogLoading || (requestState.scope === activeScope && requestState.loading);
  const requestError = requestState.scope === activeScope && requestState.error;
  const error = resolveSuggestionError(catalogError, requestError);

  useEffect(() => {
    if (!open) {
      sessionWasOpenRef.current = false;
      return;
    }
    const startsNewSession = !sessionWasOpenRef.current;
    sessionWasOpenRef.current = true;
    // These rows depend on async board data and the current catalog. Equal
    // results return the prior state to prevent a render loop while loading.
    const combineRecentAndPath = (priorGroups: any[]) => {
      const oldRecent = priorGroups.find((group: any) => group.id === 'recent-labels');
      const refreshedRecent = oldRecent ? refreshGroup(oldRecent, labelsById) : recentGroups[0];
      const recentIds = new Set<any>((refreshedRecent?.labels || []).map((label: any) => label.id));
      const pathLatest = latestPathGroups
        .map(group => ({ ...group, labels: group.labels.filter((label: any) => !recentIds.has(label.id)) }))
        .filter(group => group.labels.length);
      const pathGroups = mergePathGroups(priorGroups.filter((group: any) => group.id !== 'recent-labels'), pathLatest, labelsById);
      const combined = [...pathGroups, ...(refreshedRecent?.labels.length ? [refreshedRecent] : [])];
      return { scope: activeScope, groups: combined, source: combined.some(group => group.id === 'recent-labels') ? 'combined' : 'current-path' };
    };
    setSession(previous => {
      const prior = !startsNewSession && previous.scope === activeScope
        ? previous : { scope: activeScope, groups: [], source: 'none' };
      if (loading || requestError) {
        if (prior.source !== 'none') return prior;
        const initialGroups = latestPathGroups.length ? latestPathGroups : recentGroups;
        return { scope: activeScope, groups: initialGroups, source: latestPathGroups.length ? 'current-path' : 'loading' };
      }
      let next;
      if (latestPathGroups.length) {
        if (prior.source === 'recent' || prior.source === 'combined') {
          next = combineRecentAndPath(prior.groups);
        } else if (prior.source === 'current-path') {
          next = { scope: activeScope, groups: mergePathGroups(prior.groups, latestPathGroups, labelsById), source: 'current-path' };
        } else {
          next = { scope: activeScope, groups: latestPathGroups, source: 'current-path' };
        }
      } else {
        next = { scope: activeScope, groups: recentGroups, source: 'recent' };
      }
      return previous.scope === next.scope && previous.source === next.source && sameGroups(previous.groups, next.groups)
        ? previous : next;
    });
  }, [activeScope, labelsById, latestPathGroups, loading, open, recentGroups, requestError]);

  const retry = useCallback(() => {
    if (scopeRef.current !== activeScope) return;
    setBoardCache(current => current.scope === activeScope ? { scope: activeScope, boards: {} } : current);
    setRequestState(current => ({
      scope: activeScope,
      loading: false,
      error: false,
      retry: current.scope === activeScope ? current.retry + 1 : 1
    }));
    refreshCatalog?.();
  }, [activeScope, refreshCatalog]);

  const getVisibleSuggestions = () => ({
    groups: open && session.scope === activeScope ? session.groups : [],
    loading: open && loading && !error,
    error: open ? error : ''
  });

  return {
    ...getVisibleSuggestions(),
    retry
  };
}
