import { Download, RotateCw, Trash2 } from 'lucide-react';

export default function SaveRecoveryBanner({ status, message, canRetry, onRetry, onExport, onDiscard, protocolBlocked = false, updateRequired = false, canReloadApp = false, onReloadApp }) {
  if (status !== 'conflict' && status !== 'error' && !protocolBlocked && !updateRequired) return null;
  return (
    <div role="alert" className="z-20 flex w-full shrink-0 flex-wrap items-center justify-between gap-2 border-b border-red-400/30 bg-red-950/95 px-4 py-2 text-xs text-red-100 shadow-sm">
      <span className="min-w-0 flex-1 break-words">{message || 'The save did not complete. Your changes are kept for recovery.'}</span>
      <div className="flex max-w-full shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
        {canRetry && <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-semibold underline underline-offset-2"><RotateCw size={13} />Retry save</button>}
        {(protocolBlocked || updateRequired) && <button type="button" onClick={onReloadApp} disabled={!canReloadApp} aria-label="Reload app and keep unsaved work" title="Reload the app. Unsaved work is kept in browser recovery storage." className="inline-flex items-center gap-1 underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"><RotateCw size={13} />Reload app</button>}
        <button type="button" onClick={onExport} aria-label="Download unsaved work" title="Download unsaved work" className="inline-flex items-center gap-1 underline underline-offset-2"><Download size={13} />Download</button>
        <button type="button" onClick={onDiscard} aria-label="Discard unsaved work and reload" title="Discard unsaved work and reload" className="inline-flex items-center gap-1 underline underline-offset-2"><Trash2 size={13} />Discard and reload</button>
      </div>
    </div>
  );
}
