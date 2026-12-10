import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ImagePicker from './ImagePicker';
import { createPortal } from 'react-dom';
import { MessageSquare, Trash2 } from 'lucide-react';
import { cardSidebars, defaultToolbarVisibleItems, getResponsiveToolbarLayout, isAvailableToolbarItem } from '../tools/registry';
import { useNoteEditing } from '../features/notes/useNoteEditing';
import NoteFormattingToolbar from '../features/notes/NoteFormattingToolbar';
import ItemColorControl from '../features/items/ItemColorControl';
import { useAnchoredPopupPosition } from '../hooks/useAnchoredPopupPosition';
import { useInterfaceScale } from '../hooks/useInterfaceSize';
import { useResponsiveToolbarSize } from '../hooks/useResponsiveToolbarSize';
import { useColorSwatchPreview } from '../features/colors/ColorSwatchPreviewContext';
import LinkLabelsControl from '../features/labels/LinkLabelsControl';
import { LineToolbar } from '../tools/arrow/arrowTool';
import ItemReactionControl from '../features/items/ItemReactionControl';
import GitHubAttachmentsControl from '../features/items/GitHubAttachmentsControl';
import { supportsGitAttachments, supportsItemReactions } from '../../shared/domain/itemTypes';
import { BoardToolbar } from '../tools/board/boardTool';
import { LinkSidebarControls } from '../tools/link/linkTool';
import SidebarActionControl from './SidebarActionControl';
import RenderBoundary from './RenderBoundary';

const GitHubPicker = lazy(() => import('./GitHubPicker'));

const SIDEBAR_SLIDE_FALLBACK_MS = 400;

const mediumHeightToolbarIds = new Set<any>(['note', 'link', 'todo', 'arrow', 'sketch', 'table', 'heading', 'draw']);
const getToolbarIconShapeClass = (id: any) => {
  if (id === 'document') return 'mila-toolbar-symbol-document';
  if (mediumHeightToolbarIds.has(id)) return 'mila-toolbar-icon-medium-height';
  return '';
};

