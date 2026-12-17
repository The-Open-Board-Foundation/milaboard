import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, MessageSquare, Trash2 } from 'lucide-react';
import { cardPresentations, cardSidebars, defaultToolbarVisibleItems, getResponsiveToolbarLayout, type ResponsiveToolbarEntry } from '../tools/registry';
import { getBundledToolbarAction, type ToolbarActionContext } from '../tools/actions/bundledActions';
import { useNoteEditing } from '../features/notes/useNoteEditing';
import NoteFormattingToolbar, { TableEditorFormatMenu } from '../features/notes/NoteFormattingToolbar';
import { NoteToolbarPopupScope } from '../features/notes/NoteToolbarPopupScope';
import ItemColorControl from '../features/items/ItemColorControl';
import { useAnchoredPopupPosition } from '../hooks/useAnchoredPopupPosition';
import { useInterfaceScale } from '../hooks/useInterfaceSize';
import { ICON_SIZE } from '../lib/uiScale';
import { compactTrashHeight } from '../tools/responsiveToolbar';
import { useResponsiveToolbarSize } from '../hooks/useResponsiveToolbarSize';
import { useColorSwatchPreview } from '../features/colors/ColorSwatchPreviewContext';
import LinkLabelsControl from '../features/labels/LinkLabelsControl';
import LineToolbar from '../features/lines/LineToolbar';
import ItemReactionControl from '../features/items/ItemReactionControl';
import GitHubAttachmentsControl from '../features/items/GitHubAttachmentsControl';
import { supportsItemReactions } from '../../shared/domain/itemTypes';
import { NoteExtraActions } from '../tools/note/noteViews';
import { BoardToolbar } from '../tools/board/boardViews';
import { LinkSidebarControls } from '../tools/link/linkViews';
import SidebarActionControl from './SidebarActionControl';
import SidebarMoreIcon from './SidebarMoreIcon';
import RenderBoundary from './RenderBoundary';
import { ToolbarToolIcon } from './ToolbarTile';
import { getToolHint, getToolbarPickerTriggerProps } from './toolbarTileProps';

import { onDemandDialog } from './onDemandDialog';

import { useDismissNoteToolbarPopup } from '../features/notes/noteToolbarPopups';

function NoteSidebarComment({ disabled, onComment }: { disabled: boolean; onComment?: () => void }) {
  const dismissPopup = useDismissNoteToolbarPopup();
  return <SidebarActionControl label="Comment" Icon={MessageSquare} disabled={disabled}
    onToggle={() => { if (dismissPopup?.() !== false) onComment?.(); }} dataAttachedCommentRequest />;
}

const SidebarMoreTools = onDemandDialog(() => import('./SidebarMoreTools'), 'More tools', props => props.onClose(true));

const SIDEBAR_SLIDE_FALLBACK_MS = 400;

function scheduleSidebarSlide(start: () => void, finishWithoutFrames = start) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finishWithoutFrames();
    return;
  }
  let firstFrame = 0;
  let secondFrame = 0;
  const cancelFrames = () => {
    window.cancelAnimationFrame(firstFrame);
    window.cancelAnimationFrame(secondFrame);
  };
  const timer = window.setTimeout(() => {
    cancelFrames();
    finishWithoutFrames();
  }, SIDEBAR_SLIDE_FALLBACK_MS);
  firstFrame = window.requestAnimationFrame(() => {
    secondFrame = window.requestAnimationFrame(start);
  });
  return () => {
    cancelFrames();
    window.clearTimeout(timer);
  };
}

