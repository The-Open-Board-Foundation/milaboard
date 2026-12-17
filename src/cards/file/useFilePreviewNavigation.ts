import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../frontend/lib/api';
import { FILE_PREVIEW_PREFIX } from '../../shared/config/routes';
import { getBoardPathForId, getFileItemIdFromPath, getFilePreviewPath, getSharedBoardPath, isFilePreviewPath } from '../../frontend/lib/routes';
import { attachmentBasePath } from './attachmentTransport';
import { getAdjacentImage, getOrderedBoardImages } from './imageNavigation';
import { pushWorkspaceHistoryEntry, replaceWorkspaceHistoryEntry } from '../../frontend/lib/workspaceHistory';
import { elementPath } from '../../shared/api/routes';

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

function readInitialRequest() {
  const initialRoute = isFilePreviewPath();
  const initialId = initialRoute ? getFileItemIdFromPath() : null;
  const initialHistoryRoute = initialRoute ? routeFromState(window.history.state) : null;
  const initialReturnPath = initialHistoryRoute?.itemId === initialId
    ? safeReturnPath(initialHistoryRoute.returnPath)
    : null;
  return initialRoute
    ? { itemId: initialId, actorKey: initialHistoryRoute?.actorKey || null, phase: initialId ? 'resolving' : 'error', error: initialId ? '' : 'This file link is not available.', location: null as any, attempts: 0, direct: true, returnPath: initialReturnPath }
    : null;
}

function matchesLoadedBoard(location: any, currentBoardId: string, stableBoardId: string, loadedBoardKey: string) {
  const expectedKey = location.namespace === 'shared' ? `shared:${location.boardId}` : location.boardId;
  return loadedBoardKey === expectedKey || (location.namespace === 'owner'
    && currentBoardId === 'home' && stableBoardId === location.boardId && loadedBoardKey === 'home');
}

function matchesFileLocation(found: ReturnType<typeof findFile>, location: any) {
  return found?.item?.type === (location.itemType || 'file') && found?.containerId === location.containerId;
}

