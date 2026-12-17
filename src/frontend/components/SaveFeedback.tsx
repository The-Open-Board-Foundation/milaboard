import { Download, RotateCw, Trash2 } from 'lucide-react';
import { ICON_SIZE } from '../lib/uiScale';

export default function SaveFeedback({ status, message, notes = [], canRetry, onRetry, onExport, onDiscard, protocolBlocked = false, updateRequired = false, canReloadApp = false, onReloadApp, abovePresentationFocus = false, legacyRecovery = false, storageUnavailable = false }: any) {
  if (status !== 'conflict' && !protocolBlocked && !updateRequired && !legacyRecovery) return null;
  const layerClass = abovePresentationFocus ? 'relative z-banner' : 'z-sticky';
  return (
    <>
      {legacyRecovery && (
        <div role="alert" className={`${layerClass} mx-4 my-1 max-h-[30vh] max-w-xl shrink-0 self-start overflow-auto text-xs text-label`}>
          This tab has older edits that could not be opened. Save a copy before removing them.
          <div className="mt-1 flex flex-wrap gap-3 font-semibold">
            <button type="button" onClick={onExport} className="inline-flex items-center gap-1"><Download size={ICON_SIZE.sm} />Save a copy</button>
            {!storageUnavailable && <button type="button" onClick={onDiscard} className="inline-flex items-center gap-1"><Trash2 size={ICON_SIZE.sm} />Remove older edits</button>}
          </div>
        </div>
      )}
      {(status === 'conflict' || protocolBlocked || updateRequired) && (
        <div role="alert" className={`${layerClass} mx-4 my-1 max-h-[30vh] max-w-xl shrink-0 self-start overflow-auto text-xs text-label`}>
          {notes.length ? 'Someone else edited this note. Compare both versions before you discard any edits.'
            : storageUnavailable ? 'This browser cannot keep your edits. Allow site storage to edit this board.'
            : updateRequired ? 'Saving is paused. Your edits are still in this tab.'
            : /recovery|revision|mutation|envelope|archive/i.test(message) ? 'We could not save these changes. Your edits are still in this tab.'
            : message || 'We could not save these changes.'}
          {notes.map((note: { id: string; local: string; saved: string; location: string }) => (
            <details key={note.id} className="mt-1">
              <summary className="cursor-pointer">Compare notes</summary>
              <dl className="grid gap-1 break-words whitespace-pre-wrap">
                <dt className="font-semibold">Your edits</dt>
                <dd>{note.local || 'Empty note'}</dd>
                <dt className="font-semibold">Saved version</dt>
                <dd>{note.location}</dd>
                {(!note.location || note.saved) && <dd>{note.saved || 'Empty note'}</dd>}
              </dl>
            </details>
          ))}
          <div className="mt-1 flex flex-wrap gap-3 font-semibold">
            {canRetry && <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-semibold"><RotateCw size={ICON_SIZE.sm} />Retry save</button>}
            {(protocolBlocked || updateRequired) && <button type="button" onClick={onReloadApp} disabled={!canReloadApp} aria-label="Reload app and keep unsaved work" title="Reload the app. Your edits stay in this tab." className="inline-flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-50"><RotateCw size={ICON_SIZE.sm} />Reload app</button>}
            {!legacyRecovery && !storageUnavailable && <><button type="button" onClick={onExport} aria-label="Download unsaved work" title="Download unsaved work" className="inline-flex items-center gap-1"><Download size={ICON_SIZE.sm} />Save a copy</button><button type="button" onClick={onDiscard} aria-label="Discard unsaved work and reload" title="Discard unsaved work and reload" className="inline-flex items-center gap-1"><Trash2 size={ICON_SIZE.sm} />Discard all unsaved edits</button></>}
          </div>
        </div>
      )}
    </>
  );
}
