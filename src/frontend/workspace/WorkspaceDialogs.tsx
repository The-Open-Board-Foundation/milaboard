import { pushWorkspaceHistoryEntry } from '../lib/workspaceHistory';
import { onDemandDialog } from '../components/onDemandDialog';
import {
  getSharedBoardPath
} from '../lib/routes';

import type { WorkspaceView } from '../AuthenticatedWorkspace';

const TrashPanel = onDemandDialog(() => import('../features/trash/TrashPanel'), 'Trash', props => props.onClose());

const SharingModal = onDemandDialog(() => import('../components/SharingModal'), 'Sharing', props => props.onClose());

const SettingsModal = onDemandDialog(() => import('../components/SettingsModal'), 'Settings', props => props.onClose());

const BoardTemplateChooser = onDemandDialog(() => import('../features/templates/BoardTemplateChooser'), 'Board templates', props => props.onClose?.());

export function WorkspaceSharing({
  sharedModalOpen, sharingTriggerRef, isReadOnly, sharingModalMode, currentBoardId, breadcrumbs, authState,
  accountName, userSettings, inviteNotice, handleUnauthorized, setSharedModalOpen, setInviteNotice,
  prepareEditorNavigationTicket, isEditorNavigationCurrent, dismissFilePreviewForNavigation,
  recordCommittedLocation, setSharedBoardMode, setCurrentBoardId
}: WorkspaceView['sharing']) {
  return (
    sharedModalOpen && <SharingModal returnFocusRef={sharingTriggerRef} key={isReadOnly || sharingModalMode !== 'share' ? 'shared' : currentBoardId} boardId={isReadOnly || sharingModalMode !== 'share' ? null : currentBoardId} boardTitle={breadcrumbs[breadcrumbs.length - 1]?.title} ownerUser={{ federatedHandle: authState?.federatedHandle, userId: authState?.userId, name: accountName || authState?.username || userSettings?.name, email: authState?.email || userSettings?.email, avatarColor: userSettings?.avatarColor, avatarEmoji: userSettings?.avatarEmoji }} notice={inviteNotice} initialTab={sharingModalMode === 'share' ? 'share' : 'shared'} onUnauthorized={handleUnauthorized} onClose={() => { setSharedModalOpen(false); setInviteNotice(''); }} onOpenShared={async (id: any) => {
            const ticket = await prepareEditorNavigationTicket();
            if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
            dismissFilePreviewForNavigation();
            const path = getSharedBoardPath(id);
            pushWorkspaceHistoryEntry(path);
            recordCommittedLocation();
            setSharedBoardMode(true);
            setCurrentBoardId(id);
            return true;
          }} />
  );
}

export function WorkspaceTrash({
  isTrashOpen, trashPanel, theme, tableLocale, trashIdentity, trashClipboard, itemPresentationActorIdentity,
  coordinatorBoardKey, stableBoardId, sharedBoardMode, canUndo, historyReadOnly, drawingMode, canRedo,
  handleUndo, handleRedo, setTrashOpenIdentity
}: WorkspaceView['trash']) {
  return (
    isTrashOpen && <TrashPanel
            {...trashPanel}
            theme={theme}
            tableLocale={tableLocale}
            scopeKey={trashIdentity}
            prepareTrashClipboard={trashClipboard.prepare}
            stageTrashClipboard={trashClipboard.stage}
            dragScope={{
              actorIdentity: itemPresentationActorIdentity,
              targetBoardKey: coordinatorBoardKey,
              targetStableBoardId: stableBoardId,
              targetNamespace: sharedBoardMode ? 'shared' : 'owner'
            }}
            canUndo={canUndo && !historyReadOnly && !drawingMode}
            canRedo={canRedo && !historyReadOnly && !drawingMode}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onClose={() => setTrashOpenIdentity(null)}
          />
  );
}

export function WorkspaceBoardTemplates({
  boardTemplates, isReadOnly, boardLoaded, loadedBoardKey, coordinatorBoardKey
}: WorkspaceView['boardTemplates']) {
  return (
    boardTemplates.open && (
      <BoardTemplateChooser
        open={boardTemplates.open}
        templates={boardTemplates.templates}
        categories={boardTemplates.categories}
        onLoadCatalog={boardTemplates.loadCatalog}
        catalogLoading={boardTemplates.catalogLoading}
        catalogError={boardTemplates.catalogError}
        selectedTemplateId={boardTemplates.selectedTemplateId}
        onSelectTemplate={boardTemplates.selectTemplate}
        keepExampleContent={boardTemplates.keepExampleContent}
        onKeepExampleContentChange={boardTemplates.setKeepExampleContent}
        onApply={boardTemplates.apply}
        onClose={boardTemplates.close}
        applying={boardTemplates.applying}
        customTemplatesLoading={boardTemplates.customTemplatesLoading}
        customTemplatesError={boardTemplates.customTemplatesError}
        customPreviewLoading={boardTemplates.customPreviewLoading}
        customPreviewError={boardTemplates.customPreviewError}
        onRetryCustomTemplates={boardTemplates.retryCustomTemplates}
        onRetryCustomPreview={boardTemplates.retryCustomPreview}
        disabled={isReadOnly || !boardLoaded || loadedBoardKey !== coordinatorBoardKey}
        error={boardTemplates.error}
      />
    )
  );
}

export function WorkspaceSettings({
  isSettingsOpen, closeSettings, settingsTriggerRef, settingsTab, changeSettingsTab, userSettings,
  notificationActorKey, accountName, authState, updateAccount, deleteAccount, saveUserSettings,
  settingsSaveStatus, settingsSaveError, retrySettingsSave, canvasSettings, saveCanvasSettings, setAllItems,
  boardArchiveImport, boardIdentity, isReadOnly, boardLoaded, boardExport, loadedBoardKey, coordinatorBoardKey,
  themeMode, setThemeMode
}: WorkspaceView['settings']) {
  return (
    isSettingsOpen && (
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={closeSettings}
        returnFocusRef={settingsTriggerRef}
        activeTab={settingsTab}
        onChangeActiveTab={changeSettingsTab}
        userSettings={userSettings}
        notificationAccountKey={notificationActorKey}
        accountName={accountName}
        accountEmail={authState?.email}
        onUpdateAccount={updateAccount}
        onDeleteAccount={deleteAccount}
        onSaveUserSettings={saveUserSettings}
        settingsSaveStatus={settingsSaveStatus}
        settingsSaveError={settingsSaveError}
        onRetrySettingsSave={retrySettingsSave}
        canvasSettings={canvasSettings}
        onSaveCanvasSettings={saveCanvasSettings}
        setItems={setAllItems}
        boardArchiveImport={boardArchiveImport}
        boardId={boardIdentity}
        isReadOnly={isReadOnly || !boardLoaded}
        onExportJSON={() => boardExport.exportBoard({ format: 'json' })}
        exportBusy={boardExport.busy}
        exportDisabled={!boardLoaded || loadedBoardKey !== coordinatorBoardKey}
        exportError={boardExport.error}
        onDismissExportError={boardExport.dismissError}
        themeMode={themeMode}
        onChangeThemeMode={setThemeMode}
      />
    )
  );
}
