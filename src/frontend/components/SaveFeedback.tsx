import { Download, RotateCw, Trash2 } from 'lucide-react';
import { ICON_SIZE } from '../lib/uiScale';

export default function SaveFeedback({ status, message, notes = [], canRetry, onRetry, onExport, onDiscard, protocolBlocked = false, updateRequired = false, canReloadApp = false, onReloadApp, abovePresentationFocus = false, legacyRecovery = false, legacyRecoveryVersion = null, legacyRecoveryRemaining = 0, legacyRecoveryCheckFailed = false, storageUnavailable = false }: any) {
  if (status !== 'conflict' && status !== 'error' && !protocolBlocked && !updateRequired && !legacyRecovery) return null;
  const layerClass = abovePresentationFocus ? 'relative z-banner' : 'z-sticky';
  return (
    <>
      {legacyRecovery && (
        <div role="alert" className={`${layerClass} mx-4 my-1 max-h-[30vh] max-w-xl shrink-0 self-start overflow-auto text-xs text-label`}>
          Legacy recovery data (v{legacyRecoveryVersion}) is present in this tab. Editing is paused. Download it before you discard it.{legacyRecoveryRemaining > 0 ? ` ${legacyRecoveryRemaining} older-format record${legacyRecoveryRemaining === 1 ? '' : 's'} will remain for the next reload.` : ''}{legacyRecoveryCheckFailed ? ' Browser storage blocked a check for other legacy records.' : ''}
          <div className="mt-1 flex flex-wrap gap-3 font-semibold">
            <button type="button" onClick={onExport} aria-label={`Download legacy recovery data v${legacyRecoveryVersion}`} className="inline-flex items-center gap-1"><Download size={ICON_SIZE.sm} />Download v{legacyRecoveryVersion} data</button>
            {!storageUnavailable && <button type="button" onClick={onDiscard} aria-label={`Discard legacy recovery data v${legacyRecoveryVersion} and reload`} className="inline-flex items-center gap-1"><Trash2 size={ICON_SIZE.sm} />Discard v{legacyRecoveryVersion}</button>}
          </div>
        </div>
      )}
      {(status === 'conflict' || status === 'error' || protocolBlocked || updateRequired) && (
        <div role="alert" className={`${layerClass} mx-4 my-1 max-h-[30vh] max-w-xl shrink-0 self-start overflow-auto text-xs text-label`}>
          {message || 'The save did not complete. Your changes are kept for recovery.'}
          {notes.map((note: { id: string; local: string; saved: string; location: string }) => (
            <details key={note.id} className="mt-1">
              <summary className="cursor-pointer">Compare note versions</summary>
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
            {(protocolBlocked || updateRequired) && <button type="button" onClick={onReloadApp} disabled={!canReloadApp} aria-label="Reload app and keep unsaved work" title="Reload the app. Unsaved work is kept in browser recovery storage." className="inline-flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-50"><RotateCw size={ICON_SIZE.sm} />Reload app</button>}
            {!legacyRecovery && !storageUnavailable && <><button type="button" onClick={onExport} aria-label="Download unsaved work" title="Download unsaved work" className="inline-flex items-center gap-1"><Download size={ICON_SIZE.sm} />Download</button><button type="button" onClick={onDiscard} aria-label="Discard unsaved work and reload" title="Discard unsaved work and reload" className="inline-flex items-center gap-1"><Trash2 size={ICON_SIZE.sm} />Discard and reload</button></>}
          </div>
        </div>
      )}
    </>
  );
}
