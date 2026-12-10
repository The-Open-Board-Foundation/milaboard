import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Crop, Download, ExternalLink, FileText, Pencil, X } from 'lucide-react';
import { attachmentDownloadUrl, attachmentPdfPreviewUrl, attachmentPreviewUrl, isPdfAttachment } from './attachmentTransport';
import ImageViewerContent from './ImageViewerContent';
import ImageCropRotateEditor from './ImageCropRotateEditor';
import { isRasterImageMime } from './rasterImageUtils';
import ImageNavigationControls from './ImageNavigationControls';
import { imageNavigationKey } from './imageNavigation';
import { useImageBackgroundClose } from './useImageBackgroundClose';
import { useImageViewerChrome } from './useImageViewerChrome';
import { ICON_SIZE } from '../../lib/uiScale';
import { Button, Spinner } from '@the-open-board-foundation/milaboard-design/react';

const PdfCanvasPreview = lazy(() => import('./PdfCanvasPreview'));

function getDownloadUrl(path: string, attachmentId?: string) {
  return attachmentId && path ? attachmentDownloadUrl(path, attachmentId) : '';
}

function getOpenInTabUrl(downloadUrl: string, itemId: string | undefined, imageName: string) {
  if (!downloadUrl) return '';
  if (itemId) return `/media/images/${encodeURIComponent(itemId)}/${encodeURIComponent(imageName)}`;
  return `${downloadUrl}${downloadUrl.includes('?') ? '&' : '?'}inline=1`;
}

function isPreviewLoading(status: string, error: string, waitsForText: boolean, preview: any, requestKey: string) {
  if (status === 'error' || error) return false;
  if (status === 'flushing' || status === 'resolving' || status === 'waiting') return true;
  return status === 'open' && waitsForText && (!preview || preview.requestKey !== requestKey || preview.loading);
}

