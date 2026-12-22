import ToolbarDragPreviews from '../tools/ToolbarDragPreviews';
import DrawingWorkspaceShield from '../components/DrawingWorkspaceShield';
import { lazy, Suspense, type KeyboardEvent } from 'react';
import AccountMenu from '../components/AccountMenu';
import LinkLabelProvider from '../features/labels/LinkLabelProvider';
import ItemActionNotice from '../components/ItemActionNotice';
import EditorDraftRecoveryPanel from '../features/notes/EditorDraftRecoveryPanel';
import AttachmentUploadQueue from '../../cards/file/AttachmentUploadQueue';
import { FileCardActionsContext } from '../../cards/file/FileCardActionsContext';
import { InterfaceScaleContext } from '../hooks/useInterfaceSize';
import { getNestedCardIds } from '../features/boards/nestedSelection';
import { onDemandDialog } from '../components/onDemandDialog';
import ModalShell from '../components/ModalShell';
import { LongNoteSuggestionProvider } from '../../cards/note/LongNoteSuggestion';
import { SyncedNoteLocationsProvider } from '../../cards/note/SyncedNoteLocationsProvider';
import { MentionPickerProvider } from '../features/mentions/MentionPickerProvider';
import { TaskAssigneeRosterProvider } from '../../cards/todo/TaskAssigneeRosterProvider';
import { isPrintableEditorKey } from '../features/notes/useNoteEditorFocusIntent';
import { WorkspaceDocumentEditor, WorkspaceFilePreview } from './WorkspaceFiles';
import { WorkspaceDrawingToolbar, WorkspaceTopBar, WorkspaceBoardHeader } from './WorkspaceToolbar';
import { WorkspaceQuickNotes, WorkspaceSaveRecovery, WorkspaceAlerts } from './WorkspaceFeedback';
import { WorkspaceSearch, WorkspaceNavigationOverlays } from './WorkspaceNavigation';
import { WorkspaceCrossBoardDrop } from './WorkspaceDropPreview';
import { WorkspaceSharing, WorkspaceTrash, WorkspaceBoardTemplates, WorkspaceSettings } from './WorkspaceDialogs';
import { WorkspaceContextMenu } from './WorkspaceContextMenu';
import { WorkspaceSidebar } from './WorkspaceSidebar';
import { WorkspaceCanvas } from './WorkspaceCanvas';
import { WorkspaceUnsortedPanel } from './WorkspaceUnsorted';
import { WorkspaceBoardSurface } from './WorkspaceSurface';

import type { WorkspaceView } from '../AuthenticatedWorkspace';

const NotificationInbox = onDemandDialog(() => import('../features/notifications/NotificationInbox'), 'Notifications', props => props.onClose());
const OwnerPreviewFeedbackArchivePanel = lazy(() => import('../components/OwnerPreviewFeedbackArchivePanel'));

