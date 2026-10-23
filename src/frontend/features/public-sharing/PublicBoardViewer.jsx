import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Grid2X2, Loader2, Lock, X } from 'lucide-react';
import BoardCanvas from '../../components/BoardCanvas.jsx';
import UnsortedPanel from '../../components/UnsortedPanel.jsx';
import NoteContentView from '../notes/NoteContentView.jsx';
import { NoteEditingProvider } from '../notes/NoteEditingContext.jsx';
import { BoardLinkPresentationContext } from '../notes/boardLinkMetadata.js';
import { SECTION_CANVAS, SECTION_UNSORTED, selectSectionItems } from '../../../shared/domain/itemSections.js';
import { useCanvasViewport } from '../canvas/useCanvasViewport.js';
import { useTheme } from '../../hooks/useTheme.js';
import PublicPasswordPrompt from './PublicPasswordPrompt.jsx';
import RasterImagePreview from '../files/RasterImagePreview.jsx';
import { isRasterImageMime } from '../files/rasterImageUtils.js';
import LinkLabelProvider from '../labels/LinkLabelProvider.jsx';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const BOARD_ID = /^[0-9A-Za-z_-]{1,128}$/;
const EMPTY_SET = new Set();
const errorText = 'This public board is unavailable. Its link may be invalid or disabled.';
const PASSWORD_REQUIRED = 'PUBLIC_LINK_PASSWORD_REQUIRED';
const PASSWORD_INCORRECT = 'PUBLIC_LINK_PASSWORD_INCORRECT';

function routeInfo(pathname, mode) {
  const match = mode === 'preview'
    ? pathname.match(/^\/publish-preview\/([^/]+)(?:\/([^/]+))?\/?$/)
    : pathname.match(/^\/publish\/([^/]+)(?:\/([^/]+))?\/?$/);
  if (!match || (mode === 'preview' ? !BOARD_ID.test(match[1]) : !TOKEN.test(match[1])) || (match[2] && !BOARD_ID.test(match[2]))) return null;
  return mode === 'preview'
    ? { mode, rootId: match[1], boardId: match[2] || null, path: pathname.replace(/\/$/, '') }
    : { mode, token: match[1], boardId: match[2] || null, path: pathname.replace(/\/$/, '') };
}

const boardPath = (route, boardId = null) => route.mode === 'preview'
  ? `/publish-preview/${encodeURIComponent(route.rootId)}${boardId && boardId !== route.rootId ? `/${encodeURIComponent(boardId)}` : ''}`
  : `/publish/${encodeURIComponent(route.token)}${boardId ? `/${encodeURIComponent(boardId)}` : ''}`;
const requestJson = async (path, signal) => {
  const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', signal, headers: { Accept: 'application/json' } });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error(data?.error || 'unavailable'), { status: response.status, code: data?.code });
  return data;
};

const fetchRoutePayload = async (route, signal) => {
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

const requestPublicUnlock = async (token, password, signal) => {
  const response = await fetch(`/api/public/${encodeURIComponent(token)}/unlock`, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ password })
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error(data?.error || 'Could not unlock this board.'), { status: response.status, code: data?.code });
  return data;
};

function DocumentPreview({ item, attachment, route, onClose, onPasswordRequired, returnFocusRef }) {
  const [preview, setPreview] = useState(null);
  const closeRef = useRef(null);
  const dialogRef = useRef(null);
  const isRaster = isRasterImageMime(attachment?.mimeType);
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    if (item?.type !== 'file' || isRaster) return undefined;
    const controller = new AbortController();
    const path = `${route.mode === 'preview' ? `/api/boards/${encodeURIComponent(route.rootId)}/publish-preview/files` : `/api/public/${encodeURIComponent(route.token)}/files`}/${encodeURIComponent(item.id)}/preview`;
    fetch(path, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal, headers: { Accept: 'application/json' } })
      .then(async response => {
        const data = await response.json().catch(() => null);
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
  }, [item?.id, item?.type, isRaster, onPasswordRequired, route]);
  useEffect(() => () => { returnFocusRef?.current?.focus?.({ preventScroll: true }); }, [returnFocusRef]);
  const onKeyDown = event => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
    if (event.key !== 'Tab') return;
    const controls = [...(dialogRef.current?.querySelectorAll('a[href], button:not(:disabled)') || [])]
      .filter(element => element instanceof HTMLElement);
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
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="presentation" onClick={onClose} onKeyDown={onKeyDown}>
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-label={`Preview ${title}`} className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded border shadow-xl" style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-note-text)' }} onClick={event => event.stopPropagation()}>
      <header className="flex items-center gap-3 border-b px-4 py-3"><h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h2>
        {downloadUrl && <a href={downloadUrl} download={title} referrerPolicy="no-referrer" className="flex items-center gap-1 rounded px-2 py-1 text-xs"><Download size={14} />Download</a>}
        <button ref={closeRef} type="button" aria-label="Close preview" onClick={onClose} className="rounded p-1"><X size={18} /></button></header>
      <div className={`flex-1 overflow-auto p-5 ${isRaster ? 'min-h-0' : 'min-h-40'}`}>
        {isDocument ? <NoteContentView data={item.data} />
          : isRaster ? <RasterImagePreview
            url={downloadUrl}
            mimeType={attachment?.mimeType}
            identity={`${route.mode}:${route.path}:${item.id}:${attachment?.id || ''}`}
            alt={title}
            onPasswordRequired={onPasswordRequired}
          />
          : preview?.error ? <p role="alert" className="text-red-600">{preview.error}</p>
            : !preview ? <p role="status">Loading file…</p>
              : preview.supported ? <><pre className="whitespace-pre-wrap break-words font-mono text-sm">{preview.text}</pre>{preview.truncated && <p className="mt-3 text-xs text-zinc-500">Preview is shortened. Download the file to see the full content.</p>}</>
                : <p>This file cannot be previewed here. Download it to open it.</p>}
      </div>
    </section>
  </div>;
}

