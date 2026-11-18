import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { resolveBoardBackground } from '../../../shared/domain/boardBackground';
import { Download, Grid2X2, Loader2, Lock, X } from 'lucide-react';
import BoardCanvas from '../../components/BoardCanvas';
import UnsortedPanel from '../../components/UnsortedPanel';
import NoteContentView from '../notes/NoteContentView';
import { NoteEditingProvider } from '../notes/NoteEditingContext';
import { BoardLinkPresentationContext } from '../notes/boardLinkMetadata';
import { SECTION_CANVAS, SECTION_UNSORTED, selectSectionItems } from '../../../shared/domain/itemSections';
import { useCanvasViewport } from '../canvas/useCanvasViewport';
import { useTheme } from '../../hooks/useTheme';
import PublicPasswordPrompt from './PublicPasswordPrompt';
import ImageViewerContent from '../files/ImageViewerContent';
import ImageNavigationControls from '../files/ImageNavigationControls';
import { getAdjacentImage, getOrderedBoardImages, imageNavigationKey } from '../files/imageNavigation';
import { useImageBackgroundClose } from '../files/useImageBackgroundClose';
import { useImageViewerChrome } from '../files/useImageViewerChrome';
import { FileCardActionsContext } from '../files/FileCardActionsContext';
import { isRasterImageMime } from '../files/rasterImageUtils';
import { attachmentPdfPreviewUrl, isPdfAttachment } from '../files/attachmentTransport';
import LinkLabelProvider from '../labels/LinkLabelProvider';
import { useAuth } from '../../hooks/useAuth';
import useOwnerPreviewFeedback from './OwnerPreviewFeedback';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const BOARD_ID = /^[0-9A-Za-z_-]{1,128}$/;
const EMPTY_SET = new Set<any>();
const errorText = 'This public board is unavailable. Its link may be invalid or disabled.';
const PASSWORD_REQUIRED = 'PUBLIC_LINK_PASSWORD_REQUIRED';
const PASSWORD_INCORRECT = 'PUBLIC_LINK_PASSWORD_INCORRECT';
const PdfCanvasPreview = lazy(() => import('../files/PdfCanvasPreview'));
const findFileItem = (items: any, itemId: any) => {
  for (const item of Array.isArray(items) ? items : []) {
    if (item?.id === itemId && item.type === 'file') return item;
    if (item?.type === 'column') {
      const directNested = (Array.isArray(item.data?.cards) ? item.data.cards : [])
        .find((card: any) => card?.id === itemId && card.type === 'file');
      if (directNested) return { ...directNested, columnId: item.id };
      const nested: any = findFileItem(item.data?.cards, itemId);
      if (nested) return nested;
    }
  }
  return null;
};

function routeInfo(pathname: any, mode: any) {
  const detailMatch = mode === 'public' ? pathname.match(/^\/publish\/([^/]+)\/e\/([^/]+)\/([^/]+)\/?$/) : null;
  if (detailMatch) {
    if (!TOKEN.test(detailMatch[1]) || !BOARD_ID.test(detailMatch[2]) || !BOARD_ID.test(detailMatch[3])) return null;
    return { mode, token: detailMatch[1], boardId: detailMatch[2], detailItemId: detailMatch[3], path: pathname.replace(/\/$/, '') };
  }
  const match = mode === 'preview'
    ? pathname.match(/^\/publish-preview\/([^/]+)(?:\/([^/]+))?\/?$/)
    : pathname.match(/^\/publish\/([^/]+)(?:\/([^/]+))?\/?$/);
  if (!match || (mode === 'preview' ? !BOARD_ID.test(match[1]) : !TOKEN.test(match[1])) || (match[2] && !BOARD_ID.test(match[2]))) return null;
  return mode === 'preview'
    ? { mode, rootId: match[1], boardId: match[2] || null, path: pathname.replace(/\/$/, '') }
    : { mode, token: match[1], boardId: match[2] || null, path: pathname.replace(/\/$/, '') };
}

const boardPath = (route: any, boardId: any = null) => route.mode === 'preview'
  ? `/publish-preview/${encodeURIComponent(route.rootId)}${boardId && boardId !== route.rootId ? `/${encodeURIComponent(boardId)}` : ''}`
  : `/publish/${encodeURIComponent(route.token)}${boardId ? `/${encodeURIComponent(boardId)}` : ''}`;
const fileDetailPath = (route: any, boardId: any, itemId: any) => `/publish/${encodeURIComponent(route.token)}/e/${encodeURIComponent(boardId)}/${encodeURIComponent(itemId)}`;
const requestJson = async (path: any, signal: any) => {
  const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', signal, headers: { Accept: 'application/json' } });
  const data = await response.json().catch((): any => null);
  if (!response.ok) throw Object.assign(new Error(data?.error || 'unavailable'), { status: response.status, code: data?.code });
  return data;
};

