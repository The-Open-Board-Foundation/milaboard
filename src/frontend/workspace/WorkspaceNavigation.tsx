import { getWorkspaceHistoryMarker } from '../lib/workspaceHistory';
import { onDemandDialog } from '../components/onDemandDialog';

import type { WorkspaceView } from '../AuthenticatedWorkspace';

const KeyboardShortcutsModal = onDemandDialog(() => import('../components/KeyboardShortcutsModal'), 'Keyboard shortcuts', props => props.onClose());

const SearchPalette = onDemandDialog(() => import('../components/SearchPalette'), 'Search', props => props.onClose(), <div role="status" aria-live="polite" className="fixed right-2 top-12 z-modal rounded-ui-sm border px-4 py-3 text-sm shadow-xl" style={{ backgroundColor: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-border)', color: 'var(--mila-ctx-text)' }}>Loading search…</div>
);

const MoveToBoardPicker = onDemandDialog(() => import('../components/MoveToBoardPicker'), 'Move to board', props => props.onClose());

export function WorkspaceSearch({
  isSearchOpen, workspaceSearchActorKey, coordinatorBoardKey, activeSearchLaunch, optimisticSearchBoard,
  searchTriggerRef, routeSearchParams, initialSearchLabelId, closeSearchPalette, searchNavigation
}: WorkspaceView['search']) {
  return (
    isSearchOpen && (
      <SearchPalette
        actorKey={workspaceSearchActorKey}
        sessionKey={`${coordinatorBoardKey}:${getWorkspaceHistoryMarker()?.index ?? 0}:${activeSearchLaunch?.labelId || ''}`}
        optimisticBoard={optimisticSearchBoard}
        triggerRef={searchTriggerRef}
        initialQuery={activeSearchLaunch?.labelName ?? routeSearchParams.get('filter_query') ?? ''}
        initialLabelId={initialSearchLabelId}
        onClose={closeSearchPalette}
        onLiveQueryChange={searchNavigation.applyLiveSearchQuery}
        onChoose={searchNavigation.chooseSearchResult}
      />
    )
  );
}

export function WorkspaceNavigationOverlays({
  movePicker, workspaceSearchActorKey, stableBoardId, closeMovePicker, chooseMoveBoard, isKeyboardShortcutsOpen,
  closeKeyboardShortcuts, searchNavigation
}: WorkspaceView['navigationOverlays']) {
  return (
    <>
      {movePicker && (
        <MoveToBoardPicker
          x={movePicker.x}
          y={movePicker.y}
          actorKey={workspaceSearchActorKey}
          currentBoardId={stableBoardId}
          onClose={closeMovePicker}
          onPick={chooseMoveBoard}
        />
      )}
      {isKeyboardShortcutsOpen && <KeyboardShortcutsModal onClose={closeKeyboardShortcuts} />}
      {searchNavigation.searchContext?.query && (
        <div className="fixed bottom-10 left-1/2 z-overlay flex h-8 max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center rounded-ui-md bg-surface pl-3 text-ui-sm text-heading shadow-[var(--mila-ctx-shadow)]">
          <span role="status" className="min-w-0 truncate">Showing results for “{searchNavigation.searchContext.query}”</span>
          <button type="button" className="h-full w-8 shrink-0 rounded-ui-md hover:bg-hover-soft" aria-label="Clear search filter"
            onClick={searchNavigation.clearSearchContext}>×</button>
        </div>
      )}
      {searchNavigation.navigationMessage && <div role="status" className="fixed bottom-16 left-1/2 z-overlay -translate-x-1/2 rounded bg-ink px-4 py-2 text-sm text-white shadow-xl">{searchNavigation.navigationMessage}</div>}

    </>
  );
}
