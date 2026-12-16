import { preloadNoteRichEditor } from '../features/notes/loadNoteRichEditor';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getItemDisplayText } from '../../shared/domain/itemText';
import { itemPresentationKey } from '../features/items/itemPresentationKeys';
import ItemRenderBoundary from './ItemRenderBoundary';
import { getItemDimensions } from '../../shared/domain/itemGeometry';
import { isSupportedUnsortedToolbarDrop, toolRegistry } from '../tools/registry';
import { getPresentationFocusSourceId, getPresentationHiddenItemIds } from '../features/presentation/presentationVisibility';
import { TRASH_DRAG_TYPE } from '../features/trash/trashDragGesture';
import { uiPx } from '../lib/uiScale';
import { getBoardReferenceDropTarget } from '../features/boards/boardReferenceDropTarget';
import { getUnsortedDropPosition } from '../features/unsorted/dropPosition';
import { COLOR_SWATCH_DRAG_MIME } from '../../shared/domain/clipboardTypes';
import { isBoardReferenceType } from '../tools/cardCapabilities';
import { Button, EmptyState } from '@the-open-board-foundation/milaboard-design/react';


const VIRTUAL_LIST_MIN_ITEMS = 40;

function ScaledUnsortedItem({ scale, width, initialHeight, itemProps, innerClassName, innerStyle, children,
  observeRow, virtual, initiallyNear, keepMounted, item, attachments }: any) {
  const contentRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(initiallyNear);
  const [hasFocus, setHasFocus] = useState(false);
  const mounted = !virtual || near || hasFocus || keepMounted;
  const needsLabel = itemProps.tabIndex === 0 || !mounted;
  const label = useMemo(() => needsLabel ? getItemDisplayText(item, { attachments }).trim().slice(0, 100) || item.type : undefined,
    [attachments, item, needsLabel]);

  useEffect(() => {
    const row = rowRef.current;
    if (virtual && row) return observeRow(row, setNear);
    return undefined;
  }, [observeRow, virtual]);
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
  }, [mounted]);

  const factor = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return (
    <div
      {...itemProps}
      ref={rowRef}
      tabIndex={mounted ? itemProps.tabIndex : 0}
      aria-label={label}
      onFocus={() => {
        setHasFocus(true);
        itemProps.onFocus?.();
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHasFocus(false);
      }}
      style={{ ...itemProps.style, width: width * factor, height: contentHeight * factor, flex: 'none', position: 'relative' }}
    >
      {mounted && <div
        ref={contentRef}
        className={`mila-world-content ${innerClassName}`}
        style={{ ...innerStyle, width, position: 'absolute', left: 0, top: 0, transform: `scale(${factor})`, transformOrigin: 'top left' }}
      >
        {children}
      </div>}
    </div>
  );
}

// Each type needs its own Unsorted context and, for some cards, a wrapper.
const NOT_HANDLED = Symbol('not handled');

function renderUnsortedServiceItem(type: string, { item, isSelected, readOnly, editingItemId, onSetEditingItem, onUpdateItemData, onDeleteItem, attachments, attachmentBasePath, getFileDownloadUrl, showDownloadLinks = true, publicFileDetailNavigation = false, onShowContextMenu, onOpenFilePreview, itemPresentationScope, taskAssignmentCopySource, deleteCompletedTasks = true, commentActions, interfaceScale, use24HourTime = false, tableLocale, currencyDefault = 'USD', titleTodoLists = true, beginContentInteraction, endContentInteraction, presentationFocusEnabled, presentationHideComments, onFocusPresentationItem }: any, unsortedResizeContext: any) {
  // Comments need the Unsorted resize and interaction context.
  if (type === 'comment') {
    return toolRegistry.comment.render(item, {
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
    });
  }

  // Tables need a scrolling wrapper and locale settings.
  if (type === 'table') {
    const activeTable = isSelected || editingItemId === item.id;
    return <div data-table-unsorted className={`table-viewport-shell w-full overflow-x-auto ${activeTable ? 'table-viewport-shell-active' : ''}`}>{toolRegistry.table.render(item, {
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
    })}</div>;
  }

  // Files need attachment and preview services.
  if (type === 'file') {
    return toolRegistry.file.render(item, {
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
      itemPresentationKey: itemPresentationKey(itemPresentationScope, item.id),
      itemPresentationScope,
      commentActions,
      presentationHideComments
    });
  }

  // Links use presentation focus in place of their normal open action.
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

  // To-do lists need task settings and assignment services.
  if (type === 'todo') {
    return toolRegistry.todo.render(item, {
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
    });
  }
  return NOT_HANDLED;
}