const fetchRoutePayload = async (route: any, signal?: any) => {
  const root = await requestJson(route.mode === 'preview'
    ? `/api/boards/${encodeURIComponent(route.rootId)}/publish-preview`
    : `/api/public/${encodeURIComponent(route.token)}`, signal);
  let payload = root;
  const rootBoardId = route.mode === 'preview' ? route.rootId : root.boardId;
  if (route.boardId && route.boardId !== rootBoardId) {
    payload = await requestJson(route.mode === 'preview'
      ? `/api/boards/${encodeURIComponent(route.rootId)}/publish-preview/boards/${encodeURIComponent(route.boardId)}`
      : `/api/public/${encodeURIComponent(route.token)}/boards/${encodeURIComponent(route.boardId)}`, signal);
  }
  return { root, payload };
};

const requestPublicUnlock = async (token: any, password: any, signal: any) => {
  const response = await fetch(`/api/public/${encodeURIComponent(token)}/unlock`, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ password })
  });
  const data = await response.json().catch((): any => null);
  if (!response.ok) throw Object.assign(new Error(data?.error || 'Could not unlock this board.'), { status: response.status, code: data?.code });
  return data;
};

function DocumentPreview({ item, attachment, route, onClose, onPasswordRequired, returnFocusRef, canNavigateImage = false, onNavigateImage = undefined, showDownloadLinks = true }: any) {
  const [preview, setPreview] = useState<any>(null);
  const closeRef = useRef<any>(null);
  const { dialogRef, toolbarRef, zoomed, onZoomChange } = useImageViewerChrome();
  const isRaster = isRasterImageMime(attachment?.mimeType);
  const isPdf = isPdfAttachment(attachment);
  const imageBackgroundClose = useImageBackgroundClose(isRaster, onClose);
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    if (item?.type !== 'file' || isRaster || isPdf) return undefined;
    const controller = new AbortController();
    const path = `${route.mode === 'preview' ? `/api/boards/${encodeURIComponent(route.rootId)}/publish-preview/files` : `/api/public/${encodeURIComponent(route.token)}/files`}/${encodeURIComponent(item.id)}/preview`;
    fetch(path, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal, headers: { Accept: 'application/json' } })
      .then(async response => {
        const data = await response.json().catch((): any => null);
        if (!response.ok) throw Object.assign(new Error(data?.error || 'This file is unavailable.'), { status: response.status, code: data?.code });
        if (!controller.signal.aborted) setPreview(data);
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        if (route.mode === 'public' && error.code === PASSWORD_REQUIRED) {
          onPasswordRequired?.();
          return;
        }
        setPreview({ error: error.message || 'Preview is unavailable.' });
      });
    return () => controller.abort();
  }, [item?.id, item?.type, isRaster, isPdf, onPasswordRequired, route]);
  useEffect(() => () => { returnFocusRef?.current?.focus?.({ preventScroll: true }); }, [returnFocusRef]);
  const onKeyDown = (event: any) => {
    event.stopPropagation();
    if (imageNavigationKey(event, canNavigateImage, onNavigateImage)) return;
    if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
    if (event.key === 'Tab' && zoomed) { event.preventDefault(); return; }
    if (event.key !== 'Tab') return;
    const controls = [...(dialogRef.current?.querySelectorAll('a[href], button:not(:disabled)') || [])]
      .filter((element): boolean => element instanceof HTMLElement);
    if (!controls.length) return;
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  if (!item) return null;
  const isDocument = item.type === 'document';
  const downloadUrl = item.type === 'file' ? `${route.mode === 'preview' ? `/api/boards/${encodeURIComponent(route.rootId)}/publish-preview/files` : `/api/public/${encodeURIComponent(route.token)}/files`}/${encodeURIComponent(item.id)}` : '';
  const title = item.data?.title || (isDocument ? 'Document' : attachment?.name || 'File');
  return <div className={`fixed inset-0 z-[100] flex items-center justify-center ${isRaster ? 'bg-black/70' : 'bg-black/60 p-4'}`} role="presentation" onClick={onClose} onKeyDown={onKeyDown}>
    <section ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Preview ${title}`} className={isRaster ? 'mila-image-modal' : `flex ${isPdf ? 'h-[90vh] max-h-[90vh]' : 'max-h-[90vh]'} w-full max-w-4xl flex-col overflow-hidden rounded border shadow-xl`} style={isRaster ? undefined : { backgroundColor: 'var(--mila-surface)', color: 'var(--mila-note-text)' }} {...imageBackgroundClose}>
      <header ref={toolbarRef} inert={isRaster && zoomed} aria-hidden={isRaster && zoomed} className={isRaster ? 'mila-image-modal-toolbar' : 'flex items-center gap-3 border-b px-4 py-3'} style={isRaster ? { visibility: zoomed ? 'hidden' : 'visible' } : undefined}><h2 className={isRaster ? 'sr-only' : 'min-w-0 flex-1 truncate text-sm font-semibold'}>{title}</h2>
        {isRaster && <ImageNavigationControls canNavigate={canNavigateImage} onNavigate={onNavigateImage} />}
        {downloadUrl && showDownloadLinks && <a href={downloadUrl} download={title} referrerPolicy="no-referrer" aria-label="Download" className="flex items-center gap-1 rounded px-2 py-1 text-xs"><Download size={isRaster ? 18 : 14} />{!isRaster && 'Download'}</a>}
        <button ref={closeRef} type="button" aria-label="Close preview" onClick={onClose} className="rounded p-1"><X size={18} /></button></header>
      <div className={isRaster ? 'mila-image-modal-content' : `${isPdf ? 'min-h-0' : 'min-h-40'} flex-1 overflow-auto p-5`}>
        {isDocument ? <NoteContentView data={item.data} />
          : isPdf ? <Suspense fallback={<p role="status">Loading PDF viewer…</p>}><PdfCanvasPreview key={`${route.mode}:${route.path}:${item.id}:${attachment?.id || ''}`}
            url={attachmentPdfPreviewUrl(`${route.mode === 'preview' ? `/api/boards/${encodeURIComponent(route.rootId)}/publish-preview/files` : `/api/public/${encodeURIComponent(route.token)}/files`}`, item.id)}
            scopeKey={`${route.mode}:${route.path}:${item.id}:${attachment?.id || ''}`}
            onPasswordRequired={route.mode === 'public' ? onPasswordRequired : undefined}
          /></Suspense>
          : isRaster ? <ImageViewerContent
            item={item}
            url={downloadUrl}
            mimeType={attachment?.mimeType}
            identity={`${route.mode}:${route.path}:${item.id}:${attachment?.id || ''}`}
            title={title}
            onPasswordRequired={onPasswordRequired}
            onZoomChange={onZoomChange}
          />
          : preview?.error ? <p role="alert" className="text-red-600">{preview.error}</p>
            : !preview ? <p role="status">Loading file…</p>
              : preview.supported ? <><pre className="whitespace-pre-wrap break-words font-mono text-sm">{preview.text}</pre>{preview.truncated && <p className="mt-3 text-xs text-zinc-500">{showDownloadLinks ? 'Preview is shortened. Download the file to see the full content.' : 'Preview is shortened.'}</p>}</>
                : <p>{showDownloadLinks ? 'This file cannot be previewed here. Download it to open it.' : 'This file cannot be previewed here.'}</p>}
      </div>
    </section>
  </div>;
}

function PublicBoardViewerContent({ mode = 'public', authState = false }: any) {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const route: any = useMemo(() => routeInfo(pathname, mode), [pathname, mode]);
  const currentRouteRef = useRef(route);
  const [result, setResult] = useState<any>(null);
  const [previewItem, setPreviewItem] = useState<any>(null);
  const [selectedFileId, setSelectedFileId] = useState(null);
  const selectedIdSet = useMemo(() => selectedFileId ? new Set<any>([selectedFileId]) : EMPTY_SET, [selectedFileId]);
  const [nestedSelection, setNestedSelection] = useState<any>(null);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockMessage, setUnlockMessage] = useState('');
  const unlockControllerRef = useRef<any>(null);
  const ownerPreviewFlushRef = useRef<any>(null);
  const pendingDetailFocusId = useRef(null);
  const [unsortedOpenPath, setUnsortedOpenPath] = useState(null);
  const previewReturnFocus = useRef(null);
  const [dragging, setDragging] = useState<any>(null);
  const { boardRef, transform, setTransform, fitContent } = useCanvasViewport();
  const { theme } = useTheme('system');
  const loadedPath: any = result?.path === route?.path && result?.mode === route?.mode ? result : null;
  const payload = loadedPath?.payload || null;
  const detailItem = route?.detailItemId && payload?.boardId === route.boardId
    ? findFileItem(payload.items, route.detailItemId)
    : null;
  const allItems = payload?.items;
  const previewImages = useMemo(() => payload ? getOrderedBoardImages(payload.items, payload.attachments || {}) : [], [payload]);
  const items = useMemo(() => selectSectionItems(allItems || [], SECTION_CANVAS), [allItems]);
  const unsortedItems = useMemo(() => selectSectionItems(allItems || [], SECTION_UNSORTED), [allItems]);
  const isUnsortedOpen = route?.path === unsortedOpenPath;
  const rootId = route?.mode === 'preview' ? route.rootId : loadedPath?.root?.boardId;
  const showDownloadLinks = loadedPath?.root?.showDownloadLinks !== false;
  const basePath = route ? boardPath(route) : null;
  const publicPresentation = useMemo(() => payload ? ({
    mode: route.mode,
    token: route?.token,
    rootId,
    basePath,
    boardIds: new Set<any>([rootId, payload.boardId, ...(payload.breadcrumbs || []).map((board: any) => board.id), ...(payload.publicBoardIds || []), ...Object.keys(payload.childRevisions || {}), ...Object.keys(payload.childCounts || {})])
  }) : null, [payload, rootId, route, basePath]);
  const gridSize = 24;
  const previewActorId = route?.mode === 'preview' && authState && authState !== false
    && typeof authState.userId === 'string' ? authState.userId : null;
  const refreshPreviewPayload = useCallback(async () => {
    if (route?.mode !== 'preview') return false;
    const currentPath = route.path;
    const { root, payload: nextPayload } = await fetchRoutePayload(route);
    if (currentRouteRef.current?.path !== currentPath) return false;
    setResult({ path: currentPath, mode: route.mode, root, payload: nextPayload });
    return true;
  }, [route]);
  const ownerPreviewFeedback = useOwnerPreviewFeedback({
    actorId: previewActorId,
    route,
    payload,
    boardRef,
    transform,
    onSaved: refreshPreviewPayload
  });
  useLayoutEffect(() => {
    ownerPreviewFlushRef.current = route?.mode === 'preview' ? ownerPreviewFeedback.flushActiveDrawing : null;
  }, [route?.mode, ownerPreviewFeedback.flushActiveDrawing]);
  const flushPreviewDrawing = ownerPreviewFeedback.flushActiveDrawing;

  useEffect(() => {
    const onPopState = () => {
      ownerPreviewFlushRef.current?.();
      const nextPath = window.location.pathname;
      const nextRoute = routeInfo(nextPath, mode);
      const previousRoute = currentRouteRef.current;
      if (previousRoute?.detailItemId && nextRoute && !nextRoute.detailItemId
          && previousRoute.token === nextRoute.token
          && (!nextRoute.boardId || previousRoute.boardId === nextRoute.boardId)) {
        pendingDetailFocusId.current = previousRoute.detailItemId;
      }
      setPathname(nextPath);
      setPreviewItem(null);
      setUnlockBusy(false);
      setUnlockMessage('');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [mode]);

  useLayoutEffect(() => {
    currentRouteRef.current = route;
  }, [route]);

  useEffect(() => {
    const itemId = pendingDetailFocusId.current;
    if (!itemId || !loadedPath || loadedPath.path !== route?.path || route?.detailItemId) return;
    const item = [...(document.querySelectorAll('[data-board-item-id], [data-unsorted-item-id], [data-column-card-id]'))]
      .find(element => element.getAttribute('data-board-item-id') === itemId
        || element.getAttribute('data-unsorted-item-id') === itemId
        || element.getAttribute('data-column-card-id') === itemId);
    const target = item?.querySelector('button, a[href], [tabindex="0"]') || item?.closest('[data-unsorted-item-id]') || item;
    if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    pendingDetailFocusId.current = null;
  }, [loadedPath, route]);

  useEffect(() => {
    const prior = document.querySelector('meta[name="referrer"]');
    
    const metaPrior: HTMLMetaElement | null = prior instanceof HTMLMetaElement ? prior : null;
    const oldValue = metaPrior?.content;
    const meta = metaPrior || document.createElement('meta');
    meta.name = 'referrer';
    meta.content = 'no-referrer';
    if (!metaPrior) document.head.appendChild(meta);
    return () => {
      if (metaPrior) metaPrior.content = oldValue!;
      else meta.remove();
    };
  }, []);

  useEffect(() => {
    if (!route) return undefined;
    const controller = new AbortController();
    unlockControllerRef.current?.abort();
    unlockControllerRef.current = null;
    const load = async () => {
      try {
        const { root, payload } = await fetchRoutePayload(route, controller.signal);
        if (controller.signal.aborted) return;
        setResult({ path: route.path, mode: route.mode, root, payload });
      } catch (error: any) {
        if (controller.signal.aborted) return;
        if (route.mode === 'public' && error.code === PASSWORD_REQUIRED) {
          setResult({ path: route.path, mode: route.mode, locked: true });
          return;
        }
        setResult({ path: route.path, mode: route.mode, status: error.status, error: true });
      }
    };
    void load();
    return () => {
      controller.abort();
      unlockControllerRef.current?.abort();
      unlockControllerRef.current = null;
    };
  }, [route]);

  const unlockPublicBoard = useCallback(async (password: any) => {
    if (!route || route.mode !== 'public' || unlockControllerRef.current) return;
    const attemptRoute = route;
    const controller = new AbortController();
    unlockControllerRef.current = controller;
    setUnlockBusy(true);
    setUnlockMessage('');
    try {
      await requestPublicUnlock(attemptRoute.token, password, controller.signal);
      if (controller.signal.aborted || currentRouteRef.current?.path !== attemptRoute.path) return;
      const { root, payload } = await fetchRoutePayload(attemptRoute, controller.signal);
      if (controller.signal.aborted || currentRouteRef.current?.path !== attemptRoute.path) return;
      setResult({ path: attemptRoute.path, mode: attemptRoute.mode, root, payload });
    } catch (error: any) {
      if (controller.signal.aborted || currentRouteRef.current?.path !== attemptRoute.path) return;
      if (error.status === 404) {
        setResult({ path: attemptRoute.path, mode: attemptRoute.mode, status: 404, error: true });
        return;
      }
      if (error.status === 409) {
        try {
          const { root, payload } = await fetchRoutePayload(attemptRoute, controller.signal);
          if (controller.signal.aborted || currentRouteRef.current?.path !== attemptRoute.path) return;
          setResult({ path: attemptRoute.path, mode: attemptRoute.mode, root, payload });
          return;
        } catch (retryError: any) {
          if (controller.signal.aborted || currentRouteRef.current?.path !== attemptRoute.path) return;
          if (retryError.status === 404) {
            setResult({ path: attemptRoute.path, mode: attemptRoute.mode, status: 404, error: true });
            return;
          }
          setUnlockMessage(retryError.code === PASSWORD_REQUIRED
            ? 'The board is still locked. Try again.'
            : 'Could not open this board. Try again.');
          return;
        }
      }
      if (error.code === PASSWORD_INCORRECT) setUnlockMessage('That password did not work. Try again.');
      else if (error.status === 429) setUnlockMessage('Too many attempts. Wait before trying again.');
      else if (error.code === PASSWORD_REQUIRED) setUnlockMessage('The board is still locked. Try again.');
      else setUnlockMessage('Could not unlock this board. Try again.');
    } finally {
      if (currentRouteRef.current?.path === attemptRoute.path && unlockControllerRef.current === controller) {
        unlockControllerRef.current = null;
        setUnlockBusy(false);
      }
    }
  }, [route]);

  const onPasswordRequired = useCallback(() => {
    if (!route || route.mode !== 'public') return;
    setPreviewItem(null);
    setUnlockMessage('Enter the password to continue.');
    setResult({ path: route.path, mode: route.mode, locked: true });
  }, [route]);

  useEffect(() => {
    setTransform({ x: 0, y: 0, scale: 1 });
  }, [route?.mode, route?.token, route?.rootId, route?.boardId, setTransform]);

  useEffect(() => {
    const onKeyDown = (event: any) => {
      if (event.key.toLowerCase() !== 'z' || event.altKey || event.ctrlKey || event.metaKey
          || event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      fitContent(items, gridSize, 64);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fitContent, items]);

  const navigate = useCallback((boardId: any) => {
    if (!route || !payload) return;
    const inScope = boardId === loadedPath.root?.boardId || boardId === route.rootId
      || payload.breadcrumbs?.some((board: any) => board.id === boardId)
      || payload.publicBoardIds?.includes(boardId)
      || Object.hasOwn(payload.childRevisions || {}, boardId)
      || Object.hasOwn(payload.childCounts || {}, boardId);
    if (!inScope || !BOARD_ID.test(boardId)) return;
    if (payload.boardId === boardId) return;
    flushPreviewDrawing();
    const nextPath = boardPath(route, boardId === rootId ? null : boardId);
    window.history.pushState({}, '', nextPath);
    setPathname(nextPath);
    setPreviewItem(null);
    setUnlockBusy(false);
    setUnlockMessage('');
  }, [loadedPath, payload, route, rootId, flushPreviewDrawing]);

  const navigateParent = () => {
    const parent = payload?.breadcrumbs?.at(-2);
    if (!route || !loadedPath || !parent) return;
    flushPreviewDrawing();
    const nextPath = boardPath(route, parent.id === rootId ? null : parent.id);
    window.history.pushState({}, '', nextPath);
    setPathname(nextPath);
    setPreviewItem(null);
    setUnlockBusy(false);
    setUnlockMessage('');
  };

  const openFileDetail = (item: any, event: any) => {
    if (route?.mode !== 'public' || item?.type !== 'file' || !payload) return;
    event?.preventDefault?.();
    event?.stopPropagation?.();
    const sourcePath = boardPath(route, payload.boardId === rootId ? null : payload.boardId);
    const detailPath = fileDetailPath(route, payload.boardId, item.id);
    window.history.pushState({ milaboardPublicFileDetail: { sourcePath, detailPath, detailDepth: 0, openedFromBoard: true } }, '', detailPath);
    setPathname(detailPath);
    setPreviewItem(null);
    setUnlockBusy(false);
    setUnlockMessage('');
  };

  const closeFileDetail = () => {
    if (!route?.detailItemId) return;
    pendingDetailFocusId.current = route.detailItemId;
    const marker = window.history.state?.milaboardPublicFileDetail;
    const source: any = typeof marker?.sourcePath === 'string' ? routeInfo(marker.sourcePath, 'public') : null;
    if (marker?.detailPath === route.path && source?.token === route.token && !source.detailItemId) {
      if (marker.openedFromBoard === true && Number.isSafeInteger(marker.detailDepth) && marker.detailDepth >= 0) {
        window.history.go(-(marker.detailDepth + 1));
        return;
      }
      if (marker.openedFromBoard === false) {
        window.history.replaceState({}, '', marker.sourcePath);
        setPathname(marker.sourcePath);
        return;
      }
    }
    if (marker?.detailPath === route.path && source?.token === route.token && !source.detailItemId
        && marker.openedFromBoard === true) {
      window.history.back();
      return;
    }
    const nextPath = boardPath(route, route.boardId === rootId ? null : route.boardId);
    window.history.replaceState({}, '', nextPath);
    setPathname(nextPath);
  };

  const onReferenceGesture = useCallback((item: any, event: any, gesture: any) => {
    if (gesture !== 'doubleClick') return true;
    const childId = item.type === 'board' ? item.id : item.data?.targetBoardId;
    if (!childId || (!payload?.publicBoardIds?.includes(childId) && !Object.hasOwn(payload?.childRevisions || {}, childId) && !Object.hasOwn(payload?.childCounts || {}, childId) && !payload?.breadcrumbs?.some((board: any) => board.id === childId))) return true;
    event?.stopPropagation?.();
    navigate(childId);
    return true;
  }, [navigate, payload]);

  const onWheel = (event: any) => {
    event.preventDefault();
    const rect = boardRef.current?.getBoundingClientRect();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect?.height || 800 : 1;
    if (event.ctrlKey || event.metaKey) {
      const pointX = event.clientX - (rect?.left || 0);
      const pointY = event.clientY - (rect?.top || 0);
      const factor = Math.exp(-event.deltaY * unit * 0.002);
      setTransform((current: any) => {
        const scale = Math.max(0.1, Math.min(4, current.scale * factor));
        const ratio = scale / current.scale;
        return { scale, x: pointX - (pointX - current.x) * ratio, y: pointY - (pointY - current.y) * ratio };
      });
    } else setTransform((current: any) => ({ ...current, x: current.x - event.deltaX * unit, y: current.y - event.deltaY * unit }));
  };
  const onPointerDown = (event: any) => {
    if (event.button !== 0 || event.target.closest('a, button, input, textarea, [contenteditable="true"], [data-board-item-id]')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging({ id: event.pointerId, x: event.clientX, y: event.clientY });
  };
  const onPointerMove = (event: any) => {
    if (!dragging || dragging.id !== event.pointerId) return;
    const dx = event.clientX - dragging.x;
    const dy = event.clientY - dragging.y;
    setDragging({ ...dragging, x: event.clientX, y: event.clientY });
    setTransform((current: any) => ({ ...current, x: current.x + dx, y: current.y + dy }));
  };
  const onPointerUp = (event: any) => { if (dragging?.id === event.pointerId) setDragging(null); };

  if (!route || loadedPath?.error) return <main className="relative flex min-h-screen items-center justify-center bg-zinc-950 px-6 text-center text-white"><div className="space-y-3"><h1 className="text-xl font-semibold">{mode === 'preview' ? 'Preview unavailable' : 'Public board unavailable'}</h1><p className="max-w-md text-sm text-zinc-300">{mode === 'preview' ? 'This board preview is unavailable.' : errorText}</p>{mode === 'preview' && loadedPath?.status === 401 && <a href="/login" className="inline-block underline">Sign in</a>}</div>{mode === 'preview' && ownerPreviewFeedback.recoveryToolbar}</main>;
  if (loadedPath?.locked && route.mode === 'public') return <PublicPasswordPrompt
    key={`${route.token}:${route.path}`}
    busy={unlockBusy}
    message={unlockMessage}
    onSubmit={unlockPublicBoard}
  />;
  if (!payload) return <main className="flex min-h-screen items-center justify-center bg-zinc-950 text-white"><Loader2 size={28} className="animate-spin text-violet-400" aria-label={mode === 'preview' ? 'Loading owner preview' : 'Loading public board'} /></main>;

  if (route.detailItemId && !detailItem) return <main className="flex min-h-screen items-center justify-center bg-zinc-950 px-6 text-center text-white"><div className="space-y-3"><h1 className="text-xl font-semibold">Public file unavailable</h1><p className="max-w-md text-sm text-zinc-300">This file is not available in this board.</p><button type="button" className="underline" onClick={closeFileDetail}>Return to board</button></div></main>;

  const attachments = payload.attachments || {};
  const childCounts = payload.childCounts || {};
  const activePreviewItem = route?.detailItemId ? detailItem : previewItem?.path === route?.path ? previewItem.item : null;
  const canNavigateImage = Boolean(activePreviewItem && getAdjacentImage(previewImages, activePreviewItem.id, 1));
  const navigateImage = (direction: any) => {
    if (!activePreviewItem) return;
    const target = getAdjacentImage(previewImages, activePreviewItem.id, direction);
    if (!target) return;
    if (route?.mode === 'public' && route.detailItemId) {
      const detailPath = fileDetailPath(route, payload.boardId, target.id);
      const sourcePath = boardPath(route, payload.boardId === rootId ? null : payload.boardId);
      const marker = window.history.state?.milaboardPublicFileDetail;
      const markerSource: any = typeof marker?.sourcePath === 'string' ? routeInfo(marker.sourcePath, 'public') : null;
      const markerIsCurrent = marker?.detailPath === route.path && markerSource?.token === route.token && !markerSource.detailItemId;
      const detailDepth = markerIsCurrent && Number.isSafeInteger(marker.detailDepth) ? marker.detailDepth + 1 : 0;
      const openedFromBoard = markerIsCurrent ? marker.openedFromBoard === true : false;
      window.history.pushState({ milaboardPublicFileDetail: { sourcePath, detailPath, detailDepth, openedFromBoard } }, '', detailPath);
      setPathname(detailPath);
      setPreviewItem(null);
      return;
    }
    setPreviewItem({ item: target, attachment: attachments[target.data.attachmentId] || null, path: route.path });
  };
  const openPreview = (item: any, event: any) => {
    if (item?.type !== 'file' && item?.type !== 'document') return;
    if (route.mode === 'public' && item.type === 'file') {
      if (event?.type === 'click') {
        setSelectedFileId(item.id);
        return;
      }
      if (event?.type === 'dblclick' || event?.type === 'keydown') {
        openFileDetail(item, event);
        return;
      }
    }
    previewReturnFocus.current = event?.currentTarget || document.activeElement;
    setPreviewItem({ item, attachment: attachments[item.data?.attachmentId] || null, path: route.path });
  };
  const selectFileItem = (_event: any, item: any) => {
    if (item?.type === 'file') {
      setSelectedFileId(item.id);
      setNestedSelection(item.columnId ? { columnId: item.columnId, cardId: item.id } : null);
      return;
    }
    setSelectedFileId(null);
    setNestedSelection(null);
  };
  const filePath = route.mode === 'preview'
    ? `/api/boards/${encodeURIComponent(route.rootId)}/publish-preview/files`
    : `/api/public/${encodeURIComponent(route.token)}/files`;
  const getFileDownloadUrl = (item: any) => `${filePath}/${encodeURIComponent(item.id)}`;

  // The board remains read-only. Owner Preview receives separate Comment and
  // Draw creation controls plus a reply control for existing Comment threads.
  const boardBackground = resolveBoardBackground(payload.background, { gridStyle: 'dots', color: 'var(--mila-board-bg)' });
  const boardCanvasProps = ({
    boardRef, transform, items, itemPresentationScope: `${route.mode}:${route.token || route.rootId}:${payload.boardId}`,
    gridSize, gridStyle: boardBackground.gridStyle, boardBackgroundColor: boardBackground.color, cursorMode: 'pointer', selectedIdSet,
    ownerPreviewReply: ownerPreviewFeedback.replyActions,
    ownerPreviewEdit: ownerPreviewFeedback.editActions,
    ownerPreviewReaction: ownerPreviewFeedback.reactionActions,
    editingItemId: null, draggedIds: EMPTY_SET, drawingMode: null, adapt: (value: any) => value, theme,
    ownerPreviewDrawing: ownerPreviewFeedback.drawActive,
    previewDrawingVisible: ownerPreviewFeedback.canWrite,
    previewDrawingStrokes: ownerPreviewFeedback.drawStrokes,
    onPreviewDrawPointerDown: ownerPreviewFeedback.onDrawPointerDown,
    onPreviewDrawPointerMove: ownerPreviewFeedback.onDrawPointerMove,
    onPreviewDrawPointerUp: ownerPreviewFeedback.onDrawPointerUp,
    onPreviewDrawPointerCancel: ownerPreviewFeedback.onDrawPointerCancel,
    onDragOver: route.mode === 'preview' ? ownerPreviewFeedback.onCommentDragOver : undefined,
    onDrop: route.mode === 'preview' ? ownerPreviewFeedback.onCommentDrop : undefined,
    childCounts, attachments, attachmentBasePath: filePath, getFileDownloadUrl, showDownloadLinks,
    publicFileDetailNavigation: route.mode === 'public', onItemPointerDown: selectFileItem, nestedSelection, setNestedSelection,
    onOpenFilePreview: openPreview, onBoardReferenceGesture: onReferenceGesture, readOnly: true,
    onWheel, onPointerDown, onPointerMove, onPointerUp, onPointerLeave: onPointerUp
  } as any);
  const unsortedPanelProps = ({
    interfaceScale: 1, isOpen: isUnsortedOpen, onOpen: () => setUnsortedOpenPath(route.path), onClose: () => setUnsortedOpenPath(null),
    items: unsortedItems, selectedItemIds: selectedFileId ? [selectedFileId] : [], canSelectItems: route.mode === 'public', onItemPointerDown: selectFileItem, readOnly: true, childCounts,
    openBoard: (boardId: any) => navigate(boardId), onBoardReferenceGesture: onReferenceGesture, theme,
    attachments, attachmentBasePath: filePath, getFileDownloadUrl, showDownloadLinks, publicFileDetailNavigation: route.mode === 'public', onOpenFilePreview: openPreview,
    itemPresentationScope: `${route.mode}:${route.token || route.rootId}:${payload.boardId}`, boardRef, transform
  } as any);
  const currentTitle = payload.breadcrumbs?.at(-1)?.title || 'Shared board';
  const parentBoard = payload.breadcrumbs?.at(-2);
  return <NoteEditingProvider><BoardLinkPresentationContext.Provider value={publicPresentation}><FileCardActionsContext.Provider value={{ onPasswordRequired }}><main className="relative flex h-screen min-h-[480px] flex-col" style={{ backgroundColor: 'var(--mila-board-bg)', color: 'var(--mila-note-text)' }} data-public-board-viewer="true">
    <header className="relative z-10 flex h-12 shrink-0 items-center justify-between border-b px-3" style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text-heading)', borderColor: 'var(--mila-card-border)' }}>
      {parentBoard ? <button type="button" aria-label={`Open ${parentBoard.title}`} onClick={navigateParent} className="flex h-7 w-10 items-center justify-center rounded hover:bg-black/10"><Grid2X2 size={16} /></button> : <span className="h-7 w-10" />}
      <h1 className="absolute left-1/2 max-w-[60%] -translate-x-1/2 truncate text-center font-semibold" style={{ fontFamily: 'var(--mila-heading-font, Georgia, "Times New Roman", serif)', fontSize: '17.6px', lineHeight: '24px' }}>{currentTitle}</h1>
      {ownerPreviewFeedback.toolbar}
      <span className={`${ownerPreviewFeedback.canWrite ? 'shrink-0' : 'ml-auto shrink-0'} text-xs`} style={{ color: 'var(--mila-text-secondary)' }}>Made with Milaboard</span>
    </header>
    <LinkLabelProvider value={{ labels: Array.isArray(payload?.labels) ? payload.labels : [], canEdit: false }}>
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <BoardCanvas {...boardCanvasProps} />
      <UnsortedPanel {...unsortedPanelProps} />
    </div>
    </LinkLabelProvider>
    {route.detailItemId && detailItem
      ? <DocumentPreview key={`${route.mode}:${route.path}:${detailItem.id}`} item={detailItem} attachment={attachments[detailItem.data?.attachmentId] || null} route={route} returnFocusRef={previewReturnFocus} onPasswordRequired={onPasswordRequired} canNavigateImage={canNavigateImage} onNavigateImage={navigateImage} showDownloadLinks={showDownloadLinks} onClose={closeFileDetail} />
      : previewItem?.path === route.path && <DocumentPreview key={`${route.mode}:${route.path}:${previewItem.item.id}`} item={previewItem.item} attachment={previewItem.attachment} route={route} returnFocusRef={previewReturnFocus} onPasswordRequired={onPasswordRequired} canNavigateImage={canNavigateImage} onNavigateImage={navigateImage} showDownloadLinks={showDownloadLinks} onClose={() => setPreviewItem(null)} />}
    {route.mode === 'preview' && <div className="pointer-events-none absolute bottom-16 left-1/2 z-20 w-max max-w-[calc(100vw-24px)] -translate-x-1/2 rounded-[3.2px] text-center shadow" style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text-primary)', fontSize: '9.6px', lineHeight: '13.6px', minWidth: 'min(330.23px, calc(100vw - 24px))', padding: '6.4px 9.6px 5.6px' }}>This is a preview of what the board will look like when it&apos;s shared</div>}
    {route.mode === 'preview' && ownerPreviewFeedback.recoveryToolbar}
    {!ownerPreviewFeedback.canWrite && <footer className="pointer-events-none absolute bottom-8 left-1/2 z-20 -translate-x-1/2 rounded-[3.2px] shadow" style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text-secondary)', fontSize: '9.6px', lineHeight: '13.6px', padding: '6.4px 9.6px 5.6px 28px' }}><Lock aria-hidden="true" className="absolute left-2 top-1/2 -translate-y-1/2" size={16} />Read only</footer>}
  </main></FileCardActionsContext.Provider></BoardLinkPresentationContext.Provider></NoteEditingProvider>;
}

function OwnerPreviewViewer() {
  const { authState } = useAuth();
  return <PublicBoardViewerContent mode="preview" authState={authState} />;
}

export default function PublicBoardViewer({ mode = 'public' }: any) {
  return mode === 'preview' ? <OwnerPreviewViewer /> : <PublicBoardViewerContent mode="public" />;
}
