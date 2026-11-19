import { useLayoutEffect, useRef, useState } from 'react';
import { getAdaptiveColor } from '../lib/colors';
import DrawingStroke from './DrawingStroke';
import { getItemDisplayText } from '../../shared/domain/itemText';
import { TodoCard } from '../features/todos/TodoCard';
import { itemPresentationKey } from '../features/items/itemPresentationKeys';
import NoteCard from '../features/notes/NoteCard';
import CommentCard from '../features/comments/CommentCard';
import AttachedComments from '../features/comments/AttachedComments';
import LazyTableCardRenderer from '../features/tables/LazyTableCard';
import ItemRenderBoundary from './ItemRenderBoundary';
import { FileCard } from '../features/files/FileCard';
import DocumentCard from '../features/documents/DocumentCard';
import ColorSwatchCard from '../features/colors/ColorSwatchCard';
import { getItemDimensions } from '../../shared/domain/itemGeometry';
import UnsortedBoardCard from './UnsortedBoardCard';
import { ColumnCard } from '../tools/column/columnTool';
import { isSupportedUnsortedToolbarDrop, toolRegistry } from '../tools/registry';
import { getPresentationFocusSourceId, getPresentationHiddenItemIds } from '../features/presentation/presentationVisibility';
import { TRASH_DRAG_TYPE } from '../features/trash/trashDragGesture';
import { uiPx } from '../lib/uiScale';
import { getBoardReferenceDropTarget } from '../features/boards/boardReferenceDropTarget';
import { getUnsortedDropPosition } from '../features/unsorted/dropPosition';
import { COLOR_SWATCH_DRAG_MIME } from '../../shared/domain/clipboardTypes';


