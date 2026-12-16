import { preloadNoteRichEditor } from '../features/notes/loadNoteRichEditor';
import React from 'react';
import { useLayoutEffect, useRef } from 'react';
import { toolRegistry } from '../tools/registry';
import ItemRenderBoundary from './ItemRenderBoundary';
import { itemPresentationKey } from '../features/items/itemPresentationKeys';
import { isMeasuredItemType } from '../features/canvas/useMeasuredItemGeometry';
import { isBoardReferenceType } from '../tools/cardCapabilities';
import { isLineType } from '../tools/cardCapabilities';
import { getColorSwatchHex } from '../../shared/domain/colorSwatch';
import { getItemAccentColor, getNoteBackgroundColor, getNoteForegroundColor } from '../../shared/domain/itemColor';
import { getItemDimensions as getSavedItemDimensions } from '../../shared/domain/itemGeometry';
import { getNoteText } from '../../shared/domain/noteContent';
import { getTodoTaskText } from '../../shared/domain/todoContent';

const isReferenceControlTarget = (target: any) => target instanceof Element
  && Boolean(target.closest('input, textarea, select, a, [contenteditable="true"], [contenteditable="plaintext-only"], [data-note-toolbar], button'));
const DRAG_SHADOW_CARD_TYPES = new Set<any>(['note', 'todo', 'comment', 'link', 'file', 'table', 'column']);

function ItemToolRender({ tool, item, renderProps }: any) {
  return tool.render(item, renderProps);
}

function getOverviewAppearance(item: any, dimensions: { width: number; height: number }) {
  const data = item.data || {};
  const swatch = item.type === 'color' ? getColorSwatchHex(data.color) : null;
  const background = swatch || getNoteBackgroundColor(data.backgroundColor);
  const accent = getItemAccentColor(data.color);
  const text = item.type === 'note' ? getNoteText(data)
    : item.type === 'todo' ? [data.showTitle !== false && data.title, ...(Array.isArray(data.tasks) ? data.tasks.slice(0, 3).map(getTodoTaskText) : [])]
      .filter(Boolean).join('\n') : swatch;
  const preview = text?.trim().slice(0, 160);
  return {
    preview,
    label: preview || (item.type === 'todo' ? 'To-do list' : item.type === 'color' ? 'Color swatch' : 'Note'),
    style: {
      ...dimensions,
      backgroundColor: background || 'var(--mila-card-bg)',
      color: getNoteForegroundColor(background) || 'var(--mila-card-text)',
      borderColor: 'var(--mila-card-border)',
      borderLeft: accent ? `4px solid ${accent}` : undefined
    }
  };
}

