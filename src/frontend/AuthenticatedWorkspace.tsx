import { getFileImageFrameRatio, isValidImageAspectRatio } from '../shared/domain/fileImageFrame';
import { useWorkspacePresence } from './features/boards/useWorkspacePresence';
import ToolbarDragPreviews from './tools/ToolbarDragPreviews';
import { useToolbarDragPreview } from './tools/useToolbarDragPreview';
import { useToolbarDragEdgeScroll } from './tools/useToolbarDragEdgeScroll';
import { getToolbarDragHotspot, TOOLBAR_LINE_PREVIEW_SIZE } from './tools/toolbarDragHotspot';
import type { DraggedColumnCard, DraggedTodoTask, NestedSelection } from './tools/toolContext';
import { updateGitCardItem } from '../shared/domain/gitCardItems';
import { MAX_ITEM_DATA_BYTES } from '../shared/domain/limits';
import { isValidGitAttachments, isValidGitCardData } from '../shared/domain/gitCard';
import type { GitAttachment, GitHubLinkPreview } from '../shared/domain/gitCard';
import { applyLinkPreviewMetadata, normalizeLinkPreviewResult } from './tools/link/linkPreviewMetadata';
import { getCurrentSelectedLabelTargets, getSelectedColorTargets, getSelectedLinkTargets, useSelectionInspector } from './features/workspace/useSelectionInspector';
import { useWorkspaceFileFlows } from './features/workspace/useWorkspaceFileFlows';
import { useWorkspaceRouting } from './features/workspace/useWorkspaceRouting';
import DrawingWorkspaceShield from './components/DrawingWorkspaceShield';
import { useDrawingEyeDropper } from './hooks/useDrawingEyeDropper';
import { useDrawingSelectionSettings } from './hooks/useDrawingSelectionSettings';
import { translateSelectedStrokes, reorderSelectedStrokes } from './lib/drawingSelection';
import { getWorkspaceHistoryMarker, initializeWorkspaceHistoryEntry, pushWorkspaceHistoryEntry, replaceWorkspaceHistoryEntry, startWorkspaceHistorySession } from './lib/workspaceHistory';
import { DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON, getBoardTitle } from '../shared/domain/containerContent';
import { selectBoardAutoColor, selectBoardAutoIcon } from '../shared/domain/boardAutoColor';
import { resolveLabelLocale } from '../shared/domain/labelColor';
import { resolveBoardBackground } from '../shared/domain/boardBackground';
import  { lazy, Suspense, useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo, type KeyboardEvent } from 'react';
import TopBar from './components/TopBar';
import BoardHeader from './components/BoardHeader';
import BoardExportMenu from './features/exports/BoardExportMenu';
import AccountMenu from './components/AccountMenu';
import Sidebar from './components/Sidebar';
import DrawingToolbar from './components/DrawingToolbar';
import { getDrawingPalette } from './lib/drawingPalette';
import { createColorSwatchCaption, createColorSwatchData, getColorSwatchHex, isValidColorSwatchData, normalizeColorSwatchColor, parseColorSwatchValue } from '../shared/domain/colorSwatch';
import { getColorSwatchCaptionText } from '../shared/domain/itemText';
import { getLinkCaptionText } from '../shared/domain/linkContent';
import { getNoteText } from '../shared/domain/noteContent';
import { getTodoTaskText } from '../shared/domain/todoContent';
import { isDocumentDetailView } from '../shared/domain/documentContent';
import { canToggleLinkPreview, isLinkMediaOnlyPreferred, isLinkMediaVisible, shouldShowLinkMediaOnly } from '../shared/domain/linkMediaDisplay';
import { ColorSwatchPreviewProvider } from './features/colors/ColorSwatchPreviewProvider';
import LinkLabelProvider from './features/labels/LinkLabelProvider';
import { useLabelCatalog } from './features/labels/useLabelCatalog';
import { useLinkLabelSuggestions } from './features/labels/useLinkLabelSuggestions';
import useCanvasSearchFormulaValues from './features/tables/useCanvasSearchFormulaValues';
import { LinkCaptionEditProvider } from './features/items/LinkCaptionEditProvider';
import { useLinkCaptionEdit } from './features/items/LinkCaptionEditContext';
import BoardContextMenu from './components/BoardContextMenu';
import { isCopyableLinkAddress } from './lib/linkAddress';
import ItemActionNotice from './components/ItemActionNotice';
import { useBoardReferenceActions } from './features/navigation/useBoardReferenceActions';
import { getAvailableBoardReferenceId, getBoardReferenceId } from './lib/boardReferences';
import BoardCanvas from './components/BoardCanvas';
import BoardItem from './components/BoardItem';
import { createAnnotationData, getAnnotationCrop, groupAnnotationStrokes } from './lib/annotationGeometry';
import UnsortedPanel from './components/UnsortedPanel';
import SaveRecoveryBanner from './components/SaveRecoveryBanner';
import EditorDraftRecoveryPanel from './features/notes/EditorDraftRecoveryPanel';
import { EditorDraftRecoveryProvider } from './features/notes/EditorDraftRecoveryContext';
import { useEditorDraftRecovery, validCommentReplyDraftScope } from './features/notes/editorDraftRecovery';
import { enumerateCommentReplyDraftScopes, hasActiveCommentEditor } from './features/comments/commentReplyDraftScopes';
import AttachmentUploadQueue from './features/files/AttachmentUploadQueue';
import { useAttachmentUploads } from './features/files/useAttachmentUploads';
import { FileCardActionsContext } from './features/files/FileCardActionsContext';
import { attachmentBasePath, attachmentDownloadUrl } from './features/files/attachmentTransport';
import { useFilePreviewNavigation } from './features/files/useFilePreviewNavigation';
import { useTheme } from './hooks/useTheme';
import { useBoardData } from './hooks/useBoardData';
import { useServerSettings } from './hooks/useServerSettings';
import { usePointerInteractions } from './hooks/usePointerInteractions';
import { useDrawingState } from './hooks/useDrawingState';
import { useLiveDrawing } from './hooks/useLiveDrawing';
import { useDrawingBrushSettings } from './hooks/useDrawingBrushSettings';
import { useItemActions } from './hooks/useItemActions';
import { useBoardKeyboardShortcuts } from './hooks/useBoardKeyboardShortcuts';
import { useKeyboardRowReorder } from './features/columns/useKeyboardRowReorder';
import { useAddAnotherItem } from './hooks/useAddAnotherItem';
import { useAppearanceKeyboardShortcuts } from './hooks/useAppearanceKeyboardShortcuts';
import { useKeyboardShortcutsHelp } from './hooks/useKeyboardShortcutsHelp';
import { useBoardUtilityShortcuts } from './hooks/useBoardUtilityShortcuts';
import { useHeadingAppearance } from './hooks/useHeadingAppearance';
import { InterfaceScaleContext, useInterfaceSize } from './hooks/useInterfaceSize';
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
import { useColumnDisplay } from './features/columns/useColumnDisplay';
import { useColumnConversion } from './features/columns/useColumnConversion';
import { getNestedCardIds, getSelectionTargets, makeNestedSelection, makeTargetSelection, normalizeSelectionTargets, type SelectionTarget } from './features/boards/nestedSelection';
import { sameNestedCommandSelection } from './features/boards/nestedSelectionCommands';
import { useNestedCardActions } from './features/columns/useNestedCardActions';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection, selectSectionItems } from '../shared/domain/itemSections';
import { collectSearchDocuments } from '../shared/domain/search';
import { isValidLabelId } from '../shared/domain/linkLabels';
import { isLabelableItemType } from '../shared/domain/itemLabels';
import { getContentCounts } from '../shared/domain/contentCounts';
import { collectFileAttachmentIds } from '../shared/domain/attachmentReferences';
import { DEFAULT_COLOR_SWATCH_HEX, FALLBACK_PICKER_HEX, getDrawingColor, getDrawingToolbarColor } from './lib/colors';
import { keepSectionRenderableArrows, removeItems } from '../shared/domain/boardItems';
import { getLineStyle } from '../shared/domain/lineStyle';
import { createDefaultLineGeometry } from './features/lines/defaultLineGeometry';
import { findClearCanvasPosition } from './features/boards/itemPlacement';
import { matchesDrawingTargetSnapshot, translateDrawingStrokes } from './tools/draw/drawingTargetSnapshot';
import { areItemColorsEqual, getColumnBackgroundColor, getItemAccentColor, getNoteBackgroundColor, isItemAccentColor } from '../shared/domain/itemColor';
import { canBeColumnCard, supportsAttachedComments, supportsGitAttachments } from '../shared/domain/itemTypes';
import { api } from './lib/api';
import { onDemandDialog } from './components/onDemandDialog';
import ModalShell from './components/ModalShell';
import SelectionToolbarActions from './components/SelectionToolbarActions';
import { useWorkspaceSelectionActions, type SelectionAlignment } from './features/boards/useWorkspaceSelectionActions';
import { LongNoteSuggestionProvider } from './features/notes/LongNoteSuggestion';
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
import { cardMenus, toolRegistry, resolveDropSpec, isSupportedUnsortedToolbarDrop, defaultToolbarVisibleItems } from './tools/registry';
import { createId } from '../shared/id';
import { createCommentContent } from '../shared/domain/commentContent';
import type { TouchPoint } from './features/canvas/useCanvasTouchNavigation';
import { useCanvasViewport } from './features/canvas/useCanvasViewport';
import { computeInitialBoardViewport, getBoardViewportStorageKey, loadSavedBoardViewport, saveBoardViewport } from './features/canvas/boardViewportStorage';
import { getCanvasContentBounds } from './features/canvas/canvasBounds';
import { useMeasuredItemGeometry } from './features/canvas/useMeasuredItemGeometry';
import { usePreventOverlap } from './features/canvas/usePreventOverlap';
import { isCanvasNavigationEditorOrOverlayTarget, isCanvasNavigationTargetExcluded } from './features/canvas/navigationGuards';
import { getDefaultItemDimensions, getItemDimensions as getSavedItemDimensions } from '../shared/domain/itemGeometry';
import { NoteEditingProvider } from './features/notes/NoteEditingContext';
import { SyncedNoteLocationsProvider } from './features/notes/SyncedNoteLocationsProvider';
import { MentionPickerProvider } from './features/mentions/MentionPickerProvider';
import { TaskAssigneeRosterProvider } from './features/todos/TaskAssigneeRosterProvider';
import { useNoteEditing } from './features/notes/useNoteEditing';
import { getMountedEditorView } from './features/notes/getMountedEditorView';
import { isPrintableEditorKey } from './features/notes/useNoteEditorFocusIntent';
import { useItemPresentationActions } from './features/items/ItemPresentationActionsContext';
import { ItemPresentationActionsProvider } from './features/items/ItemPresentationActionsProvider';
import { itemPresentationKey, nestedItemPresentationKey, itemPresentationKeyMatchesScope } from './features/items/itemPresentationKeys';
import { useBulkItemColorTarget } from './features/items/useBulkItemColorTarget';
import { useCommentCommands } from './features/comments/useCommentCommands';
import { useCommentToolbarDrop } from './features/comments/useCommentToolbarDrop';
import { useImageReplacementDrop } from './features/files/useImageReplacementDrop';
import { useAttachedCommentTransfer } from './features/comments/useAttachedCommentTransfer';
import { useEditorNavigationGuard } from './features/navigation/useEditorNavigationGuard';
import { usePrepareBoardNavigation } from './features/navigation/usePrepareBoardNavigation';
import { useBoardTemplates } from './features/templates/useBoardTemplates';
import { useBoardPresentation } from './features/presentation/useBoardPresentation';
import { useNotifications } from './features/notifications/useNotifications';
import { useDesktopNotifications } from './features/notifications/useDesktopNotifications';
import QuickNotesPanel from './features/quick-notes/QuickNotesPanel';
import { useQuickNotes } from './features/quick-notes/useQuickNotes';
import { isPresentationFocusableItem } from './features/presentation/presentationVisibility';
import { createWorkspaceStore, useWorkspaceStoreApi } from './features/workspace/WorkspaceContext';
import { WorkspaceProvider } from './features/workspace/WorkspaceProvider';
import { getPresentationHiddenItemIds } from './features/presentation/presentationVisibility';
import { useBoardExport } from './features/exports/useBoardExport';
import { is24HourTime, nextInterfaceSize } from '../shared/domain/settings';
import { resolveTableLocale } from '../shared/domain/tableLocale';
import { normalizeTableCurrency } from '../shared/domain/tableCurrency';
import { accountPath, accountProfilePath, attachmentsConfigPath, boardPathFor, boardReferenceOriginalLocationPath, editorLinksAcceptPath, invitesAcceptPath, refreshGitBatchPath } from '../shared/api/routes';
import { COLOR_SWATCH_DRAG_MIME } from '../shared/domain/clipboardTypes';
import { hasMenuInReadOnlyBoard, opensInReadOnlyBoard } from './tools/cardCapabilities';