function renderUnsortedColumn({ item, isSelected, childCounts, openBoard, onBoardReferenceGesture, theme, readOnly, editingItemId, onSetEditingItem, onUpdateItemData, searchContext, attachments, attachmentBasePath, getFileDownloadUrl, onShowCardContextMenu, onOpenFilePreview, itemPresentationScope, taskAssignmentCopySource, onCardDragStart, columnDisplay, draggedColumnCard, draggedTodoTask, nestedSelection, setNestedSelection, drawingMode, deleteCompletedTasks = true, doubleClickNotes = true, isSpacePressed, setDrawingMode, boardRef, transform, commentActions, use24HourTime = false, tableLocale, currencyDefault = 'USD', titleTodoLists = true, beginContentInteraction, endContentInteraction, presentationActive, presentationFocusEnabled, presentationHideComments, onFocusPresentationItem, toolbarDropTargetItemId = null }: any, unsortedResizeContext: any) {
  const editingCardId = editingItemId && (Array.isArray(item.data?.cards) ? item.data.cards : []).some((card: any) => card.id === editingItemId)
    ? editingItemId
    : null;
  const displayDimensions = (candidate: any) => {
    const dimensions = getItemDimensions(candidate);
    return candidate.id === item.id ? { ...dimensions, width: Math.min(dimensions.width, 272) } : dimensions;
  };
  return toolRegistry.column.render(item, {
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
    draggedColumnCard,
    draggedTodoTask,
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
  });
}

function UnsortedItemPreview(props: any) {
  const { item, isSelected, childCounts, openBoard, onBoardReferenceGesture, theme, readOnly, editingItemId, onSetEditingItem, onUpdateItemData, onDeleteItem, onShowContextMenu, onOpenFilePreview, itemPresentationScope, commentActions, resizeContext, interfaceScale, presentationActive, presentationHideComments, onFocusPresentationItem, toolbarDropTargetItemId = null } = props;
  const type = item.type || 'note';
  const displayText = getItemDisplayText(item);
  const unsortedResizeContext = resizeContext ? { ...resizeContext, viewportScale: interfaceScale } : undefined;

  const serviceItem = renderUnsortedServiceItem(type, props, unsortedResizeContext);
  if (serviceItem !== NOT_HANDLED) return serviceItem;

  // Documents use a different context menu in presentation mode.
  if (type === 'document') return toolRegistry.document.render(item, {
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
  });

  // Notes need their Unsorted editing context.
  if (type === 'note') {
    return toolRegistry.note.render(item, {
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
    });
  }

  // Color swatches use the available panel width.
  if (type === 'color') {
    return toolRegistry.color.render(item, {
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
    });
  }

  if (isBoardReferenceType(type)) {
    return toolRegistry[type].renderUnsorted(item, { childCounts, openBoard, onBoardReferenceGesture, readOnly,
      presentationActive, onFocusPresentationItem, isToolbarDropTarget: toolbarDropTargetItemId === item.id });
  }

  // Columns adapt nested card selection and dimensions to the panel.
  if (type === 'column') return renderUnsortedColumn(props, unsortedResizeContext);

  // Drawings use a scaled stroke preview in Unsorted.
  if (type === 'draw') {
    return toolRegistry.draw.renderUnsorted(item, {
      isUnsorted: true, isSelected, isEditing: editingItemId === item.id, readOnly, commentActions,
      setEditing: (editing: boolean) => onSetEditingItem?.(editing ? item.id : null),
      presentationHideComments, updateItemData: onUpdateItemData, theme });
  }

  return <div className="text-sm whitespace-pre-wrap overflow-hidden p-3 select-none max-h-40" style={{ color: 'var(--mila-column-card-text)' }}>{displayText || <span style={{ color: 'var(--mila-card-placeholder)' }}>{type}</span>}</div>;
}

