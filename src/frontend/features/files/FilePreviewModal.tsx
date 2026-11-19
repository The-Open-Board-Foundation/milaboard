import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileText, X } from 'lucide-react';
import { attachmentDownloadUrl, attachmentPdfPreviewUrl, attachmentPreviewUrl, isPdfAttachment } from './attachmentTransport';
import ImageViewerContent from './ImageViewerContent';
import { isRasterImageMime } from './rasterImageUtils';
import ImageNavigationControls from './ImageNavigationControls';
import { imageNavigationKey } from './imageNavigation';
import { useImageBackgroundClose } from './useImageBackgroundClose';
import { useImageViewerChrome } from './useImageViewerChrome';
import { ICON_SIZE } from '../../lib/uiScale';

const PdfCanvasPreview = lazy(() => import('./PdfCanvasPreview'));

export default function FilePreviewModal({ path, attachment, item, title, onClose, onRetry, returnFocusRef, canNavigateImage = false, onNavigateImage = undefined, status = 'open', error = '', scopeKey = '' }: any) {
  const [preview, setPreview] = useState<any>(null);
  const closeRef = useRef<any>(null);
  const isPdf = isPdfAttachment(attachment);
  const { dialogRef, toolbarRef, zoomed, onZoomChange } = useImageViewerChrome();
  const imageBackgroundClose = useImageBackgroundClose(isRasterImageMime(attachment?.mimeType), onClose);

  useEffect(() => {
    if (status !== 'open' || !attachment?.id || !path || isRasterImageMime(attachment?.mimeType) || isPdf) {
      closeRef.current?.focus({ preventScroll: true });
      return undefined;
    }
    const controller = new AbortController();
    const requestKey = `${scopeKey}\u0000${path}\u0000${attachment.id}`;
    fetch(attachmentPreviewUrl(path, attachment.id), { credentials: 'same-origin', signal: controller.signal })
      .then(async response => {
        const body = await response.json().catch((): any => null);
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(body?.error || 'Preview is not available.');
        setPreview({ requestKey, loading: false, text: String(body?.text || ''), supported: body?.supported === true, truncated: body?.truncated === true, error: '' });
      })
      .catch(error => {
        if (!controller.signal.aborted && error?.name !== 'AbortError') setPreview({ requestKey, loading: false, text: '', supported: false, truncated: false, error: error?.message || 'Preview is not available.' });
      });
    closeRef.current?.focus({ preventScroll: true });
    return () => controller.abort();
  }, [attachment?.id, attachment?.mimeType, attachment?.name, isPdf, path, scopeKey, status]);

  useEffect(() => () => returnFocusRef?.current?.focus?.({ preventScroll: true }), [returnFocusRef]);

  const onKeyDown = (event: any) => {
    event.stopPropagation();
    if (imageNavigationKey(event, canNavigateImage, onNavigateImage)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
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

  const downloadUrl = attachment?.id && path ? attachmentDownloadUrl(path, attachment.id) : '';
  const isRaster = isRasterImageMime(attachment?.mimeType);
  const requestKey = `${scopeKey}\u0000${path}\u0000${attachment?.id || ''}`;
  const isLoading = status !== 'error' && !error && (status === 'flushing' || status === 'resolving' || status === 'waiting' || (status === 'open' && !isRaster && !isPdf && (!preview || preview.requestKey !== requestKey || preview.loading)));
  return createPortal(
    <div className={`fixed inset-0 z-banner flex items-center justify-center ${isRaster ? 'bg-black/70' : 'bg-black/55 p-4'}`} role="presentation"
      onPointerDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}
      onClick={event => event.stopPropagation()} onKeyDown={onKeyDown}>
      <section ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Preview ${title}`} className={isRaster ? 'mila-image-modal' : 'flex h-[90vh] w-[80vw] max-w-300 max-sm:w-[calc(100vw-32px)] flex-col overflow-hidden rounded border shadow-xl'} style={isRaster ? undefined : { backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text)' }} {...imageBackgroundClose}>
        <header ref={toolbarRef} inert={isRaster && zoomed} aria-hidden={isRaster && zoomed} className={isRaster ? 'mila-image-modal-toolbar' : 'flex items-center gap-3 border-b px-4 py-3'} style={isRaster ? { visibility: zoomed ? 'hidden' : 'visible' } : { borderColor: 'var(--mila-border)' }}>
          {!isRaster && <FileText size={ICON_SIZE.lg} aria-hidden="true" />}<h2 className={isRaster ? 'sr-only' : 'min-w-0 flex-1 truncate text-sm font-semibold'}>{title}</h2>
          {isRaster && <ImageNavigationControls canNavigate={canNavigateImage} onNavigate={onNavigateImage} />}
          {downloadUrl && <a href={downloadUrl} download={attachment?.name || title} referrerPolicy="no-referrer" aria-label="Download" className="flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-white/10"><Download size={isRaster ? 18 : 14} />{!isRaster && 'Download'}</a>}
          <button ref={closeRef} type="button" aria-label="Close preview" onClick={onClose} className="rounded p-1 hover:bg-black/5"><X size={ICON_SIZE.lg} /></button>
        </header>
        <div className={isRaster ? 'mila-image-modal-content' : 'flex-1 min-h-40 overflow-auto p-4'}>
          {isLoading ? <p role="status">Loading file…</p>
            : status === 'error' || error ? <div className="flex flex-col items-start gap-3"><p role="alert" className="text-danger-text">{error || 'This file is not available.'}</p><button type="button" onClick={onRetry} className="rounded border px-3 py-1.5 text-sm">Retry</button></div>
              : isPdf ? <Suspense fallback={<p role="status">Loading PDF viewer…</p>}><PdfCanvasPreview key={requestKey} url={attachmentPdfPreviewUrl(path, attachment?.id)} scopeKey={requestKey} /></Suspense>
              : isRaster ? <ImageViewerContent
                item={item}
                url={downloadUrl}
                mimeType={attachment?.mimeType}
                identity={`${scopeKey}\u0000${attachment?.id || ''}`}
                title={title}
                onZoomChange={onZoomChange}
              />
              : preview?.error ? <p role="alert" className="text-danger-text">{preview.error}</p>
              : preview?.supported ? <><pre className="whitespace-pre-wrap break-words font-mono text-sm">{preview.text}</pre>{preview.truncated && <p className="mt-3 text-xs opacity-70">Preview is shortened. Download the file to see the full content.</p>}</>
                : <p>This file cannot be previewed here. Download it to open it.</p>}
        </div>
      </section>
    </div>,
    document.body
  );
}