function ColorPresentationControls({ selectionKey, initialColorHex, selectedColorDisplay, captionVisible, disabled, onDisplayChange, onCaptionToggle, onColorCommit }: any) {
  const formatTriggerRef = useRef<any>(null);
  const popupRef = useRef<any>(null);
  const colorInputRef = useRef(null);
  const pendingHexRef = useRef(null);
  const initialHexRef = useRef(initialColorHex);
  const [previewOwner] = useState(() => Symbol());
  const previewFrameRef = useRef<any>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [pickerValue, setPickerValue] = useState(initialColorHex || '#000000');
  const { setPreviewHex, scopeKey } = useColorSwatchPreview();
  useAnchoredPopupPosition(isOpen, formatTriggerRef, popupRef, 8, 0);

  const finishColorInput = useCallback((commit = true) => {
    const nextHex = pendingHexRef.current;
    pendingHexRef.current = null;
    if (previewFrameRef.current !== null) {
      cancelAnimationFrame(previewFrameRef.current);
      previewFrameRef.current = null;
    }
    setPreviewHex(previewOwner, null);
    if (!nextHex) return;
    const originalHex = initialHexRef.current || '#000000';
    setPickerValue(originalHex);
    if (commit && String(nextHex).toUpperCase() !== originalHex.toUpperCase()) {
      onColorCommit?.(nextHex, scopeKey, selectionKey, originalHex);
    }
    initialHexRef.current = initialColorHex;
  }, [initialColorHex, onColorCommit, previewOwner, scopeKey, selectionKey, setPreviewHex]);

  const handleColorInput = (event: any) => {
    const value = event.currentTarget.value;
    if (!/^#[0-9a-f]{6}$/i.test(value)) return;
    pendingHexRef.current = value.toUpperCase();
    setPickerValue(value.toUpperCase());
    if (previewFrameRef.current !== null) cancelAnimationFrame(previewFrameRef.current);
    previewFrameRef.current = requestAnimationFrame(() => {
      previewFrameRef.current = null;
      setPreviewHex(previewOwner, pendingHexRef.current);
    });
  };

  useEffect(() => () => {
    if (previewFrameRef.current !== null) cancelAnimationFrame(previewFrameRef.current);
    setPreviewHex(previewOwner, null);
  }, [previewOwner, setPreviewHex]);

  useEffect(() => {
    const input = colorInputRef.current;
    if (!input) return undefined;
    const finishPointer = (event: any) => {
      if (event.target === input) return;
      finishColorInput();
    };
    const finishKey = (event: KeyboardEvent) => finishColorInput(event.key !== 'Escape');
    document.addEventListener('pointerdown', finishPointer, true);
    document.addEventListener('mousedown', finishPointer, true);
    document.addEventListener('keydown', finishKey, true);
    return () => {
      document.removeEventListener('pointerdown', finishPointer, true);
      document.removeEventListener('mousedown', finishPointer, true);
      document.removeEventListener('keydown', finishKey, true);
    };
  }, [finishColorInput]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const closeOnPointerDown = (event: any) => {
      if (formatTriggerRef.current?.contains(event.target) || popupRef.current?.contains(event.target)) return;
      setIsOpen(false);
    };
    const closeOnKeyDown = (event: any) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setIsOpen(false);
      formatTriggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', closeOnPointerDown, true);
    document.addEventListener('keydown', closeOnKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', closeOnPointerDown, true);
      document.removeEventListener('keydown', closeOnKeyDown, true);
    };
  }, [isOpen]);

  return <>
    <button
      type="button"
      aria-label="Color"
      disabled={disabled}
      className="mx-auto flex h-8 min-w-8 items-center justify-center rounded px-2 text-xs hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
      style={{ color: 'var(--mila-menu-text)' }}
      onClick={() => {
        if (disabled) return;
        initialHexRef.current = initialColorHex || '#000000';
        setPickerValue(initialColorHex || '#000000');
        const input: any = colorInputRef.current;
        input?.focus({ preventScroll: true });
        try {
          if (typeof input?.showPicker === 'function') input.showPicker();
          else input?.click();
        } catch {
          input?.click();
        }
      }}
    >Color</button>
    <input
      ref={colorInputRef}
      aria-label="Selected color"
      type="color"
      value={pickerValue}
      onInput={handleColorInput}
      onChange={handleColorInput}
      onBlur={() => finishColorInput()}
      tabIndex={-1}
      style={{ position: 'fixed', width: 1, height: 1, opacity: 0, pointerEvents: 'none', top: 0, left: 0 }}
    />
    <button
      ref={formatTriggerRef}
      type="button"
      aria-label={`Color value format: ${selectedColorDisplay}`}
      aria-haspopup="menu"
      aria-expanded={isOpen}
      className="mila-color-display-control mx-auto flex max-w-full items-center justify-center rounded px-2 py-1 text-xs hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
      disabled={disabled}
      style={{ color: 'var(--mila-menu-text)' }}
      onClick={() => setIsOpen(open => !open)}
    >{selectedColorDisplay}</button>
    <button
      type="button"
      aria-label="Caption"
      aria-pressed={captionVisible}
      disabled={disabled}
      className={`mx-auto flex h-8 min-w-8 items-center justify-center rounded px-2 text-xs hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50 ${captionVisible ? 'bg-white/10' : ''}`}
      style={{ color: 'var(--mila-menu-text)' }}
      onClick={onCaptionToggle}
    >Caption</button>
    {isOpen && !disabled && typeof document !== 'undefined' && createPortal(
      <div
        ref={popupRef}
        role="menu"
        aria-label="Color value format"
        data-color-control-selection={selectionKey}
        className="fixed z-sidebar-popup-top min-w-24 rounded border p-1 shadow-lg"
        style={{ color: 'var(--mila-menu-text)', backgroundColor: 'var(--mila-menu-bg)', borderColor: 'var(--mila-menu-border)' }}
      >
        {['HEX', 'RGB', 'HSL', 'Off'].map(value => (
          <button
            key={value}
            type="button"
            role="menuitemradio"
            aria-checked={selectedColorDisplay === value}
            className="block w-full rounded px-3 py-1 text-left text-xs hover:bg-white/10"
            onClick={() => { onDisplayChange?.(value); setIsOpen(false); }}
          >{value}</button>
        ))}
      </div>,
      document.body
    )}
  </>;
}

