import  { useEffect, useMemo, useState } from 'react';
import BoardItem from './BoardItem.jsx';
import { strokePointsString } from '../lib/strokes.js';
import { buildItemIndex } from '../../shared/domain/boardItems.js';

// Stable empty map so non-arrow items get an unchanging lookup prop and
// their React.memo comparison holds during drags.
const EMPTY_ITEM_MAP = new Map();

const arrowIntersectsRect = (arrow, itemById, rect, gridSize) => {
  const startItem = itemById.get(arrow.data.startId);
  const endItem = itemById.get(arrow.data.endId);
  const start = startItem
    ? { x: startItem.x + (startItem.data.width || gridSize * 5) / 2, y: startItem.y + (startItem.data.height || gridSize * 5) / 2 }
    : arrow.data.startPoint;
  const end = endItem
    ? { x: endItem.x + (endItem.data.width || gridSize * 5) / 2, y: endItem.y + (endItem.data.height || gridSize * 5) / 2 }
    : arrow.data.endPoint;
  if (!start || !end) return false;
  const control = {
    x: (start.x + end.x) / 2 + (arrow.data.cpOffset?.x || 0),
    y: (start.y + end.y) / 2 + (arrow.data.cpOffset?.y || 0)
  };
  const minX = Math.min(start.x, end.x, control.x);
  const maxX = Math.max(start.x, end.x, control.x);
  const minY = Math.min(start.y, end.y, control.y);
  const maxY = Math.max(start.y, end.y, control.y);
  return !(minX > rect.maxX || maxX < rect.minX || minY > rect.maxY || maxY < rect.minY);
};