export default function FilePreviewModal({ path, attachment, item, title, onClose, onRetry, returnFocusRef, canNavigateImage = false, onNavigateImage, onDrawOn, onReplaceImage, status = 'open', error = '', scopeKey = '' }: any) {
  const [preview, setPreview] = useState<any>(null);
  const [editingImage, setEditingImage] = useState(false);
  const closeRef = useRef<any>(null);
  const isPdf = isPdfAttachment(attachment);
  const { dialogRef, toolbarRef, zoomed, onZoomChange } = useImageViewerChrome();
  const attachmentId = attachment?.id;
  const mimeType = attachment?.mimeType;
  const attachmentName = attachment?.name;
  const isRaster = isRasterImageMime(mimeType);
  const imageBackgroundClose = useImageBackgroundClose(isRaster && !editingImage, onClose);

  useEffect(() => {
    if (status !== 'open' || !attachmentId || !path || isRaster || isPdf) {
      closeRef.current?.focus({ preventScroll: true });
      return undefined;
    }
    const controller = new AbortController();
    const requestKey = `${scopeKey}\u0000${path}\u0000${attachmentId}`;
    fetch(attachmentPreviewUrl(path, attachmentId), { credentials: 'same-origin', signal: controller.signal })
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
  }, [attachmentId, attachmentName, isPdf, isRaster, mimeType, path, scopeKey, status]);

  useEffect(() => () => returnFocusRef?.current?.focus?.({ preventScroll: true }), [returnFocusRef]);

  const onKeyDown = (event: any) => {
    event.stopPropagation();
    if (!editingImage && imageNavigationKey(event, canNavigateImage, onNavigateImage)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (editingImage) setEditingImage(false);
      else onClose();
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

  const downloadUrl = getDownloadUrl(path, attachmentId);
  const requestKey = `${scopeKey}\u0000${path}\u0000${attachmentId || ''}`;

  const renderRasterActions = () => {
    const openInTabUrl = getOpenInTabUrl(downloadUrl, item?.id, attachmentName || title || 'image');
    return (
      <>
        {onDrawOn && (
          <Button variant="ghost" size="small"
            type="button"
            onClick={() => onDrawOn()}
            className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 text-ui-sm font-medium text-white/80 transition-colors duration-fast hover:text-white"
          >
            <Pencil size={ICON_SIZE.sm} />
            <span>Draw on</span>
          </Button>
        )}
        {onReplaceImage && downloadUrl && (
          <Button variant="ghost" size="small"
            type="button"
            onClick={() => setEditingImage(true)}
            className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 text-ui-sm font-medium text-white/80 transition-colors duration-fast hover:text-white"
          >
            <Crop size={ICON_SIZE.sm} />
            <span>Edit</span>
          </Button>
        )}
        {(onDrawOn || (onReplaceImage && downloadUrl)) && (
          <span aria-hidden="true" className="h-4 w-px bg-white/20" />
        )}
        {openInTabUrl && (
          <a href={openInTabUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label="Open original image" className="flex cursor-pointer items-center rounded p-1 text-white/75 transition-colors duration-fast hover:text-white">
            <ExternalLink size={ICON_SIZE.md} />
          </a>
        )}
        {downloadUrl && (
          <a href={downloadUrl} download={attachmentName || title} referrerPolicy="no-referrer" aria-label="Download" className="flex cursor-pointer items-center rounded p-1 text-white/75 transition-colors duration-fast hover:text-white">
            <Download size={ICON_SIZE.md} />
          </a>
        )}
        <ImageNavigationControls canNavigate={canNavigateImage} onNavigate={onNavigateImage} />
      </>
    );
  };

  const renderToolbar = () => (
    !(isRaster && editingImage) && (
      <header ref={toolbarRef} inert={isRaster && zoomed} aria-hidden={isRaster && zoomed} className={isRaster ? 'mila-image-modal-toolbar' : 'flex items-center gap-3 border-b px-4 py-3'} style={isRaster ? { visibility: zoomed ? 'hidden' : 'visible' } : { borderColor: 'var(--mila-border)' }}>
        {!isRaster && <FileText size={ICON_SIZE.lg} aria-hidden="true" />}<h2 className={isRaster ? 'sr-only' : 'min-w-0 flex-1 truncate text-sm font-semibold'}>{title}</h2>
        {isRaster ? renderRasterActions() : (
          <>
            {downloadUrl && <a href={downloadUrl} download={attachmentName || title} referrerPolicy="no-referrer" aria-label="Download" className="flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-white/10"><Download size={ICON_SIZE.sm} />Download</a>}
            <Button ref={closeRef} variant="ghost" size="small" type="button" aria-label="Close preview" onClick={onClose} className="rounded p-1 hover:bg-hover-soft"><X size={ICON_SIZE.lg} /></Button>
          </>
        )}
      </header>
    )
  );

  const renderRaster = () => {
    if (editingImage) {
      return <ImageCropRotateEditor
        url={downloadUrl}
        mimeType={mimeType || 'image/png'}
        fileName={attachmentName || title || 'image'}
        onCancel={() => setEditingImage(false)}
        onSave={file => {
          setEditingImage(false);
          onReplaceImage?.(file);
        }}
      />;
    }
    return <ImageViewerContent
      item={item}
      url={downloadUrl}
      mimeType={mimeType}
      identity={`${scopeKey}\u0000${attachmentId || ''}`}
      title={title}
      onZoomChange={onZoomChange}
    />;
  };

  const renderPreview = () => {
    if (isPreviewLoading(status, error, !isRaster && !isPdf, preview, requestKey)) {
      return <p role="status"><Spinner size="sm" label="Loading file" /></p>;
    }
    if (status === 'error' || error) {
      return <div className="flex flex-col items-start gap-3"><p role="alert" className="text-danger-text">{error || 'This file is not available.'}</p><Button variant="secondary" size="small" type="button" onClick={onRetry}>Retry</Button></div>;
    }
    if (isPdf) {
      return <Suspense fallback={<p role="status"><Spinner size="sm" label="Loading PDF viewer" /></p>}><PdfCanvasPreview key={requestKey} url={attachmentPdfPreviewUrl(path, attachmentId)} scopeKey={requestKey} /></Suspense>;
    }
    if (isRaster) return renderRaster();
    if (preview?.error) return <p role="alert" className="text-danger-text">{preview.error}</p>;
    if (preview?.supported) {
      return <><pre className="whitespace-pre-wrap break-words font-mono text-sm">{preview.text}</pre>{preview.truncated && <p className="mt-3 text-xs opacity-70">Preview is shortened. Download the file to see the full content.</p>}</>;
    }
    return <p>This file cannot be previewed here. Download it to open it.</p>;
  };

  const renderRasterClose = () => (
    isRaster && (
          <Button
            ref={closeRef}
            type="button"
            aria-label="Close preview"
            onClick={onClose}
            className="fixed right-4 top-4 z-raised cursor-pointer rounded p-1.5 text-white/60 transition-colors duration-fast hover:text-white"
          >
            <X size={ICON_SIZE.lg} />
          </Button>
        )
  );

  return createPortal(
    <div className={`mila-backdrop-enter fixed inset-0 z-banner flex items-center justify-center ${isRaster ? 'bg-black/80' : 'bg-black/55 p-4'}`} role="presentation"
      onPointerDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}
      onClick={event => event.stopPropagation()} onKeyDown={onKeyDown}>
      <section ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Preview ${title}`} className={isRaster ? 'mila-image-modal' : 'mila-modal-enter flex h-[90vh] w-[80vw] max-w-300 max-sm:w-[calc(100vw-32px)] flex-col overflow-hidden rounded border shadow-xl'} style={isRaster ? undefined : { backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text)' }} {...imageBackgroundClose}>
        {renderRasterClose()}
        {renderToolbar()}
        <div className={isRaster ? 'mila-image-modal-content mila-modal-enter' : 'flex-1 min-h-40 overflow-auto p-4'}>
          {renderPreview()}
        </div>
      </section>
    </div>,
    document.body
  );
}