function ColorPresentationControls({ selectionKey, initialColorHex, selectedColorDisplay, captionVisible, disabled, onDisplayChange, onCaptionToggle, onColorCommit }: any) {
  const formatTriggerRef = useRef<any>(null);
  const popupRef = useRef<any>(null);
  const colorInputRef = useRef(null);
  const pendingHexRef = useRef(null);
  const initialHexRef = useRef(initialColorHex);
  const previewFrameRef = useRef<any>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [pickerValue, setPickerValue] = useState(initialColorHex || '#000000');
  const { setPreviewHex, scopeKey } = useColorSwatchPreview();
  useAnchoredPopupPosition(isOpen, formatTriggerRef, popupRef, 8, 0);

  const finishColorInput = useCallback(() => {
    const nextHex: any = pendingHexRef.current;
    if (!nextHex) return;
    pendingHexRef.current = null;
    if (previewFrameRef.current !== null) {
      cancelAnimationFrame(previewFrameRef.current);
      previewFrameRef.current = null;
    }
    setPreviewHex(null);
    setPickerValue(initialHexRef.current || '#000000');
    if (nextHex && nextHex.toUpperCase() !== (initialHexRef.current || '').toUpperCase()) {
      onColorCommit?.(nextHex, scopeKey, selectionKey);
    }
    initialHexRef.current = initialColorHex;
  }, [initialColorHex, onColorCommit, scopeKey, selectionKey, setPreviewHex]);

  const handleColorInput = (event: any) => {
    const value = event.currentTarget.value;
    if (!/^#[0-9a-f]{6}$/i.test(value)) return;
    pendingHexRef.current = value.toUpperCase();
    setPickerValue(value.toUpperCase());
    if (previewFrameRef.current !== null) cancelAnimationFrame(previewFrameRef.current);
    previewFrameRef.current = requestAnimationFrame(() => {
      previewFrameRef.current = null;
      setPreviewHex(pendingHexRef.current);
    });
  };

  useEffect(() => () => {
    if (previewFrameRef.current !== null) cancelAnimationFrame(previewFrameRef.current);
    setPreviewHex(null);
  }, [setPreviewHex]);

  useEffect(() => {
    const input = colorInputRef.current;
    if (!input) return undefined;
    const finishPointer = (event: any) => {
      if (event.target === input) return;
      finishColorInput();
    };
    const finishKey = () => finishColorInput();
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
      onBlur={finishColorInput}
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
    const frame = window.requestAnimationFrame(() => window.requestAnimationFrame(() => setEnteredKey(activeKey)));
    return () => window.cancelAnimationFrame(frame);
  }, [activeKey]);

  const leavingId = leaving ? `${leaving.key}:${leaving.direction}` : null;
  useEffect(() => {
    if (!leavingId) return undefined;
    const frame = window.requestAnimationFrame(() => window.requestAnimationFrame(() => setLeaving((current: any) => (current ? { ...current, started: true } : current))));
    const timer = window.setTimeout(() => setLeaving(null), SIDEBAR_SLIDE_FALLBACK_MS);
    return () => { window.cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [leavingId]);

  const paneClass = 'mila-sidebar-pane absolute inset-0 flex flex-col items-center overflow-y-auto overscroll-contain';
  const currentOffscreen = activeKey != null && enteredKey !== activeKey;
  const leavingOffscreen = leaving?.started ? leaving.direction : 'false';
  return (
    <div className="mila-toolbar-list relative min-h-0 w-full flex-1 overflow-hidden">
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

export default function Sidebar({
  onToolDragStart,
  onToolDragEnd,
  preserveToolbarDragType = null,
  onCreateDocument,
  onStartDrawing,
  onUploadFiles,
  onAddImageFiles,
  githubBoardScope,
  githubBoardId,
  githubCanEdit,
  githubInspectorOnly,
  selectedItemGitAttachments,
  selectedItemDraftText,
  updateSelectedItemGitAttachments,
  onGitHubIssueAttachmentFailed,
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
  onClearBoardSelection,
  onMoreSelectedNote,
  onClearNoteSelection,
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
  disabled = false
}: any) {
  const interfaceScale = useInterfaceScale();
  const sidebarRef = useRef(null);
  const { toolbarSize, visibleHeight } = useResponsiveToolbarSize(sidebarRef, interfaceScale);
  const sidebarWidth = toolbarSize === 'large' ? 72 : 63;
  const { activeEditor, activeEditorMode, activeEditorActions }: any = useNoteEditing();
  const moreTriggerRef = useRef<any>(null);
  const moreFlyoutRef = useRef<any>(null);
  const moreDragActiveRef = useRef(false);
  const headingNudgeTimerRef = useRef<any>(null);
  const headingTooltipDelayTimerRef = useRef<any>(null);
  const headingAnchorRef = useRef<any>(null);
  const headingTooltipRef = useRef(null);
  const [isHeadingTooltipOpen, setIsHeadingTooltipOpen] = useState(false);
  const [isHeadingTooltipPending, setIsHeadingTooltipPending] = useState(false);
  const hasColorSelection = selectedItemPresentation?.type === 'color';
  const uploadInputRef = useRef<any>(null);
  const [imagePickerTop, setImagePickerTop] = useState<number | null>(null);
  const [githubPicker, setGitHubPicker] = useState<{ top: number; scope: string } | null>(null);
  const githubPickerTop = githubPicker?.scope === githubBoardScope ? githubPicker?.top ?? null : null;
  const closeGitHubPicker = useCallback(() => setGitHubPicker(null), []);
  useEffect(() => { closeGitHubPicker(); }, [githubBoardScope, disabled, closeGitHubPicker]);
  const previousMoreItemsKeyRef = useRef<any>(null);
  const toolbarVisibility = Array.isArray(visibleToolbarItems) ? visibleToolbarItems : defaultToolbarVisibleItems;
  const { mainItems, moreItems } = useMemo(
    () => getResponsiveToolbarLayout(toolbarSize, visibleHeight, toolbarVisibility),
    [toolbarSize, visibleHeight, toolbarVisibility]
  );
  const closeMoreToolbar = (restoreFocus = false) => {
    if (!isMoreToolbarOpen) return;
    onCloseMoreToolbar?.();
    if (restoreFocus) requestAnimationFrame(() => moreTriggerRef.current?.focus({ preventScroll: true }));
  };
  const nudgeHeading = (event: any) => {
    event?.currentTarget?.animate?.([
      { transform: 'translateX(0)', offset: 0 },
      { transform: `translateX(${10 * interfaceScale}px)`, offset: 0.4 },
      { transform: `translateX(${10 * interfaceScale}px)`, offset: 0.8 },
      { transform: `translateX(${3 * interfaceScale}px)`, offset: 0.9 },
      { transform: 'translateX(0)', offset: 1 }
    ], { duration: 400, easing: 'ease-out' });
    headingAnchorRef.current = event?.currentTarget || null;
    setIsHeadingTooltipOpen(false);
    setIsHeadingTooltipPending(true);
    clearTimeout(headingNudgeTimerRef.current);
    clearTimeout(headingTooltipDelayTimerRef.current);
    headingTooltipDelayTimerRef.current = setTimeout(() => {
      if (!headingAnchorRef.current?.isConnected) {
        setIsHeadingTooltipPending(false);
        return;
      }
      setIsHeadingTooltipPending(false);
      setIsHeadingTooltipOpen(true);
      headingNudgeTimerRef.current = setTimeout(() => setIsHeadingTooltipOpen(false), 5000);
    }, 400);
  };
  const hideHeadingTooltip = useCallback(() => {
    clearTimeout(headingNudgeTimerRef.current);
    clearTimeout(headingTooltipDelayTimerRef.current);
    setIsHeadingTooltipPending(false);
    setIsHeadingTooltipOpen(false);
  }, []);
  const handleItemClick = (item: any, event: any) => {
    if (item.type === 'heading' || item.type === 'color' || item.type === 'audio' || item.type === 'video') {
      nudgeHeading(event);
      return;
    }
    if (item.action === 'draw') onStartDrawing();
    if (item.action === 'upload') uploadInputRef.current?.click();
    if (item.action === 'image' || item.action === 'github') {
      const tile = event?.currentTarget?.getBoundingClientRect?.();
      const pickerHeight = (item.action === 'github' ? 510 : 464) * interfaceScale;
      const centered = tile ? tile.top + tile.height / 2 - pickerHeight / 2 : 8;
      const top = Math.max(8, Math.min(centered, window.innerHeight - pickerHeight - 8));
      closeMoreToolbar();
      if (item.action === 'github') {
        setImagePickerTop(null);
        setGitHubPicker(githubPickerTop === null ? { top, scope: githubBoardScope } : null);
      } else {
        closeGitHubPicker();
        setImagePickerTop(current => current === null ? top : null);
      }
    }
    if (item.type === 'document') onCreateDocument?.();
  };

  useEffect(() => {
    if (isMoreToolbarOpen && (!mainItems.some(item => item.id === 'more') || moreItems.length === 0)) onCloseMoreToolbar?.();
  }, [isMoreToolbarOpen, mainItems, moreItems, onCloseMoreToolbar]);
  const moreItemsKey = moreItems.map(item => item.id).join('|');
  useEffect(() => {
    const previousKey = previousMoreItemsKeyRef.current;
    previousMoreItemsKeyRef.current = moreItemsKey;
    if (previousKey !== null && previousKey !== moreItemsKey && isMoreToolbarOpen) onCloseMoreToolbar?.();
  }, [isMoreToolbarOpen, moreItemsKey, onCloseMoreToolbar]);
  useEffect(() => {
    if (isMoreToolbarOpen) return;
    moreDragActiveRef.current = false;
    onMoreToolbarDragStateChange?.(false);
  }, [isMoreToolbarOpen, onMoreToolbarDragStateChange]);
  useEffect(() => () => onMoreToolbarDragStateChange?.(false), [onMoreToolbarDragStateChange]);
  useEffect(() => () => {
    clearTimeout(headingNudgeTimerRef.current);
    clearTimeout(headingTooltipDelayTimerRef.current);
  }, []);
  useEffect(() => {
    if (!isHeadingTooltipOpen && !isHeadingTooltipPending) return undefined;
    const onPointerDown = () => hideHeadingTooltip();
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [hideHeadingTooltip, isHeadingTooltipOpen, isHeadingTooltipPending]);
  useEffect(() => {
    if ((isHeadingTooltipOpen || isHeadingTooltipPending) && !headingAnchorRef.current?.isConnected) hideHeadingTooltip();
  }, [hideHeadingTooltip, isHeadingTooltipOpen, isHeadingTooltipPending, isMoreToolbarOpen, mainItems, moreItems]);

  useAnchoredPopupPosition(isMoreToolbarOpen, moreTriggerRef, moreFlyoutRef, 8, -88);
  useAnchoredPopupPosition(isHeadingTooltipOpen, headingAnchorRef, headingTooltipRef, 12, 0);

  const closeMoreToolbarOnBlur = (event: any) => {
    if (moreDragActiveRef.current) return;
    const nextTarget = event.relatedTarget;
    if (moreTriggerRef.current?.contains(nextTarget) || moreFlyoutRef.current?.contains(nextTarget)) return;
    closeMoreToolbar();
  };
  const colorControls = hasColorSelection ? <ColorPresentationControls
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
  const selectedItemSupportsReactions = supportsItemReactions(selectedItemPresentation?.type)
    && (selectedItemPresentation?.type !== 'document' || selectedItemPresentation.detailView === true);
  const selectedItemReactionControl = selectedItemSupportsReactions
    ? <ItemReactionControl key={`${itemReactionScope}:${selectedItemPresentation.containerId || ''}:${selectedItemPresentation.itemId}`} mode="toolbar"
      itemId={selectedItemPresentation.itemId} containerId={selectedItemPresentation.containerId}
      reactions={selectedItemPresentation.reactions} actorId={itemReactionActorId}
      canReact={!disabled && itemReactionCanWrite && typeof onToggleItemReaction === 'function'}
      pending={itemReactionPending}
      scopeKey={`${itemReactionScope}:${selectedItemPresentation.containerId || ''}:${selectedItemPresentation.itemId}`}
      onToggleReaction={onToggleItemReaction} />
    : null;
  const githubAttachmentsControl = supportsGitAttachments(selectedItemPresentation?.type) && !multiSelectionActive
    && typeof updateSelectedItemGitAttachments === 'function'
    ? <GitHubAttachmentsControl key={`${githubBoardScope}:${selectedItemPresentation.key}`}
      boardId={githubBoardId} canEdit={githubCanEdit && !selectedItemPresentation.gitAttachmentsReadOnly}
      disabled={disabled && !githubInspectorOnly} attachments={selectedItemGitAttachments}
      draft={selectedItemDraftText} onUpdate={updateSelectedItemGitAttachments} onIssueAttachmentFailed={onGitHubIssueAttachmentFailed} />
    : null;
  const linkToolbarControls = hasSelectedLinkCaption || hasSelectedLinkDisplayInfo || hasSelectedLinkPreview || hasSelectedLinkRename || hasSelectedComment || hasSelectedItemLabels || selectedItemSupportsReactions || githubAttachmentsControl
    ? <div className="mila-link-toolbar-controls">
      {hasSelectedItemLabels && <LinkLabelsControl key={linkLabelScopeKey} labels={linkLabelCatalog} locale={linkLabelLocale} suggestedColors={linkLabelSuggestedColors} selectedLabelStates={selectedItemLabelStates} disabled={disabled} error={linkLabelError} suggestionGroups={linkLabelSuggestionGroups} suggestionsLoading={linkLabelSuggestionsLoading} suggestionsError={linkLabelSuggestionsError} onRetrySuggestions={onRetryLinkLabelSuggestions} onOpenChange={onLinkLabelPickerOpenChange} onToggleLabel={onToggleLinkLabel} onSubmitLabel={onSubmitLinkLabel} onRenameLabel={onRenameLinkLabel} onRecolorLabel={onRecolorLinkLabel} onDeleteLabel={onDeleteLinkLabel} usageScopeKey={linkLabelUsageScopeKey} onSearchLabel={onSearchLinkLabel} />}
      {selectedItemReactionControl}
      {githubAttachmentsControl}
      {hasSelectedComment && <SidebarActionControl label="Comment" Icon={MessageSquare} disabled={disabled} onToggle={onCommentSelectedItem} dataAttachedCommentRequest />}
      <LinkSidebarControls disabled={disabled} hasPreview={hasSelectedLinkPreview} previewActive={selectedLinkPreviewActive} onPreview={onToggleLinkPreview} hasDisplayInfo={hasSelectedLinkDisplayInfo} mediaOnlyPreferred={selectedLinkMediaOnlyPreferred} onDisplayInfo={onToggleLinkDisplayInfo} hasRename={hasSelectedLinkRename} onRename={onRenameSelectedLink} hasCaption={hasSelectedLinkCaption} captionVisible={selectedLinkCaptionVisible} onCaption={onToggleLinkCaption} />
    </div>
    : null;
  const presentation = selectedItemPresentation;
  const cardSidebar = presentation ? cardSidebars[presentation.type] : null;
  // A link card with an open text editor also has no background color.
  const hideCardBackground = cardSidebar?.hidesBackground === true || (Boolean(activeEditor) && presentation?.type === 'link');
  const cardColorControl = !presentation || cardSidebar?.colorControl === 'none' ? null
    : cardSidebar?.colorControl === 'swatch' ? colorControls
    : <ItemColorControl key={presentation.key} type={presentation.type}
      supportsBackground={cardSidebar?.supportsBackground === true}
      backgroundColor={hideCardBackground ? undefined : presentation.backgroundColor} accentColor={presentation.accentColor}
      suggestedColors={itemColorSuggestedColors} onBackgroundChange={hideCardBackground ? undefined : presentation.setBackground}
      onAccentChange={presentation.type === 'link' ? selectedLinkAccentChange : presentation.setAccent} />;
  const cardSlots = {
    presentation,
    mode: activeEditorMode,
    color: cardColorControl,
    shared: linkToolbarControls,
    formatting: activeEditor && activeEditorMode !== 'table-title' ? <NoteFormattingToolbar key={activeEditorMode} editor={activeEditor} mode={activeEditorMode === 'table-caption' ? 'note' : activeEditorMode} onSetTitle={activeEditorActions.onSetTitle} titleVisible={presentation?.titleVisible ?? activeEditorActions.titleVisible} onSetDueDate={activeEditorActions.onSetDueDate} /> : null,
    reaction: selectedItemReactionControl,
    extra: null,
    disabled,
    pending: itemReactionPending,
    canWrite: itemReactionCanWrite,
    onBack: onClearNoteSelection,
    onMore: onMoreSelectedNote,
    onRename: onRenameSelectedItem
  };

  if (githubInspectorOnly) {
    return githubAttachmentsControl && <div className="absolute left-0 top-0 z-sticky rounded-ui-sm bg-menu p-2 text-menu-text">
      {githubAttachmentsControl}
    </div>;
  }

  return (
    <div
      ref={sidebarRef}
      data-toolbar-size={toolbarSize}
      className="mila-responsive-sidebar z-sticky select-none overflow-visible flex h-full min-h-[440px] flex-col shrink-0"
      style={{ width: `${sidebarWidth}px`, backgroundColor: 'var(--mila-sidebar-bg)', boxShadow: 'inset -1px 0 0 var(--mila-sidebar-border)' }}
      onPointerDown={onPointerDown}
    >
      <div className="mila-toolbar-shell flex h-full min-h-0 flex-col items-center overflow-visible" style={{ width: `${sidebarWidth}px` }}>
        <input ref={uploadInputRef} type="file" multiple className="hidden" aria-label="Choose files to upload"
          onChange={event => { if (event.currentTarget.files?.length) onUploadFiles?.(event.currentTarget.files); event.currentTarget.value = ''; }} />
        <SidebarPanelSlider
          itemKey={selectedLines?.length ? 'lines' : multiSelectionActive ? 'multi' : selectedBoard ? `board:${selectedBoard.id}` : activeEditor ? 'editor' : selectedItemPresentation ? `item:${selectedItemPresentation.type}` : 'link'}
          itemPanel={selectedLines?.length ? cardSidebars.arrow.selected({ ...cardSlots, extra: <LineToolbar key={selectedLines.map((item: any) => item.id).join(':')} data={selectedLines[0].data} onChange={onLineChange}
            onLabel={onLineLabel} canLabel={selectedLines.length === 1} disabled={disabled} /> })
          : multiSelectionActive ? (hasColorSelection ? <div className="flex w-full flex-col items-center gap-1.25">{colorControls}</div>
          : linkToolbarControls ? <div className="flex w-full flex-col items-center gap-1.25">{bulkItemColorTarget && <ItemColorControl key={bulkItemColorTarget.key} type={bulkItemColorTarget.type}
            supportsBackground={bulkItemColorTarget.supportsBackground}
            backgroundColor={bulkItemColorTarget.backgroundColor} backgroundMixed={bulkItemColorTarget.backgroundMixed}
            accentColor={bulkItemColorTarget.accentColor} accentMixed={bulkItemColorTarget.accentMixed}
            suggestedColors={itemColorSuggestedColors}
            onBackgroundChange={bulkItemColorTarget.setBackground} onAccentChange={bulkItemColorTarget.setAccent} />}{linkToolbarControls}</div>
          : bulkItemColorTarget ? <ItemColorControl key={bulkItemColorTarget.key} type={bulkItemColorTarget.type}
            supportsBackground={bulkItemColorTarget.supportsBackground}
            backgroundColor={bulkItemColorTarget.backgroundColor} backgroundMixed={bulkItemColorTarget.backgroundMixed}
            accentColor={bulkItemColorTarget.accentColor} accentMixed={bulkItemColorTarget.accentMixed}
            suggestedColors={itemColorSuggestedColors}
            onBackgroundChange={bulkItemColorTarget.setBackground} onAccentChange={bulkItemColorTarget.setAccent} /> : null)
          : selectedBoard ? cardSidebars.board.selected({ ...cardSlots, extra: <BoardToolbar key={selectedBoard.id} board={selectedBoard} attachmentBasePath={attachmentBasePath} suggestedColors={itemColorSuggestedColors} onChange={onSelectedBoardChange} onRename={onRenameSelectedBoard} onMore={onMoreSelectedBoard} onBack={onClearBoardSelection} /> })
          : activeEditor ? <div className="flex w-full flex-col items-center gap-1.25">
            {cardSidebar ? cardSidebar.editing(cardSlots) : <>{linkToolbarControls}{cardColorControl}{cardSlots.formatting}</>}
          </div> : presentation ? <div className="flex w-full flex-col items-center gap-1.25">
            {cardSidebar ? cardSidebar.selected(cardSlots) : <>{cardColorControl}{linkToolbarControls}</>}
          </div> : linkToolbarControls ? <div className="flex w-full flex-col items-center gap-1.25">{linkToolbarControls}</div> : null}
          toolsPanel={mainItems.map((item: any) => {
            if (item.id === 'divider') {
              return <div key={item.id} className="mila-toolbar-separator shrink-0"><span className="mila-toolbar-separator-line" /></div>;
            }

            const Icon = item.icon;
            if (item.id === 'more') {
              return (
                <div
                  key={item.id}
                  className="mila-toolbar-tool relative flex w-full shrink-0 flex-col items-center"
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
                    className={`group/tool relative flex w-full flex-col items-center gap-1 text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-edge-focus ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
                    onClick={() => {
                      if (isMoreToolbarOpen) closeMoreToolbar();
                      else {
                        closeGitHubPicker();
                        setImagePickerTop(null);
                        onToggleMoreToolbar?.();
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowDown' && !isMoreToolbarOpen && !disabled) {
                        event.preventDefault();
                        event.stopPropagation();
                        closeGitHubPicker();
                        setImagePickerTop(null);
                        onToggleMoreToolbar?.();
                        requestAnimationFrame(() => {
                          const firstOption = document.getElementById('sidebar-more-toolbar')?.querySelector('button:not(:disabled)');
                          if (firstOption instanceof HTMLElement) firstOption.focus();
                        });
                      }
                    }}
                  >
                    <span className={`mila-toolbar-more-trigger-icon flex items-center justify-center rounded-ui-sm transition-colors ${isMoreToolbarOpen ? 'bg-n-600 text-white' : `${item.accent || ''}`} `}>
                      <Icon size={21} strokeWidth={2} />
                    </span>
                  </button>
                </div>
              );
            }

            const available = item.available !== false && isAvailableToolbarItem(item.id === 'sketch' ? item.id : item.type);
            const isDraggable = item.draggable && !disabled && available;
            const preserveActiveDragSource = disabled && item.type === preserveToolbarDragType && item.draggable && available;
            const hasAccent = Boolean(item.accent);
            const iconTileClass = item.bareIcon
              ? 'bg-transparent group-hover/tool:opacity-100 opacity-60'
              : item.type === 'heading'
                ? 'bg-transparent border border-dashed border-n-500'
              : hasAccent
                ? `${item.accent}`
                : '';
            const iconTileStyle = (!item.bareIcon && !hasAccent)
              ? { backgroundColor: 'var(--mila-sidebar-icon-bg)', color: 'var(--mila-sidebar-icon-text)' }
              : {};

            return (
              <div
                key={item.id}
                data-image-picker-trigger={item.action === 'image' ? '' : undefined}
                data-github-picker-trigger={item.action === 'github' ? '' : undefined}
                aria-expanded={item.action === 'github' ? githubPickerTop !== null : undefined}
                aria-haspopup={item.action === 'github' ? 'dialog' : undefined}
                draggable={isDraggable || preserveActiveDragSource}
                role={item.action || !isDraggable || item.type === 'document' || item.type === 'heading' ? 'button' : undefined}
                tabIndex={item.action || !isDraggable || item.type === 'document' || item.type === 'heading' ? 0 : undefined}
                aria-disabled={!available || disabled}
                onDragStart={(e) => isDraggable && onToolDragStart(e, item.type)}
                onDragEnd={isDraggable ? onToolDragEnd : undefined}
                onPointerDown={() => { if (item.type === 'heading') hideHeadingTooltip(); }}
                onClick={(event) => available && !disabled && handleItemClick(item, event)}
                onKeyDown={(e) => { if (available && !disabled && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); handleItemClick(item, e); } }}
                className={`mila-toolbar-tool group/tool relative flex w-full shrink-0 flex-col items-center text-center ${isDraggable ? 'mila-toolbar-draggable' : ''} ${!available || disabled ? 'cursor-not-allowed opacity-50' : isDraggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
              >
                <div className={`mila-toolbar-icon ${getToolbarIconShapeClass(item.id)} flex items-center justify-center rounded-ui-sm transition-colors ${item.type === 'more' && isMoreToolbarOpen ? 'bg-n-600 text-white' : iconTileClass}`} style={item.type === 'more' && isMoreToolbarOpen ? {} : iconTileStyle}>
                  <Icon className={`${item.bareIcon ? '' : getToolbarIconShapeClass(item.id)}`} size={item.bareIcon ? 29 : 21} strokeWidth={item.bareIcon ? 1.5 : 2} />
                </div>
                {item.label && (
                    <span className="mila-toolbar-label block truncate" style={{ color: 'var(--mila-sidebar-label)' }}>
                    {item.label}{!available && <span className="block text-ui-2xs leading-[calc(10px*var(--mila-ui-scale))]">Not available</span>}
                  </span>
                )}
              </div>
            );
          })}
        />

        <div className="mila-toolbar-trash-container flex w-full shrink-0 flex-col items-center">
          <button
            type="button"
            id="sidebar-trash"
            className={`mila-toolbar-trash group/tool flex w-full shrink-0 flex-col items-center ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
            onClick={onTrashClick}
            disabled={disabled}
            aria-pressed={isTrashOpen}
            aria-label="Open trash"
          >
            <div className={`mila-toolbar-trash-icon flex items-center justify-center transition-all duration-slow ${
              isDraggingOverTrash
                ? 'text-danger-text scale-105'
                : selectedCount > 0 || isTrashOpen ? 'text-danger-text' : 'cursor-pointer'
            }`} style={isDraggingOverTrash || selectedCount > 0 || isTrashOpen ? {} : { color: 'var(--mila-sidebar-trash)' }}>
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
                : selectedCount > 0 || isTrashOpen ? 'text-danger-text' : ''
            }`} style={isDraggingOverTrash || selectedCount > 0 || isTrashOpen ? {} : { color: 'var(--mila-sidebar-trash)' }}>
              {isDraggingOverTrash ? 'Delete' : 'Trash'}
            </span>
          </button>
        </div>
      </div>
      {isMoreToolbarOpen && typeof document !== 'undefined' && createPortal(
        <div
          ref={moreFlyoutRef}
          id="sidebar-more-toolbar"
          data-toolbar-size={toolbarSize}
          role="group"
          aria-label="More tools"
          className="mila-toolbar-more fixed z-bar max-h-[calc(100vh-16px)] w-auto overflow-y-auto rounded-ui-md p-0"
          style={{ left: sidebarWidth + 8, top: 8, backgroundColor: 'var(--mila-more-bg)', boxShadow: '0 14px 32px var(--mila-more-shadow)' }}
          onBlur={closeMoreToolbarOnBlur}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              closeMoreToolbar(true);
            }
          }}
        >
          <div className="mila-toolbar-more-grid grid" style={{
            gridTemplateColumns: `repeat(${Math.max(1, Math.ceil(moreItems.length / 3))}, minmax(0, 1fr))`,
            margin: 'calc(12px * var(--mila-ui-scale)) calc(16px * var(--mila-ui-scale))',
            columnGap: 'calc(16px * var(--mila-ui-scale))',
            rowGap: 'calc(8px * var(--mila-ui-scale))'
          }}>
            {moreItems.map((moreItem: any) => {
              const MoreIcon = moreItem.icon;
              const moreAvailable = moreItem.available !== false;
              const moreDraggable = Boolean(moreItem.draggable) && moreAvailable && !disabled;
              return (
                <button
                  key={moreItem.id}
                  type="button"
                  draggable={moreDraggable}
                  disabled={!moreAvailable || disabled}
                  aria-disabled={!moreAvailable || disabled}
                  data-github-picker-trigger={moreItem.action === 'github' ? '' : undefined}
                  aria-haspopup={moreItem.action === 'github' ? 'dialog' : undefined}
                  className={`mila-toolbar-more-item flex min-w-0 flex-col items-center text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-edge-focus ${moreDraggable ? 'mila-toolbar-draggable' : ''} ${!moreAvailable || disabled ? 'cursor-not-allowed opacity-50' : moreDraggable ? 'cursor-grab active:cursor-grabbing' : ''}`}
                  onPointerDown={() => { if (moreItem.id === 'heading' || moreItem.id === 'color' || moreItem.id === 'audio' || moreItem.id === 'video') hideHeadingTooltip(); }}
                  onDragStart={event => {
                    if (!moreDraggable) return;
                    moreDragActiveRef.current = true;
                    onMoreToolbarDragStateChange?.(true);
                    onToolDragStart?.(event, moreItem.type);
                  }}
                  onDragEnd={() => {
                    moreDragActiveRef.current = false;
                    onMoreToolbarDragStateChange?.(false);
                    onToolDragEnd?.();
                    closeMoreToolbar();
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (moreItem.id === 'heading' && moreAvailable && !disabled) {
                      nudgeHeading(event);
                      return;
                    }
                    if (moreItem.id === 'color' && moreAvailable && !disabled) {
                      nudgeHeading(event);
                      return;
                    }
                    if (moreItem.id === 'audio' && moreAvailable && !disabled) {
                      nudgeHeading(event);
                      return;
                    }
                    if (moreItem.id === 'video' && moreAvailable && !disabled) {
                      nudgeHeading(event);
                      return;
                    }
                    if (moreAvailable && !disabled && moreItem.action === 'github') handleItemClick(moreItem, event);
                    if (moreAvailable && !disabled && moreItem.action === 'draw') onStartDrawing();
                    if (moreAvailable && !disabled && moreItem.type === 'document') onCreateDocument?.();
                    closeMoreToolbar();
                  }}
                >
                  <span className={`mila-toolbar-icon ${getToolbarIconShapeClass(moreItem.id)} flex items-center justify-center rounded-ui-xs ${moreItem.tileClass || ''}`} style={moreItem.tileClass ? {} : { backgroundColor: 'var(--mila-more-tile-bg)' }}>
                    <MoreIcon size={32} strokeWidth={moreItem.id === 'heading' ? 2.6 : 2} className={`${moreItem.iconClass || ''} ${getToolbarIconShapeClass(moreItem.id)}`} />
                  </span>
                  <span className="mila-toolbar-label" style={{ color: 'var(--mila-more-tile-label)' }}>
                    {moreItem.label}{!moreAvailable && <span className="block text-ui-2xs leading-[calc(10px*var(--mila-ui-scale))]">Not available</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </div>,
        document.body
      )}
      {githubPickerTop !== null && !disabled && typeof document !== 'undefined' && createPortal(
        <Suspense fallback={null}>
          <GitHubPicker
            left={sidebarWidth + 8}
            top={githubPickerTop}
            boardScope={githubBoardScope}
            boardId={githubBoardId}
            canEdit={githubCanEdit}
            onRefreshBoardGitHub={onRefreshBoardGitHub}
            onAddCard={onAddGitHubCard}
            onAddColumn={onAddGitHubColumn}
            onOpenIntegrations={() => {
              closeGitHubPicker();
              onOpenIntegrationsSettings();
            }}
            onClose={closeGitHubPicker}
          />
        </Suspense>,
        document.body
      )}
      {imagePickerTop !== null && !disabled && typeof document !== 'undefined' && createPortal(
        <ImagePicker
          left={sidebarWidth + 8}
          top={imagePickerTop}
          boardImages={boardImages}
          onPickFiles={files => onAddImageFiles?.(files)}
          onClose={() => setImagePickerTop(null)}
        />,
        document.body
      )}
      {isHeadingTooltipOpen && typeof document !== 'undefined' && createPortal(
        <div ref={headingTooltipRef} role="tooltip" className="fixed z-sidebar-popup rounded bg-n-900 px-2 py-1 text-xs text-white shadow-lg pointer-events-none">Drag me</div>,
        document.body
      )}
    </div>
  );
}