function readWorkspacePath() {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function previewSourceScope(source: any) {
  return `${source.actorIdentity || ''}\u0000${source.namespace || 'owner'}\u0000${source.stableBoardId || source.boardKey}`;
}

function isLocalPreviewRetry(retry: boolean, request: any, item: any) {
  return retry && !isFilePreviewPath() && request?.itemId === item?.id
    && request.phase === 'error' && request.direct === false && request.pushed === false;
}

function isPreviewableItem(item: any) {
  return ['file', 'document'].includes(item?.type) && item.id && (item.type === 'document' || item.data?.attachmentId);
}

function hasPreviewReturnPath(request: any, historyRoute: any, actorKey: string) {
  return Boolean(safeReturnPath(request.returnPath) && historyRoute?.itemId === request.itemId
    && historyRoute?.actorKey === actorKey);
}

function shouldReturnThroughHistory(request: any, historyRoute: any, matchingReturnPath: boolean) {
  return (request.pushed || historyRoute?.itemId === request.itemId) && matchingReturnPath;
}

function previewExitPath(location: any, onPreviewRoute: boolean, matchingReturnPath: boolean, boardId: string, boardTitle: string, homeBoardId: string) {
  const validLocation = location?.boardId && ['owner', 'shared'].includes(location.namespace) ? location : null;
  if (onPreviewRoute && !validLocation && !matchingReturnPath) return getBoardPathForId('home', boardTitle, homeBoardId);
  if (validLocation?.namespace === 'shared') return getSharedBoardPath(validLocation.boardId);
  return getBoardPathForId(validLocation?.boardId || boardId, boardTitle, homeBoardId);
}

function isPreviewScopeCurrent(location: any, request: any, actorKey: string, boardLoaded: boolean, currentBoardId: string, stableBoardId: string, loadedBoardKey: string) {
  return Boolean(location && actorKey === request?.actorKey && boardLoaded && stableBoardId === location.boardId
    && matchesLoadedBoard(location, currentBoardId, stableBoardId, loadedBoardKey));
}

function previewError(request: any, isCurrentScope: boolean, isDocument: boolean, item: any, attachment: any) {
  if (request?.error) return request.error;
  if (request?.phase !== 'open' || !isCurrentScope) return '';
  if (isDocument && item?.type !== 'document') return 'This document is no longer available. Reload the board and try again.';
  if (!isDocument && !attachment) return 'File details are not available. Reload the board and try again.';
  return '';
}

function previewScopeKey(request: any, location: any, item: any, isDocument: boolean, attachment: any) {
  if (!location) return '';
  const kind = isDocument ? 'document' : 'file';
  const id = item?.id || request?.itemId || '';
  return `${request?.actorKey || ''}\u0000${location.namespace}\u0000${location.boardId}\u0000${kind}:${id}\u0000${attachment?.id || ''}`;
}

function previewFileFields(found: ReturnType<typeof findFile>, location: any, item: any, attachment: any) {
  return {
    containerId: found?.containerId || null,
    section: found?.section || location?.section || null,
    title: item?.data?.title || attachment?.name || 'File',
    path: location ? attachmentBasePath(location.namespace, location.boardId) : ''
  };
}

function describePreview(request: any, location: any, found: ReturnType<typeof findFile>, boardAttachments: any, images: any[], isCurrentScope: boolean) {
  const item = found?.item || null;
  const isDocument = item?.type === 'document' || location?.itemType === 'document';
  const attachmentId = item?.data?.attachmentId;
  const attachment = attachmentId ? boardAttachments?.[attachmentId] || null : null;
  return {
    request,
    attachment,
    item,
    document: item?.type === 'document' ? item : null,
    isDocument,
    ...previewFileFields(found, location, item, attachment),
    scopeKey: previewScopeKey(request, location, item, isDocument, attachment),
    error: previewError(request, isCurrentScope, isDocument, item, attachment),
    canNavigateImage: Boolean(found && getAdjacentImage(images, found.item.id, 1))
  };
}

function getPreviewPresentation(request: any, actorKey: string, boardLoaded: boolean, currentBoardId: string, stableBoardId: string, loadedBoardKey: string, allItems: any[], boardAttachments: any, images: any[]) {
  const visibleRequest = request?.actorKey && request.actorKey !== actorKey ? null : request;
  const location = visibleRequest?.location;
  const isCurrentScope = isPreviewScopeCurrent(location, visibleRequest, actorKey, boardLoaded, currentBoardId, stableBoardId, loadedBoardKey);
  const found = visibleRequest?.phase === 'open' && isCurrentScope ? findFile(allItems, visibleRequest.itemId) : null;
  return {
    ...describePreview(visibleRequest, location, found, boardAttachments, images, isCurrentScope),
    enabled: !request || request.phase === 'waiting' || request.phase === 'open',
    isOpen: Boolean(visibleRequest)
  };
}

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
  const initialRequest = readInitialRequest();
  const [request, setRequest] = useState<any>(() => initialRequest);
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
    replaceWorkspaceHistoryEntry(readWorkspacePath(), { milaboardFilePreview: undefined });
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
      const isSourceStillCurrent = (latest: any) => (!sourceBoardKey || latest?.boardKey === sourceBoardKey)
        && latest?.actorIdentity === sourceActor;
      if ((source?.boardLoaded && sourceBoardKey) || operationCoordinator.hasPending) {
        await operationCoordinator.flush();
        if (controller.signal.aborted || generationRef.current !== generation) return;
        const latest = stateRef.current;
        if (!isSourceStillCurrent(latest)) return null;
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
    const isTargetBoardLoaded = matchesLoadedBoard(request.location, currentBoardId, stableBoardId, loadedBoardKey);
    if (!isTargetBoardLoaded) return;
    const found: any = findFile(allItems, request.itemId);
    if (matchesFileLocation(found, request.location) && isPreviewableItem(found?.item)) {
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
    const isTargetBoardLoaded = matchesLoadedBoard(request.location, currentBoardId, stableBoardId, loadedBoardKey);
    if ((loadError && loadErrorBoardId === request.location.boardId) || (boardLoaded && !isTargetBoardLoaded)) {
      // Re-resolve after access or board identity changes.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRequest((current: any) => current?.itemId === request.itemId
        ? { ...current, phase: 'resolving', location: null, attempts: Math.min(2, (current.attempts || 0) + 1) }
        : current);
      return;
    }
    const currentFound = findFile(allItems, request.itemId);
    if (!boardLoaded || matchesFileLocation(currentFound, request.location)) return;
    if ((request.attempts || 0) < 2) {
      refreshBoard?.().catch(() => {});
      // A live move requires a fresh authorized location lookup.
      setRequest((current: any) => current?.itemId === request.itemId
        ? { ...current, phase: 'resolving', location: null, attempts: (current.attempts || 0) + 1 }
        : current);
    } else {
      // Stop after two location refreshes.
      setRequest((current: any) => current?.itemId === request.itemId
        ? { ...current, phase: 'error', error: 'This file is no longer available. It may have moved or been removed.' }
        : current);
    }
  }, [allItems, boardLoaded, currentBoardId, loadError, loadErrorBoardId, loadedBoardKey, refreshBoard, request, stableBoardId]);

  const openFile = useCallback(async (item: any, event: any, retryLocal = false) => {
    const getOpeningSource = () => {
      const currentRequest = requestRef.current;
      if (openingRef.current || (currentRequest && !isLocalPreviewRetry(retryLocal, currentRequest, item))
        || !isPreviewableItem(item) || !authState) return null;
      const current = stateRef.current;
      return current?.boardKey && boardLoaded ? current : null;
    };
    const current = getOpeningSource();
    if (!current) return false;
    const isDocument = item.type === 'document';
    const sourceKey = current.boardKey;
    const sourceActor = current.actorIdentity;
    const sourceScope = previewSourceScope(current);
    const sourcePath = readWorkspacePath();
    const attachmentId = isDocument ? null : item.data.attachmentId;
    const returnPath = safeReturnPath(sourcePath);
    const routeGeneration = ++generationRef.current;
    returnFocusRef.current = event?.currentTarget || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const isSameActorAndPath = () => actorRef.current === sourceActor && readWorkspacePath() === sourcePath;
    const isSameRoute = () => isSameActorAndPath() && generationRef.current === routeGeneration;
    const isTicketCurrent = (ticket: any) => !isNavigationCurrent || isNavigationCurrent(ticket);
    const canLeave = (ticket: any) => {
      const latest = stateRef.current;
      return Boolean(ticket) && isTicketCurrent(ticket) && latest
        && latest.boardKey === sourceKey && latest.actorIdentity === sourceActor && isSameActorAndPath();
    };
    const canOpenAfterFlush = (latest: any, ticket: any) => latest?.boardKey === sourceKey
      && latest.actorIdentity === sourceActor && previewSourceScope(latest) === sourceScope
      && isSameRoute() && isTicketCurrent(ticket)
      && (!requestRef.current || requestRef.current.itemId === item.id);
    const readConfirmedFile = (latest: any) => {
      const confirmed = operationCoordinator.getBoard(sourceKey)?.payload?.items || latest.confirmedAllItems || [];
      const live = findFile(confirmed, item.id);
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending || !live || live.item?.type !== item.type
          || (!isDocument && live.item.data?.attachmentId !== attachmentId)) {
        throw new Error(operationCoordinator.error || 'Save this item before opening its link.');
      }
      return live;
    };
    const resolveReturnLocation = (latest: any, live: any) => ({
      boardId: latest.stableBoardId || currentBoardId,
      namespace: latest.namespace || (sharedBoardMode ? 'shared' : 'owner'),
      containerId: live.containerId,
      section: live.section,
      itemType: item.type
    });
    const commitFileRoute = (latest: any, live: any) => {
      const path = getFilePreviewPath(item.id);
      if (!path) throw new Error('This file link is not available.');
      const returnState = {
        itemId: item.id,
        location: resolveReturnLocation(latest, live),
        returnPath,
        actorKey: sourceActor
      };
      pushWorkspaceHistoryEntry(path, { milaboardFilePreview: returnState });
      onHistoryCommit?.();
      onNavigationComplete?.();
      setRequest({ itemId: item.id, actorKey: sourceActor, phase: 'waiting', error: '', location: returnState.location, attempts: 0, direct: false, returnPath, pushed: true });
      setFileRouteActorKey(sourceActor);
      setBoardDataEnabled(true);
    };
    const reportOpenError = (error: any) => {
      setRequest({ itemId: item.id, actorKey: sourceActor, phase: 'error', error: error?.message || 'The item could not be opened.', location: null, attempts: 0, direct: false, returnPath, pushed: false });
    };
    openingRef.current = true;
    let navigationTicket;
    try {
      navigationTicket = prepareNavigation ? await prepareNavigation() : true;
      if (!canLeave(navigationTicket)) {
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
      if (!canOpenAfterFlush(latest, navigationTicket)) return false;
      const live = readConfirmedFile(latest);
      commitFileRoute(latest, live);
      return true;
    } catch (error: any) {
      if (isSameRoute()) reportOpenError(error);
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
    const matchingReturnPath = hasPreviewReturnPath(currentRequest, historyRoute, actorKey);
    if (shouldReturnThroughHistory(currentRequest, historyRoute, matchingReturnPath)) {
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
    const path = previewExitPath(location, onPreviewRoute, matchingReturnPath, currentBoardId, boardTitle, homeBoardId);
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

  return {
    ...getPreviewPresentation(request, actorKey, boardLoaded, currentBoardId, stableBoardId, loadedBoardKey, allItems, boardAttachments, images),
    returnFocusRef,
    openFile,
    closeFile,
    retry,
    navigateImage,
    handlePopState,
    dismissForNavigation
  };
}
