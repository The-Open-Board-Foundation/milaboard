import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { FILE_PREVIEW_PREFIX } from '../../../shared/config/routes';
import { getBoardPathForId, getFileItemIdFromPath, getFilePreviewPath, getSharedBoardPath, isFilePreviewPath } from '../../lib/routes';
import { attachmentBasePath } from './attachmentTransport';
import { getAdjacentImage, getOrderedBoardImages } from './imageNavigation';
import { pushWorkspaceHistoryEntry, replaceWorkspaceHistoryEntry } from '../../lib/workspaceHistory';
import { elementPath } from '../../../shared/api/routes';

const actorIdentity = (auth: any) => auth?.homeBoardId || auth?.email || auth?.username || null;

function findFile(items: any, itemId: any) {
  for (const item of items || []) {
    if (item?.id === itemId) return { item, containerId: null, section: item.section || 'canvas' };
    if (item?.type !== 'column' || !Array.isArray(item.data?.cards)) continue;
    const card = item.data.cards.find((entry: any) => entry?.id === itemId);
    if (card) return { item: card, containerId: item.id, section: item.section || 'canvas' };
  }
  return null;
}

const routeFromState = (state: any) => state?.milaboardFilePreview || null;
const safeReturnPath = (path: any) => {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return null;
  try {
    const parsed = new URL(path, window.location.origin);
    return parsed.origin === window.location.origin && !isFilePreviewPathForPath(parsed.pathname)
      ? `${parsed.pathname}${parsed.search}${parsed.hash}`
      : null;
  } catch { return null; }
};
const isFilePreviewPathForPath = (pathname: any) => pathname === FILE_PREVIEW_PREFIX || pathname.startsWith(`${FILE_PREVIEW_PREFIX}/`);

