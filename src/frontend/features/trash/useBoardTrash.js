import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';

const GLOBAL_MINE = 'mine';
const CURRENT_OTHERS = 'others';

export function useBoardTrash({ identityKey, boardId, stableBoardId, shared = false, enabled = false, operationCoordinator, onUnauthorized }) {
  const [tab, setTab] = useState(GLOBAL_MINE);
  const [entries, setEntries] = useState([]);
  const [totalCount, setTotalCount] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [nextCursor, setNextCursor] = useState(null);
  const [purgePlan, setPurgePlan] = useState(null);
  const [isPurging, setIsPurging] = useState(false);
  const [purgeError, setPurgeError] = useState('');
  const generationRef = useRef(0);
  const currentIdentityRef = useRef(identityKey);
  const enabledRef = useRef(enabled);
  const tabRef = useRef(tab);
  const cursorRef = useRef(null);
  const busyIdRef = useRef(null);
  const loadMorePendingRef = useRef(false);
  const restoreTokenRef = useRef(0);
  const busyTokenRef = useRef(null);
  const requestControllerRef = useRef(null);
  const restoreControllerRef = useRef(null);
  const purgeControllerRef = useRef(null);
  const purgeTokenRef = useRef(0);
  const purgingRef = useRef(false);
  const purgeCommitDispatchedRef = useRef(false);
  const purgeInteractionRef = useRef(null);
  const purgePlanRef = useRef(null);
  const boardRouteId = shared ? stableBoardId || boardId : boardId;
  const currentBoardEndpoint = `/api/${shared ? 'shared-boards' : 'boards'}/${encodeURIComponent(boardRouteId)}/trash`;

  useLayoutEffect(() => {
    currentIdentityRef.current = identityKey;
    enabledRef.current = enabled;
    tabRef.current = tab;
  }, [identityKey, enabled, tab]);

  const isCurrent = useCallback((generation, identity, requestTab) =>
    generationRef.current === generation
      && currentIdentityRef.current === identity
      && tabRef.current === requestTab
      && enabledRef.current,
  []);

  const fetchPage = useCallback(async ({ generation, identity, requestTab, cursor = null, append = false }) => {
    if (append) setIsLoadingMore(true);
    else setIsLoading(true);
    setError('');
    const controller = new AbortController();
    requestControllerRef.current?.abort();
    restoreControllerRef.current?.abort();
    requestControllerRef.current = controller;
    try {
      const base = requestTab === GLOBAL_MINE ? '/api/trash' : currentBoardEndpoint;
      const params = new URLSearchParams();
      if (requestTab === CURRENT_OTHERS) params.set('deletedBy', 'others');
      if (cursor) params.set('cursor', cursor);
      const query = params.size ? `?${params.toString()}` : '';
      const payload = await api.get(`${base}${query}`, { signal: controller.signal, cache: 'no-store' });
      if (!isCurrent(generation, identity, requestTab)) return false;
      const page = Array.isArray(payload?.entries) ? payload.entries : [];
      setEntries(current => {
        if (!append) return page;
        const seen = new Set(current.map(entry => entry?.id).filter(id => typeof id === 'string'));
        return [...current, ...page.filter(entry => typeof entry?.id !== 'string' || !seen.has(entry.id) && seen.add(entry.id))];
      });
      setTotalCount(Number.isSafeInteger(payload?.totalCount) ? payload.totalCount : null);
      cursorRef.current = typeof payload?.nextCursor === 'string' && payload.nextCursor ? payload.nextCursor : null;
      setNextCursor(cursorRef.current);
      return true;
    } catch (cause) {
      if (!isCurrent(generation, identity, requestTab) || controller.signal.aborted || cause?.name === 'AbortError') return false;
      if (cause.status === 401) onUnauthorized?.();
      setError(cause?.message || 'Trash could not be loaded.');
      return false;
    } finally {
      if (requestControllerRef.current === controller) requestControllerRef.current = null;
      if (isCurrent(generation, identity, requestTab)) {
        if (append) setIsLoadingMore(false);
        else setIsLoading(false);
      }
    }
  }, [currentBoardEndpoint, isCurrent, onUnauthorized]);

  useEffect(() => {
    const generation = ++generationRef.current;
    const identity = identityKey;
    const requestTab = tab;
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    cursorRef.current = null;
    loadMorePendingRef.current = false;
    // Clear the old tab before its replacement request can finish.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEntries([]);
    setTotalCount(null);
    setNextCursor(null);
    setError('');
    setBusyId(null);
    purgePlanRef.current = null;
    setPurgePlan(null);
    setPurgeError('');
    busyIdRef.current = null;
    busyTokenRef.current = null;
    restoreTokenRef.current += 1;
    setIsLoadingMore(false);
    if (!enabled) {
      setIsLoading(false);
      purgeTokenRef.current += 1;
      if (!purgeCommitDispatchedRef.current) purgeControllerRef.current?.abort();
      purgePlanRef.current = null;
      setPurgePlan(null);
      return () => {
        if (generationRef.current === generation) generationRef.current += 1;
      };
    }
    void fetchPage({ generation, identity, requestTab });
    return () => {
      requestControllerRef.current?.abort();
      restoreControllerRef.current?.abort();
      purgeTokenRef.current += 1;
      if (!purgeCommitDispatchedRef.current) purgeControllerRef.current?.abort();
      purgePlanRef.current = null;
      if (generationRef.current === generation) generationRef.current += 1;
    };
  }, [enabled, fetchPage, identityKey, tab]);

  const onSelectTab = useCallback((nextTab) => {
    if (nextTab !== GLOBAL_MINE && nextTab !== CURRENT_OTHERS || nextTab === tabRef.current) return;
    generationRef.current += 1;
    tabRef.current = nextTab;
    requestControllerRef.current?.abort();
    restoreControllerRef.current?.abort();
    purgeTokenRef.current += 1;
    if (!purgeCommitDispatchedRef.current) {
      purgeControllerRef.current?.abort();
      purgeControllerRef.current = null;
    }
    purgePlanRef.current = null;
    setPurgePlan(null);
    setPurgeError('');
    // Invalidate restore work that has not yet submitted a coordinator write.
    restoreTokenRef.current += 1;
    busyTokenRef.current = null;
    busyIdRef.current = null;
    setBusyId(null);
    setTab(nextTab);
  }, []);

  const onReload = useCallback(() => {
    if (!enabledRef.current || busyIdRef.current || purgingRef.current || purgePlanRef.current) return Promise.resolve(false);
    const generation = ++generationRef.current;
    const identity = currentIdentityRef.current;
    const requestTab = tabRef.current;
    requestControllerRef.current?.abort();
    cursorRef.current = null;
    loadMorePendingRef.current = false;
    setIsLoadingMore(false);
    setEntries([]);
    setTotalCount(null);
    setNextCursor(null);
    return fetchPage({ generation, identity, requestTab });
  }, [fetchPage]);

  const purgePath = useCallback((requestTab, action) => {
    const base = requestTab === GLOBAL_MINE ? '/api/trash' : currentBoardEndpoint;
    const params = new URLSearchParams();
    if (requestTab === CURRENT_OTHERS) params.set('deletedBy', 'others');
    const query = params.size ? `?${params.toString()}` : '';
    return `${base}/${action}${query}`;
  }, [currentBoardEndpoint]);

  const canStartPurge = useCallback(async (coordinator) => {
    if (!coordinator || typeof coordinator.flush !== 'function') throw new Error('Trash cannot be emptied while board changes are unavailable.');
    if (coordinator.status === 'conflict') throw new Error(coordinator.error || 'Resolve the board conflict before emptying trash.');
    if (coordinator.status !== 'saved' || coordinator.hasPending) await coordinator.flush();
    if (coordinator.status !== 'saved' || coordinator.hasPending || coordinator.status === 'conflict') {
      throw new Error(coordinator.error || 'Wait for board changes to save before emptying trash.');
    }
  }, []);

  const requestPurgePlan = useCallback(async () => {
    if (!enabledRef.current || busyIdRef.current || purgingRef.current) return false;
    const generation = generationRef.current;
    const identity = currentIdentityRef.current;
    const requestTab = tabRef.current;
    const token = ++purgeTokenRef.current;
    const isPlanCurrent = () => isCurrent(generation, identity, requestTab) && purgeTokenRef.current === token;
    const controller = new AbortController();
    if (!purgeCommitDispatchedRef.current) purgeControllerRef.current?.abort();
    purgeControllerRef.current = controller;
    purgingRef.current = true;
    setIsPurging(true);
    setPurgeError('');
    try {
      await canStartPurge(operationCoordinator);
      if (!isPlanCurrent()) return false;
      const result = await api.get(purgePath(requestTab, 'purge-plan'), { signal: controller.signal, cache: 'no-store' });
      if (!isPlanCurrent()) return false;
      if (typeof result?.fingerprint !== 'string' || !Number.isSafeInteger(result.count) || result.count < 0
          || !Number.isSafeInteger(result.blockedCount) || result.blockedCount < 0) throw new Error('The trash plan could not be read. Reload trash and try again.');
      const plan = { ...result, stale: false, version: operationCoordinator?.changeVersion };
      purgePlanRef.current = plan;
      setPurgePlan(plan);
      return true;
    } catch (cause) {
      if (!isPlanCurrent() || controller.signal.aborted || cause?.name === 'AbortError') return false;
      if (cause.status === 401) onUnauthorized?.();
      setPurgeError(cause?.message || 'The trash plan could not be read.');
      return false;
    } finally {
      if (purgeControllerRef.current === controller) purgeControllerRef.current = null;
      purgingRef.current = false;
      setIsPurging(false);
    }
  }, [canStartPurge, isCurrent, onUnauthorized, operationCoordinator, purgePath]);

  const cancelPurge = useCallback(() => {
    if (purgeCommitDispatchedRef.current) return;
    purgeTokenRef.current += 1;
    purgeControllerRef.current?.abort();
    purgeControllerRef.current = null;
    purgePlanRef.current = null;
    setPurgePlan(null);
    setPurgeError('');
    void onReload();
  }, [onReload]);

  const confirmPurge = useCallback(async () => {
    const shownPlan = purgePlanRef.current;
    if (!shownPlan || !enabledRef.current || busyIdRef.current || purgingRef.current) return false;
    const generation = generationRef.current;
    const identity = currentIdentityRef.current;
    const requestTab = tabRef.current;
    const token = purgeTokenRef.current;
    const capturedCoordinator = operationCoordinator;
    const isPurgeCurrent = () => isCurrent(generation, identity, requestTab) && purgeTokenRef.current === token;
    const controller = new AbortController();
    purgeControllerRef.current?.abort();
    purgeControllerRef.current = controller;
    purgingRef.current = true;
    purgeCommitDispatchedRef.current = false;
    setIsPurging(true);
    setPurgeError('');
    try {
      await canStartPurge(capturedCoordinator);
      if (!isPurgeCurrent()) return false;
      const latest = await api.get(purgePath(requestTab, 'purge-plan'), { signal: controller.signal, cache: 'no-store' });
      if (!isPurgeCurrent()) return false;
      if (latest?.fingerprint !== shownPlan.fingerprint || latest?.count !== shownPlan.count || latest?.blockedCount !== shownPlan.blockedCount
          || shownPlan.stale || (typeof capturedCoordinator?.changeVersion === 'number' && capturedCoordinator.changeVersion !== shownPlan.version)) {
        if (typeof latest?.fingerprint === 'string' && Number.isSafeInteger(latest.count) && Number.isSafeInteger(latest.blockedCount)) {
          const refreshed = { ...latest, stale: false, version: capturedCoordinator?.changeVersion };
          purgePlanRef.current = refreshed;
          setPurgePlan(refreshed);
        }
        setPurgeError('The trash changed. Review the updated count before you continue.');
        return false;
      }
      const shownVersion = shownPlan.version;
      await canStartPurge(capturedCoordinator);
      if (!isPurgeCurrent()) return false;
      if (capturedCoordinator?.changeVersion !== shownVersion) {
        const refreshed = { ...latest, stale: true, version: capturedCoordinator?.changeVersion };
        purgePlanRef.current = refreshed;
        setPurgePlan(refreshed);
        setPurgeError('The board changed. Review the trash plan again before you continue.');
        return false;
      }
      if (!isPurgeCurrent()) return false;
      // The server may commit after this request is sent, even if the popup closes.
      if (typeof capturedCoordinator?.beginInteraction === 'function') {
        purgeInteractionRef.current = capturedCoordinator.beginInteraction();
      }
      purgeCommitDispatchedRef.current = true;
      const result = await api.post(purgePath(requestTab, 'empty'), { fingerprint: shownPlan.fingerprint }, { signal: controller.signal });
      const affected = Array.isArray(result?.affectedBoardIds) ? result.affectedBoardIds.filter(id => typeof id === 'string' && id) : [];
      const removed = new Set(Array.isArray(result?.removedBoardIds) ? result.removedBoardIds.filter(id => typeof id === 'string' && id) : []);
      const invalidated = [...new Set([...affected, ...removed])];
      capturedCoordinator?.invalidateHistoryForBoards?.(invalidated);
      for (const id of invalidated) {
        for (const key of [id, `shared:${id}`]) {
          if (removed.has(id)) {
            capturedCoordinator?.setBoardAccess?.(key, null, { readOnly: true, trashed: true });
            continue;
          }
          if (currentIdentityRef.current === identity && affected.includes(id) && capturedCoordinator?.getBoard?.(key)) {
            const namespace = key.startsWith('shared:') ? 'shared' : 'owner';
            const route = namespace === 'shared' ? 'shared-boards' : 'boards';
            try {
              const fresh = await api.get(`/api/${route}/${encodeURIComponent(id)}`, { cache: 'no-store' });
              const returnedId = namespace === 'shared' ? fresh?.sharedBoardId || fresh?.boardId : fresh?.boardId;
              if (returnedId === id && !fresh?.trashed) await capturedCoordinator.applyRemotePayload?.(key, fresh);
              else capturedCoordinator.setBoardAccess?.(key, null, { readOnly: true, trashed: true });
            } catch (cause) {
              if (cause.status === 401 && isPurgeCurrent()) onUnauthorized?.();
              if (cause.status === 403 || cause.status === 404) capturedCoordinator.setBoardAccess?.(key, null, { readOnly: true, trashed: true });
            }
          }
        }
      }
      if (!isPurgeCurrent()) return true;
      purgePlanRef.current = null;
      setPurgePlan(null);
      setPurgeError(result?.blockedCount ? `${result.blockedCount} item${result.blockedCount === 1 ? '' : 's'} could not be permanently deleted because they are read-only.` : '');
      purgingRef.current = false;
      setIsPurging(false);
      return await onReload();
    } catch (cause) {
      if (!isPurgeCurrent() || controller.signal.aborted || cause?.name === 'AbortError') return false;
      if (cause.status === 401) onUnauthorized?.();
      if (cause.status === 409) {
        purgePlanRef.current = null;
        setPurgePlan(null);
        setPurgeError('The trash changed before it could be emptied. Review the new plan and try again.');
      } else setPurgeError(cause?.message || 'Trash could not be emptied.');
      return false;
    } finally {
      if (purgeControllerRef.current === controller) purgeControllerRef.current = null;
      purgingRef.current = false;
      setIsPurging(false);
      if (purgeCommitDispatchedRef.current) {
        if (purgeInteractionRef.current) capturedCoordinator?.endInteraction?.(purgeInteractionRef.current);
        purgeInteractionRef.current = null;
        purgeCommitDispatchedRef.current = false;
      }
    }
  }, [canStartPurge, isCurrent, onReload, onUnauthorized, operationCoordinator, purgePath]);

  useEffect(() => {
    if (!purgePlan || typeof operationCoordinator?.subscribe !== 'function') return undefined;
    const version = purgePlan.version;
    return operationCoordinator.subscribe(() => {
      if (purgeCommitDispatchedRef.current) return;
      if (operationCoordinator.changeVersion !== version && purgePlanRef.current && !purgePlanRef.current.stale) {
        const stale = { ...purgePlanRef.current, stale: true };
        purgePlanRef.current = stale;
        setPurgePlan(stale);
      }
    });
  }, [operationCoordinator, purgePlan]);

  const onLoadMore = useCallback(() => {
    if (!enabledRef.current || !cursorRef.current || busyIdRef.current || purgingRef.current || purgePlanRef.current || loadMorePendingRef.current) return Promise.resolve(false);
    const generation = generationRef.current;
    const identity = currentIdentityRef.current;
    const requestTab = tabRef.current;
    loadMorePendingRef.current = true;
    return fetchPage({ generation, identity, requestTab, cursor: cursorRef.current, append: true })
      .finally(() => {
        if (generationRef.current === generation && currentIdentityRef.current === identity && tabRef.current === requestTab) {
          loadMorePendingRef.current = false;
        }
      });
  }, [fetchPage]);

  useEffect(() => {
    if (!enabled || typeof operationCoordinator?.subscribe !== 'function'
        || typeof operationCoordinator?.changeVersion !== 'number') return undefined;
    let previousVersion = operationCoordinator.changeVersion;
    return operationCoordinator.subscribe(() => {
      const nextVersion = operationCoordinator.changeVersion;
      if (nextVersion === previousVersion) return;
      previousVersion = nextVersion;
      if (enabledRef.current && !busyIdRef.current && !purgingRef.current && !purgePlanRef.current && !purgeCommitDispatchedRef.current
          && operationCoordinator.status === 'saved' && !operationCoordinator.hasPending) {
        void onReload();
      }
    });
  }, [enabled, identityKey, onReload, operationCoordinator, tab]);

  const restoreEntry = useCallback(async (trashItemId, destination = null) => {
    if (!enabledRef.current || busyIdRef.current || purgingRef.current || purgePlanRef.current || typeof trashItemId !== 'string') return false;
    const selected = entries.find(entry => entry?.id === trashItemId
      && (destination ? entry.canDragRestore === true : entry.canRestore === true));
    if (!selected || typeof selected.boardId !== 'string' || !selected.boardId
      || (selected.namespace !== 'owner' && selected.namespace !== 'shared')) return false;
    const destinationNamespace = shared ? 'shared' : 'owner';
    const destinationBoardId = stableBoardId || boardRouteId;
    if (destination && (destination.namespace !== destinationNamespace
        || destination.boardId !== destinationBoardId
        || !['canvas', 'unsorted'].includes(destination.section)
        || !Number.isFinite(destination.x) || !Number.isFinite(destination.y)
        || (destination.containerId !== undefined && (typeof destination.containerId !== 'string' || !destination.containerId))
        || (destination.position !== undefined && (!Number.isSafeInteger(destination.position) || destination.position < 0)))) return false;
    const generation = generationRef.current;
    const identity = currentIdentityRef.current;
    const requestTab = tabRef.current;
    const restoreToken = ++restoreTokenRef.current;
    busyTokenRef.current = restoreToken;
    busyIdRef.current = trashItemId;
    setBusyId(trashItemId);
    setError('');
    const isRestoreCurrent = () => isCurrent(generation, identity, requestTab) && restoreTokenRef.current === restoreToken;
    const controller = new AbortController();
    restoreControllerRef.current?.abort();
    restoreControllerRef.current = controller;
    try {
      if (typeof operationCoordinator?.restoreTrash !== 'function') throw new Error('Trash restore is not available.');
      const loadAuthorizedBoard = async (namespace, boardId) => {
        if (!isRestoreCurrent()) return null;
        const route = namespace === 'shared' ? 'shared-boards' : 'boards';
        const fresh = await api.get(`/api/${route}/${encodeURIComponent(boardId)}`, {
          signal: controller.signal,
          cache: 'no-store'
        });
        if (!isRestoreCurrent()) return null;
        const returnedId = namespace === 'shared' ? fresh?.sharedBoardId || fresh?.boardId : fresh?.boardId;
        if (returnedId !== boardId) throw new Error('The original board changed. Reload the trash list.');
        if (fresh?.readOnly || fresh?.trashed
            || (namespace === 'shared' && !['owner', 'editor'].includes(fresh?.accessRole))) {
          throw new Error('The board is no longer available for restore. Reload the trash list.');
        }
        const key = namespace === 'shared' ? `shared:${boardId}` : boardId;
        if (typeof operationCoordinator.getBoard !== 'function' || !operationCoordinator.getBoard(key)) {
          operationCoordinator.registerBoard(key, fresh);
        } else {
          if (typeof operationCoordinator.applyRemotePayload !== 'function') {
            throw new Error('The board cannot be refreshed for restore.');
          }
          await operationCoordinator.applyRemotePayload(key, fresh);
        }
        if (!isRestoreCurrent()) return null;
        return { key, fresh };
      };

      const origin = await loadAuthorizedBoard(selected.namespace, selected.boardId);
      if (!origin || !isRestoreCurrent()) return false;
      let destinationBoard = null;
      if (destination) {
        destinationBoard = await loadAuthorizedBoard(destinationNamespace, destinationBoardId);
        if (!destinationBoard || !isRestoreCurrent()) return false;
      }
      const restoreOptions = { isCurrent: isRestoreCurrent };
      if (destination && destinationBoard) {
        restoreOptions.destination = {
          key: destinationBoard.key,
          boardId: destinationBoardId,
          namespace: destinationNamespace,
          section: destination.section,
          x: destination.x,
          y: destination.y,
          ...(destination.containerId ? { containerId: destination.containerId } : {}),
          ...(destination.position !== undefined ? { position: destination.position } : {})
        };
      }
      if (!isRestoreCurrent()) return false;
      await operationCoordinator.restoreTrash(origin.key, trashItemId, restoreOptions);
      if (!isRestoreCurrent()) return false;
      if (busyTokenRef.current === restoreToken) {
        busyTokenRef.current = null;
        busyIdRef.current = null;
        setBusyId(null);
      }
      return await onReload();
    } catch (cause) {
      if (!isRestoreCurrent() || controller.signal.aborted || cause?.name === 'AbortError') return false;
      if (cause.status === 401) onUnauthorized?.();
      setError(cause?.message || 'The item could not be restored.');
      return false;
    } finally {
      if (restoreControllerRef.current === controller) restoreControllerRef.current = null;
      if (currentIdentityRef.current === identity && tabRef.current === requestTab && enabledRef.current && busyTokenRef.current === restoreToken) {
        busyTokenRef.current = null;
        busyIdRef.current = null;
        setBusyId(null);
      }
    }
  }, [boardRouteId, entries, isCurrent, onReload, onUnauthorized, operationCoordinator, shared, stableBoardId]);

  const onRestore = useCallback((trashItemId) => restoreEntry(trashItemId), [restoreEntry]);
  const onRestoreAt = useCallback((trashItemId, destination) => restoreEntry(trashItemId, destination), [restoreEntry]);

  return {
    tab, onSelectTab, entries, totalCount, isLoading, error, busyId, onRestore, onRestoreAt, onReload,
    hasMore: Boolean(nextCursor), isLoadingMore, onLoadMore,
    purgePlan, isPurging, purgeError, onRequestPurgePlan: requestPurgePlan,
    onCancelPurge: cancelPurge, onConfirmPurge: confirmPurge,
    purgeLocked: Boolean(purgePlan || isPurging)
  };
}
