import React from 'react';
import { toolRegistry } from '../tools/registry.jsx';

// One positioned item on the board. Memoized so that drag/selection frames only
// re-render the items whose props actually changed. All callbacks passed in
// must be identity-stable, and `allItems` must be a stable empty array for
// everything except arrows (the only tool that reads it).
const BoardItem = React.memo(
  /** @param {Record<string, any>} props */
  function BoardItem({
  item,
  isSelected,
  isEditing,
  isDropTarget,
  isBeingDragged,
  isDrawingActive,
  drawingItemId,
  theme,
  childCount,
  childCounts,
  allItems,
  onItemPointerDown,
  onShowContextMenu,
  setEditingItem,
  setDrawingMode,
  updateItemData,
  openBoard,
  onResizeStart,
  onLinkStart,
  onCardDragStart,
  onArrowCurveStart,
  onArrowAnchorStart,
  onArrowMoveStart
}) {
  const tool = toolRegistry[item.type];
  if (!tool) return null;

  // Minimal stand-in for the drawing state; tools only read truthiness + itemId
  const drawingMode = isDrawingActive ? { itemId: drawingItemId } : null;
  const setEditing = (state) => setEditingItem(state ? item.id : null);

  return (
    <div
      className={`absolute group ${isDrawingActive || item.type === 'draw' || item.type === 'arrow' ? 'pointer-events-none' : ''}`}
      style={{ transform: `translate(${item.x}px, ${item.y}px)`, zIndex: isBeingDragged ? 30 : undefined }}
      onPointerDown={(e) => onItemPointerDown(e, item)}
      onDoubleClick={(e) => {
        e.stopPropagation();
        tool.onDoubleClick(item, { isSelected, isEditing, setEditing, setDrawingMode, updateItemData, openBoard });
      }}
      onContextMenu={(e) => onShowContextMenu(e, item, isSelected)}
    >
      {tool.render(item, {
        isSelected,
        isEditing,
        isDropTarget,
        drawingMode,
        theme,
        allItems,
        childCount,
        childCounts,
        setEditing,
        openBoard,
        updateItemData,
        onResizeStart,
        onLinkStart,
        onCardDragStart,
        onArrowCurveStart,
        onArrowAnchorStart,
        onArrowMoveStart
      })}
    </div>
  );
});

export default BoardItem;