export default function PublicBoardViewer({ mode = 'public' }) {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const route = useMemo(() => routeInfo(pathname, mode), [pathname, mode]);
  const currentRouteRef = useRef(route);
  const [result, setResult] = useState(null);
  const [previewItem, setPreviewItem] = useState(null);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockMessage, setUnlockMessage] = useState('');
  const unlockControllerRef = useRef(null);
  const [unsortedOpenPath, setUnsortedOpenPath] = useState(null);
  const previewReturnFocus = useRef(null);
  const [dragging, setDragging] = useState(null);
  const { boardRef, transform, setTransform, fitContent } = useCanvasViewport();
  const { theme } = useTheme('system');
  const loadedPath = result?.path === route?.path && result?.mode === route?.mode ? result : null;
  const payload = loadedPath?.payload || null;
  const allItems = payload?.items;
  const items = useMemo(() => selectSectionItems(allItems || [], SECTION_CANVAS), [allItems]);
  const unsortedItems = useMemo(() => selectSectionItems(allItems || [], SECTION_UNSORTED), [allItems]);
  const isUnsortedOpen = route?.path === unsortedOpenPath;
  const rootId = route?.mode === 'preview' ? route.rootId : loadedPath?.root?.boardId;
  const basePath = route ? boardPath(route) : null;
  const publicPresentation = useMemo(() => payload ? ({
    mode: route.mode,
    token: route?.token,
    rootId,
    basePath,
    boardIds: new Set([rootId, payload.boardId, ...(payload.breadcrumbs || []).map(board => board.id), ...(payload.publicBoardIds || []), ...Object.keys(payload.childRevisions || {}), ...Object.keys(payload.childCounts || {})])
  }) : null, [payload, rootId, route, basePath]);
  const gridSize = 24;

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
      setPreviewItem(null);
      setUnlockBusy(false);
      setUnlockMessage('');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    currentRouteRef.current = route;
  }, [route]);

  useEffect(() => {
    const prior = document.querySelector('meta[name="referrer"]');
    /** @type {HTMLMetaElement | null} */
    const metaPrior = prior instanceof HTMLMetaElement ? prior : null;
    const oldValue = metaPrior?.content;
    const meta = metaPrior || document.createElement('meta');
    meta.name = 'referrer';
    meta.content = 'no-referrer';
    if (!metaPrior) document.head.appendChild(meta);
    return () => {
      if (metaPrior) metaPrior.content = oldValue;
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
      } catch (error) {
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

  const unlockPublicBoard = useCallback(async password => {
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
    } catch (error) {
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
        } catch (retryError) {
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
    const onKeyDown = event => {
      if (event.key.toLowerCase() !== 'z' || event.altKey || event.ctrlKey || event.metaKey
          || event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      fitContent(items, gridSize, 64);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fitContent, items]);

  const navigate = useCallback(boardId => {
    if (!route || !payload) return;
    const inScope = boardId === loadedPath.root?.boardId || boardId === route.rootId
      || payload.breadcrumbs?.some(board => board.id === boardId)
      || payload.publicBoardIds?.includes(boardId)
      || Object.hasOwn(payload.childRevisions || {}, boardId)
      || Object.hasOwn(payload.childCounts || {}, boardId);
    if (!inScope || !BOARD_ID.test(boardId)) return;
    if (payload.boardId === boardId) return;
    const nextPath = boardPath(route, boardId === rootId ? null : boardId);
    window.history.pushState({}, '', nextPath);
    setPathname(nextPath);
    setPreviewItem(null);
    setUnlockBusy(false);
    setUnlockMessage('');
  }, [loadedPath, payload, route, rootId]);

  const navigateParent = () => {
    const parent = payload?.breadcrumbs?.at(-2);
    if (!route || !loadedPath || !parent) return;
    const nextPath = boardPath(route, parent.id === rootId ? null : parent.id);
    window.history.pushState({}, '', nextPath);
    setPathname(nextPath);
    setPreviewItem(null);
    setUnlockBusy(false);
    setUnlockMessage('');
  };

  const onReferenceGesture = useCallback((item, event, gesture) => {
    if (gesture !== 'doubleClick') return true;
    const childId = item.type === 'board' ? item.id : item.data?.targetBoardId;
    if (!childId || (!payload?.publicBoardIds?.includes(childId) && !Object.hasOwn(payload?.childRevisions || {}, childId) && !Object.hasOwn(payload?.childCounts || {}, childId) && !payload?.breadcrumbs?.some(board => board.id === childId))) return true;
    event?.stopPropagation?.();
    navigate(childId);
    return true;
  }, [navigate, payload]);

  const onWheel = event => {
    event.preventDefault();
    const rect = boardRef.current?.getBoundingClientRect();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect?.height || 800 : 1;
    if (event.ctrlKey || event.metaKey) {
      const pointX = event.clientX - (rect?.left || 0);
      const pointY = event.clientY - (rect?.top || 0);
      const factor = Math.exp(-event.deltaY * unit * 0.002);
      setTransform(current => {
        const scale = Math.max(0.1, Math.min(4, current.scale * factor));
        const ratio = scale / current.scale;
        return { scale, x: pointX - (pointX - current.x) * ratio, y: pointY - (pointY - current.y) * ratio };
      });
    } else setTransform(current => ({ ...current, x: current.x - event.deltaX * unit, y: current.y - event.deltaY * unit }));
  };
  const onPointerDown = event => {
    if (event.button !== 0 || event.target.closest('a, button, input, textarea, [contenteditable="true"], [data-board-item-id]')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging({ id: event.pointerId, x: event.clientX, y: event.clientY });
  };
  const onPointerMove = event => {
    if (!dragging || dragging.id !== event.pointerId) return;
    const dx = event.clientX - dragging.x;
    const dy = event.clientY - dragging.y;
    setDragging({ ...dragging, x: event.clientX, y: event.clientY });
    setTransform(current => ({ ...current, x: current.x + dx, y: current.y + dy }));
  };
  const onPointerUp = event => { if (dragging?.id === event.pointerId) setDragging(null); };

  if (!route || loadedPath?.error) return <main className="flex min-h-screen items-center justify-center bg-zinc-950 px-6 text-center text-white"><div className="space-y-3"><h1 className="text-xl font-semibold">{mode === 'preview' ? 'Preview unavailable' : 'Public board unavailable'}</h1><p className="max-w-md text-sm text-zinc-300">{mode === 'preview' ? 'This board preview is unavailable.' : errorText}</p>{mode === 'preview' && loadedPath?.status === 401 && <a href="/login" className="inline-block underline">Sign in</a>}</div></main>;
  if (loadedPath?.locked && route.mode === 'public') return <PublicPasswordPrompt
    key={`${route.token}:${route.path}`}
    busy={unlockBusy}
    message={unlockMessage}
    onSubmit={unlockPublicBoard}
  />;
  if (!payload) return <main className="flex min-h-screen items-center justify-center bg-zinc-950 text-white"><Loader2 size={28} className="animate-spin text-violet-400" aria-label={mode === 'preview' ? 'Loading owner preview' : 'Loading public board'} /></main>;

  const attachments = payload.attachments || {};
  const childCounts = payload.childCounts || {};
  const openPreview = (item, event) => {
    if (item?.type !== 'file' && item?.type !== 'document') return;
    previewReturnFocus.current = event?.currentTarget || document.activeElement;
    setPreviewItem({ item, attachment: attachments[item.data?.attachmentId] || null, path: route.path });
  };
  const filePath = route.mode === 'preview'
    ? `/api/boards/${encodeURIComponent(route.rootId)}/publish-preview/files`
    : `/api/public/${encodeURIComponent(route.token)}/files`;
  const getFileDownloadUrl = item => `${filePath}/${encodeURIComponent(item.id)}`;

  // These renderers infer every callback as required from their editor callers.
  // The public viewer intentionally leaves their write callbacks unset.
  const boardCanvasProps = /** @type {any} */ ({
    boardRef, transform, items, itemPresentationScope: `${route.mode}:${route.token || route.rootId}:${payload.boardId}`,
    gridSize, gridStyle: 'dots', boardBackgroundColor: 'var(--mila-board-bg)', cursorMode: 'pointer', selectedIdSet: EMPTY_SET,
    editingItemId: null, draggedIds: EMPTY_SET, drawingMode: null, adapt: value => value, theme,
    childCounts, attachments, attachmentBasePath: filePath, getFileDownloadUrl,
    onOpenFilePreview: openPreview, onBoardReferenceGesture: onReferenceGesture, readOnly: true,
    onWheel, onPointerDown, onPointerMove, onPointerUp, onPointerLeave: onPointerUp
  });
  const unsortedPanelProps = /** @type {any} */ ({
    interfaceScale: 1, isOpen: isUnsortedOpen, onOpen: () => setUnsortedOpenPath(route.path), onClose: () => setUnsortedOpenPath(null),
    items: unsortedItems, selectedItemIds: [], canSelectItems: false, readOnly: true, childCounts,
    openBoard: boardId => navigate(boardId), onBoardReferenceGesture: onReferenceGesture, theme,
    attachments, attachmentBasePath: filePath, getFileDownloadUrl, onOpenFilePreview: openPreview,
    itemPresentationScope: `${route.mode}:${route.token || route.rootId}:${payload.boardId}`, boardRef, transform
  });
  const currentTitle = payload.breadcrumbs?.at(-1)?.title || 'Shared board';
  const parentBoard = payload.breadcrumbs?.at(-2);
  return <NoteEditingProvider><BoardLinkPresentationContext.Provider value={publicPresentation}><main className="relative flex h-screen min-h-[480px] flex-col" style={{ backgroundColor: 'var(--mila-board-bg)', color: 'var(--mila-note-text)' }} data-public-board-viewer="true">
    <header className="relative z-10 flex h-12 shrink-0 items-center justify-between border-b px-3" style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text-heading)', borderColor: 'var(--mila-card-border)' }}>
      {parentBoard ? <button type="button" aria-label={`Open ${parentBoard.title}`} onClick={navigateParent} className="flex h-7 w-10 items-center justify-center rounded hover:bg-black/10"><Grid2X2 size={16} /></button> : <span className="h-7 w-10" />}
      <h1 className="absolute left-1/2 max-w-[60%] -translate-x-1/2 truncate text-center font-semibold" style={{ fontFamily: 'var(--mila-heading-font, Georgia, "Times New Roman", serif)', fontSize: '17.6px', lineHeight: '24px' }}>{currentTitle}</h1>
      <span className="ml-auto shrink-0 text-xs" style={{ color: 'var(--mila-text-secondary)' }}>Made with Milaboard</span>
    </header>
    <LinkLabelProvider value={{ labels: Array.isArray(payload?.labels) ? payload.labels : [], canEdit: false }}>
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <BoardCanvas {...boardCanvasProps} />
      <UnsortedPanel {...unsortedPanelProps} />
    </div>
    </LinkLabelProvider>
    {previewItem?.path === route.path && <DocumentPreview key={`${route.mode}:${route.path}:${previewItem.item.id}`} item={previewItem.item} attachment={previewItem.attachment} route={route} returnFocusRef={previewReturnFocus} onPasswordRequired={onPasswordRequired} onClose={() => setPreviewItem(null)} />}
    {route.mode === 'preview' && <div className="pointer-events-none absolute bottom-16 left-1/2 z-20 w-max max-w-[calc(100vw-24px)] -translate-x-1/2 rounded-[3.2px] text-center shadow" style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text-primary)', fontSize: '9.6px', lineHeight: '13.6px', minWidth: 'min(330.23px, calc(100vw - 24px))', padding: '6.4px 9.6px 5.6px' }}>This is a preview of what the board will look like when it&apos;s shared</div>}
    <footer className="pointer-events-none absolute bottom-8 left-1/2 z-20 -translate-x-1/2 rounded-[3.2px] shadow" style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text-secondary)', fontSize: '9.6px', lineHeight: '13.6px', padding: '6.4px 9.6px 5.6px 28px' }}><Lock aria-hidden="true" className="absolute left-2 top-1/2 -translate-y-1/2" size={16} />Read only</footer>
  </main></BoardLinkPresentationContext.Provider></NoteEditingProvider>;
}