// Modal/gate views are code-split: they're not needed for the initial board render.
const TrashPanel = onDemandDialog(() => import('./features/trash/TrashPanel'), 'Trash', props => props.onClose());
const SharingModal = onDemandDialog(() => import('./components/SharingModal'), 'Sharing', props => props.onClose());
const KeyboardShortcutsModal = onDemandDialog(() => import('./components/KeyboardShortcutsModal'), 'Keyboard shortcuts', props => props.onClose());
const NotificationInbox = onDemandDialog(() => import('./features/notifications/NotificationInbox'), 'Notifications', props => props.onClose());
const RecoveryArchivePanel = lazy(() => import('./components/RecoveryArchivePanel'));
const OwnerPreviewFeedbackArchivePanel = lazy(() => import('./components/OwnerPreviewFeedbackArchivePanel'));
const SettingsModal = onDemandDialog(() => import('./components/SettingsModal'), 'Settings', props => props.onClose());
const SearchPalette = onDemandDialog(() => import('./components/SearchPalette'), 'Search', props => props.onClose(), <div role="status" aria-live="polite" className="fixed right-2 top-12 z-modal rounded-ui-sm border px-4 py-3 text-sm shadow-xl" style={{ backgroundColor: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-border)', color: 'var(--mila-ctx-text)' }}>Loading search…</div>
);
const MoveToBoardPicker = onDemandDialog(() => import('./components/MoveToBoardPicker'), 'Move to board', props => props.onClose());
const FilePreviewModal = onDemandDialog(() => import('./features/files/FilePreviewModal'), 'File preview', props => props.onClose());
const DocumentEditor = onDemandDialog(() => import('./features/documents/DocumentEditor'), 'Document editor', props => props.onClose?.());
const BoardTemplateChooser = onDemandDialog(() => import('./features/templates/BoardTemplateChooser'), 'Board templates', props => props.onClose?.());
const SyncDuplicatePrompt = onDemandDialog(() => import('./features/notes/SyncDuplicatePrompt'), 'Synced note choice', props => props.onDismiss());

const applyBoardAutoStyleOnName = (prevData: any, nextData: any, context: any) => {
  if (!context || prevData?.label?.trim() || !nextData?.label?.trim()) return nextData;
  const styled = { ...nextData };
  if (!styled.color || styled.color === DEFAULT_BOARD_COLOR) {
    Object.assign(styled, selectBoardAutoColor({
      title: styled.label,
      locale: context.locale,
      createdAt: context.createdAt,
      palette: context.defaultColorPalette,
      items: context.items
    }));
  }
  if (!styled.icon || styled.icon === DEFAULT_BOARD_ICON) {
    styled.icon = selectBoardAutoIcon(styled.label);
  }
  return styled;
};

const noopCanvasEdit = () => {};

const updateItemDataInList = (items: any, id: any, newData: any, boardStyleContext: any = null) => {
  if (!Array.isArray(items)) return items;
  let changed = false;
  const nextItems = items.map(item => {
    if (item.id !== id) return item;
    let nextData = typeof newData === 'function' ? newData(item.data) : newData;
    if (nextData === item.data) return item;
    if (item.type === 'board') {
      nextData = applyBoardAutoStyleOnName(item.data, nextData, boardStyleContext);
    } else if (item.type === 'column' && Array.isArray(nextData?.cards) && Array.isArray(item.data?.cards)) {
      let cardsChanged = false;
      const styledCards = nextData.cards.map((card: any) => {
        if (card?.type !== 'board') return card;
        const prevCard = item.data.cards.find((entry: any) => entry?.id === card.id);
        if (!prevCard) return card;
        const styledData = applyBoardAutoStyleOnName(prevCard.data, card.data, boardStyleContext);
        if (styledData === card.data) return card;
        cardsChanged = true;
        return { ...card, data: styledData };
      });
      if (cardsChanged) nextData = { ...nextData, cards: styledCards };
    }
    changed = true;
    return { ...item, data: { ...nextData, modifiedAt: Date.now() } };
  });
  return changed ? keepSectionRenderableArrows(nextItems) : items;
};

const colorTargetsKey = (targets: any) => targets.map((target: any) => `${target.type}:${target.type === 'nested' ? target.columnId : ''}:${target.itemId}`).join('|');
const getLinkTargetData = (items: any, target: any) => !target ? null : target.type === 'nested'
  ? items.find((item: any) => item.id === target.columnId && item.type === 'column')?.data?.cards?.find((card: any) => card?.id === target.itemId && card.type === 'link')?.data
  : items.find((item: any) => item.id === target.itemId && item.type === 'link')?.data;
const getLabelTargetData = (items: any, target: any) => !target ? null : target.type === 'nested'
  ? items.find((item: any) => item.id === target.columnId && item.type === 'column')?.data?.cards?.find((card: any) => card?.id === target.itemId && isLabelableItemType(card))?.data
  : items.find((item: any) => item.id === target.itemId && isLabelableItemType(item))?.data;
const isSelectedCommentHost = (item: any) => supportsAttachedComments(item)
  && (item.type === 'link' || item.type === 'note' || item.type === 'file' || item.type === 'table' || item.type === 'color' || item.type === 'draw' || item.type === 'todo'
    || (item.type === 'document' && isDocumentDetailView(item.data)));
const getSelectedCommentTargets = (items: any, selectedIds: any, nestedSelection: any) => {
  if (nestedSelection) {
    if (getNestedCardIds(nestedSelection).length !== 1) return [];
    const column = items.find((item: any) => item.id === nestedSelection.columnId && item.type === 'column');
    const card = (Array.isArray(column?.data?.cards) ? column.data.cards : [])
      .find((entry: any) => entry?.id === nestedSelection.cardId && isSelectedCommentHost(entry));
    return card ? [{ type: 'nested', columnId: column.id, itemId: card.id }] : [];
  }
  if (selectedIds.length !== 1) return [];
  const item = items.find((entry: any) => entry.id === selectedIds[0] && isSelectedCommentHost(entry));
  return item ? [{ type: 'top-level', itemId: item.id }] : [];
};
const getCommentTargetData = (items: any, target: any) => {
  const item = target?.type === 'nested'
    ? items.find((entry: any) => entry.id === target.columnId && entry.type === 'column')?.data?.cards?.find((card: any) => card?.id === target.itemId)
    : items.find((entry: any) => entry.id === target?.itemId);
  return isSelectedCommentHost(item) ? item.data : null;
};
const findAttachedThread = (items: any, target: any) => {
  if (!target?.rootItemId || !target?.hostItemId || !target?.threadId) return null;
  const root = items.find((item: any) => item?.id === target.rootItemId);
  const host = target.cardId
    ? root?.type === 'column' ? root.data?.cards?.find((card: any) => card?.id === target.cardId) : null
    : root?.id === target.hostItemId ? root : null;
  if (!host || host.id !== target.hostItemId || !supportsAttachedComments(host)) return null;
  return host.data?.attachedComments?.find((thread: any) => thread?.type === 'comment'
    && thread.id === target.threadId && (thread.taskId || null) === (target.taskId || null)) || null;
};
const getLinkTargetWidthGU = (items: any, target: any, data: any, interfaceScale = 1) => {
  if (target?.type === 'nested') {
    const column = items.find((item: any) => item.id === target.columnId && item.type === 'column');
    const scale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
    const width = getSavedItemDimensions(column || { type: 'column', data: {} }, 120, scale).width;
    return (width * scale + 2) / (10 * scale);
  }
  if (Number.isFinite(data?.widthGU)) return data.widthGU;
  const scale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const width = getSavedItemDimensions({ type: 'link', data: data || {} }, 120, scale).width;
  return (width * scale + 2) / (10 * scale);
};
const isLinkCaptionAvailable = (data: any, widthGU: any) => {
  return isLinkDetailsVisible(data, widthGU);
};
const isLinkDetailsVisible = (data: any, widthGU: any) => {
  return !shouldShowLinkMediaOnly(data, widthGU);
};
const isLinkCaptionVisible = (data: any) => data?.showCaption === true
  || (data?.showCaption !== false && Boolean(getLinkCaptionText(data)));
const canToggleRichLinkInfo = (items: any, target: any, interfaceScale: any) => {
  const data = getLinkTargetData(items, target);
  return isLinkMediaVisible(data)
    && getLinkTargetWidthGU(items, target, data, interfaceScale) >= 12;
};
const makeColorPickerScopeKey = (actor: any, boardKey: any, loaded: any, readOnly: any, selectionKey: any) =>
  `${actor || ''}\u0000${boardKey}\u0000${loaded ? 'loaded' : 'loading'}\u0000${readOnly ? 'readonly' : 'writable'}\u0000${selectionKey}`;
const getColorTargetData = (items: any, target: any) => !target ? null : target.type === 'nested'
  ? items.find((item: any) => item.id === target.columnId && item.type === 'column')?.data?.cards?.find((card: any) => card?.id === target.itemId && card.type === 'color')?.data
  : items.find((item: any) => item.id === target.itemId && item.type === 'color')?.data;
const readColorSwatchDragData = (event: any, session: any) => {
  try {
    const serialized = event?.dataTransfer?.getData?.(COLOR_SWATCH_DRAG_MIME);
    const data = serialized ? JSON.parse(serialized) : session?.type === 'color' ? session.creationData : null;
    return isValidColorSwatchData(data) ? data : null;
  } catch {
    return session?.type === 'color' && isValidColorSwatchData(session.creationData) ? session.creationData : null;
  }
};

const findWorkspaceItem = (items: any, id: any) => {
  for (const item of items || []) {
    if (item?.id === id) return item;
    if (item?.type === 'column') {
      const nested = item.data?.cards?.find((card: any) => card?.id === id);
      if (nested) return nested;
    }
  }
  return null;
};

const captureDropSourceScope = (state: any) => ({
  actorIdentity: state?.actorIdentity,
  boardKey: state?.boardKey,
  stableBoardId: state?.stableBoardId
});

const isDropSourceScopeCurrent = (state: any, scope: any) => Boolean(state
  && state.actorIdentity === scope.actorIdentity
  && state.boardKey === scope.boardKey
  && state.stableBoardId === scope.stableBoardId
  && state.boardLoaded && state.loadedBoardKey === state.boardKey
  && !state.isReadOnly);

function useWorkspaceUploads({
  fileUploadScopeKey, isReadOnly, boardLoaded, stateRef, coordinatorBoardKey,
  itemPresentationActorIdentity, setAllItems, setSelectedItemIds, setIsUnsortedOpen,
  authState, stableBoardId, sharedBoardMode, maxAttachmentBytes, coordinatorBoard,
  uploadFilesRef, getItemDimensions
}: {
  fileUploadScopeKey: string;
  isReadOnly: boolean;
  boardLoaded: boolean;
  stateRef: React.RefObject<any>;
  coordinatorBoardKey: string;
  itemPresentationActorIdentity: string | null;
  setAllItems: (updater: any) => any;
  setSelectedItemIds: React.Dispatch<any>;
  setIsUnsortedOpen: (open: boolean) => void;
  authState: any;
  stableBoardId: string;
  sharedBoardMode: boolean;
  maxAttachmentBytes: number | null;
  coordinatorBoard: any;
  uploadFilesRef: React.RefObject<any>;
  getItemDimensions: (item: any, fallbackSize?: number) => { width: number; height: number };
}) {
  const createUploadedFileItem = useCallback((attachment: any, placement: any, uploadScope: any, imageDimensions: any) => {
    if (uploadScope !== fileUploadScopeKey || isReadOnly || !boardLoaded) return false;
    const imageAspectRatio = imageDimensions?.width > 0 && imageDimensions?.height > 0
      ? imageDimensions.width / imageDimensions.height : null;
    const withImageLayout = (data: any, fitNaturalWidth: boolean) => {
      const next = { ...data };
      delete next.imageAspectRatio;
      delete next.imageFrameAspectRatio;
      if (!isValidImageAspectRatio(imageAspectRatio)) return next;
      const currentWidth = Number.isFinite(data.width) && data.width > 0 ? data.width : toolRegistry.file.getInitialData().width;
      const width = fitNaturalWidth ? Math.min(currentWidth, imageDimensions.width) : currentWidth;
      const frame = data.imageFrameAspectRatio;
      const imageFrameAspectRatio = !fitNaturalWidth && isValidImageAspectRatio(frame) && isValidImageAspectRatio(width / frame)
        ? frame : undefined;
      const ratio = getFileImageFrameRatio({ imageAspectRatio, imageFrameAspectRatio }) ?? imageAspectRatio;
      return { ...next, width, height: width / ratio, imageAspectRatio,
        ...(imageFrameAspectRatio === undefined ? {} : { imageFrameAspectRatio }) };
    };
    const findTarget = (items: any) => Boolean(placement?.targetId) && items.some((item: any) => (
      item.id === placement.targetId && item.type === 'file' && item.data?.attachmentId === placement.expectedAttachmentId
    ) || (item.type === 'column' && (item.data?.cards || []).some((card: any) => (
      card.id === placement.targetId && card.type === 'file' && card.data?.attachmentId === placement.expectedAttachmentId
    ))));
    function replaceFileAttachment() {
      return setAllItems((previous: any) => {
        let changed = false;
        const replace = (card: any) => {
          if (card.id !== placement.targetId || card.type !== 'file' || card.data?.locked
              || card.data?.attachmentId !== placement.expectedAttachmentId) return card;
          changed = true;
          return { ...card, data: withImageLayout({ ...card.data, attachmentId: attachment.id }, false) };
        };
        const next = previous.map((item: any) => {
          if (item.type !== 'column' || !Array.isArray(item.data?.cards)) return replace(item);
          if (item.data.locked) return item;
          const cards = item.data.cards.map(replace);
          return cards.some((card: any, index: any) => card !== item.data.cards[index])
            ? { ...item, data: { ...item.data, cards } } : item;
        });
        return changed ? next : previous;
      });
    }
    if (placement?.targetId) {
      const current: any = stateRef.current;
      if (!isEditableUploadScope(current, coordinatorBoardKey, itemPresentationActorIdentity)) return false;
      if (placement.offset === 0) return replaceFileAttachment();
    }
    function insertFileItem() {
      const id = createId();
      const defaults = withImageLayout(toolRegistry.file.getInitialData(), true);
      const offset = Math.max(0, Number(placement?.offset) || 0) * 24;
      const section = placement?.section === SECTION_CANVAS ? SECTION_CANVAS : SECTION_UNSORTED;
      const item = {
        id,
        type: 'file',
        section,
        x: section === SECTION_CANVAS ? Math.round((placement?.x || 0) - defaults.width / 2 + offset) : 0,
        y: section === SECTION_CANVAS ? Math.round((placement?.y || 0) - defaults.height / 2 + offset) : 0,
        data: { ...defaults, attachmentId: attachment.id, title: '' }
      };
      const accepted = setAllItems((current: any) => placement?.targetId && !findTarget(current)
        ? current
        : section === SECTION_UNSORTED ? [item, ...current] : [...current, item]);
      if (accepted === false) return false;
      if (section === SECTION_CANVAS) setSelectedItemIds([id]);
      if (section === SECTION_UNSORTED) setIsUnsortedOpen(true);
      return true;
    }

    return insertFileItem();
  }, [boardLoaded, coordinatorBoardKey, fileUploadScopeKey, isReadOnly, itemPresentationActorIdentity, setAllItems, setIsUnsortedOpen, setSelectedItemIds, stateRef]);

  function getAttachmentUploadOptions(): Parameters<typeof useAttachmentUploads>[0] {
    return {
      actorKey: authState?.homeBoardId || authState?.email || authState?.username,
      boardId: stableBoardId,
      namespace: sharedBoardMode ? 'shared' : 'owner',
      canEdit: !isReadOnly && boardLoaded,
      maxFileBytes: maxAttachmentBytes,
      confirmedAttachments: coordinatorBoard?.payload?.attachments || {},
      onCreateFile: createUploadedFileItem
    };
  }

  const { uploads, pendingAttachments, uploadFiles, cancelUpload, retryUpload, dismissUploads } = useAttachmentUploads(getAttachmentUploadOptions());
  useLayoutEffect(() => {
    uploadFilesRef.current = uploadFiles;
    return () => { if (uploadFilesRef.current === uploadFiles) uploadFilesRef.current = null; };
  }, [uploadFiles, uploadFilesRef]);
  const uploadToFileCard = useCallback((targetId: any, expectedAttachmentId: any, files: any, rasterOnly = false) => {
    const current: any = stateRef.current;
    if (!isEditableUploadScope(current, coordinatorBoardKey, itemPresentationActorIdentity)) return;
    const container = current.allItems.find((item: any) => item.id === targetId || (item.type === 'column'
      && (item.data?.cards || []).some((card: any) => card.id === targetId && card.type === 'file')));
    const target = container?.id === targetId ? container : container?.data?.cards?.find((card: any) => card.id === targetId);
    if (!target || target.type !== 'file' || container.data?.locked || target.data?.locked
        || target.data?.attachmentId !== expectedAttachmentId) return;
    const dimensions = getItemDimensions(container);
    uploadFiles(files, {
      targetId,
      expectedAttachmentId,
      rasterOnly,
      section: itemSection(container),
      x: container.x + dimensions.width / 2,
      y: container.y + dimensions.height / 2
    });
  }, [coordinatorBoardKey, getItemDimensions, itemPresentationActorIdentity, stateRef, uploadFiles]);
  // Images from the Add image menu go to the board's Unsorted panel.
  const addImageFilesToCanvas = useCallback((files: File[]) => {
    uploadFiles(files, { section: SECTION_UNSORTED });
  }, [uploadFiles]);
  const fileCardActions = useMemo(() => ({
    uploadPlaceholder: (id: any, files: any) => uploadToFileCard(id, null, files),
    replaceImage: (id: string, attachmentId: string, files: FileList, options?: { rasterOnly?: boolean }) => uploadToFileCard(id, attachmentId, files, options?.rasterOnly)
  }), [uploadToFileCard]);
  const boardAttachments = useMemo(() => ({ ...pendingAttachments, ...coordinatorBoard?.payload?.attachments }), [coordinatorBoard?.payload?.attachments, pendingAttachments]);
  return { boardAttachments, uploadFiles, uploadToFileCard, addImageFilesToCanvas, fileCardActions, uploads, cancelUpload, retryUpload, dismissUploads };
}

function useWorkspaceAttachmentLimit(attachmentActorKey: string | null) {
  const [attachmentLimitState, setAttachmentLimitState] = useState<{ actorKey: string | null; value: number | null }>({ actorKey: null, value: null });
  const maxAttachmentBytes = attachmentLimitState.actorKey === attachmentActorKey ? attachmentLimitState.value : null;
  useEffect(() => {
    if (!attachmentActorKey) return undefined;
    const controller = new AbortController();
    let active = true;
    api.get(attachmentsConfigPath, { signal: controller.signal })
      .then(config => { if (active) setAttachmentLimitState({ actorKey: attachmentActorKey, value: Number.isSafeInteger(config?.maxFileBytes) && config.maxFileBytes > 0 ? config.maxFileBytes : null }); })
      .catch(() => { if (active) setAttachmentLimitState({ actorKey: attachmentActorKey, value: null }); });
    return () => { active = false; controller.abort(); };
  }, [attachmentActorKey]);
  return maxAttachmentBytes;
}

function isEditableUploadScope(current: any, boardKey: any, actorIdentity: any) {
  return Boolean(current) && current.boardKey === boardKey && current.loadedBoardKey === boardKey
    && current.actorIdentity === actorIdentity && !current.isReadOnly && Boolean(current.boardLoaded);
}

function canCheckCommentReplyDrafts(recovery: any, expectedActor: any) {
  return recovery?.actor === expectedActor
    && typeof recovery?.hasUnresolvedCommentReplyDraft === 'function'
    && typeof recovery?.canReadCommentReplyDraftStorage === 'function'
    && recovery.canReadCommentReplyDraftStorage()
    && !recovery.storageError;
}

function getColorTargetPresentationKey(boardIdentity: any, target: any) {
  if (target?.type === 'nested') return nestedItemPresentationKey(boardIdentity, target.columnId, target.itemId);
  if (target?.type === 'top-level') return itemPresentationKey(boardIdentity, target.itemId);
  return null;
}

function canFindOriginalBoard(source: any, currentShortcut: any, targetBoardId: any) {
  return Boolean(source?.boardLoaded) && ['owner', 'editor', 'viewer'].includes(source.accessRole)
    && currentShortcut?.type === 'shortcut' && Boolean(targetBoardId)
    && currentShortcut.data?.targetBoardId === targetBoardId;
}

function isSameLoadedBoardSource(current: any, source: any) {
  return Boolean(current && source
    && current.actorIdentity === source.actorIdentity
    && current.boardKey === source.boardKey
    && current.stableBoardId === source.stableBoardId
    && current.namespace === source.namespace
    && current.boardLoaded && current.loadedBoardKey === source.loadedBoardKey);
}

const escapeNotificationSelector = (value: any) => window.CSS?.escape ? window.CSS.escape(value) : String(value).replace(/["\\]/g, '\\$&');

function hasMentionComment(host: any, target: any) {
  const isMessageInThread = (thread: any) => thread?.id === target.threadId
    && Array.isArray(thread.data?.messages)
    && thread.data.messages.some((message: any) => message?.id === target.contextId);
  const isCommentCard = host.type === 'comment' && isMessageInThread(host);
  const isAttachedComment = Array.isArray(host.data?.attachedComments)
    && host.data.attachedComments.some((thread: any) => isMessageInThread(thread)
      && (target.taskId ? thread.taskId === target.taskId : !thread.taskId));
  return isCommentCard || isAttachedComment;
}

function resolveMentionHost(allItems: any[], target: any) {
  const requestedColumn: any = typeof target.containerId === 'string'
    ? allItems.find((item: any) => item?.id === target.containerId && item.type === 'column')
    : null;
  const matchingColumn: any = requestedColumn?.data?.cards?.some((card: any) => card?.id === target.itemId)
    ? requestedColumn
    : allItems.find((item: any) => item?.type === 'column' && item.data?.cards?.some((card: any) => card?.id === target.itemId));
  const nestedHost = matchingColumn?.data?.cards?.find((card: any) => card?.id === target.itemId);
  const topLevelHost = allItems.find((item: any) => item?.id === target.itemId);
  const host = nestedHost || topLevelHost;
  const containingColumn: any = nestedHost ? matchingColumn : null;
  return { host, containingColumn };
}

function resolveMentionTarget(allItems: any[], target: any) {
  const { host, containingColumn } = resolveMentionHost(allItems, target);
  if (!host) return;
  const taskId = target.contextType === 'task' ? target.contextId : target.taskId;
  const task = taskId && host.type === 'todo'
    ? host.data?.tasks?.find((entry: any) => entry?.id === taskId)
    : null;
  if (target.contextType === 'item' && target.contextId !== host.id) return;
  if ((target.contextType === 'task' || target.taskId) && !task) return;
  if (target.contextType === 'comment' && !hasMentionComment(host, target)) return;
  return { host, containingColumn, task };
}

function isSameUnsortedOrder(prev: any[], orderedMoved: any[], remainingUnsortedIds: any[], beforeId: any) {
  const remainingBeforeIndex = beforeId == null
    ? -1
    : remainingUnsortedIds.indexOf(beforeId);
  const unsortedInsertIndex = remainingBeforeIndex >= 0 ? remainingBeforeIndex : remainingUnsortedIds.length;
  const nextUnsortedIds = [
    ...remainingUnsortedIds.slice(0, unsortedInsertIndex),
    ...orderedMoved.map((item: any) => item.id),
    ...remainingUnsortedIds.slice(unsortedInsertIndex)
  ];
  const currentUnsortedIds = prev.filter((item: any) => itemSection(item) === SECTION_UNSORTED).map((item: any) => item.id);
  return nextUnsortedIds.length === currentUnsortedIds.length
    && nextUnsortedIds.every((id, index) => id === currentUnsortedIds[index]);
}

function insertUnsortedItems(prev: any[], liveMoved: any[], movedIds: Set<any>, beforeId: any) {
  if (beforeId !== null
      && !prev.some((item: any) => item.id === beforeId && itemSection(item) === SECTION_UNSORTED && !movedIds.has(item.id))) return prev;
  const orderedMoved = liveMoved.map((item: any) => itemSection(item) === SECTION_UNSORTED
    ? item
    : { ...item, section: SECTION_UNSORTED });
  const remaining = prev.filter((item: any) => !movedIds.has(item.id));
  const beforeIndex = beforeId == null
    ? -1
    : remaining.findIndex((item: any) => item.id === beforeId && itemSection(item) === SECTION_UNSORTED);
  const unsortedIndexes: any[] = [];
  const remainingUnsortedIds: any[] = [];
  remaining.forEach((item: any, index: any) => {
    if (itemSection(item) === SECTION_UNSORTED) {
      unsortedIndexes.push(index);
      remainingUnsortedIds.push(item.id);
    }
  });
  if (liveMoved.every((item: any) => itemSection(item) === SECTION_UNSORTED)
      && isSameUnsortedOrder(prev, orderedMoved, remainingUnsortedIds, beforeId)) return prev;
  const insertAt = beforeIndex >= 0
    ? beforeIndex
    : unsortedIndexes.length ? unsortedIndexes[unsortedIndexes.length - 1] + 1 : 0;
  const next = [...remaining.slice(0, insertAt), ...orderedMoved, ...remaining.slice(insertAt)];
  if (next.every((item, index) => item === prev[index])) return prev;
  return liveMoved.some((item: any) => itemSection(item) === SECTION_CANVAS)
    ? keepSectionRenderableArrows(next)
    : next;
}

function WorkspaceContent({ authState, setAuthState, logout, authError }: any) {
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
  const { boardRef, attachBoard, transform, setTransform, panBy, panByDragEdge, documentSize, documentOrigin, viewMode, viewportSize, resetViewport, centerOnItem, fitContent, toggleFitContent, getManualMinScale, clampToManualMinScale, updateCanvasDocumentSize, zoomByStep, setZoomPercent, resetZoomTo100, handleWheel, moveTouchViewport } = useCanvasViewport(resolveCurrentDimensions, interfaceScale, { minZoom: 0.4, maxZoom: 3, fitPolicy: 'authenticated' });
  const restoredViewportBoardKeyRef = useRef<string | null>(null);
  const latestTransformRef = useRef(transform);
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
    if (session?.type === 'color' && session.colorCycleAdvanced !== true) {
      const cycle = colorPaletteCycleRef.current;
      if (cycle.boardKey === session.colorCycleKey) colorPaletteCycleRef.current = { ...cycle, index: cycle.index + 1 };
    }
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
  const [selectionBox, setSelectionBox] = useState(null); // Marquee Box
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
      if (restoredViewportBoardKeyRef.current) {
        saveBoardViewport(restoredViewportBoardKeyRef.current, latestTransformRef.current);
      }
      restoredViewportBoardKeyRef.current = null;
      setBoardViewportLoadSeq(seq => seq + 1);
      resetViewport();
    }, [resetViewport]),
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
      const bounds = getCanvasContentBounds(items, userSettings.gridSize || 10, resolveCurrentDimensions);
      setTransform(computeInitialBoardViewport(bounds, rect, interfaceScale), 'default');
    }
  }, [boardLoaded, boardRef, boardViewportLoadSeq, coordinatorBoardKey, interfaceScale, items, loadedBoardKey, resolveCurrentDimensions, setTransform, userSettings.gridSize, viewportSize, viewportStorageKey]);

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
  const activeToolbarDropType = activeToolbarDragType ? resolveDropSpec(activeToolbarDragType).type : null;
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
    const clearOnEscape = (event: any) => {
      if (event.key === 'Escape') clear();
    };
    window.addEventListener('dragend', clear, true);
    window.addEventListener('drop', clear, true);
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', clear);
    window.addEventListener('keydown', clearOnEscape, true);
    return () => {
      window.removeEventListener('dragend', clear, true);
      window.removeEventListener('drop', clear, true);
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
  const boardExport = useBoardExport({ getSnapshot: getExportSnapshot, getScope: getExportScope, finishActiveEditor, isCurrent: isExportCurrent, scopeKey: exportScopeKey });
  const exportAttachmentCount = useMemo(() => collectFileAttachmentIds([...items, ...unsortedItems]).size, [items, unsortedItems]);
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
    userSettings.preventOverlap === true && !isReadOnly);
  useLayoutEffect(() => { markLocalLayoutChangesRef.current = markLocalLayoutChanges; }, [markLocalLayoutChanges]);
  useLayoutEffect(() => { geometryDimensionsRef.current = getItemDimensions; }, [getItemDimensions]);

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

  const gridSize = canvasSettings.gridSize;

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
  const handleSelectedLinkAccentChange = useCallback(async (value: any) => {
    if (isReadOnly || !selectedLinkColorTarget || value !== null && !isItemAccentColor(value)) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const expectedSelectionKey = selectedLinkCaptionSelectionKey;
    const target = selectedLinkColorTarget;
    const initial: any = stateRef.current;
    if (!initial || initial.boardKey !== expectedBoardKey || initial.loadedBoardKey !== expectedBoardKey
        || initial.actorIdentity !== expectedActor || initial.isReadOnly || !initial.boardLoaded
        || colorTargetsKey(getSelectedLinkTargets(initial.allItems, initial.selectedItemIds, initial.nestedSelection)) !== expectedSelectionKey) return;
    const initialData = getLinkTargetData(initial.allItems, target);
    if (!initialData || areItemColorsEqual(initialData.color, value)) return;
    if (await finishActiveEditor(boardIdentity) === false) return;
    const live: any = stateRef.current;
    if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded
        || colorTargetsKey(getSelectedLinkTargets(live.allItems, live.selectedItemIds, live.nestedSelection)) !== expectedSelectionKey) return;
    const currentData = getLinkTargetData(live.allItems, target);
    if (!currentData || !areItemColorsEqual(currentData.color, initialData.color)) return;
    const modifiedAt = Date.now();
    setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
          || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded
          || colorTargetsKey(getSelectedLinkTargets(current.allItems, current.selectedItemIds, current.nestedSelection)) !== expectedSelectionKey) return previous;
      return previous.map((item: any) => {
        if (target.type === 'top-level' && item.type === 'link' && item.id === target.itemId) {
          if (!areItemColorsEqual(item.data?.color, initialData.color)) return item;
          return { ...item, data: { ...item.data, color: value, modifiedAt } };
        }
        if (target.type !== 'nested' || item.type !== 'column' || item.id !== target.columnId) return item;
        let changed = false;
        const cards = (Array.isArray(item.data?.cards) ? item.data.cards : []).map((card: any) => {
          if (card?.id !== target.itemId || card.type !== 'link' || !areItemColorsEqual(card.data?.color, initialData.color)) return card;
          changed = true;
          return { ...card, data: { ...card.data, color: value, modifiedAt } };
        });
        return changed ? { ...item, data: { ...item.data, cards } } : item;
      });
    });
  }, [boardIdentity, coordinatorBoardKey, finishActiveEditor, isReadOnly, itemPresentationActorIdentity, selectedLinkCaptionSelectionKey, selectedLinkColorTarget, setAllItems, stateRef]);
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
    const initialData = getCurrentSelectedLabelTargets(initial)
      .map((target: any) => getLabelTargetData(initial.allItems, target)).filter(Boolean);
    if (!initialData.length) return false;
    const removeFromAll = !addOnly && initialData.every((data: any) => Array.isArray(data.labels) && data.labels.includes(label.id));
    if (await prepareLabelChange() === false) return false;
    const live = stateRef.current;
    if (!isCurrent(live)) return false;
    const targets = getCurrentSelectedLabelTargets(live);
    const modifiedAt = Date.now();
    setAllItems((previous: any) => {
      const current = stateRef.current;
      if (!isCurrent(current)) return previous;
      if (getNestedCardIds(current.nestedSelection).length > 1
          && colorTargetsKey(getCurrentSelectedLabelTargets({ ...current, allItems: previous })) !== expectedSelectionKey) return previous;
      const targetIds = new Map<any, any>(targets.map((target: any) => [`${target.type}:${target.type === 'nested' ? target.columnId : ''}:${target.itemId}`, target]));
      return previous.map((item: any) => {
        if (isLabelableItemType(item)) {
          const target = targetIds.get(`top-level::${item.id}`);
          if (!target) return item;
          const currentLabels = Array.isArray(item.data?.labels) ? item.data.labels : [];
          const nextLabels = removeFromAll ? currentLabels.filter((id: any) => id !== label.id)
            : currentLabels.includes(label.id) ? currentLabels : [...currentLabels, label.id];
          if (nextLabels.length === currentLabels.length && nextLabels.every((id: any, index: any) => id === currentLabels[index])) return item;
          const nextData = { ...item.data, modifiedAt };
          if (nextLabels.length) nextData.labels = nextLabels;
          else delete nextData.labels;
          return { ...item, data: nextData };
        }
        if (item.type !== 'column') return item;
        let changed = false;
        const cards = (Array.isArray(item.data?.cards) ? item.data.cards : []).map((card: any) => {
          if (!isLabelableItemType(card) || !targetIds.has(`nested:${item.id}:${card.id}`)) return card;
          const currentLabels = Array.isArray(card.data?.labels) ? card.data.labels : [];
          const nextLabels = removeFromAll ? currentLabels.filter((id: any) => id !== label.id)
            : currentLabels.includes(label.id) ? currentLabels : [...currentLabels, label.id];
          if (nextLabels.length === currentLabels.length && nextLabels.every((id: any, index: any) => id === currentLabels[index])) return card;
          changed = true;
          const nextData = { ...card.data, modifiedAt };
          if (nextLabels.length) nextData.labels = nextLabels;
          else delete nextData.labels;
          return { ...card, data: nextData };
        });
        return changed ? { ...item, data: { ...item.data, cards } } : item;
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
  const isPresentableCard = (card: any) => ['todo', 'note', 'comment', 'table', 'document', 'file'].includes(card?.type);
  const selectedItemPresentationKey = (() => {
    function getNestedPresentationKey() {
      if (!nestedSelection || getNestedCardIds(nestedSelection).length !== 1) return null;
      const { columnId, cardId } = nestedSelection;
      const column: any = allItems.find((item: any) => item.id === columnId && item.type === 'column');
      const cards = Array.isArray(column?.data?.cards) ? column.data.cards : [];
      const card = cards.find((entry: any) => entry?.id === cardId);
      if (isPresentableCard(card)) return nestedItemPresentationKey(boardIdentity, column.id, card.id);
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
      return isPresentableCard(selected) || selected?.type === 'column' ? itemPresentationKey(boardIdentity, selected.id) : null;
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
  const selectedItemPresentationData = (() => selectedItemPresentation
    ? selectedItemPresentation.containerId
      ? (() => {
        const cards = allItems.find((item: any) => item.id === selectedItemPresentation.containerId)?.data?.cards;
        return Array.isArray(cards) ? cards.find(card => card?.id === selectedItemPresentation.itemId)?.data : null;
      })()
      : allItems.find((item: any) => item.id === selectedItemPresentation.itemId && item.type === selectedItemPresentation.type)?.data
    : null)();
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
  function getSelectedColorPresentation() {
    const selectedColorDisplay = selectedItemPresentation?.type === 'color'
      ? selectedItemPresentationData?.showColorValue === false
        ? 'Off'
        : ['HEX', 'RGB', 'HSL'].includes(selectedItemPresentationData?.color?.space)
          ? selectedItemPresentationData.color.space
          : 'HEX'
      : userSettings.preferredColorDisplay;
    const selectedColorCaptionVisible = selectedItemPresentation?.type === 'color'
      ? selectedItemPresentationData?.showCaption !== false
      : true;
    return { selectedColorDisplay, selectedColorCaptionVisible };
  }

  const { selectedColorDisplay, selectedColorCaptionVisible } = getSelectedColorPresentation();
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

  // Moves the given board items into the unsorted area (arrows are positional
  // links, so they stay behind and get cleaned up if left dangling).
  const moveItemsToUnsorted = useCallback((ids: string[], beforeId: any = undefined, preserveGroup = false, reveal = false) => {
    if (isReadOnly || !boardLoaded) return;
    const idSet = new Set<any>(ids);
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const current: any = stateRef.current;
    if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
      || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded) return;
    const moved = current.allItems.filter((i: any) => idSet.has(i.id) && i.type !== 'arrow'
      && !i.data?.locked && [SECTION_CANVAS, SECTION_UNSORTED].includes(itemSection(i)));
    if (!preserveGroup && moved.length === 0) return;
    const movedIds = preserveGroup ? idSet : new Set<any>(moved.map((i: any) => i.id));
    const updated = setAllItems((prev: any[]) => {
      const live: any = stateRef.current;
      if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded) return prev;
      const liveMoved = prev.filter((item: any) => movedIds.has(item.id) && item.type !== 'arrow'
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
    const container = current.allItems.find((item: any) => item.id === (target.containerId || target.itemId));
    const item = target.containerId ? container?.data?.cards?.find((card: any) => card.id === target.itemId) : container;
    if (item?.type !== target.type || item.data?.locked || container?.data?.locked) return false;

    const change = (data: any) => {
      if (data.locked) return data;
      const previous = isValidGitAttachments(data.gitAttachments) ? data.gitAttachments : [];
      const next = update(previous);
      return next === previous ? data : { ...data, gitAttachments: next };
    };
    return updateItemData(target.containerId || target.itemId, (data: any) => {
      if (!target.containerId) return change(data);
      if (data.locked || !Array.isArray(data.cards)) return data;
      let changed = false;
      const cards = data.cards.map((card: any) => {
        if (card.id !== target.itemId || card.type !== target.type) return card;
        const next = change(card.data);
        if (next === card.data) return card;
        changed = true;
        return { ...card, data: { ...next, modifiedAt: Date.now() } };
      });
      return changed ? { ...data, cards } : data;
    });
  };
  const selectedLines = useMemo(() => inspectorSelectedItems.every(item => item?.type === 'arrow')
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
      return previous.map((item: any) => ids.has(item.id) && item.type === 'arrow'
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

  const handleColorDisplayChange = useCallback((preferredColorDisplay: any) => {
    if (selectedColorTargets.length === 0 || !['HEX', 'RGB', 'HSL', 'Off'].includes(preferredColorDisplay) || isReadOnly) return;
    const current: any = stateRef.current;
    if (!current || current.boardKey !== coordinatorBoardKey || current.loadedBoardKey !== coordinatorBoardKey
        || current.actorIdentity !== itemPresentationActorIdentity || current.isReadOnly || !current.boardLoaded) return;
    setPreferredColorDisplay(preferredColorDisplay);
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
          || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded) return previous;
      const updateData = (data: any) => {
        const color = preferredColorDisplay === 'Off'
          ? data?.color
          : normalizeColorSwatchColor(data?.color, preferredColorDisplay);
        if (!color) return data;
        const showColorValue = preferredColorDisplay !== 'Off';
        if (JSON.stringify(color) === JSON.stringify(data.color) && data.showColorValue === showColorValue) return data;
        return { ...data, color, showColorValue, modifiedAt: Date.now() };
      };
      const topLevelTargets = new Set<any>(selectedColorTargets.filter(target => target.type === 'top-level').map(target => target.itemId));
      const nestedTargets = new Map<any, any>(selectedColorTargets.filter(target => target.type === 'nested').map(target => [target.columnId, target.itemId]));
      return previous.map((item: any) => {
        if (item.type === 'color' && topLevelTargets.has(item.id)) {
          const data = updateData(item.data || {});
          return data === item.data ? item : { ...item, data };
        }
        const nestedItemId = item.type === 'column' ? nestedTargets.get(item.id) : null;
        if (!nestedItemId) return item;
        let changed = false;
        const cards = (Array.isArray(item.data?.cards) ? item.data.cards : []).map((card: any) => {
          if (card?.id !== nestedItemId || card.type !== 'color') return card;
          const data = updateData(card.data || {});
          if (data === card.data) return card;
          changed = true;
          return { ...card, data };
        });
        return changed ? { ...item, data: { ...item.data, cards } } : item;
      });
    });
  }, [coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, selectedColorTargets, setAllItems, setPreferredColorDisplay, stateRef]);
  const handleSelectedColorPickerCommit = useCallback((hex: any, expectedScopeKey: any, expectedSelectionKey: any) => {
    if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex) || isReadOnly
        || expectedSelectionKey !== selectedColorSelectionKey || expectedScopeKey !== colorPickerScopeKey) return;
    const live: any = stateRef.current;
    if (!live || live.boardKey !== coordinatorBoardKey || live.loadedBoardKey !== coordinatorBoardKey
        || live.actorIdentity !== itemPresentationActorIdentity || live.isReadOnly || !live.boardLoaded
        || colorTargetsKey(getSelectedColorTargets(live.allItems, live.selectedItemIds, live.nestedSelection)) !== expectedSelectionKey) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const parsed = parseColorSwatchValue(hex, 'HEX');
    if (!parsed || selectedColorTargets.length === 0) return;
    setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
          || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded
          || colorTargetsKey(getSelectedColorTargets(current.allItems, current.selectedItemIds, current.nestedSelection)) !== expectedSelectionKey
          || makeColorPickerScopeKey(current.actorIdentity, current.boardKey,
            current.boardLoaded && current.loadedBoardKey === current.boardKey, current.isReadOnly, expectedSelectionKey) !== expectedScopeKey) return previous;
      const updateData = (data: any) => {
        const color = normalizeColorSwatchColor(parsed, data?.color?.space || 'HEX');
        if (!color) return data;
        const next = { ...data, color, ...(!data.captionModified ? { caption: createColorSwatchCaption(color) } : {}) };
        if (JSON.stringify(next.color) === JSON.stringify(data.color)
            && JSON.stringify(next.caption) === JSON.stringify(data.caption)) return data;
        next.modifiedAt = Date.now();
        return next;
      };
      const topLevelTargets = new Set<any>(selectedColorTargets.filter(target => target.type === 'top-level').map(target => target.itemId));
      const nestedTargets = new Map<any, any>(selectedColorTargets.filter(target => target.type === 'nested').map(target => [target.columnId, target.itemId]));
      return previous.map((item: any) => {
        if (item.type === 'color' && topLevelTargets.has(item.id)) {
          const data = updateData(item.data || {});
          return data === item.data ? item : { ...item, data };
        }
        const nestedItemId = item.type === 'column' ? nestedTargets.get(item.id) : null;
        if (!nestedItemId) return item;
        let changed = false;
        const cards = (Array.isArray(item.data?.cards) ? item.data.cards : []).map((card: any) => {
          if (card?.id !== nestedItemId || card.type !== 'color') return card;
          const data = updateData(card.data || {});
          if (data === card.data) return card;
          changed = true;
          return { ...card, data };
        });
        return changed ? { ...item, data: { ...item.data, cards } } : item;
      });
    });
  }, [colorPickerScopeKey, coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, selectedColorSelectionKey, selectedColorTargets, setAllItems, stateRef]);
  const handleToggleColorCaption = useCallback(async () => {
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const initial: any = stateRef.current;
    if (isReadOnly || !initial || initial.boardKey !== expectedBoardKey || initial.loadedBoardKey !== expectedBoardKey
        || initial.actorIdentity !== expectedActor || initial.isReadOnly || !initial.boardLoaded) return;
    const targets = getSelectedColorTargets(initial.allItems, initial.selectedItemIds, initial.nestedSelection);
    if (targets.length === 0) return;
    const expectedSelectionKey = colorTargetsKey(targets);
    const firstData = getColorTargetData(initial.allItems, targets[0]);
    if (!firstData) return;
    const showCaption = firstData.showCaption === false;

    if ((await finishActiveEditor(boardIdentity)) === false) return;

    const live: any = stateRef.current;
    if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded
        || colorTargetsKey(getSelectedColorTargets(live.allItems, live.selectedItemIds, live.nestedSelection)) !== expectedSelectionKey) return;
    const currentFirstData = getColorTargetData(live.allItems, targets[0]);
    if (!currentFirstData || (currentFirstData.showCaption !== false) === showCaption) return;

    const topLevelTargets = new Set<any>(targets.filter((target: any) => target.type === 'top-level').map((target: any) => target.itemId));
    const nestedTargets = new Map<any, any>(targets.filter((target: any) => target.type === 'nested').map((target: any) => [target.columnId, target.itemId]));
    const modifiedAt = Date.now();
    setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
          || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded
          || colorTargetsKey(getSelectedColorTargets(current.allItems, current.selectedItemIds, current.nestedSelection)) !== expectedSelectionKey) return previous;
      const previousFirstData = getColorTargetData(previous, targets[0]);
      if (!previousFirstData || (previousFirstData.showCaption !== false) === showCaption) return previous;
      return previous.map((item: any) => {
        if (item.type === 'color' && topLevelTargets.has(item.id)) {
          if ((item.data?.showCaption !== false) === showCaption) return item;
          return { ...item, data: { ...item.data, showCaption, modifiedAt } };
        }
        const nestedItemId = item.type === 'column' ? nestedTargets.get(item.id) : null;
        if (!nestedItemId) return item;
        let changed = false;
        const cards = (Array.isArray(item.data?.cards) ? item.data.cards : []).map((card: any) => {
          if (card?.id !== nestedItemId || card.type !== 'color' || (card.data?.showCaption !== false) === showCaption) return card;
          changed = true;
          return { ...card, data: { ...card.data, showCaption, modifiedAt } };
        });
        return changed ? { ...item, data: { ...item.data, cards } } : item;
      });
    });

    if (showCaption && targets.length === 1 && !getColorSwatchCaptionText(currentFirstData)) {
      const latest: any = stateRef.current;
      if (latest && latest.boardKey === expectedBoardKey && latest.loadedBoardKey === expectedBoardKey
          && latest.actorIdentity === expectedActor && !latest.isReadOnly && latest.boardLoaded
          && colorTargetsKey(getSelectedColorTargets(latest.allItems, latest.selectedItemIds, latest.nestedSelection)) === expectedSelectionKey) {
        setEditingItemId(targets[0].itemId);
      }
    } else if (!showCaption) {
      const selectedIds = new Set<any>(targets.map((target: any) => target.itemId));
      setEditingItemId((editing: any) => selectedIds.has(editing) ? null : editing);
    }
  }, [boardIdentity, coordinatorBoardKey, finishActiveEditor, isReadOnly, itemPresentationActorIdentity, setAllItems, setEditingItemId, stateRef]);
  const handleToggleLinkCaption = useCallback(async () => {
    if (!selectedLinkCaptionAvailable || selectedLinkCaptionTargets.length === 0 || isReadOnly) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const expectedScopeKey = linkCaptionScopeKey;
    const expectedSelectionKey = selectedLinkCaptionSelectionKey;
    const initialState: any = stateRef.current;
    if (!initialState || initialState.boardKey !== expectedBoardKey || initialState.loadedBoardKey !== expectedBoardKey
        || initialState.actorIdentity !== expectedActor || initialState.isReadOnly || !initialState.boardLoaded
        || colorTargetsKey(getSelectedLinkTargets(initialState.allItems, initialState.selectedItemIds, initialState.nestedSelection)) !== expectedSelectionKey) return;
    const targets = selectedLinkCaptionTargets;
    const firstData = getLinkTargetData(initialState.allItems, targets[0]);
    if (!firstData) return;
    const showCaption = !isLinkCaptionVisible(firstData);
    const finished = await finishActiveEditor(boardIdentity);
    if (finished === false) return;
    const live: any = stateRef.current;
    if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded
        || colorTargetsKey(getSelectedLinkTargets(live.allItems, live.selectedItemIds, live.nestedSelection)) !== expectedSelectionKey
        || linkCaptionEdit.getCurrentContext().scopeKey !== expectedScopeKey
        || linkCaptionEdit.getCurrentContext().selectionKey !== expectedSelectionKey) return;
    const currentFirstData = getLinkTargetData(live.allItems, targets[0]);
    if (!currentFirstData || isLinkCaptionVisible(currentFirstData) === showCaption) return;
    const topLevelTargets = new Set<any>(targets.filter((target: any) => target.type === 'top-level').map((target: any) => target.itemId));
    const nestedTargets = new Map<any, any>(targets.filter((target: any) => target.type === 'nested').map((target: any) => [target.columnId, target.itemId]));
    const modifiedAt = Date.now();
    setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
          || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded
          || colorTargetsKey(getSelectedLinkTargets(current.allItems, current.selectedItemIds, current.nestedSelection)) !== expectedSelectionKey) return previous;
      return previous.map((item: any) => {
        if (item.type === 'link' && topLevelTargets.has(item.id)) {
          if (isLinkCaptionVisible(item.data) === showCaption) return item;
          return { ...item, data: { ...item.data, showCaption, modifiedAt } };
        }
        const nestedItemId = item.type === 'column' ? nestedTargets.get(item.id) : null;
        if (!nestedItemId) return item;
        let changed = false;
        const cards = (Array.isArray(item.data?.cards) ? item.data.cards : []).map((card: any) => {
          if (card?.id !== nestedItemId || card.type !== 'link' || isLinkCaptionVisible(card.data) === showCaption) return card;
          changed = true;
          return { ...card, data: { ...card.data, showCaption, modifiedAt } };
        });
        return changed ? { ...item, data: { ...item.data, cards } } : item;
      });
    });
    const target = targets[0];
    const presentationKey = target.type === 'nested'
      ? nestedItemPresentationKey(boardIdentity, target.columnId, target.itemId)
      : itemPresentationKey(boardIdentity, target.itemId);
    if (!showCaption) {
      linkCaptionEdit.requestEdit({ scopeKey: expectedScopeKey, selectionKey: expectedSelectionKey, presentationKey, action: 'finish' });
    } else if (targets.length === 1 && !getLinkCaptionText(currentFirstData)) {
      linkCaptionEdit.requestEdit({ scopeKey: expectedScopeKey, selectionKey: expectedSelectionKey, presentationKey, action: 'edit' });
    }
  }, [boardIdentity, coordinatorBoardKey, finishActiveEditor, isReadOnly, itemPresentationActorIdentity, linkCaptionEdit, linkCaptionScopeKey, selectedLinkCaptionAvailable, selectedLinkCaptionSelectionKey, selectedLinkCaptionTargets, setAllItems, stateRef]);
  const handleToggleLinkDisplayInfo = useCallback(async () => {
    if (!selectedLinkDisplayInfoAvailable || selectedLinkCaptionTargets.length === 0 || isReadOnly) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const expectedSelectionKey = selectedLinkCaptionSelectionKey;
    const initial: any = stateRef.current;
    if (!initial || initial.boardKey !== expectedBoardKey || initial.loadedBoardKey !== expectedBoardKey
        || initial.actorIdentity !== expectedActor || initial.isReadOnly || !initial.boardLoaded
        || colorTargetsKey(getSelectedLinkTargets(initial.allItems, initial.selectedItemIds, initial.nestedSelection)) !== expectedSelectionKey
        || !selectedLinkCaptionTargets.every((target: any) => canToggleRichLinkInfo(initial.allItems, target, interfaceScale))) return;
    const targets = selectedLinkCaptionTargets;
    const firstData = getLinkTargetData(initial.allItems, targets[0]);
    const mediaOnlyDisplay = isLinkMediaOnlyPreferred(firstData) ? 'showAll' : 'mediaOnly-preference';
    const finished = await finishActiveEditor(boardIdentity);
    if (finished === false) return;
    const live: any = stateRef.current;
    if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded
        || colorTargetsKey(getSelectedLinkTargets(live.allItems, live.selectedItemIds, live.nestedSelection)) !== expectedSelectionKey
        || linkCaptionEdit.getCurrentContext().scopeKey !== linkCaptionScopeKey
        || linkCaptionEdit.getCurrentContext().selectionKey !== expectedSelectionKey
        || !targets.every((target: any) => canToggleRichLinkInfo(live.allItems, target, interfaceScale))) return;
    const liveFirst = getLinkTargetData(live.allItems, targets[0]);
    if (!liveFirst || isLinkMediaOnlyPreferred(liveFirst) !== isLinkMediaOnlyPreferred(firstData)) return;
    const topLevelTargets = new Set<any>(targets.filter((target: any) => target.type === 'top-level').map((target: any) => target.itemId));
    const nestedTargets = new Map<any, any>(targets.filter((target: any) => target.type === 'nested').map((target: any) => [target.columnId, target.itemId]));
    const modifiedAt = Date.now();
    setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
          || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded
          || colorTargetsKey(getSelectedLinkTargets(current.allItems, current.selectedItemIds, current.nestedSelection)) !== expectedSelectionKey
          || !targets.every((target: any) => canToggleRichLinkInfo(current.allItems, target, interfaceScale))) return previous;
      return previous.map((item: any) => {
        if (item.type === 'link' && topLevelTargets.has(item.id)) {
          const data = item.data || {};
          if (!canToggleRichLinkInfo(current.allItems, { type: 'top-level', itemId: item.id }, interfaceScale)) return item;
          return { ...item, data: { ...data, mediaOnlyDisplay, modifiedAt } };
        }
        const nestedItemId = item.type === 'column' ? nestedTargets.get(item.id) : null;
        if (!nestedItemId) return item;
        let changed = false;
        const cards = (Array.isArray(item.data?.cards) ? item.data.cards : []).map((card: any) => {
          if (card?.id !== nestedItemId || card.type !== 'link') return card;
          const data = card.data || {};
          if (!canToggleRichLinkInfo(current.allItems, { type: 'nested', columnId: item.id, itemId: nestedItemId }, interfaceScale)) return card;
          changed = true;
          return { ...card, data: { ...data, mediaOnlyDisplay, modifiedAt } };
        });
        return changed ? { ...item, data: { ...item.data, cards } } : item;
      });
    });
  }, [boardIdentity, coordinatorBoardKey, finishActiveEditor, interfaceScale, isReadOnly, itemPresentationActorIdentity, linkCaptionEdit, linkCaptionScopeKey, selectedLinkCaptionSelectionKey, selectedLinkCaptionTargets, selectedLinkDisplayInfoAvailable, setAllItems, stateRef]);
  const handleToggleLinkPreview = useCallback(async () => {
    if (!selectedLinkPreviewAvailable || selectedLinkCaptionTargets.length !== 1 || isReadOnly) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const expectedSelectionKey = selectedLinkCaptionSelectionKey;
    const targets = selectedLinkCaptionTargets;
    const initial: any = stateRef.current;
    if (!initial || initial.boardKey !== expectedBoardKey || initial.loadedBoardKey !== expectedBoardKey
        || initial.actorIdentity !== expectedActor || initial.isReadOnly || !initial.boardLoaded
        || colorTargetsKey(getSelectedLinkTargets(initial.allItems, initial.selectedItemIds, initial.nestedSelection)) !== expectedSelectionKey
        || !canToggleLinkPreview(getLinkTargetData(initial.allItems, targets[0]))) return;
    const firstData = getLinkTargetData(initial.allItems, targets[0]);
    const showMedia = firstData.showMedia === false;
    const finished = await finishActiveEditor(boardIdentity);
    if (finished === false) return;
    const live: any = stateRef.current;
    if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded
        || colorTargetsKey(getSelectedLinkTargets(live.allItems, live.selectedItemIds, live.nestedSelection)) !== expectedSelectionKey
        || linkCaptionEdit.getCurrentContext().scopeKey !== linkCaptionScopeKey
        || linkCaptionEdit.getCurrentContext().selectionKey !== expectedSelectionKey) return;
    const currentData = getLinkTargetData(live.allItems, targets[0]);
    if (!currentData || !canToggleLinkPreview(currentData)
        || currentData.showMedia !== firstData.showMedia) return;
    const target = targets[0];
    const modifiedAt = Date.now();
    setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
          || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded
          || colorTargetsKey(getSelectedLinkTargets(current.allItems, current.selectedItemIds, current.nestedSelection)) !== expectedSelectionKey) return previous;
      return previous.map((item: any) => {
        if (target.type === 'top-level' && item.type === 'link' && item.id === target.itemId) {
          if (!canToggleLinkPreview(item.data) || item.data.showMedia !== firstData.showMedia) return item;
          return { ...item, data: { ...item.data, showMedia, mediaOnlyDisplay: 'showAll', modifiedAt } };
        }
        if (target.type !== 'nested' || item.type !== 'column' || item.id !== target.columnId) return item;
        let changed = false;
        const cards = (Array.isArray(item.data?.cards) ? item.data.cards : []).map((card: any) => {
          if (card?.id !== target.itemId || card.type !== 'link'
              || !canToggleLinkPreview(card.data) || card.data.showMedia !== firstData.showMedia) return card;
          changed = true;
          return { ...card, data: { ...card.data, showMedia, mediaOnlyDisplay: 'showAll', modifiedAt } };
        });
        return changed ? { ...item, data: { ...item.data, cards } } : item;
      });
    });
  }, [boardIdentity, coordinatorBoardKey, finishActiveEditor, isReadOnly, itemPresentationActorIdentity, linkCaptionEdit, linkCaptionScopeKey, selectedLinkCaptionSelectionKey, selectedLinkCaptionTargets, selectedLinkPreviewAvailable, setAllItems, stateRef]);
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
        if (selectedItemPresentation?.type === 'table' && unsortedIds.has(selectedItemPresentation.itemId)
            && await selectedItemPresentation.finishEditing?.() === false) return false;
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
    const topLevelTodo = allItems.find((item: any) => item?.id === target.itemId && item.type === 'todo');
    const containingColumn: any = topLevelTodo ? null : allItems.find((item: any) => item?.type === 'column'
      && item.data?.cards?.some((card: any) => card?.id === target.itemId && card.type === 'todo'));
    const todo = topLevelTodo || containingColumn?.data?.cards?.find((card: any) => card?.id === target.itemId && card.type === 'todo');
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
    setSelectionBox,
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
    const arrowIds = new Set(allItems.filter((candidate: any) => candidate.type === 'arrow').map((candidate: any) => candidate.id));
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
  const convertNoteOrDocument = useCallback(async (item: any, { openDocument = true } = {}) => {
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
      if (openDocument && isCurrent() && targetType === 'document') {
        const liveItems = operationCoordinator.getBoard(boardKey)?.items || stateRef.current?.allItems || [];
        const converted = findWorkspaceItem(liveItems, item.id);
        if (converted?.type === 'document') void filePreviewNavigationRef.current?.openFile(converted);
      }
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

  const createUnsortedItemFromToolbar = useCallback((
    rawType: string, beforeId: any = null, suppliedColorData: any = null,
    { dataOverrides, selectOnCreate, reveal = true, focusEditor = true }: {
      dataOverrides?: Record<string, unknown>; selectOnCreate?: boolean; reveal?: boolean; focusEditor?: boolean;
    } = {}
  ) => {
    if (!isSupportedUnsortedToolbarDrop(rawType)) return false;

    const source: any = stateRef.current;
    if (!source || source.isReadOnly || isReadOnly || !boardLoaded || !source.boardLoaded
        || source.loadedBoardKey !== source.boardKey) return false;
    const dragSession: any = toolbarDragStateRef.current;
    const colorData = rawType === 'color' && isValidColorSwatchData(suppliedColorData)
      ? suppliedColorData
      : rawType === 'color' && dragSession?.type === 'color' && isValidColorSwatchData(dragSession.creationData)
        ? dragSession.creationData
        : null;
    clearToolbarDrag();

    const spec = resolveDropSpec(rawType);
    const tool = toolRegistry[spec.type];
    if (!tool) return false;

    const { actorIdentity, boardKey } = source;
    const id = createId();
    const item = {
      id,
      type: spec.type,
      section: SECTION_UNSORTED,
      x: 0,
      y: 0,
      data: { ...tool.getInitialData(), ...spec.dataOverrides, ...colorData, ...dataOverrides, createdAt: Date.now() }
    };
    if (spec.type === 'board' && item.data.label?.trim()) Object.assign(item.data, selectBoardAutoColor({ title: item.data.label,
      locale: source.locale, createdAt: source.createdAt, palette: source.defaultColorPalette,
      items: source.allItems || source.items }));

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
    const select = selectOnCreate ?? tool.selectOnCreate;
    setIsUnsortedOpen(true);
    setNestedSelection(null);
    setSelectedItemIds(select ? [id] : []);
    setEditingItemId(select && tool.editOnCreate && focusEditor ? id : null);
    if (reveal) setUnsortedReveal({ boardKey, actor: actorIdentity, id });
    return true;
  }, [boardLoaded, clearToolbarDrag, isReadOnly, setAllItems, setIsUnsortedOpen, setNestedSelection, setSelectedItemIds, stateRef]);

  type UnsortedToolbarColumn = { id: string; slot: ColumnDropSlot; createdAt: number };

  function createUnsortedColumnToolbarItem(rawType: string, target: UnsortedToolbarColumn, suppliedColorData: unknown) {
    const current: any = stateRef.current;
    if (!canPlaceToolbarItem(current) || !isSupportedUnsortedToolbarDrop(rawType)) return;
    const { type, dataOverrides } = resolveDropSpec(rawType);
    if (!canBeColumnCard({ type })) return;
    const destination = current.allItems.find((item: any) => item.id === target.id && item.type === 'column'
      && itemSection(item) === SECTION_UNSORTED && !item.data?.locked);
    if (!destination) return;
    const colorData = rawType === 'color' && typeof suppliedColorData === 'object'
      && isValidColorSwatchData(suppliedColorData) ? suppliedColorData : null;
    const data = { ...toolRegistry[type].getInitialData(), ...dataOverrides, ...colorData };
    if (type === 'board' && data.label?.trim()) Object.assign(data, selectBoardAutoColor({ title: data.label,
      locale: current.locale, createdAt: current.createdAt, palette: current.defaultColorPalette,
      items: current.allItems }));
    insertToolbarCardIntoColumn(destination, target.slot, type, data, target.createdAt);
  }

  const handleUnsortedBoardToolbarDrop = (itemId: any, rawType: any, beforeId: any = null, containerId: any = null,
    suppliedColorData: any = null, columnTarget: UnsortedToolbarColumn | null = null) => {
    const initial: any = stateRef.current;
    const creationData = rawType === 'color' && isValidColorSwatchData(suppliedColorData)
      ? suppliedColorData
      : rawType === 'color' ? readColorSwatchDragData(null, toolbarDragStateRef.current) : null;
    const scope = captureDropSourceScope(initial);
    const reference = findWorkspaceItem(initial?.allItems, itemId);
    const targetId = getBoardReferenceId(reference);
    clearBoardDropHover();
    const fallback = () => {
      if (!isDropSourceScopeCurrent(stateRef.current, scope)) return;
      if (columnTarget) createUnsortedColumnToolbarItem(rawType, columnTarget, creationData);
      else createUnsortedItemFromToolbar(rawType, beforeId, creationData);
    };
    void (async () => {
      const result = await boardReferenceToolbarDrop.prepareDrop({ itemId, boardId: targetId, rawType, containerId });
      if (!isDropSourceScopeCurrent(stateRef.current, scope)) return;
      if (result === 'ineligible') { fallback(); return; }
      if (result !== 'eligible') return;
      await boardReferenceToolbarDrop.createOnBoard({ itemId, boardId: targetId, rawType, containerId, creationData });
    })();
  };

  function canPlaceToolbarItem(current: any) {
    return !isReadOnly && boardLoaded && Boolean(current?.boardLoaded)
      && current.loadedBoardKey === current.boardKey && !current.isReadOnly;
  }

  function findToolbarDropColumn(type: string | null, worldX: number, worldY: number) {
    if (!type || !toolRegistry[type] || !canBeColumnCard({ type })) return null;
    return findItemAt(worldX, worldY, (item: any) => item.type === 'column' && !item.data?.locked);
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
  const placeCanvasToolbarItem = (dragType: any, worldX: any, worldY: any, clientY: number | null, createdAt: any, suppliedColorData: any = null, viewport?: ToolbarViewport, hotspot?: { x: number; y: number }) => {
    const current: any = stateRef.current;
    if (!canPlaceToolbarItem(current)) return;
    const dropSpec = resolveDropSpec(dragType);
    const type = dropSpec.type;
    if (!toolRegistry[type]) return;
    const tool = toolRegistry[type];
    function resolveColorData() {
      const dragSession: any = toolbarDragStateRef.current;
      return dragType === 'color' && isValidColorSwatchData(suppliedColorData)
        ? suppliedColorData
        : dragType === 'color' && dragSession?.type === 'color' && isValidColorSwatchData(dragSession.creationData)
          ? dragSession.creationData
          : null;
    }

    const colorData = resolveColorData();
    const initialData = { ...tool.getInitialData(), ...dropSpec.dataOverrides, ...colorData };
    if (type === 'board' && initialData.label?.trim()) Object.assign(initialData, selectBoardAutoColor({ title: initialData.label,
      locale: current.locale, createdAt: current.createdAt, palette: current.defaultColorPalette,
      items: current.allItems || current.items }));
    const { w: itemWidth, h: itemHeight } = getItemSize({ type, data: initialData });

    if (type === 'arrow') {
      placeDefaultArrow(worldX, worldY, viewport);
      return;
    }

    const targetColumn = clientY === null ? null : findToolbarDropColumn(type, worldX, worldY);
    if (targetColumn && clientY !== null) {
      insertToolbarCardIntoColumn(targetColumn, getColumnDropSlot(boardRef.current, targetColumn.id, clientY), type, initialData, createdAt);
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
    setNestedSelection(null);
    setSelectedItemIds(tool.selectOnCreate ? [newItem.id] : []);
    setEditingItemId(tool.selectOnCreate && tool.editOnCreate ? newItem.id : null);
  };

  const getToolbarColor = () => {
    const cycleKey = `${stateRef.current?.actorIdentity || ''}\u0000${coordinatorBoardKey || ''}`;
    if (colorPaletteCycleRef.current.boardKey !== cycleKey) colorPaletteCycleRef.current = { boardKey: cycleKey, index: 0 };
    const palette = getDrawingPalette(coordinatorBoard?.payload?.createdAt, coordinatorBoard?.payload?.defaultColorPalette);
    const hex = palette[colorPaletteCycleRef.current.index % palette.length] || DEFAULT_COLOR_SWATCH_HEX;
    return { cycleKey, data: createColorSwatchData(hex, userSettings.preferredColorDisplay) };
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
    const color = type === 'color' ? getToolbarColor() : null;
    if (isUnsortedOpen) setIsUnsortedOpen(false);
    placeCanvasToolbarItem(type, x, y, null, createdAt, color?.data, viewport);
    if (color) colorPaletteCycleRef.current.index += 1;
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
    const color = type === 'color' ? getToolbarColor() : null;
    const creationData = color?.data ?? null;
    if (creationData) e.dataTransfer.setData(COLOR_SWATCH_DRAG_MIME, JSON.stringify(creationData));
    const spec = resolveDropSpec(type);
    const tool = toolRegistry[spec.type];
    const scale = latestTransformRef.current.scale;
    const dimensions = spec.type === 'arrow' ? TOOLBAR_LINE_PREVIEW_SIZE : (() => {
      const { w, h } = getItemSize({ type: spec.type, data: { ...tool?.getInitialData(), ...spec.dataOverrides, ...creationData } });
      return { width: w, height: h };
    })();
    const hotspot = getToolbarDragHotspot(spec.type, dimensions.width, dimensions.height, scale);
    setToolbarDragSession(tool
      ? { type, boardKey: sourceBoardKey, sourceBoardKey, colorCycleKey: color?.cycleKey, token: createId(), actorIdentity: stateRef.current?.actorIdentity, authUserId: authState?.userId || null, hasNavigated: false, creationData, hotspot }
      : null);
    if (tool) startToolbarDragPreview({ event: e.nativeEvent, type, fallbackType: spec.type, scale, hotspot, creationData });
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
    if (dragType === 'comment' && commentToolbarDrop.drop(e, activeToolbarDragToken)) return;
    commentToolbarDrop.clear();
    const session = toolbarDragStateRef.current;
    const hotspot = session?.type === dragType ? session.hotspot : undefined;
    const creationData = dragType === 'color' ? readColorSwatchDragData(e, session) : null;
    const { x: worldX, y: worldY } = toWorld(e);
    const createdAt = performance.timeOrigin + e.timeStamp;
    const { clientY } = e;
    const targetReference = getBoardReferenceDropTarget(allItems, e.target);
    if (targetReference) {
      const { itemId, containerId } = targetReference;
      const targetId = getBoardReferenceId(targetReference.item);
      const scope = captureDropSourceScope(stateRef.current);
      const fallback = () => {
        if (isDropSourceScopeCurrent(stateRef.current, scope)) placeCanvasToolbarItem(dragType, worldX, worldY, clientY, createdAt, creationData, undefined, hotspot);
      };
      void (async () => {
        const result = await boardReferenceToolbarDrop.prepareDrop({ itemId, boardId: targetId, rawType: dragType, containerId });
        if (!isDropSourceScopeCurrent(stateRef.current, scope)) return;
        if (result === 'ineligible') { fallback(); return; }
        if (result !== 'eligible') return;
        await boardReferenceToolbarDrop.createOnBoard({ itemId, boardId: targetId, rawType: dragType, containerId, creationData });
      })();
      return;
    }
    placeCanvasToolbarItem(dragType, worldX, worldY, clientY, createdAt, creationData, undefined, hotspot);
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
    if (!initialEntry || initialEntry.item?.type === 'arrow' || typeof trashPanel.onRestoreAt !== 'function') return false;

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
    if (!selectedEntry || selectedEntry.item?.type === 'arrow') return false;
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
    if (session.type === 'comment' && commentToolbarDrop.hover(event, session.token)) {
      setDropTargetColumnId(null);
      clearBoardDropHover();
      return;
    }
    if (session.type !== 'comment') commentToolbarDrop.clear();

    const { x, y } = toWorld(event);
    const hoverColumn = findToolbarDropColumn(activeToolbarDropType, x, y);
    const hoverBoardReference = getBoardReferenceDropTarget(current.allItems, event.target);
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
      const nextTargetReference = getBoardReferenceDropTarget(stateRef.current?.allItems, nextTarget);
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
    if (!canPlaceToolbarItem(stateRef.current) || findItemAt(worldX, worldY, (item: any) => item.type !== 'arrow')) return;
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

  const getRecoveryArchiveRestoreContext = useCallback(() => {
    const current: any = stateRef.current;
    const boardKey = current?.boardKey;
    const board = boardKey ? operationCoordinator.getBoard(boardKey) : null;
    return {
      actorId: current?.actorIdentity || '', authUserId: current?.actorId || null,
      boardKey, stableBoardId: current?.stableBoardId, namespace: current?.namespace,
      boardLoaded: current?.boardLoaded === true, loadedBoardKey: current?.loadedBoardKey,
      canEdit: current?.canWriteBoardItems === true, isReadOnly: current?.isReadOnly === true,
      accessRole: current?.accessRole, boardTrashed: current?.boardTrashed === true,
      editingItemId: current?.editingItemId, activeEditor: current?.activeCommentEditor === true || filePreviewNavigation.isOpen,
      board, coordinator: operationCoordinator, refreshBoard, setItems: setAllItems,
      onUnauthorized: handleUnauthorized
    };
  }, [filePreviewNavigation.isOpen, handleUnauthorized, operationCoordinator, refreshBoard, setAllItems]);

  function renderDocumentEditor() {
    const document = filePreviewNavigation.document;
    const containerId = filePreviewNavigation.containerId;
    const recoveryKey = document && (containerId
      ? nestedItemPresentationKey(boardIdentity, containerId, document.id)
      : itemPresentationKey(boardIdentity, document.id));
    return (
      filePreviewNavigation.isOpen && filePreviewNavigation.isDocument && <DocumentEditor
              item={document}
              recoveryKey={recoveryKey || undefined}
              readOnly={isReadOnly}
              onUpdateData={(dataPatch: any) => updateDocumentData(filePreviewNavigation.document?.id, dataPatch)}
              onClose={() => {
                if (!filePreviewNavigation.request?.returnPath) {
                  lastBoardPathRef.current = filePreviewNavigation.request?.location?.namespace === 'shared'
                    ? getSharedBoardPath(filePreviewNavigation.request.location.boardId)
                    : getBoardPathForId(currentBoardId, breadcrumbs[breadcrumbs.length - 1]?.title, homeBoardId);
                }
                filePreviewNavigation.closeFile();
              }}
              scopeKey={filePreviewNavigation.scopeKey}
              status={filePreviewNavigation.request?.phase || 'error'}
              error={filePreviewNavigation.error}
              onRetry={filePreviewNavigation.retry}
              returnFocusRef={filePreviewNavigation.returnFocusRef}
            />
    );
  }

  function renderFilePreview() {
    return (
      filePreviewNavigation.isOpen && !filePreviewNavigation.isDocument && <FilePreviewModal
              path={filePreviewNavigation.path}
              attachment={filePreviewNavigation.attachment}
              item={filePreviewNavigation.item}
              canNavigateImage={filePreviewNavigation.canNavigateImage}
              onNavigateImage={filePreviewNavigation.navigateImage}
              onDrawOn={!isReadOnly ? () => {
                filePreviewNavigation.closeFile();
                startDrawing();
              } : undefined}
              onReplaceImage={!isReadOnly && filePreviewNavigation.item?.id && filePreviewNavigation.attachment?.id
                ? (file: File) => uploadToFileCard(filePreviewNavigation.item.id, filePreviewNavigation.attachment.id, [file])
                : undefined}
              scopeKey={filePreviewNavigation.scopeKey}
              title={filePreviewNavigation.title}
              status={filePreviewNavigation.request?.phase || 'error'}
              error={filePreviewNavigation.error}
              onClose={() => {
                if (!filePreviewNavigation.request?.returnPath) {
                  lastBoardPathRef.current = filePreviewNavigation.request?.location?.namespace === 'shared'
                    ? getSharedBoardPath(filePreviewNavigation.request.location.boardId)
                    : getBoardPathForId(currentBoardId, breadcrumbs[breadcrumbs.length - 1]?.title, homeBoardId);
                }
                filePreviewNavigation.closeFile();
              }}
              onRetry={filePreviewNavigation.retry}
              returnFocusRef={filePreviewNavigation.returnFocusRef}
            />
    );
  }

  function renderDrawingToolbar() {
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

  function renderBoardExportMenu(compact = false) {
    if (isHomeBoard || presentationActive) return null;
    return <BoardExportMenu key={boardIdentity} compact={compact} className={compact ? 'mila-compact-export-action' : undefined}
      onExport={boardExport.exportBoard} busy={boardExport.busy} error={boardExport.error}
      onDismissError={boardExport.dismissError} disabled={!boardLoaded || loadedBoardKey !== coordinatorBoardKey}
      attachmentCount={exportAttachmentCount} />;
  }

  function renderTopBar() {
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

  function renderQuickNotes() {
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

  function renderSaveRecovery() {
    return (
      <SaveRecoveryBanner
              status={operationCoordinator.status}
              message={operationCoordinator.retryBlockedMessage || operationCoordinator.error}
              canRetry={operationCoordinator.canRetryPending}
              protocolBlocked={operationCoordinator.protocolBlocked}
              updateRequired={operationCoordinator.protocolBlocked || (operationCoordinator.recoveryInvalid && !operationCoordinator.legacyRecovery && !operationCoordinator.recoveryUnavailable)}
              canReloadApp={operationCoordinator.canReloadApp}
              legacyRecovery={operationCoordinator.legacyRecovery}
              legacyRecoveryVersion={operationCoordinator.legacyRecoveryVersion}
              legacyRecoveryRemaining={operationCoordinator.legacyRecoveryRemaining}
              legacyRecoveryCheckFailed={operationCoordinator.legacyRecoveryCheckFailed}
              storageUnavailable={operationCoordinator.recoveryUnavailable}
              onRetry={() => { void operationCoordinator.retryPending?.(); }}
              onReloadApp={() => operationCoordinator.reloadApp?.()}
              onExport={() => operationCoordinator.exportRecovery?.()}
              onDiscard={() => {
                const prompt = operationCoordinator.legacyRecovery
                  ? `Discard only the legacy v${operationCoordinator.legacyRecoveryVersion} recovery data and reload? Other legacy records and v4 recovery data will be kept.`
                  : 'Discard unsaved work and reload saved boards?';
                if (window.confirm(prompt)) operationCoordinator.discardAndReload?.();
              }}
              abovePresentationFocus={Boolean(presentationFocusItem)}
            />
    );
  }

  const renameTitleTriggerRef = useRef<HTMLButtonElement>(null);
  const canRenameCurrentBoard = !isHomeBoard && canWriteLoadedBoard && !drawingMode && !presentationActive;
  const renameBoardTitle = useBoardTitleRename({
    stateRef, coordinator: operationCoordinator, finishActiveEditor, refreshBoard,
    styleBoardTitle: applyBoardAutoStyleOnName, onNotice: setItemActionNotice
  });

  function renderBoardHeader() {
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
              onFitContent={() => (viewMode === 'fit' ? toggleFitContent : fitContent)(items, gridSize)}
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

  function renderSearch() {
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

  function renderCrossBoardDrop() {
    return (
      crossBoardDrag && (
              <div
                ref={crossBoard.overlayRef}
                className="pointer-events-none fixed left-0 top-0 z-drag"
                style={{ transform: `translate3d(${crossBoardDrag.clientX}px, ${crossBoardDrag.clientY}px, 0)` }}
              >
                <div style={{ transform: `scale(${transform.scale || 1})`, transformOrigin: '0 0' }}>
                  {crossBoardDrag.items.map((draggedItem: any) => {
                    const offset = crossBoardDrag.offsets?.[draggedItem.id];
                    const size = crossBoardDrag.itemSizes?.[draggedItem.id];
                    const offsetX = offset && Number.isFinite(offset.dx) ? offset.dx : (size?.w || 0) / 2;
                    const offsetY = offset && Number.isFinite(offset.dy) ? offset.dy : (size?.h || 0) / 2;
                    const isOverTarget = Boolean(dropTargetBoardItemId || dropTargetBreadcrumbBoardId || dropTargetColumnId);
                    return (
                      <div
                        key={draggedItem.id}
                        className={`absolute transition-opacity duration-normal ${isOverTarget ? 'opacity-60' : 'opacity-95'}`}
                        style={{ transform: `translate3d(${-offsetX}px, ${-offsetY}px, 0)` }}
                      >
                        <div className={`mila-drag-visual-inner ${isOverTarget ? 'mila-drag-visual-over-board' : ''}`}>
                          <BoardItem
                            item={{ ...draggedItem, x: 0, y: 0, section: SECTION_CANVAS }}
                            measurementItem={{ ...draggedItem, x: 0, y: 0, section: SECTION_CANVAS }}
                            isPreview
                            theme={theme}
                            adapt={adapt}
                            childCount={crossBoardDrag.childCounts?.[draggedItem.id]}
                            childCounts={crossBoardDrag.childCounts || {}}
                            attachments={crossBoardDrag.attachments || {}}
                            attachmentBasePath={boardAttachmentPath}
                            interfaceScale={interfaceScale}
                            use24HourTime={use24HourTime}
                            tableLocale={userSettings.localization.language}
                            currencyDefault={userSettings.localization.currency}
                            titleTodoLists={userSettings.titleTodoLists === true}
                            deleteCompletedTasks={userSettings.deleteCompletedTasks === true}
                            doubleClickNotes={userSettings.doubleClickNotes === true}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )
    );
  }

  function renderSharing() {
    return (
      sharedModalOpen && <SharingModal returnFocusRef={sharingTriggerRef} key={isReadOnly || sharingModalMode !== 'share' ? 'shared' : currentBoardId} boardId={isReadOnly || sharingModalMode !== 'share' ? null : currentBoardId} boardTitle={breadcrumbs[breadcrumbs.length - 1]?.title} ownerUser={{ userId: authState?.userId, name: accountName || authState?.username || userSettings?.name, email: authState?.email || userSettings?.email, avatarColor: userSettings?.avatarColor, avatarEmoji: userSettings?.avatarEmoji }} notice={inviteNotice} initialTab={sharingModalMode === 'share' ? 'share' : 'shared'} onUnauthorized={handleUnauthorized} onClose={() => { setSharedModalOpen(false); setInviteNotice(''); }} onOpenShared={async (id: any) => {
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

  function renderTrash() {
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

  function renderContextMenu() {
    if (contextMenu.unsorted) {
      if (!contextMenu.visible || !canOpenUnsortedMenu || contextMenu.boardKey !== coordinatorBoardKey
          || contextMenu.actor !== itemPresentationActorIdentity) return null;
      const canSelectUnsorted = visibleUnsortedItems.some((item: any) => item.type !== 'arrow');
      return <BoardContextMenu contextMenu={contextMenu} onClose={closeContextMenu}
        canUndo={canUndo && !historyReadOnly} onUndo={() => runUnsortedAction(handleUndo)}
        canRedo={canRedo && !historyReadOnly} onRedo={() => runUnsortedAction(handleRedo)}
        onSelectAll={canSelectUnsorted ? () => runUnsortedAction(() => {
          clearAttachedThreadSelection();
          setNestedSelection(null);
          setSelectedItemIds(selectSectionItems(stateRef.current.allItems, SECTION_UNSORTED)
            .filter(item => item.type !== 'arrow').map(item => item.id));
        }) : undefined}
        onCreateItem={(type: string, dataOverrides?: Record<string, unknown>, options?: { selectOnCreate?: boolean }) => {
          const initialFocus = document.activeElement;
          return runUnsortedAction(() => {
            createUnsortedItemFromToolbar(type, null, null, {
              dataOverrides, selectOnCreate: options?.selectOnCreate, reveal: true,
              focusEditor: document.activeElement === initialFocus
            });
          });
        }}
        canPaste={canPasteContextMenu}
        onPaste={() => {
          if (trashClipboard.tryPaste({ section: SECTION_UNSORTED })) {
            closeContextMenu();
          } else {
            void runUnsortedAction(() => {
              if (copyCommands.canPasteItems(null, SECTION_UNSORTED)) {
                copyCommands.run(copyCommands.paste({ section: SECTION_UNSORTED }));
              }
            });
          }
        }} />;
    }
    return (
      contextMenu.visible && !presentationActive && (!isReadOnly || hasMenuInReadOnlyBoard(contextItem?.type)) && (
              <BoardContextMenu
                contextMenu={contextMenu}
                contextItem={contextItem}
                selectedItems={contextSelection}
                selectionHasUnsorted={contextSelectionHasUnsorted}
                selectionCanGroup={contextSelectionCanGroup}
                selectionCanConnectWithLines={canConnect}
                selectionCanStack={contextSelectionCanStack}
                selectionAllLocked={contextSelectionAllLocked}
                nestedGroupHasLockedContainer={nestedGroupHasLockedContainer}
                boardBackgroundColor={boardBackgroundColor}
                gridStyle={boardBackground.gridStyle}
                gridSize={gridSize}
                boardImages={boardImages}
                contextContainer={contextMenu.columnId && allItems.find((item: any) => item.id === contextMenu.columnId)}
                sidebarCardGitHub={contextMenu.sidebarCardAnchor && (contextItem?.type === 'note' || contextItem?.type === 'todo' || contextItem?.type === 'link') && contextItem.id === selectedItemPresentation?.itemId
                  ? getSidebarGitHubProps() : undefined}
                sidebarLinkActions={contextMenu.sidebarCardAnchor && contextItem?.type === 'link'
                  && contextItem.id === selectedItemPresentation?.itemId ? {
                    previewActive: Boolean(selectedLinkPreviewActive),
                    onPreview: selectedLinkPreviewAvailable ? () => { void handleToggleLinkPreview(); } : undefined,
                    infoVisible: !selectedLinkMediaOnlyPreferred,
                    onDisplayInfo: selectedLinkDisplayInfoAvailable ? () => { void handleToggleLinkDisplayInfo(); } : undefined
                  } : undefined}
                sidebarTodoTaskActions={contextMenu.sidebarCardAnchor && contextItem?.type === 'todo'
                  && contextItem.id === selectedItemPresentation?.itemId && selectedItemPresentation.selectedTaskId
                  ? { dueVisible: selectedItemPresentation.selectedTaskShowDueDate,
                      onToggleDueDate: selectedItemPresentation.toggleTaskDueDate,
                      onAssign: selectedItemPresentation.openAssignments,
                      disabled: !commentActions.canWriteItems || commentActions.hasPending }
                  : undefined}
                allowTrashShortcut={!drawingMode && !boardTemplates.open && !getBoardKeyboardShortcutsDisabled(true)}
                onClose={closeContextMenu}
                onUndo={() => { handleUndo(); closeContextMenu(); }}
                canUndo={canUndo && !historyReadOnly && !drawingMode}
                onRedo={() => { handleRedo(); closeContextMenu(); }}
                canRedo={canRedo && !historyReadOnly && !drawingMode}
                onUpdateItemData={updateItemData}
                onSendToFront={sendSelectionToFront}
                onSendToBack={sendSelectionToBack}
                onDuplicate={() => {
                  if (!contextMenu.nestedGroup || sameNestedCommandSelection(contextMenu.nestedGroup, stateRef.current?.nestedSelection)) duplicateSelection();
                }}
                onCreateSyncedCopy={cardMenus[contextItem?.type]?.syncedCopy
                  ? () => copyCommands.run(copyCommands.createSyncedCopy(contextItem, contextMenu.columnId))
                  : undefined}
                onDelete={contextMenu.nestedGroup || contextMenu.columnId
                  ? () => { deleteNestedCard(contextMenu.nestedGroup ?? { columnId: contextMenu.columnId, cardId: contextMenu.itemId }); closeContextMenu(); }
                  : deleteSelection}
                onSelectAll={selectAllItems}
                onCreateItem={createFromContextMenu}
                doubleClickNotes={userSettings.doubleClickNotes !== false}
                onSetBoardBackground={setBoardBackgroundColor}
                onToggleDotGrid={toggleDotGrid}
                onResetBoardBackground={resetBoardBackground}
                canResetBoardBackground={boardBackground.gridStyle !== canvasSettings.gridStyle || Boolean(backgroundValue?.color)}
                onOpenInNewTab={openBoardInNewTab}
                onCopyBoardLink={copyBoardLink}
                onFindOriginalBoard={findOriginalBoard}
                boardReferenceAvailable={Boolean(getAvailableBoardReferenceId(contextItem, childCounts))}
                canChangeBoardTemplate={!isReadOnly && !sharedBoardMode && accessRole === 'owner'
                  && !boardTrashed && !presentationActive}
                getBoardTemplateState={getBoardTemplateState}
                onSetBoardTemplate={setBoardTemplate}
                onCopy={() => {
                  if (contextMenu.nestedGroup && !sameNestedCommandSelection(contextMenu.nestedGroup, stateRef.current?.nestedSelection)) return;
                  if (copySelection()) void copyCommands.writeClipboardToSystem();
                }}
                onCut={() => {
                  if (contextMenu.nestedGroup && !sameNestedCommandSelection(contextMenu.nestedGroup, stateRef.current?.nestedSelection)) return;
                  if (cutSelection()) void copyCommands.writeClipboardToSystem();
                }}
                onRename={contextMenu.columnId ? contextMenu.onRenameNested : renameItem}
                onConvertColumn={convertColumn}
                onConvertNoteOrDocument={convertNoteOrDocument}
                onCopyToDocument={copyToDocument}
                onMoveToBoard={!sharedBoardMode && accessRole === 'owner' ? openMovePicker : undefined}
                onToggleLock={contextMenu.nestedGroup || contextMenu.columnId
                  ? () => { toggleNestedCardLock(contextMenu.nestedGroup ?? { columnId: contextMenu.columnId, cardId: contextMenu.itemId }); closeContextMenu(); }
                  : toggleLockSelection}
                onGroupIntoColumn={groupSelectionIntoColumn}
                onConnectWithLines={connectSelectionWithLines}
                onCreateShortcut={createShortcut}
                onDownloadFile={downloadFile}
                onCopyFileLink={copyFileLink}
                onCopyLinkAddress={copyLinkAddress}
                canPasteStyles={canPasteStyles}
                canPaste={canPasteContextMenu}
                onPaste={() => {
                  const options = contextMenu.itemId
                    ? { fromContextMenu: true, columnId: contextMenu.columnId }
                    : { section: SECTION_CANVAS, point: toWorld({ clientX: contextMenu.x, clientY: contextMenu.y }), forceCanvas: true } as const;
                  if (contextMenu.itemId || !trashClipboard.tryPaste(options)) copyCommands.run(copyCommands.paste(options));
                  closeContextMenu();
                }}
                onPasteStyles={() => {
                  copyCommands.run(copyCommands.pasteStyles());
                  closeContextMenu();
                }}
                readOnly={isReadOnly}
              />
            )
    );
  }

  function renderBoardTemplates() {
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

  function renderSettings() {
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

  function renderReadOnlyNotice() {
    return (
      !logoutPending && currentBoardLoaded && serverReadOnly && <div className="absolute left-1/2 top-2 z-raised -translate-x-1/2 rounded-full bg-ink/90 px-4 py-1 text-xs text-white">{operationCoordinator.legacyRecovery ? 'Legacy recovery data is present · read only' : operationCoordinator.protocolBlocked ? 'Saving unavailable · read only' : operationCoordinator.recoveryUnavailable ? 'Recovery storage is unavailable · read only' : operationCoordinator.recoveryInvalid ? 'Recovery data is invalid · read only' : boardTrashed ? 'This board is in trash · read only' : isColumnContainer ? 'This board is now a column' : sharedBoardMode ? 'Viewing shared board · read only' : 'This board is read only'}</div>
    );
  }

  function getSidebarItemPresentation() {
    return selectedItemPresentation && selectedItemPresentationData ? {
      ...selectedItemPresentation,
      key: selectedItemPresentationKey,
      type: selectedItemPresentation.type,
      reactions: selectedItemPresentationData.reactions,
      gitAttachmentsReadOnly: selectedItemPresentationData.locked === true || Boolean(selectedItemPresentation.containerId
        && allItems.find((item: any) => item.id === selectedItemPresentation.containerId)?.data?.locked),
      titleVisible: selectedItemPresentationData.showTitle === true,
      backgroundColor: selectedItemPresentation.type === 'column'
        ? getColumnBackgroundColor(selectedItemPresentationData.backgroundColor)
        : getNoteBackgroundColor(selectedItemPresentationData.backgroundColor),
      accentColor: getItemAccentColor(selectedItemPresentationData.color),
      collapsed: selectedItemPresentationData.collapsed === true,
      toggleTitle: selectedItemPresentation.toggleTitle,
      setBackground: selectedItemPresentation.setBackground,
      setAccent: selectedItemPresentation.setAccent,
      setCollapsed: selectedItemPresentation.type === 'comment' && !selectedItemPresentation.containerId
        ? selectedItemPresentation.setCollapsed
        : undefined
    } : null;
  }

  function canCommentFromSidebar() {
    return selectedCommentAvailable || Boolean(selectedItemPresentation?.type === 'todo' && canEditLoadedBoard
      && commentActions.canWrite && (activeEditorMode === 'todo'
        ? selectedItemPresentation.commentOnEditingTask : selectedItemPresentation.selectedTaskId));
  }

  function getSidebarCommentAction() {
    if (selectedItemPresentation?.type === 'todo') {
      if (activeEditorMode === 'todo' && selectedItemPresentation.commentOnEditingTask) {
        return selectedItemPresentation.commentOnEditingTask;
      }
      if (selectedItemPresentation.selectedTaskId) return selectedItemPresentation.commentOnTask;
    }
    return handleCommentSelectedItem;
  }

  function getSidebarLabelScopeKey() {
    return `${authState?.userId || ''}\u0000${coordinatorBoardKey}\u0000${stableBoardId}\u0000${sharedBoardMode ? 'shared' : 'owner'}`;
  }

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

  function getSidebarColorPickerHex() {
    return getColorSwatchHex(getColorTargetData(allItems, selectedColorTarget)?.color) || FALLBACK_PICKER_HEX;
  }

  function getSidebarSuggestedColors() {
    return coordinatorBoard?.payload?.defaultColorPalette;
  }

  function shouldRenderSidebar() {
    return (!serverReadOnly || preserveToolbarDragSource || selectedItemSupportsGit) && !presentationActive;
  }

  async function returnToSidebarTools(trigger: HTMLButtonElement) {
    const source = stateRef.current;
    if (!source?.canSelectItems || !source.boardLoaded || source.loadedBoardKey !== source.boardKey) return;
    const isCurrentSelection = () => {
      const current = stateRef.current;
      return current?.canSelectItems && current.boardIdentity === source.boardIdentity
        && current.loadedBoardKey === source.boardKey && current.selectedItemIds === source.selectedItemIds
        && current.nestedSelection === source.nestedSelection
        && (!current.editingItemId || current.editingItemId === source.editingItemId);
    };
    try {
      if (await finishActiveEditor(source.boardIdentity) === false || !isCurrentSelection()) return;
      if (selectedItemPresentation?.type === 'table' && await selectedItemPresentation.finishEditing?.() === false) return;
    } catch {
      if (isCurrentSelection()) setItemActionNotice('Finish the open editor before returning to tools.');
      return;
    }
    if (!isCurrentSelection()) return;
    closeContextMenu();
    clearAttachedThreadSelection();
    setEditingItemId(null);
    setSelectedItemIds([]);
    setNestedSelection(null);
    itemPresentationActions.setActiveItemPresentation(null);
    if (document.activeElement === trigger || document.activeElement === document.body) {
      boardRef.current?.focus({ preventScroll: true });
    }
  }

  function renderSidebar() {
    if (!shouldRenderSidebar()) return null;
    const suggestedColors = getSidebarSuggestedColors();
    return (
      <div className="contents" inert={Boolean(drawingMode)} data-drawing-controls="Sidebar">
              <Sidebar
                visibleToolbarItems={userSettings.toolbarVisibleItems || defaultToolbarVisibleItems}
                selectedBoard={selectedBoard}
                attachmentBasePath={boardAttachmentPath}
                onSelectedBoardChange={(patch: any) => selectedBoard && updateItemData(selectedBoard.id, (data: any) => ({ ...data, ...patch }))}
                onRenameSelectedBoard={() => selectedBoard && setEditingItemId(selectedBoard.id)}
                onBackToTools={returnToSidebarTools}
                onRenameSelectedItem={() => {
                  if (selectedItemPresentation?.type === 'column' && !selectedItemPresentation.containerId) setEditingItemId(selectedItemPresentation.itemId);
                }}
                onMoreSelectedItem={(event: React.MouseEvent<HTMLElement>, fromSelectedCard = false) => {
                  if (!selectedItemPresentation || isReadOnly) return;
                  const { itemId, containerId, type } = selectedItemPresentation;
                  if (type !== 'note' && type !== 'column' && type !== 'table' && type !== 'todo' && type !== 'link') return;
                  if (containerId && ((type !== 'table' && type !== 'todo' && type !== 'link') || nestedSelection?.columnId !== containerId || nestedSelection?.cardId !== itemId)) return;
                  if (fromSelectedCard && !containerId && (selectedItemIds.length !== 1 || selectedItemIds[0] !== itemId)) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  setContextMenu({
                    visible: true,
                    x: rect.right + 4,
                    y: rect.top,
                    itemId,
                    columnId: containerId || null,
                    sidebarColumnMenu: type === 'column',
                    sidebarCardAnchor: fromSelectedCard ? event.currentTarget : undefined
                  });
                }}
                onMoreSelectedBoard={(event: any) => {
                  if (!selectedBoard) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  setContextMenu({ visible: true, x: rect.right + 4, y: rect.top, itemId: selectedBoard.id, columnId: null, sidebarBoardMenu: true });
                }}
                selectedLines={selectedLines}
                onLineChange={handleLineChange}
                onLineLabel={handleLineLabel}
                nestedMultiSelection={nestedMultiSelection}
                multiSelectionActive={nestedMultiSelection || (selectedItemIds.length > 1 && !nestedSelection)}
                multiSelectionActions={canWriteLoadedBoard && (nestedMultiSelection || selectedNotes || canAlign) ? (
                  <SelectionToolbarActions key={JSON.stringify([boardIdentity, selectedItemIds, nestedSelection])}
                    scope={JSON.stringify([boardIdentity, selectedItemIds, nestedSelection])} actorId={authUserId}
                    compactMore={nestedMultiSelection}
                    canReact={commentActions.canWriteItems} pending={commentActions.hasPending}
                    onReact={selectedNotes ? react : undefined}
                    onAlign={canAlign ? (direction: SelectionAlignment) => {
                      void align(direction).catch(() => setItemActionNotice('The selected cards could not be aligned.'));
                    } : undefined}
                    onConnect={canConnect ? connectSelectionWithLines : undefined}
                    onMore={(event: any) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      const group = nestedMultiSelection ? nestedSelection : null;
                      setContextMenu({
                        visible: true, x: rect.right + 4, y: rect.top,
                        itemId: group?.cardId ?? selectedItemIds[0], columnId: group?.columnId ?? null,
                        nestedGroup: group, sidebarCardAnchor: group ? event.currentTarget : undefined
                      });
                    }}
                    onTrash={nestedMultiSelection ? undefined : deleteSelection}
                  />
                ) : null}
                bulkItemColorTarget={bulkItemColorTarget}
                selectedItemPresentation={getSidebarItemPresentation()}
                itemReactionActorId={authUserId}
                itemReactionCanWrite={commentActions.canWriteItems}
                itemReactionPending={commentActions.hasPending}
                itemReactionScope={commentActions.scopeToken}
                onToggleItemReaction={(emoji: any) => selectedItemPresentation && commentActions.sendItemReaction?.({
                  itemId: selectedItemPresentation.containerId || selectedItemPresentation.itemId,
                  ...(selectedItemPresentation.containerId ? { cardId: selectedItemPresentation.itemId } : {}),
                  emoji
                })}
                selectedLinkAccentChange={handleSelectedLinkAccentChange}
                preferredColorDisplay={userSettings.preferredColorDisplay}
                selectedColorDisplay={selectedColorDisplay}
                selectedColorCaptionVisible={selectedColorCaptionVisible}
                selectedColorSelectionKey={selectedColorSelectionKey}
                hasSelectedLinkCaption={selectedLinkCaptionAvailable}
                selectedLinkCaptionVisible={selectedLinkCaptionVisible}
                onToggleLinkCaption={handleToggleLinkCaption}
                hasSelectedLinkDisplayInfo={selectedLinkDisplayInfoAvailable}
                selectedLinkMediaOnlyPreferred={selectedLinkMediaOnlyPreferred}
                onToggleLinkDisplayInfo={handleToggleLinkDisplayInfo}
                hasSelectedLinkPreview={selectedLinkPreviewAvailable}
                selectedLinkPreviewActive={selectedLinkPreviewActive}
                onToggleLinkPreview={handleToggleLinkPreview}
                hasSelectedLinkRename={selectedLinkRenameAvailable}
                onRenameSelectedLink={handleRenameSelectedLink}
                hasSelectedComment={canCommentFromSidebar()}
                onCommentSelectedItem={getSidebarCommentAction()}
                hasSelectedItemLabels={selectedItemLabelsAvailable}
                linkLabelLocale={resolveLabelLocale(userSettings.localization.language)}
                linkLabelSuggestedColors={suggestedColors}
                itemColorSuggestedColors={suggestedColors}
                linkLabelCatalog={linkLabelCatalog.labels}
                linkLabelScopeKey={linkLabelScopeKey}
                linkLabelUsageScopeKey={getSidebarLabelScopeKey()}
                selectedItemLabelStates={selectedItemLabelStates}
                linkLabelError={linkLabelCatalog.error}
                linkLabelSuggestionGroups={linkLabelSuggestions.groups}
                linkLabelSuggestionsLoading={linkLabelSuggestions.loading}
                linkLabelSuggestionsError={linkLabelSuggestions.error}
                onRetryLinkLabelSuggestions={linkLabelSuggestions.retry}
                onLinkLabelPickerOpenChange={setLinkLabelPickerOpen}
                onToggleLinkLabel={handleToggleLinkLabel}
                onSubmitLinkLabel={handleSubmitLinkLabel}
                onRenameLinkLabel={handleRenameLinkLabel}
                onRecolorLinkLabel={handleRecolorLinkLabel}
                onDeleteLinkLabel={handleDeleteLinkLabel}
                onSearchLinkLabel={(label: any) => {
                  const currentLabel: any = linkLabelCatalog.labels.find((item: any) => item.id === label?.id && item.readOnly !== true);
                  if (!boardLoaded || loadedBoardKey !== coordinatorBoardKey || !authState?.userId
                      || !isValidLabelId(currentLabel?.id)) return;
                  setSearchLaunch({
                    labelId: currentLabel.id,
                    labelName: currentLabel.name,
                    actorKey: workspaceSearchActorKey,
                    boardId: stableBoardId,
                    boardKey: coordinatorBoardKey,
                    namespace: sharedBoardMode ? 'shared' : 'owner'
                  });
                  setIsSearchOpen(true);
                }}
                selectedColorScopeKey={colorPickerScopeKey}
                selectedColorInitialHex={getSidebarColorPickerHex()}
                onPreferredColorDisplayChange={handleColorDisplayChange}
                onSelectedColorPickerCommit={handleSelectedColorPickerCommit}
                onToggleColorCaption={handleToggleColorCaption}
                disabled={visualReadOnly}
                preserveToolbarDragType={preserveToolbarDragSource ? toolbarDragState?.type : null}
                onToolDragStart={handleDragStart}
                onToolDragEnd={handleToolbarDragEnd}
                onCreateCard={createCardFromSidebar}
                onCreateDocument={createDocumentFromSidebar}
                onUploadFiles={(files: any) => uploadFiles(files, { section: SECTION_UNSORTED })}
                onAddImageFiles={addImageFilesToCanvas}
                githubInspectorOnly={serverReadOnly && !preserveToolbarDragSource}
                githubBoardId={stableBoardId}
                githubCanEdit={githubCanEdit}
                selectedItemGitHub={getSidebarGitHubProps()}
                githubBoardScope={JSON.stringify([authUserId, coordinatorBoardKey])}
                onRefreshBoardGitHub={githubRefreshUrls.length ? refreshBoardGitHub : undefined}
                onAddGitHubCard={(preview: GitHubLinkPreview) => addGitHubItems([preview]) === 1}
                onAddGitHubColumn={(title: string, previews: GitHubLinkPreview[]) => addGitHubItems(previews, title)}
                onOpenIntegrationsSettings={() => void openSettings('integrations')}
                boardImages={boardImages}
                onStartDrawing={isReadOnly ? () => {} : startDrawing}
                isMoreToolbarOpen={isMoreToolbarOpen}
                onToggleMoreToolbar={() => setIsMoreToolbarOpen(prev => !prev)}
                onCloseMoreToolbar={() => setIsMoreToolbarOpen(false)}
                onMoreToolbarDragStateChange={setIsMoreToolbarDragging}
                selectedCount={selectedItemIds.length}
                isDraggingOverTrash={isDraggingOverTrash}
                isTrashOpen={isTrashOpen}
                onTrashClick={() => {
                  if (!canAccessTrash) return;
                  if (!isTrashOpen) trashPanel.onFreshOpen();
                  setTrashOpenIdentity(isTrashOpen ? null : trashIdentity);
                }}
                onPointerDown={() => { if (contextMenu.visible) closeContextMenu(); }}
              />
            </div>
    );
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

  function renderCanvas() {
    const editingProps = isReadOnly ? {
      onDragEnter: undefined,
      onDragOver: undefined,
      onDragLeave: undefined,
      onDrop: undefined,
      onDeleteItem: undefined,
      setEditingItem: noopCanvasEdit,
      setDrawingMode: noopCanvasEdit,
      updateItemData: noopCanvasEdit,
      onResizeStart: noopCanvasEdit,
      onLinkStart: noopCanvasEdit,
      onCardDragStart: noopCanvasEdit,
      onArrowCurveStart: noopCanvasEdit,
      onArrowAnchorStart: noopCanvasEdit,
      onArrowMoveStart: noopCanvasEdit
    } : {
      onDragEnter: handleCanvasDragOver,
      onDragOver: handleCanvasDragOver,
      onDragLeave: handleCanvasDragLeave,
      onDrop: handleDrop,
      onDeleteItem: deleteItem,
      setEditingItem: setEditingItemId,
      setDrawingMode: setDrawingMode,
      updateItemData: updateItemData,
      onResizeStart: handleResizePointerDown,
      onLinkStart: handleLinkPointerDown,
      onCardDragStart: handleCardPointerDown,
      onArrowCurveStart: handleArrowCurvePointerDown,
      onArrowAnchorStart: handleArrowAnchorPointerDown,
      onArrowMoveStart: handleArrowMovePointerDown
    };
    return (
      <BoardCanvas
                {...editingProps}
                boardRef={boardRef}
                attachBoard={attachBoard}
                transform={transform}
                items={visibleCanvasItems}
                presentationItems={allItems}
                previewItems={boardTemplates.previewItems}
                presentationActive={presentationActive}
                presentationSettings={presentationSettings}
                presentationFocusItem={presentationFocusItem}
                onFocusPresentationItem={onFocusPresentationItem}
                onClearPresentationFocus={onClearPresentationFocus}
                onFinishPresentationFocusEdit={finishPresentationFocusEdit}
                itemPresentationScope={boardIdentity}
                taskAssignmentCopySource={taskAssignmentCopySource}
                columnLineCache={columnLineCache}
                use24HourTime={use24HourTime}
                tableLocale={tableLocale}
                currencyDefault={currencyDefault}
                titleTodoLists={userSettings.titleTodoLists !== false}
                deleteCompletedTasks={userSettings.deleteCompletedTasks !== false}
                doubleClickNotes={userSettings.doubleClickNotes !== false}
                dragEffects3d={userSettings.dragEffects3d !== false}
                columnDisplay={columnDisplay}
                draggedTodoTask={draggedTodoTask}
                draggedColumnCard={draggedColumnCard}
                getItemDimensions={getItemDimensions}
                getSnapshotItemDimensions={getSnapshotItemDimensions}
                resizeContext={canvasResizeContext}
                beginContentInteraction={beginContentInteraction}
                endContentInteraction={endContentInteraction}
                reportItemSize={reportItemSize}
                geometryVersion={geometryVersion}
                hasCurrentMeasurement={hasCurrentMeasurement}
                attachments={boardTemplates.previewAttachments || boardAttachments}
                commentActions={commentActions}
                attachmentBasePath={boardTemplates.previewAttachmentBasePath || boardAttachmentPath}
                onOpenFilePreview={boardTemplates.previewAttachmentBasePath ? undefined : filePreviewNavigation.openFile}
                gridSize={gridSize}
                gridStyle={presentationActive || viewMode === 'fit' ? 'none' : boardBackground.gridStyle}
                boardBackgroundColor={boardBackgroundColor}
                cursorMode={cursorMode}
                selectedIdSet={selectedIdSet}
                nestedSelection={nestedSelection}
                editingItemId={editingItemId}
                dropTargetColumnId={dropTargetColumnId}
                dropTargetColumnIndex={dropTargetColumnIndex}
                dropTargetBoardItemId={dropTargetBoardItemId}
                isOverBoardDropTarget={Boolean(dropTargetBoardItemId || dropTargetBreadcrumbBoardId)}
                draggedIds={draggedIds}
                dragPointerType={dragPointerType}
                dragMovementX={dragMovementX}
                dragMovementY={dragMovementY}
                drawingMode={drawingMode}
                onEraseDrawingStrokes={removeDrawingStrokes}
                adapt={adapt}
                theme={theme}
                childCounts={childCounts}
                selectionBox={selectionBox}
                liveLinkRef={liveLinkRef}
                liveStrokeRef={liveStrokeRef}
                onWheel={handleBoardWheel}
                onTouchViewportStart={() => {
                  handlePointerCancel();
                  setTransform((current: any) => current);
                }}
                onTouchViewportMove={canNavigateCanvas ? (from: TouchPoint, to: TouchPoint, factor: number) => moveTouchViewport(from, to, factor, manualZoomMinScale) : undefined}
                isTouchDragActive={isTouchDragActive}
                documentSize={documentSize}
                documentOrigin={documentOrigin}
                onPanBy={panBy}
                onPointerDown={handlePointerDown}
                onPointerDownCapture={handleSpacePanPointerDown}
                onClickCapture={suppressSpacePanClick}
                onDoubleClickCapture={suppressSpacePanDoubleClick}
                onPointerMove={handleLivePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handleLivePointerLeave}
                onDoubleClick={isReadOnly ? undefined : handleDoubleClick}
                onContextMenu={isReadOnly ? undefined : (e: any) => {
                  e.preventDefault();
                  if (drawingMode) return;
                  setNestedSelection(null);
                  setContextMenu({ visible: true, x: e.clientX, y: e.clientY, fromPoint: true, pointerOpened: e.button === 2, itemId: null, columnId: null, creationFocusTarget: boardRef.current });
                }}
                onItemPointerDown={canSelectItems ? handleItemPointerDown : undefined}
                enableOverview
                onSelectOverviewItem={canSelectItems ? selectOverviewItem : undefined}
                onShowContextMenu={showItemContextMenu}
                onShowCardContextMenu={showCardContextMenu}
                setNestedSelection={setColumnCardSelection}
                openBoard={openBoard}
                onBoardReferenceGesture={handleBoardReferenceGesture}
                presence={presence}
                liveDrawings={liveDrawings}
                readOnly={visualReadOnly}
              />
    );
  }

  function renderUnsortedPanel() {
    return (
      <div className="contents" inert={Boolean(drawingMode)} data-drawing-controls="UnsortedPanel">
              <UnsortedPanel
                key={coordinatorBoardKey}
                interfaceScale={interfaceScale}
                use24HourTime={use24HourTime}
                tableLocale={tableLocale}
                currencyDefault={currencyDefault}
                titleTodoLists={userSettings.titleTodoLists !== false}
                deleteCompletedTasks={userSettings.deleteCompletedTasks !== false}
                doubleClickNotes={userSettings.doubleClickNotes !== false}
                isSpacePressed={isSpacePressed}
                isOpen={showUnsortedPanel}
                reserveCanvasSpace
                onlineCount={new Set(Object.values<any>(presence || {}).map(member => member.userId)).size}
                presentationActive={presentationActive}
                presentationSettings={presentationSettings}
                presentationFocusItem={presentationFocusItem}
                onFocusPresentationItem={onFocusPresentationItem}
                onClearPresentationFocus={onClearPresentationFocus}
                itemPresentationScope={boardIdentity}
                taskAssignmentCopySource={taskAssignmentCopySource}
                onOpen={() => setIsUnsortedOpen(true)}
                onClose={closeUnsortedPanel}
                items={visibleUnsortedItems}
                columnDisplay={columnDisplay}
                draggedTodoTask={draggedTodoTask}
                draggedColumnCard={draggedColumnCard}
                nestedSelection={nestedSelection}
                setNestedSelection={setColumnCardSelection}
                drawingMode={drawingMode}
                setDrawingMode={setDrawingMode}
                boardRef={boardRef}
                transform={transform}
                resizeContext={{ gridSize, snapDelta: snapToGrid, snapEnabled: canvasSettings.snapToGrid, viewportScale: interfaceScale }}
                beginContentInteraction={beginContentInteraction}
                endContentInteraction={endContentInteraction}
                onCardDragStart={isReadOnly ? undefined : handleCardPointerDown}
                selectedItemIds={selectedItemIds}
                canSelectItems={canSelectItems}
                onItemPointerDown={canSelectItems ? handleUnsortedItemPointerDown : () => {}}
                onPrepareUnsortedItemPointerDown={prepareUnsortedItemPointerDown}
                onClearUnsortedSelection={clearUnsortedSelection}
                attachments={boardAttachments}
                commentActions={commentActions}
                attachmentBasePath={boardAttachmentPath}
                onOpenFilePreview={filePreviewNavigation.openFile}
                childCounts={childCounts}
                isDraggingOver={isDraggingOverUnsorted}
                itemDropPreview={unsortedItemDropPreview}
                openBoard={openBoard}
                onBoardReferenceGesture={handleBoardReferenceGesture}
                theme={theme}
                readOnly={visualReadOnly}
                onFilesDrop={isReadOnly ? undefined : (files: any) => uploadFiles(files, { section: SECTION_UNSORTED })}
                onTrashRestoreDrop={isReadOnly ? undefined : (event: any) => { void handleTrashRestoreDrop(event, SECTION_UNSORTED); }}
                onToolDrop={isReadOnly ? undefined : createUnsortedItemFromToolbar}
                onColumnToolDrop={isReadOnly ? undefined : createUnsortedColumnToolbarItem}
                onColumnToolHover={setDropTargetColumnId}
                dropTargetColumnId={dropTargetColumnId}
                dropTargetColumnIndex={dropTargetColumnIndex}
                onBoardToolbarDrop={isReadOnly ? undefined : handleUnsortedBoardToolbarDrop}
                onBoardToolbarDragHover={isReadOnly ? undefined : updateBoardDropHover}
                onClearBoardToolbarDragHover={clearBoardDropHover}
                onCommentToolbarDragHover={commentToolbarDrop.hover}
                onCommentToolbarDrop={commentToolbarDrop.drop}
                onClearCommentToolbarDragHover={commentToolbarDrop.clear}
                toolbarEdgeScroll={toolbarEdgeScroll}
                activeToolbarDragType={activeToolbarDragType}
                activeToolbarDropType={activeToolbarDropType}
                activeToolbarDragToken={activeToolbarDragToken}
                toolbarDropTargetItemId={dropTargetBoardItemId}
                onShowContextMenu={showItemContextMenu}
                onShowBlankContextMenu={canOpenUnsortedMenu ? showUnsortedMenu : undefined}
                revealTarget={unsortedReveal?.boardKey === coordinatorBoardKey && unsortedReveal?.actor === itemPresentationActorIdentity
                  ? unsortedReveal : null}
                onShowCardContextMenu={showCardContextMenu}
                editingItemId={editingItemId}
                onSetEditingItem={setAnyEditingItem}
                onUpdateItemData={updateAnyItemData}
                onDeleteItem={deleteItem}
                searchContext={searchNavigation.searchContext}
              />
            </div>
    );
  }

  function renderBoardSurface() {
    return (
      <div className="flex-1 min-h-0 flex flex-row overflow-hidden relative" style={{ backgroundColor: boardBackgroundColor || undefined }}>
            <ColorSwatchPreviewProvider scopeKey={colorPickerScopeKey}>
              {renderReadOnlyNotice()}
              {!logoutPending && isReadOnly && loadError && <div className="absolute inset-0 z-panel flex items-center justify-center bg-black/20"><div className="rounded-lg p-6 text-center shadow-xl" style={{ backgroundColor: 'var(--mila-surface)' }}><p className="font-semibold">{sharedBoardMode ? 'This shared board is no longer available.' : 'This board is no longer available.'}</p><p className="mt-2 text-sm opacity-70">{sharedBoardMode ? 'Access may have been removed.' : 'Check the board link or return to Home.'}</p><button className="mt-4 rounded bg-accent px-4 py-2 text-sm text-white" onClick={async () => { const ticket = await prepareEditorNavigationTicket(); if (!ticket || !isEditorNavigationCurrent(ticket)) return; dismissFilePreviewForNavigation(); setSharedBoardMode(false); pushWorkspaceHistoryEntry(getBoardPathForId('home', undefined, homeBoardId)); recordCommittedLocation(); setCurrentBoardId('home'); }}>Go to Home</button></div></div>}
              {isMoreToolbarOpen && (
                <div className="fixed inset-0 z-under-bar" style={{ pointerEvents: isMoreToolbarDragging ? 'none' : undefined }} onPointerDown={() => setIsMoreToolbarOpen(false)} />
              )}

              {renderSidebar()}

              {renderCanvas()}

              {renderUnsortedPanel()}
            </ColorSwatchPreviewProvider>
            </div>
    );
  }
  function renderWorkspaceNavigationOverlays() {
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

  function renderWorkspaceAlerts() {
    return (
      <>
        {!logoutPending && (logoutError || authError) && (
          <div role="alert" className="fixed bottom-4 right-4 z-modal max-w-sm rounded border-l-4 border-danger bg-ink px-4 py-3 text-sm text-white shadow-xl">
            <p>{logoutError || authError}</p>
            <button onClick={requestLogout} className="mt-2 rounded bg-white/15 px-3 py-1 text-xs font-semibold hover:bg-white/25">Try log out again</button>
          </div>
        )}
        {settingsSaveStatus === 'error' && !isSettingsOpen && (
          <div role="alert" className="fixed bottom-20 left-4 z-notice flex max-w-md items-center gap-3 rounded border-l-4 border-danger bg-ink px-4 py-3 text-sm text-white shadow-xl">
            <span>{settingsSaveError || 'Settings could not be saved.'}</span>
            <button onClick={retrySettingsSave} className="shrink-0 font-semibold underline">Retry</button>
          </div>
        )}
        {copyCommands.commandError && (
          <div role="alert" className="absolute left-1/2 top-[76px] z-bar flex -translate-x-1/2 items-center gap-3 rounded-lg border border-danger/50 bg-ink px-4 py-2 text-sm text-white shadow-xl">
            <span>{copyCommands.commandError}</span>
            <button type="button" className="rounded px-2 py-1 hover:bg-white/10" onClick={copyCommands.clearCommandError}>Dismiss</button>
          </div>
        )}
        {operationCoordinator.storageWriteWarning && (
          <div className="fixed bottom-4 left-4 z-notice flex max-w-md flex-wrap items-center gap-3 rounded border-l-4 border-accent bg-ink px-4 py-3 text-sm text-white shadow-xl">
            <span role="status" className="min-w-0 flex-1">{operationCoordinator.storageWriteWarning}</span>
            <button
              type="button"
              onClick={() => operationCoordinator.exportRecovery?.()}
              aria-label="Download unsaved work"
              title="Download a manual recovery copy. It may include a save already sent to the server."
              className="shrink-0 font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Download recovery
            </button>
          </div>
        )}
        {copyCommands.syncPromptOpen && dismissedSyncPrompt !== syncPromptKey && <SyncDuplicatePrompt targetIds={copyCommands.syncPromptTargetIds} onChoose={copyCommands.resolveSyncPreference} onDismiss={() => setDismissedSyncPrompt(syncPromptKey)} />}
      </>
    );
  }

  const labelContext = useMemo(() => ({
    labels: linkLabelCatalog.labels,
    canEdit: labelCatalogCanWrite,
    renameLabel: handleInlineRenameLinkLabel,
    searchContext: searchNavigation.searchContext,
    canvasSearchFormulaValues,
    previewScopeKey: linkLabelScopeKey
  }), [canvasSearchFormulaValues, handleInlineRenameLinkLabel, labelCatalogCanWrite, linkLabelCatalog.labels,
    linkLabelScopeKey, searchNavigation.searchContext]);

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
        scope={boardIdentity} onConvert={item => convertNoteOrDocument(item, { openDocument: false })}>
      <LinkLabelProvider key={`${itemPresentationActorIdentity || ''}:${coordinatorBoardKey}:${stableBoardId}:${serverReadOnly ? 'readonly' : accessRole}`} value={labelContext}>
      {logoutPending && <ModalShell portal ariaLabel="Logging out" onClose={() => {}} closeDisabled>
        <p role="status" className="p-5">Saving changes before logging out…</p>
      </ModalShell>}
      <div inert={logoutPending} onKeyDownCapture={event => handleTableCardKey(event, true)} onKeyDown={handleTableCardKey} className="flex flex-col h-screen w-full overflow-hidden font-sans relative selection:bg-accent/30" style={{ backgroundColor: 'var(--mila-page-bg)', color: 'var(--mila-text-primary)' }}>

        <AttachmentUploadQueue uploads={uploads.filter((upload: any) => upload.scope?.key === fileUploadScopeKey)} onCancel={cancelUpload} onRetry={retryUpload} onDismiss={dismissUploads} />
        {renderDocumentEditor()}
        {renderFilePreview()}
        <ItemActionNotice notice={itemActionNotice} onDismiss={() => setItemActionNotice('')} />

        {drawingMode && !isReadOnly && <DrawingWorkspaceShield boardRef={boardRef} />}
        {renderDrawingToolbar()}

        <ToolbarDragPreviews hostRef={previewHostRef} />
        {renderTopBar()}

        {renderQuickNotes()}

        {isNotificationsOpen && <NotificationInbox
          isOpen={isNotificationsOpen}
          items={notifications.items}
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

        {renderSaveRecovery()}
        <Suspense fallback={null}><RecoveryArchivePanel
          actorId={homeBoardId || authEmail || ''}
          showUnavailable={Boolean(operationCoordinator.storageWriteWarning)}
          archiveError={operationCoordinator.recoveryArchiveError}
          currentRuntimeId={operationCoordinator.recoveryRuntimeId}
          getRestoreContext={getRecoveryArchiveRestoreContext}
        /></Suspense>
        <Suspense fallback={null}><OwnerPreviewFeedbackArchivePanel
          previewActorId={authUserId || ''}
        /></Suspense>

        <EditorDraftRecoveryPanel boardScope={boardIdentity} items={allItems} boardLoaded={currentBoardLoaded} />

        {renderBoardHeader()}

        {renderWorkspaceAlerts()}
        {renderSearch()}
        {renderCrossBoardDrop()}
        {renderWorkspaceNavigationOverlays()}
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

        {renderSharing()}
        {renderTrash()}

        {/* MAIN CONTAINER */}
        {renderBoardSurface()}

        {renderContextMenu()}

        {/* Settings Modal Overlay */}
        {renderBoardTemplates()}

        {/* Settings Modal Overlay */}
        {renderSettings()}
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