// Panels side by side: the tool list and the controls for the selected item.
// Selecting an item slides the tool list out to the left and the item controls
// in from the right. Switching to an item with different controls slides the
// old controls out to the left. Deselecting slides them out to the right.
function SidebarPanelSlider({ itemKey, itemPanel, toolsPanel }: any) {
  const activeKey = itemPanel == null ? null : itemKey;
  const [tracked, setTracked] = useState<any>({ key: activeKey, node: itemPanel });
  const [leaving, setLeaving] = useState<any>(null);
  const [enteredKey, setEnteredKey] = useState<any>(activeKey);

  if (tracked.key !== activeKey) {
    if (tracked.key != null) setLeaving({ key: tracked.key, node: tracked.node, direction: activeKey != null ? 'left' : 'right', started: false });
    setTracked({ key: activeKey, node: itemPanel });
  }

  useEffect(() => {
    if (activeKey == null) return undefined;
    return scheduleSidebarSlide(() => setEnteredKey(activeKey));
  }, [activeKey]);

  const leavingId = leaving ? `${leaving.key}:${leaving.direction}` : null;
  useEffect(() => {
    if (!leavingId) return undefined;
    return scheduleSidebarSlide(
      () => setLeaving((current: any) => current && { ...current, started: true }),
      () => setLeaving(null)
    );
  }, [leavingId]);

  const paneClass = 'mila-sidebar-pane absolute inset-0 flex flex-col items-center justify-start overflow-y-auto overscroll-contain';
  const currentOffscreen = activeKey != null && enteredKey !== activeKey;
  const leavingOffscreen = leaving?.started ? leaving.direction : 'false';
  return (
    <div className="relative min-h-0 w-full flex-1 overflow-hidden">
      <div className={paneClass} data-pane="tools" data-offscreen={activeKey != null ? 'left' : 'false'} inert={activeKey != null} aria-hidden={activeKey != null}>
        {toolsPanel}
      </div>
      {leaving && (
        <div
          key={`leaving-${leavingId}`}
          className={paneClass}
          data-pane="item"
          data-offscreen={leavingOffscreen}
          inert
          aria-hidden
          onTransitionEnd={(event) => { if (event.target === event.currentTarget) setLeaving(null); }}
        >
          <RenderBoundary resetKey={leavingId}>{leaving.node}</RenderBoundary>
        </div>
      )}
      {activeKey != null && (
        <div
          key={activeKey}
          className={paneClass}
          data-pane="item"
          data-offscreen={currentOffscreen ? 'right' : 'false'}
          inert={currentOffscreen}
          aria-hidden={currentOffscreen}
        >
          <RenderBoundary resetKey={activeKey}>{itemPanel}</RenderBoundary>
        </div>
      )}
    </div>
  );
}

const getToolCursorClass = (isInactive: boolean, isDraggable: boolean) => {
  if (isInactive) return 'cursor-not-allowed opacity-50';
  return isDraggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer';
};

