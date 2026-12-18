import TopBar from '../components/TopBar';
import BoardHeader from '../components/BoardHeader';
import DrawingToolbar from '../components/DrawingToolbar';
import { getDrawingPalette } from '../lib/drawingPalette';
import { getDrawingToolbarColor } from '../lib/colors';

import type { WorkspaceView } from '../AuthenticatedWorkspace';

export function WorkspaceDrawingToolbar({
  drawingMode, isReadOnly, setDrawingMode, drawingToolbarHidden, canUndoDrawing, canRedoDrawing,
  cancelDrawingPathRef, undoDrawing, redoDrawing, brushSettings, coordinatorBoard, changeDrawingBrush,
  discardDrawing, saveDrawing
}: WorkspaceView['drawingToolbar']) {
  return (
    drawingMode && !isReadOnly && (
            <DrawingToolbar
              drawingMode={drawingMode}
              setDrawingMode={setDrawingMode}
              hidden={drawingToolbarHidden && drawingMode.tool === 'pen'}
              canUndo={canUndoDrawing}
              canRedo={canRedoDrawing}
              onUndo={() => { cancelDrawingPathRef.current?.(); undoDrawing(); }}
              onRedo={() => { cancelDrawingPathRef.current?.(); redoDrawing(); }}
              brushSettings={brushSettings}
              suggestedColors={getDrawingPalette(coordinatorBoard?.payload?.createdAt,
                coordinatorBoard?.payload?.defaultColorPalette)}
              setBrushSettings={changeDrawingBrush}
              getAdaptiveColor={getDrawingToolbarColor}
              onDiscard={discardDrawing}
              onSave={saveDrawing}
            />
          )
  );
}

export function WorkspaceTopBar({
  drawingMode, renderBoardExportMenu, currentBoardLoaded, breadcrumbs, isHomeBoard, currentBoardId,
  visibleBoardTitle, canRenameCurrentBoard, renameTitleTriggerRef, homeBoardId, boardSaveStatus,
  openWorkspaceBoard, isAccountMenuOpen, toggleAccountMenu, accountTriggerRef, serverReadOnly,
  isColumnContainer, boardTrashed, accessRole, userSettings, canUndo, historyReadOnly, canRedo, handleUndo,
  handleRedo, handleRefresh, refreshBusy, presentationMessage, refreshMessage, setIsNotificationsOpen,
  setIsQuickNotesOpen, setSearchLaunch, setIsSearchOpen, setIsKeyboardShortcutsOpen, isNotificationsOpen,
  notifications, toggleNotifications, notificationTriggerRef, searchTriggerRef, quickNotes, isQuickNotesOpen,
  setIsAccountMenuOpen, quickNotesTriggerRef, presentationActive, sharingTriggerRef, setSharingModalMode,
  setSharedModalOpen, operationCoordinator, isDraggingItems, dropTargetBreadcrumbBoardId, sharedBoardMode
}: WorkspaceView['topBar']) {
  return (
    <div className="contents" inert={Boolean(drawingMode)} data-drawing-controls="TopBar">
            <TopBar
            compactExportAction={renderBoardExportMenu(true)}
            breadcrumbs={currentBoardLoaded ? breadcrumbs : isHomeBoard ? [] : [{ id: currentBoardId, title: visibleBoardTitle }]}
            onRenameCurrentBoard={canRenameCurrentBoard ? () => renameTitleTriggerRef.current?.click() : undefined}
            homeBoardId={homeBoardId}
            saveStatus={boardSaveStatus}
            onOpenBoard={openWorkspaceBoard}
            isAccountMenuOpen={isAccountMenuOpen}
            onToggleAccountMenu={toggleAccountMenu}
            accountTriggerRef={accountTriggerRef}
            showUndoRedo={(!serverReadOnly || (isColumnContainer && !boardTrashed && ['owner', 'editor'].includes(accessRole))) && userSettings.undoRedoArrows !== false}
            canUndo={canUndo && !historyReadOnly && !drawingMode}
            canRedo={canRedo && !historyReadOnly && !drawingMode}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onRefresh={handleRefresh}
            refreshBusy={refreshBusy}
            refreshMessage={presentationMessage || refreshMessage}
            onOpenSearch={() => { setIsNotificationsOpen(false); setIsQuickNotesOpen(false); setSearchLaunch(null); setIsSearchOpen(true); }}
            onOpenKeyboardShortcuts={() => { setIsNotificationsOpen(false); setIsQuickNotesOpen(false); setIsKeyboardShortcutsOpen(true); }}
            isNotificationsOpen={isNotificationsOpen}
            notificationUnreadCount={notifications.unreadCount}
            onToggleNotifications={toggleNotifications}
            notificationTriggerRef={notificationTriggerRef}
            searchTriggerRef={searchTriggerRef}
            quickNotesCount={quickNotes.totalCount}
            isQuickNotesOpen={isQuickNotesOpen}
            onToggleQuickNotes={() => { setIsNotificationsOpen(false); setIsAccountMenuOpen(false); setIsQuickNotesOpen(value => !value); }}
            quickNotesTriggerRef={quickNotesTriggerRef}
            onOpenShared={!presentationActive ? () => {
              const trigger = document.activeElement;
              sharingTriggerRef.current = trigger instanceof HTMLElement ? trigger : null;
              setSharingModalMode('shared');
              setSharedModalOpen(true);
            } : undefined}
            showBottomBorder={isHomeBoard || operationCoordinator.status === 'conflict' || operationCoordinator.status === 'error' || operationCoordinator.protocolBlocked || operationCoordinator.recoveryInvalid || operationCoordinator.legacyRecovery}
            isDraggingItems={isDraggingItems}
            dropTargetBreadcrumbBoardId={dropTargetBreadcrumbBoardId}
            sharedBoardMode={sharedBoardMode}
          />
          </div>
  );
}

