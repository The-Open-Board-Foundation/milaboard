import SaveFeedback from '../components/SaveFeedback';
import { onDemandDialog } from '../components/onDemandDialog';
import QuickNotesPanel from '../features/quick-notes/QuickNotesPanel';

import type { WorkspaceView } from '../AuthenticatedWorkspace';

const SyncDuplicatePrompt = onDemandDialog(() => import('../../cards/note/SyncDuplicatePrompt'), 'Synced note choice', props => props.onDismiss());

export function WorkspaceQuickNotes({
  isQuickNotesOpen, quickNotes, openQuickNotesCapture, transferQuickNote, isReadOnly, boardTrashed,
  isColumnContainer, boardLoaded, loadedBoardKey, coordinatorBoardKey, boardRef, transform,
  quickNotesTriggerRef, closeQuickNotes
}: WorkspaceView['quickNotes']) {
  return (
    <QuickNotesPanel
            isOpen={isQuickNotesOpen}
            items={quickNotes.items}
            totalCount={quickNotes.totalCount}
            loading={quickNotes.loading}
            error={quickNotes.error}
            hasMore={Boolean(quickNotes.nextCursor)}
            loadingMore={quickNotes.loadingMore}
            onRetry={quickNotes.refresh}
            onLoadMore={quickNotes.loadMore}
            onOpenCapture={openQuickNotesCapture}
            onTransfer={transferQuickNote}
            canTransfer={!isReadOnly && !boardTrashed && !isColumnContainer && boardLoaded && loadedBoardKey === coordinatorBoardKey}
            boardRef={boardRef}
            transform={transform}
            triggerRef={quickNotesTriggerRef}
            onClose={closeQuickNotes}
          />
  );
}

export function WorkspaceSaveRecovery({
  operationCoordinator, coordinatorBoardKey, presentationFocusItem
}: WorkspaceView['saveRecovery']) {
  return (
    <SaveFeedback
            status={operationCoordinator.status}
            message={operationCoordinator.retryBlockedMessage || operationCoordinator.error}
            notes={operationCoordinator.getRecoveryNotes(coordinatorBoardKey)}
            canRetry={operationCoordinator.canRetryPending}
            protocolBlocked={operationCoordinator.protocolBlocked}
            updateRequired={operationCoordinator.protocolBlocked || (operationCoordinator.recoveryInvalid && !operationCoordinator.legacyRecovery && !operationCoordinator.recoveryUnavailable)}
            canReloadApp={operationCoordinator.canReloadApp}
            legacyRecovery={operationCoordinator.legacyRecovery}
            storageUnavailable={operationCoordinator.recoveryUnavailable}
            onRetry={() => { void operationCoordinator.retryPending?.(); }}
            onReloadApp={() => operationCoordinator.reloadApp?.()}
            onExport={() => operationCoordinator.exportRecovery?.()}
            onDiscard={() => {
              const prompt = operationCoordinator.legacyRecovery
                ? 'Remove these older edits and reload? Other edits will stay in this tab.'
                : 'Discard unsaved work and reload saved boards?';
              if (window.confirm(prompt)) operationCoordinator.discardAndReload?.();
            }}
            abovePresentationFocus={Boolean(presentationFocusItem)}
          />
  );
}

export function WorkspaceAlerts({
  logoutPending, logoutError, authError, requestLogout, boardArchiveImport, isSettingsOpen, settingsSaveStatus,
  settingsSaveError, retrySettingsSave, copyCommands, operationCoordinator, dismissedSyncPrompt, syncPromptKey,
  setDismissedSyncPrompt
}: WorkspaceView['alerts']) {
  return (
    <>
      {!logoutPending && (logoutError || authError) && (
        <div role="alert" className="fixed bottom-4 right-4 z-modal max-w-sm rounded-lg bg-surface px-3 py-2 text-sm text-label shadow-md">
          <p>{logoutError || authError}</p>
          <button onClick={requestLogout} className="mt-2 rounded bg-raised px-3 py-1 text-xs font-semibold hover:bg-raised">Try log out again</button>
        </div>
      )}
      {boardArchiveImport.importError && !isSettingsOpen && (
        <div role="alert" className="fixed bottom-20 left-4 z-notice flex max-w-md items-center gap-3 rounded-lg bg-surface px-3 py-2 text-sm text-label shadow-md">
          <span>{boardArchiveImport.importError}</span>
          <button type="button" onClick={boardArchiveImport.dismissImportError} className="shrink-0 font-semibold">Dismiss</button>
        </div>
      )}
      {settingsSaveStatus === 'error' && !isSettingsOpen && (
        <div role="alert" className="fixed bottom-20 left-4 z-notice flex max-w-md items-center gap-3 rounded-lg bg-surface px-3 py-2 text-sm text-label shadow-md">
          <span>{settingsSaveError || 'Settings could not be saved.'}</span>
          <button onClick={retrySettingsSave} className="shrink-0 font-semibold">Retry</button>
        </div>
      )}
      {copyCommands.commandError && (
        <div role="alert" className="absolute left-1/2 top-[76px] z-bar flex -translate-x-1/2 items-center gap-3 rounded-lg bg-surface px-3 py-2 text-sm text-label shadow-md">
          <span>{copyCommands.commandError}</span>
          <button type="button" className="rounded px-2 py-1 hover:bg-raised" onClick={copyCommands.clearCommandError}>Dismiss</button>
        </div>
      )}
      {operationCoordinator.storageWriteWarning && (
        <div className="fixed bottom-4 left-4 z-notice flex max-w-md flex-wrap items-center gap-3 rounded-lg bg-surface px-3 py-2 text-sm text-label shadow-md">
          <span role="status" className="min-w-0">{operationCoordinator.storageWriteWarning}</span>
          <button
            type="button"
            onClick={() => operationCoordinator.exportRecovery?.()}
            aria-label="Download unsaved work"
            title="Save a copy of your edits."
            className="shrink-0 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
          >
            Save a copy
          </button>
        </div>
      )}
      {copyCommands.syncPromptOpen && dismissedSyncPrompt !== syncPromptKey && <SyncDuplicatePrompt targetIds={copyCommands.syncPromptTargetIds} onChoose={copyCommands.resolveSyncPreference} onDismiss={() => setDismissedSyncPrompt(syncPromptKey)} />}
    </>
  );
}
