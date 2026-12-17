import { deferCanvasTouchTap } from '../canvas/canvasTouchGestures';
import { getItemSize } from '../canvas/interactions/geometry';
import PublicBoardReport from './PublicBoardReport';
import { createElement, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { resolveBoardBackground } from '../../../shared/domain/boardBackground';
import { Download, Lock, X } from 'lucide-react';
import BoardCanvas from '../../components/BoardCanvas';
import UnsortedPanel from '../../components/UnsortedPanel';
import NoteContentView from '../notes/NoteContentView';
import { NoteEditingProvider } from '../notes/NoteEditingContext';
import { BoardLinkPresentationContext } from '../notes/boardLinkMetadata';
import { SECTION_CANVAS, SECTION_UNSORTED, selectSectionItems } from '../../../shared/domain/itemSections';
import { useCanvasViewport } from '../canvas/useCanvasViewport';
import { useTheme } from '../../hooks/useTheme';
import PublicPasswordPrompt from './PublicPasswordPrompt';
import ImageViewerContent from '../../../cards/file/ImageViewerContent';
import OnDemandPdfPreview from '../../../cards/file/OnDemandPdfPreview';
import ImageNavigationControls from '../../../cards/file/ImageNavigationControls';
import { getAdjacentImage, getOrderedBoardImages, imageNavigationKey } from '../../../cards/file/imageNavigation';
import { useImageBackgroundClose } from '../../../cards/file/useImageBackgroundClose';
import { useImageViewerChrome } from '../../../cards/file/useImageViewerChrome';
import { FileCardActionsContext } from '../../../cards/file/FileCardActionsContext';
import { isRasterImageMime } from '../../../cards/file/rasterImageUtils';
import { attachmentPdfPreviewUrl, isPdfAttachment } from '../../../cards/file/attachmentTransport';
import LinkLabelProvider from '../labels/LinkLabelProvider';
import { useAuth } from '../../hooks/useAuth';
import { publicBoardPath, publicFilesPath, publicSubBoardPath, publicUnlockPath, publicViewPath, publishPreviewBoardPath, publishPreviewFilesPath, publishPreviewPath } from '../../../shared/api/routes';
import { ICON_SIZE, uiPx } from '../../lib/uiScale';
import { Button } from '@the-open-board-foundation/milaboard-design/react';

import ModalShell from '../../components/ModalShell';
import { getBoardIcon } from '../../lib/boardOptions';
import { DEFAULT_BOARD_COLOR } from '../../../shared/domain/containerContent';

const TOKEN = /^(?:[A-Za-z0-9_-]{43}|[0-9A-Za-z]{11})$/;
const BOARD_ID = /^[0-9A-Za-z_-]{1,128}$/;
const EMPTY_SET = new Set<any>();
const errorText = 'This public board is unavailable. Its link may be invalid or disabled.';
const PASSWORD_REQUIRED = 'PUBLIC_LINK_PASSWORD_REQUIRED';
const PASSWORD_INCORRECT = 'PUBLIC_LINK_PASSWORD_INCORRECT';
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

function routeInfo(pathname: any, mode: any, embed = false) {
  if (embed) {
    const match = pathname.match(/^\/embed\/([^/]+)$/);
    return mode === 'public' && match && TOKEN.test(match[1])
      ? { mode, embed: true, token: match[1], boardId: null, path: pathname }
      : null;
  }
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
const requestJson = async (path: any, signal: any, credentials: RequestCredentials = 'same-origin') => {
  const response = await fetch(path, { credentials, cache: 'no-store', signal, headers: { Accept: 'application/json' } });
  const data = await response.json().catch((): any => null);
  if (!response.ok) throw Object.assign(new Error(data?.error || 'unavailable'), { status: response.status, code: data?.code });
  return data;
};

const fetchRoutePayload = async (route: any, signal?: any) => {
  const root = await requestJson(route.mode === 'preview'
    ? publishPreviewPath(route.rootId)
    : publicBoardPath(route.token), signal, route.embed ? 'omit' : 'same-origin');
  if (route.embed && (root?.embedEnabled !== true || root.passwordProtected === true)) {
    throw Object.assign(new Error('This board cannot be embedded.'), { status: 404 });
  }
  let payload = root;
  const rootBoardId = route.mode === 'preview' ? route.rootId : root.boardId;
  if (route.boardId && route.boardId !== rootBoardId) {
    payload = await requestJson(route.mode === 'preview'
      ? publishPreviewBoardPath(route.rootId, route.boardId)
      : publicSubBoardPath(route.token, route.boardId), signal);
  }
  return { root, payload };
};

const requestPublicUnlock = async (token: any, password: any, signal: any) => {
  const response = await fetch(publicUnlockPath(token), {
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

const boardFilesPath = (route: any) => route.mode === 'preview'
  ? publishPreviewFilesPath(route.rootId) : publicFilesPath(route.token);

const renderFileText = (preview: any, showDownloadLinks: boolean) => preview?.error ? <p role="alert" className="text-danger-text">{preview.error}</p>
            : !preview ? <p role="status">Loading file…</p>
              : preview.supported ? <><pre className="whitespace-pre-wrap break-words font-mono text-sm">{preview.text}</pre>{preview.truncated && <p className="mt-3 text-xs text-muted">{showDownloadLinks ? 'Preview is shortened. Download the file to see the full content.' : 'Preview is shortened.'}</p>}</>
                : <p>{showDownloadLinks ? 'This file cannot be previewed here. Download it to open it.' : 'This file cannot be previewed here.'}</p>;

const previewDialogStyle = (isRaster: boolean, isPdf: boolean) => ({
  backdropClass: isRaster ? 'bg-black/70' : 'bg-black/60 p-4',
  sectionClass: isRaster ? 'mila-image-modal' : `flex ${isPdf ? 'h-[90vh] max-h-[90vh]' : 'max-h-[90vh]'} w-full max-w-4xl flex-col overflow-hidden rounded border shadow-xl`,
  sectionStyle: isRaster ? undefined : { backgroundColor: 'var(--mila-surface)', color: 'var(--mila-note-text)' },
  contentClass: isRaster ? 'mila-image-modal-content' : `${isPdf ? 'min-h-0' : 'min-h-40'} flex-1 overflow-auto p-5`
});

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
    const path = `${boardFilesPath(route)}/${encodeURIComponent(item.id)}/preview`;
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
  const downloadUrl = item.type === 'file' ? `${boardFilesPath(route)}/${encodeURIComponent(item.id)}` : '';
  const title = item.data?.title || (isDocument ? 'Document' : attachment?.name || 'File');
  const renderContent = () => isDocument ? <NoteContentView data={item.data} />
          : isPdf ? <OnDemandPdfPreview loading={<p role="status">Loading PDF viewer…</p>} key={`${route.mode}:${route.path}:${item.id}:${attachment?.id || ''}`}
            url={attachmentPdfPreviewUrl(boardFilesPath(route), item.id)}
            scopeKey={`${route.mode}:${route.path}:${item.id}:${attachment?.id || ''}`}
            onPasswordRequired={route.mode === 'public' ? onPasswordRequired : undefined}
          />
          : isRaster ? <ImageViewerContent
            item={item}
            url={downloadUrl}
            mimeType={attachment?.mimeType}
            identity={`${route.mode}:${route.path}:${item.id}:${attachment?.id || ''}`}
            title={title}
            onPasswordRequired={onPasswordRequired}
            onZoomChange={onZoomChange}
          />
          : renderFileText(preview, showDownloadLinks);
  const hideToolbar = isRaster && zoomed;
  const renderToolbar = () => <header ref={toolbarRef} inert={hideToolbar} aria-hidden={hideToolbar} className={isRaster ? 'mila-image-modal-toolbar' : 'flex items-center gap-3 border-b px-4 py-3'} style={isRaster ? { visibility: zoomed ? 'hidden' : 'visible' } : undefined}><h2 className={isRaster ? 'sr-only' : 'min-w-0 flex-1 truncate text-sm font-semibold'}>{title}</h2>
        {isRaster && <ImageNavigationControls canNavigate={canNavigateImage} onNavigate={onNavigateImage} />}
        {downloadUrl && showDownloadLinks && <a href={downloadUrl} download={title} referrerPolicy="no-referrer" aria-label="Download" className="flex items-center gap-1 rounded px-2 py-1 text-xs"><Download size={isRaster ? 18 : 14} />{!isRaster && 'Download'}</a>}
        <Button ref={closeRef} type="button" variant="ghost" size="small" aria-label="Close preview" onClick={onClose} className="rounded p-1"><X size={ICON_SIZE.lg} /></Button></header>;
  const { backdropClass, sectionClass, sectionStyle, contentClass } = previewDialogStyle(isRaster, isPdf);
  return <div className={`fixed inset-0 z-popover flex items-center justify-center ${backdropClass}`} role="presentation" onClick={onClose} onKeyDown={onKeyDown}>
    <section ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Preview ${title}`} className={sectionClass} style={sectionStyle} {...imageBackgroundClose}>
      {renderToolbar()}
      <div className={contentClass}>
        {renderContent()}
      </div>
    </section>
  </div>;
}

const getPreviewActorId = (route: any, authState: any) =>
  route?.mode === 'preview' && authState && typeof authState.userId === 'string' ? authState.userId : null;

function UnavailableBoard({ mode, loadedPath, recoveryToolbar }: any) {
  return <main className="relative flex min-h-screen items-center justify-center bg-[var(--mila-page-bg)] px-6 text-center text-heading"><div className="space-y-3"><h1 className="text-xl font-semibold">{mode === 'preview' ? 'Preview unavailable' : 'Public board unavailable'}</h1><p className="max-w-md text-sm text-body">{mode === 'preview' ? 'This board preview is unavailable.' : errorText}</p>{mode === 'preview' && loadedPath?.status === 401 && <a href="/login" className="inline-block underline">Sign in</a>}</div>{mode === 'preview' && recoveryToolbar}</main>;
}

const currentFileDetailMarker = (route: any) => {
  const marker = window.history.state?.milaboardPublicFileDetail;
  const source: any = typeof marker?.sourcePath === 'string' ? routeInfo(marker.sourcePath, 'public') : null;
  return marker?.detailPath === route.path && source?.token === route.token && !source.detailItemId ? marker : null;
};

const isLoadedRoute = (resultPath: any, resultMode: any, routePath: any, routeMode: any) =>
  resultPath === routePath && resultMode === routeMode;

const isUnavailable = (route: any, loadedPath: any) => !route || loadedPath?.error;
const isLockedPublicBoard = (route: any, loadedPath: any) => loadedPath?.locked && route.mode === 'public';
const hasMissingDetail = (route: any, detailItem: any) => route.detailItemId && !detailItem;

const presentationRootId = (mode: any, previewRootId: any, publicRoot: any) =>
  mode === 'preview' ? previewRootId : publicRoot?.boardId;

const downloadLinksVisible = (root: any) => root?.showDownloadLinks !== false;

function useBoardPresentation(result: any, route: any, unsortedOpenPath: any) {
  const { path, mode, rootId: previewRootId, boardId, detailItemId } = route ?? {};
  const loadedPath: any = isLoadedRoute(result?.path, result?.mode, path, mode) ? result : null;
  const payload = loadedPath?.payload || null;
  const detailItem = detailItemId && payload?.boardId === boardId
    ? findFileItem(payload.items, detailItemId) : null;
  const allItems = payload?.items;
  const previewImages = useMemo(() => payload ? getOrderedBoardImages(payload.items, payload.attachments || {}) : [], [payload]);
  const items = useMemo(() => selectSectionItems(allItems || [], SECTION_CANVAS), [allItems]);
  const unsortedItems = useMemo(() => selectSectionItems(allItems || [], SECTION_UNSORTED), [allItems]);
  const isUnsortedOpen = path === unsortedOpenPath;
  const rootId = presentationRootId(mode, previewRootId, loadedPath?.root);
  const showDownloadLinks = downloadLinksVisible(loadedPath?.root);
  const basePath = route ? boardPath(route) : null;
  const publicPresentation = useMemo(() => payload ? ({
    mode: route.mode,
    embed: route.embed,
    token: route?.token,
    rootId,
    basePath,
    boardIds: new Set<any>([rootId, payload.boardId, ...(payload.breadcrumbs || []).map((board: any) => board.id), ...(payload.publicBoardIds || []), ...Object.keys(payload.childRevisions || {}), ...Object.keys(payload.childCounts || {})])
  }) : null, [payload, rootId, route, basePath]);
  return { loadedPath, payload, detailItem, previewImages, items, unsortedItems, isUnsortedOpen, rootId, showDownloadLinks, publicPresentation };
}

const hasBoardReference = (payload: any, boardId: string) =>
  payload?.breadcrumbs?.some((board: any) => board.id === boardId)
  || payload?.publicBoardIds?.includes(boardId)
  || Object.hasOwn(payload?.childRevisions || {}, boardId)
  || Object.hasOwn(payload?.childCounts || {}, boardId);

const OwnerPreviewFeedbackLayer = lazy(() => import('./OwnerPreviewFeedbackLayer'));

const readOnlyFeedback = { canWrite: false };

function PublicBoardViewerContent({ mode = 'public', authState = false, embed = false }: any) {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const route: any = useMemo(() => routeInfo(pathname, mode, embed), [pathname, mode, embed]);
  const currentRouteRef = useRef(route);
  const visit = useRef<{ scope: string; path: string; used: boolean } | null>(null);
  const visitScope = route ? `${route.mode}:${route.token || route.rootId}` : null;
  const [welcomeScope, setWelcomeScope] = useState(visitScope);
  const [welcome, setWelcome] = useState<string | null>(null);
  if (welcomeScope !== visitScope) {
    setWelcomeScope(visitScope);
    setWelcome(null);
  }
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
  const draggingRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const { boardRef, attachBoard, transform, setTransform, fitContent, moveTouchViewport, viewportSize } = useCanvasViewport();
  const { theme } = useTheme('system');
  const { loadedPath, payload, detailItem, previewImages, items, unsortedItems,
    isUnsortedOpen, rootId, showDownloadLinks, publicPresentation } = useBoardPresentation(result, route, unsortedOpenPath);
  const gridSize = 24;
  const fittedRoute = useRef<any>(null);
  const welcomeVisible = Boolean(!embed && welcome && payload && !hasMissingDetail(route, detailItem));
  useLayoutEffect(() => {
    if (route?.mode !== 'public' || route.detailItemId || loadedPath?.initialRoute !== route
        || fittedRoute.current === route || !boardRef.current) return;
    const { width, height } = viewportSize;
    if (width <= 0 || height <= 0) return;
    fittedRoute.current = route;
    if (!items.length) return;
    const visibleCard = items.some((item: any) => {
      if (item.type === 'arrow') return false;
      const { w, h } = getItemSize(item, gridSize);
      const left = item.x * transform.scale + transform.x;
      const top = item.y * transform.scale + transform.y;
      return left < width && left + w * transform.scale > 0 && top < height && top + h * transform.scale > 0;
    });
    if (route.embed || !visibleCard) {
      const margin = Math.min(24, width / 10, height / 10);
      fitContent(items, gridSize, { top: margin, right: margin, bottom: Math.min(84, height / 3), left: margin });
    }
  }, [boardRef, fitContent, gridSize, items, loadedPath, route, transform, viewportSize]);
  const previewActorId = getPreviewActorId(route, authState);
  const refreshPreviewPayload = useCallback(async () => {
    if (route?.mode !== 'preview') return false;
    const currentPath = route.path;
    const { root, payload: nextPayload } = await fetchRoutePayload(route);
    if (currentRouteRef.current?.path !== currentPath) return false;
    setResult({ path: currentPath, mode: route.mode, root, payload: nextPayload });
    return true;
  }, [route]);
  useEffect(() => {
    const onPopState = () => {
      ownerPreviewFlushRef.current?.();
      const nextPath = window.location.pathname;
      const nextRoute = routeInfo(nextPath, mode, embed);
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
  }, [mode, embed]);

  useLayoutEffect(() => {
    currentRouteRef.current = route;
    if (visit.current?.scope !== visitScope) {
      visit.current = route && visitScope ? { scope: visitScope, path: route.path, used: false } : null;
    }
  }, [route, visitScope]);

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
    let loading = false;
    const load = async (initial: boolean) => {
      if (loading) return;
      loading = true;
      try {
        const { root, payload } = await fetchRoutePayload(route, controller.signal);
        if (controller.signal.aborted) return;
        setResult({ path: route.path, mode: route.mode, root, payload, initialRoute: initial ? route : null });
      } catch (error: any) {
        if (controller.signal.aborted) return;
        if (route.mode === 'public' && !route.embed && error.code === PASSWORD_REQUIRED) {
          setResult({ path: route.path, mode: route.mode, locked: true });
          return;
        }
        setResult({ path: route.path, mode: route.mode, status: error.status, error: true });
      } finally {
        loading = false;
      }
    };
    void load(true);
    const refreshEmbed = () => {
      if (document.visibilityState === 'visible') void load(false);
    };
    const timer = route.embed ? window.setInterval(refreshEmbed, 30_000) : null;
    if (route.embed) {
      document.addEventListener('visibilitychange', refreshEmbed);
      window.addEventListener('pageshow', refreshEmbed);
    }
    return () => {
      controller.abort();
      if (timer !== null) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshEmbed);
      window.removeEventListener('pageshow', refreshEmbed);
      unlockControllerRef.current?.abort();
      unlockControllerRef.current = null;
    };
  }, [route]);

  useEffect(() => {
    if (!route || route.embed || !payload || loadedPath?.initialRoute !== route || hasMissingDetail(route, detailItem)) return;
    const onVisible = () => {
      const currentVisit = visit.current;
      if (document.visibilityState !== 'visible' || !currentVisit || currentVisit.used
          || currentVisit.scope !== visitScope || currentVisit.path !== route.path
          || currentRouteRef.current !== route) return;
      currentVisit.used = true;
      const message = loadedPath.root?.welcomeMessage;
      if (typeof message === 'string' && message.trim()) setWelcome(message);
      if (route.mode === 'public' && !route.detailItemId && typeof payload.boardId === 'string' && BOARD_ID.test(payload.boardId)) {
        void fetch(publicViewPath(route.token), {
          method: 'POST', credentials: 'same-origin', keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ boardId: payload.boardId })
        }).catch(() => undefined);
      }
    };
    let active = true;
    document.addEventListener('visibilitychange', onVisible);
    queueMicrotask(() => { if (active) onVisible(); });
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [detailItem, loadedPath, payload, route, visitScope]);

  useEffect(() => {
    if (route?.mode !== 'public' || route.embed || !payload) return;
    const path = route.boardId && route.boardId !== rootId
      ? publicSubBoardPath(route.token, route.boardId) : publicBoardPath(route.token);
    let active = true;
    let request: AbortController | null = null;
    let lastStarted = -Infinity;
    const check = async () => {
      if (!active || document.visibilityState !== 'visible' || request || currentRouteRef.current !== route
          || performance.now() - lastStarted < 1000) return;
      lastStarted = performance.now();
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch(path, {
          method: 'HEAD', credentials: 'same-origin', cache: 'no-store', signal: controller.signal
        });
        if (controller.signal.aborted || currentRouteRef.current !== route) return;
        if (response.status !== 401 && response.status !== 404) return;
        setWelcome(null);
        setPreviewItem(null);
        setSelectedFileId(null);
        setNestedSelection(null);
        if (response.status === 401) {
          setUnlockMessage('Enter the password to continue.');
          setResult({ path: route.path, mode: route.mode, locked: true });
        } else {
          setResult({ path: route.path, mode: route.mode, status: 404, error: true });
        }
      } catch {
        // A temporary connection failure does not invalidate the current view.
      } finally {
        if (request === controller) request = null;
      }
    };
    const timer = window.setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    return () => {
      active = false;
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
  }, [payload, rootId, route]);

  const unlockPublicBoard = useCallback(async (password: any) => {
    if (!route || route.mode !== 'public' || route.embed || unlockControllerRef.current) return;
    const attemptRoute = route;
    const controller = new AbortController();
    unlockControllerRef.current = controller;
    setUnlockBusy(true);
    setUnlockMessage('');
    const isCurrent = () => !controller.signal.aborted && currentRouteRef.current?.path === attemptRoute.path;
    const showUnavailable = () => setResult({ path: attemptRoute.path, mode: attemptRoute.mode, status: 404, error: true });
    const showUnlocked = ({ root, payload }: any) => {
      if (isCurrent()) setResult({ path: attemptRoute.path, mode: attemptRoute.mode, root, payload, initialRoute: attemptRoute });
    };
    const showUnlockError = (error: any) => {
      if (error.code === PASSWORD_INCORRECT) setUnlockMessage('That password did not work. Try again.');
      else if (error.status === 429) setUnlockMessage('Too many attempts. Wait before trying again.');
      else if (error.code === PASSWORD_REQUIRED) setUnlockMessage('The board is still locked. Try again.');
      else setUnlockMessage('Could not unlock this board. Try again.');
    };
    const showRetryError = (error: any) => {
      if (!isCurrent()) return;
      if (error.status === 404) showUnavailable();
      else setUnlockMessage(error.code === PASSWORD_REQUIRED
        ? 'The board is still locked. Try again.'
        : 'Could not open this board. Try again.');
    };
    try {
      await requestPublicUnlock(attemptRoute.token, password, controller.signal);
      if (isCurrent()) showUnlocked(await fetchRoutePayload(attemptRoute, controller.signal));
    } catch (error: any) {
      if (!isCurrent()) return;
      if (error.status === 404) showUnavailable();
      else if (error.status === 409) {
        try {
          showUnlocked(await fetchRoutePayload(attemptRoute, controller.signal));
        } catch (retryError: any) {
          showRetryError(retryError);
        }
      } else showUnlockError(error);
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
    if (route.embed) {
      setResult({ path: route.path, mode: route.mode, status: 404, error: true });
      return;
    }
    setUnlockMessage('Enter the password to continue.');
    setResult({ path: route.path, mode: route.mode, locked: true });
  }, [route]);

  useEffect(() => {
    setTransform({ x: 0, y: 0, scale: 1 });
    const board = boardRef.current;
    return () => {
      const dragging = draggingRef.current;
      draggingRef.current = null;
      if (dragging && board?.hasPointerCapture(dragging.id)) board.releasePointerCapture(dragging.id);
    };
  }, [boardRef, route?.mode, route?.token, route?.rootId, route?.boardId, setTransform]);

  useEffect(() => {
    const onKeyDown = (event: any) => {
      if (welcomeVisible || event.defaultPrevented || event.isComposing || event.key.toLowerCase() !== 'z' || event.altKey || event.ctrlKey || event.metaKey
          || event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      fitContent(items, gridSize, 64);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fitContent, items, welcomeVisible]);

  const navigate = useCallback((boardId: any) => {
    if (!route || !payload) return;
    const inScope = boardId === loadedPath.root?.boardId || boardId === route.rootId
      || hasBoardReference(payload, boardId);
    if (!inScope || !BOARD_ID.test(boardId)) return;
    if (payload.boardId === boardId) return;
    ownerPreviewFlushRef.current?.();
    const nextPath = boardPath(route, boardId === rootId ? null : boardId);
    if (route.embed) { window.open(nextPath, '_blank', 'noopener,noreferrer'); return; }
    window.history.pushState({}, '', nextPath);
    setPathname(nextPath);
    setPreviewItem(null);
    setUnlockBusy(false);
    setUnlockMessage('');
  }, [loadedPath, payload, route, rootId]);

  const navigateParent = () => {
    const parent = payload?.breadcrumbs?.at(-2);
    if (parent) navigate(parent.id);
  };

  const openFileDetail = (item: any, event: any) => {
    if (route?.mode !== 'public' || item?.type !== 'file' || !payload) return;
    event?.preventDefault?.();
    event?.stopPropagation?.();
    const sourcePath = boardPath(route, payload.boardId === rootId ? null : payload.boardId);
    const detailPath = fileDetailPath(route, payload.boardId, item.id);
    if (route.embed) { window.open(detailPath, '_blank', 'noopener,noreferrer'); return; }
    window.history.pushState({ milaboardPublicFileDetail: { sourcePath, detailPath, detailDepth: 0, openedFromBoard: true } }, '', detailPath);
    setPathname(detailPath);
    setPreviewItem(null);
    setUnlockBusy(false);
    setUnlockMessage('');
  };

  const closeFileDetail = () => {
    if (!route?.detailItemId) return;
    pendingDetailFocusId.current = route.detailItemId;
    const marker = currentFileDetailMarker(route);
    if (marker) {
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
    if (marker?.openedFromBoard === true) {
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
    if (!childId || !hasBoardReference(payload, childId)) return true;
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
    if (event.pointerType === 'touch' || event.button !== 0
        || event.target.closest('a, button, input, textarea, [contenteditable="true"], [data-board-item-id]')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    draggingRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const onPointerMove = (event: any) => {
    const dragging = draggingRef.current;
    if (!dragging || dragging.id !== event.pointerId) return;
    const dx = event.clientX - dragging.x;
    const dy = event.clientY - dragging.y;
    draggingRef.current = { ...dragging, x: event.clientX, y: event.clientY };
    setTransform((current: any) => ({ ...current, x: current.x + dx, y: current.y + dy }));
  };
  const onPointerUp = (event: any) => {
    if (draggingRef.current?.id === event.pointerId) draggingRef.current = null;
  };
  const cancelPublicPan = () => {
    const dragging = draggingRef.current;
    draggingRef.current = null;
    const board = boardRef.current;
    if (dragging && board?.hasPointerCapture(dragging.id)) board.releasePointerCapture(dragging.id);
    setTransform((current: any) => current);
  };

  const loading = <main className="min-h-screen bg-[var(--mila-page-bg)]" aria-busy="true" aria-label={mode === 'preview' ? 'Loading owner preview' : 'Loading public board'} />;
  const renderBoard = (ownerPreviewFeedback: any) => {
    if (isUnavailable(route, loadedPath)) return <UnavailableBoard mode={mode} loadedPath={loadedPath} recoveryToolbar={ownerPreviewFeedback.recoveryToolbar} />;
    if (isLockedPublicBoard(route, loadedPath)) return <PublicPasswordPrompt
      key={`${route.token}:${route.path}`}
      busy={unlockBusy}
      message={unlockMessage}
      onSubmit={unlockPublicBoard}
    />;
    if (!payload) return loading;

    if (hasMissingDetail(route, detailItem)) return <main className="flex min-h-screen items-center justify-center bg-[var(--mila-page-bg)] px-6 text-center text-heading"><div className="space-y-3"><h1 className="text-xl font-semibold">Public file unavailable</h1><p className="max-w-md text-sm text-body">This file is not available in this board.</p><Button type="button" variant="link" onClick={closeFileDetail}>Return to board</Button></div></main>;

    const rememberPreviewFocus = (event: any) => {
      previewReturnFocus.current = event?.currentTarget || document.activeElement;
    };
    return <><LoadedBoard
      publicPresentation={publicPresentation} rememberPreviewFocus={rememberPreviewFocus} route={route}
      payload={payload} detailItem={detailItem} previewItem={previewItem}
      previewImages={previewImages} rootId={rootId} selectedFileId={selectedFileId}
      selectedIdSet={selectedIdSet} setSelectedFileId={setSelectedFileId} nestedSelection={nestedSelection}
      setNestedSelection={setNestedSelection} isUnsortedOpen={isUnsortedOpen} setUnsortedOpenPath={setUnsortedOpenPath}
      previewReturnFocus={previewReturnFocus} setPreviewItem={setPreviewItem} setPathname={setPathname}
      openFileDetail={openFileDetail} closeFileDetail={closeFileDetail} navigate={navigate}
      navigateParent={navigateParent} boardRef={boardRef} attachBoard={attachBoard} transform={transform}
      items={items} unsortedItems={unsortedItems} gridSize={gridSize}
      theme={theme} ownerPreviewFeedback={ownerPreviewFeedback} showDownloadLinks={showDownloadLinks}
      onPasswordRequired={onPasswordRequired} onReferenceGesture={onReferenceGesture} onWheel={onWheel}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      onTouchViewportStart={cancelPublicPan}
      onTouchViewportMove={previewItem || detailItem ? undefined : moveTouchViewport}
    />
      {welcomeVisible && welcome && <WelcomeMessage message={welcome}
        onClose={() => setWelcome(null)} />}
    </>;
  };
  if (mode !== 'preview') return renderBoard(readOnlyFeedback);
  return <Suspense fallback={loading}>
    <OwnerPreviewFeedbackLayer
      actorId={previewActorId}
      route={route}
      payload={payload}
      boardRef={boardRef}
      transform={transform}
      onSaved={refreshPreviewPayload}
      flushRef={ownerPreviewFlushRef}
    >
      {renderBoard}
    </OwnerPreviewFeedbackLayer>
  </Suspense>;
}

function BoardFilePreview({ route, detailItem, attachments, openItem, onCloseDetail, onClosePreview, ...props }: any) {
  const isDetail = Boolean(route.detailItemId && detailItem);
  const item = isDetail ? detailItem : openItem?.item;
  if (!item) return null;
  const attachment = isDetail ? attachments[item.data?.attachmentId] || null : openItem.attachment;
  return <DocumentPreview key={`${isDetail}:${route.mode}:${route.path}:${item.id}`} item={item}
    attachment={attachment} route={route} onClose={isDetail ? onCloseDetail : onClosePreview} {...props} />;
}

function WelcomeMessage({ message, onClose }: { message: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  return <ModalShell portal layer="menu" ariaLabel="Welcome" onClose={onClose} initialFocusRef={closeRef}>
    <div className="flex min-h-0 flex-col gap-4 p-5">
      <h2 className="text-ui-xl font-semibold">Welcome</h2>
      <p className="min-h-0 overflow-y-auto whitespace-pre-wrap break-words text-ui-md">{message}</p>
      <Button ref={closeRef} type="button" className="self-end" onClick={onClose}>Continue to board</Button>
    </div>
  </ModalShell>;
}

function BoardReadOnlyStatus({ isPreview, recoveryToolbar, canWrite }: any) {
  const [previewNoticeDismissed, setPreviewNoticeDismissed] = useState(false);
  const toastStyle = {
    backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text-secondary)',
    minHeight: uiPx(32), fontSize: uiPx(12)
  };
  return <>
    {isPreview && !previewNoticeDismissed && <div
      className="absolute left-1/2 z-sticky flex w-max max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-2 rounded-ui-sm px-3 text-center shadow"
      style={{ ...toastStyle, bottom: uiPx(80) }}>
      <span>This is a preview of what the board will look like when it&apos;s shared</span>
      <Button type="button" variant="ghost" size="small" aria-label="Dismiss preview notice"
        className="shrink-0 p-1" onClick={() => setPreviewNoticeDismissed(true)}><X size={ICON_SIZE.sm} /></Button>
    </div>}
    {isPreview && recoveryToolbar}
    {!canWrite && <footer className="pointer-events-none absolute left-1/2 z-sticky flex -translate-x-1/2 items-center gap-2 rounded-ui-sm px-3 shadow"
      style={{ ...toastStyle, bottom: uiPx(40) }}><Lock aria-hidden="true" size={ICON_SIZE.md} />Read only</footer>}
  </>;
}

function BoardHeader({ crumb, parentBoard, currentTitle, navigateParent, toolbar, report }: any) {
  const Icon = getBoardIcon(crumb?.icon || 'pen');
  const breadcrumb = <>
    <span className="flex shrink-0 items-center justify-center rounded-ui-xs text-black/70"
      style={{ width: uiPx(20), height: uiPx(20), backgroundColor: crumb?.color || DEFAULT_BOARD_COLOR }}>
      {createElement(Icon, { 'aria-hidden': true, size: ICON_SIZE.sm })}
    </span>
    <span className="min-w-0 truncate">{crumb?.title || currentTitle}</span>
  </>;
  const breadcrumbStyle = { fontSize: uiPx(12), fontWeight: 600 };
  return (
    <header
      className="relative z-raised grid shrink-0 grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)] items-center gap-x-2 gap-y-1 border-b px-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,3fr)_minmax(max-content,1fr)]"
      style={{ minHeight: uiPx(60), backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text-heading)', borderColor: 'var(--mila-card-border)' }}
    >
      {parentBoard ? (
        <Button type="button" variant="ghost" size="small" aria-label={`Open ${parentBoard.title}`} onClick={navigateParent}
          className="flex min-w-0 items-center justify-start gap-2 p-1" style={breadcrumbStyle}>{breadcrumb}</Button>
      ) : <div aria-hidden="true" className="flex min-w-0 items-center gap-2" style={breadcrumbStyle}>{breadcrumb}</div>}
      <h1 className="min-w-0 truncate text-center font-semibold" title={currentTitle}
        style={{ fontFamily: 'var(--mila-heading-font, Georgia, "Times New Roman", serif)', fontSize: uiPx(22), lineHeight: uiPx(28) }}>
        {currentTitle}
      </h1>
      <div className="contents sm:flex sm:min-w-0 sm:items-center sm:justify-end sm:gap-3">
        {toolbar && <div className="col-span-full row-start-2 min-w-0">{toolbar}</div>}
        <div className="col-start-3 row-start-1 flex min-w-0 items-center justify-end gap-1">
          <span className="min-w-0 text-right text-ui-xs" style={{ color: 'var(--mila-text-secondary)' }}>Made with Milaboard</span>
          {report}
        </div>
      </div>
    </header>
  );
}

const loadedBoardMode = (route: any, boardId: string) => ({
  isPreview: route.mode === 'preview',
  isPublic: route.mode === 'public',
  itemPresentationScope: `${route.mode}:${route.token || route.rootId}:${boardId}`
});

const loadedFilePreview = (route: any, detailItem: any, previewItem: any) => {
  const openItem = previewItem?.path === route.path ? previewItem : null;
  const activePreviewItem = route.detailItemId ? detailItem : openItem?.item;
  return { openItem, activePreviewItem };
};

function LoadedBoard({ publicPresentation, rememberPreviewFocus,
  route, payload, detailItem, previewItem, previewImages, rootId, selectedFileId, selectedIdSet,
  setSelectedFileId, nestedSelection, setNestedSelection, isUnsortedOpen, setUnsortedOpenPath,
  previewReturnFocus, setPreviewItem, setPathname, openFileDetail, closeFileDetail, navigate, navigateParent,
  boardRef, attachBoard, transform, items, unsortedItems, gridSize, theme, ownerPreviewFeedback, showDownloadLinks,
  onPasswordRequired, onReferenceGesture, onWheel, onPointerDown, onPointerMove, onPointerUp, onTouchViewportStart, onTouchViewportMove
}: { previewImages: ReturnType<typeof getOrderedBoardImages>; [key: string]: any }) {
  const attachments = payload.attachments || {};
  const childCounts = payload.childCounts || {};
  const { openItem, activePreviewItem } = loadedFilePreview(route, detailItem, previewItem);
  const { isPreview, isPublic, itemPresentationScope } = loadedBoardMode(route, payload.boardId);
  const canNavigateImage = Boolean(activePreviewItem && getAdjacentImage(previewImages, activePreviewItem.id, 1));
  const navigateImage = (direction: any) => {
    if (!activePreviewItem) return;
    const target = getAdjacentImage(previewImages, activePreviewItem.id, direction);
    if (!target) return;
    if (route?.mode === 'public' && route.detailItemId) {
      const detailPath = fileDetailPath(route, payload.boardId, target.id);
      const sourcePath = boardPath(route, payload.boardId === rootId ? null : payload.boardId);
      const marker = currentFileDetailMarker(route);
      const detailDepth = marker && Number.isSafeInteger(marker.detailDepth) ? marker.detailDepth + 1 : 0;
      const openedFromBoard = marker?.openedFromBoard === true;
      window.history.pushState({ milaboardPublicFileDetail: { sourcePath, detailPath, detailDepth, openedFromBoard } }, '', detailPath);
      setPathname(detailPath);
      setPreviewItem(null);
      return;
    }
    setPreviewItem({ item: target, attachment: attachments[target.data.attachmentId] || null, path: route.path });
  };
  const openPreview = (item: any, event: any) => {
    if (item?.type !== 'file' && item?.type !== 'document') return;
    if (route.embed && item.type === 'document') {
      window.open(boardPath(route), '_blank', 'noopener,noreferrer');
      return;
    }
    if (isPublic && item.type === 'file') {
      if (event?.type === 'click') {
        setSelectedFileId(item.id);
        return;
      }
      if (route.embed || event?.type === 'dblclick' || event?.type === 'keydown') {
        openFileDetail(item, event);
        return;
      }
    }
    rememberPreviewFocus(event);
    setPreviewItem({ item, attachment: attachments[item.data?.attachmentId] || null, path: route.path });
  };
  const selectFileItem = (event: any, item: any) => {
    const select = () => {
      if (item?.type === 'file') {
        setSelectedFileId(item.id);
        setNestedSelection(item.columnId ? { columnId: item.columnId, cardId: item.id } : null);
      } else {
        setSelectedFileId(null);
        setNestedSelection(null);
      }
    };
    if (deferCanvasTouchTap(event, select)) event.stopPropagation();
    else select();
  };
  const filePath = boardFilesPath(route);
  const getFileDownloadUrl = (item: any) => `${filePath}/${encodeURIComponent(item.id)}`;

  // The board remains read-only. Owner Preview receives separate Comment and
  // Draw creation controls plus a reply control for existing Comment threads.
  const boardBackground = resolveBoardBackground(payload.background, { gridStyle: 'dots', color: 'var(--mila-board-bg)' });
  const boardCanvasProps = ({
    boardRef, attachBoard, transform, items, itemPresentationScope,
    enableOverview: !ownerPreviewFeedback.canWrite,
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
    onDragOver: isPreview ? ownerPreviewFeedback.onCommentDragOver : undefined,
    onDrop: isPreview ? ownerPreviewFeedback.onCommentDrop : undefined,
    childCounts, attachments, attachmentBasePath: filePath, getFileDownloadUrl, showDownloadLinks,
    publicFileDetailNavigation: isPublic, onItemPointerDown: selectFileItem, nestedSelection, setNestedSelection,
    onOpenFilePreview: openPreview, onBoardReferenceGesture: onReferenceGesture, readOnly: true,
    onWheel, onPointerDown, onPointerMove, onPointerUp, onPointerLeave: onPointerUp, onPointerCancel: onPointerUp, onTouchViewportStart, onTouchViewportMove
  } as any);
  const unsortedPanelProps = ({
    interfaceScale: 1, isOpen: isUnsortedOpen, onOpen: () => setUnsortedOpenPath(route.path), onClose: () => setUnsortedOpenPath(null),
    items: unsortedItems, selectedItemIds: selectedFileId ? [selectedFileId] : [], canSelectItems: isPublic, onItemPointerDown: selectFileItem, readOnly: true, childCounts,
    openBoard: (boardId: any) => navigate(boardId), onBoardReferenceGesture: onReferenceGesture, theme,
    attachments, attachmentBasePath: filePath, getFileDownloadUrl, showDownloadLinks, publicFileDetailNavigation: isPublic, onOpenFilePreview: openPreview,
    itemPresentationScope, boardRef, transform
  } as any);
  const currentTitle = payload.breadcrumbs?.at(-1)?.title || 'Shared board';
  const parentBoard = route.embed ? null : payload.breadcrumbs?.at(-2);
  const crumb = parentBoard || payload.breadcrumbs?.at(-1);
  return <NoteEditingProvider><BoardLinkPresentationContext.Provider value={publicPresentation}><FileCardActionsContext.Provider value={{ onPasswordRequired }}><main className={`relative flex flex-col ${route.embed ? 'h-dvh min-h-0' : 'h-screen min-h-[480px]'}`} style={{ backgroundColor: 'var(--mila-board-bg)', color: 'var(--mila-note-text)' }} data-public-board-viewer="true">
    <BoardHeader crumb={crumb} parentBoard={parentBoard} currentTitle={currentTitle} navigateParent={navigateParent}
      toolbar={ownerPreviewFeedback.toolbar}
      report={!route.embed && <PublicBoardReport key={`${route.mode}:${route.token || route.rootId}`}
        token={route.token} preview={isPreview} />} />
    <LinkLabelProvider value={{ labels: Array.isArray(payload?.labels) ? payload.labels : [], canEdit: false }}>
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <BoardCanvas {...boardCanvasProps} />
      <UnsortedPanel {...unsortedPanelProps} />
    </div>
    </LinkLabelProvider>
    <BoardFilePreview route={route} detailItem={detailItem} attachments={attachments} openItem={openItem}
      returnFocusRef={previewReturnFocus} onPasswordRequired={onPasswordRequired}
      canNavigateImage={canNavigateImage} onNavigateImage={navigateImage} showDownloadLinks={showDownloadLinks}
      onCloseDetail={closeFileDetail} onClosePreview={() => setPreviewItem(null)} />
    <BoardReadOnlyStatus key={`${route.mode}:${route.rootId || route.token}`} isPreview={isPreview} recoveryToolbar={ownerPreviewFeedback.recoveryToolbar} canWrite={ownerPreviewFeedback.canWrite} />
  </main></FileCardActionsContext.Provider></BoardLinkPresentationContext.Provider></NoteEditingProvider>;
}

function OwnerPreviewViewer() {
  const { authState } = useAuth();
  return <PublicBoardViewerContent mode="preview" authState={authState} />;
}

export default function PublicBoardViewer({ mode = 'public', embed = false }: any) {
  return mode === 'preview' && !embed ? <OwnerPreviewViewer />
    : <PublicBoardViewerContent key={embed ? 'embed' : 'public'} mode="public" embed={embed} />;
}
