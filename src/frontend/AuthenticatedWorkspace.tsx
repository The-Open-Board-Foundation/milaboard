import { useWorkspacePresence } from './features/boards/useWorkspacePresence';
import type { NestedSelection } from './tools/toolContext';
import { isValidGitAttachments } from '../shared/domain/gitCard';
import { useWorkspaceRouting } from './features/workspace/useWorkspaceRouting';
import { useDrawingSelectionSettings } from './hooks/useDrawingSelectionSettings';
import { getBoardTitle } from '../shared/domain/containerContent';
import { resolveBoardBackground } from '../shared/domain/boardBackground';
import { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import BoardExportMenu from './features/exports/BoardExportMenu';
import { LinkCaptionEditProvider } from './features/items/LinkCaptionEditProvider';
import { useLinkCaptionEdit } from './features/items/LinkCaptionEditContext';
import { EditorDraftRecoveryProvider } from './features/notes/EditorDraftRecoveryContext';
import { useEditorDraftRecovery } from './features/notes/editorDraftRecovery';
import { useBoardData } from './hooks/useBoardData';
import { usePointerInteractions } from './hooks/usePointerInteractions';
import { useDrawingState } from './hooks/useDrawingState';
import { useLiveDrawing } from './hooks/useLiveDrawing';
import { useDrawingBrushSettings } from './hooks/useDrawingBrushSettings';
import { useBoardKeyboardShortcuts } from './hooks/useBoardKeyboardShortcuts';
import { useKeyboardRowReorder } from '../cards/column/useKeyboardRowReorder';
import { useAddAnotherItem } from './hooks/useAddAnotherItem';
import { useAppearanceKeyboardShortcuts } from './hooks/useAppearanceKeyboardShortcuts';
import { useKeyboardShortcutsHelp } from './hooks/useKeyboardShortcutsHelp';
import { useBoardUtilityShortcuts } from './hooks/useBoardUtilityShortcuts';
import { useOperationCoordinator } from './hooks/useOperationCoordinator';
import { useMoveToBoard } from './features/boards/useMoveToBoard';
import { useBoardItemDrop } from './features/boards/useBoardItemDrop';
import { useBoardReferenceToolbarDrop } from './features/boards/useBoardReferenceToolbarDrop';
import { useCrossBoardDrag, useCrossBoardDragListeners, useCrossBoardDwellEnter } from './features/boards/useCrossBoardDrag';
import { useBoardNodeDwellHighlight } from './features/boards/useBoardNodeDwellHighlight';
import { useUnsortedPanelVisibility } from './hooks/useUnsortedPanelVisibility';
import { useBoardSections } from './hooks/useBoardSections';
import { useColumnDisplay } from '../cards/column/useColumnDisplay';
import { getNestedCardIds, makeTargetSelection, normalizeSelectionTargets, type SelectionTarget } from './features/boards/nestedSelection';
import { SECTION_CANVAS, selectSectionItems } from '../shared/domain/itemSections';
import { getDrawingColor } from './lib/colors';
import { isArrowItem } from '../shared/domain/itemTypes';
import { useWorkspaceSelectionActions } from './features/boards/useWorkspaceSelectionActions';
import { useWorkspaceLogout } from './hooks/useWorkspaceLogout';
import { getSharedBoardIdFromPath, isFilePreviewPath } from './lib/routes';
import { useCanvasViewport } from './features/canvas/useCanvasViewport';
import { saveBoardViewport } from './features/canvas/boardViewportStorage';
import { useMeasuredItemGeometry } from './features/canvas/useMeasuredItemGeometry';
import { usePreventOverlap } from './features/canvas/usePreventOverlap';
import { getItemDimensions as getSavedItemDimensions } from '../shared/domain/itemGeometry';
import { NoteEditingProvider } from './features/notes/NoteEditingContext';
import { useNoteEditing } from './features/notes/useNoteEditing';
import { useItemPresentationActions } from './features/items/ItemPresentationActionsContext';
import { ItemPresentationActionsProvider } from './features/items/ItemPresentationActionsProvider';
import { useImageReplacementDrop } from '../cards/file/useImageReplacementDrop';
import { useBoardTemplates } from './features/templates/useBoardTemplates';
import { useBoardPresentation } from './features/presentation/useBoardPresentation';
import { createWorkspaceStore, useWorkspaceStoreApi } from './features/workspace/WorkspaceContext';
import { WorkspaceProvider } from './features/workspace/WorkspaceProvider';
import { findAttachedThread } from './workspace/workspacePlacement';
import { useWorkspaceUploads, useWorkspaceAttachmentLimit } from './workspace/useWorkspaceUploads';
import { WorkspaceShell } from './workspace/WorkspaceShell';
import { useWorkspacePreferences } from './workspace/useWorkspacePreferences';
import { useWorkspaceAccount } from './workspace/useWorkspaceAccount';
import { useWorkspaceDragSession } from './workspace/useWorkspaceDragSession';
import { useWorkspaceModals } from './workspace/useWorkspaceModals';
import { useWorkspaceNavigationGuard } from './workspace/useWorkspaceNavigationGuard';
import { useWorkspaceViewportStorage } from './workspace/useWorkspaceViewportStorage';
import { useWorkspaceToolbarHover } from './workspace/useWorkspaceToolbarHover';
import { useWorkspaceExport } from './workspace/useWorkspaceExport';
import { useWorkspacePresentationFocus } from './workspace/useWorkspacePresentationFocus';
import { useWorkspaceTrash } from './workspace/useWorkspaceTrash';
import { useWorkspaceHistory } from './workspace/useWorkspaceHistory';
import { useWorkspaceDraftGuard } from './workspace/useWorkspaceDraftGuard';
import { useWorkspaceComments } from './workspace/useWorkspaceComments';
import { useWorkspaceClipboard } from './workspace/useWorkspaceClipboard';
import { useWorkspaceAppearance } from './workspace/useWorkspaceAppearance';
import { useWorkspaceLabels } from './workspace/useWorkspaceLabels';
import { useWorkspaceCardPresentation } from './workspace/useWorkspaceCardPresentation';
import { useWorkspaceCanvasNavigation } from './workspace/useWorkspaceCanvasNavigation';
import { useWorkspaceDeletion } from './workspace/useWorkspaceDeletion';
import { useWorkspaceUnsortedDrop } from './workspace/useWorkspaceUnsortedDrop';
import { useWorkspaceCardActions } from './workspace/useWorkspaceCardActions';
import { useWorkspaceFiles } from './workspace/useWorkspaceFiles';
import { useWorkspaceUnsortedPanel } from './workspace/useWorkspaceUnsortedPanel';
import { useWorkspaceNavigation } from './workspace/useWorkspaceNavigation';
import { useWorkspaceToolbarDwell } from './workspace/useWorkspaceToolbarDwell';
import { useWorkspaceQuickNotes } from './workspace/useWorkspaceQuickNotes';
import { useWorkspaceNotifications } from './workspace/useWorkspaceNotifications';
import { useWorkspaceSearchNavigation } from './workspace/useWorkspaceSearchNavigation';
import { useWorkspaceSearchPalette } from './workspace/useWorkspaceSearchPalette';
import { useWorkspaceSettingsNavigation } from './workspace/useWorkspaceSettingsNavigation';
import { useWorkspaceDrawing } from './workspace/useWorkspaceDrawing';
import { useWorkspaceMenusAndSelection } from './workspace/useWorkspaceMenusAndSelection';
import { useWorkspaceBoardHistory } from './workspace/useWorkspaceBoardHistory';
import { useWorkspaceBoardActions } from './workspace/useWorkspaceBoardActions';
import { useWorkspaceDocumentCreation } from './workspace/useWorkspaceDocumentCreation';
import { useWorkspaceGitHub } from './workspace/useWorkspaceGitHub';
import { useWorkspaceToolbarCreation } from './workspace/useWorkspaceToolbarCreation';
import { useWorkspaceBackground } from './workspace/useWorkspaceBackground';
import { useWorkspaceBoardMenus } from './workspace/useWorkspaceBoardMenus';

function useWorkspaceView({ authState, setAuthState, logout, authError }: any) {
  const workspaceStore = useWorkspaceStoreApi();
  const editorDraftRecovery: any = useEditorDraftRecovery();
  const { activeEditor, activeEditorMode, activeEditorActions, finishActiveEditor }: any = useNoteEditing();
  const itemPresentationActions: any = useItemPresentationActions();
  const linkCaptionEdit = useLinkCaptionEdit();
  const { homeBoardId, userId: authUserId, email: authEmail, username } = authState || {};
  const workspaceActorIdentity = (() => homeBoardId || authEmail || username || null)();
  const toolbarAuthUserId = (() => authUserId || null)();
  const hasSession = Boolean((() => authState && authState !== false)());
  const attachmentActorKey = (() => hasSession ? workspaceActorIdentity : null)();
  const notificationActorKey = (() => hasSession ? toolbarAuthUserId || workspaceActorIdentity : null)();
  const operationActorIdentity = (() => homeBoardId || authState?.email || '')();
  const maxAttachmentBytes = useWorkspaceAttachmentLimit(attachmentActorKey);
  const handleUnauthorized = useCallback(() => setAuthState(false), [setAuthState]);
  const operationCoordinator = useOperationCoordinator({ authState, onUnauthorized: handleUnauthorized });
  const { undo: coordinatorUndo, redo: coordinatorRedo, canUndo, canRedo } = operationCoordinator;
  const {
    presentationSettings, saveSettings, theme, interfaceScale, userSettings, toggleTheme, changeInterfaceSize,
    gridSize, canvasSettings, setPreferredColorDisplay, flushSettings, hasPendingSettings, settingsSaveStatus,
    settingsSaveError, retrySettingsSave, use24HourTime, tableLocale, saveUserSettings, saveCanvasSettings,
    themeMode, setThemeMode, currencyDefault
  } = useWorkspacePreferences({
    authState, handleUnauthorized
  });

  const [sharedModalOpen, setSharedModalOpen] = useState(false);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState('');
  const [presentationMessage, setPresentationMessage] = useState('');
  const clearPresentationMessage = useCallback(() => setPresentationMessage(''), []);
  const presentationFocusIntentRef = useRef(0);
  const cancelPendingPresentationFocus = useCallback(() => {
    presentationFocusIntentRef.current += 1;
  }, []);

  function getPresentationOptions(): Parameters<typeof useBoardPresentation>[0] {
    return {
      settings: presentationSettings,
      saveSettings,
      actorIdentity: authState?.userId || authState?.homeBoardId || authState?.email || authState?.username || null,
      finishActiveEditor,
      onBlocked: setPresentationMessage,
      onCleared: clearPresentationMessage,
      onStopRequested: cancelPendingPresentationFocus
    };
  }

  const presentation = useBoardPresentation(getPresentationOptions());
  const presentationActive = presentation.active;
  const startPresentation = presentation.start;
  const updatePresentationSetting = presentation.updateOption;
  const stopPresentationHook = presentation.stop;
  const [sharingModalMode, setSharingModalMode] = useState('shared');
  const [trashOpenIdentity, setTrashOpenIdentity] = useState<any>(null);
  const {
    sharedBoardMode, setSharedBoardMode, currentBoardId, setCurrentBoardId,
    boardDataEnabled, setBoardDataEnabled, fileRouteActorKey, setFileRouteActorKey,
    filePreviewOverlayOpen, setFilePreviewOverlayOpen, inviteNotice, setInviteNotice,
    inviteHandledRef, invitationRef, inviteTokenRef
  } = useWorkspaceRouting();
  const {
    accountName, updateAccount, deleteAccount
  } = useWorkspaceAccount({
    authState, setAuthState
  });

  const adapt = useCallback((c: any) => getDrawingColor(c, theme), [theme]);

  const geometryDimensionsRef = useRef(getSavedItemDimensions);
  const resolveCurrentDimensions = useCallback((item: any, fallback: any) => geometryDimensionsRef.current(item, fallback), []);
  const { boardRef, attachBoard, transform, setTransform, panBy, panByDragEdge, documentSize, documentOrigin, viewMode, viewportSize, resetViewport, centerOnItem, fitContent, toggleFitContent, getManualMinScale, clampToManualMinScale, updateCanvasDocumentSize, readContentBounds, invalidateContentBounds, zoomByStep, setZoomPercent, resetZoomTo100, handleWheel, moveTouchViewport } = useCanvasViewport(resolveCurrentDimensions, interfaceScale, { minZoom: 0.4, maxZoom: 3, fitPolicy: 'authenticated' });
  const restoredViewportBoardKeyRef = useRef<string | null>(null);
  const latestTransformRef = useRef(transform);
  const persistCurrentViewport = useCallback(() => {
    const key = restoredViewportBoardKeyRef.current;
    if (key) saveBoardViewport(key, latestTransformRef.current);
  }, []);
  useEffect(() => {
    window.addEventListener('pagehide', persistCurrentViewport);
    return () => window.removeEventListener('pagehide', persistCurrentViewport);
  }, [persistCurrentViewport]);
  const [boardViewportLoadSeq, setBoardViewportLoadSeq] = useState(0);
  useLayoutEffect(() => {
    latestTransformRef.current = transform;
  }, [transform]);

  const {
    toolbarDragState, toolbarDwellCancelRef, boardDropHoverRef, setDropTargetBoardItemId, setDropTargetColumnId,
    toolbarDwellScheduleRef, toolbarDragStateRef, clearToolbarDrag, draggedIds, setIsDraggingOverUnsorted,
    setUnsortedItemDropPreview, setToolbarDragSession, finishDragForBoardTransferRef,
    setDropTargetBreadcrumbBoardId, clearDraggedIds, setDraggedIds, setDraggedColumnCard, setDraggedTodoTask,
    setDragVisualInput, isDraggingOverTrash, setIsDraggingOverTrash, isDraggingOverUnsorted, colorPaletteCycleRef,
    startToolbarDragPreview, dropTargetColumnId, draggedColumnCard, dragVisualInput, dropTargetBreadcrumbBoardId,
    dropTargetBoardItemId, draggedTodoTask, dropTargetColumnIndex, unsortedItemDropPreview, previewHostRef
  } = useWorkspaceDragSession();

  const [selectedItemIds, setSelectedItemIds] = useState<any>([]);
  const [nestedSelection, setNestedSelection] = useState<NestedSelection | null>(null);
  const nestedMultiSelection = getNestedCardIds(nestedSelection).length > 1;
  const setColumnCardSelection = useCallback((selection: NestedSelection | null) => {
    if (selection) setSelectedItemIds((previous: string[]) => previous.length ? [] : previous);
    setNestedSelection(selection);
  }, []);
  const setSelectionTargets = useCallback((targets: SelectionTarget[], includeTopLevel = false) => {
    const topTargets = includeTopLevel ? selectedItemIds.map((cardId: string) => ({ columnId: null, cardId })) : [];
    const normalized = normalizeSelectionTargets([...topTargets, ...targets]);
    const selection = makeTargetSelection(normalized);
    setNestedSelection(selection);
    setSelectedItemIds(selection ? [] : normalized.map(target => target.cardId));
  }, [selectedItemIds]);
  const [attachedThreadSelection, setAttachedThreadSelection] = useState<any>(null);
  const [pendingTaskNotification, setPendingTaskNotification] = useState<any>(null);
  const [pendingMentionNotification, setPendingMentionNotification] = useState(null);
  const taskNotificationNavigationRef = useRef(0);
  const handledTaskNotificationRef = useRef(0);
  const mentionNotificationNavigationRef = useRef(0);
  const handledMentionNotificationRef = useRef(0);
  const [presentationFocusTarget, setPresentationFocusTarget] = useState<any>(null);
  const workspaceMountedRef = useRef(true);
  useEffect(() => {
    workspaceMountedRef.current = true;
    return () => { workspaceMountedRef.current = false; presentationFocusIntentRef.current += 1; };
  }, []);
  const [marqueeHits, setMarqueeHits] = useState<Set<string> | null>(null);
  const marqueeRef = useRef<HTMLDivElement>(null);
  const [editingItemId, setEditingItemId] = useState<any>(null);

  // Drawing Tool State
  const boardNamespace = (() => sharedBoardMode ? 'shared' : 'owner')();
  const drawingScopeKey = (() => `${toolbarAuthUserId || operationActorIdentity}\u0000${boardNamespace}\u0000${currentBoardId}`)();
  const {
    drawingMode, setDrawingMode, undoDrawing, redoDrawing, removeDrawingStrokes, canUndoDrawing, canRedoDrawing,
    captureDrawingHistory,
    restoreDrawingHistory
  } = useDrawingState(drawingScopeKey);
  const cancelDrawingPathRef = useRef(() => Boolean(false));
  const { brushSettings, setBrushSettings } = useDrawingBrushSettings();
  const changeDrawingBrush = useDrawingSelectionSettings({ mode: drawingMode, setMode: setDrawingMode, brushSettings, setBrushSettings, inkEffect: userSettings.inkEffect === true });

  const [cursorMode, setCursorMode] = useState('auto'); // auto, grabbing, nwse-resize, crosshair
  const {
    setItemActionNotice, setContextMenu, isKeyboardShortcutsOpen, isNotificationsOpen, isSettingsOpen, isSearchOpen,
    isMoreToolbarOpen, isAccountMenuOpen, contextMenu, closeContextMenu, setSearchLaunch, setIsSearchOpen,
    setIsSettingsOpen, setSettingsTab, quickNotesOpenRef, quickNotesStateRef, refreshQuickNotes, isQuickNotesOpen,
    setIsNotificationsOpen, markNotificationAsRead, notifications, setIsQuickNotesOpen, searchLaunch,
    accountTriggerRef, settingsTriggerRef, setIsAccountMenuOpen, setBoardBackgroundDraft, boardBackgroundDraft,
    setIsKeyboardShortcutsOpen, toggleAccountMenu, toggleNotifications, notificationTriggerRef, searchTriggerRef,
    quickNotes, quickNotesTriggerRef, sharingTriggerRef, closeQuickNotes, closeKeyboardShortcuts, settingsTab,
    setIsMoreToolbarOpen, setIsMoreToolbarDragging, isMoreToolbarDragging, closeNotifications, closeAccountMenu,
    itemActionNotice
  } = useWorkspaceModals({
    notificationActorKey
  });

  // Refs
  const dragState = useRef(null); // active pointer interaction (also read by autosave)
  const clipboardRef = useRef(null);
  const uploadFilesRef = useRef<any>(null);
  const liveStrokeRef = useRef(null);
  const liveLinkRef = useRef(null);
  const livePointsRef = useRef([]);
  const stateRef = useRef<any>(null);
  const backgroundQueueRef = useRef<any>(null);
  const boardReferenceToolbarDrop = useBoardReferenceToolbarDrop({
    stateRef,
    operationCoordinator,
    onNotice: setItemActionNotice
  });
  const keyboardStateRef = useRef<any>(null);
  const {
    recordCommittedLocation, prepareEditorNavigationTicket, isEditorNavigationCurrent, clearNavigationMessage,
    filePreviewNavigationRef, lastBoardPathRef, pendingHistoryRollbackRef, navigationScope, popStateRequestRef,
    committedLocationRef, boardTitleEditRef, onBoardTitleEditingChange
  } = useWorkspaceNavigationGuard({
    stateRef, setRefreshMessage, finishActiveEditor
  });

  function getBoardDataEnabled() {
    if (authState?.accountType === 'federated' && !getSharedBoardIdFromPath()) return false;
    return boardDataEnabled && (!isFilePreviewPath() || fileRouteActorKey === attachmentActorKey);
  }
  const {
    items: allItems,
    setItems: rawSetItems,
    restoreInteractionItems, extendInteractionRollbackItems, breadcrumbs, breadcrumbDetached, childCounts,
    saveStatus: boardSaveStatus,
    loadError,
    loadErrorBoardId,
    isLoaded: boardLoaded,
    loadedIdentity: loadedBoardKey,
    refreshBoard,
    canEdit: boardCanEdit,
    accessRole,
    trashed: boardTrashed,
    presence, sendPresence, liveDrawings, liveDrawingReady, liveDrawingErrorRevision,
    sendLiveDrawing
  }: any = useBoardData({
    boardId: currentBoardId,
    enabled: getBoardDataEnabled(),
    authState,
    onUnauthorized: handleUnauthorized,
    readOnly: false,
    shared: sharedBoardMode,
    onBoardWillLoad: useCallback(() => {
      presentationFocusIntentRef.current += 1;
      setSelectedItemIds([]);
      setEditingItemId(null);
      setNestedSelection(null);
      setAttachedThreadSelection(null);
      setPresentationFocusTarget(null);
      setPresentationMessage('');
      setContextMenu({ visible: false, x: 0, y: 0, itemId: null, columnId: null });
      persistCurrentViewport();
      restoredViewportBoardKeyRef.current = null;
      setBoardViewportLoadSeq(seq => seq + 1);
      resetViewport();
    }, [persistCurrentViewport, resetViewport, setContextMenu, setEditingItemId, setSelectedItemIds, setNestedSelection, setAttachedThreadSelection, setPresentationFocusTarget, setPresentationMessage, setBoardViewportLoadSeq]),
    operationCoordinator
  });

  function getAppearanceKeyboardShortcutsEnabled() {
    return Boolean(authState && authState !== false && boardLoaded && !isKeyboardShortcutsOpen && !isNotificationsOpen);
  }
  useAppearanceKeyboardShortcuts({
    enabled: getAppearanceKeyboardShortcutsEnabled(),
    drawingMode, dragState, toggleTheme,
    changeInterfaceSize
  });
  const serverReadOnly = (() => !boardCanEdit || operationCoordinator.protocolBlocked || operationCoordinator.recoveryInvalid || operationCoordinator.recoveryUnavailable)();
  const visualReadOnly = (() => serverReadOnly || (presentationActive && presentationSettings.preventEditing === true))();
  const isReadOnly = (() => visualReadOnly || operationCoordinator.contentLocked)();
  const markLocalLayoutChangesRef = useRef<((before: any[], after: any[]) => void) | null>(null);
  const setAllItems = useCallback((updater: any, imported = false) => {
    if (isReadOnly) return false;
    return rawSetItems((before: any[]) => {
      const after = typeof updater === 'function' ? updater(before) : updater;
      if (!imported && Array.isArray(after) && !dragState.current) {
        markLocalLayoutChangesRef.current?.(before, after);
      }
      return after;
    }, imported);
  }, [dragState, rawSetItems, isReadOnly]);
  const moveToBoard = useMoveToBoard({ stateRef, operationCoordinator, setAllItems, onNotice: setItemActionNotice });
  const { canvasItems: items, unsortedItems, setCanvasItems: setItems } = useBoardSections({
    items: allItems,
    setItems: setAllItems
  });
  const coordinatorBoardKey = (() => sharedBoardMode ? `shared:${currentBoardId}` : currentBoardId)();
  const currentBoardLoaded = (() => boardLoaded && loadedBoardKey === coordinatorBoardKey)();
  const canEditLoadedBoard = (() => !isReadOnly && currentBoardLoaded)();
  const canWriteLoadedBoard = (() => canEditLoadedBoard && ['owner', 'editor'].includes(accessRole))();

  useEffect(() => {
    workspaceStore.setState(current => {
      if (current.items === items && current.selectedItemIds === selectedItemIds
          && current.nestedSelection === nestedSelection && current.transform === transform
          && current.editingItemId === editingItemId) return current;
      return { ...current, items, selectedItemIds, nestedSelection, transform, editingItemId };
    });
  }, [workspaceStore, items, selectedItemIds, nestedSelection, transform, editingItemId]);

  const {
    viewportStorageKey
  } = useWorkspaceViewportStorage({
    authUserId, operationActorIdentity, coordinatorBoardKey, boardLoaded, loadedBoardKey,
    restoredViewportBoardKeyRef, setTransform, boardRef, items, readContentBounds, gridSize, interfaceScale,
    boardViewportLoadSeq, viewportSize, transform
  });

  const {
    toolbarActorIdentity, clearBoardDropHover, activeToolbarDragToken, activeToolbarDropType, updateBoardDropHover,
    nativeToolbarDragToken, toolbarEdgeScroll, activeToolbarDragType, preserveToolbarDragSource
  } = useWorkspaceToolbarHover({
    toolbarDragState, boardLoaded, loadedBoardKey, coordinatorBoardKey, workspaceActorIdentity, toolbarAuthUserId,
    isReadOnly, boardRef, panByDragEdge, toolbarDwellCancelRef, boardDropHoverRef, setDropTargetBoardItemId,
    stateRef, setDropTargetColumnId, boardReferenceToolbarDrop, toolbarDwellScheduleRef, toolbarDragStateRef,
    clearToolbarDrag
  });

  useEffect(() => {
    if (!editingItemId || !boardLoaded || loadedBoardKey !== coordinatorBoardKey) return undefined;
    const exists = !isReadOnly && allItems.some((item: any) => item.id === editingItemId
      || item.type === 'column' && Array.isArray(item.data?.cards) && item.data.cards.some((card: any) => card?.id === editingItemId));
    if (exists) return undefined;
    let active = true;
    queueMicrotask(() => {
      if (active) setEditingItemId((current: any) => current === editingItemId ? null : current);
    });
    return () => { active = false; };
  }, [allItems, boardLoaded, coordinatorBoardKey, editingItemId, isReadOnly, loadedBoardKey]);
  const [isUnsortedOpen, setIsUnsortedOpen] = useUnsortedPanelVisibility(
    loadedBoardKey === coordinatorBoardKey ? coordinatorBoardKey : null, items.length, unsortedItems.length, Boolean(draggedIds), viewportStorageKey
  );
  const coordinatorBoard = operationCoordinator.getBoard(coordinatorBoardKey);
  const isColumnContainer = (() => coordinatorBoard?.payload?.containerMode === 'column')();
  function getHistoryReadOnly() {
    return (!boardCanEdit && !(isColumnContainer && ['owner', 'editor'].includes(accessRole) && !boardTrashed))
      || operationCoordinator.protocolBlocked || operationCoordinator.recoveryInvalid || operationCoordinator.recoveryUnavailable
      || operationCoordinator.contentLocked || (presentationActive && presentationSettings.preventEditing === true);
  }
  const historyReadOnly = getHistoryReadOnly();
  const stableBoardId = String((() => coordinatorBoard?.payload?.sharedBoardId || coordinatorBoard?.payload?.boardId || currentBoardId)());
  const crossBoard = useCrossBoardDrag(stableBoardId);
  const { drag: crossBoardDrag, filterHidden: filterCrossBoardHidden } = crossBoard;
  const visibleCanvasItems = useMemo(() => filterCrossBoardHidden(items), [filterCrossBoardHidden, items]);
  const visibleUnsortedItems = useMemo(() => filterCrossBoardHidden(unsortedItems), [filterCrossBoardHidden, unsortedItems]);

  function getLiveDrawingOptions(): Parameters<typeof useLiveDrawing>[0] {
    return {
      drawingMode,
      enabled: Boolean(boardLoaded && loadedBoardKey === coordinatorBoardKey && boardCanEdit && !isReadOnly && liveDrawingReady),
      boardId: stableBoardId,
      namespace: sharedBoardMode ? 'shared' : 'owner',
      baseRevision: coordinatorBoard?.revision || 0,
      sendLiveDrawing,
      errorRevision: liveDrawingErrorRevision
    };
  }

  const liveDrawing = useLiveDrawing(getLiveDrawingOptions());
  const isHomeBoard = (() => !sharedBoardMode && (currentBoardId === 'home' || currentBoardId === homeBoardId
    || (currentBoardLoaded && coordinatorBoard?.payload?.kind === 'home')))();
  const visibleBoardTitle = currentBoardLoaded ? getBoardTitle(breadcrumbs.at(-1)?.title)
    : loadError ? 'Board unavailable' : 'Loading board…';
  const canShareBoard = (() => currentBoardLoaded && !serverReadOnly && !sharedBoardMode && accessRole === 'owner' && !isHomeBoard)();
  const canSetSharedBoardNotificationPreference = sharedBoardMode && currentBoardLoaded && !loadError
    && coordinatorBoard?.payload?.kind === 'board' && !isHomeBoard && !isColumnContainer && !boardTrashed
    && (accessRole === 'editor' || accessRole === 'viewer');
  const boardIdentity = (() => `${sharedBoardMode ? 'shared:' : ''}${stableBoardId}`)();
  const taskAssignmentCopySource = {
    boardId: stableBoardId,
    namespace: boardNamespace,
    ownerUserId: (() => coordinatorBoard?.payload?.ownerUserId)()
  };
  const itemPresentationActorIdentity: string | null = workspaceActorIdentity;
  const columnLineCache = useMemo(() => ({ boardIdentity, actor: itemPresentationActorIdentity, entries: new Map<any, any>() }),
    [boardIdentity, itemPresentationActorIdentity]).entries;
  const {
    boardExport, boardArchiveImport
  } = useWorkspaceExport({
    itemPresentationActorIdentity, coordinatorBoardKey, stableBoardId, sharedBoardMode, boardLoaded, loadedBoardKey,
    breadcrumbs, operationCoordinator, boardNamespace, boardIdentity, isReadOnly, isSettingsOpen, authState,
    accountName, setAllItems, finishActiveEditor
  });

  function getTrashAccess() {
    const fileUploadScopeKey = `${authState?.homeBoardId || authState?.email || authState?.username || ''}\u0000${sharedBoardMode ? 'shared' : 'owner'}\u0000${stableBoardId}`;
    const trashIdentity = `${authState?.homeBoardId || authState?.email || authState?.username}:${boardIdentity}`;
    const canAccessTrash = !isReadOnly && boardCanEdit && (sharedBoardMode
      ? accessRole === 'owner' || accessRole === 'editor'
      : accessRole === 'owner');
    const isTrashOpen = canAccessTrash && trashOpenIdentity === trashIdentity;
    return { fileUploadScopeKey, trashIdentity, canAccessTrash, isTrashOpen };
  }

  const { fileUploadScopeKey, trashIdentity, canAccessTrash, isTrashOpen } = getTrashAccess();

  function canNavigateBoardCanvas() {
    return Boolean(authState && authState !== false && currentBoardLoaded
      && !isSettingsOpen && !sharedModalOpen && !isSearchOpen && !isTrashOpen && !isKeyboardShortcutsOpen
      && !isMoreToolbarOpen && !isAccountMenuOpen && !isNotificationsOpen && !contextMenu.visible && !drawingMode
      && !isFilePreviewPath() && !filePreviewOverlayOpen);

  }

  const canNavigateCanvasBase = canNavigateBoardCanvas();

  function getCanvasSelectionAccess() {
    const canSelectItems = canNavigateCanvasBase
      && !operationCoordinator.protocolBlocked && !operationCoordinator.recoveryInvalid && !operationCoordinator.recoveryUnavailable
      && (boardCanEdit || (sharedBoardMode && accessRole === 'viewer' && !boardTrashed));
    const canResolvePresentationFocus = Boolean(authState && boardLoaded && loadedBoardKey === coordinatorBoardKey
      && !boardTrashed && !operationCoordinator.protocolBlocked && !operationCoordinator.recoveryInvalid
      && !operationCoordinator.recoveryUnavailable
      && (boardCanEdit || (sharedBoardMode && accessRole === 'viewer')));
    return { canSelectItems, canResolvePresentationFocus };
  }

  const { canSelectItems, canResolvePresentationFocus } = getCanvasSelectionAccess();
  const {
    presentationHiddenItemIds, presentationPointerItems, presentationFocusItem, stopPresentation,
    updatePresentationOption, onFocusPresentationItem, onClearPresentationFocus, finishPresentationFocusEdit
  } = useWorkspacePresentationFocus({
    allItems, presentationActive, presentationSettings, setSelectedItemIds, setNestedSelection, items,
    presentationFocusTarget, canResolvePresentationFocus, boardLoaded, loadedBoardKey, coordinatorBoardKey,
    itemPresentationActorIdentity, stableBoardId, setPresentationFocusTarget, canSelectItems,
    presentationFocusIntentRef, finishActiveEditor, workspaceMountedRef, stateRef, setEditingItemId,
    setPresentationMessage, stopPresentationHook, updatePresentationSetting, trashOpenIdentity, trashIdentity,
    canAccessTrash, setTrashOpenIdentity
  });

  const {
    trashPanel
  } = useWorkspaceTrash({
    stateRef, trashIdentity, authState, currentBoardId, stableBoardId, sharedBoardMode, isTrashOpen,
    operationCoordinator, editorDraftRecovery, handleUnauthorized
  });

  const geometryBoardKey = (() => `${operationActorIdentity || 'anonymous'}:${boardNamespace}:${currentBoardId}`)();
  const {
    getItemDimensions, getSnapshotItemDimensions, reportItemSize, markLocalLayoutChanges,
    getNextPendingTransition, isPendingTransitionCurrent, consumeTransition, discardPendingTransitions,
    geometryVersion,
    hasCurrentMeasurement
  } = useMeasuredItemGeometry(geometryBoardKey, items, interfaceScale,
    userSettings.preventOverlap === true && !isReadOnly, coordinatorBoard?.payload?.attachments);
  useLayoutEffect(() => { markLocalLayoutChangesRef.current = markLocalLayoutChanges; }, [markLocalLayoutChanges]);
  useLayoutEffect(() => {
    geometryDimensionsRef.current = getItemDimensions;
    invalidateContentBounds();
  }, [geometryVersion, getItemDimensions, invalidateContentBounds]);

  const {
    beginContentInteraction, endContentInteraction, undo, redo, handleRefresh
  } = useWorkspaceHistory({
    refreshBusy, setRefreshBusy, setRefreshMessage, refreshBoard, authState, inviteTokenRef, inviteHandledRef,
    recordCommittedLocation, invitationRef, setInviteNotice, setSharingModalMode, setSharedModalOpen,
    setCurrentBoardId, drawingMode, historyReadOnly, coordinatorUndo, operationCoordinator, setItemActionNotice,
    coordinatorRedo, coordinatorBoardKey, operationActorIdentity
  });

  useEffect(() => {
    document.title = isHomeBoard || !currentBoardLoaded ? 'Milaboard' : `${visibleBoardTitle} - Milaboard`;
  }, [currentBoardLoaded, isHomeBoard, visibleBoardTitle]);

  const useExpandedDocumentPadding = transform.scale >= interfaceScale;
  useLayoutEffect(() => {
    if (!boardLoaded) return;
    updateCanvasDocumentSize(items, gridSize);
  }, [boardLoaded, geometryVersion, gridSize, items, useExpandedDocumentPadding, updateCanvasDocumentSize, viewportSize.height, viewportSize.width]);

  const previousZoomViewportSizeRef = useRef<any>(null);
  useLayoutEffect(() => {
    const width = viewportSize.width;
    const height = viewportSize.height;
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return;
    const previousSize: any = previousZoomViewportSizeRef.current;
    previousZoomViewportSizeRef.current = { width, height };
    if (!previousSize || (previousSize.width === width && previousSize.height === height)) return;
    clampToManualMinScale(items, gridSize);
  }, [clampToManualMinScale, gridSize, items, viewportSize.height, viewportSize.width]);
  const manualZoomMinScale = useMemo(
    () => getManualMinScale(items, gridSize, viewportSize, getSnapshotItemDimensions),
    [getManualMinScale, getSnapshotItemDimensions, gridSize, items, viewportSize]
  );

  const snapToGrid = useCallback((value: any) => {
    if (!canvasSettings.snapToGrid) return value;
    return Math.round(value / gridSize) * gridSize;
  }, [canvasSettings.snapToGrid, gridSize]);

  const {
    ownerUserId: confirmedOwnerUserId, items: confirmedBoardItems,
    attachments: confirmedAttachments, createdAt: confirmedCreatedAt,
    defaultColorPalette: confirmedColorPalette
  } = (() => coordinatorBoard?.payload ?? {})();
  const confirmedBoardRevision = (() => coordinatorBoard?.revision)();
  // Live mirror for identity-stable callbacks (global hotkeys, openBoard)
  useLayoutEffect(() => {
    const confirmedItems = confirmedBoardItems || [];
    stateRef.current = { items, allItems, childCounts, selectedItemIds, nestedSelection, itemPresentationActions, boardIdentity, attachedThreadSelection, drawingMode, gridSize, breadcrumbs, breadcrumbDetached, homeBoardId, editingItemId, boardRef, transform, snapToGrid, boardLoaded, loadedBoardKey,
      actorIdentity: homeBoardId || authState?.email || authState?.username, actorId: authState?.userId, ownerUserId: confirmedOwnerUserId,
      attachments: confirmedAttachments || {},
      boardKey: coordinatorBoardKey, stableBoardId, revision: confirmedBoardRevision,
      createdAt: confirmedCreatedAt, defaultColorPalette: confirmedColorPalette,
      locale: userSettings.localization.language,
      namespace: sharedBoardMode ? 'shared' : 'owner', accessRole, isReadOnly, serverReadOnly,
      activeCommentEditor: activeEditorMode === 'comment',
      boardTrashed, templateSuggestions: userSettings.templateSuggestions, presentationActive,
      preventOverlap: userSettings.preventOverlap === true,
      canWriteComments: !isReadOnly && boardLoaded && loadedBoardKey === coordinatorBoardKey && ['owner', 'editor'].includes(accessRole),
      canWriteBoardItems: !isReadOnly && boardLoaded && loadedBoardKey === coordinatorBoardKey && ['owner', 'editor'].includes(accessRole),
      canSelectItems, presentationSettings,
      confirmedItems: selectSectionItems(confirmedItems, SECTION_CANVAS), confirmedAllItems: confirmedItems };
    const keyboardAllItems = presentationHiddenItemIds.size === 0 ? allItems : allItems.flatMap((item: any) => {
      if (presentationHiddenItemIds.has(item.id)) return [];
      if (item.type !== 'column' || !Array.isArray(item.data?.cards)) return [item];
      const cards = item.data.cards.filter((card: any) => !presentationHiddenItemIds.has(card?.id));
      return cards.length === item.data.cards.length ? [item] : [{ ...item, data: { ...item.data, cards } }];
    });
    keyboardStateRef.current = { ...stateRef.current, items: presentationPointerItems, allItems: keyboardAllItems };
  }, [items, allItems, childCounts, selectedItemIds, nestedSelection, itemPresentationActions, boardIdentity, attachedThreadSelection, drawingMode, gridSize, breadcrumbs, breadcrumbDetached, homeBoardId, editingItemId, boardRef, transform, snapToGrid, boardLoaded, loadedBoardKey, authState, activeEditorMode, confirmedBoardRevision, confirmedOwnerUserId, confirmedBoardItems, confirmedAttachments, confirmedCreatedAt, confirmedColorPalette, coordinatorBoardKey, stableBoardId, sharedBoardMode, accessRole, isReadOnly, serverReadOnly, boardTrashed, userSettings.templateSuggestions, userSettings.preventOverlap, userSettings.localization.language, canSelectItems, presentationActive, presentationSettings, presentationHiddenItemIds, presentationPointerItems]);
  useWorkspaceDraftGuard({
    setItemActionNotice, editorDraftRecovery, homeBoardId, authEmail, stateRef, operationCoordinator
  });

  useEffect(() => {
    if (!attachedThreadSelection) return;
    const current: any = stateRef.current;
    if (!current?.boardLoaded || current.loadedBoardKey !== current.boardKey
        || attachedThreadSelection.boardKey !== current.boardKey
        || attachedThreadSelection.actorIdentity !== current.actorIdentity
        || attachedThreadSelection.scopeKey !== boardIdentity
        || presentationHiddenItemIds.has(attachedThreadSelection.hostItemId)
        || presentationHiddenItemIds.has(attachedThreadSelection.rootItemId)
        || !findAttachedThread(current.allItems, attachedThreadSelection)) {
      setAttachedThreadSelection(null);
    }
  }, [allItems, attachedThreadSelection, boardIdentity, boardLoaded, coordinatorBoardKey, loadedBoardKey, presentationHiddenItemIds, stateRef]);
  const previousBoardSelectionRef = useRef({ selectedItemIds, nestedSelection });
  useEffect(() => {
    const previous = previousBoardSelectionRef.current;
    const changed = JSON.stringify(previous.selectedItemIds) !== JSON.stringify(selectedItemIds)
      || JSON.stringify(previous.nestedSelection) !== JSON.stringify(nestedSelection);
    previousBoardSelectionRef.current = { selectedItemIds, nestedSelection };
    if (changed) setAttachedThreadSelection(null);
  }, [nestedSelection, selectedItemIds]);

  usePreventOverlap({
    actorKey: itemPresentationActorIdentity,
    boardKey: coordinatorBoardKey,
    items, getNextPendingTransition, isPendingTransitionCurrent, consumeTransition, discardPendingTransitions,
    geometryVersion, gridSize,
    enabled: userSettings.preventOverlap === true,
    getItemDimensions, boardLoaded, loadedBoardKey,
    readOnly: isReadOnly,
    presentationActive, drawingMode, dragState, stateRef, setAllItems,
    operationCoordinator
  });

  function getBoardTemplatesBlockedByOverlay() {
    return Boolean(crossBoardDrag) || presentationActive || isSettingsOpen || sharedModalOpen || isSearchOpen || isTrashOpen || isNotificationsOpen || filePreviewOverlayOpen;
  }
  const boardTemplates = useBoardTemplates({
    actorKey: itemPresentationActorIdentity,
    boardKey: coordinatorBoardKey,
    stableBoardId, loadedBoardKey, boardLoaded, isHomeBoard, accessRole, boardTrashed, loadError,
    blockedByOverlay: getBoardTemplatesBlockedByOverlay(),
    isReadOnly,
    items: allItems,
    templateSuggestions: userSettings.templateSuggestions,
    operationCoordinator,
    liveStateRef: stateRef,
    setAllItems,
    onMessage: setRefreshMessage
  });
  // Keep search and modal shortcuts available while a template is previewed.
  // Canvas navigation and zoom stay fixed to the preview viewport.
  const canNavigateCanvas = (() => canNavigateCanvasBase && boardTemplates.previewItems === null)();
  const {
    commentActions, clearAttachedThreadSelection, deleteSelectedAttachedThread, commentToolbarDrop
  } = useWorkspaceComments({
    stateRef, setAttachedThreadSelection, boardIdentity, operationCoordinator, coordinatorBoardKey, authUserId,
    accountName, isReadOnly, boardLoaded, loadedBoardKey, accessRole, attachedThreadSelection, setAllItems,
    setIsDraggingOverUnsorted, setUnsortedItemDropPreview, setItemActionNotice
  });

  const {
    copyCommands, trashClipboard, canPasteContextMenu, canPasteStyles, bulkItemColorTarget
  } = useWorkspaceClipboard({
    selectedItemIds, nestedSelection, allItems, setAllItems, coordinatorBoardKey, itemPresentationActorIdentity,
    isReadOnly, boardLoaded, loadedBoardKey, stateRef, coordinatorBoard, stableBoardId, clipboardRef,
    uploadFilesRef, setSelectedItemIds, setNestedSelection, setIsUnsortedOpen, closeContextMenu,
    operationCoordinator, getItemDimensions, userSettings, canAccessTrash, canWriteLoadedBoard, sharedBoardMode,
    accessRole, drawingMode, presentationActive, trashIdentity, prepareEditorNavigationTicket,
    isEditorNavigationCurrent, setItemActionNotice, handleUnauthorized, contextMenu
  });

  const {
    selectedItemLabelTargets, selectedItemLabelsAvailable, selectedItemLabelSelectionKey, linkLabelCatalog,
    labelCatalogCanWrite, selectedColorTarget, selectedLinkColorTarget, selectedLinkCaptionTargets,
    linkCaptionScopeKey, selectedLinkCaptionSelectionKey, inspectorSelectedItems, selectedColorTargets,
    editSidebarAppearance, selectedColorSelectionKey, colorPickerScopeKey, linkLabelScopeKey, selectedBoard,
    handleSelectedLinkAccentChange, selectedItemLabelStates, linkLabelSuggestions, setLinkLabelPickerOpen,
    selectedIdSet
  } = useWorkspaceAppearance({
    allItems, selectedItemIds, nestedSelection, itemPresentationActions, boardIdentity, confirmedAttachments,
    itemPresentationActorIdentity, canEditLoadedBoard, canWriteLoadedBoard, authUserId, stableBoardId,
    coordinatorBoardKey, currentBoardLoaded, operationCoordinator, handleUnauthorized, breadcrumbs, sharedBoardMode,
    linkCaptionEdit, isReadOnly, stateRef, finishActiveEditor, setAllItems
  });

  const {
    handleInlineRenameLinkLabel, handleToggleLinkLabel, handleSubmitLinkLabel, handleRenameLinkLabel,
    handleRecolorLinkLabel, handleDeleteLinkLabel
  } = useWorkspaceLabels({
    selectedItemLabelTargets, activeEditorMode, boardIdentity, activeEditorActions, activeEditor,
    finishActiveEditor, selectedItemLabelsAvailable, coordinatorBoardKey, stableBoardId,
    itemPresentationActorIdentity, selectedItemLabelSelectionKey, stateRef, setAllItems, operationCoordinator,
    linkLabelCatalog, labelCatalogCanWrite
  });

  const {
    selectedItemPresentation, selectedItemSupportsGit, githubCanEdit, selectedLinkCaptionAvailable,
    selectedLinkDisplayInfoAvailable, selectedLinkPreviewAvailable, selectedPresentationDefinition,
    selectedItemPresentationData, selectedItemDraftText, selectedLinkPreviewActive, selectedLinkMediaOnlyPreferred,
    selectedItemPresentationKey, selectedCommentAvailable, handleCommentSelectedItem, selectedColorDisplay,
    selectedColorCaptionVisible, selectedLinkCaptionVisible, selectedLinkRenameAvailable, handleRenameSelectedLink
  } = useWorkspaceCardPresentation({
    nestedSelection, allItems, boardIdentity, itemPresentationActions, activeEditorActions, boardLoaded,
    loadedBoardKey, coordinatorBoardKey, selectedColorTarget, selectedLinkColorTarget, nestedMultiSelection,
    selectedItemIds, isReadOnly, accessRole, userSettings, selectedLinkCaptionTargets, interfaceScale,
    editingItemId, canEditLoadedBoard, commentActions, itemPresentationActorIdentity, stateRef, finishActiveEditor,
    setAllItems, linkCaptionScopeKey, selectedLinkCaptionSelectionKey, linkCaptionEdit
  });

  const {
    handleBoardWheel
  } = useWorkspaceCanvasNavigation({
    canNavigateCanvasBase, isSearchOpen, dragState, boardRef, setSearchLaunch, setIsSearchOpen, canNavigateCanvas,
    zoomByStep, items, gridSize, toggleFitContent, viewportSize, manualZoomMinScale, handleWheel
  });

  // Removes selected items from both board sections and any dangling arrows.
  const {
    updateAllItemsForCurrentScope, deleteItems, deleteNestedCard, toggleNestedCardLock, deleteItem,
    showCardContextMenu
  } = useWorkspaceDeletion({
    isReadOnly, boardLoaded, stateRef, coordinatorBoardKey, itemPresentationActorIdentity, setAllItems,
    setSelectedItemIds, setEditingItemId, setNestedSelection, closeContextMenu, setItemActionNotice,
    clearAttachedThreadSelection, setColumnCardSelection, setContextMenu
  });

  const {
    moveItemsToUnsorted, revealUnsortedDrop, setUnsortedReveal, unsortedReveal
  } = useWorkspaceUnsortedDrop({
    itemPresentationActorIdentity, coordinatorBoardKey, isReadOnly, boardLoaded, stateRef, setAllItems,
    setSelectedItemIds
  });

  const {
    updateItemData, updateSelectedItemGitAttachments, updateDocumentData, handleToggleLinkPreview,
    handleToggleLinkDisplayInfo, selectedLines, handleLineChange, handleLineLabel, handleToggleLinkCaption,
    handleColorDisplayChange, handleSelectedColorPickerCommit, handleToggleColorCaption, updateAnyItemData
  } = useWorkspaceCardActions({
    isReadOnly, coordinatorBoardKey, itemPresentationActorIdentity, setAllItems, stateRef, selectedItemPresentation,
    selectedItemSupportsGit, githubCanEdit, inspectorSelectedItems, editingItemId, setEditingItemId,
    selectedColorTargets, setPreferredColorDisplay, editSidebarAppearance, selectedColorSelectionKey,
    colorPickerScopeKey, selectedLinkCaptionAvailable, linkCaptionScopeKey, selectedLinkCaptionSelectionKey,
    linkCaptionEdit, boardIdentity, selectedLinkDisplayInfoAvailable, interfaceScale, selectedLinkPreviewAvailable,
    boardLoaded, operationCoordinator
  });

  function getColumnDisplayOptions(): Parameters<typeof useColumnDisplay>[0] {
    return {
      scopeKey: `${authState?.homeBoardId || authState?.email || authState?.username || 'anonymous'}:${sharedBoardMode ? 'shared' : 'owner'}:${stableBoardId}`,
      readOnly: isReadOnly,
      items: allItems,
      updateItemData,
      editingItemId,
      setEditingItemId,
      nestedSelection,
      selectedTopLevelIds: selectedItemIds,
      setSelectionTargets,
      setNestedSelection
    };
  }

  const columnDisplay = useColumnDisplay(getColumnDisplayOptions());
  const {
    boardAttachments, uploadFiles, uploadToFileCard, addImageFilesToCanvas, fileCardActions, uploads, cancelUpload, retryUpload, dismissUploads
  } = useWorkspaceUploads({
    fileUploadScopeKey, isReadOnly, boardLoaded, stateRef, coordinatorBoardKey,
    itemPresentationActorIdentity, setAllItems, setSelectedItemIds, setIsUnsortedOpen,
    authState, stableBoardId, sharedBoardMode, maxAttachmentBytes, coordinatorBoard,
    uploadFilesRef, getItemDimensions
  });
  const {
    dismissFilePreviewForNavigation, filePreviewReturnPath, filePreviewNavigation, exportAttachmentIds,
    exportAttachmentBytes, showUnsortedPanel, boardAttachmentPath, boardImages, downloadFile, copyFileLink,
    copyLinkAddress
  } = useWorkspaceFiles({
    items, unsortedItems, boardAttachments, authState, currentBoardId, setCurrentBoardId, sharedBoardMode,
    setSharedBoardMode, boardLoaded, loadError, loadErrorBoardId, loadedBoardKey, stableBoardId, allItems,
    getItemDimensions, geometryVersion, operationCoordinator, stateRef, refreshBoard, homeBoardId, breadcrumbs,
    setBoardDataEnabled, setFileRouteActorKey, setFilePreviewOverlayOpen, prepareEditorNavigationTicket,
    isEditorNavigationCurrent, recordCommittedLocation, clearNavigationMessage, isUnsortedOpen,
    filePreviewNavigationRef, columnDisplay, boardNamespace, closeContextMenu, setItemActionNotice,
    itemPresentationActorIdentity
  });

  const {
    closeUnsortedPanel, prepareUnsortedItemPointerDown, clearUnsortedSelection, setAnyEditingItem
  } = useWorkspaceUnsortedPanel({
    isReadOnly, setEditingItemId, canSelectItems, stateRef, coordinatorBoardKey, itemPresentationActorIdentity,
    finishActiveEditor, clearAttachedThreadSelection, contextMenu, closeContextMenu, setSelectedItemIds,
    setNestedSelection, itemPresentationActions, activeEditorActions, activeEditorMode, selectedItemPresentation,
    selectedPresentationDefinition, setItemActionNotice, setSelectionTargets, boardRef, setIsUnsortedOpen
  });

  const {
    prepareBoardNavigation, openWorkspaceBoard, openHomeBoard, openBoard
  } = useWorkspaceNavigation({
    homeBoardId, lastBoardPathRef, recordCommittedLocation, pendingHistoryRollbackRef, navigationScope,
    popStateRequestRef, committedLocationRef, prepareEditorNavigationTicket, isEditorNavigationCurrent,
    filePreviewNavigationRef, setIsSettingsOpen, setRefreshMessage, setSettingsTab, setSharedBoardMode,
    setCurrentBoardId, stateRef, operationCoordinator, sharedBoardMode, dismissFilePreviewForNavigation
  });

  useWorkspaceToolbarDwell({
    boardReferenceToolbarDrop, stateRef, boardDropHoverRef, prepareBoardNavigation, toolbarAuthUserId,
    toolbarDragStateRef, setToolbarDragSession, dismissFilePreviewForNavigation, lastBoardPathRef,
    setRefreshMessage, recordCommittedLocation, setSharedBoardMode, setIsSettingsOpen, setCurrentBoardId,
    toolbarDwellCancelRef, toolbarDwellScheduleRef
  });

  const handleBoardItemDwellEnter = useCrossBoardDwellEnter({
    crossBoard, stateRef, finishDragForBoardTransferRef, prepareBoardNavigation,
    dismissFilePreviewForNavigation, lastBoardPathRef, setRefreshMessage, recordCommittedLocation,
    setSharedBoardMode, setIsSettingsOpen,
    setCurrentBoardId
  });

  const boardItemDrop = useBoardItemDrop({
    stateRef, setDropTargetBoardItemId, setDropTargetBreadcrumbBoardId, setDropTargetColumnId, moveToBoard,
    onDwellEnter: handleBoardItemDwellEnter
  });

  const {
    clear: clearBoardItemDrop,
    clearPermissionCache: clearBoardItemDropPermissionCache,
    hover: hoverBoardItemDrop,
    drop: dropBoardItemDrop
  } = boardItemDrop;
  useEffect(() => {
    clearBoardItemDrop();
    clearBoardItemDropPermissionCache();
  }, [clearBoardItemDrop, clearBoardItemDropPermissionCache, coordinatorBoardKey, toolbarActorIdentity]);

  useBoardNodeDwellHighlight(boardItemDrop.dwellFeedbackTarget);

  const {
    openQuickNotesCapture, transferQuickNote
  } = useWorkspaceQuickNotes({
    prepareEditorNavigationTicket, isEditorNavigationCurrent, stateRef, authUserId, operationCoordinator,
    workspaceMountedRef, setRefreshMessage, lastBoardPathRef, homeBoardId, quickNotesOpenRef, quickNotesStateRef,
    refreshQuickNotes, isQuickNotesOpen
  });

  const {
    openNotificationBoard, markNotificationRead
  } = useWorkspaceNotifications({
    setPendingTaskNotification, taskNotificationNavigationRef, setPendingMentionNotification,
    mentionNotificationNavigationRef, prepareBoardNavigation, dismissFilePreviewForNavigation, lastBoardPathRef,
    setRefreshMessage, recordCommittedLocation, setSharedBoardMode, setIsSettingsOpen, setIsNotificationsOpen,
    setCurrentBoardId, pendingTaskNotification, handledTaskNotificationRef, boardLoaded, loadedBoardKey,
    coordinatorBoardKey, stableBoardId, allItems, setEditingItemId, setIsUnsortedOpen, setSelectedItemIds,
    setNestedSelection, columnDisplay, centerOnItem, gridSize, pendingMentionNotification,
    handledMentionNotificationRef, markNotificationAsRead, notificationActorKey, notifications, authState,
    userSettings, isSettingsOpen, sharedModalOpen, isSearchOpen, isTrashOpen, isKeyboardShortcutsOpen,
    isAccountMenuOpen, drawingMode, presentationActive, presentationFocusItem, isNotificationsOpen,
    setIsQuickNotesOpen
  });

  const {
    searchNavigation, findOriginalBoard
  } = useWorkspaceSearchNavigation({
    homeBoardId, sharedBoardMode, stableBoardId, setSelectedItemIds, setNestedSelection, setAttachedThreadSelection,
    setEditingItemId, dismissFilePreviewForNavigation, recordCommittedLocation, setSearchLaunch, setRefreshMessage,
    setSharedBoardMode, setCurrentBoardId, lastBoardPathRef, setIsSettingsOpen, setIsSearchOpen, authState,
    currentBoardId, boardNamespace, loadedBoardKey, coordinatorBoardKey, boardLoaded, loadError, allItems,
    operationCoordinator, centerOnItem, gridSize, boardRef, setTransform, selectedItemIds, nestedSelection,
    setIsUnsortedOpen, columnDisplay, prepareEditorNavigationTicket, isEditorNavigationCurrent, stateRef,
    closeContextMenu, setItemActionNotice
  });

  const {
    canvasSearchFormulaValues, workspaceSearchActorKey, activeSearchLaunch, optimisticSearchBoard,
    routeSearchParams, initialSearchLabelId, closeSearchPalette
  } = useWorkspaceSearchPalette({
    itemPresentationActorIdentity, coordinatorBoardKey, stableBoardId, loadedBoardKey, allItems, boardLoaded,
    loadError, boardTrashed, searchNavigation, isSearchOpen, authState, sharedBoardMode, breadcrumbs,
    boardAttachments, searchLaunch, setSearchLaunch, setIsSearchOpen
  });

  const {
    closeSettings, changeSettingsTab, openSettings
  } = useWorkspaceSettingsNavigation({
    isAccountMenuOpen, accountTriggerRef, prepareEditorNavigationTicket, isEditorNavigationCurrent,
    lastBoardPathRef, filePreviewReturnPath, sharedBoardMode, currentBoardId, breadcrumbs, homeBoardId,
    dismissFilePreviewForNavigation, recordCommittedLocation, setRefreshMessage, setSettingsTab, settingsTriggerRef,
    setIsSettingsOpen, setIsAccountMenuOpen
  });

  const backgroundScope = (() => `${itemPresentationActorIdentity || ''}\u0000${coordinatorBoardKey}\u0000${stableBoardId}`)();
  useLayoutEffect(() => {
    if (backgroundQueueRef.current?.scope !== backgroundScope) {
      backgroundQueueRef.current = null;
      // Discard a draft when leaving its board, before the next board paints.
      setBoardBackgroundDraft(null);
    }
  }, [backgroundScope, setBoardBackgroundDraft]);
  function getBoardBackground() {
    const backgroundValue = boardBackgroundDraft?.scope === backgroundScope
      ? boardBackgroundDraft.background : coordinatorBoard?.payload?.background;
    const boardBackground = resolveBoardBackground(backgroundValue, {
      gridStyle: canvasSettings.gridStyle,
      color: canvasSettings.boardBackgroundColor || 'var(--mila-board-bg)'
    });
    const boardBackgroundColor = boardBackground.color;
    return { backgroundValue, boardBackground, boardBackgroundColor };
  }

  const { backgroundValue, boardBackground, boardBackgroundColor } = getBoardBackground();

  // --- DRAWING TOOL UTILS ---
  const {
    startDrawing, discardDrawing, saveDrawing
  } = useWorkspaceDrawing({
    setDrawingMode, drawingMode, canWriteLoadedBoard, presentationActive, boardIdentity, changeDrawingBrush,
    setItemActionNotice, cancelDrawingPathRef, boardRef, transform, gridSize, updateAllItemsForCurrentScope,
    setAllItems, setItems, setSelectedItemIds, isTrashOpen, isKeyboardShortcutsOpen, isSettingsOpen,
    sharedModalOpen, isSearchOpen, isNotificationsOpen, filePreviewOverlayOpen, boardTemplates, isAccountMenuOpen,
    isMoreToolbarOpen, contextMenu, presentationFocusItem, redoDrawing, undoDrawing
  });

  // --- POINTER INTERACTIONS (drag state machine lives in the hook) ---
  const imageReplacementDrop = useImageReplacementDrop({ stateRef, setAllItems, attachments: boardAttachments,
    setSelectedItemIds, setNestedSelection, onNotice: setItemActionNotice });
  const clearImageReplacementHover = imageReplacementDrop.clear;
  const clearStandaloneCommentHover = commentActions.clearStandaloneCommentHover;
  const handleItemDragEnd = useCallback(() => {
    clearStandaloneCommentHover();
    clearImageReplacementHover();
    clearDraggedIds();
  }, [clearDraggedIds, clearImageReplacementHover, clearStandaloneCommentHover]);
  const {
    drawingToolbarHidden, toWorld, getItemSize, findItemAt, handlePointerDown, handlePointerMove,
    handlePointerUp, handlePointerCancel, isTouchDragActive, cancelCurrentDrawingPath, handlePointerLeave,
    handleSpacePanPointerDown, isSpacePressed, suppressSpacePanClick, suppressSpacePanDoubleClick,
    handleItemPointerDown, handleUnsortedItemPointerDown, handleCardPointerDown, handleResizePointerDown,
    handleLinkPointerDown, handleArrowCurvePointerDown, handleArrowAnchorPointerDown,
    handleArrowMovePointerDown,
    finishDragForBoardTransfer
  } = usePointerInteractions({
    dragState, setDraggedIds, setDraggedColumnCard, setDraggedTodoTask, setDragVisualInput,
    beginContentInteraction, endContentInteraction,
    canInteract: (() => Boolean(authState && authState !== false && boardLoaded && !isReadOnly && !isTrashOpen))(),
    canSelectItems,
    canNavigate: canNavigateCanvas,
    boardRef, panByDragEdge, liveStrokeRef, liveLinkRef, livePointsRef,
    items: presentationPointerItems,
    allItems, boardIdentity, stateRef, restoreInteractionItems, extendInteractionRollbackItems,
    boardKey: coordinatorBoardKey,
    actorKey: itemPresentationActorIdentity,
    getItemDimensions, columnLineCache, setItems, setAllItems, selectedItemIds, nestedSelection,
    setSelectedItemIds, setNestedSelection, setSelectionTargets,
    marqueeRef, setMarqueeHits,
    geometryVersion, transform, setTransform, drawingMode, setDrawingMode, captureDrawingHistory,
    restoreDrawingHistory, brushSettings,
    inkEffect: userSettings.inkEffect === true,
    adaptStrokeColor: adapt,
    contextMenu, closeContextMenu, setEditingItemId, setCursorMode, isDraggingOverTrash, setIsDraggingOverTrash,
    isDraggingOverUnsorted, isUnsortedOpen, setIsDraggingOverUnsorted, setUnsortedItemDropPreview,
    moveItemsToUnsorted, revealUnsortedDrop, setDropTargetColumnId, gridSize, interfaceScale, snapToGrid,
    deleteItems,
    cloneForDrag: copyCommands.cloneForDrag,
    commentActions, imageReplacementDrop, boardItemDrop,
    onDrawingPathStart: liveDrawing.onPathStart,
    onDrawingPathUpdate: liveDrawing.onPathUpdate,
    onDrawingPathEnd: liveDrawing.onPathEnd,
    onDrawingPathCancel: liveDrawing.onPathCancel,
    onDragEnd: handleItemDragEnd
  });
  useLayoutEffect(() => {
    cancelDrawingPathRef.current = cancelCurrentDrawingPath;
    finishDragForBoardTransferRef.current = finishDragForBoardTransfer;
  }, [cancelCurrentDrawingPath, finishDragForBoardTransfer, finishDragForBoardTransferRef]);

  useCrossBoardDragListeners({
    crossBoard,
    boardKey: coordinatorBoardKey,
    stateRef, clearBoardItemDrop, hoverBoardItemDrop, dropBoardItemDrop, panByDragEdge, moveToBoard,
    setIsDraggingOverUnsorted, setUnsortedItemDropPreview,
    setDropTargetColumnId
  });
  const isDraggingItems = useMemo(() => {
    if (crossBoardDrag && !crossBoardDrag.landing) return true;
    if (!draggedIds || draggedIds.size === 0 || isReadOnly) return false;
    const arrowIds = new Set(allItems.filter((candidate: any) => isArrowItem(candidate)).map((candidate: any) => candidate.id));
    for (const id of draggedIds) if (arrowIds.has(id)) return false;
    return true;
  }, [allItems, crossBoardDrag, draggedIds, isReadOnly]);

  const { handleLivePointerMove, handleLivePointerLeave } = useWorkspacePresence({
    boardRef, transform, selectedItemIds, sendPresence, handlePointerMove, handlePointerLeave
  });

  // Selecting just-clicked items before opening the item context menu
  const {
    moveSelectionForward, moveSelectionBackward, nudgeSelection, sendSelectionToFront, sendSelectionToBack,
    duplicateSelection, deleteSelection, selectAllItems, createFromContextMenu, copySelection, cutSelection,
    renameItem, toggleLockSelection, groupSelectionIntoColumn, connectSelectionWithLines, createShortcut,
    showItemContextMenu
  } = useWorkspaceMenusAndSelection({
    isReadOnly, clearAttachedThreadSelection, stateRef, setNestedSelection, setSelectedItemIds, setContextMenu,
    items, allItems, setItems, setAllItems, selectedItemIds, setEditingItemId, contextMenu, closeContextMenu,
    gridSize, snapToGrid, toWorld, deleteItems, copyCommands, boardRef, transform, getItemDimensions,
    columnLineCache, interfaceScale, coordinatorBoardKey, itemPresentationActorIdentity, currentBoardLoaded,
    setItemActionNotice
  });

  function getKeyboardShortcutsHelpDisabled() {
    return isSettingsOpen || sharedModalOpen || isSearchOpen || isTrashOpen || isMoreToolbarOpen
        || isAccountMenuOpen || isNotificationsOpen || filePreviewOverlayOpen || boardTemplates.open || Boolean(presentationActive || presentationFocusItem || contextMenu.visible);
  }
  useKeyboardShortcutsHelp({
    enabled: (() => Boolean(authState && authState !== false && boardLoaded))(),
    disabled: getKeyboardShortcutsHelpDisabled(),
    open: () => setIsKeyboardShortcutsOpen(true),
    isOpen: isKeyboardShortcutsOpen,
    drawingMode,
    dragState
  });

  function getBoardKeyboardShortcutsDisabled(ignoreContextMenu = false) {
    return (isReadOnly && !canSelectItems && historyReadOnly) || !boardLoaded || isSettingsOpen || sharedModalOpen || isSearchOpen || isTrashOpen || isNotificationsOpen || isKeyboardShortcutsOpen || filePreviewOverlayOpen || isMoreToolbarOpen || isAccountMenuOpen || (!ignoreContextMenu && contextMenu.visible) || Boolean(presentationFocusItem);
  }
  const { reorderRows, runHistory: runRowHistory } = useKeyboardRowReorder({
    items: allItems, stateRef, boardRef, updateItems: updateAllItemsForCurrentScope,
    editingItemId, enabled: !getBoardKeyboardShortcutsDisabled() && !boardTemplates.open, setSelectedItemIds,
    isCollapsed: columnDisplay.getCollapsed, panBy, coordinator: operationCoordinator
  });
  const {
    handleUndo, handleRedo
  } = useWorkspaceBoardHistory({
    drawingMode, runRowHistory, setSelectedItemIds, setAttachedThreadSelection, setEditingItemId, undo, redo
  });

  useBoardKeyboardShortcuts({
    stateRef: keyboardStateRef,
    clipboardRef,
    copyCommands,
    tryPasteTrash: trashClipboard.canPaste ? trashClipboard.tryPaste : undefined,
    deleteItems,
    onNotice: setItemActionNotice,
    deleteAttachedThread: deleteSelectedAttachedThread,
    setSelectedItemIds, setNestedSelection, deleteNestedCard, setEditingItemId, closeContextMenu,
    moveSelectionForward, moveSelectionBackward, nudgeSelection, reorderRows, dragState,
    undo: handleUndo,
    redo: handleRedo,
    copyOnly: isReadOnly,
    allowHistory: !historyReadOnly,
    historyOnly: boardTemplates.open,
    disabled: getBoardKeyboardShortcutsDisabled()
  });

  function getBoardUtilityShortcutsDisabled() {
    return !boardLoaded || isSettingsOpen || sharedModalOpen || isSearchOpen || isTrashOpen || isNotificationsOpen
        || isKeyboardShortcutsOpen || filePreviewOverlayOpen || boardTemplates.open || contextMenu.visible
        || isMoreToolbarOpen || isAccountMenuOpen || isQuickNotesOpen;
  }
  useBoardUtilityShortcuts({
    stateRef: keyboardStateRef,
    dragState, resetZoomTo100, startPresentation, stopPresentation,
    openBoard: openWorkspaceBoard,
    openHome: (() => sharedBoardMode ? openHomeBoard : undefined)(),
    openFile: filePreviewNavigation.openFile,
    moveItemsToUnsorted,
    toggleUnsorted: () => { if (isUnsortedOpen) void closeUnsortedPanel(); else setIsUnsortedOpen(true); },
    startDrawing,
    disabled: getBoardUtilityShortcutsDisabled()
  });

  function getAddAnotherItemDisabled() {
    return isSettingsOpen || sharedModalOpen || isSearchOpen || isTrashOpen || isKeyboardShortcutsOpen || filePreviewOverlayOpen
        || boardTemplates.open || Boolean(presentationActive || presentationFocusItem || contextMenu.visible
          || isMoreToolbarOpen || isAccountMenuOpen || isNotificationsOpen);
  }
  useAddAnotherItem({
    activeEditor, activeEditorMode, activeEditorActions,
    enabled: (() => Boolean(authState && authState !== false && boardLoaded && !isReadOnly))(),
    disabled: getAddAnotherItemDisabled(),
    stateRef, keyboardStateRef, dragState, prepareEditorNavigationTicket, isEditorNavigationCurrent,
    getItemSize, setAllItems, setSelectedItemIds, setNestedSelection, setEditingItemId, setIsUnsortedOpen,
    onNotice: setItemActionNotice
  });

  const {
    openBoardInNewTab, copyBoardLink, getBoardTemplateState, setBoardTemplate, convertColumn, convertNoteOrDocument,
    handleBoardReferenceGesture
  } = useWorkspaceBoardActions({
    stateRef, prepareBoardNavigation, setItemActionNotice, closeContextMenu, boardIdentity, operationCoordinator,
    prepareEditorNavigationTicket, isEditorNavigationCurrent, setSelectedItemIds, setEditingItemId,
    setNestedSelection
  });

  const {
    createDocumentFromSidebar
  } = useWorkspaceDocumentCreation({
    stateRef, isReadOnly, boardLoaded, prepareEditorNavigationTicket, isEditorNavigationCurrent, setAllItems,
    setIsUnsortedOpen, operationCoordinator, filePreviewNavigationRef, setItemActionNotice
  });

  const {
    githubRefreshUrls, refreshBoardGitHub, addGitHubItems
  } = useWorkspaceGitHub({
    githubCanEdit, allItems, setAllItems, stateRef, coordinatorBoardKey, itemPresentationActorIdentity, boardRef,
    authState, getItemDimensions
  });

  const {
    createUnsortedItemFromToolbar, handleDragStart, handleToolbarDragEnd, createCardFromSidebar,
    handleCanvasDragOver, handleCanvasDragLeave, handleDrop, handleDoubleClick, handleTrashRestoreDrop,
    createUnsortedColumnToolbarItem, handleUnsortedBoardToolbarDrop
  } = useWorkspaceToolbarCreation({
    toolbarDragStateRef, stateRef, isReadOnly, boardLoaded, clearToolbarDrag, setAllItems, setIsUnsortedOpen,
    setNestedSelection, setSelectedItemIds, setEditingItemId, setUnsortedReveal, clearBoardDropHover,
    boardReferenceToolbarDrop, findItemAt, columnDisplay, revealUnsortedDrop, transform, canvasSettings, gridSize,
    items, getItemSize, snapToGrid, setDrawingMode, setItems, boardRef, coordinatorBoardKey, colorPaletteCycleRef,
    coordinatorBoard, userSettings, toWorld, isUnsortedOpen, latestTransformRef, setToolbarDragSession, authState,
    startToolbarDragPreview, commentToolbarDrop, setDropTargetColumnId, uploadFiles, activeToolbarDragToken,
    allItems, trashIdentity, isTrashOpen, canAccessTrash, trashPanel, prepareEditorNavigationTicket,
    isEditorNavigationCurrent, activeToolbarDropType, updateBoardDropHover, nativeToolbarDragToken,
    toolbarEdgeScroll, activeToolbarDragType, boardDropHoverRef, drawingMode
  });

  const {
    setBoardBackgroundColor, toggleDotGrid, resetBoardBackground
  } = useWorkspaceBackground({
    backgroundScope, itemPresentationActorIdentity, coordinatorBoardKey, stableBoardId, stateRef,
    backgroundQueueRef, coordinatorBoard, setBoardBackgroundDraft, operationCoordinator, setItemActionNotice,
    canvasSettings
  });

  const {
    contextItem, contextSelectionCanGroup, contextSelectionAllLocked, contextSelectionHasUnsorted, nestedGroupHasLockedContainer,
    contextSelection, contextSelectionCanStack, canConnect, canAlign, selectedNotes, align, react, copyToDocument,
    movePicker, openMovePicker, closeMovePicker, chooseMoveBoard
  } = useWorkspaceSelectionActions({
    allItems, selectedItemIds, nestedSelection, contextMenu, canWrite: canWriteLoadedBoard,
    boardIdentity, stateRef, coordinator: operationCoordinator, finishActiveEditor, getItemDimensions,
    setAllItems, columnLineCache, interfaceScale, moveToBoard, closeContextMenu, onNotice: setItemActionNotice,
    onDocumentCopied: () => setIsUnsortedOpen(true)
  });

  const columnDropCard = !dropTargetColumnId ? null : activeToolbarDropType
    ? toolbarDragState?.creation ?? { type: activeToolbarDropType }
    : draggedColumnCard?.slots[0]?.card ?? allItems.find((item: { id: string }) => draggedIds?.has(item.id));

  function getDragVisualPosition() {
    const dragPointerType = dragVisualInput?.pointerType || null;
    const dragMovementX = dragVisualInput
      ? (dragVisualInput.pointerClientX - dragVisualInput.originClientX) - (transform.x - dragVisualInput.originCameraX)
      : 0;
    const dragMovementY = dragVisualInput
      ? (dragVisualInput.pointerClientY - dragVisualInput.originClientY) - (transform.y - dragVisualInput.originCameraY)
      : 0;
    return { dragPointerType, dragMovementX, dragMovementY };
  }

  const { dragPointerType, dragMovementX, dragMovementY } = getDragVisualPosition();

  function renderBoardExportMenu(compact = false) {
    if (isHomeBoard || presentationActive) return null;
    return <BoardExportMenu key={boardIdentity} compact={compact} className={compact ? 'mila-compact-export-action' : undefined}
      onExport={boardExport.exportBoard} busy={boardExport.busy} error={boardExport.error}
      onDismissError={boardExport.dismissError} disabled={!boardLoaded || loadedBoardKey !== coordinatorBoardKey}
      attachmentCount={exportAttachmentIds.size} attachmentBytes={exportAttachmentBytes} />;
  }

  const {
    canRenameCurrentBoard, renameTitleTriggerRef, renameBoardTitle, canOpenUnsortedMenu, runUnsortedAction,
    showUnsortedMenu
  } = useWorkspaceBoardMenus({
    isHomeBoard, canWriteLoadedBoard, drawingMode, presentationActive, stateRef, operationCoordinator,
    finishActiveEditor, refreshBoard, setItemActionNotice, showUnsortedPanel, contextMenu, coordinatorBoardKey,
    itemPresentationActorIdentity, setContextMenu, closeContextMenu, prepareEditorNavigationTicket,
    isEditorNavigationCurrent
  });

  function getSidebarGitHubProps() {
    if (!selectedItemSupportsGit) return undefined;
    const attachments = selectedItemPresentationData?.gitAttachments;
    return {
      boardId: stableBoardId,
      canEdit: githubCanEdit && !selectedItemPresentation.gitAttachmentsReadOnly,
      disabled: visualReadOnly && (!serverReadOnly || preserveToolbarDragSource),
      attachments: isValidGitAttachments(attachments) ? attachments : [],
      draft: selectedItemDraftText,
      onUpdate: updateSelectedItemGitAttachments,
      onIssueAttachmentFailed: setItemActionNotice
    };
  }

  const canvasResizeContext = useMemo(() => ({
    gridSize, snapDelta: snapToGrid, snapEnabled: canvasSettings.snapToGrid, viewportScale: transform.scale
  }), [canvasSettings.snapToGrid, gridSize, snapToGrid, transform.scale]);

  const selectOverviewItem = useCallback((item: any) => {
    const current = stateRef.current;
    if (!current?.canSelectItems || !current.boardLoaded || current.loadedBoardKey !== current.boardKey
        || current.presentationActive || current.drawingMode
        || !current.items.some((candidate: any) => candidate.id === item.id)) return;
    finishActiveEditor?.();
    setEditingItemId(null);
    clearAttachedThreadSelection();
    setNestedSelection(null);
    setSelectedItemIds([item.id]);
  }, [clearAttachedThreadSelection, finishActiveEditor, setNestedSelection, setSelectedItemIds]);

  const { requestLogout, logoutPending, logoutError } = useWorkspaceLogout({
    logout, finishActiveEditor, flushSettings, hasPendingSettings,
    flushBoard: operationCoordinator.flushForLogout,
    getBoardBlocker: () => operationCoordinator.logoutBlocker,
    getBlocker: () => {
      if (boardTitleEditRef.current.editing) return 'Save or cancel the board title before logging out.';
      if (drawingMode) return 'Save or close the drawing before logging out.';
      if (uploads.some((upload: { status: string }) => upload.status === 'uploading' || upload.status === 'queued')) {
        return 'Wait for uploads to finish before logging out.';
      }
      const replyDrafts = editorDraftRecovery.listAllCommentReplyDrafts();
      if (editorDraftRecovery.storageError || !replyDrafts.complete
          || editorDraftRecovery.drafts.some((draft: any) => draft.volatile)
          || replyDrafts.records.some((draft: any) => draft.volatile)) {
        return 'Resolve the local editor recovery warning before logging out.';
      }
      return '';
    }
  });

  const syncPromptKey = JSON.stringify([boardIdentity, copyCommands.syncPromptTargetIds]);
  const [dismissedSyncPrompt, setDismissedSyncPrompt] = useState('');

  const labelContext = useMemo(() => ({
    labels: linkLabelCatalog.labels,
    canEdit: labelCatalogCanWrite,
    renameLabel: handleInlineRenameLinkLabel,
    searchContext: searchNavigation.searchContext,
    canvasSearchFormulaValues,
    previewScopeKey: linkLabelScopeKey
  }), [canvasSearchFormulaValues, handleInlineRenameLinkLabel, labelCatalogCanWrite, linkLabelCatalog.labels,
    linkLabelScopeKey, searchNavigation.searchContext]);

  return {
    documentEditor: {
      filePreviewNavigation, boardIdentity, isReadOnly, updateDocumentData, lastBoardPathRef, currentBoardId,
      breadcrumbs, homeBoardId
    },
    filePreview: {
      filePreviewNavigation, isReadOnly, startDrawing, uploadToFileCard, lastBoardPathRef, currentBoardId,
      breadcrumbs, homeBoardId
    },
    drawingToolbar: {
      drawingMode, isReadOnly, setDrawingMode, drawingToolbarHidden, canUndoDrawing, canRedoDrawing,
      cancelDrawingPathRef, undoDrawing, redoDrawing, brushSettings, coordinatorBoard, changeDrawingBrush,
      discardDrawing, saveDrawing
    },
    topBar: {
      drawingMode, renderBoardExportMenu, currentBoardLoaded, breadcrumbs, isHomeBoard, currentBoardId,
      visibleBoardTitle, canRenameCurrentBoard, renameTitleTriggerRef, homeBoardId, boardSaveStatus,
      openWorkspaceBoard, isAccountMenuOpen, toggleAccountMenu, accountTriggerRef, serverReadOnly,
      isColumnContainer, boardTrashed, accessRole, userSettings, canUndo, historyReadOnly, canRedo, handleUndo,
      handleRedo, handleRefresh, refreshBusy, presentationMessage, refreshMessage, setIsNotificationsOpen,
      setIsQuickNotesOpen, setSearchLaunch, setIsSearchOpen, setIsKeyboardShortcutsOpen, isNotificationsOpen,
      notifications, toggleNotifications, notificationTriggerRef, searchTriggerRef, quickNotes,
      isQuickNotesOpen, setIsAccountMenuOpen, quickNotesTriggerRef, presentationActive, sharingTriggerRef,
      setSharingModalMode, setSharedModalOpen, operationCoordinator, isDraggingItems,
      dropTargetBreadcrumbBoardId, sharedBoardMode
    },
    boardHeader: {
      isHomeBoard, drawingMode, boardIdentity, visibleBoardTitle, canRenameCurrentBoard, renameBoardTitle,
      renameTitleTriggerRef, onBoardTitleEditingChange, boardSaveStatus, coordinatorBoard, backgroundValue,
      canvasSettings, transform, interfaceScale, manualZoomMinScale, viewMode, zoomByStep, items, gridSize,
      setZoomPercent, fitContent, resetZoomTo100, canShareBoard, presentationActive, sharingTriggerRef,
      setSharingModalMode, setSharedModalOpen, renderBoardExportMenu, presentationSettings, startPresentation,
      stopPresentation, updatePresentationOption, canNavigateCanvas
    },
    quickNotes: {
      isQuickNotesOpen, quickNotes, openQuickNotesCapture, transferQuickNote, isReadOnly, boardTrashed,
      isColumnContainer, boardLoaded, loadedBoardKey, coordinatorBoardKey, boardRef, transform,
      quickNotesTriggerRef, closeQuickNotes
    },
    saveRecovery: {
      operationCoordinator, coordinatorBoardKey, presentationFocusItem
    },
    alerts: {
      logoutPending, logoutError, authError, requestLogout, boardArchiveImport, isSettingsOpen,
      settingsSaveStatus, settingsSaveError, retrySettingsSave, copyCommands, operationCoordinator,
      dismissedSyncPrompt, syncPromptKey, setDismissedSyncPrompt
    },
    search: {
      isSearchOpen, workspaceSearchActorKey, coordinatorBoardKey, activeSearchLaunch, optimisticSearchBoard,
      searchTriggerRef, routeSearchParams, initialSearchLabelId, closeSearchPalette, searchNavigation
    },
    navigationOverlays: {
      movePicker, workspaceSearchActorKey, stableBoardId, closeMovePicker, chooseMoveBoard,
      isKeyboardShortcutsOpen, closeKeyboardShortcuts, searchNavigation
    },
    crossBoardDrop: {
      crossBoardDrag, overlayRef: crossBoard.overlayRef, transform, dropTargetBoardItemId, dropTargetBreadcrumbBoardId,
      dropTargetColumnId, isDraggingOverUnsorted, theme, adapt, boardAttachmentPath, interfaceScale,
      use24HourTime, userSettings
    },
    sharing: {
      sharedModalOpen, sharingTriggerRef, isReadOnly, sharingModalMode, currentBoardId, breadcrumbs, authState,
      accountName, userSettings, inviteNotice, handleUnauthorized, setSharedModalOpen, setInviteNotice,
      prepareEditorNavigationTicket, isEditorNavigationCurrent, dismissFilePreviewForNavigation,
      recordCommittedLocation, setSharedBoardMode, setCurrentBoardId
    },
    trash: {
      isTrashOpen, trashPanel, theme, tableLocale, trashIdentity, trashClipboard, itemPresentationActorIdentity,
      coordinatorBoardKey, stableBoardId, sharedBoardMode, canUndo, historyReadOnly, drawingMode, canRedo,
      handleUndo, handleRedo, setTrashOpenIdentity
    },
    boardTemplates: {
      boardTemplates, isReadOnly, boardLoaded, loadedBoardKey, coordinatorBoardKey
    },
    settings: {
      isSettingsOpen, closeSettings, settingsTriggerRef, settingsTab, changeSettingsTab, userSettings,
      notificationActorKey, accountName, authState, updateAccount, deleteAccount, saveUserSettings,
      settingsSaveStatus, settingsSaveError, retrySettingsSave, canvasSettings, saveCanvasSettings, setAllItems,
      boardArchiveImport, boardIdentity, isReadOnly, boardLoaded, boardExport, loadedBoardKey,
      coordinatorBoardKey, themeMode, setThemeMode
    },
    contextMenu: {
      contextMenu, canOpenUnsortedMenu, coordinatorBoardKey, itemPresentationActorIdentity,
      visibleUnsortedItems, closeContextMenu, canUndo, historyReadOnly, runUnsortedAction, handleUndo, canRedo,
      handleRedo, clearAttachedThreadSelection, setNestedSelection, setSelectedItemIds, stateRef,
      createUnsortedItemFromToolbar, canPasteContextMenu, trashClipboard, copyCommands, contextItem,
      selectedItemPresentation, selectedPresentationDefinition, presentationActive, isReadOnly,
      contextSelection, contextSelectionHasUnsorted, contextSelectionCanGroup, canConnect,
      contextSelectionCanStack, contextSelectionAllLocked, nestedGroupHasLockedContainer, boardBackgroundColor,
      boardBackground, gridSize, boardImages, allItems, getSidebarGitHubProps, selectedLinkPreviewActive,
      selectedLinkPreviewAvailable, handleToggleLinkPreview, selectedLinkMediaOnlyPreferred,
      selectedLinkDisplayInfoAvailable, handleToggleLinkDisplayInfo, commentActions, drawingMode,
      boardTemplates, getBoardKeyboardShortcutsDisabled, updateItemData, sendSelectionToFront,
      sendSelectionToBack, duplicateSelection, deleteNestedCard, deleteSelection, selectAllItems,
      createFromContextMenu, userSettings, setBoardBackgroundColor, toggleDotGrid, resetBoardBackground,
      canvasSettings, backgroundValue, openBoardInNewTab, copyBoardLink, findOriginalBoard, childCounts,
      sharedBoardMode, accessRole, boardTrashed, getBoardTemplateState, setBoardTemplate, copySelection,
      cutSelection, renameItem, convertColumn, convertNoteOrDocument, copyToDocument, openMovePicker,
      toggleNestedCardLock, toggleLockSelection, groupSelectionIntoColumn, connectSelectionWithLines,
      createShortcut, downloadFile, copyFileLink, copyLinkAddress, canPasteStyles, toWorld
    },
    sidebar: {
      selectedItemPresentation, selectedItemPresentationData, selectedItemPresentationKey, allItems,
      selectedPresentationDefinition, activeEditorMode, selectedCommentAvailable, canEditLoadedBoard,
      commentActions, handleCommentSelectedItem, authState, coordinatorBoardKey, stableBoardId, sharedBoardMode,
      selectedColorTarget, coordinatorBoard, serverReadOnly, preserveToolbarDragSource, selectedItemSupportsGit,
      presentationActive, stateRef, finishActiveEditor, setItemActionNotice, closeContextMenu,
      clearAttachedThreadSelection, setEditingItemId, setSelectedItemIds, setNestedSelection,
      itemPresentationActions, boardRef, drawingMode, userSettings, selectedBoard, boardAttachmentPath,
      updateItemData, isReadOnly, nestedSelection, selectedItemIds, setContextMenu, selectedLines,
      handleLineChange, handleLineLabel, nestedMultiSelection, canWriteLoadedBoard, selectedNotes, canAlign,
      boardIdentity, authUserId, react, align, canConnect, connectSelectionWithLines, deleteSelection,
      bulkItemColorTarget, handleSelectedLinkAccentChange, selectedColorDisplay, selectedColorCaptionVisible,
      selectedColorSelectionKey, selectedLinkCaptionAvailable, selectedLinkCaptionVisible,
      handleToggleLinkCaption, selectedLinkDisplayInfoAvailable, selectedLinkMediaOnlyPreferred,
      handleToggleLinkDisplayInfo, selectedLinkPreviewAvailable, selectedLinkPreviewActive,
      handleToggleLinkPreview, selectedLinkRenameAvailable, handleRenameSelectedLink,
      selectedItemLabelsAvailable, linkLabelCatalog, linkLabelScopeKey, selectedItemLabelStates,
      linkLabelSuggestions, setLinkLabelPickerOpen, handleToggleLinkLabel, handleSubmitLinkLabel,
      handleRenameLinkLabel, handleRecolorLinkLabel, handleDeleteLinkLabel, boardLoaded, loadedBoardKey,
      setSearchLaunch, workspaceSearchActorKey, setIsSearchOpen, colorPickerScopeKey, handleColorDisplayChange,
      handleSelectedColorPickerCommit, handleToggleColorCaption, visualReadOnly, toolbarDragState,
      handleDragStart, handleToolbarDragEnd, createCardFromSidebar, createDocumentFromSidebar, uploadFiles,
      addImageFilesToCanvas, githubCanEdit, getSidebarGitHubProps, githubRefreshUrls, refreshBoardGitHub,
      addGitHubItems, openSettings, boardImages, startDrawing, isMoreToolbarOpen, setIsMoreToolbarOpen,
      setIsMoreToolbarDragging, draggedIds, isTrashOpen, canAccessTrash, trashPanel, setTrashOpenIdentity,
      trashIdentity, contextMenu
    },
    canvas: {
      isReadOnly, handleCanvasDragOver, handleCanvasDragLeave, handleDrop, deleteItem, setEditingItemId,
      setDrawingMode, updateItemData, handleResizePointerDown, handleLinkPointerDown, handleCardPointerDown,
      handleArrowCurvePointerDown, handleArrowAnchorPointerDown, handleArrowMovePointerDown, boardRef,
      attachBoard, transform, visibleCanvasItems, allItems, boardTemplates, presentationActive,
      presentationSettings, presentationFocusItem, onFocusPresentationItem, onClearPresentationFocus,
      finishPresentationFocusEdit, boardIdentity, taskAssignmentCopySource, columnLineCache, use24HourTime,
      tableLocale, currencyDefault, userSettings, columnDisplay, draggedTodoTask, draggedColumnCard,
      getItemDimensions, getSnapshotItemDimensions, canvasResizeContext, beginContentInteraction,
      endContentInteraction, reportItemSize, geometryVersion, hasCurrentMeasurement, boardAttachments,
      commentActions, boardAttachmentPath, filePreviewNavigation, gridSize, viewMode, boardBackground,
      boardBackgroundColor, cursorMode, selectedIdSet, nestedSelection, editingItemId, columnDropCard,
      dropTargetColumnId, dropTargetColumnIndex, dropTargetBoardItemId, dropTargetBreadcrumbBoardId,
      isDraggingOverTrash, isDraggingOverUnsorted, dragVisualInput, draggedIds, dragPointerType, dragMovementX,
      dragMovementY, drawingMode, removeDrawingStrokes, adapt, theme, childCounts, marqueeRef, marqueeHits,
      liveLinkRef, liveStrokeRef, handleBoardWheel, handlePointerCancel, setTransform, canNavigateCanvas,
      moveTouchViewport, manualZoomMinScale, isTouchDragActive, documentSize, documentOrigin, panBy,
      handlePointerDown, handleSpacePanPointerDown, suppressSpacePanClick, suppressSpacePanDoubleClick,
      handleLivePointerMove, handlePointerUp, handleLivePointerLeave, handleDoubleClick, setNestedSelection,
      setContextMenu, canSelectItems, handleItemPointerDown, selectOverviewItem, showItemContextMenu,
      showCardContextMenu, setColumnCardSelection, openBoard, handleBoardReferenceGesture, presence,
      liveDrawings, visualReadOnly
    },
    unsortedPanel: {
      drawingMode, coordinatorBoardKey, interfaceScale, use24HourTime, tableLocale, currencyDefault,
      userSettings, isSpacePressed, showUnsortedPanel, presence, presentationActive, presentationSettings,
      presentationFocusItem, onFocusPresentationItem, onClearPresentationFocus, boardIdentity,
      taskAssignmentCopySource, setIsUnsortedOpen, closeUnsortedPanel, visibleUnsortedItems, dragVisualInput,
      columnDisplay, draggedTodoTask, draggedColumnCard, nestedSelection, setColumnCardSelection,
      setDrawingMode, boardRef, transform, gridSize, snapToGrid, canvasSettings, beginContentInteraction,
      endContentInteraction, isReadOnly, handleCardPointerDown, selectedItemIds, canSelectItems,
      handleUnsortedItemPointerDown, prepareUnsortedItemPointerDown, clearUnsortedSelection, boardAttachments,
      commentActions, boardAttachmentPath, filePreviewNavigation, childCounts, isDraggingOverUnsorted,
      unsortedItemDropPreview, openBoard, handleBoardReferenceGesture, theme, visualReadOnly, uploadFiles,
      handleTrashRestoreDrop, createUnsortedItemFromToolbar, createUnsortedColumnToolbarItem,
      setDropTargetColumnId, columnDropCard, dropTargetColumnId, dropTargetColumnIndex,
      handleUnsortedBoardToolbarDrop, updateBoardDropHover, clearBoardDropHover, commentToolbarDrop,
      toolbarEdgeScroll, activeToolbarDragType, activeToolbarDropType, activeToolbarDragToken,
      dropTargetBoardItemId, showItemContextMenu, canOpenUnsortedMenu, showUnsortedMenu, unsortedReveal,
      itemPresentationActorIdentity, showCardContextMenu, editingItemId, setAnyEditingItem, updateAnyItemData,
      deleteItem, searchNavigation
    },
    boardSurface: {
      logoutPending, currentBoardLoaded, serverReadOnly, operationCoordinator, boardTrashed, isColumnContainer,
      sharedBoardMode, boardBackgroundColor, colorPickerScopeKey, isReadOnly, loadError,
      prepareEditorNavigationTicket, isEditorNavigationCurrent, dismissFilePreviewForNavigation,
      setSharedBoardMode, homeBoardId, recordCommittedLocation, setCurrentBoardId, isMoreToolbarOpen,
      isMoreToolbarDragging, setIsMoreToolbarOpen
    },
    shell: {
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
    }
  };
}

export type WorkspaceView = ReturnType<typeof useWorkspaceView>;

function WorkspaceContent(props: any) {
  const view = useWorkspaceView(props);
  return <WorkspaceShell view={view} />;
}

export default function AuthenticatedWorkspace(props: any) {
  const recoveryActor = props.authState?.homeBoardId || props.authState?.email || '';
  const store = useMemo(() => createWorkspaceStore(), []);
  const actions = useMemo(() => ({}), []);
  return (
    <WorkspaceProvider actions={actions} store={store}>
    <NoteEditingProvider>
      <EditorDraftRecoveryProvider key={recoveryActor} actor={recoveryActor}>
        <LinkCaptionEditProvider>
          <ItemPresentationActionsProvider>
            <WorkspaceContent {...props} />
          </ItemPresentationActionsProvider>
        </LinkCaptionEditProvider>
      </EditorDraftRecoveryProvider>
    </NoteEditingProvider>
    </WorkspaceProvider>
  );
}
