import { cardsByType, getCardSurface } from '../../shared/cards';
import type { ToolbarDropHover } from '../tools/useToolbarDragEdgeScroll';
import { preloadNoteRichEditor } from '../features/notes/loadNoteRichEditor';
import { trackCardPress } from '../features/notes/useSelectedNoteClick';
import { canvasTouchTaps } from '../features/canvas/canvasTouchGestures';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getItemDisplayText } from '../../shared/domain/itemText';
import { itemPresentationKey } from '../features/items/itemPresentationKeys';
import ItemRenderBoundary from './ItemRenderBoundary';
import { getItemDimensions } from '../../shared/domain/itemGeometry';
import { isSupportedUnsortedToolbarDrop, resolveToolbarType, toolbarAcceptsCommentDrop, toolRegistry } from '../tools/registry';
import { canBeColumnCard } from '../../shared/domain/itemTypes';
import { getColumnDropSlot } from '../features/canvas/interactions/geometry';
import { getPresentationFocusSourceId, getPresentationHiddenItemIds } from '../features/presentation/presentationVisibility';
import { TRASH_DRAG_TYPE } from '../features/trash/trashDragGesture';
import { uiPx } from '../lib/uiScale';
import { getBoardReferenceDropTarget } from '../features/boards/boardReferenceDropTarget';
import { getUnsortedColumnIdAt, getUnsortedDropPosition } from '../features/unsorted/dropPosition';
import { useRevealUnsortedItem } from '../features/unsorted/useRevealUnsortedItem';
import { COLOR_SWATCH_DRAG_MIME } from '../../shared/domain/clipboardTypes';
import { isBoardReferenceType } from '../tools/cardCapabilities';
import type { ToolItem } from '../tools/cardConfiguration';
import { getDraggedColumnCard } from '../tools/toolContext';
import { getSelectionTargets } from '../features/boards/nestedSelection';

const VIRTUAL_LIST_MIN_ITEMS = 40;
const DEFAULT_LIST_CONTENT_WIDTH = 338;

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

function getFittedUnsortedDimensions(item: ToolItem, availableWidth: number) {
  const dimensions = getItemDimensions(item);
  return { ...dimensions, width: Math.min(dimensions.width, availableWidth) };
}

