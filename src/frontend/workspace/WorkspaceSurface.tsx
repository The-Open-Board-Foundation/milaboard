import { pushWorkspaceHistoryEntry } from '../lib/workspaceHistory';
import { ColorSwatchPreviewProvider } from '../../cards/color/ColorSwatchPreviewProvider';
import {
  getBoardPathForId
} from '../lib/routes';

import type { WorkspaceView } from '../AuthenticatedWorkspace';

export function WorkspaceBoardSurface({
  logoutPending, currentBoardLoaded, serverReadOnly, operationCoordinator, boardTrashed, isColumnContainer,
  sharedBoardMode, boardBackgroundColor, colorPickerScopeKey, isReadOnly, loadError,
  prepareEditorNavigationTicket, isEditorNavigationCurrent, dismissFilePreviewForNavigation, setSharedBoardMode,
  homeBoardId, recordCommittedLocation, setCurrentBoardId, isMoreToolbarOpen, isMoreToolbarDragging,
  setIsMoreToolbarOpen, sidebar, canvas, unsortedPanel
}: WorkspaceView['boardSurface'] & { sidebar: React.ReactNode; canvas: React.ReactNode; unsortedPanel: React.ReactNode }) {
  function renderReadOnlyNotice() {
    return (
      !logoutPending && currentBoardLoaded && serverReadOnly && <div className="absolute left-1/2 top-2 z-raised -translate-x-1/2 rounded-full bg-ink/90 px-4 py-1 text-xs text-white">{operationCoordinator.legacyRecovery ? 'Older edits could not be opened · read only' : operationCoordinator.protocolBlocked ? 'Saving unavailable · read only' : operationCoordinator.recoveryUnavailable ? 'Browser storage is unavailable · read only' : operationCoordinator.recoveryInvalid ? 'Edits could not be opened · read only' : boardTrashed ? 'This board is in trash · read only' : isColumnContainer ? 'This board is now a column' : sharedBoardMode ? 'Viewing shared board · read only' : 'This board is read only'}</div>
    );
  }

    return (
      <div className="flex-1 min-h-0 flex flex-row overflow-hidden relative" style={{ backgroundColor: boardBackgroundColor || undefined }}>
            <ColorSwatchPreviewProvider scopeKey={colorPickerScopeKey}>
              {renderReadOnlyNotice()}
              {!logoutPending && isReadOnly && loadError && <div className="absolute inset-0 z-panel flex items-center justify-center bg-black/20"><div className="rounded-lg p-6 text-center shadow-xl" style={{ backgroundColor: 'var(--mila-surface)' }}><p className="font-semibold">{sharedBoardMode ? 'This shared board is no longer available.' : 'This board is no longer available.'}</p><p className="mt-2 text-sm opacity-70">{sharedBoardMode ? 'Access may have been removed.' : 'Check the board link or return to Home.'}</p><button className="mt-4 rounded bg-accent px-4 py-2 text-sm text-white" onClick={async () => { const ticket = await prepareEditorNavigationTicket(); if (!ticket || !isEditorNavigationCurrent(ticket)) return; dismissFilePreviewForNavigation(); setSharedBoardMode(false); pushWorkspaceHistoryEntry(getBoardPathForId('home', undefined, homeBoardId)); recordCommittedLocation(); setCurrentBoardId('home'); }}>Go to Home</button></div></div>}
              {isMoreToolbarOpen && (
                <div className="fixed inset-0 z-under-bar" style={{ pointerEvents: isMoreToolbarDragging ? 'none' : undefined }} onPointerDown={() => setIsMoreToolbarOpen(false)} />
              )}

              {sidebar}

              {canvas}

              {unsortedPanel}
            </ColorSwatchPreviewProvider>
            </div>
    );
}