// One positioned item on the board. Memoized so that drag/selection frames only
// re-render the items whose props actually changed. All callbacks passed in
// must be identity-stable, and `itemById` must be a stable empty map for
// everything except arrows (the only tool that reads it).
const BoardItem = React.memo(

  function BoardItem({
    item,
    measurementItem = item,
    liveDrawingTargetCardKeys = new Set<any>(),
    itemPresentationScope,
    use24HourTime = false,
    tableLocale,
    currencyDefault = 'USD',
    titleTodoLists = true,
    deleteCompletedTasks = true,
    doubleClickNotes = true,
    dragEffects3d = true,
    draggedItemCount = 0,
    dragMotionMode = 'none',
    isSelected,
    isEditing,
    measurementOnly = false,
    overview = false,
    onSelectOverviewItem,
    columnDropIndex = null,
    draggedColumnCard,
    draggedTodoTask,
    isDropTarget,
    dropTargetBoardItemId = null,
    isBeingDragged,
    isOverValidDropTarget,
    isOverBoardDropTarget = false,
    isDrawingActive,
    nestedSelection,
    columnDisplay,
    drawingItemId,
    drawingMode: activeDrawingMode,
    theme,
    childCount,
    childCounts,
    boardRef,
    transform,
    interfaceScale = 1,
    resizeContext,
    beginContentInteraction,
    endContentInteraction,
    geometryVersion = 0,
    reportItemSize,
    getItemDimensions,
    itemById,
    onItemPointerDown,
    onDeleteItem,
    onShowContextMenu,
    onShowCardContextMenu,
    setNestedSelection,
    setEditingItem,
    editingCardId,
    setDrawingMode,
    updateItemData,
    openBoard,
    onBoardReferenceGesture,
    onResizeStart,
    onLinkStart,
    onCardDragStart,
    onArrowCurveStart,
    onArrowAnchorStart,
    onArrowMoveStart,
    readOnly = false,
    attachments = {},
    commentActions,
    ownerPreviewReply = null,
    ownerPreviewEdit = null,
    ownerPreviewReaction = null,
    taskAssignmentCopySource = null,
    attachmentBasePath = '',
    getFileDownloadUrl = undefined,
    showDownloadLinks = true,
    publicFileDetailNavigation = false,
    onOpenFilePreview,
    isPreview = false,
    isTrashPreview = false,
    previewAvailableWidth,
    presentationActive = false,
    presentationFocusEnabled = false,
    presentationHideComments = false,
    onFocusPresentationItem,
    presentationContainerId = null,
    isPresentationFocus = false,
    focusNestedCardId = null,
    presentationUnsorted = false
  }: Record<string, any>) {
    const isMeasuredType = !overview && !isPreview && !isPresentationFocus && isMeasuredItemType(item.type);
    const getDragVisualClass = () => {
      if (!isBeingDragged) return '';
      const isThreeDimensionalDrag = dragEffects3d && draggedItemCount === 1 && dragMotionMode === '3d';
      return isThreeDimensionalDrag ? 'mila-drag-visual mila-drag-visual-3d' : 'mila-drag-visual ';
    };
    const dragShadowClass = isBeingDragged && DRAG_SHADOW_CARD_TYPES.has(item.type)
      ? 'mila-drag-preview-shadow'
      : '';
    const contentRef = useRef(null);
    const measuredItemRef = useRef<any>(null);
    const measuredSizeRef = useRef<any>(null);
    useLayoutEffect(() => {
      if (!isMeasuredType) return;
      measuredItemRef.current = {
        id: measurementItem.id,
        type: measurementItem.type,
        data: measurementItem.data,
        x: measurementItem.x,
        y: measurementItem.y,
        section: measurementItem.section ?? 'canvas'
      };
    }, [isMeasuredType, item.id, item.type, measurementItem.data, measurementItem.id, measurementItem.section, measurementItem.type, measurementItem.x, measurementItem.y, item.x, item.y, item.section]);

    useLayoutEffect(() => {
      if (!isMeasuredType) return undefined;
      const content: any = contentRef.current;
      if (!content || !reportItemSize) return undefined;
      let active = true;

      const report = (entry?: any) => {
        if (!active) return;
        const box = entry?.borderBoxSize;
        const borderBox = Array.isArray(box) ? box[0] : box;
        const size = {
          width: borderBox?.inlineSize || content.offsetWidth,
          height: borderBox?.blockSize || content.offsetHeight
        };
        measuredSizeRef.current = { itemId: item.id, type: item.type, size };
        reportItemSize(measuredItemRef.current, size);
      };

      report();
      if (typeof ResizeObserver === 'undefined') return () => { active = false; };
      const observer = new ResizeObserver(([entry]) => report(entry));
      observer.observe(content, { box: 'border-box' });
      return () => {
        active = false;
        observer.disconnect();
      };
    }, [isMeasuredType, item.data, item.id, item.type, reportItemSize]);

    useLayoutEffect(() => {
      const measured: any = measuredSizeRef.current;
      if (!isMeasuredType || !measured || measured.itemId !== item.id || measured.type !== item.type) return;
      reportItemSize?.(measuredItemRef.current, measured.size);
    }, [isMeasuredType, item.id, item.type, item.x, item.y, item.section, reportItemSize]);

    const tool = toolRegistry[item.type];
    if (!tool) return null;
    const previewNoop = isPreview ? () => { } : undefined;

    // Minimal stand-in for the drawing state; tools only read truthiness + itemId
    const drawingMode = activeDrawingMode || (isDrawingActive ? { itemId: drawingItemId } : null);
    // The focused copy is read-only only when the workspace says so. The
    // background copy is unmounted while focus is open, so this copy can own
    // the live editor and its single presentation-registry entry.
    const locked = readOnly || isPreview;
    const setEditing = (state: any) => {
      if (!locked) setEditingItem(state ? item.id : null);
    };
    const getEditingProps = () => ({
      beginContentInteraction: isPreview ? undefined : beginContentInteraction,
      endContentInteraction: isPreview ? undefined : endContentInteraction,
      onShowCardContextMenu: isPreview || presentationActive || isPresentationFocus ? undefined : onShowCardContextMenu,
      onDelete: !locked && onDeleteItem ? () => onDeleteItem(item.id) : undefined,
      onBoardReferenceGesture: isPreview ? undefined : onBoardReferenceGesture,
      setEditing,
      editingCardId,
      setEditingItem: locked ? undefined : setEditingItem,
      setDrawingMode: locked ? previewNoop || (() => { }) : setDrawingMode,
      openBoard: isPreview ? previewNoop : openBoard,
      updateItemData: locked ? previewNoop || (() => { }) : updateItemData,
    });
    const getGestureProps = () => ({
      onResizeStart: locked ? undefined : onResizeStart,
      onLinkStart: locked ? undefined : onLinkStart,
      onCardDragStart: locked ? undefined : onCardDragStart,
      onArrowCurveStart: locked ? undefined : onArrowCurveStart,
      onArrowAnchorStart: locked ? undefined : onArrowAnchorStart,
      onArrowMoveStart: locked ? undefined : onArrowMoveStart,
    });
    const getFilePreviewProps = () => ({
      onOpenFilePreview: isPreview || isPresentationFocus ? undefined : presentationFocusEnabled
        ? (_item: any, event: any) => { event?.stopPropagation?.(); onFocusPresentationItem?.(item, presentationContainerId, event); }
        : onOpenFilePreview
    });
    const renderTool = () => (
      <ItemRenderBoundary resetType={item.type} resetKey={item.data}>
        <ItemToolRender tool={tool} item={item} renderProps={{
          isSelected: isPreview ? false : isSelected,
          isEditing: isPreview ? false : isEditing,
          columnDropIndex,
          draggedColumnCard,
          draggedTodoTask,
          isDropTarget,
          dropTargetBoardItemId,
          isBeingDragged,
          isOverValidDropTarget,
          drawingMode,
          liveDrawingTargetCardKeys,
          theme,
          itemById,
          getItemDimensions,
          toolRegistry,
          boardRef,
          transform,
          interfaceScale,
          resizeContext,
          ...getEditingProps(),
          setNestedSelection: isPreview ? previewNoop : setNestedSelection,
          nestedSelection: isPreview ? null : nestedSelection,
          columnDisplay: isPreview ? null : columnDisplay,
          childCount,
          childCounts,
          ...getGestureProps(),
          readOnly: locked,
          isPreview,
          isTrashPreview,
          previewAvailableWidth,
          presentationActive: presentationActive || isPresentationFocus,
          presentationFocusEnabled,
          presentationHideComments,
          onFocusPresentationItem,
          presentationFocusCardId: focusNestedCardId,
          presentationUnsorted,
          itemPresentationScope,
          use24HourTime,
          tableLocale,
          currencyDefault,
          itemPresentationKey: itemPresentationKey(itemPresentationScope, item.id),
          titleTodoLists,
          deleteCompletedTasks,
          doubleClickNotes,
          attachments,
          commentActions,
          ownerPreviewReply,
          ownerPreviewEdit,
          ownerPreviewReaction,
          taskAssignmentCopySource,
          attachmentBasePath,
          getFileDownloadUrl,
          showDownloadLinks,
          publicFileDetailNavigation,
          ...getFilePreviewProps(),
        }} />
      </ItemRenderBoundary>
    );

    const overviewAppearance = overview
      ? getOverviewAppearance(item, (getItemDimensions || getSavedItemDimensions)(item))
      : null;
    const renderedTool = overviewAppearance ? null : renderTool();
    const getPositionedItemStyle = (): React.CSSProperties => isPresentationFocus
      ? { width: getItemDimensions?.(item)?.width ?? item.data?.width, height: 'auto', minHeight: item.type === 'note' && typeof item.data?.autoHeight === 'boolean' ? undefined : (getItemDimensions?.(item)?.height ?? item.data?.height), transform: 'none' }
      : overviewAppearance && !isBeingDragged
        ? { ...overviewAppearance.style, left: item.x, top: item.y, isolation: 'isolate' }
        : { ...overviewAppearance?.style, transform: isBeingDragged ? `translate3d(${item.x}px, ${item.y}px, 0)` : `translate(${item.x}px, ${item.y}px)`, zIndex: isBeingDragged ? 30 : undefined, willChange: isBeingDragged ? 'transform' : undefined };
    const canEnterNote = item.type === 'note' && !measurementOnly && !locked && !isPresentationFocus && !presentationActive && !isDrawingActive;
    const canSelectFromKeyboard = Boolean(onSelectOverviewItem && !isEditing && !isDrawingActive);
    const getPositionedItemProps = () => ({
      inert: isPreview || measurementOnly || undefined,
      className: `${isPresentationFocus ? 'relative block' : 'absolute group'} transition-opacity duration-normal ${isBeingDragged && isOverValidDropTarget ? 'opacity-60' : 'opacity-100'} ${isPreview || isDrawingActive || item.type === 'draw' || item.type === 'arrow' ? 'pointer-events-none' : ''}${overviewAppearance ? ` overflow-hidden whitespace-pre-wrap break-words border p-2 text-sm leading-tight select-none${isSelected ? ' mila-card-selected' : ''}` : ''}`,
      style: getPositionedItemStyle(),
      'data-board-item-id': isTrashPreview ? undefined : item.id,
      'data-trash-preview-item-id': isTrashPreview ? item.id : undefined,
      tabIndex: isPresentationFocus ? -1 : (canEnterNote && !isEditing) || canSelectFromKeyboard ? 0 : undefined,
      role: overviewAppearance ? 'group' : undefined,
      'aria-label': overviewAppearance?.label,
      title: overviewAppearance?.preview,
      'aria-keyshortcuts': canSelectFromKeyboard ? 'Enter Space'
        : canEnterNote && !isEditing ? 'Enter' : undefined,
      'data-geometry-version': isLineType(item.type) ? geometryVersion : undefined,
    });

    return (
      <div
        {...getPositionedItemProps()}
        onFocus={canEnterNote ? preloadNoteRichEditor : undefined}
        onPointerDown={(e) => {
          if (isPreview || isPresentationFocus) return;
          if (isBoardReferenceType(item.type) && (e.ctrlKey || e.metaKey) && e.altKey) {
            e.stopPropagation();
            return;
          }
          if (canEnterNote && e.button === 0) preloadNoteRichEditor();
          onItemPointerDown?.(e, item);
        }}
        // Board items use pointer interactions for dragging. Prevent the
        // browser's native text/image drag if a drag reaches this wrapper.
        onDragStart={(e) => {
          // Text editors own their native selection and drag behavior. Their
          // pointer-down handlers stop before the board can start an item drag.
          if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"]')) return;
          e.preventDefault();
        }}
        onKeyDown={event => {
          if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.shiftKey
              || event.altKey || event.nativeEvent.isComposing) return;
          if (canSelectFromKeyboard && (event.key === ' ' || (event.key === 'Enter' && !canEnterNote))) {
            event.preventDefault();
            event.stopPropagation();
            onSelectOverviewItem(item);
            return;
          }
          if (!canEnterNote || event.key !== 'Enter') return;
          event.preventDefault();
          event.stopPropagation();
          setEditing(true);
        }}
        onDoubleClick={(e) => {
          if (isBoardReferenceType(item.type) && isReferenceControlTarget(e.target)) {
            e.stopPropagation();
            return;
          }
          e.stopPropagation();
          if (isPreview) return;
          if (isBoardReferenceType(item.type)
            && onBoardReferenceGesture?.(item, e, 'doubleClick')) return;
          if (!readOnly || isBoardReferenceType(item.type)) tool.onDoubleClick(item, { isSelected, isEditing, setEditing, setDrawingMode, updateItemData, openBoard, readOnly, childCounts });
        }}
        onClick={event => {
          if (isBoardReferenceType(item.type) && isReferenceControlTarget(event.target)) {
            event.stopPropagation();
            return;
          }
          if (!isPreview && !isPresentationFocus && isBoardReferenceType(item.type)
            && onBoardReferenceGesture?.(item, event, 'click')) return;
          if (!presentationActive || isPresentationFocus) return;
          event.stopPropagation();
          onFocusPresentationItem?.(item, presentationContainerId, event);
        }}
        onContextMenu={(e) => { if (!isPreview && !isPresentationFocus) onShowContextMenu?.(e, item, isSelected); }}
      >
        {overviewAppearance ? overviewAppearance.preview : (
          <div ref={isMeasuredType ? contentRef : undefined} className={`inline-block align-top ${getDragVisualClass()}`}>
            {isBeingDragged ? (
              <div className={`mila-drag-visual-inner ${dragShadowClass} ${isOverBoardDropTarget ? 'mila-drag-visual-over-board' : ''}`}>{renderedTool}</div>
            ) : renderedTool}
          </div>
        )}
      </div>
    );
  });

export default BoardItem;