// The pannable/zoomable board surface: grid background, the item layer (with
// off-screen items culled), and the overlay layer (marquee box, live link
// line, in-progress drawing strokes).
export default function BoardCanvas({
  boardRef,
  transform,
  items,
  gridSize,
  gridStyle,
  boardBackgroundColor,
  cursorMode,
  selectedIdSet,
  nestedSelection,
  editingItemId,
  dropTargetColumnId,
  draggedIds,
  drawingMode,
  brushSettings,
  adapt,
  theme,
  childCounts,
  selectionBox,
  liveLinkRef,
  liveStrokeRef,
  onWheel,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerLeave,
  onDragOver,
  onDragLeave,
  onDrop,
  onDoubleClick,
  onContextMenu,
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
  readOnly = false,
  presence = {}
}) {
  // --- BACKGROUND GRID ---
  const backgroundSize = gridSize * transform.scale;
  const bgOffsetX = transform.x - backgroundSize / 2;
  const bgOffsetY = transform.y - backgroundSize / 2;

  const gridBackgroundImage = useMemo(() => {
    // Adaptive grid dot color — uses the CSS variable so it flips with the theme
    const gridDotColor = 'var(--mila-grid-dot-color)';
    if (gridStyle === 'dots') {
      const dotSize = Math.max(1, 1.15 * transform.scale);
      return `radial-gradient(circle, ${gridDotColor} ${dotSize}px, transparent ${dotSize}px)`;
    }
    if (gridStyle === 'lines') {
      return `
        linear-gradient(to right, ${gridDotColor} 1px, transparent 1px),
        linear-gradient(to bottom, ${gridDotColor} 1px, transparent 1px)
      `;
    }
    return 'none';
  }, [gridStyle, transform.scale]);

  // Zoom needs a non-passive wheel listener (preventDefault), so it's attached
  // manually here, where the board element is guaranteed to be mounted,
  // instead of through React's onWheel.
  useEffect(() => {
    const boardEl = boardRef.current;
    if (!boardEl) return;
    const preventMiddleScroll = (e) => {
      if (e.button === 1) e.preventDefault();
    };
    boardEl.addEventListener('mousedown', preventMiddleScroll);
    boardEl.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      boardEl.removeEventListener('mousedown', preventMiddleScroll);
      boardEl.removeEventListener('wheel', onWheel);
    };
  }, [boardRef, onWheel]);

  // --- VIEWPORT CULLING ---
  const [viewport, setViewport] = useState(null);

  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const update = () => setViewport({ w: el.clientWidth, h: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [boardRef]);

  // Visible world rect padded by half a viewport on each side, so items pop in
  // before they scroll into view.
  const cullRect = useMemo(() => {
    if (!viewport) return null;
    const worldW = viewport.w / transform.scale;
    const worldH = viewport.h / transform.scale;
    const left = -transform.x / transform.scale;
    const top = -transform.y / transform.scale;
    const marginX = worldW / 2;
    const marginY = worldH / 2;
    return {
      minX: left - marginX,
      minY: top - marginY,
      maxX: left + worldW + marginX,
      maxY: top + worldH + marginY
    };
  }, [viewport, transform]);

  // Arrows resolve both endpoints on every render. Index once so that work is
  // O(items + arrows), rather than scanning every item for every arrow.
  const itemById = useMemo(() => buildItemIndex(items), [items]);

  const renderItem = (item) => (
    <BoardItem
      key={item.id}
      item={item}
      isSelected={selectedIdSet.has(item.id)}
      isEditing={editingItemId === item.id}
      isDropTarget={dropTargetColumnId === item.id}
      isBeingDragged={draggedIds ? draggedIds.has(item.id) : false}
      isOverValidDropTarget={Boolean(dropTargetColumnId)}
      isDrawingActive={Boolean(drawingMode)}
      drawingItemId={drawingMode?.itemId ?? null}
      drawingMode={drawingMode}
      theme={theme}
      childCount={childCounts[item.id] || 0}
      childCounts={childCounts}
      boardRef={boardRef}
      transform={transform}
      onShowCardContextMenu={onShowCardContextMenu}
      setNestedSelection={setNestedSelection}
      nestedSelection={nestedSelection}
      itemById={item.type === 'arrow' ? itemById : EMPTY_ITEM_MAP}
      onItemPointerDown={onItemPointerDown}
      onShowContextMenu={onShowContextMenu}
      setEditingItem={setEditingItem}
      setDrawingMode={setDrawingMode}
      updateItemData={updateItemData}
      openBoard={openBoard}
      onResizeStart={onResizeStart}
      onLinkStart={onLinkStart}
      onCardDragStart={onCardDragStart}
      onArrowCurveStart={onArrowCurveStart}
      onArrowAnchorStart={onArrowAnchorStart}
      onArrowMoveStart={onArrowMoveStart}
      readOnly={readOnly}
    />
  );

  return (
    <div
      ref={boardRef}
      className="flex-1 relative overflow-hidden"
      style={{ cursor: drawingMode ? 'crosshair' : cursorMode, backgroundColor: boardBackgroundColor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerLeave || onPointerUp}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
    >
      {/* Infinite Grid Background */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: gridBackgroundImage,
          backgroundSize: `${backgroundSize}px ${backgroundSize}px`,
          backgroundPosition: `${bgOffsetX}px ${bgOffsetY}px`,
        }}
      />
      {/* Transform Container - Base Board Items Layer */}
      <div
        className="absolute top-0 left-0 transform-origin-top-left"
        style={{ transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` }}
      >
        {items.map(item => {
          // Actively dragged items render in the elevated drag layer below
          if (draggedIds?.has(item.id)) return null;

          // Cull items fully outside the padded viewport. Arrows stay: their
          // extent depends on their endpoints, not their own x/y. The item
          // being edited stays so its focused input never unmounts.
          if (cullRect && item.type !== 'arrow' && item.id !== editingItemId) {
            const w = item.data.width || gridSize * 5;
            const h = item.data.height || gridSize * 5;
            if (item.x > cullRect.maxX || item.x + w < cullRect.minX || item.y > cullRect.maxY || item.y + h < cullRect.minY) {
              return null;
            }
          }
          if (cullRect && item.type === 'arrow' && !arrowIntersectsRect(item, itemById, cullRect, gridSize)) return null;

          return renderItem(item);
        })}
        {Object.entries(presence).flatMap(([userId, state]) => (Array.isArray(state?.selection) ? state.selection : []).map((id) => {
          const item = itemById.get(id);
          if (!item) return null;
          return <div key={`${userId}-${id}`} className="pointer-events-none absolute rounded border-2 border-violet-400/70" style={{ left: item.x - 3, top: item.y - 3, width: (item.data?.width || gridSize * 5) + 6, height: (item.data?.height || gridSize * 5) + 6 }} />;
        }))}
      </div>
      {Object.entries(presence).map(([userId, state]) => state?.cursor && (
        <div key={userId} className="pointer-events-none absolute z-20" style={{ left: transform.x + state.cursor.x * transform.scale, top: transform.y + state.cursor.y * transform.scale }}>
          <div className="h-3 w-3 rotate-[-20deg] border-l-2 border-t-2 border-violet-400" />
          <span className="ml-2 rounded bg-violet-500 px-1.5 py-0.5 text-[10px] text-white shadow">{state.name || userId.slice(0, 8)}</span>
        </div>
      ))}

      {/* Transform Container - Drag Layer. Dragged items float above the
          overlays that sit on top of the canvas (unsorted panel at z-30) so
          they visibly hover over their drop target; the transform container
          is a stacking context, so items can't escape it from within. */}
      {draggedIds && (
        <div
          className="absolute top-0 left-0 transform-origin-top-left z-40"
          style={{ transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` }}
        >
          {items.filter(item => draggedIds.has(item.id)).map(renderItem)}
        </div>
      )}

      {/* Focus Mode Washout Overlay - Sits directly over the board items */}
      {drawingMode && (
        <div className="absolute inset-0 bg-gray-400/20 pointer-events-none z-[45] backdrop-blur-[1.5px] transition-all duration-300" />
      )}

      {/* Transform Container - UI Elements & Active Drawing Strokes Layer */}
      <div
        className="absolute top-0 left-0 transform-origin-top-left pointer-events-none z-50"
        style={{ transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` }}
      >
        {/* Marquee Selection Box */}
        {selectionBox && (
          <div
            className="absolute border border-neutral-400/60 bg-neutral-400/10 pointer-events-none z-50"
            style={{
              left: Math.min(selectionBox.startX, selectionBox.endX),
              top: Math.min(selectionBox.startY, selectionBox.endY),
              width: Math.abs(selectionBox.endX - selectionBox.startX),
              height: Math.abs(selectionBox.endY - selectionBox.startY),
            }}
          />
        )}

        {/* Live Hover Link Line */}
        <svg className="absolute top-0 left-0 overflow-visible pointer-events-none z-50">
          <defs>
            <marker id="live-link-arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill="#a8a8a8" />
            </marker>
          </defs>
          <path
            ref={liveLinkRef}
            d=""
            fill="none"
            stroke="#a8a8a8"
            strokeWidth="2"
            markerEnd="url(#live-link-arrowhead)"
            className="pointer-events-none"
          />
        </svg>

        {/* Drawing Mode Stroke Renderer */}
        {drawingMode && (
          <svg className="absolute top-0 left-0 overflow-visible pointer-events-none z-50">
            {drawingMode.strokes.map(s => (
              <polyline
                key={s.id}
                points={strokePointsString(s)}
                fill="none"
                stroke={adapt(s.color || '#334155')}
                strokeWidth={s.size || 4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
            <polyline
              ref={liveStrokeRef}
              fill="none"
              stroke={adapt(brushSettings.color)}
              strokeWidth={brushSettings.size}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
    </div>
  );
}
