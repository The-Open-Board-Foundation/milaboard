import { findCardPlacement, isCurrentCardBoard, placementData, resolveCardPlacement, updateCardPlacements } from './features/boards/cardPlacements';
import { useWorkspacePresence } from './features/boards/useWorkspacePresence';
import { useToolbarDragPreview } from './tools/useToolbarDragPreview';
import { useToolbarDragEdgeScroll } from './tools/useToolbarDragEdgeScroll';
import { getToolbarDragHotspot } from './tools/toolbarDragHotspot';
import type { DraggedColumnCard, DraggedTodoTask, NestedSelection, ToolItem } from './tools/toolContext';
import { updateGitCardItem } from '../shared/domain/gitCardItems';
import { MAX_ITEM_DATA_BYTES } from '../shared/domain/limits';
import { isValidGitAttachments, isValidGitCardData } from '../shared/domain/gitCard';
import type { GitAttachment, GitHubLinkPreview } from '../shared/domain/gitCard';
import { applyLinkPreviewMetadata, normalizeLinkPreviewResult } from '../cards/link/linkPreviewMetadata';
import { getCurrentSelectedLabelTargets, getSelectedColorTargets, getSelectedLinkTargets, useSelectionInspector } from './features/workspace/useSelectionInspector';
import { useWorkspaceFileFlows } from './features/workspace/useWorkspaceFileFlows';
import { useWorkspaceRouting } from './features/workspace/useWorkspaceRouting';
import { useDrawingEyeDropper } from './hooks/useDrawingEyeDropper';
import { useDrawingSelectionSettings } from './hooks/useDrawingSelectionSettings';
import { translateSelectedStrokes, reorderSelectedStrokes } from './lib/drawingSelection';
import { getWorkspaceHistoryMarker, initializeWorkspaceHistoryEntry, pushWorkspaceHistoryEntry, replaceWorkspaceHistoryEntry, startWorkspaceHistorySession } from './lib/workspaceHistory';
import { getBoardTitle } from '../shared/domain/containerContent';
import { resolveBoardBackground } from '../shared/domain/boardBackground';
import { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import BoardExportMenu from './features/exports/BoardExportMenu';
import { getDrawingPalette } from './lib/drawingPalette';
import { getColorSwatchCaptionText } from '../shared/domain/itemText';
import { getLinkCaptionText } from '../shared/domain/linkContent';
import { getNoteText } from '../shared/domain/noteContent';
import { getTodoTaskText } from '../shared/domain/todoContent';
import { canToggleLinkPreview, isLinkMediaOnlyPreferred } from '../shared/domain/linkMediaDisplay';
import { useLabelCatalog } from './features/labels/useLabelCatalog';
import { useLinkLabelSuggestions } from './features/labels/useLinkLabelSuggestions';
import useCanvasSearchFormulaValues from '../cards/table/useCanvasSearchFormulaValues';
import { LinkCaptionEditProvider } from './features/items/LinkCaptionEditProvider';
import { useLinkCaptionEdit } from './features/items/LinkCaptionEditContext';
import { isCopyableLinkAddress } from './lib/linkAddress';
import { useBoardReferenceActions } from './features/navigation/useBoardReferenceActions';
import { getBoardReferenceId } from './lib/boardReferences';
import { createAnnotationData, getAnnotationCrop, groupAnnotationStrokes } from './lib/annotationGeometry';
import { EditorDraftRecoveryProvider } from './features/notes/EditorDraftRecoveryContext';
import { useEditorDraftRecovery, validCommentReplyDraftScope } from './features/notes/editorDraftRecovery';
import { enumerateCommentReplyDraftScopes, hasActiveCommentEditor } from '../cards/comment/commentReplyDraftScopes';
import { attachmentBasePath, attachmentDownloadUrl } from '../cards/file/attachmentTransport';
import { useFilePreviewNavigation } from '../cards/file/useFilePreviewNavigation';
import { useTheme } from './hooks/useTheme';
import { useBoardData } from './hooks/useBoardData';
import { useServerSettings } from './hooks/useServerSettings';
import { usePointerInteractions } from './hooks/usePointerInteractions';
import { useDrawingState } from './hooks/useDrawingState';
import { useLiveDrawing } from './hooks/useLiveDrawing';
import { useDrawingBrushSettings } from './hooks/useDrawingBrushSettings';
import { useItemActions } from './hooks/useItemActions';
import { useBoardKeyboardShortcuts } from './hooks/useBoardKeyboardShortcuts';
import { useKeyboardRowReorder } from '../cards/column/useKeyboardRowReorder';
import { useAddAnotherItem } from './hooks/useAddAnotherItem';
import { useAppearanceKeyboardShortcuts } from './hooks/useAppearanceKeyboardShortcuts';
import { useKeyboardShortcutsHelp } from './hooks/useKeyboardShortcutsHelp';
import { useBoardUtilityShortcuts } from './hooks/useBoardUtilityShortcuts';
import { useHeadingAppearance } from './hooks/useHeadingAppearance';
import { useInterfaceSize } from './hooks/useInterfaceSize';
import { useOperationCoordinator } from './hooks/useOperationCoordinator';
import { useBoardTrash } from './features/trash/useBoardTrash';
import { useTrashClipboard } from './features/trash/useTrashClipboard';
import { isTrashDragSessionActive, takeTrashDragGesture, TRASH_DRAG_TYPE } from './features/trash/trashDragGesture';
import { useBoardCopyCommands } from './features/boards/useBoardCopyCommands';
import { useMoveToBoard } from './features/boards/useMoveToBoard';
import { useBoardItemDrop } from './features/boards/useBoardItemDrop';
import { useBoardReferenceToolbarDrop } from './features/boards/useBoardReferenceToolbarDrop';
import { useToolbarBoardDwell } from './features/boards/useToolbarBoardDwell';
import { useCrossBoardDrag, useCrossBoardDragListeners, useCrossBoardDwellEnter } from './features/boards/useCrossBoardDrag';
import { useBoardNodeDwellHighlight } from './features/boards/useBoardNodeDwellHighlight';
import { COLLAPSED_COLUMN_DROP_SLOT, getColumnDropSlot, insertAtColumnDropSlot, type ColumnDropSlot } from './features/canvas/interactions/geometry';
import { getBoardReferenceDropTarget } from './features/boards/boardReferenceDropTarget';
import { useUnsortedPanelVisibility } from './hooks/useUnsortedPanelVisibility';
import { useBoardSections } from './hooks/useBoardSections';
import { useSearchNavigation } from './features/search/useSearchNavigation';
import { useColumnDisplay } from '../cards/column/useColumnDisplay';
import { useColumnConversion } from '../cards/column/useColumnConversion';
import { getNestedCardIds, getSelectionTargets, makeNestedSelection, makeTargetSelection, normalizeSelectionTargets, type SelectionTarget } from './features/boards/nestedSelection';
import { useNestedCardActions } from '../cards/column/useNestedCardActions';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection, selectSectionItems } from '../shared/domain/itemSections';
import { collectSearchDocuments } from '../shared/domain/search';
import { isValidLabelId } from '../shared/domain/linkLabels';
import { isLabelableItemType } from '../shared/domain/itemLabels';
import { getContentCounts } from '../shared/domain/contentCounts';
import { collectFileAttachmentIds } from '../shared/domain/attachmentReferences';
import { DEFAULT_COLOR_SWATCH_HEX, getDrawingColor } from './lib/colors';
import { keepSectionRenderableArrows, removeItems } from '../shared/domain/boardItems';
import { getLineStyle } from '../shared/domain/lineStyle';
import { createDefaultLineGeometry } from '../cards/arrow/defaultLineGeometry';
import { findClearCanvasPosition } from './features/boards/itemPlacement';
import { matchesDrawingTargetSnapshot, translateDrawingStrokes } from '../cards/draw/drawingTargetSnapshot';
import { canBeColumnCard, hasItemCapability, isArrowItem, isContainerItem, supportsGitAttachments } from '../shared/domain/itemTypes';
import { api } from './lib/api';
import { useWorkspaceSelectionActions } from './features/boards/useWorkspaceSelectionActions';
import { useBoardTitleRename } from './features/boards/useBoardTitleRename';
import { useWorkspaceLogout } from './hooks/useWorkspaceLogout';
import { clearEditorLinkInvitation } from './lib/editorLinkInvitation';
import {
  getBoardIdFromPath,
  getBoardPathForId,
  getInvitationFromPath,
  getSharedBoardIdFromPath,
  getSharedBoardPath,
  isFilePreviewPath,
  getSettingsTabFromPath,
  settingsTabToPath
} from './lib/routes';
import { cardPresentations, cardSidebars, toolRegistry, createToolbarSession, resolveToolbarType, toolbarAcceptsCommentDrop, toolbarDataForDestination, toolbarUsesPalette, type ToolbarCreationSession, isSupportedUnsortedToolbarDrop } from './tools/registry';
import { createId } from '../shared/id';
import { createCommentContent } from '../shared/domain/commentContent';
import { useCanvasViewport } from './features/canvas/useCanvasViewport';
import { computeInitialBoardViewport, getBoardViewportStorageKey, loadSavedBoardViewport, saveBoardViewport } from './features/canvas/boardViewportStorage';
import { useMeasuredItemGeometry } from './features/canvas/useMeasuredItemGeometry';
import { usePreventOverlap } from './features/canvas/usePreventOverlap';
import { isCanvasNavigationEditorOrOverlayTarget, isCanvasNavigationTargetExcluded } from './features/canvas/navigationGuards';
import { getDefaultItemDimensions, getItemDimensions as getSavedItemDimensions } from '../shared/domain/itemGeometry';
import { NoteEditingProvider } from './features/notes/NoteEditingContext';
import { useNoteEditing } from './features/notes/useNoteEditing';
import { getMountedEditorView } from './features/notes/getMountedEditorView';
import { useItemPresentationActions } from './features/items/ItemPresentationActionsContext';
import { ItemPresentationActionsProvider } from './features/items/ItemPresentationActionsProvider';
import { itemPresentationKey, nestedItemPresentationKey, itemPresentationKeyMatchesScope } from './features/items/itemPresentationKeys';
import { useBulkItemColorTarget } from './features/items/useBulkItemColorTarget';
import { useCommentCommands } from '../cards/comment/useCommentCommands';
import { useCommentToolbarDrop } from '../cards/comment/useCommentToolbarDrop';
import { useImageReplacementDrop } from '../cards/file/useImageReplacementDrop';
import { useAttachedCommentTransfer } from '../cards/comment/useAttachedCommentTransfer';
import { useEditorNavigationGuard } from './features/navigation/useEditorNavigationGuard';
import { usePrepareBoardNavigation } from './features/navigation/usePrepareBoardNavigation';
import { useBoardTemplates } from './features/templates/useBoardTemplates';
import { useBoardPresentation } from './features/presentation/useBoardPresentation';
import { useNotifications } from './features/notifications/useNotifications';
import { useDesktopNotifications } from './features/notifications/useDesktopNotifications';
import { useQuickNotes } from './features/quick-notes/useQuickNotes';
import { isPresentationFocusableItem } from './features/presentation/presentationVisibility';
import { createWorkspaceStore, useWorkspaceStoreApi } from './features/workspace/WorkspaceContext';
import { WorkspaceProvider } from './features/workspace/WorkspaceProvider';
import { getPresentationHiddenItemIds } from './features/presentation/presentationVisibility';
import { useBoardExport } from './features/exports/useBoardExport';
import { useBoardArchiveImport } from './features/exports/useBoardArchiveImport';
import { is24HourTime, nextInterfaceSize } from '../shared/domain/settings';
import { resolveTableLocale } from '../shared/domain/tableLocale';
import { normalizeTableCurrency } from '../shared/domain/tableCurrency';
import { accountPath, accountProfilePath, boardPathFor, boardReferenceOriginalLocationPath, editorLinksAcceptPath, invitesAcceptPath, refreshGitBatchPath } from '../shared/api/routes';
import { COLOR_SWATCH_DRAG_MIME } from '../shared/domain/clipboardTypes';
import { opensInReadOnlyBoard } from './tools/cardCapabilities';
import {
  applyBoardAutoStyleOnName, updateItemDataInList, colorTargetsKey, getLinkTargetData,
  getLabelTargetData, isSelectedCommentHost, getSelectedCommentTargets, getCommentTargetData,
  findAttachedThread, getLinkTargetWidthGU, isLinkCaptionAvailable, isLinkDetailsVisible,
  isLinkCaptionVisible, canToggleRichLinkInfo, makeColorPickerScopeKey
} from './workspace/workspacePlacement';
import { readToolbarDragData, findWorkspaceItem, captureDropSourceScope, isDropSourceScopeCurrent, insertUnsortedItems } from './workspace/workspaceDrop';
import { canCheckCommentReplyDrafts, getColorTargetPresentationKey, canFindOriginalBoard, isSameLoadedBoardSource } from './workspace/workspaceScope';
import { escapeNotificationSelector, resolveMentionTarget } from './workspace/workspaceMentions';
import { useWorkspaceUploads, useWorkspaceAttachmentLimit } from './workspace/useWorkspaceUploads';
import { WorkspaceShell } from './workspace/WorkspaceShell';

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
  const { settings, saveSettings, saveStatus: settingsSaveStatus, saveError: settingsSaveError, retrySave: retrySettingsSave, flushSettings, hasPendingSettings } = useServerSettings(authState, handleUnauthorized);
  const userSettings = settings.user;
  const use24HourTime = is24HourTime(userSettings.localization.time);
  const tableLocale = resolveTableLocale(userSettings.localization.numbersDates);
  const currencyDefault = normalizeTableCurrency(userSettings.localization.currency);
  const canvasSettings = settings.canvas;
  const gridSize = canvasSettings.gridSize;
  const presentationSettings = settings.presentation;
  const themeMode = settings.themeMode;
  const saveUserSettings = useCallback((user: any) => saveSettings((current: any) => ({
    ...current,
    user: typeof user === 'function' ? user(current.user) : user
  })), [saveSettings]);
  const setPreferredColorDisplay = useCallback((preferredColorDisplay: any) => saveUserSettings((current: any) => ({
    ...current,
    preferredColorDisplay
  })), [saveUserSettings]);
  const saveCanvasSettings = useCallback((canvas: any) => saveSettings((current: any) => ({
    ...current,
    canvas: typeof canvas === 'function' ? canvas(current.canvas) : canvas
  })), [saveSettings]);
  const setThemeMode = useCallback((nextThemeMode: any) => saveSettings((current: any) => ({
    ...current,
    themeMode: typeof nextThemeMode === 'function' ? nextThemeMode(current.themeMode) : nextThemeMode
  })), [saveSettings]);
  const { theme } = useTheme(themeMode, { persist: true });
  useHeadingAppearance(userSettings.stylizedHeadings);
  const interfaceScale = useInterfaceSize(userSettings.interfaceSize);
  const toggleTheme = useCallback(() => setThemeMode(theme === 'dark' ? 'light' : 'dark'), [setThemeMode, theme]);
  const changeInterfaceSize = useCallback((direction: any) => saveUserSettings((current: any) => ({
    ...current,
    interfaceSize: nextInterfaceSize(current.interfaceSize, direction)
  })), [saveUserSettings]);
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
  function getAccountName() {
    return authState && [authState.firstName, authState.lastName]
      .filter(Boolean)
      .join(' ');
  }
  const accountName = getAccountName();
  const updateAccount = useCallback(async (changes: any) => {
    const profile = await api.put(accountProfilePath, changes);
    setAuthState((current: any) => ({ ...current, ...profile }));
    return profile;
  }, [setAuthState]);
  const deleteAccount = useCallback(async ({ email, currentPassword }: any) => {
    await api.delete(accountPath, { email, currentPassword });
    // Reloading discards all in-memory board/settings state after the server
    // has removed the account and cleared its session cookie.
    window.location.href = '/';
  }, []);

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

  const [isDraggingOverTrash, setIsDraggingOverTrash] = useState(false);
  const [isDraggingOverUnsorted, setIsDraggingOverUnsorted] = useState(false);
  const [unsortedItemDropPreview, setUnsortedItemDropPreview] = useState(null);
  const [toolbarDragState, setToolbarDragState] = useState<any>(null);
  const { previewHostRef, start: startToolbarDragPreview, stop: stopToolbarDragPreview } = useToolbarDragPreview();
  const toolbarDragStateRef = useRef<any>(toolbarDragState);
  const colorPaletteCycleRef = useRef<any>({ boardKey: null, index: 0 });
  const toolbarDwellCancelRef = useRef<any>(null);
  const toolbarDwellScheduleRef = useRef<any>(null);
  const setToolbarDragSession = useCallback((next: any) => {
    const resolved = typeof next === 'function' ? next(toolbarDragStateRef.current) : next;
    toolbarDragStateRef.current = resolved;
    setToolbarDragState(resolved);
  }, []);
  const columnDropTargetRef = useRef<{ id: string | null; index: number | null }>({ id: null, index: null });
  const [{ id: dropTargetColumnId, index: dropTargetColumnIndex }, setColumnDropTarget] =
    useState<{ id: string | null; index: number | null }>({ id: null, index: null });
  const setDropTargetColumnId = useCallback((id: string | null, index: number | null = null) => {
    const current = columnDropTargetRef.current;
    if (current.id === id && current.index === index) return;
    const next = { id, index };
    columnDropTargetRef.current = next;
    setColumnDropTarget(next);
  }, []);
  const clearToolbarDrag = useCallback(() => {
    stopToolbarDragPreview();
    const session: any = toolbarDragStateRef.current;
    toolbarDwellCancelRef.current?.({ clearNavigationHistory: true });
    toolbarDragStateRef.current = null;
    setToolbarDragState(null);
    if (session) setDropTargetColumnId(null);
  }, [setDropTargetColumnId, stopToolbarDragPreview]);
  const [dropTargetBoardItemId, setDropTargetBoardItemId] = useState(null);
  const [dropTargetBreadcrumbBoardId, setDropTargetBreadcrumbBoardId] = useState<string | null>(null);
  const finishDragForBoardTransferRef = useRef<any>(null);
  const boardDropHoverRef = useRef<any>({ request: 0, itemId: null, containerId: null, targetId: null, token: null });
  const [draggedTodoTask, setDraggedTodoTask] = useState<DraggedTodoTask | null>(null);
  const [draggedColumnCard, setDraggedColumnCard] = useState<DraggedColumnCard | null>(null);
  const [draggedIds, setDraggedIds] = useState<Set<string> | null>(null);
  const [dragVisualInput, setDragVisualInput] = useState<any>(null);
  const clearDraggedIds = useCallback(() => {
    setDraggedIds(null);
    setDragVisualInput(null);
  }, []);

  // Selection & Interaction States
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
    drawingMode,
    setDrawingMode,
    undoDrawing,
    redoDrawing,
    removeDrawingStrokes,
    canUndoDrawing,
    canRedoDrawing,
    captureDrawingHistory,
    restoreDrawingHistory
  } = useDrawingState(drawingScopeKey);
  const cancelDrawingPathRef = useRef(() => Boolean(false));
  const { brushSettings, setBrushSettings } = useDrawingBrushSettings();
  const changeDrawingBrush = useDrawingSelectionSettings({ mode: drawingMode, setMode: setDrawingMode, brushSettings, setBrushSettings, inkEffect: userSettings.inkEffect === true });

  const [cursorMode, setCursorMode] = useState('auto'); // auto, grabbing, nwse-resize, crosshair
  const [contextMenu, setContextMenu] = useState<any>({ visible: false, x: 0, y: 0, itemId: null, columnId: null });
  const [isMoreToolbarOpen, setIsMoreToolbarOpen] = useState(false);
  const [isMoreToolbarDragging, setIsMoreToolbarDragging] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isQuickNotesOpen, setIsQuickNotesOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchLaunch, setSearchLaunch] = useState<any>(null);
  const [isKeyboardShortcutsOpen, setIsKeyboardShortcutsOpen] = useState(false);
  const closeKeyboardShortcuts = useCallback(() => setIsKeyboardShortcutsOpen(false), []);
  const searchTriggerRef = useRef<any>(null);
  const sharingTriggerRef = useRef<HTMLElement | null>(null);
  const settingsTriggerRef = useRef<HTMLElement | null>(null);
  const notificationTriggerRef = useRef<any>(null);
  const quickNotesTriggerRef = useRef<any>(null);
  const accountTriggerRef = useRef<any>(null);
  const quickNotesOpenRef = useRef(false);
  const notifications = useNotifications(notificationActorKey);
  const quickNotes = useQuickNotes(notificationActorKey);
  const refreshQuickNotes = quickNotes.refresh;
  const markNotificationAsRead = notifications.markRead;
  const quickNotesStateRef = useRef(quickNotes);
  useLayoutEffect(() => { quickNotesOpenRef.current = isQuickNotesOpen; }, [isQuickNotesOpen]);
  useLayoutEffect(() => { quickNotesStateRef.current = quickNotes; }, [quickNotes]);
  const closeNotifications = useCallback(({ restoreFocus = false }: any = {}) => {
    setIsNotificationsOpen(false);
    if (restoreFocus) requestAnimationFrame(() => notificationTriggerRef.current?.focus({ preventScroll: true }));
  }, []);
  const closeQuickNotes = useCallback(({ restoreFocus = false }: any = {}) => {
    setIsQuickNotesOpen(false);
    if (restoreFocus) requestAnimationFrame(() => quickNotesTriggerRef.current?.focus({ preventScroll: true }));
  }, []);
  const closeAccountMenu = useCallback(({ restoreFocus = false }: any = {}) => {
    setIsAccountMenuOpen(false);
    if (restoreFocus) requestAnimationFrame(() => accountTriggerRef.current?.focus({ preventScroll: true }));
  }, []);
  const toggleAccountMenu = useCallback(() => {
    setIsNotificationsOpen(false);
    setIsQuickNotesOpen(false);
    setIsAccountMenuOpen(previous => !previous);
  }, []);
  const toggleNotifications = useCallback(() => {
    setIsQuickNotesOpen(false);
    setIsAccountMenuOpen(false);
    setIsNotificationsOpen(previous => !previous);
  }, []);
  const [itemActionNotice, setItemActionNotice] = useState<any>(('' as string | {message: string, url: string}));

  // Settings States
  const [isSettingsOpen, setIsSettingsOpen] = useState(() => Boolean(getSettingsTabFromPath()));
  const [boardBackgroundDraft, setBoardBackgroundDraft] = useState<any>(null);
  const [settingsTab, setSettingsTab] = useState(() => getSettingsTabFromPath() || 'account');
  const closeContextMenu = useCallback(() => setContextMenu({ visible: false, x: 0, y: 0, itemId: null, columnId: null }), []);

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
  const filePreviewNavigationRef = useRef<any>(null);
  const popStateRequestRef = useRef(0);
  const pendingHistoryRollbackRef = useRef<any>(null);
  const workspaceHistoryInitializedRef = useRef<true | null>(null);
  if (workspaceHistoryInitializedRef.current === null) {
    initializeWorkspaceHistoryEntry();
    workspaceHistoryInitializedRef.current = true;
  }
  const lastBoardPathRef = useRef((() => getSettingsTabFromPath() ? null : window.location.pathname)());
  const committedLocationRef = useRef({
    url: `${window.location.pathname}${window.location.search}${window.location.hash}`,
    state: window.history.state,
    marker: getWorkspaceHistoryMarker()
  });
  const navigationScope = useCallback(() => {
    const current: any = stateRef.current;
    return `${current?.actorIdentity || ''}\u0000${current?.boardKey || ''}`;
  }, []);
  const navigationEditorScope = useCallback(() => {
    const current: any = stateRef.current;
    if (!current?.stableBoardId) return null;
    return current.namespace === 'shared' ? `shared:${current.stableBoardId}` : current.stableBoardId;
  }, []);
  const reportNavigationBlocked = useCallback((message: any) => setRefreshMessage(message), []);
  const clearNavigationMessage = useCallback(() => setRefreshMessage(''), []);
  const boardTitleEditRef = useRef<{ editing: boolean; pendingSave?: Promise<boolean> }>({ editing: false });
  const onBoardTitleEditingChange = useCallback((editing: boolean, pendingSave?: Promise<boolean>) => {
    boardTitleEditRef.current = { editing, pendingSave };
  }, []);
  const finishEditorForNavigation = useCallback(async (scope: string | null) => {
    const { pendingSave } = boardTitleEditRef.current;
    if (pendingSave) {
      const source = navigationScope();
      if (!(await pendingSave) || source !== navigationScope()) return false;
    }
    if (boardTitleEditRef.current.editing) return false;
    return finishActiveEditor(scope);
  }, [finishActiveEditor, navigationScope]);
  const editorNavigation = useEditorNavigationGuard({
    finishActiveEditor: finishEditorForNavigation,
    getScope: navigationScope,
    getFinishScope: navigationEditorScope,
    onBlocked: reportNavigationBlocked
  });
  const { prepare: prepareEditorNavigationTicket, isCurrent: isEditorNavigationCurrent } = editorNavigation;
  const recordCommittedLocation = useCallback((state = window.history.state) => {
    committedLocationRef.current = {
      url: `${window.location.pathname}${window.location.search}${window.location.hash}`,
      state,
      marker: getWorkspaceHistoryMarker(state)
    };
    window.dispatchEvent(new Event('milaboard:navigation-committed'));
  }, []);

  function getBoardDataEnabled() {
    return boardDataEnabled && (!isFilePreviewPath() || fileRouteActorKey === attachmentActorKey);
  }
  const {
    items: allItems,
    setItems: rawSetItems,
    restoreInteractionItems,
    extendInteractionRollbackItems,
    breadcrumbs,
    breadcrumbDetached,
    childCounts,
    saveStatus: boardSaveStatus,
    loadError,
    loadErrorBoardId,
    isLoaded: boardLoaded,
    loadedIdentity: loadedBoardKey,
    refreshBoard,
    canEdit: boardCanEdit,
    accessRole,
    trashed: boardTrashed,
    presence,
    sendPresence,
    liveDrawings,
    liveDrawingReady,
    liveDrawingErrorRevision,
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
    }, [persistCurrentViewport, resetViewport]),
    operationCoordinator
  });

  function getAppearanceKeyboardShortcutsEnabled() {
    return Boolean(authState && authState !== false && boardLoaded && !isKeyboardShortcutsOpen && !isNotificationsOpen);
  }
  useAppearanceKeyboardShortcuts({
    enabled: getAppearanceKeyboardShortcutsEnabled(),
    drawingMode,
    dragState,
    toggleTheme,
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

  const viewportStorageKey = getBoardViewportStorageKey(authUserId || operationActorIdentity, coordinatorBoardKey);
  useEffect(() => {
    if (!boardLoaded || loadedBoardKey !== coordinatorBoardKey || !viewportStorageKey) return;
    if (restoredViewportBoardKeyRef.current === viewportStorageKey) return;
    const saved = loadSavedBoardViewport(viewportStorageKey);
    if (saved) {
      restoredViewportBoardKeyRef.current = viewportStorageKey;
      setTransform(saved, 'default');
      return;
    }
    const rect = boardRef.current?.getBoundingClientRect();
    if (items.length > 0 && (!rect || rect.width <= 0 || rect.height <= 0)) return;
    restoredViewportBoardKeyRef.current = viewportStorageKey;
    if (items.length > 0 && rect) {
      const bounds = readContentBounds(items, gridSize);
      setTransform(computeInitialBoardViewport(bounds, rect, interfaceScale), 'default');
    }
  }, [boardLoaded, boardRef, boardViewportLoadSeq, coordinatorBoardKey, gridSize, interfaceScale, items, loadedBoardKey, readContentBounds, setTransform, viewportSize, viewportStorageKey]);

  useEffect(() => {
    if (!boardLoaded || loadedBoardKey !== coordinatorBoardKey || !viewportStorageKey) return undefined;
    if (restoredViewportBoardKeyRef.current !== viewportStorageKey) return undefined;
    const timer = window.setTimeout(() => {
      if (restoredViewportBoardKeyRef.current === viewportStorageKey) {
        saveBoardViewport(viewportStorageKey, transform);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [boardLoaded, coordinatorBoardKey, loadedBoardKey, transform, viewportStorageKey]);
  function getToolbarDragScope() {
    const rawType: unknown = toolbarDragState?.type;
    const nativeToolbarDragType = typeof rawType === 'string' && boardLoaded && loadedBoardKey === coordinatorBoardKey
      && toolbarDragState?.actorIdentity === workspaceActorIdentity
      && toolbarDragState?.authUserId === toolbarAuthUserId
      && (toolbarDragState?.boardKey === coordinatorBoardKey || toolbarDragState?.authorizedTargetKey === coordinatorBoardKey)
      ? rawType
      : null;
    const activeToolbarDragType = nativeToolbarDragType && isSupportedUnsortedToolbarDrop(nativeToolbarDragType)
      ? nativeToolbarDragType : null;
    const activeToolbarDragToken = activeToolbarDragType ? toolbarDragState.token : null;
    const nativeToolbarDragToken = nativeToolbarDragType ? toolbarDragState.token : null;
    const preserveToolbarDragSource = toolbarDragState?.actorIdentity === workspaceActorIdentity
      && toolbarDragState?.authUserId === toolbarAuthUserId
      && toolbarDragState?.authorizedTargetKey === coordinatorBoardKey;
    return { activeToolbarDragType, activeToolbarDragToken, nativeToolbarDragToken, preserveToolbarDragSource };
  }

  const { activeToolbarDragType, activeToolbarDragToken, nativeToolbarDragToken, preserveToolbarDragSource } = getToolbarDragScope();
  const activeToolbarDropType = activeToolbarDragType ? toolbarDragState?.creation?.type ?? resolveToolbarType(activeToolbarDragType) : null;
  const toolbarEdgeScroll = useToolbarDragEdgeScroll(
    nativeToolbarDragToken && !isReadOnly ? `${coordinatorBoardKey}:${nativeToolbarDragToken}` : null, boardRef, panByDragEdge
  );
  const clearBoardDropHover = useCallback(() => {
    toolbarDwellCancelRef.current?.();
    boardDropHoverRef.current = { request: boardDropHoverRef.current.request + 1, itemId: null, containerId: null, targetId: null, token: null };
    setDropTargetBoardItemId(null);
  }, []);
  const updateBoardDropHover = useCallback((itemId: any, rawType: any, token: any, containerId: any = null, canvasColumnIndex: number | null = null) => {
    const source: any = stateRef.current;
    const reference = findWorkspaceItem(source?.allItems, itemId);
    const targetId = getBoardReferenceId(reference);
    if (!source || !reference || !targetId || !isSupportedUnsortedToolbarDrop(rawType)
        || source.stableBoardId === targetId) {
      clearBoardDropHover();
      const isCurrentNestedCard = containerId && source?.allItems?.some((item: any) => item?.id === containerId
        && item.type === 'column' && item.data?.cards?.some((card: any) => card?.id === itemId));
      const writableSource = source?.boardLoaded && source.loadedBoardKey === source.boardKey
        && ['owner', 'editor'].includes(source.accessRole) && !source.isReadOnly && !source.boardTrashed;
      if (canvasColumnIndex !== null && writableSource && isSupportedUnsortedToolbarDrop(rawType) && isCurrentNestedCard) {
        setDropTargetColumnId(containerId, canvasColumnIndex);
      }
      return;
    }
    if (boardDropHoverRef.current.itemId !== itemId || boardDropHoverRef.current.containerId !== containerId
        || boardDropHoverRef.current.token !== token) {
      setDropTargetBoardItemId(null);
    }
    const request = boardDropHoverRef.current.request + 1;
    boardDropHoverRef.current = { request, itemId, containerId, targetId, token };
    const acceptedPromise = boardReferenceToolbarDrop.canDrop({ itemId, boardId: targetId, rawType, containerId });
    toolbarDwellScheduleRef.current?.({ itemId, boardId: targetId, rawType, containerId, token,
      hasNavigated: toolbarDragStateRef.current?.hasNavigated === true }, acceptedPromise);
    void acceptedPromise.then(allowed => {
      const current = boardDropHoverRef.current;
      if (current.request !== request || current.itemId !== itemId || current.containerId !== containerId
          || current.targetId !== targetId || current.token !== token) return;
      setDropTargetBoardItemId(allowed ? itemId : null);
      const isCurrentNestedCard = containerId && stateRef.current?.allItems?.some((item: any) => item?.id === containerId
        && item.type === 'column' && item.data?.cards?.some((card: any) => card?.id === itemId));
      if (!allowed && canvasColumnIndex !== null && isCurrentNestedCard) {
        setDropTargetColumnId(containerId, canvasColumnIndex);
      } else {
        setDropTargetColumnId(null);
      }
    });
  }, [boardReferenceToolbarDrop, clearBoardDropHover, setDropTargetColumnId, stateRef]);
  const toolbarActorIdentity = (() => workspaceActorIdentity || '')();
  const toolbarScopeRef = useRef({ boardKey: coordinatorBoardKey, actorIdentity: toolbarActorIdentity, authUserId: toolbarAuthUserId });
  useEffect(() => {
    const previous = toolbarScopeRef.current;
    const changed = previous.boardKey !== coordinatorBoardKey || previous.actorIdentity !== toolbarActorIdentity
      || previous.authUserId !== toolbarAuthUserId;
    if (changed) {
      setDropTargetColumnId(null);
      const session: any = toolbarDragStateRef.current;
      const authorizedTransition = previous.actorIdentity === toolbarActorIdentity
        && previous.authUserId === toolbarAuthUserId
        && session?.actorIdentity === toolbarActorIdentity
        && session?.authUserId === toolbarAuthUserId
        && session?.authorizedFromBoardKey === previous.boardKey
        && session?.authorizedTargetKey === coordinatorBoardKey;
      if (!authorizedTransition) {
        clearToolbarDrag();
        clearBoardDropHover();
        boardReferenceToolbarDrop.clearPermissionCache();
      }
      toolbarScopeRef.current = { boardKey: coordinatorBoardKey, actorIdentity: toolbarActorIdentity, authUserId: toolbarAuthUserId };
    }
  }, [boardReferenceToolbarDrop, clearBoardDropHover, clearToolbarDrag, coordinatorBoardKey, setDropTargetColumnId, toolbarActorIdentity, toolbarAuthUserId]);
  useEffect(() => () => {
    clearToolbarDrag();
    clearBoardDropHover();
    boardReferenceToolbarDrop.clearPermissionCache();
  }, [boardReferenceToolbarDrop, clearBoardDropHover, clearToolbarDrag]);
  useEffect(() => {
    if (!toolbarDragState?.token) return undefined;
    const clear = () => {
      clearToolbarDrag();
      clearBoardDropHover();
      boardReferenceToolbarDrop.clearPermissionCache();
    };
    let dropCleanup: ReturnType<typeof setTimeout> | undefined;
    const clearAfterDrop = () => {
      const token = toolbarDragState.token;
      clearTimeout(dropCleanup);
      // The drop handler still needs the session during event propagation.
      dropCleanup = setTimeout(() => {
        if (toolbarDragStateRef.current?.token === token) clear();
      }, 0);
    };
    const clearOnEscape = (event: any) => {
      if (event.key === 'Escape') clear();
    };
    window.addEventListener('dragend', clear, true);
    window.addEventListener('drop', clearAfterDrop, true);
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', clear);
    window.addEventListener('keydown', clearOnEscape, true);
    return () => {
      window.removeEventListener('dragend', clear, true);
      window.removeEventListener('drop', clearAfterDrop, true);
      clearTimeout(dropCleanup);
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', clear);
      window.removeEventListener('keydown', clearOnEscape, true);
    };
  }, [toolbarDragState?.token, boardReferenceToolbarDrop, clearBoardDropHover, clearToolbarDrag]);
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
  const exportContextRef = useRef<any>(null);
  useLayoutEffect(() => {
    exportContextRef.current = {
      actorIdentity: itemPresentationActorIdentity,
      boardKey: coordinatorBoardKey,
      stableBoardId,
      namespace: sharedBoardMode ? 'shared' : 'owner',
      boardLoaded,
      loadedBoardKey,
      title: getBoardTitle(breadcrumbs[breadcrumbs.length - 1]?.title)
    };
  }, [itemPresentationActorIdentity, coordinatorBoardKey, stableBoardId, sharedBoardMode, boardLoaded, loadedBoardKey, breadcrumbs]);
  const getExportScope = useCallback(() => {
    const { actorIdentity, boardKey, stableBoardId: id, namespace } = exportContextRef.current || {};
    return { actorIdentity, boardKey, stableBoardId: id, namespace };
  }, []);
  const getExportSnapshot = useCallback((scope: any) => {
    const current: any = exportContextRef.current;
    if (!current || current.actorIdentity !== scope.actorIdentity || current.boardKey !== scope.boardKey
      || current.stableBoardId !== scope.stableBoardId || current.namespace !== scope.namespace) return null;
    return { ...current, coordinator: operationCoordinator };
  }, [operationCoordinator]);
  const isExportCurrent = useCallback((scope: any) => {
    const current: any = exportContextRef.current;
    return Boolean(current && current.actorIdentity === scope.actorIdentity && current.boardKey === scope.boardKey
      && current.stableBoardId === scope.stableBoardId && current.namespace === scope.namespace
      && current.boardLoaded && current.loadedBoardKey === scope.boardKey);
  }, []);
  const exportScopeKey = (() => `${itemPresentationActorIdentity || ''}\u0000${coordinatorBoardKey}\u0000${stableBoardId}\u0000${boardNamespace}`)();
  const boardArchiveImport = useBoardArchiveImport({
    boardId: boardIdentity,
    isReadOnly: isReadOnly || !boardLoaded,
    isOpen: isSettingsOpen,
    accountEmail: authState?.email,
    accountName,
    setItems: setAllItems,
    flushBoard: async () => {
      await operationCoordinator.flush();
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
        throw new Error(operationCoordinator.error || 'Could not save the imported board.');
      }
    }
  });
  const boardExport = useBoardExport({ getSnapshot: getExportSnapshot, getScope: getExportScope, finishActiveEditor, isCurrent: isExportCurrent, scopeKey: exportScopeKey });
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
  const presentationHiddenItemIds = useMemo(
    () => getPresentationHiddenItemIds(allItems, presentationActive, presentationSettings),
    [allItems, presentationActive, presentationSettings]
  );
  useLayoutEffect(() => {
    if (presentationHiddenItemIds.size === 0) return;
    // Keep hidden comments out of selection before browser input can act on it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedItemIds((previous: any) => {
      const visible = previous.filter((id: any) => !presentationHiddenItemIds.has(id));
      return visible.length === previous.length ? previous : visible;
    });
    setNestedSelection((previous: any) => previous && presentationHiddenItemIds.has(previous.cardId) ? null : previous);
  }, [presentationHiddenItemIds]);
  const presentationPointerItems = useMemo(() => presentationHiddenItemIds.size
    ? items.filter(item => !presentationHiddenItemIds.has(item.id))
    : items,
  [items, presentationHiddenItemIds]);
  const presentationFocusItem = useMemo(() => {
    const target: any = presentationFocusTarget;
    if (!presentationActive || !presentationSettings.focusSelected || !canResolvePresentationFocus
        || !boardLoaded || loadedBoardKey !== coordinatorBoardKey
        || target?.actorIdentity !== itemPresentationActorIdentity
        || target?.boardKey !== coordinatorBoardKey || target?.stableBoardId !== stableBoardId
        || presentationHiddenItemIds.has(target.itemId)) return null;
    if (target.containerId) {
      const column: any = allItems.find((item: any) => item.id === target.containerId && item.type === 'column');
      const child = Array.isArray(column?.data?.cards)
        ? column.data.cards.find((item: any) => item?.id === target.itemId)
        : null;
      return child ? { item: child, containerId: column.id } : null;
    }
    const selected = allItems.find((item: any) => item.id === target.itemId);
    return selected ? { item: selected, containerId: null } : null;
  }, [allItems, boardLoaded, canResolvePresentationFocus, coordinatorBoardKey, itemPresentationActorIdentity, loadedBoardKey, presentationActive, presentationFocusTarget, presentationSettings.focusSelected, presentationHiddenItemIds, stableBoardId]);
  useEffect(() => {
    if (!presentationFocusTarget) return;
    if (!presentationActive || !presentationSettings.focusSelected || !canResolvePresentationFocus
        || presentationFocusTarget.actorIdentity !== itemPresentationActorIdentity
        || presentationFocusTarget.boardKey !== coordinatorBoardKey
        || presentationFocusTarget.stableBoardId !== stableBoardId || !presentationFocusItem) {
      // The focus target is transient UI state. Clear it when its source item,
      // board, or access scope no longer resolves.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPresentationFocusTarget(null);
    }
  }, [canResolvePresentationFocus, coordinatorBoardKey, itemPresentationActorIdentity, presentationActive, presentationFocusItem, presentationFocusTarget, presentationSettings.focusSelected, stableBoardId]);
  const onFocusPresentationItem = useCallback((item: any, containerId: any = null, event: any = null) => {
    if (!presentationActive || !canSelectItems || !item?.id) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const intent = ++presentationFocusIntentRef.current;
    const modifiedSelection = event?.shiftKey === true || event?.metaKey === true || event?.ctrlKey === true;
    const extendSelection = event?.shiftKey === true;
    const toggleSelection = event?.metaKey === true || event?.ctrlKey === true;
    void (async () => {
      if ((await finishActiveEditor?.()) === false) return;
      if (!workspaceMountedRef.current || intent !== presentationFocusIntentRef.current) return;
      const current: any = stateRef.current;
      if (!current?.presentationActive || current.boardKey !== expectedBoardKey
          || current.actorIdentity !== expectedActor || !current.canSelectItems) return;
      const currentItem = containerId
        ? current.allItems?.find((entry: any) => entry.id === containerId)?.data?.cards?.find((entry: any) => entry?.id === item.id)
        : current.allItems?.find((entry: any) => entry.id === item.id);
      if (!currentItem) return;
      setEditingItemId(null);
      const focusEnabled = current.presentationSettings?.focusSelected === true;
      setPresentationFocusTarget(!modifiedSelection && focusEnabled && isPresentationFocusableItem(currentItem) ? {
        actorIdentity: expectedActor,
        boardKey: expectedBoardKey,
        stableBoardId: current.stableBoardId,
        itemId: item.id,
        containerId
      } : null);
      if (containerId) {
        const sameNested = current.nestedSelection?.columnId === containerId && current.nestedSelection?.cardId === item.id;
        if (toggleSelection && sameNested) setNestedSelection(null);
        else setNestedSelection({ columnId: containerId, cardId: item.id });
        setSelectedItemIds([]);
      } else {
        setNestedSelection(null);
        setSelectedItemIds((previous: any) => {
          if (toggleSelection && previous.includes(item.id)) return previous.filter((id: any) => id !== item.id);
          if (extendSelection || toggleSelection) return previous.includes(item.id) ? previous : [...previous, item.id];
          return [item.id];
        });
      }
    })();
  }, [canSelectItems, coordinatorBoardKey, finishActiveEditor, itemPresentationActorIdentity, presentationActive]);
  const finishPresentationFocusEdit = useCallback(async (intent = ++presentationFocusIntentRef.current) => {
    const target: any = presentationFocusTarget;
    if (!target) return true;
    const expectedScope = `${target.actorIdentity}\u0000${target.boardKey}`;
    if ((await finishActiveEditor?.()) === false) {
      setPresentationMessage('Finish or save the current edit before closing the focused item. Your draft is still open.');
      return false;
    }
    const current: any = stateRef.current;
    if (!workspaceMountedRef.current || intent !== presentationFocusIntentRef.current
        || `${current?.actorIdentity || ''}\u0000${current?.boardKey || ''}` !== expectedScope) return false;
    return true;
  }, [finishActiveEditor, presentationFocusTarget]);
  const onClearPresentationFocus = useCallback(async () => {
    const target: any = presentationFocusTarget;
    if (!target) return true;
    const intent = ++presentationFocusIntentRef.current;
    if (!(await finishPresentationFocusEdit(intent))) return false;
    const current: any = stateRef.current;
    const expectedScope = `${target.actorIdentity}\u0000${target.boardKey}`;
    if (!workspaceMountedRef.current || intent !== presentationFocusIntentRef.current
        || `${current?.actorIdentity || ''}\u0000${current?.boardKey || ''}` !== expectedScope) return false;
    setPresentationFocusTarget(null);
    setPresentationMessage('');
    return true;
  }, [finishPresentationFocusEdit, presentationFocusTarget]);
  const stopPresentation = useCallback(async () => {
    const stopped = await stopPresentationHook();
    if (stopped) setPresentationFocusTarget(null);
    return stopped;
  }, [stopPresentationHook]);
  const updatePresentationOption = useCallback(async (key: any, value: any) => {
    return updatePresentationSetting(key, value);
  }, [updatePresentationSetting]);
  useEffect(() => {
    if (trashOpenIdentity !== null && (trashOpenIdentity !== trashIdentity || !canAccessTrash)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTrashOpenIdentity(null);
    }
  }, [canAccessTrash, trashIdentity, trashOpenIdentity]);
  const isCommentEditorActive = useCallback(() => hasActiveCommentEditor(stateRef.current), [stateRef]);

  const trashPanel = useBoardTrash({
    identityKey: trashIdentity,
    commentDraftActor: (() => authState?.homeBoardId || authState?.email || authState?.username || '')(),
    previewActorId: (() => authState?.userId || '')(),
    boardId: currentBoardId,
    stableBoardId,
    shared: sharedBoardMode,
    enabled: isTrashOpen,
    operationCoordinator,
    editorDraftRecovery,
    isCommentEditorActive,
    onUnauthorized: handleUnauthorized
  });
  const geometryBoardKey = (() => `${operationActorIdentity || 'anonymous'}:${boardNamespace}:${currentBoardId}`)();
  const {
    getItemDimensions,
    getSnapshotItemDimensions,
    reportItemSize,
    markLocalLayoutChanges,
    getNextPendingTransition,
    isPendingTransitionCurrent,
    consumeTransition,
    discardPendingTransitions,
    geometryVersion,
    hasCurrentMeasurement
  } = useMeasuredItemGeometry(geometryBoardKey, items, interfaceScale,
    userSettings.preventOverlap === true && !isReadOnly, coordinatorBoard?.payload?.attachments);
  useLayoutEffect(() => { markLocalLayoutChangesRef.current = markLocalLayoutChanges; }, [markLocalLayoutChanges]);
  useLayoutEffect(() => {
    geometryDimensionsRef.current = getItemDimensions;
    invalidateContentBounds();
  }, [geometryVersion, getItemDimensions, invalidateContentBounds]);

  const handleRefresh = useCallback(async () => {
    if (refreshBusy) return;
    setRefreshBusy(true);
    setRefreshMessage('');
    try {
      await refreshBoard();
    } catch (error: any) {
      setRefreshMessage(error?.message || 'Refresh failed.');
    } finally {
      setRefreshBusy(false);
    }
  }, [refreshBoard, refreshBusy]);

  useEffect(() => {
    if (!authState || authState === false) return;
    const token = inviteTokenRef.current;
    if (!token || inviteHandledRef.current) return;
    inviteHandledRef.current = true;
    const standaloneEditorLink = token.startsWith('ed1_');
    const acceptPath = standaloneEditorLink ? editorLinksAcceptPath : invitesAcceptPath;
    const cleanInvitationQuery = () => {
      const url = new URL(window.location.href);
      url.searchParams.delete('p');
      url.searchParams.delete('invite');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      replaceWorkspaceHistoryEntry(nextUrl);
      recordCommittedLocation();
    };
    cleanInvitationQuery();
    api.post(acceptPath, { token, ...(invitationRef.current?.boardId ? { boardId: invitationRef.current.boardId } : {}) }).then((result) => {
      const acceptedId = result?.boardId;
      if (acceptedId) {
        clearEditorLinkInvitation();
        // Reload after acceptance so the shared read starts after membership
        // exists. This also removes the one-time token from the URL.
        window.location.replace(getSharedBoardPath(acceptedId));
        return;
      }
      clearEditorLinkInvitation();
      setInviteNotice('Invitation accepted.');
      setSharingModalMode('shared'); setSharedModalOpen(true);
    }).catch((error) => {
      clearEditorLinkInvitation();
      setInviteNotice(error.message || 'Invitation is invalid or expired.');
      setSharingModalMode('shared'); setSharedModalOpen(true);
    });
  }, [authState, recordCommittedLocation, setCurrentBoardId, invitationRef, inviteHandledRef, inviteTokenRef, setInviteNotice]);
  const undo = useCallback(() => {
    if (drawingMode || historyReadOnly) return false;
    const started = coordinatorUndo?.() === true;
    if (!started && operationCoordinator.historyBlockMessage) setItemActionNotice(operationCoordinator.historyBlockMessage);
    return started;
  }, [coordinatorUndo, drawingMode, historyReadOnly, operationCoordinator, setItemActionNotice]);
  const redo = useCallback(() => {
    if (drawingMode || historyReadOnly) return false;
    const started = coordinatorRedo?.() === true;
    if (!started && operationCoordinator.historyBlockMessage) setItemActionNotice(operationCoordinator.historyBlockMessage);
    return started;
  }, [coordinatorRedo, drawingMode, historyReadOnly, operationCoordinator, setItemActionNotice]);
  const beginContentInteraction = useCallback((interaction: any) => operationCoordinator.beginInteraction({
    boardKey: coordinatorBoardKey, actorIdentity: operationActorIdentity, interaction
  }), [coordinatorBoardKey, operationActorIdentity, operationCoordinator]);
  const endContentInteraction = useCallback((token: any) => operationCoordinator.endInteraction(token), [operationCoordinator]);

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
  const historyDraftGuard = useCallback(({ kind, affectedBoards, scopeProof }: any) => {
    const block = (message: any) => { setItemActionNotice(message); return message; };
    function checkScopeProof() {
      if (scopeProof !== null && scopeProof !== undefined) {
        if (scopeProof.complete === true) {
          if (!Array.isArray(scopeProof.undoRemovedScopes) || !Array.isArray(scopeProof.redoRemovedScopes)) {
            return block('Comment reply scopes for this history action could not be checked safely. Resolve drafts or reload the board.');
          }
          const removedScopes = scopeProof[kind === 'undo' ? 'undoRemovedScopes' : 'redoRemovedScopes'];
          if (removedScopes.some((scope: any) => !validCommentReplyDraftScope(scope))) {
            return block('Comment reply scopes for this history action could not be checked safely. Reload the board before using Undo or Redo.');
          }
          try {
            if (removedScopes.some((scope: any) => editorDraftRecovery.hasUnresolvedCommentReplyDraft(scope))) {
              return block('Resolve the comment reply draft affected by this history action before using Undo or Redo.');
            }
          } catch {
            return block('Comment reply drafts could not be checked safely. Restore browser storage before using Undo or Redo.');
          }
          return true;
        }
        if (scopeProof.complete !== false) return block('Comment reply scopes for this history action could not be checked safely. Reload the board before using Undo or Redo.');
      }
    }

    const expectedActor = homeBoardId || authEmail || '';
    const live: any = stateRef.current;
    if (!expectedActor || live?.actorIdentity !== expectedActor || !Array.isArray(affectedBoards)
        || !canCheckCommentReplyDrafts(editorDraftRecovery, expectedActor)) {
      return block('Comment reply drafts could not be checked safely. Restore browser storage before using Undo or Redo.');
    }
    if (hasActiveCommentEditor(live)) return block('Finish or save the active comment reply before using Undo or Redo.');
    const proofResult = checkScopeProof();
    if (proofResult !== undefined) return proofResult;
    return checkAffectedBoards();

    function checkAffectedBoards() {
      for (const board of affectedBoards) {
        const scopes = enumerateCommentReplyDraftScopes(board?.items, { boardScope: board?.boardScope });
        if (!scopes) return block('Comment reply scopes on an affected board could not be checked safely. Reload the board before using Undo or Redo.');
        try {
          if (scopes.some(scope => editorDraftRecovery.hasUnresolvedCommentReplyDraft(scope))) {
            return block('Resolve comment reply drafts on the affected boards before using Undo or Redo.');
          }
        } catch {
          return block('Comment reply drafts could not be checked safely. Restore browser storage before using Undo or Redo.');
        }
      }
      return true;
    }
  }, [authEmail, homeBoardId, editorDraftRecovery, setItemActionNotice, stateRef]);
  useLayoutEffect(() => {
    operationCoordinator.setHistoryDraftGuard(historyDraftGuard);
  }, [historyDraftGuard, operationCoordinator]);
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
    items,
    getNextPendingTransition,
    isPendingTransitionCurrent,
    consumeTransition,
    discardPendingTransitions,
    geometryVersion,
    gridSize,
    enabled: userSettings.preventOverlap === true,
    getItemDimensions,
    boardLoaded,
    loadedBoardKey,
    readOnly: isReadOnly,
    presentationActive,
    drawingMode,
    dragState,
    stateRef,
    setAllItems,
    operationCoordinator
  });

  function getBoardTemplatesBlockedByOverlay() {
    return Boolean(crossBoardDrag) || presentationActive || isSettingsOpen || sharedModalOpen || isSearchOpen || isTrashOpen || isNotificationsOpen || filePreviewOverlayOpen;
  }
  const boardTemplates = useBoardTemplates({
    actorKey: itemPresentationActorIdentity,
    boardKey: coordinatorBoardKey,
    stableBoardId,
    loadedBoardKey,
    boardLoaded,
    isHomeBoard,
    accessRole,
    boardTrashed,
    loadError,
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
  const selectAttachedThread = useCallback((target: any) => {
    const current: any = stateRef.current;
    if (!current?.boardLoaded || current.loadedBoardKey !== current.boardKey || !target?.threadId) return false;
    setAttachedThreadSelection({ ...target, boardKey: current.boardKey, actorIdentity: current.actorIdentity, scopeKey: boardIdentity });
    return true;
  }, [boardIdentity, stateRef]);
  const clearAttachedThreadSelection = useCallback(() => setAttachedThreadSelection(null), []);

  const baseCommentActions = useCommentCommands({
    operationCoordinator,
    boardKey: coordinatorBoardKey,
    actorId: authUserId,
    authorName: (() => accountName || 'Member')(),
    scopeKey: boardIdentity,
    canWrite: (() => !isReadOnly && boardLoaded && loadedBoardKey === coordinatorBoardKey && ['owner', 'editor'].includes(accessRole))(),
    liveStateRef: stateRef,
    selectAttachedThread,
    clearAttachedThreadSelection,
    attachedThreadSelection
  });
  const commentActions = useAttachedCommentTransfer({ stateRef, setAllItems, setIsDraggingOverUnsorted, setUnsortedItemDropPreview,
    commentActions: baseCommentActions, operationCoordinator, onNotice: setItemActionNotice });
  const commentToolbarDrop = useCommentToolbarDrop({ stateRef, setAllItems, commentActions });
  const deleteSelectedAttachedThread = useCallback(async () => {
    const current: any = stateRef.current;
    const target = current?.attachedThreadSelection;
    if (!current || !target || target.boardKey !== current.boardKey || target.actorIdentity !== current.actorIdentity
        || target.scopeKey !== boardIdentity || current.isReadOnly || !current.canWriteComments
        || !commentActions.isCurrent?.()) return false;
    const thread = findAttachedThread(current.allItems, target);
    if (!thread) return false;
    const messages = Array.isArray(thread.data?.messages) ? thread.data.messages : [];
    const canDelete = messages.length === 0
      ? thread.data?.creatorId === current.actorId
      : messages.every((message: any) => message?.authorId === current.actorId);
    if (!canDelete) {
      setItemActionNotice('You can delete an empty thread only if you created it. You can delete a thread with messages only if you wrote every message.');
      return false;
    }
    try {
      const accepted = await commentActions.deleteAttachedThread(target);
      if (accepted && stateRef.current?.attachedThreadSelection?.threadId === target.threadId) {
        setAttachedThreadSelection(null);
      }
      if (!accepted) setItemActionNotice('The comment thread could not be deleted. Retry after the board finishes saving.');
      return accepted === true;
    } catch (error: any) {
      setItemActionNotice(error?.message || 'The comment thread could not be deleted.');
      return false;
    }
  }, [boardIdentity, commentActions, setItemActionNotice, stateRef]);

  const bulkItemColorTarget = useBulkItemColorTarget({
    selectedIds: selectedItemIds,
    nestedSelection,
    items: allItems,
    setItems: setAllItems,
    scopeKey: coordinatorBoardKey,
    actorKey: itemPresentationActorIdentity,
    isReadOnly,
    boardReady: (() => boardLoaded && loadedBoardKey === coordinatorBoardKey)(),
    liveStateRef: stateRef
  });

  function getStylePasteScope() {
    const stylePasteAvailabilityState = {
      allItems,
      selectedItemIds,
      nestedSelection,
      actorIdentity: itemPresentationActorIdentity,
      ownerUserId: coordinatorBoard?.payload?.ownerUserId,
      boardKey: coordinatorBoardKey,
      stableBoardId,
      loadedBoardKey,
      boardLoaded,
      isReadOnly
    };
    return { stylePasteAvailabilityState };
  }

  const { stylePasteAvailabilityState } = getStylePasteScope();
  const copyCommands = useBoardCopyCommands({
    stateRef,
    promptState: {
      actorIdentity: itemPresentationActorIdentity, boardKey: coordinatorBoardKey, stableBoardId,
      loadedBoardKey, boardLoaded, isReadOnly, allItems
    },
    clipboardRef, uploadFilesRef, setAllItems, setSelectedItemIds, setNestedSelection, setIsUnsortedOpen, closeContextMenu,
    operationCoordinator, readOnly: isReadOnly, getItemDimensions, renderState: stylePasteAvailabilityState,
    syncDuplicateNotes: userSettings.syncDuplicateNotes
  });
  const trashClipboard = useTrashClipboard({
    scopeKey: canAccessTrash && canWriteLoadedBoard && !sharedBoardMode && accessRole === 'owner'
      && !drawingMode && !presentationActive ? trashIdentity : null,
    clipboardRevision: copyCommands.clipboardRevision,
    stateRef, coordinator: operationCoordinator, prepareNavigation: prepareEditorNavigationTicket,
    isNavigationCurrent: isEditorNavigationCurrent, setAllItems, setSelectedItemIds, setNestedSelection,
    getItemDimensions, onNotice: setItemActionNotice, onUnauthorized: handleUnauthorized
  });
  function getContextMenuPasteActions() {
    const canPasteContextMenu = contextMenu.visible
      ? (trashClipboard.canPaste && !contextMenu.itemId && !contextMenu.columnId)
        || copyCommands.canPasteItems(stylePasteAvailabilityState, contextMenu.unsorted ? SECTION_UNSORTED : undefined)
      : false;
    const canPasteStyles = contextMenu.visible
      ? copyCommands.canPasteStyles(stylePasteAvailabilityState)
      : false;
    return { canPasteContextMenu, canPasteStyles };
  }

  const { canPasteContextMenu, canPasteStyles } = getContextMenuPasteActions();

  const { selectedIdSet, selectedItems: inspectorSelectedItems, selectedBoard, selectedColorTargets, selectedLinkCaptionTargets, selectedItemLabelTargets } = useSelectionInspector({ allItems, selectedItemIds, nestedSelection, itemPresentationActions, boardIdentity, attachments: confirmedAttachments });
  useLayoutEffect(() => {
    itemPresentationActions.setActiveItemPresentation(null);
  }, [itemPresentationActorIdentity, boardIdentity, itemPresentationActions]);

  const selectedLinkColorTarget = (() => canEditLoadedBoard && selectedLinkCaptionTargets.length === 1
    ? selectedLinkCaptionTargets[0]
    : null)();
  const selectedLinkCaptionSelectionKey = colorTargetsKey(selectedLinkCaptionTargets);
  const labelCatalogCanWrite = canWriteLoadedBoard;
  const linkLabelCatalog = useLabelCatalog({
    actorId: authUserId,
    boardId: stableBoardId,
    boardKey: coordinatorBoardKey,
    boardLoaded: currentBoardLoaded,
    canWrite: labelCatalogCanWrite,
    catalogVersion: operationCoordinator.labelCatalogVersion,
    onUnauthorized: handleUnauthorized
  });
  const selectedItemLabelStates = useMemo(() => {
    if (!linkLabelCatalog.labels.length || !selectedItemLabelTargets.length) return {};
    const matchesSelection = inspectorSelectedItems.length > 1
      && inspectorSelectedItems.length === selectedItemLabelTargets.length
      && selectedItemLabelTargets.every((target, index) =>
        target.type === 'top-level' && target.itemId === inspectorSelectedItems[index]?.id);
    const dataList = (matchesSelection
      ? inspectorSelectedItems.map(item => item.data)
      : selectedItemLabelTargets.map(target => getLabelTargetData(allItems, target))).filter(Boolean);
    if (!dataList.length) return {};
    return Object.fromEntries(linkLabelCatalog.labels.map((label: any) => {
      const count = dataList.reduce((total: any, data: any) => total + (Array.isArray(data.labels) && data.labels.includes(label.id) ? 1 : 0), 0);
      return [label.id, count === dataList.length ? 'all' : count ? 'some' : 'none'];
    }));
  }, [allItems, inspectorSelectedItems, linkLabelCatalog.labels, selectedItemLabelTargets]);
  const selectedItemLabelSelectionKey = colorTargetsKey(selectedItemLabelTargets);
  const linkLabelScopeKey = (() => `${itemPresentationActorIdentity || ''}:${coordinatorBoardKey}:${stableBoardId}:${selectedItemLabelSelectionKey}`)();
  const [linkLabelPickerOpen, setLinkLabelPickerOpen] = useState(false);
  const linkLabelSuggestions = useLinkLabelSuggestions({
    actorId: authUserId,
    boardId: stableBoardId,
    boardKey: coordinatorBoardKey,
    breadcrumbs,
    allItems,
    labels: linkLabelCatalog.labels,
    operationCoordinator,
    shared: sharedBoardMode,
    scopeKey: linkLabelScopeKey,
    open: linkLabelPickerOpen,
    catalogError: linkLabelCatalog.error,
    catalogLoading: linkLabelCatalog.loading,
    refreshCatalog: linkLabelCatalog.refresh,
    onUnauthorized: handleUnauthorized
  });
  const selectedItemLabelsAvailable = Boolean((() => canWriteLoadedBoard && selectedItemLabelTargets.length > 0)());
  const linkCaptionScopeKey = (() => `${itemPresentationActorIdentity || ''}\u0000${coordinatorBoardKey}`)();
  const setLinkCaptionContext = linkCaptionEdit.setContext;
  useLayoutEffect(() => {
    setLinkCaptionContext(linkCaptionScopeKey, selectedLinkCaptionSelectionKey);
  }, [setLinkCaptionContext, linkCaptionScopeKey, selectedLinkCaptionSelectionKey]);
  const selectedColorTarget = (() => selectedColorTargets[0] || null)();
  const selectedColorSelectionKey = colorTargetsKey(selectedColorTargets);
  const colorPickerScopeKey = makeColorPickerScopeKey(itemPresentationActorIdentity, coordinatorBoardKey,
    currentBoardLoaded, isReadOnly, selectedColorSelectionKey);
  const editSidebarAppearance = useCallback(async ({
    type, field, selectionKey, getValue, scopeKey, validate, originalHex
  }: {
    type: 'color' | 'link';
    field: string;
    selectionKey: string;
    getValue: (original: any) => unknown;
    scopeKey?: string;
    validate?: (items: ToolItem[], target: any) => boolean;
    originalHex?: string;
  }) => {
    const appearance = cardSidebars[type].appearance?.[field];
    if (!appearance || isReadOnly) return;
    const getTargets = (current: any) => (type === 'color' ? getSelectedColorTargets : getSelectedLinkTargets)(
      current.allItems, current.selectedItemIds, current.nestedSelection);
    const isCurrent = (current: any) => isCurrentCardBoard(current, coordinatorBoardKey, itemPresentationActorIdentity)
      && colorTargetsKey(getTargets(current)) === selectionKey
      && (type !== 'link' || !scopeKey || (linkCaptionEdit.getCurrentContext().scopeKey === scopeKey
        && linkCaptionEdit.getCurrentContext().selectionKey === selectionKey));
    const matches = (card: ToolItem) => card.type === type;
    const initial = stateRef.current;
    if (!isCurrent(initial)) return;
    const targets = getTargets(initial);
    const first = targets[0];
    const original = placementData(initial.allItems, first, matches);
    if (!original || (validate && !targets.every(target => validate(initial.allItems, target)))) return;
    const initialValue = appearance.read(original);
    if (originalHex !== undefined && String(initialValue).toUpperCase() !== originalHex.toUpperCase()) return;
    const value = getValue(initialValue);
    if (field !== 'swatch' && field !== 'display' && await finishActiveEditor(boardIdentity) === false) return;
    const modifiedAt = Date.now();
    const accepted = setAllItems((previous: ToolItem[]) => {
      if (!isCurrent(stateRef.current)) return previous;
      if (targets.some(target => {
        const before = placementData(initial.allItems, target, matches);
        const live = placementData(previous, target, matches);
        return !before || !live || !Object.is(appearance.read(before), appearance.read(live));
      })
          || (validate && !targets.every(target => validate(previous, target)))) return previous;
      return updateCardPlacements(previous, targets, matches, data => {
        const next = appearance.write(data, value);
        return next === data ? data : { ...next, modifiedAt };
      });
    });
    if (accepted && isCurrent(stateRef.current)) return { first, original, value, targets };
  }, [boardIdentity, coordinatorBoardKey, finishActiveEditor, isReadOnly, itemPresentationActorIdentity, linkCaptionEdit, setAllItems, stateRef]);

  const handleSelectedLinkAccentChange = useCallback((value: unknown) => {
    if (!selectedLinkColorTarget) return;
    void editSidebarAppearance({ type: 'link', field: 'accent', selectionKey: selectedLinkCaptionSelectionKey, getValue: () => value });
  }, [editSidebarAppearance, selectedLinkCaptionSelectionKey, selectedLinkColorTarget]);
  const prepareLabelChange = useCallback(() => {
    const [target] = selectedItemLabelTargets;
    if (activeEditorMode === 'todo' && selectedItemLabelTargets.length === 1 && target) {
      const key = 'columnId' in target ? nestedItemPresentationKey(boardIdentity, target.columnId, target.itemId)
        : itemPresentationKey(boardIdentity, target.itemId);
      if (key === activeEditorActions.itemPresentationKey) {
        const view = getMountedEditorView(activeEditor);
        return Boolean(view?.dom.isConnected && !view.composing);
      }
    }
    return finishActiveEditor(boardIdentity);
  }, [activeEditor, activeEditorActions.itemPresentationKey, activeEditorMode, boardIdentity, finishActiveEditor, selectedItemLabelTargets]);
  const commitSelectedLinkLabel = useCallback(async (label: any, { addOnly = false }: any = {}) => {
    if (!selectedItemLabelsAvailable || !label?.id || label.readOnly === true) return false;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedBoardId = stableBoardId;
    const expectedActor = itemPresentationActorIdentity;
    const expectedSelectionKey = selectedItemLabelSelectionKey;
    const isCurrent = (current: any) => Boolean(current && current.boardKey === expectedBoardKey
      && current.loadedBoardKey === expectedBoardKey && current.stableBoardId === expectedBoardId
      && current.actorIdentity === expectedActor && current.boardLoaded && !current.isReadOnly
      && ['owner', 'editor'].includes(current.accessRole)
      && colorTargetsKey(getCurrentSelectedLabelTargets(current)) === expectedSelectionKey);
    const initial: any = stateRef.current;
    if (!isCurrent(initial)) return false;
    const targets = getCurrentSelectedLabelTargets(initial).map(target => ({
      ...target, expectedType: resolveCardPlacement(initial.allItems, target, isLabelableItemType)?.card.type
    }));
    const initialData = targets.map(target => getLabelTargetData(initial.allItems, target)).filter(Boolean);
    if (!initialData.length) return false;
    const removeFromAll = !addOnly && initialData.every((data: any) => Array.isArray(data.labels) && data.labels.includes(label.id));
    if (await prepareLabelChange() === false) return false;
    const live = stateRef.current;
    if (!isCurrent(live)) return false;
    const modifiedAt = Date.now();
    setAllItems((previous: any) => {
      const current = stateRef.current;
      if (!isCurrent(current)) return previous;
      if (colorTargetsKey(getCurrentSelectedLabelTargets({ ...current, allItems: previous })) !== expectedSelectionKey) return previous;
      return updateCardPlacements(previous, targets, isLabelableItemType, data => {
        const labels = Array.isArray(data.labels) ? data.labels : [];
        if (labels.includes(label.id) !== removeFromAll) return data;
        const nextLabels = removeFromAll ? labels.filter(id => id !== label.id) : [...labels, label.id];
        const nextData: ToolItem['data'] = { ...data, modifiedAt };
        if (nextLabels.length) nextData.labels = nextLabels;
        else delete nextData.labels;
        return nextData;
      });
    });
    return true;
  }, [coordinatorBoardKey, prepareLabelChange, itemPresentationActorIdentity, selectedItemLabelSelectionKey, selectedItemLabelsAvailable, setAllItems, stableBoardId, stateRef]);
  const handleToggleLinkLabel = useCallback((label: any) => commitSelectedLinkLabel(label), [commitSelectedLinkLabel]);
  const handleSubmitLinkLabel = useCallback(async (matchOrDraft: any, rawValue: any) => {
    if (!selectedItemLabelsAvailable) return false;
    if (matchOrDraft?.id) {
      if (matchOrDraft.readOnly === true) return false;
      return commitSelectedLinkLabel(matchOrDraft, { addOnly: true });
    }
    const initial = stateRef.current;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedBoardId = stableBoardId;
    const expectedActor = itemPresentationActorIdentity;
    const expectedSelectionKey = selectedItemLabelSelectionKey;
    const isCurrent = (current: any) => Boolean(current && current.boardKey === expectedBoardKey
      && current.loadedBoardKey === expectedBoardKey && current.stableBoardId === expectedBoardId
      && current.actorIdentity === expectedActor && current.boardLoaded && !current.isReadOnly
      && ['owner', 'editor'].includes(current.accessRole)
      && colorTargetsKey(getCurrentSelectedLabelTargets(current)) === expectedSelectionKey);
    if (!isCurrent(initial)) return false;
    if (await prepareLabelChange() === false) return false;
    if (!isCurrent(stateRef.current)) return false;
    void rawValue;
    const targets = getCurrentSelectedLabelTargets(stateRef.current)
      .map((target: any) => ({ itemId: target.itemId, ...(target.type === 'nested' ? { containerId: target.columnId } : {}) }));
    return operationCoordinator.createAndAssignLinkLabel(coordinatorBoardKey, matchOrDraft, targets, {
      isCurrent: () => isCurrent(stateRef.current)
    });
  }, [commitSelectedLinkLabel, coordinatorBoardKey, prepareLabelChange, itemPresentationActorIdentity, operationCoordinator, selectedItemLabelSelectionKey, selectedItemLabelsAvailable, stableBoardId, stateRef]);
  const runLabelRecordAction = useCallback(async (label: any, action: any) => {
    if (!label || label.readOnly === true || !selectedItemLabelsAvailable) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedBoardId = stableBoardId;
    const expectedActor = itemPresentationActorIdentity;
    const expectedSelectionKey = selectedItemLabelSelectionKey;
    const isCurrent = (current: any) => Boolean(current && current.boardKey === expectedBoardKey
      && current.loadedBoardKey === expectedBoardKey && current.stableBoardId === expectedBoardId
      && current.actorIdentity === expectedActor && current.boardLoaded && !current.isReadOnly
      && ['owner', 'editor'].includes(current.accessRole)
      && colorTargetsKey(getCurrentSelectedLabelTargets(current)) === expectedSelectionKey);
    if (!isCurrent(stateRef.current) || await prepareLabelChange() === false || !isCurrent(stateRef.current)) return false;
    return action();
  }, [coordinatorBoardKey, prepareLabelChange, itemPresentationActorIdentity, selectedItemLabelSelectionKey, selectedItemLabelsAvailable, stableBoardId, stateRef]);
  const handleRenameLinkLabel = useCallback((label: any, name: any) => runLabelRecordAction(label, () => linkLabelCatalog.rename(label.id, name)), [linkLabelCatalog, runLabelRecordAction]);
  const handleRecolorLinkLabel = useCallback((label: any, color: any) => runLabelRecordAction(label, () => linkLabelCatalog.recolor(label.id, color)), [linkLabelCatalog, runLabelRecordAction]);
  const handleDeleteLinkLabel = useCallback((label: any) => runLabelRecordAction(label, () => linkLabelCatalog.remove(label.id)), [linkLabelCatalog, runLabelRecordAction]);
  const renameCatalogLabel = linkLabelCatalog.rename;
  const handleInlineRenameLinkLabel = useCallback(async (label: any, name: any) => {
    if (!label || label.readOnly === true || !labelCatalogCanWrite) return false;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedBoardId = stableBoardId;
    const expectedActor = itemPresentationActorIdentity;
    const isCurrent = (current: any) => Boolean(current && current.boardKey === expectedBoardKey
      && current.loadedBoardKey === expectedBoardKey && current.stableBoardId === expectedBoardId
      && current.actorIdentity === expectedActor && current.boardLoaded && !current.isReadOnly
      && ['owner', 'editor'].includes(current.accessRole));
    if (!isCurrent(stateRef.current) || await finishActiveEditor(boardIdentity) === false || !isCurrent(stateRef.current)) return false;
    await renameCatalogLabel(label.id, name);
    return true;
  }, [boardIdentity, coordinatorBoardKey, finishActiveEditor, itemPresentationActorIdentity, labelCatalogCanWrite, renameCatalogLabel, stableBoardId, stateRef]);
  const selectedItemPresentationKey = (() => {
    function getNestedPresentationKey() {
      if (!nestedSelection || getNestedCardIds(nestedSelection).length !== 1) return null;
      const { columnId, cardId } = nestedSelection;
      const placement = resolveCardPlacement(allItems, { columnId, itemId: cardId });
      if (placement && cardPresentations[placement.card.type]?.selection === 'any') {
        return nestedItemPresentationKey(boardIdentity, columnId, cardId);
      }
      return null;
    }

    function getActivePresentationKey() {
      const activeKey = itemPresentationActions.getActiveItemPresentationKey();
      if (itemPresentationKeyMatchesScope(activeKey, boardIdentity) && itemPresentationActions.getItemPresentation(activeKey)) return activeKey;
      const editorKey = activeEditorActions?.itemPresentationKey;
      if (itemPresentationKeyMatchesScope(editorKey, boardIdentity) && itemPresentationActions.getItemPresentation(editorKey)) return editorKey;
    }

    if (!boardLoaded || loadedBoardKey !== coordinatorBoardKey) return null;
    const colorTargetKey = getColorTargetPresentationKey(boardIdentity, selectedColorTarget)
      ?? getColorTargetPresentationKey(boardIdentity, selectedLinkColorTarget);
    if (colorTargetKey) return colorTargetKey;
    if (nestedSelection) return nestedMultiSelection ? null : getNestedPresentationKey();
    const activePresentationKey = getActivePresentationKey();
    if (activePresentationKey) return activePresentationKey;
    if (selectedItemIds.length > 0) {
      if (selectedItemIds.length !== 1) return null;
      const selected: any = allItems.find((item: any) => item.id === selectedItemIds[0]);
      return cardPresentations[selected?.type]?.selection ? itemPresentationKey(boardIdentity, selected.id) : null;
    }
    return null;
  })();
  const selectedItemPresentation = (() => selectedItemPresentationKey
    ? itemPresentationActions.getItemPresentation(selectedItemPresentationKey)
      || (selectedColorTarget ? {
        key: selectedItemPresentationKey,
        type: 'color',
        itemId: selectedColorTarget.itemId,
        ...(selectedColorTarget.type === 'nested' ? { containerId: selectedColorTarget.columnId } : {})
      } : selectedLinkColorTarget ? {
        key: selectedItemPresentationKey,
        type: 'link',
        itemId: selectedLinkColorTarget.itemId,
        ...(selectedLinkColorTarget.type === 'nested' ? { containerId: selectedLinkColorTarget.columnId } : {})
      } : null)
    : null)();
  const selectedPresentationDefinition = cardPresentations[selectedItemPresentation?.type];
  const selectedItemPresentationData = selectedItemPresentation && placementData(allItems, {
    itemId: selectedItemPresentation.itemId, columnId: selectedItemPresentation.containerId
  }, card => card.type === selectedItemPresentation.type);
  const selectedItemSupportsGit = (() => supportsGitAttachments(selectedItemPresentation?.type) && Boolean(selectedItemPresentationData))();
  const githubCanEdit = (() => !isReadOnly && boardLoaded && loadedBoardKey === coordinatorBoardKey
    && (accessRole === 'owner' || accessRole === 'editor'))();
  const selectedItemDraftText = () => {
    const data = selectedItemPresentationData;
    const body = selectedItemPresentation?.type === 'todo'
      ? (Array.isArray(data?.tasks) ? data.tasks.map(getTodoTaskText).filter(Boolean).join('\n') : '')
      : getNoteText(data);
    const title = typeof data?.title === 'string' ? data.title.trim() : '';
    return { title: (title || body.trim().split(/\r?\n/, 1)[0]).slice(0, 256), body: body.trim().slice(0, 2048) };
  };
  const selectedColorDisplay = selectedItemPresentation?.type === 'color'
    ? cardSidebars.color.appearance?.display.read(selectedItemPresentationData || {})
    : userSettings.preferredColorDisplay;
  const selectedColorCaptionVisible = selectedItemPresentation?.type === 'color'
    ? cardSidebars.color.captionVisible?.(selectedItemPresentationData) ?? true : true;

  function getSelectedLinkPresentation() {
    const firstSelectedLinkCaptionData = getLinkTargetData(allItems, selectedLinkCaptionTargets[0]);
    const selectedLinkCaptionVisible = isLinkCaptionVisible(firstSelectedLinkCaptionData);
    const selectedLinkCaptionAvailable = selectedLinkCaptionTargets.length > 0
      && selectedLinkCaptionTargets.every((target: any) => {
        const data = getLinkTargetData(allItems, target);
        return isLinkCaptionAvailable(data, getLinkTargetWidthGU(allItems, target, data, interfaceScale));
      });
    const selectedLinkDisplayInfoTargets = selectedLinkCaptionTargets.filter((target: any) => canToggleRichLinkInfo(allItems, target, interfaceScale));
    const selectedLinkDisplayInfoAvailable = selectedLinkCaptionTargets.length > 0
      && selectedLinkDisplayInfoTargets.length === selectedLinkCaptionTargets.length;
    const selectedLinkMediaOnlyPreferred = isLinkMediaOnlyPreferred(firstSelectedLinkCaptionData);
    const selectedLinkPreviewAvailable = selectedLinkCaptionTargets.length === 1
      && canToggleLinkPreview(firstSelectedLinkCaptionData)
      && isLinkDetailsVisible(firstSelectedLinkCaptionData, getLinkTargetWidthGU(allItems, selectedLinkCaptionTargets[0], firstSelectedLinkCaptionData, interfaceScale));
    const selectedLinkPreviewActive = firstSelectedLinkCaptionData?.showMedia !== false;
    const selectedLinkRenameAvailable = selectedLinkCaptionTargets.length === 1
      && Boolean(firstSelectedLinkCaptionData?.url)
      && isLinkDetailsVisible(firstSelectedLinkCaptionData, getLinkTargetWidthGU(allItems, selectedLinkCaptionTargets[0], firstSelectedLinkCaptionData, interfaceScale))
      && editingItemId !== selectedLinkCaptionTargets[0]?.itemId;
    return { selectedLinkCaptionVisible, selectedLinkCaptionAvailable, selectedLinkDisplayInfoTargets, selectedLinkDisplayInfoAvailable, selectedLinkMediaOnlyPreferred, selectedLinkPreviewAvailable, selectedLinkPreviewActive, selectedLinkRenameAvailable };
  }

  const { selectedLinkCaptionVisible, selectedLinkCaptionAvailable, selectedLinkDisplayInfoAvailable, selectedLinkMediaOnlyPreferred, selectedLinkPreviewAvailable, selectedLinkPreviewActive, selectedLinkRenameAvailable } = getSelectedLinkPresentation();
  const selectedCommentTargets = useMemo(
    () => getSelectedCommentTargets(allItems, selectedItemIds, nestedSelection),
    [allItems, selectedItemIds, nestedSelection]
  );
  const selectedCommentSelectionKey = colorTargetsKey(selectedCommentTargets);
  function getSelectedCommentAvailable() {
    return selectedCommentTargets.length === 1
      && canEditLoadedBoard && commentActions.canWrite === true;
  }
  const selectedCommentAvailable = getSelectedCommentAvailable();
  const commentActionInFlightRef = useRef(false);
  const handleCommentSelectedItem = useCallback(async () => {
    if (!selectedCommentAvailable || selectedCommentTargets.length !== 1 || isReadOnly || commentActionInFlightRef.current) return;
    commentActionInFlightRef.current = true;
    try {
      const target: any = selectedCommentTargets[0];
      const expectedBoardKey = coordinatorBoardKey;
      const expectedActor = itemPresentationActorIdentity;
      const expectedSelectionKey = selectedCommentSelectionKey;
      const initial: any = stateRef.current;
      const eligible = (state: any) => Boolean(state && state.boardKey === expectedBoardKey
        && state.loadedBoardKey === expectedBoardKey && state.actorIdentity === expectedActor
        && state.boardLoaded && !state.isReadOnly && state.canWriteComments === true
        && colorTargetsKey(getSelectedCommentTargets(state.allItems, state.selectedItemIds, state.nestedSelection)) === expectedSelectionKey);
      if (!eligible(initial) || !getCommentTargetData(initial.allItems, target)) return;
      if (await finishActiveEditor(boardIdentity) === false) return;
      const live: any = stateRef.current;
      if (!eligible(live)) return;
      const liveData = getCommentTargetData(live.allItems, target);
      if (!liveData) return;
      const isCardThread = (entry: any) => entry?.type === 'comment' && !entry.taskId;
      const firstThread = Array.isArray(liveData.attachedComments)
        ? liveData.attachedComments.find((thread: any) => isCardThread(thread) && typeof thread.id === 'string')
        : null;
      const thread = firstThread || {
        id: createId(),
        type: 'comment',
        data: { ...createCommentContent(), ...getDefaultItemDimensions('comment'), creatorId: commentActions.actorId }
      };
      if (!firstThread) {
        const created = setAllItems((previous: any) => {
          const current = stateRef.current;
          if (!eligible(current)) return previous;
          let updated = false;
          const next = previous.map((item: any) => {
            if (target.type === 'top-level' && isSelectedCommentHost(item) && item.id === target.itemId) {
              const attachedComments = Array.isArray(item.data?.attachedComments) ? item.data.attachedComments : [];
              if (attachedComments.some(isCardThread)) return item;
              updated = true;
              return { ...item, data: { ...item.data, attachedComments: [...attachedComments, thread] } };
            }
            if (target.type !== 'nested' || item.type !== 'column' || item.id !== target.columnId) return item;
            let changed = false;
            const cards = (Array.isArray(item.data?.cards) ? item.data.cards : []).map((card: any) => {
              if (card?.id !== target.itemId || !isSelectedCommentHost(card)) return card;
              const attachedComments = Array.isArray(card.data?.attachedComments) ? card.data.attachedComments : [];
              if (attachedComments.some(isCardThread)) return card;
              changed = true;
              updated = true;
              return { ...card, data: { ...card.data, attachedComments: [...attachedComments, thread] } };
            });
            return changed ? { ...item, data: { ...item.data, cards } } : item;
          });
          return updated ? next : previous;
        });
        if (created === false) return;
      }
      commentActions.requestAttachedThread?.({
        rootItemId: target.type === 'nested' ? target.columnId : target.itemId,
        ...(target.type === 'nested' ? { cardId: target.itemId } : {}),
        hostItemId: target.itemId,
        threadId: thread.id
      });
    } finally {
      commentActionInFlightRef.current = false;
    }
  }, [boardIdentity, commentActions, coordinatorBoardKey, finishActiveEditor, isReadOnly, itemPresentationActorIdentity, selectedCommentSelectionKey, selectedCommentTargets, selectedCommentAvailable, setAllItems, stateRef]);
  const handleRenameSelectedLink = useCallback(async () => {
    if (!selectedLinkRenameAvailable || selectedLinkCaptionTargets.length !== 1 || isReadOnly) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const expectedScopeKey = linkCaptionScopeKey;
    const expectedSelectionKey = selectedLinkCaptionSelectionKey;
    const target = selectedLinkCaptionTargets[0];
    if (linkCaptionEdit.isTitleEditing(expectedScopeKey, expectedSelectionKey)) return;
    const initial: any = stateRef.current;
    const initialData = getLinkTargetData(initial?.allItems || [], target);
    const targetIsEligible = (items: any, data: any) => Boolean(data?.url)
      && isLinkDetailsVisible(data, getLinkTargetWidthGU(items, target, data, interfaceScale));
    if (!initial || initial.boardKey !== expectedBoardKey || initial.loadedBoardKey !== expectedBoardKey
        || initial.actorIdentity !== expectedActor || initial.isReadOnly || !initial.boardLoaded
        || initial.editingItemId === target.itemId
        || colorTargetsKey(getSelectedLinkTargets(initial.allItems, initial.selectedItemIds, initial.nestedSelection)) !== expectedSelectionKey
        || !targetIsEligible(initial.allItems, initialData)) return;
    const finished = await finishActiveEditor(boardIdentity);
    if (finished === false) return;
    const live: any = stateRef.current;
    if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded
        || live.editingItemId === target.itemId
        || colorTargetsKey(getSelectedLinkTargets(live.allItems, live.selectedItemIds, live.nestedSelection)) !== expectedSelectionKey
        || linkCaptionEdit.getCurrentContext().scopeKey !== expectedScopeKey
        || linkCaptionEdit.getCurrentContext().selectionKey !== expectedSelectionKey
        || !targetIsEligible(live.allItems, getLinkTargetData(live.allItems, target))
        || linkCaptionEdit.isTitleEditing(expectedScopeKey, expectedSelectionKey)) return;
    const presentationKey = target.type === 'nested'
      ? nestedItemPresentationKey(boardIdentity, target.columnId, target.itemId)
      : itemPresentationKey(boardIdentity, target.itemId);
    linkCaptionEdit.requestEdit({ scopeKey: expectedScopeKey, selectionKey: expectedSelectionKey, presentationKey, action: 'title-edit' });
  }, [boardIdentity, coordinatorBoardKey, finishActiveEditor, interfaceScale, isReadOnly, itemPresentationActorIdentity, linkCaptionEdit, linkCaptionScopeKey, selectedLinkCaptionSelectionKey, selectedLinkCaptionTargets, selectedLinkRenameAvailable, stateRef]);
  useEffect(() => {
    const openSearch = (event: any) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey
          || !canNavigateCanvasBase || isSearchOpen || dragState.current
          || !(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key !== 'f') return;
      const isBoardTextEditor = (target: any) => {
        if (!(target instanceof Element)) return false;
        const editor = target.closest('[contenteditable="true"], [contenteditable="plaintext-only"]');
        return Boolean(editor && (boardRef.current?.contains(editor) || editor.closest('#unsorted-dropzone')));
      };
      const editingBoardText = isBoardTextEditor(event.target) || isBoardTextEditor(document.activeElement);
      if (key === 'f' && !editingBoardText && (isCanvasNavigationEditorOrOverlayTarget(document.activeElement)
          || isCanvasNavigationEditorOrOverlayTarget(event.target))) return;
      event.preventDefault();
      setSearchLaunch(null);
      if (key === 'f' && editingBoardText && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setIsSearchOpen(true);
    };
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, [boardRef, canNavigateCanvasBase, isSearchOpen]);

  useEffect(() => {
    const handleCanvasKeys = (event: any) => {
      if (event.defaultPrevented || event.altKey || !canNavigateCanvas || dragState.current
          || isCanvasNavigationEditorOrOverlayTarget(document.activeElement)
          || isCanvasNavigationEditorOrOverlayTarget(event.target)) return;

      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && ['+', '=', '-', '_'].includes(key)) {
        event.preventDefault();
        zoomByStep(key === '+' || key === '=' ? 1 : -1, items, gridSize);
        return;
      }
      if (!event.ctrlKey && !event.metaKey && !event.shiftKey && key === 'z') {
        event.preventDefault();
        toggleFitContent(items, gridSize);
      }
    };
    window.addEventListener('keydown', handleCanvasKeys);
    return () => window.removeEventListener('keydown', handleCanvasKeys);
  }, [canNavigateCanvas, gridSize, items, toggleFitContent, zoomByStep]);

  const cachedWheelMinimum = useMemo(() => viewportSize.width > 0 && viewportSize.height > 0
    ? { scale: manualZoomMinScale, ...viewportSize } : undefined, [manualZoomMinScale, viewportSize]);
  const handleBoardWheel = useCallback((event: any) => {
    if (!canNavigateCanvas || dragState.current || isCanvasNavigationTargetExcluded(event.target)) return;
    handleWheel(event, items, gridSize, cachedWheelMinimum);
  }, [cachedWheelMinimum, canNavigateCanvas, gridSize, handleWheel, items]);

  // Removes selected items from both board sections and any dangling arrows.
  const deleteItems = useCallback((ids: any) => {
    if (isReadOnly || !boardLoaded || !Array.isArray(ids) || ids.length === 0) return;
    const current: any = stateRef.current;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
      || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded) return;
    const targetIds = new Set<any>(ids);
    setAllItems((prev: any) => {
      const live: any = stateRef.current;
      if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded) return prev;
      return removeItems(prev, targetIds);
    });
    setSelectedItemIds((selected: any) => selected.filter((id: any) => !targetIds.has(id)));
    setEditingItemId((editing: any) => targetIds.has(editing) ? null : editing);
    setNestedSelection((selection: any) => selection && targetIds.has(selection.columnId) ? null : selection);
    closeContextMenu();
  }, [boardLoaded, closeContextMenu, coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, setAllItems]);
  const deleteItem = useCallback((id: any) => {
    if (isReadOnly) return;
    deleteItems([id]);
  }, [deleteItems, isReadOnly]);

  const updateAllItemsForCurrentScope = useCallback((updater: any) => {
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const current: any = stateRef.current;
    if (isReadOnly || !boardLoaded || !current || current.boardKey !== expectedBoardKey
      || current.loadedBoardKey !== expectedBoardKey || current.actorIdentity !== expectedActor
      || current.isReadOnly || !current.boardLoaded) return false;
    return setAllItems((prev: any) => {
      const live: any = stateRef.current;
      if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded) return prev;
      return updater(prev);
    });
  }, [boardLoaded, coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, setAllItems]);

  const { deleteNestedCard, toggleNestedCardLock } = useNestedCardActions({
    updateAllItemsForCurrentScope, stateRef, isReadOnly, setNestedSelection, setSelectedItemIds,
    setEditingItemId, onNotice: setItemActionNotice
  });

  const showCardContextMenu = useCallback((e: any, column: any, card: any, onRenameNested: any) => {
    if (isReadOnly && !opensInReadOnlyBoard(card?.type)) return;
    e.preventDefault();
    e.stopPropagation();
    clearAttachedThreadSelection();
    const selection = stateRef.current?.nestedSelection;
    const targets = getSelectionTargets(selection);
    const nestedGroup = targets.length > 1 && targets.some(target => target.columnId === column.id && target.cardId === card.id) ? selection : null;
    if (!nestedGroup) setColumnCardSelection(makeNestedSelection(column.id, [card.id]));
    setContextMenu({
      visible: true,
      x: e.clientX,
      y: e.clientY,
      fromPoint: true,
      pointerOpened: e.button === 2,
      itemId: card.id,
      columnId: column.id,
      nestedGroup,
      onRenameNested: isReadOnly || nestedGroup ? undefined : () => {
        closeContextMenu();
        onRenameNested?.();
      }
    });
  }, [clearAttachedThreadSelection, closeContextMenu, isReadOnly, setColumnCardSelection]);

  const [unsortedReveal, setUnsortedReveal] = useState<{
    boardKey: string; actor: string; id: string; columnId?: string;
  } | null>(null);
  const revealUnsortedDrop = useCallback((id: string, columnId?: string) => {
    if (itemPresentationActorIdentity) {
      setUnsortedReveal({ boardKey: coordinatorBoardKey, actor: itemPresentationActorIdentity, id, columnId });
    }
  }, [coordinatorBoardKey, itemPresentationActorIdentity]);

  // Moves eligible items into Unsorted and removes dangling canvas arrows.
  const moveItemsToUnsorted = useCallback((ids: string[], beforeId: any = undefined, preserveGroup = false, reveal = false) => {
    if (isReadOnly || !boardLoaded) return;
    const idSet = new Set<any>(ids);
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const current: any = stateRef.current;
    if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
      || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded) return;
    const moved = current.allItems.filter((i: any) => idSet.has(i.id)
      && (itemSection(i) === SECTION_UNSORTED || hasItemCapability(i, 'unsorted'))
      && !i.data?.locked && [SECTION_CANVAS, SECTION_UNSORTED].includes(itemSection(i)));
    if (!preserveGroup && moved.length === 0) return;
    const movedIds = preserveGroup ? idSet : new Set<any>(moved.map((i: any) => i.id));
    const updated = setAllItems((prev: any[]) => {
      const live: any = stateRef.current;
      if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded) return prev;
      const liveMoved = prev.filter((item: any) => movedIds.has(item.id)
        && (itemSection(item) === SECTION_UNSORTED || hasItemCapability(item, 'unsorted'))
        && !item.data?.locked && [SECTION_CANVAS, SECTION_UNSORTED].includes(itemSection(item)));
      if (liveMoved.length !== movedIds.size) return prev;
      if (beforeId === undefined) {
        if (liveMoved.every((item: any) => itemSection(item) === SECTION_UNSORTED)) return prev;
        return keepSectionRenderableArrows(prev.map((item: any) => movedIds.has(item.id)
          ? itemSection(item) === SECTION_UNSORTED ? item : { ...item, section: SECTION_UNSORTED }
          : item));
      }
      if (!preserveGroup) return insertUnsortedItems(prev, liveMoved, movedIds, beforeId);
      const byId = new Map(liveMoved.map(item => [item.id, item]));
      return insertUnsortedItems(prev, ids.map(id => byId.get(id)), movedIds, beforeId);
    });
    if (!preserveGroup || updated) setSelectedItemIds(preserveGroup ? ids : []);
    const revealedId = preserveGroup ? ids[0] : moved[0]?.id;
    if (updated && reveal && revealedId) revealUnsortedDrop(revealedId);
    return updated;
  }, [boardLoaded, coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, revealUnsortedDrop, setAllItems]);

  const updateItemData = useCallback((id: any, newData: any) => {
    if (isReadOnly) return false;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    return setAllItems((prev: any) => {
      const current: any = stateRef.current;
      if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
        || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded) return prev;
      return updateItemDataInList(prev, id, newData, {
        locale: current.locale,
        createdAt: current.createdAt,
        defaultColorPalette: current.defaultColorPalette,
        items: prev
      });
    });
  }, [coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, setAllItems]);
  const updateSelectedItemGitAttachments = (update: (current: GitAttachment[]) => GitAttachment[]) => {
    const target = selectedItemPresentation;
    const current: any = stateRef.current;
    if (!target || !selectedItemSupportsGit || !githubCanEdit || !current?.canWriteBoardItems
      || current.boardKey !== coordinatorBoardKey || current.loadedBoardKey !== coordinatorBoardKey
      || current.actorIdentity !== itemPresentationActorIdentity) return false;
    const placement = { itemId: target.itemId, columnId: target.containerId };
    const matches = (item: ToolItem) => item.type === target.type && supportsGitAttachments(item);
    const resolved = resolveCardPlacement(current.allItems, placement, matches);
    if (!resolved || resolved.card.data?.locked || resolved.parent?.data?.locked) return false;
    return setAllItems((previous: ToolItem[]) => {
      const live = stateRef.current;
      if (!live?.canWriteBoardItems || !isCurrentCardBoard(live, coordinatorBoardKey, itemPresentationActorIdentity)) return previous;
      return updateCardPlacements(previous, [placement], matches, (data, _card, parent) => {
        const previousAttachments = isValidGitAttachments(data.gitAttachments) ? data.gitAttachments : [];
        const next = update(previousAttachments);
        if (next === previousAttachments) return data;
        return { ...data, gitAttachments: next, ...(parent ? { modifiedAt: Date.now() } : {}) };
      });
    });
  };
  const selectedLines = useMemo(() => inspectorSelectedItems.every(isArrowItem)
    ? inspectorSelectedItems : [], [inspectorSelectedItems]);
  const handleLineChange = useCallback((patch: any) => {
    const ids = new Set(selectedLines.map((item: any) => item.id));
    const expectedKey = coordinatorBoardKey, expectedActor = itemPresentationActorIdentity;
    if (!ids.size || isReadOnly) return;
    setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.isReadOnly || !current.boardLoaded || current.boardKey !== expectedKey
          || current.loadedBoardKey !== expectedKey || current.actorIdentity !== expectedActor || current.nestedSelection
          || current.selectedItemIds.length !== selectedLines.length) return previous;
      const currentIds = new Set(current.selectedItemIds);
      for (const id of ids) if (!currentIds.has(id)) return previous;
      return previous.map((item: any) => ids.has(item.id) && isArrowItem(item)
        ? { ...item, data: { ...item.data, ...patch, modifiedAt: Date.now() } } : item);
    });
  }, [coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, selectedLines, setAllItems, stateRef]);
  const handleLineLabel = useCallback(() => {
    if (selectedLines.length !== 1 || isReadOnly) return;
    const line: any = selectedLines[0];
    if (getLineStyle(line.data).labelVisible || editingItemId === line.id) {
      handleLineChange({ lineLabelEnabled: false });
      setEditingItemId(null);
    } else setEditingItemId(line.id);
  }, [editingItemId, handleLineChange, isReadOnly, selectedLines]);

  const handleColorDisplayChange = useCallback((display: string) => {
    if (!selectedColorTargets.length || !['HEX', 'RGB', 'HSL', 'Off'].includes(display) || isReadOnly
        || !isCurrentCardBoard(stateRef.current, coordinatorBoardKey, itemPresentationActorIdentity)) return;
    setPreferredColorDisplay(display);
    void editSidebarAppearance({ type: 'color', field: 'display', selectionKey: selectedColorSelectionKey, getValue: () => display });
  }, [coordinatorBoardKey, editSidebarAppearance, isReadOnly, itemPresentationActorIdentity, selectedColorSelectionKey, selectedColorTargets, setPreferredColorDisplay, stateRef]);

  const handleSelectedColorPickerCommit = useCallback((hex: string, scopeKey: string, selectionKey: string, originalHex?: string) => {
    if (scopeKey !== colorPickerScopeKey || selectionKey !== selectedColorSelectionKey) return;
    void editSidebarAppearance({ type: 'color', field: 'swatch', selectionKey, getValue: () => hex, originalHex });
  }, [colorPickerScopeKey, editSidebarAppearance, selectedColorSelectionKey]);

  const handleToggleColorCaption = useCallback(async () => {
    const edit = await editSidebarAppearance({
      type: 'color', field: 'caption', selectionKey: selectedColorSelectionKey, getValue: visible => !visible
    });
    if (!edit) return;
    if (edit.value && edit.targets.length === 1 && !getColorSwatchCaptionText(edit.original)) {
      setEditingItemId(edit.first.itemId);
    } else if (!edit.value) {
      const ids = new Set(edit.targets.map(target => target.itemId));
      setEditingItemId((editing: string) => ids.has(editing) ? null : editing);
    }
  }, [editSidebarAppearance, selectedColorSelectionKey, setEditingItemId]);

  const handleToggleLinkCaption = useCallback(async () => {
    if (!selectedLinkCaptionAvailable) return;
    const edit = await editSidebarAppearance({
      type: 'link', field: 'caption', scopeKey: linkCaptionScopeKey,
      selectionKey: selectedLinkCaptionSelectionKey, getValue: visible => !visible
    });
    if (!edit || (edit.value && (edit.targets.length !== 1 || getLinkCaptionText(edit.original)))) return;
    linkCaptionEdit.requestEdit({
      scopeKey: linkCaptionScopeKey, selectionKey: selectedLinkCaptionSelectionKey,
      presentationKey: getColorTargetPresentationKey(boardIdentity, edit.first),
      action: edit.value ? 'edit' : 'finish'
    });
  }, [boardIdentity, editSidebarAppearance, linkCaptionEdit, linkCaptionScopeKey, selectedLinkCaptionAvailable, selectedLinkCaptionSelectionKey]);

  const handleToggleLinkDisplayInfo = useCallback(() => {
    if (!selectedLinkDisplayInfoAvailable) return;
    void editSidebarAppearance({
      type: 'link', field: 'info', scopeKey: linkCaptionScopeKey,
      selectionKey: selectedLinkCaptionSelectionKey, getValue: mediaOnly => !mediaOnly,
      validate: (items, target) => canToggleRichLinkInfo(items, target, interfaceScale)
    });
  }, [editSidebarAppearance, interfaceScale, linkCaptionScopeKey, selectedLinkCaptionSelectionKey, selectedLinkDisplayInfoAvailable]);

  const handleToggleLinkPreview = useCallback(() => {
    if (!selectedLinkPreviewAvailable) return;
    void editSidebarAppearance({
      type: 'link', field: 'preview', scopeKey: linkCaptionScopeKey,
      selectionKey: selectedLinkCaptionSelectionKey, getValue: showMedia => showMedia === false,
      validate: (items, target) => canToggleLinkPreview(getLinkTargetData(items, target))
    });
  }, [editSidebarAppearance, linkCaptionScopeKey, selectedLinkCaptionSelectionKey, selectedLinkPreviewAvailable]);
  const updateAnyItemData = updateItemData;
  const updateDocumentData = useCallback((id: any, dataPatch: any) => {
    if (isReadOnly || !boardLoaded || typeof id !== 'string' || !id) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    setAllItems((prev: any) => {
      const current: any = stateRef.current;
      if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
          || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded) return prev;
      const itemInState = findWorkspaceItem(prev, id);
      const coordinatorItems = operationCoordinator.getBoard(expectedBoardKey)?.items;
      const itemInCoordinator = findWorkspaceItem(coordinatorItems, id);
      if (itemInState?.type !== 'document' || (coordinatorItems && itemInCoordinator?.type !== 'document')) return prev;
      let changed = false;
      const next = prev.map((item: any) => {
        if (item.id === id) {
          changed = true;
          return { ...item, data: { ...item.data, ...dataPatch, modifiedAt: Date.now() } };
        }
        if (item.type !== 'column' || !Array.isArray(item.data?.cards)) return item;
        const cards = item.data.cards.map((card: any) => {
          if (card.id !== id) return card;
          changed = true;
          return { ...card, data: { ...card.data, ...dataPatch, modifiedAt: Date.now() } };
        });
        return cards.some((card: any, index: any) => card !== item.data.cards[index])
          ? { ...item, data: { ...item.data, cards } }
          : item;
      });
      return changed ? next : prev;
    });
  }, [boardLoaded, coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, operationCoordinator, setAllItems, stateRef]);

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
  const exportAttachmentIds = useMemo(() => collectFileAttachmentIds([...items, ...unsortedItems]), [items, unsortedItems]);
  const exportAttachmentBytes = useMemo(() => {
    let total = 0;
    for (const id of exportAttachmentIds) {
      const size = boardAttachments[id]?.size;
      if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) return undefined;
      total += size;
    }
    return total;
  }, [boardAttachments, exportAttachmentIds]);
  const filePreviewNavigation = useFilePreviewNavigation({
    authState,
    currentBoardId,
    setCurrentBoardId,
    sharedBoardMode,
    setSharedBoardMode,
    boardLoaded,
    loadError,
    loadErrorBoardId,
    loadedBoardKey,
    stableBoardId,
    allItems,
    boardAttachments,
    getItemDimensions,
    geometryVersion,
    operationCoordinator,
    stateRef,
    refreshBoard,
    homeBoardId,
    boardTitle: (() => getBoardTitle(breadcrumbs[breadcrumbs.length - 1]?.title))(),
    setBoardDataEnabled,
    setFileRouteActorKey,
    setOverlayOpen: setFilePreviewOverlayOpen,
    prepareNavigation: prepareEditorNavigationTicket,
    isNavigationCurrent: isEditorNavigationCurrent,
    onHistoryCommit: recordCommittedLocation,
    onNavigationComplete: clearNavigationMessage
  });
  const dismissFilePreviewForNavigation = filePreviewNavigation.dismissForNavigation;
  const filePreviewRequest = filePreviewNavigation.request;
  const filePreviewReturnPath = (() => filePreviewRequest?.returnPath)();
  const filePreviewPhase = (() => filePreviewRequest?.phase)();
  const showUnsortedPanel = (() => isUnsortedOpen || (filePreviewPhase === 'open' && filePreviewNavigation.section === SECTION_UNSORTED))();
  useEffect(() => { filePreviewNavigationRef.current = filePreviewNavigation; }, [filePreviewNavigation]);
  useEffect(() => {
    if (!filePreviewNavigation.isOpen || filePreviewPhase !== 'open') return;
    if (filePreviewNavigation.containerId) columnDisplay.revealColumn(filePreviewNavigation.containerId);
  }, [columnDisplay, filePreviewNavigation.containerId, filePreviewNavigation.isOpen, filePreviewPhase]);
  const boardAttachmentPath = attachmentBasePath(boardNamespace, stableBoardId);
  const boardImages = useMemo(() => items
    .filter((item: any) => item.type === 'file' && item.data?.attachmentId && item.data?.imageAspectRatio > 0)
    .map((item: any) => ({
      id: item.id,
      name: item.data.title || 'Image',
      url: attachmentDownloadUrl(boardAttachmentPath, item.data.attachmentId)
    })), [boardAttachmentPath, items]);
  const { downloadFile, copyFileLink } = useWorkspaceFileFlows({ boardAttachmentPath, boardAttachments, closeContextMenu, setItemActionNotice });
  const copyLinkAddress = useCallback(async (item: any) => {
    const sourceUrl = item?.data?.url;
    const current: any = stateRef.current;
    if (item?.type !== 'link' || !item.id || !current?.boardLoaded
        || current.loadedBoardKey !== current.boardKey || current.actorIdentity !== itemPresentationActorIdentity) return;
    const liveItem = findWorkspaceItem(current.allItems, item.id);
    if (!liveItem || liveItem.data?.url !== sourceUrl || !isCopyableLinkAddress(sourceUrl)) {
      closeContextMenu();
      setItemActionNotice('This Link changed or is no longer available.');
      return;
    }
    const boardKey = current.boardKey;
    const actor = current.actorIdentity;
    closeContextMenu();
    try {
      await navigator.clipboard.writeText(sourceUrl);
      if (stateRef.current?.boardKey === boardKey && stateRef.current?.actorIdentity === actor) {
        setItemActionNotice('Link address copied.');
      }
    } catch {
      if (stateRef.current?.boardKey === boardKey && stateRef.current?.actorIdentity === actor) {
        setItemActionNotice({ message: 'Clipboard access is blocked. Copy this link:', url: sourceUrl });
      }
    }
  }, [closeContextMenu, itemPresentationActorIdentity]);
  const setAnyEditingItem = useCallback((id: any) => {
    if (!isReadOnly || id == null) setEditingItemId(id);
  }, [isReadOnly]);
  const prepareUnsortedItemPointerDown = useCallback((event: any, item: any) => {
    if (!canSelectItems) return false;
    const current: any = stateRef.current;
    if (!current || current.boardKey !== coordinatorBoardKey || current.loadedBoardKey !== coordinatorBoardKey
      || current.actorIdentity !== itemPresentationActorIdentity || !current.canSelectItems || !current.boardLoaded
      || !current.allItems.some((candidate: any) => candidate.id === item.id && itemSection(candidate) === SECTION_UNSORTED)) return false;

    finishActiveEditor?.();
    setEditingItemId(null);
    clearAttachedThreadSelection();
    if (contextMenu.visible) closeContextMenu();
    return true;
  }, [canSelectItems, clearAttachedThreadSelection, closeContextMenu, contextMenu.visible, coordinatorBoardKey, finishActiveEditor, itemPresentationActorIdentity]);
  const clearUnsortedSelection = useCallback(() => {
    if (!canSelectItems) return false;
    const current: any = stateRef.current;
    if (!current || current.boardKey !== coordinatorBoardKey || current.loadedBoardKey !== coordinatorBoardKey
      || current.actorIdentity !== itemPresentationActorIdentity || !current.canSelectItems || !current.boardLoaded) return false;
    finishActiveEditor?.();
    setEditingItemId(null);
    setSelectedItemIds([]);
    clearAttachedThreadSelection();
    setNestedSelection(null);
    if (contextMenu.visible) closeContextMenu();
    return true;
  }, [canSelectItems, clearAttachedThreadSelection, closeContextMenu, contextMenu.visible, coordinatorBoardKey, finishActiveEditor, itemPresentationActorIdentity]);

  async function closeUnsortedPanel() {
    const source = stateRef.current;
    if (!source?.boardLoaded || source.loadedBoardKey !== source.boardKey) return false;
    const unsortedIds = new Set<string>();
    for (const item of source.allItems) {
      if (itemSection(item) !== SECTION_UNSORTED) continue;
      unsortedIds.add(item.id);
      if (item.type === 'column' && Array.isArray(item.data?.cards)) {
        for (const card of item.data.cards) unsortedIds.add(card.id);
      }
    }

    const presentationInPanel = (key: string | null) => {
      const entry = itemPresentationActions.getItemPresentation(key);
      return entry && (unsortedIds.has(entry.itemId) || (entry.containerId && unsortedIds.has(entry.containerId)));
    };
    const editorInPanel = unsortedIds.has(source.editingItemId) || presentationInPanel(activeEditorActions.itemPresentationKey)
      || (activeEditorMode === 'comment' && unsortedIds.has(source.attachedThreadSelection?.rootItemId));
    if (editorInPanel) {
      try {
        if (await finishActiveEditor(source.boardIdentity) === false) return false;
        const afterEditor = stateRef.current;
        if (afterEditor?.boardIdentity !== source.boardIdentity || afterEditor.actorIdentity !== source.actorIdentity
            || afterEditor.loadedBoardKey !== source.boardKey) return false;
        if (selectedItemPresentation && unsortedIds.has(selectedItemPresentation.itemId)
            && await selectedPresentationDefinition?.finishEditing?.(selectedItemPresentation) === false) return false;
      } catch {
        if (stateRef.current?.boardIdentity === source.boardIdentity) setItemActionNotice('Finish editing before closing Unsorted.');
        return false;
      }
    }

    const current = stateRef.current;
    if (!current?.boardLoaded || current.boardIdentity !== source.boardIdentity || current.actorIdentity !== source.actorIdentity
        || current.loadedBoardKey !== source.boardKey
        || (current.editingItemId !== source.editingItemId && unsortedIds.has(current.editingItemId))) return false;
    if (unsortedIds.has(current.editingItemId)) setEditingItemId(null);
    if (current.selectedItemIds.some((id: string) => unsortedIds.has(id))) {
      setSelectedItemIds((ids: string[]) => ids.filter(id => !unsortedIds.has(id)));
    }
    if (current.nestedSelection) {
      const targets = getSelectionTargets(current.nestedSelection);
      const remaining = targets.filter(target => !unsortedIds.has(target.cardId));
      if (remaining.length !== targets.length) setSelectionTargets(remaining);
    }
    if (unsortedIds.has(current.attachedThreadSelection?.rootItemId)) clearAttachedThreadSelection();
    if (presentationInPanel(itemPresentationActions.getActiveItemPresentationKey())) itemPresentationActions.setActiveItemPresentation(null);
    if (contextMenu.unsorted || unsortedIds.has(contextMenu.columnId || contextMenu.itemId)
        || getSelectionTargets(contextMenu.nestedGroup).some(target => unsortedIds.has(target.cardId))) closeContextMenu();
    const focus = document.activeElement;
    if (focus?.closest('#unsorted-dropzone') && !focus.closest('[data-unsorted-close]')) {
      boardRef.current?.focus({ preventScroll: true });
    }
    setIsUnsortedOpen(false);
    return true;
  }

  // Once the session is known, give the root route its account-specific home URL.
  useEffect(() => {
    if (!homeBoardId) return;
    if (getSettingsTabFromPath()) return;
    if (isFilePreviewPath()) return;
    if (getInvitationFromPath()) return;
    const currentPath = window.location.pathname;
    const isBoardSlugPath = /^\/[^/]+\/[^/]+/.test(currentPath) && !currentPath.startsWith('/account/');
    if (isBoardSlugPath) {
      lastBoardPathRef.current = currentPath;
      return;
    }

    const normalizedPath = getBoardPathForId(getBoardIdFromPath(), undefined, homeBoardId);
    lastBoardPathRef.current = normalizedPath;
    replaceWorkspaceHistoryEntry(normalizedPath);
    recordCommittedLocation();
  }, [homeBoardId, recordCommittedLocation]);

  useEffect(() => {
    const handlePopState = (event: any) => {
      const requested = {
        url: `${window.location.pathname}${window.location.search}${window.location.hash}`,
        state: event.state,
        marker: getWorkspaceHistoryMarker(event.state)
      };
      const isStillAtRequestedEntry = () => {
        if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== requested.url) return false;
        const currentMarker = getWorkspaceHistoryMarker(window.history.state);
        if (requested.marker) return currentMarker?.sessionId === requested.marker.sessionId
          && currentMarker.index === requested.marker.index;
        try { return JSON.stringify(window.history.state) === JSON.stringify(requested.state); }
        catch { return false; }
      };
      const pendingRollbacks = pendingHistoryRollbackRef.current || [];
      const rollbackIndex = pendingRollbacks.findIndex((rollback: any) => requested.url === rollback.url
        && requested.marker?.sessionId === rollback.marker?.sessionId
        && requested.marker?.index === rollback.marker?.index);
      if (rollbackIndex >= 0) {
        const [rollback] = pendingRollbacks.splice(rollbackIndex, 1);
        if (navigationScope() === rollback.sourceScope) return;
      }
      pendingHistoryRollbackRef.current = pendingRollbacks;
      const requestId = ++popStateRequestRef.current;
      const previous = committedLocationRef.current;
      const sourceScope = navigationScope();
      void (async () => {
        const ticket = await prepareEditorNavigationTicket();
        if (requestId !== popStateRequestRef.current) return;
        if (!ticket || !isEditorNavigationCurrent(ticket)) {
          if (!isStillAtRequestedEntry() || navigationScope() !== sourceScope) return;
          const sourceMarker = previous.marker;
          const destinationMarker = requested.marker;
          if (sourceMarker && destinationMarker
              && sourceMarker.sessionId === destinationMarker.sessionId
              && sourceMarker.index !== destinationMarker.index) {
            pendingHistoryRollbackRef.current = [...(pendingHistoryRollbackRef.current || []), {
              url: previous.url,
              marker: sourceMarker,
              sourceScope
            }];
            window.history.go(sourceMarker.index - destinationMarker.index);
          } else {
            // Legacy entries have no reliable traversal index. Keep the app URL
            // aligned with the board that remains mounted.
            window.history.replaceState(previous.state, '', previous.url);
          }
          return;
        }
        if (!isStillAtRequestedEntry()) return;
        if (!requested.marker) {
          const marker = startWorkspaceHistorySession(requested.url, requested.state);
          requested.state = window.history.state;
          requested.marker = marker;
        }
        if (filePreviewNavigationRef.current?.handlePopState(requested.state)) {
          setIsSettingsOpen(false);
          setRefreshMessage('');
          committedLocationRef.current = requested;
          window.dispatchEvent(new Event('milaboard:navigation-committed'));
          return;
        }
        const nextSettingsTab = getSettingsTabFromPath();
        if (nextSettingsTab) {
          setSettingsTab(nextSettingsTab);
          setIsSettingsOpen(true);
          setRefreshMessage('');
          committedLocationRef.current = requested;
          window.dispatchEvent(new Event('milaboard:navigation-committed'));
          return;
        }

        const nextBoardId = getBoardIdFromPath();
        setSharedBoardMode(Boolean(getSharedBoardIdFromPath() || getInvitationFromPath()));
        lastBoardPathRef.current = window.location.pathname === '/' ? getBoardPathForId('home', undefined, homeBoardId) : window.location.pathname;
        setIsSettingsOpen(false);
        setCurrentBoardId(nextBoardId);
        setRefreshMessage('');
        committedLocationRef.current = requested;
        window.dispatchEvent(new Event('milaboard:navigation-committed'));
      })();
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      popStateRequestRef.current += 1;
      window.removeEventListener('popstate', handlePopState);
    };
  }, [homeBoardId, isEditorNavigationCurrent, navigationScope, prepareEditorNavigationTicket, setCurrentBoardId, setSharedBoardMode]);

  const prepareBoardNavigation = usePrepareBoardNavigation({
    stateRef, operationCoordinator, prepareEditorNavigationTicket, isEditorNavigationCurrent,
    onBlocked: setRefreshMessage
  });
  const openBoard = useCallback(async (boardId: any) => {
    const current = await prepareBoardNavigation(boardId);
    if (!current) return false;
    const boardTitle = boardId === 'home'
      ? 'Home'
      : current.allItems.find((item: any) => item.id === boardId && item.type === 'board')?.data?.label
        || current.allItems.find((item: any) => item.type === 'shortcut' && item.data.targetBoardId === boardId)?.data?.label
        || current.breadcrumbs.find((crumb: any) => crumb.id === boardId)?.title
        || 'Board';
    const nextPath = sharedBoardMode ? getSharedBoardPath(boardId) : getBoardPathForId(boardId, boardTitle, current.homeBoardId);
    dismissFilePreviewForNavigation();
    lastBoardPathRef.current = nextPath;
    setRefreshMessage('');
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setIsSettingsOpen(false);
    setCurrentBoardId(boardId);
    return true;
  }, [dismissFilePreviewForNavigation, prepareBoardNavigation, recordCommittedLocation, setCurrentBoardId, sharedBoardMode]);

  const openHomeBoard = useCallback(async () => {
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
    dismissFilePreviewForNavigation();
    setSharedBoardMode(false);
    const nextPath = getBoardPathForId('home', undefined, homeBoardId);
    lastBoardPathRef.current = nextPath;
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setRefreshMessage('');
    setIsSettingsOpen(false);
    setCurrentBoardId('home');
    return true;
  }, [dismissFilePreviewForNavigation, homeBoardId, isEditorNavigationCurrent, prepareEditorNavigationTicket, recordCommittedLocation, setCurrentBoardId, setRefreshMessage, setSharedBoardMode]);
  const openWorkspaceBoard = useCallback((boardId: any) => {
    if (sharedBoardMode && (boardId === 'home' || boardId === homeBoardId)) return openHomeBoard();
    return openBoard(boardId);
  }, [homeBoardId, openBoard, openHomeBoard, sharedBoardMode]);

  const prepareToolbarDwellTarget = useCallback((target: any) => boardReferenceToolbarDrop.prepareNavigation(target), [boardReferenceToolbarDrop]);
  const navigateToolbarDwellTarget = useCallback(async (target: any, prepared: any, isDwellCurrent: any) => {
    if (!isDwellCurrent()) return false;
    const beforeNavigation: any = stateRef.current;
    const hover = boardDropHoverRef.current;
    if (!beforeNavigation || hover.token !== target.token || hover.itemId !== target.itemId
        || hover.containerId !== target.containerId || hover.targetId !== target.boardId
        || prepared.actorIdentity !== beforeNavigation.actorIdentity
        || prepared.sourceBoardKey !== beforeNavigation.boardKey
        || prepared.sourceStableBoardId !== beforeNavigation.stableBoardId) return false;

    const freshTarget = await boardReferenceToolbarDrop.prepareNavigation(target);
    if (!isDwellCurrent() || freshTarget.status !== 'eligible' || freshTarget.targetBoardKey !== prepared.targetBoardKey
        || freshTarget.targetAccessRole !== prepared.targetAccessRole) return false;
    const current = await prepareBoardNavigation(target.boardId);
    if (!current || !isDwellCurrent()) return false;
    const latest: any = stateRef.current;
    const latestHover = boardDropHoverRef.current;
    const reference = findWorkspaceItem(latest?.allItems, target.itemId);
    const containerMatches = target.containerId
      ? latest?.allItems?.some((item: any) => item?.id === target.containerId && item.type === 'column'
        && item.data?.cards?.some((card: any) => card?.id === target.itemId))
      : !latest?.allItems?.some((item: any) => item?.type === 'column' && item.data?.cards?.some((card: any) => card?.id === target.itemId));
    if (!latest || latest.actorIdentity !== prepared.actorIdentity || latest.actorId !== toolbarAuthUserId || latest.boardKey !== prepared.sourceBoardKey
        || latest.stableBoardId !== prepared.sourceStableBoardId || !containerMatches
        || !latest.boardLoaded || latest.loadedBoardKey !== latest.boardKey
        || !['owner', 'editor'].includes(latest.accessRole) || latest.isReadOnly || latest.boardTrashed
        || !reference || getBoardReferenceId(reference) !== target.boardId
        || toolbarDragStateRef.current?.token !== target.token
        || toolbarDragStateRef.current?.actorIdentity !== latest.actorIdentity
        || toolbarDragStateRef.current?.authUserId !== toolbarAuthUserId
        || latestHover.token !== target.token || latestHover.itemId !== target.itemId
        || latestHover.containerId !== target.containerId || latestHover.targetId !== target.boardId
        || !isDwellCurrent()) return false;

    const targetIsShared = prepared.targetAccessRole !== 'owner';
    const title = reference.data?.label || latest.breadcrumbs.find((crumb: any) => crumb.id === target.boardId)?.title || 'Board';
    const nextPath = targetIsShared ? getSharedBoardPath(target.boardId)
      : getBoardPathForId(target.boardId, title, latest.homeBoardId);
    setToolbarDragSession((session: any) => session?.token === target.token
      ? {
        ...session,
        boardKey: prepared.targetBoardKey,
        actorIdentity: prepared.actorIdentity,
        authorizedFromBoardKey: prepared.sourceBoardKey,
        authorizedTargetKey: prepared.targetBoardKey,
        hasNavigated: true
      }
      : session);
    dismissFilePreviewForNavigation();
    lastBoardPathRef.current = nextPath;
    setRefreshMessage('');
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setSharedBoardMode(targetIsShared);
    setIsSettingsOpen(false);
    setCurrentBoardId(target.boardId);
    return true;
  }, [boardReferenceToolbarDrop, dismissFilePreviewForNavigation, prepareBoardNavigation, recordCommittedLocation, setCurrentBoardId, setSharedBoardMode, setToolbarDragSession, toolbarAuthUserId]);
  const toolbarDwell = useToolbarBoardDwell({ prepareTarget: prepareToolbarDwellTarget, navigate: navigateToolbarDwellTarget });
  useEffect(() => {
    toolbarDwellCancelRef.current = toolbarDwell.cancel;
    toolbarDwellScheduleRef.current = toolbarDwell.schedule;
  }, [toolbarDwell.cancel, toolbarDwell.schedule]);
  useBoardNodeDwellHighlight(toolbarDwell.feedbackTarget);

  const handleBoardItemDwellEnter = useCrossBoardDwellEnter({
    crossBoard,
    stateRef,
    finishDragForBoardTransferRef,
    prepareBoardNavigation,
    dismissFilePreviewForNavigation,
    lastBoardPathRef,
    setRefreshMessage,
    recordCommittedLocation,
    setSharedBoardMode,
    setIsSettingsOpen,
    setCurrentBoardId
  });

  const boardItemDrop = useBoardItemDrop({
    stateRef,
    setDropTargetBoardItemId,
    setDropTargetBreadcrumbBoardId,
    setDropTargetColumnId,
    moveToBoard,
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

  const openQuickNotesCapture = useCallback(async () => {
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
    const initial: any = stateRef.current;
    if (!initial || initial.actorId !== authUserId || !initial.boardLoaded) return false;
    const actor = initial.actorId;
    const sourceBoardKey = initial.boardKey;
    const sourceStableId = initial.stableBoardId;
    const sourceRequestId = operationCoordinator.getBoard(sourceBoardKey)?.requestId;
    await operationCoordinator.flush();
    const current: any = stateRef.current;
    if (!workspaceMountedRef.current || !isEditorNavigationCurrent(ticket)
        || current?.actorId !== actor || current?.boardKey !== sourceBoardKey
        || current?.stableBoardId !== sourceStableId || !current?.boardLoaded || current?.loadedBoardKey !== sourceBoardKey
        || operationCoordinator.getBoard(sourceBoardKey)?.requestId !== sourceRequestId
        || operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
      setRefreshMessage(operationCoordinator.error || 'Finish saving board changes before opening Quick Notes.');
      return false;
    }
    const currentPath = isFilePreviewPath() ? (lastBoardPathRef.current || '') : `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const validBoardPath = currentPath === '/' || /^\/(?:shared\/[0-9A-Za-z_-]{1,128}|[0-9A-Za-z_-]{1,128}\/[a-z0-9-]+)(?:[?#].*)?$/.test(currentPath);
    const returnTo = validBoardPath ? currentPath : getBoardPathForId('home', undefined, homeBoardId);
    window.location.assign(`/quick-notes?returnTo=${encodeURIComponent(returnTo)}`);
    return true;
  }, [authUserId, homeBoardId, isEditorNavigationCurrent, operationCoordinator, prepareEditorNavigationTicket]);

  const transferQuickNote = useCallback(async (item: any, point: any) => {
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
    const initial: any = stateRef.current;
    if (!initial || initial.actorId !== authUserId || !initial.boardLoaded || !quickNotesOpenRef.current) return false;
    const actor = initial.actorId;
    const boardKey = initial.boardKey;
    const stableId = initial.stableBoardId;
    const requestId = operationCoordinator.getBoard(boardKey)?.requestId;
    const isCurrent = () => {
      const live: any = stateRef.current;
      const source = quickNotesStateRef.current.items.find((candidate: any) => candidate.id === item.id);
      return Boolean(workspaceMountedRef.current && quickNotesOpenRef.current && live?.actorId === actor
        && live?.boardKey === boardKey && live?.stableBoardId === stableId && live?.boardLoaded
        && live?.loadedBoardKey === boardKey && source?.revision === item.revision
        && operationCoordinator.getBoard(boardKey)?.requestId === requestId);
    };
    if (!isCurrent()) return false;
    setRefreshMessage('');
    await operationCoordinator.transferQuickNote(boardKey, item.id, item.revision, {
      x: point.x, y: point.y, section: 'canvas', isCurrent
    });
    await refreshQuickNotes();
    return true;
  }, [authUserId, isEditorNavigationCurrent, operationCoordinator, prepareEditorNavigationTicket, refreshQuickNotes]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void refreshQuickNotes(); };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refreshQuickNotes]);

  useEffect(() => {
    if (!isQuickNotesOpen) return undefined;
    void refreshQuickNotes();
    const refresh = () => { if (document.visibilityState === 'visible') void refreshQuickNotes(); };
    const timer = window.setInterval(refresh, 30000);
    return () => {
      window.clearInterval(timer);
    };
  }, [isQuickNotesOpen, refreshQuickNotes]);

  const quickNotesVersionRef = useRef(operationCoordinator.quickNotesVersion);
  useEffect(() => {
    if (quickNotesVersionRef.current === operationCoordinator.quickNotesVersion) return;
    quickNotesVersionRef.current = operationCoordinator.quickNotesVersion;
    void refreshQuickNotes();
  }, [operationCoordinator.quickNotesVersion, refreshQuickNotes]);

  function isValidMentionNotification(notification: any) {
    const { itemId, contextType, contextId, threadId } = notification;
    if (typeof itemId !== 'string' || !itemId || !['item', 'task', 'comment'].includes(contextType)) return false;
    if (contextType === 'item') return true;
    if (typeof contextId !== 'string' || !contextId) return false;
    return contextType === 'task' || (typeof threadId === 'string' && Boolean(threadId));
  }

  const openNotificationBoard = useCallback(async (notification: any) => {
    function queueNotificationTarget(boardId: string) {
      if ((notification?.type === 'task-reminder' || notification?.type === 'task-assignment')
          && typeof notification.itemId === 'string' && notification.itemId
          && typeof notification.taskId === 'string' && notification.taskId) {
        setPendingTaskNotification({ requestId: ++taskNotificationNavigationRef.current, boardId, itemId: notification.itemId, taskId: notification.taskId });
      }
      if (notification?.type === 'mention') {
        setPendingMentionNotification({
          ...notification,
          requestId: ++mentionNotificationNavigationRef.current
        });
      }
    }

    const boardId = notification?.boardId;
    if (typeof boardId !== 'string' || !boardId) return false;
    if (notification.type === 'mention' && !isValidMentionNotification(notification)) return false;
    const current = await prepareBoardNavigation(boardId);
    if (!current) return false;
    const targetIsShared = notification.shared === true;
    const nextPath = targetIsShared
      ? getSharedBoardPath(boardId)
      : getBoardPathForId(boardId, notification.boardTitle || 'Board', current.homeBoardId);
    dismissFilePreviewForNavigation();
    lastBoardPathRef.current = nextPath;
    setRefreshMessage('');
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setSharedBoardMode(targetIsShared);
    setIsSettingsOpen(false);
    setIsNotificationsOpen(false);
    setCurrentBoardId(boardId);
    queueNotificationTarget(boardId);
    return true;
  }, [dismissFilePreviewForNavigation, prepareBoardNavigation, recordCommittedLocation, setCurrentBoardId, setSharedBoardMode]);

  useEffect(() => {
    const target: any = pendingTaskNotification;
    if (!target || handledTaskNotificationRef.current === target.requestId
        || !boardLoaded || loadedBoardKey !== coordinatorBoardKey || stableBoardId !== target.boardId) return;
    // A missing todo or task is terminal only after this board's data has loaded.
    // Until then, keep the request pending so the next committed board snapshot can retry it.
    handledTaskNotificationRef.current = target.requestId;
    const placement = findCardPlacement(allItems, target.itemId, card => card.type === 'todo');
    const todo = placement?.card;
    const containingColumn = placement?.parent;
    const task = todo?.data?.tasks?.find((entry: any) => entry?.id === target.taskId);
    if (!todo || !task) return;
    const section = containingColumn?.section || todo.section;
    requestAnimationFrame(() => {
      setEditingItemId(null);
      if (section === 'unsorted') {
        setIsUnsortedOpen(true);
        setSelectedItemIds([containingColumn?.id || todo.id]);
        setNestedSelection(containingColumn ? { columnId: containingColumn.id, cardId: todo.id } : null);
      } else if (containingColumn) {
        columnDisplay.revealColumn(containingColumn.id);
        setSelectedItemIds([containingColumn.id]);
        setNestedSelection({ columnId: containingColumn.id, cardId: todo.id });
        centerOnItem(containingColumn, gridSize);
      } else {
        setNestedSelection(null);
        setSelectedItemIds([todo.id]);
        centerOnItem(todo, gridSize);
      }
      requestAnimationFrame(() => {
        const row = document.querySelector(`[data-todo-owner-id="${escapeNotificationSelector(todo.id)}"][data-todo-task-id="${escapeNotificationSelector(task.id)}"]`);
        row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
    });
  }, [allItems, boardLoaded, centerOnItem, columnDisplay, coordinatorBoardKey, gridSize, loadedBoardKey,
    pendingTaskNotification, setEditingItemId, setIsUnsortedOpen, setNestedSelection, setSelectedItemIds, stableBoardId]);

  useEffect(() => {
    const target: any = pendingMentionNotification;
    if (!target || handledMentionNotificationRef.current === target.requestId
        || !boardLoaded || loadedBoardKey !== coordinatorBoardKey || stableBoardId !== target.boardId) return;
    handledMentionNotificationRef.current = target.requestId;
    const mention = resolveMentionTarget(allItems, target);
    if (!mention) return;
    const { host, containingColumn, task } = mention;
    const section = containingColumn?.section || host.section;
    requestAnimationFrame(() => {
      setEditingItemId(null);
      if (containingColumn) {
        if (section === 'unsorted') setIsUnsortedOpen(true);
        else columnDisplay.revealColumn(containingColumn.id);
        setSelectedItemIds([containingColumn.id]);
        setNestedSelection({ columnId: containingColumn.id, cardId: host.id });
        if (section !== 'unsorted') centerOnItem(containingColumn, gridSize);
      } else {
        if (section === 'unsorted') setIsUnsortedOpen(true);
        setSelectedItemIds([host.id]);
        setNestedSelection(null);
        if (section !== 'unsorted') centerOnItem(host, gridSize);
      }

      requestAnimationFrame(() => {
        if (task) {
          document.querySelector(`[data-todo-owner-id="${escapeNotificationSelector(host.id)}"][data-todo-task-id="${escapeNotificationSelector(task.id)}"]`)
            ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
        if (target.contextType !== 'comment') return;
        const thread = document.querySelector(`[data-comment-thread-id="${escapeNotificationSelector(target.threadId)}"]`);
        const trigger = thread?.querySelector('[data-comment-pin-trigger]');
        if (trigger instanceof HTMLElement && trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
        requestAnimationFrame(() => {
          document.querySelector(`[data-comment-thread-id="${escapeNotificationSelector(target.threadId)}"][data-comment-message-id="${escapeNotificationSelector(target.contextId)}"]`)
            ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        });
      });
    });
  }, [allItems, boardLoaded, centerOnItem, columnDisplay, coordinatorBoardKey, gridSize, loadedBoardKey,
    pendingMentionNotification, setEditingItemId, setIsUnsortedOpen, setNestedSelection, setSelectedItemIds, stableBoardId]);

  const markNotificationRead = useCallback(async (item: any) => {
    const marked = await markNotificationAsRead(item);
    if (!marked && notificationActorKey) setRefreshMessage('The notification could not be marked as read.');
    return marked;
  }, [markNotificationAsRead, notificationActorKey]);

  function getDesktopNotificationOptions(): Parameters<typeof useDesktopNotifications>[0] {
    return {
      actorKey: notificationActorKey,
      items: notifications.desktopItems,
      status: notifications.status,
      settingsLoaded: Boolean(authState?.settings),
      preferences: userSettings.notifications,
      onNavigate: openNotificationBoard,
      onMarkRead: markNotificationRead
    };
  }

  useDesktopNotifications(getDesktopNotificationOptions());

  useEffect(() => {
    const closeNotifications = isSettingsOpen || sharedModalOpen || isSearchOpen || isTrashOpen || isKeyboardShortcutsOpen
      || isAccountMenuOpen || drawingMode || presentationActive || presentationFocusItem;
    const closeQuickNotes = isNotificationsOpen || isSettingsOpen || sharedModalOpen || isSearchOpen || isTrashOpen
      || isKeyboardShortcutsOpen || isAccountMenuOpen || drawingMode || presentationActive || presentationFocusItem;
    if (!closeNotifications && !closeQuickNotes) return undefined;
    const frame = requestAnimationFrame(() => {
      if (closeNotifications) setIsNotificationsOpen(false);
      if (closeQuickNotes) setIsQuickNotesOpen(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [drawingMode, isAccountMenuOpen, isKeyboardShortcutsOpen, isNotificationsOpen, isSearchOpen, isSettingsOpen,
    isTrashOpen, presentationActive, presentationFocusItem, sharedModalOpen]);

  const navigateToSearchBoard: (target: { boardId: string, namespace: string, title?: string }, options?: { query?: string, labelId?: string | null, context?: string | null, match?: { itemId?: string, containerId?: string | null, section?: string } | null }) => void = useCallback((target, options: Record<string, any> = {}) => {
    const { query, match, labelId, context } = options;
    const params = new URLSearchParams();
    if (query?.trim()) {
      params.set('filter_query', query.trim());
      if (isValidLabelId(labelId)) params.set('filter_label', labelId);
    }
    if (match?.itemId) params.set('filter_id', match.itemId);
    if (match?.containerId) params.set('filter_container', match.containerId);
    if (match?.section) params.set('filter_section', match.section);
    if (context === 'search') params.set('filter_context', 'search');
    const path = target.namespace === 'shared'
      ? getSharedBoardPath(target.boardId)
      : getBoardPathForId(target.boardId, target.title, homeBoardId);
    const currentIdentity = `${sharedBoardMode ? 'shared' : 'owner'}:${stableBoardId}`;
    const targetIdentity = `${target.namespace}:${target.boardId}`;
    const nextUrl = params.size ? `${path}?${params.toString()}` : path;
    if (context === 'search' && query?.trim()) {
      const sourceUrl = new URL(window.location.href);
      for (const key of ['filter_id', 'filter_ids', 'filter_container', 'filter_section', 'filter_label']) {
        sourceUrl.searchParams.delete(key);
      }
      sourceUrl.searchParams.set('filter_query', query.trim());
      sourceUrl.searchParams.set('filter_context', 'search');
      if (isValidLabelId(labelId)) sourceUrl.searchParams.set('filter_label', labelId);
      replaceWorkspaceHistoryEntry(`${sourceUrl.pathname}${sourceUrl.search}${sourceUrl.hash}`);
      if (currentIdentity !== targetIdentity) {
        setSelectedItemIds([]);
        setNestedSelection(null);
        setAttachedThreadSelection(null);
        setEditingItemId(null);
      }
    }
    dismissFilePreviewForNavigation();
    pushWorkspaceHistoryEntry(nextUrl);
    recordCommittedLocation();
    setSearchLaunch(null);
    setRefreshMessage('');
    if (currentIdentity !== targetIdentity) {
      setSharedBoardMode(target.namespace === 'shared');
      setCurrentBoardId(target.boardId);
    }
    lastBoardPathRef.current = path;
    setIsSettingsOpen(false);
    setIsSearchOpen(Boolean(query?.trim()));
    return nextUrl;
  }, [dismissFilePreviewForNavigation, homeBoardId, recordCommittedLocation, setAttachedThreadSelection, setCurrentBoardId,
    setEditingItemId, setNestedSelection, setRefreshMessage, setSelectedItemIds, setSharedBoardMode, sharedBoardMode, stableBoardId]);

  const searchNavigation: any = useSearchNavigation({
    actorKey: (() => authState?.homeBoardId || authState?.email || authState?.username)(),
    boardId: currentBoardId,
    namespace: boardNamespace,
    stableBoardId,
    loadedBoardKey,
    boardKey: coordinatorBoardKey,
    boardLoaded,
    loadError,
    allItems,
    operationCoordinator,
    centerOnItem,
    gridSize,
    boardRef,
    setTransform,
    setSelectedItemIds,
    selectedItemIds,
    nestedSelection,
    setNestedSelection,
    setEditingItemId,
    setIsUnsortedOpen,
    setIsSearchOpen,
    revealColumn: columnDisplay.revealColumn,
    navigateToBoard: navigateToSearchBoard,
    prepareNavigation: prepareEditorNavigationTicket,
    isNavigationCurrent: isEditorNavigationCurrent,
    onHistoryCommit: recordCommittedLocation
  });
  const chooseSearchResult = searchNavigation.chooseSearchResult;
  const findOriginalBoard = useCallback(async (shortcut: any) => {
    const source: any = stateRef.current;
    const targetBoardId = shortcut?.data?.targetBoardId;
    const currentShortcut = findWorkspaceItem(source?.allItems, shortcut?.id);
    const sourceIsCurrent = (current: any) => isSameLoadedBoardSource(current, source);
    const shortcutIsCurrent = (current: any) => {
      const latestShortcut = findWorkspaceItem(current?.allItems, shortcut?.id);
      return latestShortcut?.type === 'shortcut' && latestShortcut.data?.targetBoardId === targetBoardId;
    };
    const unavailable = (ticket: any = null) => {
      if (!sourceIsCurrent(stateRef.current) || (ticket && !isEditorNavigationCurrent(ticket))) return false;
      closeContextMenu();
      setItemActionNotice('The original board is not available.');
      return false;
    };
    if (!canFindOriginalBoard(source, currentShortcut, targetBoardId)) return unavailable();

    closeContextMenu();
    let ticket: any = null;
    const isLive = (candidate: any) => isEditorNavigationCurrent(candidate) && sourceIsCurrent(stateRef.current);
    const flushSavedBoard = async () => {
      try {
        await operationCoordinator.flush();
      } catch (error: any) {
        if (isLive(ticket)) {
          setItemActionNotice(error?.message || 'Board changes could not be saved. The original board was not opened.');
        }
        return false;
      }
      if (!isLive(ticket)) return false;
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending
          || operationCoordinator.getBoard(source.boardKey)?.hasLocalChanges || !shortcutIsCurrent(stateRef.current)) {
        setItemActionNotice(operationCoordinator.error || 'Save board changes before finding the original board.');
        return false;
      }
      return true;
    };
    const isValidLocation = (location: any) => Boolean(location && location.targetBoardId === targetBoardId
      && location.parentBoardId && ['owner', 'shared'].includes(location.namespace)
      && ['canvas', 'unsorted'].includes(location.section));
    const lookupOnce = async (): Promise<any> => {
      const lookupRevision = operationCoordinator.getBoard(source.boardKey)?.revision;
      const location = await api.get(boardReferenceOriginalLocationPath(targetBoardId), { cache: 'no-store' });
      if (!isLive(ticket)) return { result: false };
      if (!isValidLocation(location)) return { result: unavailable(ticket) };
      const parentPayload = await api.get(boardPathFor(location.namespace === 'shared', location.parentBoardId), { cache: 'no-store' });
      if (!isLive(ticket)) return { result: false };
      if (!parentPayload || parentPayload.boardId !== location.parentBoardId) return { result: unavailable(ticket) };

      // A move can start while either lookup is pending. Finish any new edit,
      // drain its writes, and retry if the source board changed in the meantime.
      const refreshedTicket = await prepareEditorNavigationTicket();
      if (!refreshedTicket || !isLive(refreshedTicket)) return { result: false };
      ticket = refreshedTicket;
      if (!(await flushSavedBoard())) return { result: false };
      return { location, parentPayload, stable: operationCoordinator.getBoard(source.boardKey)?.revision === lookupRevision };
    };
    const openOriginal = async (location: any, parentPayload: any) => {
      const container: any = location.containerId
        ? parentPayload.items?.find((item: any) => item?.id === location.containerId && item.type === 'column')
        : null;
      const original = container
        ? container.data?.cards?.find((card: any) => card?.id === targetBoardId && card.type === 'board')
        : parentPayload.items?.find((item: any) => item?.id === targetBoardId && item.type === 'board');
      const containingItem = container || original;
      if (!original || itemSection(containingItem) !== location.section) return unavailable(ticket);
      if (!shortcutIsCurrent(stateRef.current)) return false;

      return await chooseSearchResult({
        boardId: location.parentBoardId,
        namespace: location.namespace,
        title: parentPayload.breadcrumbs?.at(-1)?.title || 'Board'
      }, {
        itemId: targetBoardId,
        containerId: location.containerId || null,
        section: location.section,
        type: 'board'
      });
    };
    try {
      // Finish the active editor and all queued board writes before asking the
      // server for the original placement. The server only knows saved moves.
      ticket = await prepareEditorNavigationTicket();
      if (!ticket || !isLive(ticket)) return false;
      if (!(await flushSavedBoard())) return false;

      let lookup: any = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        lookup = await lookupOnce();
        if ('result' in lookup) return lookup.result;
        if (lookup.stable) break;
      }
      if (!lookup.stable) {
        setItemActionNotice('The original board location is still changing. Try again after the save completes.');
        return false;
      }
      return await openOriginal(lookup.location, lookup.parentPayload);
    } catch {
      return unavailable(ticket);
    }
  }, [chooseSearchResult, closeContextMenu, isEditorNavigationCurrent, operationCoordinator, prepareEditorNavigationTicket, setItemActionNotice, stateRef]);
  function getCanvasSearchScope() {
    const canvasSearchFormulaScope = `${itemPresentationActorIdentity || ''}\u0000${coordinatorBoardKey}\u0000${stableBoardId}\u0000${loadedBoardKey || ''}`;
    return { canvasSearchFormulaScope };
  }

  const { canvasSearchFormulaScope } = getCanvasSearchScope();

  function getFormulaSearchOptions(): Parameters<typeof useCanvasSearchFormulaValues>[0] {
    return {
      items: allItems,
      enabled: Boolean(boardLoaded && loadedBoardKey === coordinatorBoardKey && !loadError && !boardTrashed
        && searchNavigation.searchContext?.query?.trim() && !searchNavigation.searchContext?.labelId),
      scopeKey: canvasSearchFormulaScope
    };
  }

  const canvasSearchFormulaValues = useCanvasSearchFormulaValues(getFormulaSearchOptions());
  const optimisticSearchBoard = useMemo(() => isSearchOpen && boardLoaded && authState && authState !== false ? {
    actorKey: authState.homeBoardId || authState.email || authState.username,
    boardId: stableBoardId,
    namespace: sharedBoardMode ? 'shared' : 'owner',
    title: getBoardTitle(breadcrumbs[breadcrumbs.length - 1]?.title),
    pathLabel: breadcrumbs.map((crumb: any) => getBoardTitle(crumb.title)).filter(Boolean).join(' / '),
    icon: breadcrumbs[breadcrumbs.length - 1]?.icon,
    color: breadcrumbs[breadcrumbs.length - 1]?.color,
    ...getContentCounts(allItems),
    documents: collectSearchDocuments(allItems, { attachments: boardAttachments })
  } : null, [allItems, authState, boardAttachments, boardLoaded, breadcrumbs, isSearchOpen, sharedBoardMode, stableBoardId]);
  function getSearchLaunch() {
    const workspaceSearchActorKey = authState?.homeBoardId || authState?.email || authState?.username;
    const activeSearchLaunch: any = searchLaunch
      && searchLaunch.actorKey === workspaceSearchActorKey
      && searchLaunch.boardId === stableBoardId
      && searchLaunch.boardKey === coordinatorBoardKey
      && searchLaunch.namespace === (sharedBoardMode ? 'shared' : 'owner')
      ? searchLaunch : null;
    const routeSearchParams = new URLSearchParams(window.location.search);
    const routeLabelId = routeSearchParams.get('filter_label');
    const initialSearchLabelId = activeSearchLaunch?.labelId || (isValidLabelId(routeLabelId) ? routeLabelId : null);
    return { workspaceSearchActorKey, activeSearchLaunch, routeSearchParams, initialSearchLabelId };
  }

  const { workspaceSearchActorKey, activeSearchLaunch, routeSearchParams, initialSearchLabelId } = getSearchLaunch();

  const closeSearchPalette = useCallback(() => {
    setSearchLaunch(null);
    setIsSearchOpen(false);
  }, []);

  useEffect(() => {
    if (!isSearchOpen) return undefined;
    // Allow Escape while the search panel chunk is still loading.
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing
          || document.querySelector('[data-workspace-search-dialog]')) return;
      event.preventDefault();
      event.stopPropagation();
      closeSearchPalette();
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [closeSearchPalette, isSearchOpen]);

  const openSettings = useCallback(async (tab = 'account') => {
    const active = document.activeElement;
    const trigger = isAccountMenuOpen ? accountTriggerRef.current : active;
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
    const currentSettingsTab = getSettingsTabFromPath();
    if (!currentSettingsTab) {
      const sourcePath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      lastBoardPathRef.current = filePreviewReturnPath || (isFilePreviewPath()
        ? (sharedBoardMode
          ? getSharedBoardPath(currentBoardId)
          : getBoardPathForId(currentBoardId, breadcrumbs[breadcrumbs.length - 1]?.title, homeBoardId))
        : window.location.pathname === '/'
          ? getBoardPathForId('home', undefined, homeBoardId)
          : sourcePath);
    }

    dismissFilePreviewForNavigation();
    const nextPath = (settingsTabToPath as any)[tab] || settingsTabToPath.account;
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setRefreshMessage('');
    setSettingsTab(tab);
    settingsTriggerRef.current = trigger instanceof HTMLElement && trigger !== document.body ? trigger : accountTriggerRef.current;
    setIsSettingsOpen(true);
    setIsAccountMenuOpen(false);
    return true;
  }, [breadcrumbs, currentBoardId, dismissFilePreviewForNavigation, filePreviewReturnPath, homeBoardId, isAccountMenuOpen, isEditorNavigationCurrent, prepareEditorNavigationTicket, recordCommittedLocation, setRefreshMessage, sharedBoardMode]);

  const changeSettingsTab = useCallback(async (tab: any) => {
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
    const nextPath = (settingsTabToPath as any)[tab] || settingsTabToPath.account;
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setSettingsTab(tab);
    setRefreshMessage('');
    return true;
  }, [isEditorNavigationCurrent, prepareEditorNavigationTicket, recordCommittedLocation, setRefreshMessage]);

  const closeSettings = useCallback(async () => {
    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket)) return false;
    pushWorkspaceHistoryEntry(lastBoardPathRef.current || getBoardPathForId(currentBoardId, undefined, homeBoardId));
    recordCommittedLocation();
    setIsSettingsOpen(false);
    setRefreshMessage('');
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        const opener = settingsTriggerRef.current;
        (opener?.isConnected ? opener : accountTriggerRef.current)?.focus({ preventScroll: true });
      }
    });
    return true;
  }, [currentBoardId, homeBoardId, isEditorNavigationCurrent, prepareEditorNavigationTicket, recordCommittedLocation, setRefreshMessage]);

  const backgroundScope = (() => `${itemPresentationActorIdentity || ''}\u0000${coordinatorBoardKey}\u0000${stableBoardId}`)();
  useLayoutEffect(() => {
    if (backgroundQueueRef.current?.scope !== backgroundScope) {
      backgroundQueueRef.current = null;
      // Discard a draft when leaving its board, before the next board paints.
      setBoardBackgroundDraft(null);
    }
  }, [backgroundScope]);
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
  const startDrawing = useCallback(() => setDrawingMode({ tool: 'pen', itemId: null, strokes: [] }), [setDrawingMode]);
  const { open: pickDrawingColor, cancel: cancelDrawingColorPick } = useDrawingEyeDropper(
    drawingMode && canWriteLoadedBoard && !presentationActive
      ? JSON.stringify([boardIdentity, drawingMode.itemId, drawingMode.columnId, drawingMode.tool]) : null,
    color => changeDrawingBrush((current: any) => current.color === color
      ? current : { ...current, color, previousColor: current.color }, 'color'),
    setItemActionNotice
  );
  const discardDrawing = useCallback(() => {
    cancelDrawingPathRef.current?.();
    setDrawingMode(null);
  }, [setDrawingMode]);

  const saveDrawing = useCallback(() => {
    if (!drawingMode) return;

    const drawingConflict = () => {
      setItemActionNotice('The drawing target changed while you were editing. Your draft is still open. Discard it before editing the latest target.');
    };
    const getCurrentTargetGeometry = () => {
      if (!drawingMode.columnId) return null;
      const board: any = boardRef.current;
      if (!board) return null;
      const cardElement = [...board.querySelectorAll('[data-column-card-id]')]
        .find(element => element.getAttribute('data-column-card-id') === drawingMode.itemId);
      if (!cardElement) return null;
      const boardRect = board.getBoundingClientRect();
      const cardRect = cardElement.getBoundingClientRect();
      const scale = transform?.scale || 1;
      return {
        origin: {
          x: (cardRect.left - boardRect.left - (transform?.x || 0)) / scale,
          y: (cardRect.top - boardRect.top - (transform?.y || 0)) / scale
        },
        size: { width: cardRect.width / scale, height: cardRect.height / scale }
      };
    };

    if (drawingMode.itemId) {
      const targetSnapshot = drawingMode.targetSnapshot;
      const nestedGeometry = getCurrentTargetGeometry();
      let conflict = false;
      let invalid = false;
      let applied = false;
      const mutateTarget = (previous: any, target: any, drawingStrokes: any) => {
        if (drawingStrokes.length === 0) {
          if (drawingMode.columnId) {
            applied = true;
            return keepSectionRenderableArrows(previous.map((item: any) => item.id === drawingMode.columnId
              ? { ...item, data: { ...item.data, cards: (item.data.cards || []).filter((card: any) => card.id !== drawingMode.itemId) } }
              : item));
          }
          applied = true;
          return removeItems(previous, [drawingMode.itemId]);
        }

        const crop = getAnnotationCrop(drawingStrokes, gridSize);
        if (!crop) { invalid = true; return previous; }
        applied = true;
        if (drawingMode.columnId) {
          return previous.map((item: any) => item.id === drawingMode.columnId
            ? { ...item, data: { ...item.data, cards: (item.data.cards || []).map((card: any) => card.id === drawingMode.itemId
                ? { ...card, type: 'draw', data: createAnnotationData(drawingStrokes, crop, target.data) }
                : card) } }
            : item);
        }
        return previous.map((item: any) => item.id === drawingMode.itemId
          ? { ...item, x: crop.left, y: crop.top, data: createAnnotationData(drawingStrokes, crop, target.data) }
          : item);
      };

      if (drawingMode.columnId) {
        updateAllItemsForCurrentScope((previous: any) => {
          const column = previous.find((item: any) => item.id === drawingMode.columnId && item.type === 'column');
          const target = column?.data?.cards?.find((card: any) => card.id === drawingMode.itemId && card.type === 'draw');
          if (!target || !nestedGeometry || !matchesDrawingTargetSnapshot(targetSnapshot, target, {
            containerId: drawingMode.columnId,
            size: nestedGeometry.size
          })) {
            conflict = true;
            return previous;
          }
          const dx = nestedGeometry.origin.x - targetSnapshot.origin.x;
          const dy = nestedGeometry.origin.y - targetSnapshot.origin.y;
          return mutateTarget(previous, target, translateDrawingStrokes(drawingMode.strokes, dx, dy));
        });
      } else {
        setAllItems((previous: any) => {
          const target = previous.find((item: any) => item.id === drawingMode.itemId && item.type === 'draw');
          if (!target || !matchesDrawingTargetSnapshot(targetSnapshot, target, {
            size: getSavedItemDimensions(target)
          })) {
            conflict = true;
            return previous;
          }
          const dx = (target.x ?? 0) - targetSnapshot.origin.x;
          const dy = (target.y ?? 0) - targetSnapshot.origin.y;
          return mutateTarget(previous, target, translateDrawingStrokes(drawingMode.strokes, dx, dy));
        });
      }
      if (conflict) {
        drawingConflict();
        return;
      }
      if (invalid) {
        setItemActionNotice('The drawing could not be saved. Your draft is still open.');
        return;
      }
      if (!applied) {
        setItemActionNotice('The drawing could not be saved. Your draft is still open.');
        return;
      }
    } else if (drawingMode.strokes.length > 0) {
      const createdAt = Date.now();
      const newItems = groupAnnotationStrokes(drawingMode.strokes, gridSize).map(({ strokes, crop }: any) => ({
        id: createId(), type: 'draw', x: crop.left, y: crop.top,
        data: createAnnotationData(strokes, crop, { createdAt })
      }));
      if (newItems.length) {
        if (setItems((prev: any) => [...prev, ...newItems]) === false) {
          setItemActionNotice('The drawing could not be saved. Your draft is still open.');
          return;
        }
        setSelectedItemIds(newItems.map(item => item.id));
      }
    }
    setDrawingMode(null);
  }, [boardRef, drawingMode, gridSize, setAllItems, setItemActionNotice, setItems, setSelectedItemIds, setDrawingMode, transform, updateAllItemsForCurrentScope]);

  useEffect(() => {
    if (!drawingMode || isTrashOpen) return;
    const isArrowKey = (key: any) => ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key);
    const isIgnoredKeyEvent = (e: any) => isKeyboardShortcutsOpen || e.defaultPrevented
      || (e.repeat && !(drawingMode.tool === 'select' && isArrowKey(e.key))) || e.isComposing || e.keyCode === 229;
    const isOverlayOpen = () => isSettingsOpen || sharedModalOpen || isSearchOpen || isTrashOpen || isNotificationsOpen
      || isFilePreviewPath() || filePreviewOverlayOpen || boardTemplates.open || isAccountMenuOpen || isMoreToolbarOpen
      || contextMenu.visible || presentationActive || presentationFocusItem;
    const handleHistoryAndSaveKeys = (e: any, modifier: boolean) => {
      const key = e.key.toLowerCase();
      const undoShortcut = modifier && !e.shiftKey && key === 'z';
      const redoShortcut = modifier && ((e.shiftKey && key === 'z') || (!e.shiftKey && key === 'y'));
      if (undoShortcut || redoShortcut) {
        e.preventDefault();
        cancelDrawingPathRef.current?.();
        if (redoShortcut) redoDrawing();
        else undoDrawing();
        return true;
      }
      if (modifier && !e.shiftKey && key === 's') {
        e.preventDefault();
        saveDrawing();
        return true;
      }
      return false;
    };
    const handleEscapeKey = (e: any) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
      e.preventDefault();
      if (cancelDrawingColorPick()) return true;
      if (drawingMode.tool === 'select' && drawingMode.selectedStrokeIds?.length) setDrawingMode((current: any) => current ? { ...current, selectedStrokeIds: [] } : current);
      else if (drawingMode.popup) setDrawingMode((current: any) => current ? { ...current, popup: null } : current);
      else discardDrawing();
      return true;
    };
    const handleSelectionKeys = (e: any, modifier: boolean) => {
      if (drawingMode.tool !== 'select' || e.altKey) return false;
      const ids = drawingMode.selectedStrokeIds || [];
      if (modifier && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setDrawingMode((current: any) => current ? { ...current, selectedStrokeIds: current.strokes.map((stroke: any) => stroke.id) } : current);
        return true;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        setDrawingMode((current: any) => current ? { ...current, strokes: current.strokes.filter((stroke: any) => !ids.includes(stroke.id)), selectedStrokeIds: [] } : current);
        return true;
      }
      const offsets: Record<string, any> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (!offsets[e.key]) return false;
      e.preventDefault();
      if (ids.length) setDrawingMode((current: any) => {
        if (!current) return current;
        const [dx, dy] = offsets[e.key];
        const amount = e.shiftKey ? 10 : 1;
        const strokes = modifier && e.shiftKey && dy
          ? reorderSelectedStrokes(current.strokes, ids, dy < 0)
          : translateSelectedStrokes(current.strokes, ids, dx * amount, dy * amount);
        return { ...current, strokes };
      });
      return true;
    };
    const drawingToolForKey = (key: string, size: any) => {
      if (['s', 'v'].includes(key)) return 'select';
      if (key === 'e') return 'eraser';
      return size || ['d', 'm', 'b'].includes(key) ? 'pen' : null;
    };
    const handleToolKeys = (e: any) => {
      const key = e.key.toLowerCase();
      if (key === 'c' && drawingMode.tool === 'pen') {
        e.preventDefault();
        setDrawingMode((current: any) => current ? { ...current, popup: current.popup === 'color' ? null : 'color' } : current);
        return;
      }
      if (key === 'i' && e.isTrusted && pickDrawingColor()) {
        e.preventDefault();
        return;
      }
      if (key === 'x') {
        e.preventDefault();
        changeDrawingBrush((current: any) => ({ ...current, color: current.previousColor, previousColor: current.color }), 'color');
        return;
      }
      const size = ({ 1: 4, 2: 8, 3: 16, 4: 32 } as any)[key];
      const tool = drawingToolForKey(key, size);
      if (tool) {
        e.preventDefault();
        if (size) changeDrawingBrush((current: any) => ({ ...current, size }), 'size');
        setDrawingMode((current: any) => current ? { ...current, tool, popup: null, selectedStrokeIds: [], selectionMarquee: false } : current);
      }
    };
    const handleDrawKeys = (e: any) => {
      if (isIgnoredKeyEvent(e) || isOverlayOpen()) return;
      if (isCanvasNavigationEditorOrOverlayTarget(e.target)
          || isCanvasNavigationEditorOrOverlayTarget(document.activeElement)) return;

      const modifier = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (handleHistoryAndSaveKeys(e, modifier) || handleEscapeKey(e) || handleSelectionKeys(e, modifier)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      handleToolKeys(e);
    };
    window.addEventListener('keydown', handleDrawKeys);
    return () => window.removeEventListener('keydown', handleDrawKeys);
  }, [drawingMode, saveDrawing, discardDrawing, undoDrawing, redoDrawing, isTrashOpen, isKeyboardShortcutsOpen, isSettingsOpen, sharedModalOpen, isSearchOpen, isNotificationsOpen,
    filePreviewOverlayOpen, boardTemplates.open, isAccountMenuOpen, isMoreToolbarOpen, contextMenu.visible,
    presentationActive, presentationFocusItem, setDrawingMode, changeDrawingBrush, pickDrawingColor, cancelDrawingColorPick]);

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
    drawingToolbarHidden,
    toWorld,
    getItemSize,
    findItemAt,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    isTouchDragActive,
    cancelCurrentDrawingPath,
    handlePointerLeave,
    handleSpacePanPointerDown,
    isSpacePressed,
    suppressSpacePanClick,
    suppressSpacePanDoubleClick,
    handleItemPointerDown,
    handleUnsortedItemPointerDown,
    handleCardPointerDown,
    handleResizePointerDown,
    handleLinkPointerDown,
    handleArrowCurvePointerDown,
    handleArrowAnchorPointerDown,
    handleArrowMovePointerDown,
    finishDragForBoardTransfer
  } = usePointerInteractions({
    dragState,
    setDraggedIds,
    setDraggedColumnCard,
    setDraggedTodoTask,
    setDragVisualInput,
    beginContentInteraction,
    endContentInteraction,
    canInteract: (() => Boolean(authState && authState !== false && boardLoaded && !isReadOnly && !isTrashOpen))(),
    canSelectItems,
    canNavigate: canNavigateCanvas,
    boardRef,
    panByDragEdge,
    liveStrokeRef,
    liveLinkRef,
    livePointsRef,
    items: presentationPointerItems,
    allItems,
    boardIdentity,
    stateRef,
    restoreInteractionItems,
    extendInteractionRollbackItems,
    boardKey: coordinatorBoardKey,
    actorKey: itemPresentationActorIdentity,
    getItemDimensions,
    columnLineCache,
    setItems,
    setAllItems,
    selectedItemIds,
    nestedSelection,
    setSelectedItemIds,
    setNestedSelection,
    setSelectionTargets,
    marqueeRef, setMarqueeHits,
    geometryVersion,
    transform,
    setTransform,
    drawingMode,
    setDrawingMode,
    captureDrawingHistory,
    restoreDrawingHistory,
    brushSettings,
    inkEffect: userSettings.inkEffect === true,
    adaptStrokeColor: adapt,
    contextMenu,
    closeContextMenu,
    setEditingItemId,
    setCursorMode,
    isDraggingOverTrash,
    setIsDraggingOverTrash,
    isDraggingOverUnsorted,
    isUnsortedOpen,
    setIsDraggingOverUnsorted,
    setUnsortedItemDropPreview,
    moveItemsToUnsorted,
    revealUnsortedDrop,
    setDropTargetColumnId,
    gridSize,
    interfaceScale,
    snapToGrid,
    deleteItems,
    cloneForDrag: copyCommands.cloneForDrag,
    commentActions,
    imageReplacementDrop,
    boardItemDrop,
    onDrawingPathStart: liveDrawing.onPathStart,
    onDrawingPathUpdate: liveDrawing.onPathUpdate,
    onDrawingPathEnd: liveDrawing.onPathEnd,
    onDrawingPathCancel: liveDrawing.onPathCancel,
    onDragEnd: handleItemDragEnd
  });
  useLayoutEffect(() => {
    cancelDrawingPathRef.current = cancelCurrentDrawingPath;
    finishDragForBoardTransferRef.current = finishDragForBoardTransfer;
  }, [cancelCurrentDrawingPath, finishDragForBoardTransfer]);

  useCrossBoardDragListeners({
    crossBoard,
    boardKey: coordinatorBoardKey,
    stateRef,
    clearBoardItemDrop,
    hoverBoardItemDrop,
    dropBoardItemDrop,
    panByDragEdge,
    moveToBoard,
    setIsDraggingOverUnsorted,
    setUnsortedItemDropPreview,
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
  const showItemContextMenu = useCallback((e: any, item: any, isSelected: any) => {
    if (isReadOnly && !opensInReadOnlyBoard(item?.type)) return;
    e.preventDefault();
    e.stopPropagation();
    clearAttachedThreadSelection();
    const selection = stateRef.current?.nestedSelection;
    const targets = getSelectionTargets(selection);
    const nestedGroup = targets.length > 1 && targets.some(target => target.columnId === null && target.cardId === item.id) ? selection : null;
    if (!nestedGroup) {
      setNestedSelection(null);
      if (!isSelected || selection) setSelectedItemIds([item.id]);
    }
    setContextMenu({ visible: true, x: e.clientX, y: e.clientY, fromPoint: true, pointerOpened: e.button === 2, itemId: item.id, columnId: null, nestedGroup });
  }, [clearAttachedThreadSelection, isReadOnly]);

  // --- CONTEXT MENU ACTIONS ---
  const {
    createFromContextMenu,
    selectAllItems,
    sendSelectionToFront,
    sendSelectionToBack,
    moveSelectionForward,
    moveSelectionBackward,
    nudgeSelection,
    duplicateSelection,
    deleteSelection,
    copySelection,
    cutSelection,
    renameItem,
    toggleLockSelection,
    connectSelectionWithLines,
    groupSelectionIntoColumn,
    createShortcut
  } = useItemActions({
    items,
    allItems,
    setItems,
    setAllItems,
    selectedItemIds,
    setSelectedItemIds,
    setEditingItemId,
    contextMenu,
    closeContextMenu,
    gridSize,
    snapToGrid,
    toWorld,
    deleteItems,
    copyCommands,
    stateRef,
    boardRef,
    transform,
    getItemDimensions,
    columnLineCache,
    interfaceScale,
    boardKey: coordinatorBoardKey,
    actorKey: itemPresentationActorIdentity,
    boardLoaded: currentBoardLoaded,
    readOnly: isReadOnly,
    onNotice: setItemActionNotice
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
  const applyBoardHistory = useCallback((start: () => boolean) => {
    if (drawingMode) return false;
    if (!runRowHistory(start)) return;
    setSelectedItemIds([]);
    setAttachedThreadSelection(null);
    setEditingItemId(null);
  }, [drawingMode, runRowHistory]);
  const handleUndo = useCallback(() => applyBoardHistory(undo), [applyBoardHistory, undo]);
  const handleRedo = useCallback(() => applyBoardHistory(redo), [applyBoardHistory, redo]);
  useBoardKeyboardShortcuts({
    stateRef: keyboardStateRef,
    clipboardRef,
    copyCommands,
    tryPasteTrash: trashClipboard.canPaste ? trashClipboard.tryPaste : undefined,
    deleteItems,
    onNotice: setItemActionNotice,
    deleteAttachedThread: deleteSelectedAttachedThread,
    setSelectedItemIds,
    setNestedSelection,
    deleteNestedCard,
    setEditingItemId,
    closeContextMenu,
    moveSelectionForward,
    moveSelectionBackward,
    nudgeSelection,
    reorderRows,
    dragState,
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
    dragState,
    resetZoomTo100,
    startPresentation,
    stopPresentation,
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
    activeEditor,
    activeEditorMode,
    activeEditorActions,
    enabled: (() => Boolean(authState && authState !== false && boardLoaded && !isReadOnly))(),
    disabled: getAddAnotherItemDisabled(),
    stateRef,
    keyboardStateRef,
    dragState,
    prepareEditorNavigationTicket,
    isEditorNavigationCurrent,
    getItemSize,
    setAllItems,
    setSelectedItemIds,
    setNestedSelection,
    setEditingItemId,
    setIsUnsortedOpen,
    onNotice: setItemActionNotice
  });

  const { openBoardInNewTab, openBoardInNewWindow, copyBoardLink } = useBoardReferenceActions({
    stateRef, prepareBoardNavigation, onNotice: setItemActionNotice, onClose: closeContextMenu
  });
  const handleBoardReferenceGesture = useCallback((item: any, event: any, phase: any) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest('input, textarea, select, a, [contenteditable="true"], [contenteditable="plaintext-only"], [data-note-toolbar], [data-board-reference-ignore], button:not([data-board-reference-item])')) return false;
    const command = event.ctrlKey || event.metaKey;
    if (!command) return false;

    if (phase === 'click') {
      event.preventDefault();
      event.stopPropagation();
      if (event.altKey && event.detail === 1) void openBoardInNewWindow(item);
      return true;
    }

    if (phase === 'doubleClick') {
      event.preventDefault();
      event.stopPropagation();
      if (!event.altKey) void openBoardInNewTab(item);
      return true;
    }
    return false;
  }, [openBoardInNewTab, openBoardInNewWindow]);
  const convertColumn = useColumnConversion({
    boardScope: boardIdentity, stateRef, operationCoordinator, prepareNavigation: prepareEditorNavigationTicket,
    isNavigationCurrent: isEditorNavigationCurrent, onClose: closeContextMenu, onNotice: setItemActionNotice,
    onConverted: useCallback((id: any) => {
      setSelectedItemIds([id]);
      setEditingItemId(null);
      setNestedSelection(null);
    }, [])
  });
  const convertNoteOrDocument = useCallback(async (item: any) => {
    const source: any = stateRef.current;
    if (!source || source.isReadOnly || !['note', 'document'].includes(item?.type) || !item.id) return false;
    const { actorIdentity, boardKey } = source;
    const targetType = item.type === 'note' ? 'document' : 'note';
    closeContextMenu();
    const ticket = await prepareEditorNavigationTicket();
    const isCurrent = () => Boolean(ticket && isEditorNavigationCurrent(ticket)
      && stateRef.current?.actorIdentity === actorIdentity
      && stateRef.current?.boardKey === boardKey
      && stateRef.current?.boardLoaded && stateRef.current?.loadedBoardKey === boardKey);
    if (!isCurrent()) return false;
    try {
      await operationCoordinator.convertNote(boardKey, item.id, targetType, { isCurrent });
      return true;
    } catch (error: any) {
      if (isCurrent()) setItemActionNotice(error.message || 'The item could not be converted.');
      return false;
    }
  }, [closeContextMenu, isEditorNavigationCurrent, operationCoordinator, prepareEditorNavigationTicket, stateRef]);

  const getBoardTemplateState = useCallback(async (targetBoardId: any) => {
    const source: any = stateRef.current;
    if (!source || source.namespace !== 'owner' || source.accessRole !== 'owner' || source.isReadOnly
        || typeof targetBoardId !== 'string') return null;
    const { actorIdentity, boardKey } = source;
    const isCurrent = () => stateRef.current?.actorIdentity === actorIdentity
      && stateRef.current?.boardKey === boardKey
      && stateRef.current?.boardLoaded && stateRef.current?.loadedBoardKey === boardKey;
    try { return await operationCoordinator.getBoardTemplateState(boardKey, targetBoardId, { isCurrent }); }
    catch { return null; }
  }, [operationCoordinator, stateRef]);

  const setBoardTemplate = useCallback(async (targetBoardId: any, isTemplate: any, expectedCurrent: any) => {
    const source: any = stateRef.current;
    if (!source || source.namespace !== 'owner' || source.accessRole !== 'owner' || source.isReadOnly
        || typeof targetBoardId !== 'string') return false;
    const { actorIdentity, boardKey } = source;
    closeContextMenu();
    const ticket = await prepareEditorNavigationTicket();
    const isCurrent = () => Boolean(ticket && isEditorNavigationCurrent(ticket)
      && stateRef.current?.actorIdentity === actorIdentity
      && stateRef.current?.boardKey === boardKey
      && stateRef.current?.boardLoaded && stateRef.current?.loadedBoardKey === boardKey);
    if (!isCurrent()) return false;
    try {
      await operationCoordinator.setBoardTemplate(boardKey, targetBoardId, isTemplate, { isCurrent, expectedCurrent });
      return true;
    } catch (error: any) {
      if (isCurrent()) setItemActionNotice(error.message || 'The board template status could not be changed.');
      return false;
    }
  }, [closeContextMenu, isEditorNavigationCurrent, operationCoordinator, prepareEditorNavigationTicket, setItemActionNotice, stateRef]);

  const createDocumentFromSidebar = useCallback(async () => {
    const source: any = stateRef.current;
    if (!source || source.isReadOnly || isReadOnly || !boardLoaded || !source.boardLoaded
        || source.loadedBoardKey !== source.boardKey) return false;
    const { actorIdentity, boardKey } = source;
    const ticket = await prepareEditorNavigationTicket();
    const isCurrent = () => Boolean(ticket && isEditorNavigationCurrent(ticket)
      && stateRef.current?.actorIdentity === actorIdentity
      && stateRef.current?.boardKey === boardKey
      && stateRef.current?.loadedBoardKey === boardKey
      && stateRef.current?.boardLoaded && !stateRef.current?.isReadOnly);
    if (!isCurrent()) return false;

    const id = createId();
    const item = {
      id,
      type: 'document',
      section: SECTION_UNSORTED,
      x: 0,
      y: 0,
      data: { ...toolRegistry.document.getInitialData(), createdAt: Date.now() }
    };
    setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.actorIdentity !== actorIdentity || current.boardKey !== boardKey
          || current.loadedBoardKey !== boardKey || current.isReadOnly || !current.boardLoaded) return previous;
      return [item, ...previous];
    });
    setIsUnsortedOpen(true);

    try {
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (!isCurrent()) return false;
      await operationCoordinator.flush();
      if (!isCurrent()) return false;
      const savedBoard = operationCoordinator.getBoard(boardKey);
      const savedItem = findWorkspaceItem(savedBoard?.payload?.items, id);
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending || savedItem?.type !== 'document') {
        throw new Error(operationCoordinator.error || 'Save the new document before opening it.');
      }
      return await (filePreviewNavigationRef.current?.openFile(savedItem) || false);
    } catch (error: any) {
      if (isCurrent()) setItemActionNotice(error?.message || 'The new document could not be opened.');
      return false;
    }
  }, [boardLoaded, isEditorNavigationCurrent, isReadOnly, operationCoordinator, prepareEditorNavigationTicket, setAllItems, setIsUnsortedOpen, stateRef]);

  const githubRefreshUrls = useMemo(() => {
    const urls = new Set<string>();
    if (githubCanEdit) {
      for (const item of allItems) {
        updateGitCardItem(item, (_git, url) => {
          if (urls.size < 15) urls.add(url);
          return undefined;
        }, true);
        if (urls.size === 15) break;
      }
    }
    return [...urls];
  }, [allItems, githubCanEdit]);

  const refreshBoardGitHub = async () => {
    const { results, failed } = await api.post(refreshGitBatchPath, { urls: githubRefreshUrls });
    const requested = new Set(githubRefreshUrls);
    const refreshed = new Set<string>();
    const accepted = setAllItems((previous: any[]) => {
      const current = stateRef.current;
      if (!current?.boardLoaded || !current.canWriteBoardItems || current.isReadOnly
        || current.boardKey !== coordinatorBoardKey || current.loadedBoardKey !== coordinatorBoardKey
        || current.actorIdentity !== itemPresentationActorIdentity) return previous;

      const encoder = new TextEncoder();
      return previous.map(item => {
        const itemUrls = new Set<string>();
        const updated = updateGitCardItem(item, (stored, url) => {
          const git = requested.has(url) ? results?.[url] : undefined;
          if (!isValidGitCardData(git) || Date.parse(stored.syncedAt) > Date.parse(git.syncedAt)) return;
          itemUrls.add(url);
          return git;
        }, true);
        if (updated === item || encoder.encode(JSON.stringify(updated.data)).byteLength > MAX_ITEM_DATA_BYTES) return item;
        for (const url of itemUrls) refreshed.add(url);
        return updated;
      });
    });
    if (accepted === false || stateRef.current?.boardKey !== coordinatorBoardKey
      || stateRef.current?.actorIdentity !== itemPresentationActorIdentity) throw new Error('The board is unavailable.');
    return { refreshed: refreshed.size, failed };
  };

  const addGitHubItems = (previews: GitHubLinkPreview[], columnTitle?: string) => {
    const current = stateRef.current;
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || !current?.boardLoaded || current.isReadOnly || current.actorId !== authState?.userId
      || current.boardKey !== coordinatorBoardKey || current.loadedBoardKey !== coordinatorBoardKey) return 0;

    const createdAt = Date.now();
    const cards = previews.slice(0, 25).map(preview => ({
      id: createId(),
      type: 'link' as const,
      data: {
        ...applyLinkPreviewMetadata(toolRegistry.link.getInitialData(), normalizeLinkPreviewResult(preview)),
        createdAt
      }
    }));
    if (!cards.length) return 0;
    const item = columnTitle === undefined ? cards[0] : {
      id: createId(),
      type: 'column' as const,
      data: { ...toolRegistry.column.getInitialData(), title: columnTitle, createdAt, cards }
    };
    if (item.type === 'column') {
      const encoder = new TextEncoder();
      while (cards.length && encoder.encode(JSON.stringify(item.data)).byteLength > MAX_ITEM_DATA_BYTES) cards.pop();
    }
    if (!cards.length) return 0;
    const camera = current.transform;
    const dimensions = getItemDimensions(item);
    const x = (rect.width / 2 - camera.x) / camera.scale - dimensions.width / 2;
    const y = (rect.height / 2 - camera.y) / camera.scale - dimensions.height / 2;
    const added = setAllItems((previous: any) => [...previous, {
      ...item, section: SECTION_CANVAS, x: current.snapToGrid(x), y: current.snapToGrid(y)
    }]);
    return added === false ? 0 : cards.length;
  };

  type ToolbarCreation = ToolbarCreationSession & { onCreated?: () => void };
  const getDropCreation = useCallback((rawType: string, suppliedData: unknown, captured?: ToolbarCreation): ToolbarCreation | null => {
    const session = toolbarDragStateRef.current;
    return captured ?? (session?.type === rawType ? session.creation as ToolbarCreation : createToolbarSession(rawType, suppliedData));
  }, []);

  function getToolbarDestination(current: any) {
    return { locale: current.locale, createdAt: current.createdAt, palette: current.defaultColorPalette,
      items: current.allItems || current.items };
  }

  const createUnsortedItemFromToolbar = useCallback((
    rawType: string, beforeId: any = null, suppliedColorData: any = null,
    { dataOverrides, selectOnCreate, reveal = true, focusEditor = true, creation: captured }: {
      dataOverrides?: Record<string, unknown>; selectOnCreate?: boolean; reveal?: boolean; focusEditor?: boolean; creation?: ToolbarCreation;
    } = {}
  ) => {
    if (!isSupportedUnsortedToolbarDrop(rawType)) return false;

    const source: any = stateRef.current;
    if (!source || source.isReadOnly || isReadOnly || !boardLoaded || !source.boardLoaded
        || source.loadedBoardKey !== source.boardKey) return false;
    const creation = getDropCreation(rawType, suppliedColorData, captured);
    if (!creation) return false;
    clearToolbarDrag();
    const { tool, type } = creation;

    const { actorIdentity, boardKey } = source;
    const id = createId();
    const item = {
      id,
      type,
      section: SECTION_UNSORTED,
      x: 0,
      y: 0,
      data: { ...toolbarDataForDestination(creation, getToolbarDestination(source), dataOverrides), createdAt: Date.now() }
    };

    const added = setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.actorIdentity !== actorIdentity || current.boardKey !== boardKey
          || current.loadedBoardKey !== boardKey || current.isReadOnly || !current.boardLoaded) return previous;
      const unsortedIndexes: any[] = [];
      previous.forEach((candidate: any, index: any) => {
        if (itemSection(candidate) === SECTION_UNSORTED) unsortedIndexes.push(index);
      });
      const beforeIndex = beforeId
        ? previous.findIndex((candidate: any) => candidate.id === beforeId && itemSection(candidate) === SECTION_UNSORTED)
        : -1;
      const insertAt = beforeIndex >= 0
        ? beforeIndex
        : unsortedIndexes.length ? unsortedIndexes[unsortedIndexes.length - 1] + 1 : 0;
      return [...previous.slice(0, insertAt), item, ...previous.slice(insertAt)];
    });
    if (added === false) return false;
    creation.onCreated?.();
    const select = selectOnCreate ?? tool.selectOnCreate;
    setIsUnsortedOpen(true);
    setNestedSelection(null);
    setSelectedItemIds(select ? [id] : []);
    setEditingItemId(select && tool.editOnCreate && focusEditor ? id : null);
    if (reveal) setUnsortedReveal({ boardKey, actor: actorIdentity, id });
    return true;
  }, [boardLoaded, clearToolbarDrag, getDropCreation, isReadOnly, setAllItems, setIsUnsortedOpen, setNestedSelection, setSelectedItemIds, stateRef]);

  type UnsortedToolbarColumn = { id: string; slot: ColumnDropSlot; createdAt: number };

  function createUnsortedColumnToolbarItem(rawType: string, target: UnsortedToolbarColumn, suppliedColorData: unknown, captured?: ToolbarCreation) {
    const current: any = stateRef.current;
    if (!canPlaceToolbarItem(current) || !isSupportedUnsortedToolbarDrop(rawType)) return;
    const creation = getDropCreation(rawType, suppliedColorData, captured);
    if (!creation || !canBeColumnCard(creation)) return;
    const destination = current.allItems.find((item: any) => item.id === target.id && isContainerItem(item)
      && itemSection(item) === SECTION_UNSORTED && !item.data?.locked);
    if (!destination) return;
    const data = toolbarDataForDestination(creation, getToolbarDestination(current));
    if (insertToolbarCardIntoColumn(destination, target.slot, creation.type, data, target.createdAt)) creation.onCreated?.();
  }

  const handleUnsortedBoardToolbarDrop = (itemId: any, rawType: any, beforeId: any = null, containerId: any = null,
    suppliedColorData: any = null, columnTarget: UnsortedToolbarColumn | null = null) => {
    const initial: any = stateRef.current;
    const creation = getDropCreation(rawType, suppliedColorData);
    if (!creation) return;
    const scope = captureDropSourceScope(initial);
    const reference = findWorkspaceItem(initial?.allItems, itemId);
    const targetId = getBoardReferenceId(reference);
    clearBoardDropHover();
    const fallback = () => {
      if (!isDropSourceScopeCurrent(stateRef.current, scope)) return;
      if (columnTarget) createUnsortedColumnToolbarItem(rawType, columnTarget, null, creation);
      else createUnsortedItemFromToolbar(rawType, beforeId, null, { creation });
    };
    void (async () => {
      const result = await boardReferenceToolbarDrop.prepareDrop({ itemId, boardId: targetId, rawType, containerId });
      if (!isDropSourceScopeCurrent(stateRef.current, scope)) return;
      if (result === 'ineligible') { fallback(); return; }
      if (result !== 'eligible') return;
      if (await boardReferenceToolbarDrop.createOnBoard({ itemId, boardId: targetId, rawType, containerId, creation })) creation.onCreated?.();
    })();
  };

  function canPlaceToolbarItem(current: any) {
    return !isReadOnly && boardLoaded && Boolean(current?.boardLoaded)
      && current.loadedBoardKey === current.boardKey && !current.isReadOnly;
  }

  function findToolbarDropColumn(type: string | null, worldX: number, worldY: number) {
    if (!type || !toolRegistry[type] || !canBeColumnCard({ type })) return null;
    return findItemAt(worldX, worldY, (item: any) => isContainerItem(item) && !item.data?.locked);
  }

  function insertToolbarCardIntoColumn(targetColumn: any, slot: ColumnDropSlot, type: string, initialData: Record<string, unknown>, createdAt: number) {
    const tool = toolRegistry[type];
    const section = itemSection(targetColumn);
    const collapsed = columnDisplay.getCollapsed(targetColumn);
    const dropSlot = collapsed ? COLLAPSED_COLUMN_DROP_SLOT : slot;
    const newCard = { id: createId(), type, data: { ...initialData, createdAt } };
    const added = setAllItems((prev: any[]) => {
      const destination = prev.find(item => item.id === targetColumn.id && item.type === 'column'
        && itemSection(item) === section && !item.data?.locked);
      if (!destination) return prev;
      return prev.map(item => item === destination
        ? { ...item, data: { ...item.data, cards: insertAtColumnDropSlot(item.data.cards || [], [newCard], dropSlot) } }
        : item);
    });
    if (!added) return;
    if (section === SECTION_UNSORTED && !dropSlot.prepend) revealUnsortedDrop(newCard.id, targetColumn.id);
    const selectCard = tool.selectOnCreate && !dropSlot.prepend;
    setSelectedItemIds([]);
    setNestedSelection(selectCard ? { columnId: targetColumn.id, cardId: newCard.id } : null);
    setEditingItemId(selectCard && tool.editOnCreate ? newCard.id : null);
    return true;
  }
  type ToolbarViewport = { minX: number; minY: number; maxX: number; maxY: number };

  function getToolbarClickPosition(origin: { x: number; y: number }, width: number, height: number, viewport: ToolbarViewport) {
    const minVisible = 48 / transform.scale;
    const step = canvasSettings.snapToGrid ? gridSize : 16 / transform.scale;
    const axis = (desired: number, size: number, lower: number, upper: number, spacing: number) => {
      const firstGridPoint = Math.ceil(lower / spacing) * spacing;
      const first = canvasSettings.snapToGrid && firstGridPoint <= upper ? firstGridPoint : lower;
      const fitSteps = Math.floor((upper - size - first) / spacing);
      const slots = Math.max(1, Math.floor((upper - Math.min(size, minVisible) - first) / spacing) + 1);
      const start = Math.max(0, Math.min(fitSteps, Math.round((desired - first) / spacing)));
      return { first, fitSteps, slots, start };
    };
    const searchStep = canvasSettings.snapToGrid ? step : 1 / transform.scale;
    const fitHorizontal = axis(origin.x, width, viewport.minX, viewport.maxX, searchStep);
    const fitVertical = axis(origin.y, height, viewport.minY, viewport.maxY, searchStep);

    if (fitHorizontal.fitSteps >= 0 && fitVertical.fitSteps >= 0) {
      function* measuredObstacles() {
        for (const item of items) {
          if (item.x >= viewport.maxX || item.y >= viewport.maxY) continue;
          const { w, h } = getItemSize(item);
          if (item.x + w <= viewport.minX || item.y + h <= viewport.minY) continue;
          yield { x: item.x, y: item.y, width: w, height: h };
        }
      }
      const clearPosition = findClearCanvasPosition(fitHorizontal, fitVertical, searchStep, width, height, measuredObstacles());
      if (clearPosition) return clearPosition;
    }

    const horizontal = axis(origin.x, width, viewport.minX, viewport.maxX, step);
    const vertical = axis(origin.y, height, viewport.minY, viewport.maxY, step);
    const occupied = new Set(items.map((item: any) => `${item.x}:${item.y}`));
    const start = horizontal.start * vertical.slots + vertical.start;
    const total = horizontal.slots * vertical.slots;
    const slotPosition = (slot: number) => ({
      x: horizontal.first + Math.floor(slot / vertical.slots) * step,
      y: vertical.first + (slot % vertical.slots) * step
    });
    for (let offset = 0; offset < Math.min(total, occupied.size + 1); offset += 1) {
      const point = slotPosition((start + offset) % total);
      if (!occupied.has(`${point.x}:${point.y}`)) return point;
    }
    return slotPosition(start);
  }

  function placeDefaultArrow(worldX: any, worldY: any, viewport?: ToolbarViewport) {
    const line = createDefaultLineGeometry({ x: worldX, y: worldY }, 10, snapToGrid);
    const position = viewport ? getToolbarClickPosition(line, line.endPoint.x - line.startPoint.x,
      line.startPoint.y - line.endPoint.y, viewport) : line;
    const { x, y } = position;
    const movePoint = (point: { x: number; y: number }) => ({ x: point.x + (x - line.x), y: point.y + (y - line.y) });
    const arrowId = createId();
    setDrawingMode(null);
    setItems((prev: any) => [...prev, {
      id: arrowId,
      type: 'arrow',
      x,
      y,
      data: {
        startId: null,
        startPoint: movePoint(line.startPoint),
        endId: null,
        endPoint: movePoint(line.endPoint),
        cpOffset: { x: 0, y: 0 }
      }
    }]);
    setSelectedItemIds([arrowId]);
  }
  const placeCanvasToolbarItem = (creation: ToolbarCreation, worldX: number, worldY: number, clientY: number | null,
    createdAt: number, viewport?: ToolbarViewport, hotspot?: { x: number; y: number }) => {
    const current: any = stateRef.current;
    if (!canPlaceToolbarItem(current)) return;
    const { type, tool } = creation;
    const initialData = toolbarDataForDestination(creation, getToolbarDestination(current));
    const { w: itemWidth, h: itemHeight } = getItemSize({ type, data: initialData });

    if (isArrowItem(creation)) {
      placeDefaultArrow(worldX, worldY, viewport);
      return;
    }

    const targetColumn = clientY === null ? null : findToolbarDropColumn(type, worldX, worldY);
    if (targetColumn && clientY !== null) {
      if (insertToolbarCardIntoColumn(targetColumn, getColumnDropSlot(boardRef.current, targetColumn.id, clientY), type, initialData, createdAt)) creation.onCreated?.();
      return;
    }

    const scale = current.transform.scale;
    const anchor = viewport ? { x: itemWidth * scale / 2, y: itemHeight * scale / 2 }
      : hotspot ?? getToolbarDragHotspot(type, itemWidth, itemHeight, scale);
    const origin = { x: worldX - anchor.x / scale, y: worldY - anchor.y / scale };
    const position = viewport ? getToolbarClickPosition(origin, itemWidth, itemHeight, viewport)
      : { x: snapToGrid(origin.x), y: snapToGrid(origin.y) };
    const newItem = { id: createId(), type, ...position, data: { ...initialData, createdAt } };
    if (!setItems((prev: any) => [...prev, newItem])) return;
    creation.onCreated?.();
    setNestedSelection(null);
    setSelectedItemIds(tool.selectOnCreate ? [newItem.id] : []);
    setEditingItemId(tool.selectOnCreate && tool.editOnCreate ? newItem.id : null);
  };

  const startToolbarCreation = (id: string): ToolbarCreation | null => {
    if (!toolbarUsesPalette(id)) return createToolbarSession(id);
    const cycleKey = `${stateRef.current?.actorIdentity || ''}\u0000${coordinatorBoardKey || ''}`;
    if (colorPaletteCycleRef.current.boardKey !== cycleKey) colorPaletteCycleRef.current = { boardKey: cycleKey, index: 0 };
    const palette = getDrawingPalette(coordinatorBoard?.payload?.createdAt, coordinatorBoard?.payload?.defaultColorPalette);
    const hex = palette[colorPaletteCycleRef.current.index % palette.length] || DEFAULT_COLOR_SWATCH_HEX;
    const creation = createToolbarSession(id, null, { hex, display: userSettings.preferredColorDisplay });
    if (!creation) return null;
    let advanced = false;
    return {
      ...creation,
      onCreated: () => {
        if (advanced || colorPaletteCycleRef.current.boardKey !== cycleKey) return;
        advanced = true;
        colorPaletteCycleRef.current.index += 1;
      }
    };
  };

  const createCardFromSidebar = (type: string, createdAt: number) => {
    if (!canPlaceToolbarItem(stateRef.current) || !boardRef.current || toolbarDragStateRef.current) return;
    const bounds = boardRef.current.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const { x, y } = toWorld({ clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2 });
    const padding = Math.min(8, bounds.width / 4, bounds.height / 4);
    const start = toWorld({ clientX: bounds.left + padding, clientY: bounds.top + padding });
    const end = toWorld({ clientX: bounds.right - padding, clientY: bounds.bottom - padding });
    const viewport = { minX: start.x, minY: start.y, maxX: end.x, maxY: end.y };
    const creation = startToolbarCreation(type);
    if (!creation) return;
    if (isUnsortedOpen) setIsUnsortedOpen(false);
    placeCanvasToolbarItem(creation, x, y, null, createdAt, viewport);
  };

  // --- DRAG & DROP FROM SIDEBAR ---
  const handleDragStart = (e: any, type: any) => {
    if (!canPlaceToolbarItem(stateRef.current)) {
      e.preventDefault();
      return;
    }
    boardReferenceToolbarDrop.clearPermissionCache();
    clearBoardDropHover();
    e.dataTransfer.setData('application/board-item', type);
    e.dataTransfer.effectAllowed = 'copy';
    const sourceBoardKey = coordinatorBoardKey;
    const creation = startToolbarCreation(type);
    if (!creation) {
      e.preventDefault();
      return;
    }
    const { dragData, previewSize } = creation;
    if (dragData) e.dataTransfer.setData(COLOR_SWATCH_DRAG_MIME, JSON.stringify(dragData));
    const scale = latestTransformRef.current.scale;
    const { w, h } = getItemSize(creation);
    const { width, height } = previewSize ?? { width: w, height: h };
    const hotspot = getToolbarDragHotspot(creation.type, width, height, scale);
    setToolbarDragSession({
      type, boardKey: sourceBoardKey, sourceBoardKey, token: createId(), actorIdentity: stateRef.current?.actorIdentity,
      authUserId: authState?.userId || null, hasNavigated: false, creation, hotspot
    });
    startToolbarDragPreview({ event: e.nativeEvent, type, fallbackType: creation.type, scale, hotspot, creationData: dragData });
  };
  const handleToolbarDragEnd = () => {
    commentToolbarDrop.clear();
    clearToolbarDrag();
    clearBoardDropHover();
    boardReferenceToolbarDrop.clearPermissionCache();
  };

  const handleDrop = (e: any) => {
    e.preventDefault();
    setDropTargetColumnId(null);
    clearBoardDropHover();

    if (Array.from(e.dataTransfer.types || []).includes(TRASH_DRAG_TYPE)) {
      void handleTrashRestoreDrop(e, SECTION_CANVAS);
      return;
    }

    if (e.dataTransfer.files?.length) {
      if (isReadOnly || !boardLoaded) return;
      const { x: worldX, y: worldY } = toWorld(e);
      uploadFiles(e.dataTransfer.files, { section: SECTION_CANVAS, x: worldX, y: worldY });
      return;
    }

    const dragType = e.dataTransfer.getData('application/board-item');
    if (!dragType) return;
    if (toolbarAcceptsCommentDrop(dragType) && commentToolbarDrop.drop(e, activeToolbarDragToken)) return;
    commentToolbarDrop.clear();
    const session = toolbarDragStateRef.current;
    const hotspot = session?.type === dragType ? session.hotspot : undefined;
    const creation = getDropCreation(dragType, readToolbarDragData(e.nativeEvent));
    if (!creation) return;
    const { x: worldX, y: worldY } = toWorld(e);
    const createdAt = performance.timeOrigin + e.timeStamp;
    const { clientY } = e;
    const targetReference = getBoardReferenceDropTarget(allItems, e.target, e.clientY);
    if (targetReference) {
      const { itemId, containerId } = targetReference;
      const targetId = getBoardReferenceId(targetReference.item);
      const scope = captureDropSourceScope(stateRef.current);
      const fallback = () => {
        if (isDropSourceScopeCurrent(stateRef.current, scope)) placeCanvasToolbarItem(creation, worldX, worldY, clientY, createdAt, undefined, hotspot);
      };
      void (async () => {
        const result = await boardReferenceToolbarDrop.prepareDrop({ itemId, boardId: targetId, rawType: dragType, containerId });
        if (!isDropSourceScopeCurrent(stateRef.current, scope)) return;
        if (result === 'ineligible') { fallback(); return; }
        if (result !== 'eligible') return;
        if (await boardReferenceToolbarDrop.createOnBoard({ itemId, boardId: targetId, rawType: dragType, containerId, creation })) creation.onCreated?.();
      })();
      return;
    }
    placeCanvasToolbarItem(creation, worldX, worldY, clientY, createdAt, undefined, hotspot);
  };

  const handleTrashRestoreDrop = async (event: any, section: any) => {
    event.preventDefault();
    event.stopPropagation();
    const gesture = takeTrashDragGesture(event.dataTransfer.getData(TRASH_DRAG_TYPE));
    if (!gesture || !isTrashDragSessionActive(gesture.sessionToken)) return false;
    const initial: any = stateRef.current;
    const matchesScope = (current: any) => Boolean(current
      && current.actorIdentity === gesture.actorIdentity
      && current.boardKey === gesture.targetBoardKey
      && current.stableBoardId === gesture.targetStableBoardId
      && current.namespace === gesture.targetNamespace
      && current.boardLoaded && current.loadedBoardKey === current.boardKey
      && !current.isReadOnly
      && isTrashDragSessionActive(gesture.sessionToken)
      && gesture.scopeKey === trashIdentity
      && isTrashOpen && canAccessTrash);
    if (!matchesScope(initial)) return false;
    const initialEntry: any = trashPanel.entries.find((entry: any) => entry?.id === gesture.entryId && entry.canDragRestore === true);
    if (!initialEntry || isArrowItem(initialEntry.item) || typeof trashPanel.onRestoreAt !== 'function') return false;

    const pointerWorld = toWorld(event);
    const scale = Math.max(0.01, initial.transform?.scale || 1);
    const dropX = initial.snapToGrid(pointerWorld.x - gesture.grabOffsetX / scale);
    const dropY = initial.snapToGrid(pointerWorld.y - gesture.grabOffsetY / scale);
    let target: any = { boardId: initial.stableBoardId, namespace: initial.namespace, section, x: dropX, y: dropY };
    if (section === SECTION_CANVAS && canBeColumnCard(initialEntry.item)) {
      const column = findItemAt(pointerWorld.x, pointerWorld.y, (item: any) => item.type === 'column');
      if (column) target = {
        ...target,
        containerId: column.id,
        position: Array.isArray(column.data?.cards) ? column.data.cards.length : 0
      };
    }

    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket) || !matchesScope(stateRef.current)) return false;
    const selectedEntry: any = trashPanel.entries.find((entry: any) => entry?.id === gesture.entryId && entry.canDragRestore === true);
    if (!selectedEntry || isArrowItem(selectedEntry.item)) return false;
    return trashPanel.onRestoreAt(selectedEntry.id, target);
  };

  const handleTrashRestoreDragOver = (event: any) => {
    if (!Array.from(event.dataTransfer.types || []).includes(TRASH_DRAG_TYPE) || isReadOnly || !boardLoaded) return false;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTargetColumnId(null);
    return true;
  };

  const updateCanvasToolbarHover = (event: { clientX: number; clientY: number; target: EventTarget | null }) => {
    const current = stateRef.current;
    const session = toolbarDragStateRef.current;
    if (!session || session.token !== activeToolbarDragToken || !canPlaceToolbarItem(current)) return;
    if (session.creation?.attachComment && commentToolbarDrop.hover(event, session.token)) {
      setDropTargetColumnId(null);
      clearBoardDropHover();
      return;
    }
    if (!session.creation?.attachComment) commentToolbarDrop.clear();

    const { x, y } = toWorld(event);
    const hoverColumn = findToolbarDropColumn(activeToolbarDropType, x, y);
    const hoverBoardReference = getBoardReferenceDropTarget(current.allItems, event.target, event.clientY);
    if (hoverBoardReference) {
      setDropTargetColumnId(null);
      const { itemId, containerId } = hoverBoardReference;
      const columnIndex = containerId && hoverColumn?.id === containerId
        ? getColumnDropSlot(boardRef.current, containerId, event.clientY).index
        : null;
      updateBoardDropHover(itemId, session.type, session.token, containerId, columnIndex);
      return;
    }
    clearBoardDropHover();
    setDropTargetColumnId(hoverColumn?.id ?? null,
      hoverColumn ? getColumnDropSlot(boardRef.current, hoverColumn.id, event.clientY).index : null);
  };

  const handleCanvasDragOver = (event: any) => {
    const types = Array.from(event.dataTransfer.types || []);
    const hasToolbarItem = !types.includes('Files') && !types.includes(TRASH_DRAG_TYPE)
      && types.includes('application/board-item') && nativeToolbarDragToken
      && canPlaceToolbarItem(stateRef.current);
    if (hasToolbarItem) {
      event.preventDefault();
      toolbarEdgeScroll.update(event.currentTarget, event, updateCanvasToolbarHover);
      if (activeToolbarDragType) {
        updateCanvasToolbarHover(event);
        return;
      }
    } else {
      toolbarEdgeScroll.stop(event.currentTarget);
      if (handleTrashRestoreDragOver(event)) { commentToolbarDrop.clear(); return; }
      if (types.includes('Files')) event.dataTransfer.dropEffect = 'copy';
    }
    event.preventDefault();
    commentToolbarDrop.clear();
    clearBoardDropHover();
    setDropTargetColumnId(null);
  };

  const handleCanvasDragLeave = (event: any) => {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node) {
      if (event.currentTarget.contains(nextTarget)) return;
      toolbarEdgeScroll.stop(event.currentTarget);
      const nextTargetReference = getBoardReferenceDropTarget(stateRef.current?.allItems, nextTarget, event.clientY);
      if (nextTargetReference && boardDropHoverRef.current.itemId === nextTargetReference.itemId
          && boardDropHoverRef.current.containerId === nextTargetReference.containerId) {
        setDropTargetColumnId(null);
        return;
      }
    } else {
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX >= bounds.left && event.clientX < bounds.right
          && event.clientY >= bounds.top && event.clientY < bounds.bottom) return;
    }
    toolbarEdgeScroll.stop(event.currentTarget);
    setDropTargetColumnId(null);
    commentToolbarDrop.clear();
    clearBoardDropHover();
  };

  const handleDoubleClick = (e: any) => {
    if (userSettings.doubleClickNotes === false) return;
    if (drawingMode) return;
    if (e.button !== 0) return;

    const { x: worldX, y: worldY } = toWorld(e);

    const noteTool = toolRegistry['note'];
    if (!noteTool) return;
    if (!canPlaceToolbarItem(stateRef.current) || findItemAt(worldX, worldY, (item: any) => !isArrowItem(item))) return;
    const initialData = noteTool.getInitialData();

    const newNoteId = createId();
    const newNote = {
      id: newNoteId,
      type: 'note',
      x: snapToGrid(worldX),
      y: snapToGrid(worldY),
      data: { ...initialData, createdAt: performance.timeOrigin + e.timeStamp }
    };

    if (!setItems((prev: any) => [...prev, newNote])) return;
    setNestedSelection(null);
    setSelectedItemIds([newNoteId]);
    setEditingItemId(noteTool.editOnCreate ? newNoteId : null);
  };

  const queueBoardBackground = (change: any) => {
    const scope = backgroundScope;
    const expectedActor = itemPresentationActorIdentity;
    const expectedKey = coordinatorBoardKey;
    const expectedId = stableBoardId;
    const isCurrent = () => {
      const current: any = stateRef.current;
      return Boolean(current && current.actorIdentity === expectedActor && current.boardKey === expectedKey
        && current.loadedBoardKey === expectedKey && current.stableBoardId === expectedId
        && current.boardLoaded);
    };
    if (!isCurrent() || stateRef.current?.isReadOnly) return;
    let queue: any = backgroundQueueRef.current;
    if (!queue || queue.scope !== scope || !queue.running) {
      queue = { scope, running: false, pending: false, background: coordinatorBoard?.payload?.background ?? null };
      backgroundQueueRef.current = queue;
    }
    queue.background = change(queue.background);
    queue.pending = true;
    setBoardBackgroundDraft({ scope, background: queue.background });
    if (queue.running) return;
    queue.running = true;
    void (async () => {
      try {
        while (queue.pending && isCurrent() && backgroundQueueRef.current === queue) {
          const background = queue.background;
          queue.pending = false;
          await operationCoordinator.setBoardBackground(expectedKey, background, { isCurrent });
        }
        if (backgroundQueueRef.current === queue) setBoardBackgroundDraft(null);
      } catch (error: any) {
        if (backgroundQueueRef.current === queue && isCurrent()) {
          setBoardBackgroundDraft(null);
          setItemActionNotice(error?.message || 'The board background could not be saved.');
        }
      } finally {
        queue.running = false;
      }
    })();
  };

  const setBoardBackgroundColor = (color: any) => queueBoardBackground((current: any) => ({ ...current, color }));
  const toggleDotGrid = () => queueBoardBackground((current: any) => {
    const resolved = resolveBoardBackground(current, { gridStyle: canvasSettings.gridStyle, color: null });
    return { ...current, showGrid: resolved.gridStyle === 'none' };
  });
  const resetBoardBackground = () => queueBoardBackground((): any => null);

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

  const renameTitleTriggerRef = useRef<HTMLButtonElement>(null);
  const canRenameCurrentBoard = !isHomeBoard && canWriteLoadedBoard && !drawingMode && !presentationActive;
  const renameBoardTitle = useBoardTitleRename({
    stateRef, coordinator: operationCoordinator, finishActiveEditor, refreshBoard,
    styleBoardTitle: applyBoardAutoStyleOnName, onNotice: setItemActionNotice
  });

  const canOpenUnsortedMenu = canWriteLoadedBoard && showUnsortedPanel && !drawingMode && !presentationActive;
  if (contextMenu.unsorted && (!canOpenUnsortedMenu || contextMenu.boardKey !== coordinatorBoardKey
      || contextMenu.actor !== itemPresentationActorIdentity)) {
    setContextMenu({ visible: false, x: 0, y: 0, itemId: null, columnId: null });
  }
  const showUnsortedMenu = (event: React.MouseEvent<HTMLElement>) => {
    if (!canOpenUnsortedMenu) return;
    event.preventDefault();
    event.stopPropagation();
    setContextMenu({
      visible: true, x: event.clientX, y: event.clientY, fromPoint: true, pointerOpened: event.button === 2,
      itemId: null, columnId: null, unsorted: true, boardKey: coordinatorBoardKey, actor: itemPresentationActorIdentity,
      creationFocusTarget: event.currentTarget
    });
  };

  const runUnsortedAction = async (action: () => void) => {
    closeContextMenu();
    const isCurrentUnsortedMenu = () => {
      const current: any = stateRef.current;
      return current?.boardKey === contextMenu.boardKey && current.actorIdentity === contextMenu.actor
        && current.canWriteBoardItems && !current.drawingMode && !current.presentationActive;
    };
    if (!isCurrentUnsortedMenu()) return;
    const ticket = await prepareEditorNavigationTicket();
    if (ticket && isEditorNavigationCurrent(ticket) && isCurrentUnsortedMenu()) action();
  };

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