export function useFilePreviewNavigation({
  authState,
  currentBoardId,
  setCurrentBoardId,
  sharedBoardMode,
  setSharedBoardMode,
  boardLoaded,
  loadError,
  loadErrorBoardId,
  loadedBoardKey,
  stableBoardId,
  allItems,
  boardAttachments,
  getItemDimensions,
  geometryVersion,
  operationCoordinator,
  stateRef,
  refreshBoard,
  homeBoardId,
  boardTitle,
  setBoardDataEnabled,
  setFileRouteActorKey,
  setOverlayOpen,
  prepareNavigation,
  isNavigationCurrent,
  onHistoryCommit,
  onNavigationComplete
}: any) {
  const initialRoute = isFilePreviewPath();
  const initialId = initialRoute ? getFileItemIdFromPath() : null;
  const initialHistoryRoute = initialRoute ? routeFromState(window.history.state) : null;
  const initialReturnPath = initialHistoryRoute?.itemId === initialId
    ? safeReturnPath(initialHistoryRoute.returnPath)
    : null;
  const [request, setRequest] = useState<any>(() => initialRoute
    ? { itemId: initialId, actorKey: initialHistoryRoute?.actorKey || null, phase: initialId ? 'resolving' : 'error', error: initialId ? '' : 'This file link is not available.', location: null as any, attempts: 0, direct: true, returnPath: initialReturnPath }
    : null);
  const returnFocusRef = useRef(null);
  const generationRef = useRef(0);
  const openingRef = useRef(false);
  const actorKey = actorIdentity(authState);
  const actorRef = useRef(actorKey);
  useLayoutEffect(() => { actorRef.current = actorKey; }, [actorKey]);
  const requestRef = useRef(request);
  useLayoutEffect(() => { requestRef.current = request; }, [request]);

  useEffect(() => {
    if (!request || !request.actorKey || request.actorKey === actorKey) return;
    generationRef.current += 1;
    if (!isFilePreviewPath()) {
      // Drop state from the previous signed-in actor after hiding it synchronously below.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRequest(null);
      setBoardDataEnabled(true);
      setFileRouteActorKey(null);
      setOverlayOpen(false);
      return;
    }
    replaceWorkspaceHistoryEntry(`${window.location.pathname}${window.location.search}${window.location.hash}`, { milaboardFilePreview: undefined });
    onHistoryCommit?.();
    setBoardDataEnabled(false);
    setFileRouteActorKey(null);
    setOverlayOpen(true);
    // A different signed-in actor must resolve this route again.
    setRequest((current: any) => current?.itemId === request.itemId
      ? { ...current, actorKey, phase: 'resolving', location: null, error: '', attempts: 0, returnPath: null, pushed: false, direct: true }
      : current);
  }, [actorKey, onHistoryCommit, request, setBoardDataEnabled, setFileRouteActorKey, setOverlayOpen]);

  useEffect(() => {
    if (!request || request.phase !== 'resolving' || !actorKey || authState === false) return undefined;
    setBoardDataEnabled(false);
    setFileRouteActorKey(null);
    const controller = new AbortController();
    const generation = ++generationRef.current;
    const requestedItemId = request.itemId;
    const requestedActor = actorKey;
    const resolve = async () => {
      const source = stateRef.current;
      const sourceBoardKey = source?.boardKey;
      const sourceActor = source?.actorIdentity;
      if ((source?.boardLoaded && sourceBoardKey) || operationCoordinator.hasPending) {
        await operationCoordinator.flush();
        if (controller.signal.aborted || generationRef.current !== generation) return;
        const latest = stateRef.current;
        if ((sourceBoardKey && latest?.boardKey !== sourceBoardKey) || latest?.actorIdentity !== sourceActor) return null;
        if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
          throw new Error(operationCoordinator.error || 'Save pending board changes before opening this file.');
        }
      }
      return api.get(elementPath(requestedItemId), { signal: controller.signal });
    };
    resolve()
      .then((location) => {
        if (!location || controller.signal.aborted || generationRef.current !== generation
            || actorRef.current !== requestedActor || getFileItemIdFromPath() !== requestedItemId) return;
        if (!location?.boardId || !['owner', 'shared'].includes(location.namespace)
            || !['file', 'document'].includes(location.itemType)) throw new Error('This item link is not available.');
        const resolved = {
          itemId: requestedItemId,
          phase: 'waiting',
          error: '',
          location: { boardId: location.boardId, namespace: location.namespace, containerId: location.containerId || null, section: location.section || 'canvas', itemType: location.itemType },
          attempts: request.attempts || 0,
          direct: request.direct !== false,
          pushed: request.pushed === true,
          returnPath: request.returnPath || null,
          actorKey: requestedActor
        };
        setRequest(resolved);
        setSharedBoardMode(location.namespace === 'shared');
        setCurrentBoardId(location.boardId);
        setFileRouteActorKey(requestedActor);
        setBoardDataEnabled(true);
      })
      .catch((error) => {
        if (controller.signal.aborted || generationRef.current !== generation) return;
        const message = [403, 404].includes(error?.status)
          ? 'This file is not available.'
          : error?.message || 'This file link is not available.';
        setRequest((current: any) => current?.itemId === requestedItemId
          ? { ...current, phase: 'error', error: message, actorKey: requestedActor }
          : current);
      });
    return () => controller.abort();
  }, [actorKey, authState, operationCoordinator, request, setBoardDataEnabled, setCurrentBoardId, setFileRouteActorKey, setOverlayOpen, setSharedBoardMode, stateRef]);

  useEffect(() => {
    if (!request || request.phase !== 'waiting' || !request.location) return;
    if (loadError && loadErrorBoardId === request.location.boardId) {
      // Stop the preview when the current board reports loss of access.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRequest((current: any) => current?.itemId === request.itemId
          ? { ...current, phase: 'error', error: 'This item is no longer available. It may have moved or access changed.' }
        : current);
      return;
    }
    if (!boardLoaded) return;
    const isTargetBoardLoaded = loadedBoardKey === (request.location.namespace === 'shared'
      ? `shared:${request.location.boardId}`
      : request.location.boardId)
      || (request.location.namespace === 'owner' && currentBoardId === 'home' && stableBoardId === request.location.boardId && loadedBoardKey === 'home');
    if (!isTargetBoardLoaded) return;
    const found: any = findFile(allItems, request.itemId);
    const expectedType = request.location.itemType || 'file';
    if (found?.item?.type === expectedType && (expectedType === 'document' || found.item.data?.attachmentId)
        && found.containerId === request.location.containerId) {
      // The loaded board is the source of truth for the live file reference.
      setRequest((current: any) => current?.itemId === request.itemId && current.phase === 'waiting'
        ? { ...current, phase: 'open', error: '', attempts: 0, location: { ...current.location, section: found.section } }
        : current);
      return;
    }
    if ((request.attempts || 0) < 2) {
      refreshBoard?.().catch(() => {});
      // The element may have moved while its location was resolving.
      setRequest((current: any) => current?.itemId === request.itemId
        ? { ...current, phase: 'resolving', attempts: (current.attempts || 0) + 1 }
        : current);
    } else {
      // Do not leave the modal waiting after the bounded move retries.
      setRequest((current: any) => current?.itemId === request.itemId
        ? { ...current, phase: 'error', error: 'This item is no longer available. It may have moved or been removed.' }
        : current);
    }
  }, [allItems, boardLoaded, currentBoardId, loadError, loadErrorBoardId, loadedBoardKey, refreshBoard, request, stableBoardId]);

  useEffect(() => {
    if (request?.phase !== 'open' || !request.location) return;
    const isTargetBoardLoaded = loadedBoardKey === (request.location.namespace === 'shared'
      ? `shared:${request.location.boardId}`
      : request.location.boardId)
      || (request.location.namespace === 'owner' && currentBoardId === 'home' && stableBoardId === request.location.boardId && loadedBoardKey === 'home');
    if ((loadError && loadErrorBoardId === request.location.boardId) || (boardLoaded && !isTargetBoardLoaded)) {
      // Re-resolve after access or board identity changes.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRequest((current: any) => current?.itemId === request.itemId
        ? { ...current, phase: 'resolving', location: null, attempts: Math.min(2, (current.attempts || 0) + 1) }
        : current);
      return;
    }
    const currentFound = findFile(allItems, request.itemId);
    if (boardLoaded && (!currentFound || currentFound.containerId !== request.location.containerId
        || currentFound.item?.type !== (request.location.itemType || 'file')) && (request.attempts || 0) < 2) {
      refreshBoard?.().catch(() => {});
      // A live move requires a fresh authorized location lookup.
      setRequest((current: any) => current?.itemId === request.itemId
        ? { ...current, phase: 'resolving', location: null, attempts: (current.attempts || 0) + 1 }
        : current);
    } else if (boardLoaded && (!currentFound || currentFound.containerId !== request.location.containerId
        || currentFound.item?.type !== (request.location.itemType || 'file'))) {
      // Stop after two location refreshes.
      setRequest((current: any) => current?.itemId === request.itemId
        ? { ...current, phase: 'error', error: 'This file is no longer available. It may have moved or been removed.' }
        : current);
    }
  }, [allItems, boardLoaded, currentBoardId, loadError, loadErrorBoardId, loadedBoardKey, refreshBoard, request, stableBoardId]);

  const openFile = useCallback(async (item: any, event: any, retryLocal = false) => {
    const currentRequest: any = requestRef.current;
    const isLocalRetry = retryLocal && !isFilePreviewPath() && currentRequest?.itemId === item?.id
      && currentRequest.phase === 'error' && currentRequest.direct === false && currentRequest.pushed === false;
    const isDocument = item?.type === 'document';
    if (openingRef.current || (currentRequest && !isLocalRetry) || !['file', 'document'].includes(item?.type) || !item.id
        || (!isDocument && !item.data?.attachmentId) || !authState || authState === false) return false;
    const current = stateRef.current;
    if (!current?.boardKey || !boardLoaded) return false;
    const sourceKey = current.boardKey;
    const sourceActor = current.actorIdentity;
    const sourceScope = `${sourceActor || ''}\u0000${current.namespace || 'owner'}\u0000${current.stableBoardId || current.boardKey}`;
    const sourcePath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const attachmentId = isDocument ? null : item.data.attachmentId;
    const returnPath = safeReturnPath(sourcePath);
    const routeGeneration = ++generationRef.current;
    returnFocusRef.current = event?.currentTarget || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    openingRef.current = true;
    let navigationTicket;
    try {
      navigationTicket = prepareNavigation ? await prepareNavigation() : true;
      const latestScope = stateRef.current;
      const canLeave = Boolean(navigationTicket) && (!isNavigationCurrent || isNavigationCurrent(navigationTicket))
          && Boolean(latestScope) && latestScope.boardKey === sourceKey
          && latestScope.actorIdentity === sourceActor && actorRef.current === sourceActor
          && `${window.location.pathname}${window.location.search}${window.location.hash}` === sourcePath;
      if (!canLeave) {
        openingRef.current = false;
        return false;
      }
    } catch {
      openingRef.current = false;
      return false;
    }
    setOverlayOpen(true);
    setRequest({ itemId: item.id, actorKey: sourceActor, phase: 'flushing', error: '', location: null, attempts: 0, direct: false, returnPath, pushed: false });
    try {
      await operationCoordinator.flush();
      const latest = stateRef.current;
      if (!latest || latest.boardKey !== sourceKey || latest.actorIdentity !== sourceActor
          || `${latest.actorIdentity || ''}\u0000${latest.namespace || 'owner'}\u0000${latest.stableBoardId || latest.boardKey}` !== sourceScope
          || `${window.location.pathname}${window.location.search}${window.location.hash}` !== sourcePath
          || generationRef.current !== routeGeneration || actorRef.current !== sourceActor
          || (isNavigationCurrent && !isNavigationCurrent(navigationTicket))
          || (requestRef.current && requestRef.current.itemId !== item.id)) {
        return false;
      }
      const confirmed = operationCoordinator.getBoard(sourceKey)?.payload?.items || latest.confirmedAllItems || [];
      const live: any = findFile(confirmed, item.id);
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending || live?.item?.type !== item.type
          || (!isDocument && live.item.data?.attachmentId !== attachmentId)) {
        throw new Error(operationCoordinator.error || 'Save this item before opening its link.');
      }
      const path = getFilePreviewPath(item.id);
      if (!path) throw new Error('This file link is not available.');
      const returnState = {
        itemId: item.id,
        location: { boardId: latest.stableBoardId || currentBoardId, namespace: latest.namespace || (sharedBoardMode ? 'shared' : 'owner'), containerId: live.containerId, section: live.section, itemType: item.type },
        returnPath,
        actorKey: sourceActor
      };
      pushWorkspaceHistoryEntry(path, { milaboardFilePreview: returnState });
      onHistoryCommit?.();
      onNavigationComplete?.();
      setRequest({ itemId: item.id, actorKey: sourceActor, phase: 'waiting', error: '', location: returnState.location, attempts: 0, direct: false, returnPath, pushed: true });
      setFileRouteActorKey(sourceActor);
      setBoardDataEnabled(true);
      return true;
    } catch (error: any) {
      if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== sourcePath || actorRef.current !== sourceActor || generationRef.current !== routeGeneration) return false;
      setRequest({ itemId: item.id, actorKey: sourceActor, phase: 'error', error: error?.message || 'The item could not be opened.', location: null, attempts: 0, direct: false, returnPath, pushed: false });
      return false;
    } finally {
      openingRef.current = false;
    }
  }, [authState, boardLoaded, currentBoardId, isNavigationCurrent, onHistoryCommit, onNavigationComplete, operationCoordinator, prepareNavigation, setBoardDataEnabled, setFileRouteActorKey, setOverlayOpen, sharedBoardMode, stateRef]);

  const closeFile = useCallback(() => {
    if (!requestRef.current) return;
    generationRef.current += 1;
    const currentRequest: any = requestRef.current;
    const onPreviewRoute = isFilePreviewPath();
    const historyRoute = routeFromState(window.history.state);
    const matchingReturnPath = Boolean(safeReturnPath(currentRequest.returnPath)
      && historyRoute?.itemId === currentRequest.itemId && historyRoute?.actorKey === actorKey);
    if ((currentRequest.pushed || historyRoute?.itemId === currentRequest.itemId)
        && matchingReturnPath) {
      window.history.back();
      return;
    }
    if (!currentRequest.pushed && currentRequest.returnPath && !onPreviewRoute) {
      replaceWorkspaceHistoryEntry(currentRequest.returnPath, { milaboardFilePreview: undefined });
      onHistoryCommit?.();
      setRequest(null);
      setOverlayOpen(false);
      setBoardDataEnabled(true);
      setFileRouteActorKey(null);
      return;
    }
    const location = actorKey && currentRequest.actorKey === actorKey ? currentRequest.location : null;
    const validLocation = location?.boardId && ['owner', 'shared'].includes(location.namespace) ? location : null;
    const path = onPreviewRoute && !validLocation && !matchingReturnPath
      ? getBoardPathForId('home', boardTitle, homeBoardId)
      : validLocation?.namespace === 'shared'
        ? getSharedBoardPath(validLocation.boardId)
        : getBoardPathForId(validLocation?.boardId || currentBoardId, boardTitle, homeBoardId);
    replaceWorkspaceHistoryEntry(path || '/', { milaboardFilePreview: undefined });
    onHistoryCommit?.();
    setRequest(null);
    setOverlayOpen(false);
    setBoardDataEnabled(true);
    setFileRouteActorKey(null);
  }, [actorKey, boardTitle, currentBoardId, homeBoardId, onHistoryCommit, setBoardDataEnabled, setFileRouteActorKey, setOverlayOpen]);

  const retry = useCallback(() => {
    const current: any = requestRef.current;
    if (!current) return;
    if (current.direct === false && !current.pushed && !isFilePreviewPath()) {
      const foundLocal: any = findFile(stateRef.current?.allItems, current.itemId);
      if (['file', 'document'].includes(foundLocal?.item?.type)) void openFile(foundLocal.item, null, true);
      else setRequest({ ...current, phase: 'error', error: 'This item is no longer available on this board.' });
      return;
    }
    setOverlayOpen(true);
    setBoardDataEnabled(false);
    setRequest({ ...current, phase: 'resolving', error: '', attempts: 0 });
  }, [openFile, setBoardDataEnabled, setOverlayOpen, stateRef]);

  const handlePopState = useCallback((historyState: any) => {
    generationRef.current += 1;
    if (isFilePreviewPath()) {
      const itemId = getFileItemIdFromPath();
      if (!itemId) {
        setRequest({ itemId: null, actorKey, phase: 'error', error: 'This file link is not available.', location: null, attempts: 0, direct: true });
        setBoardDataEnabled(false);
        setFileRouteActorKey(null);
        setOverlayOpen(true);
        return true;
      }
      const stored = routeFromState(historyState);
      setRequest({ itemId, actorKey, phase: 'resolving', error: '', location: null, attempts: 0, direct: true, returnPath: stored?.itemId === itemId && stored.actorKey === actorKey ? safeReturnPath(stored.returnPath) : null, pushed: false });
      setBoardDataEnabled(false);
      setFileRouteActorKey(null);
      setOverlayOpen(true);
      return true;
    }
    if (requestRef.current) setRequest(null);
    setBoardDataEnabled(true);
    setFileRouteActorKey(null);
    setOverlayOpen(false);
    return false;
  }, [actorKey, setBoardDataEnabled, setFileRouteActorKey, setOverlayOpen]);

  const dismissForNavigation = useCallback(() => {
    generationRef.current += 1;
    setRequest(null);
    setBoardDataEnabled(true);
    setFileRouteActorKey(null);
    setOverlayOpen(false);
  }, [setBoardDataEnabled, setFileRouteActorKey, setOverlayOpen]);

  const images = useMemo(() => {
    // Measurements can change without replacing the item data.
    void geometryVersion;
    return request?.phase === 'open' ? getOrderedBoardImages(allItems, boardAttachments, getItemDimensions) : [];
  }, [allItems, boardAttachments, geometryVersion, getItemDimensions, request?.phase]);

  const navigateImage = useCallback((direction: any) => {
    const currentRequest = requestRef.current;
    const live = stateRef.current;
    if (!currentRequest || currentRequest.phase !== 'open' || !currentRequest.location || !live?.boardLoaded
      || live.actorIdentity !== actorKey || live.stableBoardId !== currentRequest.location.boardId) return;
    const currentImages = live.allItems === allItems ? images : getOrderedBoardImages(live.allItems, boardAttachments, getItemDimensions);
    const target = getAdjacentImage(currentImages, currentRequest.itemId, direction);
    if (!target) return;
    const foundTarget = findFile(live.allItems, target.id);
    const path = getFilePreviewPath(target.id);
    if (!foundTarget || !path) return;
    const location = { ...currentRequest.location, containerId: foundTarget.containerId, section: foundTarget.section, itemType: 'file' };
    const historyState = { itemId: target.id, location, returnPath: currentRequest.returnPath, actorKey };
    replaceWorkspaceHistoryEntry(path, { ...window.history.state, milaboardFilePreview: historyState });
    onHistoryCommit?.();
    setRequest({ ...currentRequest, itemId: target.id, location, error: '' });
  }, [actorKey, allItems, boardAttachments, getItemDimensions, images, onHistoryCommit, stateRef]);

  const visibleRequest = request?.actorKey && request.actorKey !== actorKey ? null : request;
  const location = visibleRequest?.location;
  const expectedLoadedKey = location?.namespace === 'shared' ? `shared:${location.boardId}` : location?.boardId;
  const isLoadedIdentity = !location || loadedBoardKey === expectedLoadedKey
    || (location.namespace === 'owner' && currentBoardId === 'home' && stableBoardId === location.boardId && loadedBoardKey === 'home');
  const isCurrentScope = Boolean(location && actorKey === visibleRequest?.actorKey && boardLoaded
    && stableBoardId === location.boardId && isLoadedIdentity);
  const found = visibleRequest?.phase === 'open' && isCurrentScope ? findFile(allItems, visibleRequest.itemId) : null;
  const isDocument = found?.item?.type === 'document' || visibleRequest?.location?.itemType === 'document';
  const attachment = found?.item?.data?.attachmentId ? boardAttachments?.[found.item.data.attachmentId] || null : null;
  const canNavigateImage = Boolean(found && getAdjacentImage(images, found.item.id, 1));
  const error = visibleRequest?.error || (visibleRequest?.phase === 'open' && isCurrentScope && isDocument && found?.item?.type !== 'document'
    ? 'This document is no longer available. Reload the board and try again.'
    : visibleRequest?.phase === 'open' && isCurrentScope && !isDocument && !attachment
      ? 'File details are not available. Reload the board and try again.'
      : '');

  return {
    request: visibleRequest,
    attachment,
    item: found?.item || null,
    document: found?.item?.type === 'document' ? found.item : null,
    isDocument,
    containerId: found?.containerId || null,
    section: found?.section || location?.section || null,
    title: found?.item?.data?.title || attachment?.name || 'File',
    path: location ? attachmentBasePath(location.namespace, location.boardId) : '',
    scopeKey: location ? `${visibleRequest?.actorKey || ''}\u0000${location.namespace}\u0000${location.boardId}\u0000${isDocument ? 'document' : 'file'}:${found?.item?.id || visibleRequest?.itemId || ''}\u0000${attachment?.id || ''}` : '',
    error,
    returnFocusRef,
    enabled: !request || request.phase === 'waiting' || request.phase === 'open',
    isOpen: Boolean(visibleRequest),
    openFile,
    closeFile,
    retry,
    canNavigateImage,
    navigateImage,
    handlePopState,
    dismissForNavigation
  };
}