function ScaledUnsortedItem({ scale, width, initialHeight, itemProps, innerClassName, innerStyle, children }: any) {
  const contentRef = useRef(null);
  const [contentHeight, setContentHeight] = useState(initialHeight);

  useLayoutEffect(() => {
    const content: any = contentRef.current;
    if (!content) return undefined;
    const measure = () => {
      const height = content.offsetHeight;
      if (height > 0) setContentHeight((current: any) => current === height ? current : height);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  const factor = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return (
    <div
      {...itemProps}
      style={{ ...itemProps.style, width: width * factor, height: contentHeight * factor, flex: 'none', position: 'relative' }}
    >
      <div
        ref={contentRef}
        className={`mila-world-content ${innerClassName}`}
        style={{ ...innerStyle, width, position: 'absolute', left: 0, top: 0, transform: `scale(${factor})`, transformOrigin: 'top left' }}
      >
        {children}
      </div>
    </div>
  );
}

function UnsortedItemPreview({ item, isSelected, childCounts, openBoard, onBoardReferenceGesture, theme, readOnly, editingItemId, onSetEditingItem, onUpdateItemData, onDeleteItem, searchContext, attachments, attachmentBasePath, getFileDownloadUrl, showDownloadLinks = true, publicFileDetailNavigation = false, onShowContextMenu, onShowCardContextMenu, onOpenFilePreview, itemPresentationScope, taskAssignmentCopySource, onCardDragStart, columnDisplay, nestedSelection, setNestedSelection, drawingMode, deleteCompletedTasks = true, doubleClickNotes = true, isSpacePressed, setDrawingMode, boardRef, transform, commentActions, resizeContext, interfaceScale, use24HourTime = false, tableLocale, currencyDefault = 'USD', titleTodoLists = true, beginContentInteraction, endContentInteraction, presentationActive, presentationFocusEnabled, presentationHideComments, onFocusPresentationItem, toolbarDropTargetItemId = null }: any) {
  const type = item.type || 'note';
  const data = item.data || {};
  const displayText = getItemDisplayText(item);
  const unsortedResizeContext = resizeContext ? { ...resizeContext, viewportScale: interfaceScale } : undefined;

  if (type === 'comment') {
    return <CommentCard item={item} ctx={{
      isSelected,
      isEditing: editingItemId === item.id,
      readOnly,
      isUnsorted: true,
      getItemDimensions,
      resizeContext: unsortedResizeContext,
      beginContentInteraction,
      endContentInteraction,
      setEditing: (editing: any) => onSetEditingItem?.(editing ? item.id : null),
      updateItemData: onUpdateItemData,
      onDelete: () => onDeleteItem?.(item.id),
      itemPresentationKey: itemPresentationKey(itemPresentationScope, item.id),
      itemPresentationScope,
      commentActions
    }} />;
  }

  if (type === 'table') {
    const activeTable = isSelected || editingItemId === item.id;
    return <div data-table-unsorted className={`table-viewport-shell w-full overflow-x-auto ${activeTable ? 'table-viewport-shell-active' : ''}`}><LazyTableCardRenderer item={item} ctx={{
      isSelected,
      isEditing: editingItemId === item.id,
      isColumnCard: false,
      isUnsorted: true,
      availableWidth: 276,
      readOnly,
      getItemDimensions,
      resizeContext: unsortedResizeContext,
      beginContentInteraction,
      endContentInteraction,
      setEditing: (editing: any) => onSetEditingItem?.(editing ? item.id : null),
      updateItemData: onUpdateItemData,
      onDelete: () => onDeleteItem?.(item.id),
      itemPresentationKey: itemPresentationKey(itemPresentationScope, item.id),
      itemPresentationScope,
      commentActions,
      presentationHideComments,
      tableLocale,
      currencyDefault,
      use24HourTime
    }} /></div>;
  }

  if (type === 'file') {
    const attachment = attachments instanceof Map ? attachments.get(data.attachmentId) : attachments?.[data.attachmentId];
    return <FileCard key={`${item.id}:${data.attachmentId || ''}:${attachment?.createdAt || 'missing'}:${attachmentBasePath || ''}`} item={item} attachment={attachment} ctx={{
      attachments,
      attachmentBasePath,
      getFileDownloadUrl,
      showDownloadLinks,
      publicFileDetailNavigation,
      onOpenFilePreview: presentationFocusEnabled
        ? (_item: any, event: any) => { event?.stopPropagation?.(); onFocusPresentationItem?.(item, null, event); }
        : onOpenFilePreview,
      isUnsorted: true,
      onShowContextMenu,
      readOnly,
      isSelected,
      isEditing: editingItemId === item.id,
      getItemDimensions,
      setEditing: (editing: any) => onSetEditingItem?.(editing ? item.id : null),
      updateItemData: onUpdateItemData,
      commentActions,
      presentationHideComments
    }} />;
  }

  if (type === 'link') {
    return toolRegistry.link.render(item, {
      isSelected,
      isEditing: editingItemId === item.id,
      isUnsorted: true,
      isColumnCard: false,
      interfaceScale,
      availableWidth: 276,
      readOnly,
      getItemDimensions,
      setEditing: (editing: any) => onSetEditingItem?.(editing ? item.id : null),
      updateItemData: onUpdateItemData,
      onDelete: () => onDeleteItem?.(item.id),
      onResizeStart: undefined,
      onLinkStart: undefined,
      presentationFocusEnabled,
      onFocusPresentationItem: (focusedItem: any, containerId: any, event: any) => onFocusPresentationItem?.(focusedItem, containerId, event),
      itemPresentationKey: itemPresentationKey(itemPresentationScope, item.id),
      commentActions,
      presentationHideComments
    });
  }

  if (type === 'todo') {
    return <TodoCard item={item} ctx={{
      isSelected,
      isEditing: editingItemId === item.id,
      setEditing: (editing: any) => onSetEditingItem?.(editing ? item.id : null),
      updateItemData: onUpdateItemData,
      onDelete: () => onDeleteItem?.(item.id),
      readOnly,
      isBeingDragged: false,
      isOverValidDropTarget: false,
      getItemDimensions,
      onCardDragStart: undefined,
      itemPresentationKey: itemPresentationKey(itemPresentationScope, item.id),
      titleTodoLists,
      deleteCompletedTasks,
      commentActions,
      taskAssignmentCopySource,
      presentationHideComments,
      use24HourTime,
      onLinkStart: undefined
    }} />;
  }

  if (type === 'document') return <DocumentCard item={item} ctx={{
    isSelected,
    isEditing: editingItemId === item.id,
    readOnly,
    isUnsorted: true,
    onOpenFilePreview,
    onShowContextMenu: presentationActive ? undefined : onShowContextMenu,
    setEditing: (editing: any) => onSetEditingItem?.(editing ? item.id : null),
    updateItemData: onUpdateItemData,
    itemPresentationKey: itemPresentationKey(itemPresentationScope, item.id),
    commentActions,
    presentationHideComments
  }} />;

  if (type === 'note') {
    return <NoteCard item={item} ctx={{
      isSelected,
      isEditing: editingItemId === item.id,
      isUnsorted: true,
      setEditing: (editing: any) => onSetEditingItem?.(editing ? item.id : null),
      updateItemData: onUpdateItemData,
      onDelete: () => onDeleteItem?.(item.id),
      readOnly,
      getItemDimensions,
      itemPresentationKey: itemPresentationKey(itemPresentationScope, item.id),
      commentActions,
      presentationHideComments
    }} />;
  }

  if (type === 'color') {
    return <ColorSwatchCard item={item} ctx={{
      isSelected,
      isEditing: editingItemId === item.id,
      isUnsorted: true,
      availableWidth: 276,
      interfaceScale,
      setEditing: (editing: any) => onSetEditingItem?.(editing ? item.id : null),
      updateItemData: onUpdateItemData,
      onDelete: () => onDeleteItem?.(item.id),
      readOnly,
      itemPresentationKey: itemPresentationKey(itemPresentationScope, item.id),
      commentActions,
      presentationHideComments
    }} />;
  }

  if (type === 'board' || type === 'shortcut') {
    return <UnsortedBoardCard item={item} childCounts={childCounts} openBoard={openBoard} onBoardReferenceGesture={onBoardReferenceGesture} readOnly={readOnly} presentationActive={presentationActive} onFocusPresentationItem={onFocusPresentationItem} isToolbarDropTarget={toolbarDropTargetItemId === item.id} />;
  }

  if (type === 'column') {
    const editingCardId = editingItemId && (Array.isArray(item.data?.cards) ? item.data.cards : []).some((card: any) => card.id === editingItemId)
      ? editingItemId
      : null;
    const displayDimensions = (candidate: any) => {
      const dimensions = getItemDimensions(candidate);
      return candidate.id === item.id ? { ...dimensions, width: Math.min(dimensions.width, 272) } : dimensions;
    };
    return <ColumnCard item={item} ctx={{
      isSelected,
      isEditing: editingItemId === item.id,
      editingCardId,
      setEditingItem: readOnly ? undefined : onSetEditingItem,
      isDropTarget: false,
      dropTargetBoardItemId: toolbarDropTargetItemId,
      setEditing: (editing: any) => onSetEditingItem?.(editing ? item.id : null),
      updateItemData: onUpdateItemData,
      onResizeStart: undefined,
      onLinkStart: undefined,
      onCardDragStart: readOnly ? undefined : onCardDragStart,
      onShowCardContextMenu,
      setNestedSelection,
      readOnly,
      drawingMode,
      isUnsorted: true,
      taskAssignmentCopySource,
      getItemDimensions: displayDimensions,
      columnDisplay,
      nestedSelection,
      titleTodoLists,
      deleteCompletedTasks,
      doubleClickNotes,
      use24HourTime,
      tableLocale,
      currencyDefault,
      isSpacePressed,
      itemPresentationScope,
      childCounts,
      openBoard,
      onBoardReferenceGesture,
      theme,
      attachments,
      attachmentBasePath,
      getFileDownloadUrl,
      onOpenFilePreview,
      commentActions,
      resizeContext: unsortedResizeContext,
      beginContentInteraction,
      endContentInteraction,
      setDrawingMode,
      boardRef,
      transform,
      toolRegistry,
      searchContext,
      presentationActive,
      presentationFocusEnabled,
      presentationHideComments,
      onFocusPresentationItem
    }} />;
  }

  if (type === 'draw') {
    const w = data.originalWidth || data.width || 100;
    const h = data.originalHeight || data.height || 100;
    return (
      <div className="relative p-2 select-none">
        <svg className="w-full max-h-32 pointer-events-none" viewBox={`0 0 ${w} ${h}`} style={{ aspectRatio: `${w} / ${h}` }} preserveAspectRatio="xMidYMid meet">
          {(data.strokes || []).map((s: any) => (
            <DrawingStroke
              key={s.id}
              stroke={s}
              color={getAdaptiveColor(s.color, theme)}
            />
          ))}
        </svg>
        <AttachedComments item={item} ctx={{ isUnsorted: true, readOnly, commentActions, presentationHideComments, updateItemData: onUpdateItemData }} />
      </div>
    );
  }

  const fallback = type === 'todo' ? 'Empty to-do list' : type === 'link' ? 'Link not set yet' : type === 'note' ? 'Empty note' : type;
  return <div className="text-sm whitespace-pre-wrap overflow-hidden p-3 select-none max-h-40" style={{ color: 'var(--mila-column-card-text)' }}>{displayText || <span style={{ color: 'var(--mila-card-placeholder)' }}>{fallback}</span>}</div>;
}

// Per-board "Unsorted" area: a pill at the top-right of the canvas that
// expands into a side panel. Items remain in the current board and use the
// board pointer interaction path when they move between sections.
export default function UnsortedPanel({
  interfaceScale = 1,
  use24HourTime = false,
  tableLocale,
  currencyDefault = 'USD',
  titleTodoLists = true,
  deleteCompletedTasks = true,
  doubleClickNotes = true,
  isSpacePressed,
  isOpen,
  onOpen,
  onClose,
  items,
  selectedItemIds = [],
  canSelectItems = false,
  onItemPointerDown,
  onPrepareUnsortedItemPointerDown,
  onClearUnsortedSelection,
  itemPresentationScope,
  taskAssignmentCopySource = null,
  columnDisplay,
  nestedSelection,
  setNestedSelection,
  drawingMode,
  setDrawingMode,
  boardRef,
  transform,
  resizeContext,
  beginContentInteraction,
  endContentInteraction,
  onCardDragStart,
  childCounts,
  isDraggingOver,
  itemDropPreview = null,
  openBoard,
  onBoardReferenceGesture,
  theme,
  readOnly = false,
  editingItemId = null,
  onSetEditingItem,
  onUpdateItemData,
  onDeleteItem,
  searchContext = null,
  attachments = {},
  attachmentBasePath = '',
  getFileDownloadUrl = undefined,
  showDownloadLinks = true,
  publicFileDetailNavigation = false,
  onOpenFilePreview,
  onFilesDrop,
  onTrashRestoreDrop,
  onToolDrop,
  onBoardToolbarDrop,
  onBoardToolbarDragHover,
  onClearBoardToolbarDragHover,
  onCommentToolbarDragHover,
  onCommentToolbarDrop,
  onClearCommentToolbarDragHover,
  activeToolbarDragType = null,
  activeToolbarDragToken = null,
  toolbarDropTargetItemId = null,
  onShowContextMenu,
  onShowCardContextMenu,
  commentActions,
  presentationActive = false,
  presentationSettings = ({} as {focusSelected?: boolean, hideComments?: boolean}),
  presentationFocusItem = null,
  onFocusPresentationItem,
  onClearPresentationFocus
}: any) {
  void presentationFocusItem;
  void onClearPresentationFocus;
  const count = items.filter((item: any) => item && typeof item === 'object' && item.type !== 'arrow').length;
  const [toolbarDropPreview, setToolbarDropPreview] = useState<any>(null);
  const [unsortedListContentWidth, setUnsortedListContentWidth] = useState(0);
  const unsortedListRef = useRef(null);
  const hasSupportedToolbarDrag = !readOnly && isSupportedUnsortedToolbarDrop(activeToolbarDragType);
  const clearToolbarDropPreview = () => setToolbarDropPreview(null);
  const hiddenItemIds = getPresentationHiddenItemIds(items, presentationActive, presentationSettings);
  const focusSourceId = getPresentationFocusSourceId(items, presentationActive, presentationSettings, presentationFocusItem, hiddenItemIds);
  const presentationFocusEnabled = presentationActive && presentationSettings?.focusSelected !== false;
  const presentationHideComments = presentationActive && presentationSettings?.hideComments === true;
  const visibleItems = items.filter((item: any) => item && typeof item === 'object' && item.type !== 'arrow' && !hiddenItemIds.has(item.id) && item.id !== focusSourceId);

  useLayoutEffect(() => {
    if (!isOpen || visibleItems.length === 0) return undefined;
    const list: any = unsortedListRef.current;
    if (!list) return undefined;
    const measure = () => {
      const style = window.getComputedStyle(list);
      const padding = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      const width = Math.max(0, list.clientWidth - padding);
      setUnsortedListContentWidth(current => Math.abs(current - width) < 0.5 ? current : width);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [interfaceScale, isOpen, visibleItems.length]);

  const showToolbarDropPreview: any = isOpen && hasSupportedToolbarDrag
    && toolbarDropPreview?.token === activeToolbarDragToken
    && !(toolbarDropTargetItemId && toolbarDropPreview?.targetItemId
      && toolbarDropTargetItemId === toolbarDropPreview.targetItemId)
    ? toolbarDropPreview
    : null;

  const handleDrop = (event: any) => {
    const types = Array.from(event.dataTransfer.types || []);
    setToolbarDropPreview(null);
    onClearBoardToolbarDragHover?.();
    if (types.includes(TRASH_DRAG_TYPE)) {
      event.preventDefault();
      event.stopPropagation();
      if (!readOnly) onTrashRestoreDrop?.(event);
      return;
    }
    if (!readOnly && event.dataTransfer.files?.length) {
      event.preventDefault();
      event.stopPropagation();
      onFilesDrop?.(event.dataTransfer.files);
      return;
    }
    if (types.includes('application/board-item')) {
      event.preventDefault();
      event.stopPropagation();
      const type = event.dataTransfer.getData('application/board-item');
      if (!readOnly && type === 'comment' && onCommentToolbarDrop?.(event, activeToolbarDragToken)) return;
      onClearCommentToolbarDragHover?.();
      let creationData = null;
      if (type === 'color') {
        try { creationData = JSON.parse(event.dataTransfer.getData(COLOR_SWATCH_DRAG_MIME) || 'null'); }
        catch { creationData = null; }
      }
      const targetReference = getBoardReferenceDropTarget(items, event.target);
      const beforeId = getUnsortedDropPosition(event.currentTarget, event.clientY)?.beforeId || null;
      if (targetReference) {
        if (!readOnly) onBoardToolbarDrop?.(targetReference.itemId, type, beforeId, targetReference.containerId, creationData);
        return;
      }
      if (!readOnly && isSupportedUnsortedToolbarDrop(type)) {
        onToolDrop?.(type, beforeId, creationData);
      }
    }
  };
  const handleDragOver = (event: any) => {
    const types = Array.from(event.dataTransfer.types || []);
    const rawBoardType = activeToolbarDragType;
    const targetReference = getBoardReferenceDropTarget(items, event.target);
    if (!readOnly && types.includes(TRASH_DRAG_TYPE)) {
      onClearCommentToolbarDragHover?.();
      onClearBoardToolbarDragHover?.();
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    } else if (!readOnly && types.includes('Files')) {
      onClearCommentToolbarDragHover?.();
      onClearBoardToolbarDragHover?.();
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    } else if (hasSupportedToolbarDrag && types.includes('application/board-item')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (rawBoardType === 'comment' && onCommentToolbarDragHover?.(event, activeToolbarDragToken)) {
        onClearBoardToolbarDragHover?.();
        clearToolbarDropPreview();
        return;
      }
      if (rawBoardType !== 'comment') onClearCommentToolbarDragHover?.();
      if (targetReference) onBoardToolbarDragHover?.(targetReference.itemId, rawBoardType, activeToolbarDragToken, targetReference.containerId);
      else onClearBoardToolbarDragHover?.();
      if (isOpen) {
        const nextPreview: any = getUnsortedDropPosition(event.currentTarget, event.clientY);
        nextPreview.token = activeToolbarDragToken;
        nextPreview.targetItemId = targetReference?.itemId || null;
        setToolbarDropPreview((current: any) => current?.token === nextPreview.token
          && current?.index === nextPreview.index
          && current?.lineTop === nextPreview.lineTop
          && current?.lineLeft === nextPreview.lineLeft
          && current?.lineWidth === nextPreview.lineWidth
          && current?.empty === nextPreview.empty
          ? current
          : nextPreview);
      }
    } else {
      onClearCommentToolbarDragHover?.();
      onClearBoardToolbarDragHover?.();
      setToolbarDropPreview(null);
    }
  };
  const handleDragLeave = (event: any) => {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node) {
      if (event.currentTarget.contains(nextTarget)) return;
      onClearCommentToolbarDragHover?.();
      const nextCanvasCardId = nextTarget instanceof Element
        ? nextTarget.closest('[data-column-card-id]')?.getAttribute('data-column-card-id')
        : null;
      const nextCanvasItemId = nextTarget instanceof Element
        ? nextCanvasCardId || nextTarget.closest('[data-board-item-id]')?.getAttribute('data-board-item-id')
        : null;
      if (nextCanvasItemId && activeToolbarDragType) {
        const containerId = nextCanvasCardId && nextTarget instanceof Element
          ? nextTarget.closest('[data-board-item-id]')?.getAttribute('data-board-item-id') || null
          : null;
        onBoardToolbarDragHover?.(nextCanvasItemId, activeToolbarDragType, activeToolbarDragToken, containerId);
        clearToolbarDropPreview();
        return;
      }
      clearToolbarDropPreview();
      onClearBoardToolbarDragHover?.();
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX >= bounds.left && event.clientX < bounds.right
        && event.clientY >= bounds.top && event.clientY < bounds.bottom) return;
    onClearCommentToolbarDragHover?.();
    clearToolbarDropPreview();
    onClearBoardToolbarDragHover?.();
  };

  if (!isOpen) {
    return (
      <button
        id="unsorted-dropzone"
        className={`absolute right-4 top-4 z-bar flex items-center gap-1.5 px-3 py-1.5 font-semibold shadow-sm transition-all ${isDraggingOver ? 'scale-105 ring-2 ring-white' : ''}`}
        style={{
          borderRadius: uiPx(3),
          fontSize: uiPx(12),
          backgroundColor: 'var(--mila-board-unsorted-bg)',
          borderColor: 'var(--mila-board-unsorted-border)',
          borderWidth: 1,
          borderStyle: 'solid',
          color: 'var(--mila-board-unsorted-text)'
        }}
        onClick={onOpen}
        onDragEnter={handleDragOver}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        title="Unsorted — items not placed on this board"
      >
        <span className="font-bold" style={{ color: 'var(--mila-text-primary)' }}>{count}</span>
        <span>Unsorted</span>
      </button>
    );
  }

  const selectedIdSet = new Set<any>(selectedItemIds);

  return (
    <div
      id="unsorted-dropzone"
      tabIndex={-1}
      inert={presentationFocusItem ? true : undefined}
      onPointerDownCapture={event => {
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('[data-unsorted-item-id], button, input, textarea, select, a, [contenteditable="true"], [contenteditable="plaintext-only"], [data-note-toolbar], [data-column-card-id]')) return;
        if (onClearUnsortedSelection?.() !== false) event.currentTarget.focus({ preventScroll: true });
      }}
      onDragEnter={handleDragOver}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`absolute inset-y-0 right-0 z-bar flex flex-col shadow-xl transition-all ${isDraggingOver ? 'ring-2 ring-inset ring-white' : ''}`}
      style={{
        width: `calc(380px * ${Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1})`,
        maxWidth: '100%',
        backgroundColor: 'var(--mila-board-unsorted-bg)',
        boxShadow: 'inset 1px 0 0 var(--mila-board-unsorted-border), -8px 0 24px color-mix(in srgb, var(--mila-black) 15%, transparent)'
      }}
    >
      {/* Header */}
      <div className="relative flex shrink-0 items-center justify-center" style={{ height: uiPx(50), boxShadow: '0 1px 0 var(--mila-board-unsorted-border)' }}>
        <span className="font-semibold select-none" style={{ fontSize: uiPx(14), color: 'var(--mila-text-primary)' }}>Unsorted</span>
        <button
          className="absolute right-3 hover:opacity-100 opacity-70"
          style={{ fontSize: uiPx(12), color: 'var(--mila-board-unsorted-text)' }}
          onClick={onClose}
        >
          Close
        </button>
      </div>

      {/* Item list / empty state */}
      {visibleItems.length === 0 ? (
        <div data-unsorted-list className="relative flex flex-1 items-center justify-center" style={{ padding: `${uiPx(20)} ${uiPx(20)} ${uiPx(7.5)}` }}>
          {(showToolbarDropPreview?.empty || itemDropPreview?.empty) && (
            <div
              aria-hidden="true"
              data-unsorted-drop-preview={itemDropPreview?.empty ? 'existing-item-empty' : 'empty'}
              className="pointer-events-none absolute left-3 right-3"
              style={{
                height: uiPx(72),
                backgroundColor: 'var(--mila-unsorted-placeholder-bg)',
                boxShadow: '0 0 0 2px var(--mila-unsorted-drop-color)'
              }}
            />
          )}
          <p className="relative z-[1] text-center select-none" style={{ width: '18em', maxWidth: '100%', fontSize: uiPx(14), lineHeight: uiPx(19.6), marginBottom: uiPx(7), color: 'var(--mila-board-unsorted-text)' }}>
            A place to put things while you decide where they should go
          </p>
        </div>
      ) : (
        <div
          ref={unsortedListRef}
          data-unsorted-list
          className="relative flex-1 overflow-y-auto flex flex-col"
          style={{
            padding: `${uiPx(20)} ${uiPx(21)} ${uiPx(7.5)}`,
            rowGap: 'calc(10px * var(--mila-ui-scale) + 2px)'
          }}
        >
          {visibleItems.map((item: any, index: any) => {
            const surfaceOwnedByTool = item?.type === 'note' || item?.type === 'column' || item?.type === 'table' || item?.type === 'color';
            const isSelected = selectedIdSet.has(item.id);
            return (
            <ScaledUnsortedItem
              key={typeof item?.id === 'string' ? item.id : index}
              scale={interfaceScale}
              width={unsortedListContentWidth > 0
                ? unsortedListContentWidth / (Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1)
                : 276}
              initialHeight={getItemDimensions(item).height}
              itemProps={{
                'data-unsorted-item-id': item?.id,
                tabIndex: -1,
                'aria-selected': isSelected,
                onPointerDownCapture: (event: any) => {
                const target = event.target instanceof Element ? event.target : null;
                const boardReferenceTarget = target?.closest('[data-board-reference-item]');
                const isBoardReference = item.type === 'board' || item.type === 'shortcut';
                const controlTarget = target?.closest('input, textarea, select, button, a, [contenteditable="true"], [contenteditable="plaintext-only"], [data-note-toolbar], [data-column-card-id]');
                if (event.button !== 0 || !canSelectItems || editingItemId === item.id
                    || (boardReferenceTarget && isBoardReference && (event.ctrlKey || event.metaKey))
                    || (controlTarget && !(boardReferenceTarget && isBoardReference && controlTarget === boardReferenceTarget))) return;
                if (onPrepareUnsortedItemPointerDown?.(event, item) === false) return;
                onItemPointerDown?.(event, item);
                event.currentTarget.focus({ preventScroll: true });
                },
                onClick: (event: any) => {
                if (!presentationActive) return;
                event.stopPropagation();
                onFocusPresentationItem?.(item, null, event);
                },
                onContextMenu: (event: any) => { if (!presentationActive) onShowContextMenu?.(event, item, isSelected); },
                title: readOnly ? 'Items cannot be moved from this read-only board.' : 'Drag onto the board to place on this board.'
              }}
              innerClassName={`${readOnly ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'} rounded-ui-sm ${surfaceOwnedByTool ? '' : 'shadow-sm'} ${isSelected && !['note', 'todo', 'file', 'column', 'table', 'color'].includes(item?.type) ? 'outline outline-2 outline-white shadow-lg' : ''}`}
              innerStyle={surfaceOwnedByTool ? { backgroundColor: 'transparent', borderWidth: 0, borderStyle: 'none', boxShadow: 'none' } : { backgroundColor: 'var(--mila-column-card-bg)', borderColor: 'var(--mila-column-card-border)', borderWidth: 1, borderStyle: 'solid' }}
            >
                <ItemRenderBoundary resetType={item?.type} resetKey={item?.data}>
                <UnsortedItemPreview item={item} isSelected={isSelected} childCounts={childCounts} openBoard={openBoard} onBoardReferenceGesture={onBoardReferenceGesture} theme={theme} readOnly={readOnly} editingItemId={editingItemId} onSetEditingItem={onSetEditingItem} onUpdateItemData={onUpdateItemData} onDeleteItem={onDeleteItem} searchContext={searchContext} attachments={attachments} attachmentBasePath={attachmentBasePath} getFileDownloadUrl={getFileDownloadUrl} showDownloadLinks={showDownloadLinks} publicFileDetailNavigation={publicFileDetailNavigation} onShowContextMenu={onShowContextMenu} onShowCardContextMenu={onShowCardContextMenu} onOpenFilePreview={onOpenFilePreview} itemPresentationScope={itemPresentationScope} taskAssignmentCopySource={taskAssignmentCopySource} onCardDragStart={onCardDragStart} columnDisplay={columnDisplay} nestedSelection={nestedSelection} setNestedSelection={setNestedSelection} drawingMode={drawingMode} deleteCompletedTasks={deleteCompletedTasks} doubleClickNotes={doubleClickNotes} isSpacePressed={isSpacePressed} setDrawingMode={setDrawingMode} boardRef={boardRef} transform={transform} commentActions={commentActions} resizeContext={resizeContext} interfaceScale={interfaceScale} use24HourTime={use24HourTime} tableLocale={tableLocale} currencyDefault={currencyDefault} titleTodoLists={titleTodoLists} beginContentInteraction={beginContentInteraction} endContentInteraction={endContentInteraction} presentationActive={presentationActive} presentationFocusEnabled={presentationFocusEnabled} presentationHideComments={presentationHideComments} onFocusPresentationItem={onFocusPresentationItem} toolbarDropTargetItemId={toolbarDropTargetItemId} />
              </ItemRenderBoundary>
            </ScaledUnsortedItem>
            );
          })}
          {itemDropPreview && !itemDropPreview.empty && (
            <div
              aria-hidden="true"
              data-unsorted-item-drop-preview="line"
              className="pointer-events-none absolute h-0"
              style={{
                top: itemDropPreview.lineTop,
                left: itemDropPreview.lineLeft,
                width: itemDropPreview.lineWidth,
                borderTop: '2px solid var(--mila-unsorted-drop-color)',
                transform: Math.abs(interfaceScale - 0.9) < 0.01 ? 'translateY(-0.5px)' : undefined
              }}
            />
          )}
          {showToolbarDropPreview && !showToolbarDropPreview.empty && (
            <div
              aria-hidden="true"
              data-unsorted-drop-preview="line"
              className="pointer-events-none absolute h-0"
              style={{
                top: showToolbarDropPreview.lineTop,
                left: showToolbarDropPreview.lineLeft,
                width: showToolbarDropPreview.lineWidth,
                borderTop: '2px solid var(--mila-unsorted-drop-color)',
                transform: Math.abs(interfaceScale - 0.9) < 0.01 ? 'translateY(-0.5px)' : undefined
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
