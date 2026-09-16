import React from 'react';
import { toolRegistry } from '../tools/registry.jsx';

// One positioned item on the board. Memoized so that drag/selection frames only
// re-render the items whose props actually changed. All callbacks passed in
// must be identity-stable, and `itemById` must be a stable empty map for
// everything except arrows (the only tool that reads it).
const BoardItem = React.memo(
  /** @param {Record<string, any>} props */
  function BoardItem({
  item,
  isSelected,
  isEditing,
  isDropTarget,
  isBeingDragged,
  isOverValidDropTarget,
  isDrawingActive,
  nestedSelection,
  drawingItemId,
  drawingMode: activeDrawingMode,
  theme,
  childCount,
  childCounts,
  boardRef,
  transform,
  itemById,
  onItemPointerDown,
  onShowContextMenu,
  onShowCardContextMenu,
  setNestedSelection,
  setEditingItem,
  setDrawingMode,
  updateItemData,
  openBoard,
  onResizeStart,
  onLinkStart,
  onCardDragStart,
  onArrowCurveStart,
  onArrowAnchorStart,
  onArrowMoveStart,
  readOnly = false
}) {
  const tool = toolRegistry[item.type];
  if (!tool) return null;

  // Minimal stand-in for the drawing state; tools only read truthiness + itemId
  const drawingMode = activeDrawingMode || (isDrawingActive ? { itemId: drawingItemId } : null);
  const setEditing = (state) => { if (!readOnly) setEditingItem(state ? item.id : null); };

  return (
    <div
      className={`absolute group transition-opacity duration-150 ${isBeingDragged && isOverValidDropTarget ? 'opacity-60' : 'opacity-100'} ${isDrawingActive || item.type === 'draw' || item.type === 'arrow' ? 'pointer-events-none' : ''}`}
      style={{ transform: `translate(${item.x}px, ${item.y}px)`, zIndex: isBeingDragged ? 30 : undefined }}
      onPointerDown={(e) => onItemPointerDown(e, item)}
      // Board items use pointer interactions for dragging. Prevent the
      // browser's native text/image drag if a drag reaches this wrapper.
      onDragStart={(e) => {
        // Text editors own their native selection and drag behavior. Their
        // pointer-down handlers stop before the board can start an item drag.
        if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"]')) return;
        e.preventDefault();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!readOnly || item.type === 'board' || item.type === 'shortcut') tool.onDoubleClick(item, { isSelected, isEditing, setEditing, setDrawingMode, updateItemData, openBoard, readOnly });
      }}
      onContextMenu={(e) => onShowContextMenu(e, item, isSelected)}
    >
      {tool.render(item, {
        isSelected,
        isEditing,
        isDropTarget,
        isBeingDragged,
        isOverValidDropTarget,
        drawingMode,
        theme,
        itemById,
        toolRegistry,
        boardRef,
        transform,
        onShowCardContextMenu,
        setNestedSelection,
        nestedSelection,
        childCount,
        childCounts,
        setEditing,
        setDrawingMode,
        openBoard,
        updateItemData,
        onResizeStart,
        onLinkStart,
        onCardDragStart,
        onArrowCurveStart,
        onArrowAnchorStart,
        onArrowMoveStart,
        readOnly
      })}
    </div>
  );
});

export default BoardItem;