export default function Sidebar({
  onToolDragStart,
  onToolDragEnd,
  onCreateCard,
  preserveToolbarDragType = null,
  onCreateDocument,
  onStartDrawing,
  onUploadFiles,
  onAddImageFiles,
  githubBoardScope,
  githubBoardId,
  githubCanEdit,
  githubInspectorOnly,
  selectedItemGitHub,
  onRefreshBoardGitHub,
  onAddGitHubCard,
  onAddGitHubColumn,
  onOpenIntegrationsSettings,
  boardImages = [],
  isMoreToolbarOpen,
  onToggleMoreToolbar,
  onCloseMoreToolbar,
  onMoreToolbarDragStateChange,
  selectedCount,
  isDraggingOverTrash,
  isTrashOpen = false,
  onTrashClick,
  onPointerDown,
  visibleToolbarItems = null,
  selectedItemPresentation = null,
  selectedBoard = null,
  attachmentBasePath = '',
  onSelectedBoardChange,
  onRenameSelectedBoard,
  onMoreSelectedBoard,
  onBackToTools,
  onMoreSelectedItem,
  onRenameSelectedItem,
  selectedLines = null,
  onLineChange,
  onLineLabel,
  preferredColorDisplay = 'HEX',
  selectedColorDisplay = preferredColorDisplay,
  selectedColorInitialHex = '#000000',
  selectedColorScopeKey = '',
  onPreferredColorDisplayChange,
  onSelectedColorPickerCommit,
  selectedColorCaptionVisible = true,
  selectedColorSelectionKey = '',
  onToggleColorCaption,
  hasSelectedLinkCaption = false,
  selectedLinkCaptionVisible = false,
  onToggleLinkCaption,
  hasSelectedLinkDisplayInfo = false,
  selectedLinkMediaOnlyPreferred = false,
  onToggleLinkDisplayInfo,
  hasSelectedLinkPreview = false,
  selectedLinkPreviewActive = true,
  onToggleLinkPreview,
  hasSelectedLinkRename = false,
  onRenameSelectedLink,
  hasSelectedComment = false,
  onCommentSelectedItem,
  hasSelectedItemLabels = false,
  itemReactionActorId = null,
  itemReactionCanWrite = false,
  itemReactionPending = false,
  itemReactionScope = '',
  onToggleItemReaction,
  linkLabelLocale = 'en',
  linkLabelSuggestedColors = [],
  linkLabelCatalog = [],
  linkLabelScopeKey = '',
  selectedItemLabelStates = {},
  linkLabelError = '',
  linkLabelSuggestionGroups = [],
  linkLabelSuggestionsLoading = false,
  linkLabelSuggestionsError = '',
  onRetryLinkLabelSuggestions,
  onLinkLabelPickerOpenChange,
  onToggleLinkLabel,
  onSubmitLinkLabel,
  onRenameLinkLabel,
  onRecolorLinkLabel,
  onDeleteLinkLabel,
  linkLabelUsageScopeKey = '',
  onSearchLinkLabel,
  itemColorSuggestedColors = [],
  selectedLinkAccentChange,
  bulkItemColorTarget = null,
  multiSelectionActive = false,
  nestedMultiSelection = false,
  multiSelectionActions,
  disabled = false
}: any) {
  const interfaceScale = useInterfaceScale();
  const sidebarRef = useRef(null);
  const { preferredSize, visibleHeight } = useResponsiveToolbarSize(sidebarRef, interfaceScale);
  const { activeEditor, activeEditorMode, activeEditorActions }: any = useNoteEditing();
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const moreFlyoutRef = useRef<HTMLDivElement>(null);
  const [focusMoreToolsOnOpen, setFocusMoreToolsOnOpen] = useState(false);
  const moreDragActiveRef = useRef(false);
  const mainFocusedTileRef = useRef<HTMLElement | null>(null);
  const draggedTileRef = useRef<HTMLElement | null>(null);
  const hasColorSelection = selectedItemPresentation?.type === 'color';
  const uploadInputRef = useRef<any>(null);
  const [actionDialog, setActionDialog] = useState<{ id: string; top: number; scope: string } | null>(null);
  const activeActionDialog = !disabled && actionDialog?.scope === githubBoardScope ? actionDialog : null;
  const closeActionDialog = useCallback(() => setActionDialog(null), []);
  const actionContext: ToolbarActionContext = {
    boardScope: githubBoardScope,
    github: {
      boardId: githubBoardId,
      canEdit: githubCanEdit,
      onRefreshBoardGitHub,
      onAddCard: onAddGitHubCard,
      onAddColumn: onAddGitHubColumn
    },
    openIntegrations: onOpenIntegrationsSettings,
    startDrawing: () => onStartDrawing?.(),
    selectFiles: () => uploadInputRef.current?.click(),
    boardImages,
    addImages: files => onAddImageFiles?.(files)
  };
  const toolbarVisibility = Array.isArray(visibleToolbarItems) ? visibleToolbarItems : defaultToolbarVisibleItems;
  const { mainItems, moreItems, toolbarSize } = useMemo(
    () => getResponsiveToolbarLayout(preferredSize, visibleHeight, toolbarVisibility, interfaceScale),
    [preferredSize, visibleHeight, toolbarVisibility, interfaceScale]
  );
  const sidebarWidth = toolbarSize === 'large' ? 72 : 63;
  const closeMoreToolbar = (restoreFocus = false) => {
    if (!isMoreToolbarOpen) return;
    onCloseMoreToolbar?.();
    if (restoreFocus) queueMicrotask(() => {
      if (document.activeElement === document.body) moreTriggerRef.current?.focus({ preventScroll: true });
    });
  };
  const getPickerTop = (trigger: HTMLElement, nominalHeight: number) => {
    const rect = trigger.getBoundingClientRect();
    const height = nominalHeight * interfaceScale;
    const centered = rect.top + rect.height / 2 - height / 2;
    return Math.max(8, Math.min(centered, window.innerHeight - height - 8));
  };

  const handleItemClick = (item: ResponsiveToolbarEntry, event: { currentTarget: HTMLElement; detail: number; timeStamp: number }) => {
    if (event.detail > 0 && draggedTileRef.current === event.currentTarget) return;
    const action = item.action && getBundledToolbarAction(item.action);
    if (action) {
      if (!action.available) return;
      const dialog = action.dialog;
      const trigger = event.currentTarget;
      action.invoke({
        context: actionContext,
        toggleDialog: () => {
          if (!dialog) return;
          const top = getPickerTop(trigger, dialog.height);
          if (moreFlyoutRef.current?.contains(trigger)) moreTriggerRef.current?.focus({ preventScroll: true });
          closeMoreToolbar();
          setActionDialog(activeActionDialog?.id === item.id ? null : { id: item.id, top, scope: actionContext.boardScope });
        }
      });
      return;
    }
    if (item.activate) item.activate({ createDocument: onCreateDocument });
    else if (item.draggable) onCreateCard?.(item.type, performance.timeOrigin + event.timeStamp);
  };

  useEffect(() => {
    if (isMoreToolbarOpen && (!mainItems.some(item => item.id === 'more') || moreItems.length === 0)) onCloseMoreToolbar?.();
  }, [isMoreToolbarOpen, mainItems, moreItems, onCloseMoreToolbar]);
  useLayoutEffect(() => {
    const tile = mainFocusedTileRef.current;
    if (tile && !tile.isConnected && document.activeElement === document.body) {
      moreTriggerRef.current?.focus({ preventScroll: true });
    }
  }, [mainItems]);
  useEffect(() => {
    if (isMoreToolbarOpen) return;
    moreDragActiveRef.current = false;
    onMoreToolbarDragStateChange?.(false);
  }, [isMoreToolbarOpen, onMoreToolbarDragStateChange]);
  useEffect(() => () => onMoreToolbarDragStateChange?.(false), [onMoreToolbarDragStateChange]);

  const closeMoreToolbarOnBlur = (event: any) => {
    if (moreDragActiveRef.current) return;
    const nextTarget = event.relatedTarget;
    if (!nextTarget || moreTriggerRef.current?.contains(nextTarget) || moreFlyoutRef.current?.contains(nextTarget)) return;
    closeMoreToolbar();
  };
  const renderColorControls = () => {
    return hasColorSelection ? <ColorPresentationControls
      key={`${selectedColorScopeKey}:${selectedColorSelectionKey}:${selectedColorInitialHex}`}
      selectionKey={selectedColorSelectionKey}
      initialColorHex={selectedColorInitialHex}
      selectedColorDisplay={selectedColorDisplay}
      captionVisible={selectedColorCaptionVisible}
      disabled={disabled}
      onDisplayChange={onPreferredColorDisplayChange}
      onCaptionToggle={onToggleColorCaption}
      onColorCommit={onSelectedColorPickerCommit}
    /> : null;
  };
  const colorControls = renderColorControls();
  const renderGitHubAttachments = () => {
    return selectedItemGitHub && !multiSelectionActive
      ? <GitHubAttachmentsControl key={`${githubBoardScope}:${selectedItemPresentation.key}`}
        {...selectedItemGitHub} />
      : null;
  };
  const githubAttachmentsControl = renderGitHubAttachments();
  const renderSharedControls = () => {
    const selectedItemSupportsReactions = !multiSelectionActive && supportsItemReactions(selectedItemPresentation?.type)
      && (cardPresentations[selectedItemPresentation?.type]?.canReact?.(selectedItemPresentation) ?? true);
    const selectedItemReactionControl = selectedItemSupportsReactions
      ? <ItemReactionControl key={`${itemReactionScope}:${selectedItemPresentation.containerId || ''}:${selectedItemPresentation.itemId}`} mode="toolbar"
        itemId={selectedItemPresentation.itemId} containerId={selectedItemPresentation.containerId}
        reactions={selectedItemPresentation.reactions} actorId={itemReactionActorId}
        canReact={!disabled && itemReactionCanWrite && typeof onToggleItemReaction === 'function'}
        pending={itemReactionPending}
        scopeKey={`${itemReactionScope}:${selectedItemPresentation.containerId || ''}:${selectedItemPresentation.itemId}`}
        onToggleReaction={onToggleItemReaction} />
      : null;
    const renderLabels = (toolbarLabel?: string, editorRail = false) => hasSelectedItemLabels && <LinkLabelsControl key={linkLabelScopeKey} toolbarLabel={toolbarLabel} rail={!activeEditor} editorRail={editorRail} labels={linkLabelCatalog} locale={linkLabelLocale} suggestedColors={linkLabelSuggestedColors} selectedLabelStates={selectedItemLabelStates} disabled={disabled} error={linkLabelError} suggestionGroups={linkLabelSuggestionGroups} suggestionsLoading={linkLabelSuggestionsLoading} suggestionsError={linkLabelSuggestionsError} onRetrySuggestions={onRetryLinkLabelSuggestions} onOpenChange={onLinkLabelPickerOpenChange} onToggleLabel={onToggleLinkLabel} onSubmitLabel={onSubmitLinkLabel} onRenameLabel={onRenameLinkLabel} onRecolorLabel={onRecolorLinkLabel} onDeleteLabel={onDeleteLinkLabel} usageScopeKey={linkLabelUsageScopeKey} onSearchLabel={onSearchLinkLabel} />;
    const comment = hasSelectedComment && <SidebarActionControl label="Comment" Icon={MessageSquare} disabled={disabled} onToggle={onCommentSelectedItem} dataAttachedCommentRequest />;
    const linkToolbarControls = hasSelectedLinkCaption || hasSelectedLinkDisplayInfo || hasSelectedLinkPreview || hasSelectedLinkRename || hasSelectedComment || hasSelectedItemLabels || selectedItemSupportsReactions || githubAttachmentsControl
      ? <div className="mila-link-toolbar-controls">
        {renderLabels()}
        {selectedItemReactionControl}
        {githubAttachmentsControl}
        {comment}
        <LinkSidebarControls disabled={disabled} hasPreview={hasSelectedLinkPreview} previewActive={selectedLinkPreviewActive} onPreview={onToggleLinkPreview} hasDisplayInfo={hasSelectedLinkDisplayInfo} mediaOnlyPreferred={selectedLinkMediaOnlyPreferred} onDisplayInfo={onToggleLinkDisplayInfo} hasRename={hasSelectedLinkRename} onRename={onRenameSelectedLink} hasCaption={hasSelectedLinkCaption} captionVisible={selectedLinkCaptionVisible} onCaption={onToggleLinkCaption} />
      </div>
      : null;
    return { selectedItemReactionControl, linkToolbarControls, noteActions: { labels: renderLabels('Labels', cardSidebars[selectedItemPresentation?.type]?.labelEditorMode === activeEditorMode), comment: hasSelectedComment ? <NoteSidebarComment disabled={disabled} onComment={onCommentSelectedItem} /> : null, github: githubAttachmentsControl } };
  };
  const { selectedItemReactionControl, linkToolbarControls, noteActions } = renderSharedControls();
  const presentation = selectedItemPresentation;
  const cardSidebar = presentation ? cardSidebars[presentation.type] : null;
  const getCardSlots = () => {
    // A link card with an open text editor also has no background color.
    const hideCardBackground = cardSidebar?.hidesBackground === true || (Boolean(activeEditor) && cardSidebar?.hideBackgroundWhileEditing);
    const cardColorControl = !presentation || cardSidebar?.colorControl === 'none' ? null
      : cardSidebar?.colorControl === 'swatch' ? colorControls
      : <ItemColorControl key={presentation.key} type={presentation.type}
        supportsBackground={cardSidebar?.supportsBackground === true}
        backgroundColor={hideCardBackground ? undefined : presentation.backgroundColor} accentColor={presentation.accentColor}
        suggestedColors={itemColorSuggestedColors} onBackgroundChange={hideCardBackground ? undefined : presentation.setBackground}
        onAccentChange={cardSidebar?.appearance?.accent ? selectedLinkAccentChange : presentation.setAccent} />;
    const cardSlots = {
      presentation,
      mode: activeEditorMode,
      color: cardColorControl,
      shared: linkToolbarControls,
      reaction: selectedItemReactionControl,
      noteActions,
      TableEditorFormatMenu,
      extra: presentation?.type === 'link' && !activeEditor ? <LinkSidebarControls disabled={disabled}
        hasRename={hasSelectedLinkRename} onRename={onRenameSelectedLink}
        hasCaption={hasSelectedLinkCaption} captionVisible={selectedLinkCaptionVisible} onCaption={onToggleLinkCaption} /> : null,
      disabled,
      pending: itemReactionPending,
      canWrite: itemReactionCanWrite,
      onMore: onMoreSelectedItem,
      onRename: onRenameSelectedItem
    };

    const isTodoEditor = activeEditorMode === 'todo' && presentation?.type === 'todo';
    const formatting = activeEditor && activeEditorMode !== 'table-title' && activeEditorMode !== 'table' ? <NoteFormattingToolbar key={activeEditorMode} editor={activeEditor}
      commentAction={presentation?.type === 'note' || isTodoEditor ? noteActions.comment : undefined}
      moreActions={presentation?.type === 'note' ? <NoteExtraActions slots={{ ...cardSlots, formatting: null }} />
        : isTodoEditor ? noteActions.github : undefined}
      todoControls={isTodoEditor ? { Color: cardColorControl, Reactions: selectedItemReactionControl, Labels: noteActions.labels } : undefined}
      taskActions={isTodoEditor ? { dueVisible: presentation.selectedTaskShowDueDate,
        onAssign: activeEditorActions.onAssignTask, onIndent: activeEditorActions.onIndentTask,
        onOutdent: activeEditorActions.onOutdentTask, disabled, assignmentPending: itemReactionPending } : undefined}
      showInsert={activeEditorMode === 'note'} mode={activeEditorMode === 'table-caption' ? 'note' : activeEditorMode} onSetTitle={activeEditorActions.onSetTitle} titleVisible={presentation?.titleVisible ?? activeEditorActions.titleVisible} onSetDueDate={activeEditorActions.onSetDueDate} /> : null;
    return { cardColorControl, cardSlots: { ...cardSlots, formatting } };
  };
  const { cardColorControl, cardSlots } = getCardSlots();

  if (githubInspectorOnly) {
    return githubAttachmentsControl && <div className="absolute left-0 top-0 z-sticky rounded-ui-sm bg-menu p-2 text-menu-text">
      {githubAttachmentsControl}
    </div>;
  }

  const useSelectedTableRail = presentation?.type === 'table' && (!activeEditor || activeEditorMode === 'table');
  const getItemPanelKey = () => {
    if (selectedLines?.length) return 'lines';
    if (multiSelectionActive) return 'multi';
    if (selectedBoard) return `board:${selectedBoard.id}`;
    if (activeEditor && !useSelectedTableRail) return presentation?.type === 'note' ? `note-editor:${presentation.key}` : 'editor';
    return presentation?.type === 'note' ? `note:${presentation.key}` : presentation ? `item:${presentation.type}` : 'link';
  };

  const renderMultiSelection = () => {
    if (hasColorSelection) return (
      <div className="flex w-full flex-col items-center gap-1.25">{colorControls}{multiSelectionActions}</div>
    );

    const bulkColorControl = bulkItemColorTarget ? <ItemColorControl key={bulkItemColorTarget.key} type={bulkItemColorTarget.type}
      supportsBackground={bulkItemColorTarget.supportsBackground}
      backgroundColor={bulkItemColorTarget.backgroundColor} backgroundMixed={bulkItemColorTarget.backgroundMixed}
      accentColor={bulkItemColorTarget.accentColor} accentMixed={bulkItemColorTarget.accentMixed}
      suggestedColors={itemColorSuggestedColors}
      onBackgroundChange={bulkItemColorTarget.setBackground} onAccentChange={bulkItemColorTarget.setAccent} /> : null;
    if (nestedMultiSelection) return <NoteToolbarPopupScope>
      <div className="mila-nested-selection-rail" role="group" aria-label="Selected card tools">
        {bulkColorControl && <div className="mila-card-rail-color">{bulkColorControl}</div>}
        {noteActions.labels}
        {multiSelectionActions}
      </div>
    </NoteToolbarPopupScope>;
    return linkToolbarControls || multiSelectionActions
      ? <div className="flex w-full flex-col items-center gap-1.25">{bulkColorControl}{linkToolbarControls}{multiSelectionActions}</div>
      : bulkColorControl;
  };

  const renderItemPanel = () => {
    if (selectedLines?.length) return cardSidebars.arrow.selected({
      ...cardSlots,
      extra: <LineToolbar key={selectedLines.map((item: any) => item.id).join(':')} data={selectedLines[0].data}
        onChange={onLineChange} onLabel={onLineLabel} canLabel={selectedLines.length === 1} disabled={disabled} />
    });
    if (multiSelectionActive) return renderMultiSelection();
    if (selectedBoard) return cardSidebars.board.selected({
      ...cardSlots,
      extra: <BoardToolbar key={selectedBoard.id} board={selectedBoard} attachmentBasePath={attachmentBasePath}
        suggestedColors={itemColorSuggestedColors} onChange={onSelectedBoardChange} onRename={onRenameSelectedBoard}
        onMore={onMoreSelectedBoard} />
    });
    if (activeEditor && !useSelectedTableRail) return <div className="flex w-full flex-col items-center gap-1.25">
      {cardSidebar ? cardSidebar.editing(cardSlots) : <>{linkToolbarControls}{cardColorControl}{cardSlots.formatting}</>}
    </div>;
    if (presentation) return <div className="flex w-full flex-col items-center gap-1.25">
      {cardSidebar ? cardSidebar.selected(cardSlots) : <>{cardColorControl}{linkToolbarControls}</>}
    </div>;
    return linkToolbarControls ? <div className="flex w-full flex-col items-center gap-1.25">{linkToolbarControls}</div> : null;
  };

  const itemPanel = renderItemPanel();
  const renderActionDialog = () => {
    if (!activeActionDialog || typeof document === 'undefined') return null;
    const Dialog = getBundledToolbarAction(activeActionDialog.id)?.dialog?.component;
    if (!Dialog) return null;
    return createPortal(
      <Dialog
        key={activeActionDialog.id}
        context={actionContext}
        left={sidebarWidth + 8}
        top={activeActionDialog.top}
        onClose={closeActionDialog}
      />,
      document.body
    );
  };

  const renderMoreToolbarTool = (item: any) => {
    return (
      <div
        key={item.id}
        className="relative flex w-full shrink-0 flex-col items-center"
        onBlur={closeMoreToolbarOnBlur}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && isMoreToolbarOpen) {
            event.preventDefault();
            event.stopPropagation();
            closeMoreToolbar(true);
          }
        }}
      >
        <button
          ref={moreTriggerRef}
          type="button"
          disabled={disabled}
          aria-expanded={isMoreToolbarOpen}
          aria-controls="sidebar-more-toolbar"
          aria-label="More tools"
          title="More tools"
          className="mila-sidebar-more-button"
          onClick={event => {
            if (isMoreToolbarOpen) closeMoreToolbar();
            else {
              const keyboard = event.detail === 0;
              if (!keyboard) event.currentTarget.focus({ preventScroll: true });
              setFocusMoreToolsOnOpen(keyboard);
              closeActionDialog();
              onToggleMoreToolbar?.();
            }
          }}
          onKeyDown={(event) => {
            if (isMoreToolbarOpen && (event.key === 'ArrowDown' || (event.key === 'Tab' && !event.shiftKey))) {
              const firstTool = moreFlyoutRef.current?.querySelector<HTMLButtonElement>('button:enabled:not([aria-disabled="true"])');
              if (!firstTool) return;
              event.preventDefault();
              event.stopPropagation();
              firstTool.focus();
            } else if (event.key === 'ArrowDown' && !disabled) {
              event.preventDefault();
              event.stopPropagation();
              setFocusMoreToolsOnOpen(true);
              closeActionDialog();
              onToggleMoreToolbar?.();
            }
          }}
        >
          <SidebarMoreIcon />
        </button>
      </div>
    );
  };

  const renderToolbarItem = (item: ResponsiveToolbarEntry) => {
    if (item.id === 'divider') {
      return <div key={item.id} className="mila-toolbar-separator shrink-0"><span className="mila-toolbar-separator-line" /></div>;
    }
    if (item.id === 'more') return renderMoreToolbarTool(item);

    const isDraggable = Boolean(item.draggable) && !disabled;
    const preserveActiveDragSource = item.draggable && item.type === preserveToolbarDragType;

    return (
      <button
        type="button"
        key={item.id}
        {...getToolbarPickerTriggerProps(item.action, activeActionDialog?.id)}
        title={getToolHint(item)}
        aria-description={isDraggable ? 'Click to add or drag onto the board.' : undefined}
        onFocus={event => { mainFocusedTileRef.current = event.currentTarget; }}
        draggable={isDraggable || preserveActiveDragSource}
        disabled={disabled && !preserveActiveDragSource}
        aria-disabled={disabled}
        onDragStart={event => {
          if (!isDraggable) return;
          draggedTileRef.current = event.currentTarget;
          onToolDragStart?.(event, item.type);
        }}
        onDragEnd={onToolDragEnd}
        onPointerDown={() => { draggedTileRef.current = null; }}
        onClick={event => { if (!disabled) handleItemClick(item, event); }}
        className={`mila-toolbar-tool group/tool relative flex w-full shrink-0 flex-col items-center text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-edge-focus ${isDraggable ? 'mila-toolbar-draggable' : ''} ${getToolCursorClass(disabled, isDraggable)}`}
      >
        <ToolbarToolIcon item={item} />
        {item.label && (
            <span className="mila-toolbar-label block truncate" style={{ color: 'var(--mila-sidebar-label)' }}>
            {item.label}
          </span>
        )}
      </button>
    );
  };

  const renderTrash = () => {
    const trashActive = selectedCount > 0 || isTrashOpen;
    const trashStyle = isDraggingOverTrash || trashActive ? {} : { color: 'var(--mila-sidebar-trash)' };
    return (
      <div className="mila-toolbar-trash-container flex w-full shrink-0 flex-col items-center" style={visibleHeight < compactTrashHeight ? { padding: 0 } : undefined}>
        <button
          type="button"
          id="sidebar-trash"
          className={`mila-toolbar-trash group/tool flex w-full shrink-0 flex-col items-center ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
          style={visibleHeight < compactTrashHeight ? { paddingTop: 0 } : undefined}
          onClick={onTrashClick}
          disabled={disabled}
          aria-pressed={isTrashOpen}
          aria-label="Open trash"
        >
          <div className={`mila-toolbar-trash-icon flex items-center justify-center transition-all duration-slow ${
            isDraggingOverTrash
              ? 'text-danger-text scale-105'
              : trashActive ? 'text-danger-text' : 'cursor-pointer'
          }`} style={trashStyle}>
            <Trash2
              size={30}
              fill="currentColor"
              strokeWidth={1.2}
              className={`mila-toolbar-trash-svg transition-all duration-slow ${isDraggingOverTrash ? 'animate-bounce text-danger-text' : ''}`}
            />
          </div>
          <span className={`mila-toolbar-trash-label select-none ${
            isDraggingOverTrash
              ? 'text-danger-text'
              : trashActive ? 'text-danger-text' : ''
          }`} style={trashStyle}>
            {isDraggingOverTrash ? 'Delete' : 'Trash'}
          </span>
        </button>
      </div>
    );
  };

  return (
    <div
      ref={sidebarRef}
      data-toolbar-size={toolbarSize}
      className="mila-responsive-sidebar z-sticky select-none overflow-visible flex h-full min-h-0 flex-col shrink-0"
      style={{ width: `${sidebarWidth}px`, backgroundColor: 'var(--mila-sidebar-bg)', boxShadow: 'inset -1px 0 0 var(--mila-sidebar-border)' }}
      onPointerDown={onPointerDown}
    >
      <div className="mila-toolbar-shell flex h-full min-h-0 flex-col items-center overflow-visible" style={{ width: `${sidebarWidth}px` }}>
        <input ref={uploadInputRef} type="file" multiple className="hidden" aria-label="Choose files to upload"
          onChange={event => { if (event.currentTarget.files?.length) onUploadFiles?.(event.currentTarget.files); event.currentTarget.value = ''; }} />
        <SidebarPanelSlider
          itemKey={getItemPanelKey()}
          itemPanel={itemPanel && <>
            <button type="button" data-note-toolbar aria-label="Back to tools" title="Back to tools"
              className="flex h-[23px] w-full shrink-0 items-center justify-center bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-edge-focus"
              onClick={event => {
                event.currentTarget.focus({ preventScroll: true });
                onBackToTools(event.currentTarget);
              }}><ArrowLeft size={ICON_SIZE.md} aria-hidden="true" /></button>
            {itemPanel}
          </>}
          toolsPanel={mainItems.map(renderToolbarItem)}
        />

        {renderTrash()}
      </div>
      {isMoreToolbarOpen &&
        <SidebarMoreTools items={moreItems} anchorRef={moreTriggerRef} popupRef={moreFlyoutRef}
          sidebarWidth={sidebarWidth} toolbarSize={toolbarSize} disabled={disabled} focusOnOpen={focusMoreToolsOnOpen}
          activeActionId={activeActionDialog?.id} preserveDragType={preserveToolbarDragType}
          onBlur={closeMoreToolbarOnBlur} onClose={closeMoreToolbar}
          onPointerDown={() => { draggedTileRef.current = null; }}
          onDragStart={(event, type) => {
            draggedTileRef.current = event.currentTarget;
            moreDragActiveRef.current = true;
            onMoreToolbarDragStateChange?.(true);
            onToolDragStart?.(event, type);
          }}
          onDragEnd={() => {
            moreDragActiveRef.current = false;
            onMoreToolbarDragStateChange?.(false);
            onToolDragEnd?.();
            closeMoreToolbar();
          }}
          onActivate={(item, event) => {
            handleItemClick(item, event);
            closeMoreToolbar(event.detail === 0);
          }}
        />}
      {renderActionDialog()}
    </div>
  );
}