export function WorkspaceShell({ view }: { view: WorkspaceView }) {
  const {
    finishActiveEditor, homeBoardId, authUserId, authEmail, username, handleUnauthorized, userSettings,
    interfaceScale, setSharedModalOpen, presentationActive, setSharingModalMode, sharedBoardMode, accountName,
    boardRef, previewHostRef, dropTargetColumnId, dropTargetBoardItemId, dropTargetBreadcrumbBoardId,
    selectedItemIds, setSelectedItemIds, nestedSelection, setNestedSelection, setEditingItemId, drawingMode,
    isAccountMenuOpen, isNotificationsOpen, notificationTriggerRef, accountTriggerRef, notifications,
    closeNotifications, closeAccountMenu, itemActionNotice, setItemActionNotice, dragState, keyboardStateRef,
    allItems, accessRole, serverReadOnly, isReadOnly, coordinatorBoardKey,
    currentBoardLoaded, stableBoardId, visibleBoardTitle, canShareBoard,
    canSetSharedBoardNotificationPreference, boardIdentity, itemPresentationActorIdentity, fileUploadScopeKey,
    canSelectItems, boardTemplates, clearAttachedThreadSelection, fileCardActions, uploads, cancelUpload,
    retryUpload, dismissUploads, openBoard, openNotificationBoard, markNotificationRead, openSettings,
    getBoardKeyboardShortcutsDisabled, convertNoteOrDocument, requestLogout, logoutPending, labelContext
  } = view.shell;
  function handleTableCardKey(event: KeyboardEvent<HTMLDivElement>, recoverGridFocus = false) {
    if (recoverGridFocus ? !isPrintableEditorKey(event.nativeEvent)
        : event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
        || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
        || (event.key !== 'Escape' && event.key !== 'Enter')) return;
    if (logoutPending || getBoardKeyboardShortcutsDisabled() || boardTemplates.open || drawingMode || dragState.current) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || document.activeElement !== target || !event.currentTarget.contains(target)) return;
    const tableSelector = '.table-card[data-table-owner-id]';
    const itemSelector = '[data-board-item-id], [data-unsorted-item-id]';
    const targetItemId = target.dataset.boardItemId ?? target.dataset.unsortedItemId ?? target.dataset.columnCardId;
    const card = recoverGridFocus
      ? target.matches('[role="gridcell"]') && (event.key === '=' || !target.querySelector('.table-checkbox'))
        ? target.closest<HTMLElement>(`${tableSelector}:not(.table-card-selected)`) : null
      : target.matches(tableSelector) ? target : event.key === 'Enter' && targetItemId
      ? target.querySelector<HTMLElement>(`${tableSelector}[data-table-owner-id="${CSS.escape(targetItemId)}"]`)
      : null;
    const itemId = card?.dataset.tableOwnerId;
    if (!card || !itemId || !canSelectItems) return;

    const state = keyboardStateRef.current;
    if (!state || (event.key !== 'Escape' && getNestedCardIds(state.nestedSelection).length > 1)) return;
    const itemElement = card.closest(itemSelector);
    const containerId = itemElement?.getAttribute('data-board-item-id') ?? itemElement?.getAttribute('data-unsorted-item-id');
    const container = state.allItems.find((item: any) => item.id === containerId);
    const nested = card.closest('[data-column-card-id]')?.getAttribute('data-column-card-id') === itemId;
    const table = nested ? container?.data?.cards?.find((item: any) => item.id === itemId) : container;
    if (table?.id !== itemId || table.type !== 'table') return;

    if (recoverGridFocus) {
      if (isReadOnly) return;
      clearAttachedThreadSelection();
      setSelectedItemIds(nested ? [] : [itemId]);
      setNestedSelection(nested && containerId ? { columnId: containerId, cardId: itemId } : null);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setSelectedItemIds([]);
      setNestedSelection(null);
      clearAttachedThreadSelection();
      boardRef.current?.focus({ preventScroll: true });
      return;
    }
    if (isReadOnly) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    void finishActiveEditor().then((finished: boolean) => {
      const current = keyboardStateRef.current;
      if (!finished || !current || current.boardIdentity !== state.boardIdentity || current.isReadOnly
          || !current.canSelectItems || !card.isConnected || document.activeElement !== target) return;
      clearAttachedThreadSelection();
      setEditingItemId(null);
      setSelectedItemIds(nested ? [] : [itemId]);
      setNestedSelection(nested && containerId ? { columnId: containerId, cardId: itemId } : null);
      card.focus({ preventScroll: true });
    }).catch(() => setItemActionNotice('Finish the open editor before selecting the table.'));
  }

  return (
      <MentionPickerProvider value={{
        boardId: stableBoardId,
        boardKey: coordinatorBoardKey,
        actorKey: itemPresentationActorIdentity,
        boardLoaded: currentBoardLoaded,
        readOnly: isReadOnly,
        onInvite: canShareBoard ? () => {
          setSharingModalMode('share');
          setSharedModalOpen(true);
        } : null
      }}>
      <TaskAssigneeRosterProvider boardId={stableBoardId} boardKey={coordinatorBoardKey} actorKey={itemPresentationActorIdentity}
        boardLoaded={currentBoardLoaded}>
      <SyncedNoteLocationsProvider
        actorKey={itemPresentationActorIdentity}
        boardId={stableBoardId}
        boardKey={coordinatorBoardKey}
        boardLoaded={currentBoardLoaded}
        allItems={allItems}
        openBoard={openBoard}
        sharedBoardMode={sharedBoardMode}
        homeBoardId={homeBoardId}
      >
      <InterfaceScaleContext.Provider value={interfaceScale}>
      <FileCardActionsContext.Provider value={fileCardActions}>
      <LongNoteSuggestionProvider enabled={userSettings.convertLongNotes && !isReadOnly && !drawingMode && !presentationActive
        && (selectedItemIds.length === 1 || getNestedCardIds(nestedSelection).length === 1)}
        scope={boardIdentity} onConvert={convertNoteOrDocument}>
      <LinkLabelProvider key={`${itemPresentationActorIdentity || ''}:${coordinatorBoardKey}:${stableBoardId}:${serverReadOnly ? 'readonly' : accessRole}`} value={labelContext}>
      {logoutPending && <ModalShell portal ariaLabel="Logging out" onClose={() => {}} closeDisabled>
        <p role="status" className="p-5">Saving changes before logging out…</p>
      </ModalShell>}
      <div inert={logoutPending} onKeyDownCapture={event => handleTableCardKey(event, true)} onKeyDown={handleTableCardKey} className="flex flex-col h-screen w-full overflow-hidden font-sans relative selection:bg-accent/30" style={{ backgroundColor: 'var(--mila-page-bg)', color: 'var(--mila-text-primary)' }}>

        <AttachmentUploadQueue uploads={uploads.filter((upload: any) => upload.scope?.key === fileUploadScopeKey)} onCancel={cancelUpload} onRetry={retryUpload} onDismiss={dismissUploads} />
        <WorkspaceDocumentEditor {...view.documentEditor} />
        <WorkspaceFilePreview {...view.filePreview} />
        <ItemActionNotice notice={itemActionNotice} onDismiss={() => setItemActionNotice('')} />

        {drawingMode && !isReadOnly && <DrawingWorkspaceShield boardRef={boardRef} />}
        <WorkspaceDrawingToolbar {...view.drawingToolbar} />

        <ToolbarDragPreviews hostRef={previewHostRef} drop={dropTargetBoardItemId || dropTargetBreadcrumbBoardId ? 'shrink' : dropTargetColumnId ? 'list' : undefined} />
        <WorkspaceTopBar {...view.topBar} />

        <WorkspaceQuickNotes {...view.quickNotes} />

        {isNotificationsOpen && <NotificationInbox
          isOpen={isNotificationsOpen}
          items={notifications.items}
          boardItems={allItems}
          unreadCount={notifications.unreadCount}
          status={notifications.status}
          error={notifications.error}
          paginationWarning={notifications.paginationWarning}
          newCount={notifications.newCount}
          latestAvailable={notifications.latestAvailable}
          notice={notifications.notice}
          hasMore={notifications.hasMore}
          onRetry={notifications.refresh}
          onShowNew={() => { void notifications.refresh(); }}
          onLoadMore={notifications.loadMore}
          onNavigate={openNotificationBoard}
          onMarkRead={markNotificationRead}
          onClose={closeNotifications}
          boardPreference={canSetSharedBoardNotificationPreference
            ? { id: stableBoardId, title: visibleBoardTitle, scope: `${itemPresentationActorIdentity}:${boardIdentity}` } : undefined}
          onUnauthorized={handleUnauthorized}
          triggerRef={notificationTriggerRef}
        />}

        <WorkspaceSaveRecovery {...view.saveRecovery} />
        <Suspense fallback={null}><OwnerPreviewFeedbackArchivePanel
          previewActorId={authUserId || ''}
        /></Suspense>

        <EditorDraftRecoveryPanel boardScope={boardIdentity} items={allItems} boardLoaded={currentBoardLoaded} />

        <WorkspaceBoardHeader {...view.boardHeader} />

        <WorkspaceAlerts {...view.alerts} />
        <WorkspaceSearch {...view.search} />
        <WorkspaceCrossBoardDrop {...view.crossBoardDrop} />
        <WorkspaceNavigationOverlays {...view.navigationOverlays} />
        {isAccountMenuOpen && (
          <AccountMenu
            userSettings={userSettings}
            userId={authUserId}
            username={username}
            accountName={accountName}
            accountEmail={authEmail}
            onOpenSettings={openSettings}
            onLogout={() => { closeAccountMenu({ restoreFocus: true }); void requestLogout(); }}
            onClose={closeAccountMenu}
            triggerRef={accountTriggerRef}
          />
        )}

        <WorkspaceSharing {...view.sharing} />
        <WorkspaceTrash {...view.trash} />

        {/* MAIN CONTAINER */}
        <WorkspaceBoardSurface {...view.boardSurface}
          sidebar={<WorkspaceSidebar {...view.sidebar} />}
          canvas={<WorkspaceCanvas {...view.canvas} />}
          unsortedPanel={<WorkspaceUnsortedPanel {...view.unsortedPanel} />} />

        <WorkspaceContextMenu {...view.contextMenu} />

        <WorkspaceBoardTemplates {...view.boardTemplates} />

        <WorkspaceSettings {...view.settings} />
      </div>
      </LinkLabelProvider>
      </LongNoteSuggestionProvider>
      </FileCardActionsContext.Provider>
      </InterfaceScaleContext.Provider>
      </SyncedNoteLocationsProvider>
      </TaskAssigneeRosterProvider>
      </MentionPickerProvider>
    );
}