const readColorSwatchDragData = (dataTransfer: any) => {
  try { return JSON.parse(dataTransfer.getData(COLOR_SWATCH_DRAG_MIME) || 'null'); }
  catch { return null; }
};

const getActiveToolbarDropPreview = (preview: any, dragToken: any, dropTargetItemId: any) => {
  if (preview?.token !== dragToken) return null;
  if (dropTargetItemId && preview?.targetItemId && dropTargetItemId === preview.targetItemId) return null;
  return preview;
};

const isUnsortedListItem = (item: any) => item && typeof item === 'object' && item.type !== 'arrow';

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
  onlineCount = 0,
  reserveCanvasSpace = false,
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
  draggedColumnCard,
  draggedTodoTask,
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
  const count = items.filter(isUnsortedListItem).length;
  const [toolbarDropPreview, setToolbarDropPreview] = useState<any>(null);
  const [unsortedListContentWidth, setUnsortedListContentWidth] = useState(0);
  const unsortedListRef = useRef<HTMLDivElement>(null);
  const rowObserverRef = useRef<IntersectionObserver | null>(null);
  const rowVisibilityRef = useRef(new WeakMap<Element, (visible: boolean) => void>());
  const observeRow = useCallback((row: Element, setNear: (visible: boolean) => void) => {
    if (!rowObserverRef.current) {
      rowObserverRef.current = new IntersectionObserver(entries => {
        for (const entry of entries) rowVisibilityRef.current.get(entry.target)?.(entry.isIntersecting);
      }, { root: unsortedListRef.current, rootMargin: '480px 0px' });
    }
    const observer = rowObserverRef.current;
    rowVisibilityRef.current.set(row, setNear);
    observer.observe(row);
    return () => {
      observer.unobserve(row);
      rowVisibilityRef.current.delete(row);
    };
  }, []);
  useEffect(() => {
    if (!isOpen) return undefined;
    return () => {
      rowObserverRef.current?.disconnect();
      rowObserverRef.current = null;
    };
  }, [isOpen]);
  const hasSupportedToolbarDrag = !readOnly && isSupportedUnsortedToolbarDrop(activeToolbarDragType);
  const clearToolbarDropPreview = () => setToolbarDropPreview(null);
  const hiddenItemIds = useMemo(() => getPresentationHiddenItemIds(items, presentationActive, presentationSettings),
    [items, presentationActive, presentationSettings]);
  const focusSourceId = getPresentationFocusSourceId(items, presentationActive, presentationSettings, presentationFocusItem, hiddenItemIds);
  const presentationFocusEnabled = presentationActive && presentationSettings?.focusSelected !== false;
  const presentationHideComments = presentationActive && presentationSettings?.hideComments === true;
  const visibleItems = useMemo(() => items.filter((item: any) => isUnsortedListItem(item)
    && !hiddenItemIds.has(item.id) && item.id !== focusSourceId), [focusSourceId, hiddenItemIds, items]);
  const virtual = visibleItems.length >= VIRTUAL_LIST_MIN_ITEMS && typeof IntersectionObserver === 'function';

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
    ? getActiveToolbarDropPreview(toolbarDropPreview, activeToolbarDragToken, toolbarDropTargetItemId)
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
    if (types.includes('application/board-item')) handleBoardItemDrop(event);
  };
  const handleBoardItemDrop = (event: any) => {
    event.preventDefault();
    event.stopPropagation();
    const type = event.dataTransfer.getData('application/board-item');
    if (!readOnly && type === 'comment' && onCommentToolbarDrop?.(event, activeToolbarDragToken)) return;
    onClearCommentToolbarDragHover?.();
    const creationData = type === 'color' ? readColorSwatchDragData(event.dataTransfer) : null;
    const targetReference = getBoardReferenceDropTarget(items, event.target);
    const beforeId = getUnsortedDropPosition(event.currentTarget, event.clientY)?.beforeId || null;
    if (targetReference) {
      if (!readOnly) onBoardToolbarDrop?.(targetReference.itemId, type, beforeId, targetReference.containerId, creationData);
      return;
    }
    if (!readOnly && isSupportedUnsortedToolbarDrop(type)) {
      onToolDrop?.(type, beforeId, creationData);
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

  const presenceBadge = onlineCount > 0 && (
    <span className="shrink-0 rounded-full bg-surface px-2 py-1 text-ui-xs text-ink shadow" title="People viewing this board">
      {onlineCount} online
    </span>
  );

  if (!isOpen) {
    return (
      <div className="absolute right-5 top-5 z-bar flex items-center gap-2">
        {presenceBadge}
        <Button
          type="button"
          variant="ghost"
          size="small"
          id="unsorted-dropzone"
          className={`h-auto rounded-ui-sm border-0 bg-unsorted-button pb-1.75 pl-2 pr-2.75 pt-1.25 text-ui-sm font-normal leading-[1.25] text-unsorted-button-text ${isDraggingOver ? 'scale-105 ring-2 ring-white' : ''}`}
          onClick={onOpen}
          onDragEnter={handleDragOver}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <span className="font-bold">{count}</span>{'\u00a0'}Unsorted
        </Button>
      </div>
    );
  }

  const renderDropIndicators = () => (
    <>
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
    </>
  );

  const renderEmptyList = () => (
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
      <EmptyState title="A place to put things while you decide where they should go" className="relative text-center select-none" />
    </div>
  );

  const selectedIdSet = new Set<any>(selectedItemIds);

  return (
    <div
      id="unsorted-dropzone"
      data-reserve-canvas-space={reserveCanvasSpace || undefined}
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
      className={`absolute inset-y-0 right-0 z-bar flex max-w-full flex-col shadow-xl mila-unsorted-panel ${isDraggingOver ? 'ring-2 ring-inset ring-white' : ''}`}
      style={{
        width: `calc(380px * ${Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1})`,
        backgroundColor: 'var(--mila-board-unsorted-bg)',
        boxShadow: 'inset 1px 0 0 var(--mila-board-unsorted-border), -8px 0 24px color-mix(in srgb, var(--mila-black) 15%, transparent)'
      }}
    >
      {/* Header */}
      <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-3" style={{ height: uiPx(50), boxShadow: '0 1px 0 var(--mila-board-unsorted-border)' }}>
        <div className="flex min-w-0 justify-start">{presenceBadge}</div>
        <span className="font-semibold select-none" style={{ fontSize: uiPx(14), color: 'var(--mila-text-primary)' }}>Unsorted</span>
        <Button
          type="button"
          variant="ghost"
          size="small"
          className="justify-self-end hover:opacity-100 opacity-70"
          style={{ fontSize: uiPx(12), color: 'var(--mila-board-unsorted-text)' }}
          onClick={onClose}
        >
          Close
        </Button>
      </div>

      {/* Item list / empty state */}
      {visibleItems.length === 0 ? renderEmptyList() : (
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
            const canEnterNote = item.type === 'note' && !readOnly && !drawingMode && !presentationActive && editingItemId !== item.id;
            return (
            <ScaledUnsortedItem
              key={typeof item?.id === 'string' ? item.id : index}
              scale={interfaceScale}
              virtual={virtual}
              initiallyNear={index < 12}
              observeRow={observeRow}
              keepMounted={isSelected || editingItemId === item.id || nestedSelection?.columnId === item.id
                || draggedColumnCard?.columnId === item.id || draggedTodoTask?.containerId === item.id
                || toolbarDropTargetItemId === item.id}
              item={item}
              attachments={attachments}
              width={unsortedListContentWidth > 0
                ? unsortedListContentWidth / (Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1)
                : 276}
              initialHeight={getItemDimensions(item).height}
              itemProps={{
                'data-unsorted-item-id': item?.id,
                tabIndex: canEnterNote ? 0 : -1,
                'aria-keyshortcuts': canEnterNote ? 'Enter' : undefined,
                onFocus: canEnterNote ? preloadNoteRichEditor : undefined,
                'aria-selected': isSelected,
                onKeyDown: (event: any) => {
                  if (!canEnterNote || event.target !== event.currentTarget || event.key !== 'Enter'
                      || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  event.stopPropagation();
                  onSetEditingItem?.(item.id);
                },
                onPointerDownCapture: (event: any) => {
                const target = event.target instanceof Element ? event.target : null;
                const boardReferenceTarget = target?.closest('[data-board-reference-item]');
                const isBoardReference = isBoardReferenceType(item.type);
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
                onContextMenu: (event: any) => { if (!presentationActive) onShowContextMenu?.(event, item, isSelected); }
              }}
              innerClassName={`${readOnly ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'} rounded-ui-sm ${surfaceOwnedByTool ? '' : 'shadow-sm'} ${isSelected && !['note', 'todo', 'file', 'column', 'table', 'color'].includes(item?.type) ? 'outline outline-2 outline-white shadow-lg' : ''}`}
              innerStyle={surfaceOwnedByTool ? { backgroundColor: 'transparent', borderWidth: 0, borderStyle: 'none', boxShadow: 'none' } : { backgroundColor: 'var(--mila-column-card-bg)', borderColor: 'var(--mila-column-card-border)', borderWidth: 1, borderStyle: 'solid' }}
            >
                <ItemRenderBoundary resetType={item?.type} resetKey={item?.data}>
                <UnsortedItemPreview item={item} isSelected={isSelected} childCounts={childCounts} openBoard={openBoard} onBoardReferenceGesture={onBoardReferenceGesture} theme={theme} readOnly={readOnly} editingItemId={editingItemId} onSetEditingItem={onSetEditingItem} onUpdateItemData={onUpdateItemData} onDeleteItem={onDeleteItem} searchContext={searchContext} attachments={attachments} attachmentBasePath={attachmentBasePath} getFileDownloadUrl={getFileDownloadUrl} showDownloadLinks={showDownloadLinks} publicFileDetailNavigation={publicFileDetailNavigation} onShowContextMenu={onShowContextMenu} onShowCardContextMenu={onShowCardContextMenu} onOpenFilePreview={onOpenFilePreview} itemPresentationScope={itemPresentationScope} taskAssignmentCopySource={taskAssignmentCopySource} onCardDragStart={onCardDragStart} columnDisplay={columnDisplay} draggedTodoTask={draggedTodoTask?.containerId === item.id ? draggedTodoTask : null} draggedColumnCard={draggedColumnCard?.columnId === item.id ? draggedColumnCard : null} nestedSelection={nestedSelection} setNestedSelection={setNestedSelection} drawingMode={drawingMode} deleteCompletedTasks={deleteCompletedTasks} doubleClickNotes={doubleClickNotes} isSpacePressed={isSpacePressed} setDrawingMode={setDrawingMode} boardRef={boardRef} transform={transform} commentActions={commentActions} resizeContext={resizeContext} interfaceScale={interfaceScale} use24HourTime={use24HourTime} tableLocale={tableLocale} currencyDefault={currencyDefault} titleTodoLists={titleTodoLists} beginContentInteraction={beginContentInteraction} endContentInteraction={endContentInteraction} presentationActive={presentationActive} presentationFocusEnabled={presentationFocusEnabled} presentationHideComments={presentationHideComments} onFocusPresentationItem={onFocusPresentationItem} toolbarDropTargetItemId={toolbarDropTargetItemId} />
              </ItemRenderBoundary>
            </ScaledUnsortedItem>
            );
          })}
          {renderDropIndicators()}
        </div>
      )}
    </div>
  );
}
