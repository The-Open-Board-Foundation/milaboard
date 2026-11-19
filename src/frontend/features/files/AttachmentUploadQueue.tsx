import { RotateCw, X } from 'lucide-react';
import { ICON_SIZE } from '../../lib/uiScale';

export default function AttachmentUploadQueue({ uploads, onCancel, onRetry, onDismiss }: any) {
  const visible = uploads.filter((upload: any) => upload.status !== 'cancelled');
  if (!visible.length) return null;
  return (
    <section aria-label="File uploads" className="fixed bottom-4 right-4 z-toast w-[min(calc(360px*var(--mila-ui-scale)),calc(100vw-32px))] rounded border p-3 shadow-xl" style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text)', borderColor: 'var(--mila-border)' }}>
      <header className="mb-2 flex items-center">
        <h2 className="min-w-0 flex-1 text-sm font-semibold">File uploads</h2>
        <button type="button" aria-label="Dismiss upload list" onClick={onDismiss} className="rounded p-1 hover:bg-black/5"><X size={ICON_SIZE.md} /></button>
      </header>
      <ul className="max-h-64 space-y-2 overflow-y-auto">
        {visible.map((upload: any) => (
          <li key={upload.id} className="min-w-0 text-xs">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate" title={upload.name || upload.attachment?.name}>{upload.name || upload.attachment?.name || 'File'}</span>
              {upload.status === 'error' && <button type="button" onClick={() => onRetry(upload.id)} className="flex items-center gap-1 rounded px-1.5 py-1 hover:bg-black/5"><RotateCw size={ICON_SIZE.sm} />Retry</button>}
              {['queued', 'uploading'].includes(upload.status) && <button type="button" onClick={() => onCancel(upload.id)} className="rounded px-1.5 py-1 hover:bg-black/5">Cancel</button>}
            </div>
            {upload.status === 'uploading' && <div className="mt-1 h-1 overflow-hidden rounded bg-black/10"><div className="h-full bg-accent transition-[width]" style={{ width: `${upload.progress || 0}%` }} /></div>}
            {upload.status === 'queued' && <p className="mt-0.5 opacity-65">Waiting to upload</p>}
            {upload.status === 'uploading' && <p className="mt-0.5 opacity-65">Uploading {upload.progress || 0}%</p>}
            {upload.status === 'complete' && <p className="mt-0.5 text-green-600">Added to this board</p>}
            {upload.status === 'error' && <p role="alert" className="mt-0.5 text-danger-text">{upload.error}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
