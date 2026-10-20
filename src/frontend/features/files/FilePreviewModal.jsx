import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileText, X } from 'lucide-react';
import { attachmentDownloadUrl, attachmentPreviewUrl } from './attachmentTransport.js';
import RasterImagePreview from './RasterImagePreview.jsx';
import { isRasterImageMime } from './rasterImageUtils.js';

export default function FilePreviewModal({ path, attachment, title, onClose, onRetry, returnFocusRef, status = 'open', error = '', scopeKey = '' }) {
  const [preview, setPreview] = useState(null);
  const closeRef = useRef(null);
  const dialogRef = useRef(null);

  useEffect(() => {
    if (status !== 'open' || !attachment?.id || !path || isRasterImageMime(attachment?.mimeType)) {
      closeRef.current?.focus({ preventScroll: true });
      return undefined;
    }
    const controller = new AbortController();
    const requestKey = `${scopeKey}\u0000${path}\u0000${attachment.id}`;
    fetch(attachmentPreviewUrl(path, attachment.id), { credentials: 'same-origin', signal: controller.signal })
      .then(async response => {
        const body = await response.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(body?.error || 'Preview is not available.');
        setPreview({ requestKey, loading: false, text: String(body?.text || ''), supported: body?.supported === true, truncated: body?.truncated === true, error: '' });
      })
      .catch(error => {
        if (!controller.signal.aborted && error?.name !== 'AbortError') setPreview({ requestKey, loading: false, text: '', supported: false, truncated: false, error: error?.message || 'Preview is not available.' });
      });
    closeRef.current?.focus({ preventScroll: true });
    return () => controller.abort();
  }, [attachment?.id, attachment?.mimeType, path, scopeKey, status]);

  useEffect(() => () => returnFocusRef?.current?.focus?.({ preventScroll: true }), [returnFocusRef]);

  const onKeyDown = event => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = [...(dialogRef.current?.querySelectorAll('a[href], button:not(:disabled)') || [])]
      .filter(element => element instanceof HTMLElement);
    if (!controls.length) return;
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };

  const downloadUrl = attachment?.id && path ? attachmentDownloadUrl(path, attachment.id) : '';
  const isRaster = isRasterImageMime(attachment?.mimeType);
  const requestKey = `${scopeKey}\u0000${path}\u0000${attachment?.id || ''}`;
  const isLoading = status !== 'error' && !error && (status === 'flushing' || status === 'resolving' || status === 'waiting' || (status === 'open' && !isRaster && (!preview || preview.requestKey !== requestKey || preview.loading)));
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4" role="presentation"
      onPointerDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}
      onClick={event => event.stopPropagation()} onKeyDown={onKeyDown}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-label={`Preview ${title}`} className="flex h-[90vh] w-[80vw] max-w-[calc(1200px*var(--mila-ui-scale))] max-sm:w-[calc(100vw-32px)] flex-col overflow-hidden rounded border shadow-xl" style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text)' }}>
        <header className="flex items-center gap-3 border-b px-4 py-3" style={{ borderColor: 'var(--mila-border)' }}>
          <FileText size={18} aria-hidden="true" /><h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h2>
          {downloadUrl && <a href={downloadUrl} download={attachment?.name || title} referrerPolicy="no-referrer" className="flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-black/5"><Download size={14} />Download</a>}
          <button ref={closeRef} type="button" aria-label="Close preview" onClick={onClose} className="rounded p-1 hover:bg-black/5"><X size={17} /></button>
        </header>
        <div className={`flex-1 overflow-auto p-4 ${isRaster ? 'min-h-0' : 'min-h-40'}`}>
          {isLoading ? <p role="status">Loading file…</p>
            : status === 'error' || error ? <div className="flex flex-col items-start gap-3"><p role="alert" className="text-red-500">{error || 'This file is not available.'}</p><button type="button" onClick={onRetry} className="rounded border px-3 py-1.5 text-sm">Retry</button></div>
              : isRaster ? <RasterImagePreview
                url={downloadUrl}
                mimeType={attachment?.mimeType}
                identity={`${scopeKey}\u0000${attachment?.id || ''}`}
                alt={title}
              />
              : preview?.error ? <p role="alert" className="text-red-500">{preview.error}</p>
              : preview?.supported ? <><pre className="whitespace-pre-wrap break-words font-mono text-sm">{preview.text}</pre>{preview.truncated && <p className="mt-3 text-xs opacity-70">Preview is shortened. Download the file to see the full content.</p>}</>
                : <p>This file cannot be previewed here. Download it to open it.</p>}
        </div>
      </section>
    </div>,
    document.body
  );
}