function renderUnsortedServiceItem(type: string, { item, isSelected, readOnly, editingItemId, onSetEditingItem, onUpdateItemData, onDeleteItem, attachments, attachmentBasePath, getFileDownloadUrl, showDownloadLinks = true, publicFileDetailNavigation = false, onShowContextMenu, onOpenFilePreview, itemPresentationScope, taskAssignmentCopySource, deleteCompletedTasks = true, commentActions, interfaceScale, use24HourTime = false, tableLocale, currencyDefault = 'USD', titleTodoLists = true, beginContentInteraction, endContentInteraction, presentationFocusEnabled, presentationHideComments, onFocusPresentationItem, availableWidth }: any, unsortedResizeContext: any) {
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
      availableWidth,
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
      availableWidth,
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
      availableWidth,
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
      getItemDimensions: candidate => getFittedUnsortedDimensions(candidate, availableWidth),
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

function renderUnsortedColumn({ item, isSelected, allowSelectedNoteClick, childCounts, openBoard, onBoardReferenceGesture, theme, readOnly, editingItemId, onSetEditingItem, onUpdateItemData, searchContext, attachments, attachmentBasePath, getFileDownloadUrl, onShowCardContextMenu, onOpenFilePreview, itemPresentationScope, taskAssignmentCopySource, onCardDragStart, columnDisplay, draggedColumnCard, draggedTodoTask, nestedSelection, setNestedSelection, drawingMode, deleteCompletedTasks = true, doubleClickNotes = true, isSpacePressed, setDrawingMode, boardRef, transform, commentActions, use24HourTime = false, tableLocale, currencyDefault = 'USD', titleTodoLists = true, beginContentInteraction, endContentInteraction, presentationActive, presentationFocusEnabled, presentationHideComments, onFocusPresentationItem, toolbarDropTargetItemId = null, columnDropCard, columnDropIndex = null, availableWidth }: any, unsortedResizeContext: any) {
  const editingCardId = editingItemId && (Array.isArray(item.data?.cards) ? item.data.cards : []).some((card: any) => card.id === editingItemId)
    ? editingItemId
    : null;
  const displayDimensions = (candidate: ToolItem) => candidate.id === item.id
    ? getFittedUnsortedDimensions(candidate, availableWidth)
    : getItemDimensions(candidate);
  return toolRegistry.column.render(item, {
    isSelected,
    allowSelectedNoteClick,
    isEditing: editingItemId === item.id,
    editingCardId,
    setEditingItem: readOnly ? undefined : onSetEditingItem,
    isDropTarget: typeof columnDropIndex === 'number',
    columnDropCard,
    columnDropIndex,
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
  const { item, isSelected, childCounts, openBoard, onBoardReferenceGesture, theme, readOnly, editingItemId, onSetEditingItem, onUpdateItemData, onDeleteItem, onShowContextMenu, onOpenFilePreview, itemPresentationScope, commentActions, resizeContext, interfaceScale, presentationActive, presentationHideComments, onFocusPresentationItem, toolbarDropTargetItemId = null, availableWidth } = props;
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
      allowSelectedNoteClick: props.allowSelectedNoteClick,
      drawingMode: props.drawingMode,
      presentationActive,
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
      availableWidth,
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

const isUnsortedControlOrCard = (target: Element | null) =>
  Boolean(target?.closest('[data-unsorted-item-id], button, input, textarea, select, a, [role="button"], [role="menu"], [role="dialog"], [contenteditable="true"], [contenteditable="plaintext-only"], [data-note-toolbar], [data-column-card-id]'));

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
  dragSlots,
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
  onColumnToolDrop,
  onColumnToolHover,
  columnDropCard,
  dropTargetColumnId,
  dropTargetColumnIndex,
  onBoardToolbarDrop,
  onBoardToolbarDragHover,
  onClearBoardToolbarDragHover,
  onCommentToolbarDragHover,
  onCommentToolbarDrop,
  onClearCommentToolbarDragHover,
  toolbarEdgeScroll,
  activeToolbarDragType = null,
  activeToolbarDropType = null,
  activeToolbarDragToken = null,
  toolbarDropTargetItemId = null,
  onShowContextMenu,
  onShowBlankContextMenu,
  revealTarget,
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
  const scale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const itemWidth = unsortedListContentWidth > 0 ? unsortedListContentWidth / scale : DEFAULT_LIST_CONTENT_WIDTH;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeButtonUsedRef = useRef(false);
  const unsortedListRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!isOpen || !panel || !canSelectItems || drawingMode || presentationActive) return;
    let pending: { pointerId: number; tracking: AbortController; actions: (() => void)[] } | null = null;
    canvasTouchTaps.set(panel, (event, onTap) => {
      if (!(event.target instanceof Element) || !panel.contains(event.target)) return false;
      if ('isPrimary' in event && event.isPrimary === false) {
        pending?.tracking.abort();
        pending = null;
        return true;
      }
      // Row focus and selection can both register against the same contact.
      if (pending?.pointerId === event.pointerId && !pending.tracking.signal.aborted) {
        pending.actions.push(onTap);
        return true;
      }
      pending?.tracking.abort();
      const target = event.target.closest<HTMLElement>('[data-column-card-id], [data-unsorted-item-id]') ?? panel;
      const actions = [onTap];
      const { pointerId, pointerType, clientX, clientY } = event;
      const timeStamp = 'timeStamp' in event && typeof event.timeStamp === 'number' ? event.timeStamp : performance.now();
      const tracking = trackCardPress({ pointerId, pointerType, clientX, clientY, timeStamp }, target, () => {
        pending = null;
        if (target.isConnected) actions.forEach(action => action());
      });
      pending = { pointerId: event.pointerId, tracking, actions };
      return true;
    });
    return () => {
      pending?.tracking.abort();
      canvasTouchTaps.delete(panel);
    };
  }, [canSelectItems, drawingMode, isOpen, itemPresentationScope, presentationActive]);

  const afterTouchTap = (event: React.PointerEvent<HTMLElement>, action: (target: HTMLElement) => void) => {
    if (!event.isPrimary || event.defaultPrevented || event.button !== 0 || !panelRef.current) return;
    const target = event.currentTarget;
    canvasTouchTaps.get(panelRef.current)?.(event.nativeEvent, () => action(target));
  };
  useLayoutEffect(() => {
    if (isOpen || !closeButtonUsedRef.current) return;
    closeButtonUsedRef.current = false;
    if (document.activeElement === document.body) triggerRef.current?.focus({ preventScroll: true });
  }, [isOpen]);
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
  const visibleItems = useMemo(() => {
    const rows = [...items];
    for (const { item, index } of dragSlots ?? []) {
      if (!rows.some(row => row.id === item.id)) rows.splice(index, 0, item);
    }
    return rows.filter((item: any) => isUnsortedListItem(item)
      && !hiddenItemIds.has(item.id) && item.id !== focusSourceId);
  }, [dragSlots, focusSourceId, hiddenItemIds, items]);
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

  useRevealUnsortedItem(unsortedListRef, isOpen ? revealTarget : null, visibleItems.length);

  const showToolbarDropPreview: any = isOpen && hasSupportedToolbarDrag
    ? getActiveToolbarDropPreview(toolbarDropPreview, activeToolbarDragToken, toolbarDropTargetItemId)
    : null;

  const getToolbarColumnTarget = (event: Pick<ToolbarDropHover, 'currentTarget' | 'clientX' | 'clientY'> & { timeStamp?: number }, type: string | null) => {
    if (!isOpen || !onColumnToolDrop || !type || !canBeColumnCard({ type })) return null;
    const root = event.currentTarget;
    const id = getUnsortedColumnIdAt(root, event.clientX, event.clientY);
    if (!id || !items.some((item: any) => item.id === id && item.type === 'column' && !item.data?.locked)) return null;
    return { id, slot: getColumnDropSlot(root, id, event.clientY), createdAt: event.timeStamp !== undefined ? performance.timeOrigin + event.timeStamp : Date.now() };
  };

  const handleDrop = (event: any) => {
    const types = Array.from(event.dataTransfer.types || []);
    setToolbarDropPreview(null);
    setTriggerToken(null);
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
    onColumnToolHover?.(null);
    if (!readOnly && toolbarAcceptsCommentDrop(type) && onCommentToolbarDrop?.(event, activeToolbarDragToken)) return;
    onClearCommentToolbarDragHover?.();
    const creationData = type === 'color' ? readColorSwatchDragData(event.dataTransfer) : null;
    const columnTarget = !readOnly && isSupportedUnsortedToolbarDrop(type)
      ? getToolbarColumnTarget(event, resolveToolbarType(type)) : null;
    const targetReference = getBoardReferenceDropTarget(items, event.target, event.clientY);
    const beforeId = getUnsortedDropPosition(event.currentTarget, event.clientY)?.beforeId || null;
    if (targetReference) {
      if (!readOnly) onBoardToolbarDrop?.(targetReference.itemId, type, beforeId, targetReference.containerId, creationData, columnTarget);
      return;
    }
    if (!readOnly && isSupportedUnsortedToolbarDrop(type)) {
      if (columnTarget) onColumnToolDrop?.(type, columnTarget, creationData);
      else onToolDrop?.(type, beforeId, creationData);
    }
  };
  const updateToolbarHover = (event: ToolbarDropHover) => {
    const targetReference = getBoardReferenceDropTarget(items, event.target, event.clientY);
    const rawBoardType = activeToolbarDragType;
    if (rawBoardType === 'comment' && onCommentToolbarDragHover?.(event, activeToolbarDragToken)) {
      onColumnToolHover?.(null);
      onClearBoardToolbarDragHover?.();
      clearToolbarDropPreview();
      return;
    }
    if (rawBoardType !== 'comment') onClearCommentToolbarDragHover?.();
    const columnTarget = getToolbarColumnTarget(event, activeToolbarDropType);
    if (!targetReference || !columnTarget || dropTargetColumnId !== columnTarget.id) {
      onColumnToolHover?.(targetReference ? null : columnTarget?.id ?? null, columnTarget?.slot.index ?? null);
    }
    if (targetReference) onBoardToolbarDragHover?.(targetReference.itemId, rawBoardType, activeToolbarDragToken, targetReference.containerId,
      columnTarget && targetReference.containerId === columnTarget.id ? columnTarget.slot.index : null);
    else onClearBoardToolbarDragHover?.();
    if (columnTarget) {
      clearToolbarDropPreview();
      return;
    }
    if (isOpen) {
      const nextPreview: any = getUnsortedDropPosition(event.currentTarget, event.clientY);
      if (!nextPreview) return;
      nextPreview.token = activeToolbarDragToken;
      nextPreview.targetItemId = targetReference?.itemId || null;
      setToolbarDropPreview((current: any) => current?.token === nextPreview.token
        && current?.index === nextPreview.index
        && current?.lineTop === nextPreview.lineTop
        && current?.lineLeft === nextPreview.lineLeft
        && current?.lineWidth === nextPreview.lineWidth
        && current?.empty === nextPreview.empty
        && current?.targetItemId === nextPreview.targetItemId
        ? current
        : nextPreview);
    }
  };

  const toolbarHoverRef = useRef(updateToolbarHover);
  useLayoutEffect(() => {
    toolbarHoverRef.current = updateToolbarHover;
  });

  const [triggerToken, setTriggerToken] = useState(null);
  const toolPoint = useRef<{ clientX: number; clientY: number } | null>(null);
  const hoverTrigger = !isOpen && (isDraggingOver || (hasSupportedToolbarDrag && triggerToken != null && triggerToken === activeToolbarDragToken));
  const openRef = useRef(onOpen);
  useLayoutEffect(() => { openRef.current = onOpen; });
  useEffect(() => {
    if (!hoverTrigger) return;
    const timer = window.setTimeout(() => openRef.current(), 1000);
    return () => window.clearTimeout(timer);
  }, [hoverTrigger, activeToolbarDragToken]);
  useLayoutEffect(() => {
    const point = toolPoint.current;
    const panel = panelRef.current;
    if (!isOpen || !panel || !point || !triggerToken || triggerToken !== activeToolbarDragToken) return;
    const target = document.elementFromPoint(point.clientX, point.clientY);
    if (target && panel.contains(target)) toolbarHoverRef.current({ ...point, currentTarget: panel, target });
  }, [activeToolbarDragToken, isOpen, triggerToken]);

  const handleDragOver = (event: any) => {
    const types = Array.from(event.dataTransfer.types || []);
    if (!readOnly && (types.includes(TRASH_DRAG_TYPE) || types.includes('Files'))) {
      toolbarEdgeScroll?.stop(event.currentTarget);
      onClearCommentToolbarDragHover?.();
      onClearBoardToolbarDragHover?.();
      event.preventDefault();
      event.dataTransfer.dropEffect = types.includes(TRASH_DRAG_TYPE) ? 'move' : 'copy';
    } else if (hasSupportedToolbarDrag && types.includes('application/board-item')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (!isOpen) {
        setTriggerToken(activeToolbarDragToken);
        toolPoint.current = { clientX: event.clientX, clientY: event.clientY };
      }
      if (isOpen) toolbarEdgeScroll?.update(event.currentTarget, event, (hover: ToolbarDropHover) => toolbarHoverRef.current(hover));
      updateToolbarHover(event);
    } else {
      toolbarEdgeScroll?.stop(event.currentTarget);
      onClearCommentToolbarDragHover?.();
      onClearBoardToolbarDragHover?.();
      setToolbarDropPreview(null);
    }
  };
  const handleDragLeave = (event: any) => {
    const nextTarget = event.relatedTarget;
    if (!isOpen && (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget))) setTriggerToken(null);
    if (nextTarget instanceof Node) {
      if (event.currentTarget.contains(nextTarget)) return;
      toolbarEdgeScroll?.stop(event.currentTarget);
      if (activeToolbarDragType) onColumnToolHover?.(null);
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
    toolbarEdgeScroll?.stop(event.currentTarget);
    if (activeToolbarDragType) onColumnToolHover?.(null);
    onClearCommentToolbarDragHover?.();
    clearToolbarDropPreview();
    onClearBoardToolbarDragHover?.();
  };

  const presenceBadge = onlineCount > 0 && (
    <span className="max-w-full truncate rounded-full bg-surface px-2 py-1 text-ui-xs text-ink shadow" title={`${onlineCount} people viewing this board`}>
      {onlineCount} online
    </span>
  );

  if (!isOpen) {
    return (
      <div className="mila-unsorted-trigger-position absolute z-bar flex items-center gap-2">
        {presenceBadge}
        <button
          ref={triggerRef}
          type="button"
          id="unsorted-dropzone"
          data-note-toolbar
          className={`mila-unsorted-trigger rounded-ui-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-current ${hoverTrigger ? 'mila-drop-outline' : ''}`}
          onClick={onOpen}
          onDragEnter={handleDragOver}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <span className="font-bold">{count}</span>{'\u00a0'}Unsorted
        </button>
      </div>
    );
  }

  const renderDropIndicators = () => (
    <>
      {!toolbarDropTargetItemId && itemDropPreview && !itemDropPreview.empty && (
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
    <div data-unsorted-list className="mila-unsorted-empty relative flex flex-1 items-center justify-center">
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
      <p className="relative select-none">A place to put things while you decide<br />where they should go</p>
    </div>
  );

  const selectedIdSet = new Set<any>(selectedItemIds);
  const nestedTargets = getSelectionTargets(nestedSelection);
  const mixedTopIds = new Set(nestedTargets.filter(target => target.columnId === null).map(target => target.cardId));
  const selectedColumnIds = new Set(nestedTargets.map(target => target.columnId));

  return (
    <div
      ref={panelRef}
      id="unsorted-dropzone"
      data-reserve-canvas-space={reserveCanvasSpace || undefined}
      tabIndex={-1}
      inert={presentationFocusItem ? true : undefined}
      onContextMenu={event => {
        if (event.defaultPrevented || !onShowBlankContextMenu) return;
        const target = event.target instanceof Element ? event.target : null;
        if (!event.currentTarget.contains(target) || isUnsortedControlOrCard(target)) return;
        onShowBlankContextMenu(event);
      }}
      onPointerDownCapture={event => {
        const target = event.target instanceof Element ? event.target : null;
        if ((event.button === 2 && onShowBlankContextMenu) || isUnsortedControlOrCard(target)) return;
        const clearSelection = (panel: HTMLElement) => {
          if (onClearUnsortedSelection?.() !== false) panel.focus({ preventScroll: true });
        };
        if (event.pointerType === 'touch') afterTouchTap(event, clearSelection);
        else clearSelection(event.currentTarget);
      }}
      onDragEnter={handleDragOver}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="mila-unsorted-panel absolute inset-y-0 right-0 z-bar flex max-w-full flex-col"
    >
      {/* Header */}
      <div className="mila-unsorted-header grid shrink-0 items-center">
        <div className="mila-unsorted-presence flex min-w-0 justify-start">{presenceBadge}</div>
        <h2 className="mila-unsorted-title select-none">Unsorted</h2>
        <button
          type="button"
          data-note-toolbar
          data-unsorted-close
          className="mila-unsorted-close justify-self-end rounded-ui-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-current"
          onClick={async () => {
            closeButtonUsedRef.current = true;
            if (await onClose() === false) closeButtonUsedRef.current = false;
          }}
        >
          Close
        </button>
      </div>

      {/* Item list / empty state */}
      {visibleItems.length === 0 ? renderEmptyList() : (
        <div
          ref={unsortedListRef}
          data-unsorted-list
          className="mila-unsorted-list relative flex min-h-0 flex-1 flex-col overflow-y-auto"
        >
          {visibleItems.map((item: any, index: any) => {
            const definition = cardsByType.get(item.type);
            const surfaceOwnedByTool = definition?.unsortedFrame === 'card';
            const isSelected = selectedIdSet.has(item.id);
            const isMixedSelected = mixedTopIds.has(item.id);
            const columnDrag = getDraggedColumnCard(draggedColumnCard, item.id);
            const canEnterNote = item.type === 'note' && !readOnly && !drawingMode && !presentationActive && editingItemId !== item.id;
            const allowSelectedNoteClick = canSelectItems && !readOnly && !drawingMode && !presentationActive
              && !editingItemId && selectedIdSet.size <= 1
              && (item.type === 'note' ? isSelected && !nestedSelection : item.type === 'column' && nestedSelection?.columnId === item.id);
            const trackNoteClick = item.type === 'note' && allowSelectedNoteClick;
            const onRowPointerDown = (event: React.PointerEvent<HTMLElement>) => {
              const target = event.target instanceof Element ? event.target : null;
              const boardReferenceTarget = target?.closest('[data-board-reference-item]');
              const isBoardReference = isBoardReferenceType(item.type);
              const controlTarget = target?.closest('input, textarea, select, button, a, [contenteditable="true"], [contenteditable="plaintext-only"], [data-note-toolbar], [data-column-card-id]');
              if (event.button !== 0 || !canSelectItems || editingItemId === item.id
                  || (boardReferenceTarget && isBoardReference && (event.ctrlKey || event.metaKey))
                  || (controlTarget && !(boardReferenceTarget && isBoardReference && controlTarget === boardReferenceTarget))) return;
              if (event.pointerType === 'touch') {
                afterTouchTap(event, row => {
                  if (onPrepareUnsortedItemPointerDown?.(event.nativeEvent, item) !== false) row.focus({ preventScroll: true });
                });
                onItemPointerDown?.(event, item);
                return;
              }
              if (onPrepareUnsortedItemPointerDown?.(event, item) === false) return;
              onItemPointerDown?.(event, item);
              event.currentTarget.focus({ preventScroll: true });
            };
            return (
            <ScaledUnsortedItem
              key={typeof item?.id === 'string' ? item.id : index}
              scale={scale}
              virtual={virtual}
              initiallyNear={index < 12}
              observeRow={observeRow}
              keepMounted={isSelected || isMixedSelected || editingItemId === item.id || selectedColumnIds.has(item.id)
                || Boolean(columnDrag) || draggedTodoTask?.containerId === item.id
                || revealTarget?.columnId === item.id
                || toolbarDropTargetItemId === item.id}
              item={item}
              attachments={attachments}
              width={itemWidth}
              initialHeight={getItemDimensions(item).height}
              itemProps={{
                'data-card-surface': getCardSurface(item, attachments),
                'data-card-placement': 'unsorted',
                'data-dark-elevation': definition?.unsortedDarkElevation,
                'data-unsorted-item-id': item?.id,
                className: dragSlots?.some((slot: any) => slot.item.id === item.id) ? 'mila-drag-placeholder' : undefined,
                tabIndex: canEnterNote ? 0 : -1,
                'aria-keyshortcuts': canEnterNote ? 'Enter' : undefined,
                onFocus: canEnterNote ? preloadNoteRichEditor : undefined,
                'aria-selected': isSelected || isMixedSelected,
                onKeyDown: (event: any) => {
                  if (!canEnterNote || event.target !== event.currentTarget || event.key !== 'Enter'
                      || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  event.stopPropagation();
                  onSetEditingItem?.(item.id);
                },
                // Let the selected note record the gesture before the pickup handler stops propagation.
                onPointerDownCapture: trackNoteClick ? undefined : onRowPointerDown,
                onPointerDown: trackNoteClick ? onRowPointerDown : undefined,
                onClick: (event: any) => {
                if (!presentationActive) return;
                event.stopPropagation();
                onFocusPresentationItem?.(item, null, event);
                },
                onContextMenu: (event: any) => { if (!presentationActive) onShowContextMenu?.(event, item, isSelected); }
              }}
              innerClassName={`${readOnly ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'} rounded-ui-sm ${surfaceOwnedByTool ? '' : 'shadow-sm'} ${isMixedSelected ? 'mila-card-selected' : ''} ${isSelected && (definition?.unsortedFrame ?? 'panel') === 'panel' ? 'outline outline-2 outline-white shadow-lg' : ''}`}
              innerStyle={surfaceOwnedByTool ? { backgroundColor: 'transparent', borderWidth: 0, borderStyle: 'none', boxShadow: 'none' } : { backgroundColor: 'var(--mila-column-card-bg)', borderColor: 'var(--mila-column-card-border)', borderWidth: 1, borderStyle: 'solid' }}
            >
                <ItemRenderBoundary resetType={item?.type} resetKey={item?.data}>
                <UnsortedItemPreview item={item} allowSelectedNoteClick={allowSelectedNoteClick} availableWidth={itemWidth} isSelected={isSelected} childCounts={childCounts} openBoard={openBoard} onBoardReferenceGesture={onBoardReferenceGesture} theme={theme} readOnly={readOnly} editingItemId={editingItemId} onSetEditingItem={onSetEditingItem} onUpdateItemData={onUpdateItemData} onDeleteItem={onDeleteItem} searchContext={searchContext} attachments={attachments} attachmentBasePath={attachmentBasePath} getFileDownloadUrl={getFileDownloadUrl} showDownloadLinks={showDownloadLinks} publicFileDetailNavigation={publicFileDetailNavigation} onShowContextMenu={onShowContextMenu} onShowCardContextMenu={onShowCardContextMenu} onOpenFilePreview={onOpenFilePreview} itemPresentationScope={itemPresentationScope} taskAssignmentCopySource={taskAssignmentCopySource} onCardDragStart={onCardDragStart} columnDisplay={columnDisplay} draggedTodoTask={draggedTodoTask?.containerId === item.id ? draggedTodoTask : null} draggedColumnCard={columnDrag} nestedSelection={nestedSelection} setNestedSelection={setNestedSelection} drawingMode={drawingMode} deleteCompletedTasks={deleteCompletedTasks} doubleClickNotes={doubleClickNotes} isSpacePressed={isSpacePressed} setDrawingMode={setDrawingMode} boardRef={boardRef} transform={transform} commentActions={commentActions} resizeContext={resizeContext} interfaceScale={interfaceScale} use24HourTime={use24HourTime} tableLocale={tableLocale} currencyDefault={currencyDefault} titleTodoLists={titleTodoLists} beginContentInteraction={beginContentInteraction} endContentInteraction={endContentInteraction} presentationActive={presentationActive} presentationFocusEnabled={presentationFocusEnabled} presentationHideComments={presentationHideComments} onFocusPresentationItem={onFocusPresentationItem} toolbarDropTargetItemId={toolbarDropTargetItemId} columnDropCard={columnDropCard} columnDropIndex={dropTargetColumnId === item.id ? dropTargetColumnIndex : null} />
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