export function WorkspaceBoardHeader({
  isHomeBoard, drawingMode, boardIdentity, visibleBoardTitle, canRenameCurrentBoard, renameBoardTitle,
  renameTitleTriggerRef, onBoardTitleEditingChange, boardSaveStatus, coordinatorBoard, backgroundValue,
  canvasSettings, transform, interfaceScale, manualZoomMinScale, viewMode, zoomByStep, items, gridSize,
  setZoomPercent, fitContent, resetZoomTo100, canShareBoard, presentationActive, sharingTriggerRef,
  setSharingModalMode, setSharedModalOpen, renderBoardExportMenu, presentationSettings, startPresentation,
  stopPresentation, updatePresentationOption, canNavigateCanvas
}: WorkspaceView['boardHeader']) {
  return (
    !isHomeBoard && <div className="shrink-0">
          <div className="contents" inert={Boolean(drawingMode)} data-drawing-controls="BoardHeader">
            <BoardHeader
            key={boardIdentity}
            title={visibleBoardTitle}
            onRenameTitle={canRenameCurrentBoard ? renameBoardTitle : undefined}
            renameTitleTriggerRef={renameTitleTriggerRef}
            onTitleEditingChange={onBoardTitleEditingChange}
            saveStatus={boardSaveStatus}
            isTemplate={coordinatorBoard?.payload?.isTemplate === true}
            backgroundColor={backgroundValue?.color || canvasSettings.boardBackgroundColor || 'var(--mila-topbar-bg)'}
            scale={transform.scale / interfaceScale}
            zoomMinimum={manualZoomMinScale}
            viewMode={viewMode}
            onZoomIn={() => zoomByStep(1, items, gridSize)}
            onZoomOut={() => zoomByStep(-1, items, gridSize)}
            onSetZoomPercent={(percent: any) => setZoomPercent(percent, items, gridSize)}
            onFitContent={() => fitContent(items, gridSize)}
            onResetZoom={resetZoomTo100}
            onShare={canShareBoard && !presentationActive ? (event: React.MouseEvent<HTMLButtonElement>) => {
              sharingTriggerRef.current = event.currentTarget;
              setSharingModalMode('share');
              setSharedModalOpen(true);
            } : undefined}
            exportAction={renderBoardExportMenu()}
            presentationActive={presentationActive}
            presentationSettings={presentationSettings}
            onStartPresentation={startPresentation}
            onStopPresentation={stopPresentation}
            onUpdatePresentationSetting={updatePresentationOption}
            disabled={!canNavigateCanvas}
          />
          </div>
          </div>
  );
}
