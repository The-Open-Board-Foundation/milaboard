import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { collectLinkLabelIds } from '../../../shared/domain/linkLabels.js';
import { api } from '../../lib/api.js';

const MAX_RECENT_LABELS = 5;
const GENERIC_ERROR = 'Could not load label suggestions.';
const EMPTY_BOARDS = Object.freeze({});

const makeRecentGroup = (labels, actorId) => {
  const createdTime = value => {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const recent = labels
    .filter(label => label.readOnly !== true && label.creatorId === actorId)
    .sort((left, right) => createdTime(right.createdAt) - createdTime(left.createdAt))
    .slice(0, MAX_RECENT_LABELS);
  return recent.length ? [{ id: 'recent-labels', title: 'Recently created', labels: recent }] : [];
};

const refreshGroup = (group, labelsById) => ({
  ...group,
  labels: group.labels.map(label => labelsById.get(label.id)).filter(Boolean)
});

// Keep rows in their original groups. Add new rows and groups at the end.
const mergePathGroups = (existing, latest, labelsById) => {
  const next = existing.map(group => refreshGroup(group, labelsById)).filter(group => group.labels.length);
  const seen = new Set();
  for (const group of next) {
    group.labels = group.labels.filter(label => {
      if (seen.has(label.id)) return false;
      seen.add(label.id);
      return true;
    });
  }
  const latestById = new Map(latest.map(group => [group.id, group]));
  for (const group of latest) {
    let target = next.find(candidate => candidate.id === group.id);
    if (target) target.title = group.title;
    const additions = group.labels.map(label => labelsById.get(label.id)).filter(label => label && !seen.has(label.id));
    if (!target && additions.length) {
      target = { id: group.id, title: group.title, labels: [] };
      next.push(target);
    }
    if (target) {
      target.labels.push(...additions);
      additions.forEach(label => seen.add(label.id));
    }
  }
  for (const group of next) {
    const latestGroup = latestById.get(group.id);
    if (latestGroup) group.title = latestGroup.title;
  }
  return next.filter(group => group.labels.length);
};

const sameGroups = (left = [], right = []) => left.length === right.length && left.every((group, groupIndex) => {
  const next = right[groupIndex];
  return group.id === next.id && group.title === next.title
    && group.labels.length === next.labels.length
    && group.labels.every((label, labelIndex) => {
      const updated = next.labels[labelIndex];
      return label.id === updated.id && label.name === updated.name && label.color === updated.color
        && label.createdAt === updated.createdAt && label.creatorId === updated.creatorId;
    });
});

const isValidBoardPayload = (payload, boardId, actorId, shared) => Boolean(payload
  && payload.boardId === boardId
  && Array.isArray(payload.items)
  && !payload.trashed
  && (shared
    ? ['owner', 'editor', 'viewer'].includes(payload.accessRole)
    : payload.ownerUserId === actorId && payload.accessRole === 'owner'));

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
}) {
  const crumbList = useMemo(() => (Array.isArray(breadcrumbs) ? breadcrumbs : [])
    .filter(crumb => typeof crumb?.id === 'string' && crumb.id), [breadcrumbs]);
  const activeScope = `${scopeKey || ''}\u0000${actorId || ''}\u0000${boardKey || ''}\u0000${boardId || ''}`;
  const scopeRef = useRef(activeScope);
  const requestRef = useRef(0);
  const [boardCache, setBoardCache] = useState({ scope: '', boards: {} });
  const [requestState, setRequestState] = useState({ scope: '', loading: false, error: false, retry: 0 });
  const [session, setSession] = useState({ scope: '', groups: [], source: 'none' });

  useLayoutEffect(() => { scopeRef.current = activeScope; }, [activeScope]);

  const coordinatorChangeVersion = operationCoordinator?.changeVersion;
  // The coordinator's external-store version changes when cached ancestor boards change.
  const localBoards = useMemo(() => {
    const result = new Map();
    for (const crumb of crumbList) {
      if (crumb.id === boardId) {
        result.set(crumb.id, { items: allItems, title: crumb.title || 'Board' });
        continue;
      }
      const current = operationCoordinator?.getBoard?.(crumb.id);
      const payload = current?.payload;
      const items = current?.items || payload?.items;
      if (Array.isArray(items) && payload?.boardId === crumb.id
        && payload.ownerUserId === actorId && payload.accessRole === 'owner' && !payload.trashed) {
        result.set(crumb.id, { items, title: crumb.title || 'Board' });
      }
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actorId, allItems, boardId, crumbList, coordinatorChangeVersion, operationCoordinator]);
  const localBoardIds = crumbList.filter(crumb => localBoards.has(crumb.id)).map(crumb => crumb.id).join('\u0000');
  const cachedBoards = boardCache.scope === activeScope ? boardCache.boards : EMPTY_BOARDS;
  const cachedBoardsRef = useRef(cachedBoards);
  useLayoutEffect(() => { cachedBoardsRef.current = cachedBoards; }, [cachedBoards]);

  useEffect(() => {
    if (!open || !actorId || !boardId || !crumbList.length) return undefined;
    const requestId = ++requestRef.current;
    const requestScope = activeScope;
    const controller = new AbortController();
    let active = true;
    const isCurrent = () => active && requestRef.current === requestId && scopeRef.current === requestScope;
    const localIds = new Set(localBoardIds ? localBoardIds.split('\u0000') : []);
    const currentCache = cachedBoardsRef.current;
    const needed = crumbList.filter(crumb => crumb.id !== boardId && !localIds.has(crumb.id) && !currentCache[crumb.id]);

    if (!needed.length) {
      setRequestState(current => ({ scope: requestScope, loading: false, error: false, retry: current.scope === requestScope ? current.retry : 0 }));
      return () => { active = false; controller.abort(); };
    }

    setRequestState(current => ({ ...current, scope: requestScope, loading: true, error: false }));
    const namespace = shared ? 'shared-boards' : 'boards';
    const failedIds = new Set();
    Promise.all(needed.map(async crumb => {
      try {
        const payload = await api.get(`/api/${namespace}/${encodeURIComponent(crumb.id)}`, { signal: controller.signal, cache: 'no-store' });
        if (!isCurrent()) return;
        if (!isValidBoardPayload(payload, crumb.id, actorId, shared)) throw new Error('Could not load board suggestions.');
        setBoardCache(current => ({
          scope: requestScope,
          boards: { ...(current.scope === requestScope ? current.boards : {}), [crumb.id]: { items: payload.items, title: crumb.title || 'Board' } }
        }));
      } catch (error) {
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

  const labelsById = useMemo(() => new Map(labels
    .filter(label => label?.id && label.readOnly !== true)
    .map(label => [label.id, label])), [labels]);
  const latestPathGroups = useMemo(() => {
    const seen = new Set();
    const result = [];
    for (const crumb of crumbList) {
      const board = localBoards.get(crumb.id) || cachedBoards[crumb.id];
      if (!board) continue;
      const groupLabels = [];
      for (const id of collectLinkLabelIds(board.items)) {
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
  const error = catalogError || (requestError ? GENERIC_ERROR : '');

  useEffect(() => {
    if (!open) {
      // This effect keeps the open session's history local to the picker.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSession(previous => previous.scope === activeScope && previous.source === 'none' && !previous.groups.length
        ? previous : { scope: activeScope, groups: [], source: 'none' });
      return;
    }
    // These rows depend on async board data and the current catalog. Equal
    // results return the prior state to prevent a render loop while loading.
    setSession(previous => {
      const prior = previous.scope === activeScope ? previous : { scope: activeScope, groups: [], source: 'none' };
      if (loading || requestError) {
        if (prior.source !== 'none') return prior;
        const initialGroups = latestPathGroups.length ? latestPathGroups : recentGroups;
        return { scope: activeScope, groups: initialGroups, source: latestPathGroups.length ? 'current-path' : 'loading' };
      }
      let next;
      if (latestPathGroups.length) {
        if (prior.source === 'recent' || prior.source === 'combined') {
          const oldRecent = prior.groups.find(group => group.id === 'recent-labels');
          const refreshedRecent = oldRecent ? refreshGroup(oldRecent, labelsById) : recentGroups[0];
          const recentIds = new Set((refreshedRecent?.labels || []).map(label => label.id));
          const pathLatest = latestPathGroups
            .map(group => ({ ...group, labels: group.labels.filter(label => !recentIds.has(label.id)) }))
            .filter(group => group.labels.length);
          const pathGroups = mergePathGroups(prior.groups.filter(group => group.id !== 'recent-labels'), pathLatest, labelsById);
          const combined = [...pathGroups, ...(refreshedRecent?.labels.length ? [refreshedRecent] : [])];
          next = { scope: activeScope, groups: combined, source: combined.some(group => group.id === 'recent-labels') ? 'combined' : 'current-path' };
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

  return {
    groups: open && session.scope === activeScope ? session.groups : [],
    loading: open && loading && !error,
    error: open ? error : '',
    retry
  };
}
