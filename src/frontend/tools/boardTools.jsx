import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Folder, Gamepad2, LayoutTemplate, Pen, PenSquare, Rows3, Type } from 'lucide-react';
import { AutoResizingTextarea } from '../components/AutoResizingTextarea.jsx';
import { GRID_SIZE } from '../lib/grid.js';
import { getBoxIntersection } from '../lib/geometry.js';

export class BoardTool {
  constructor(type, name, icon) {
    this.type = type;
    this.name = name;
    this.icon = icon;
  }

  isDraggable = true;
  onClick(ctx) { }
  getInitialData() { return {}; }
  render(item, context) { return <div>Abstract</div>; }
  onDoubleClick(item, context) { }
}

// Concrete Implementation: A Nested Board Node
class BoardNodeTool extends BoardTool {
  constructor() {
    super('board', 'Board', <LayoutTemplate size={20} />);
  }

  getInitialData() {
    return { color: '#dc9393', label: 'Test Board', icon: 'pen', width: 120, height: 120 };
  }

  onDoubleClick(item, ctx) {
    ctx.openBoard(item.id);
  }

  render(item, ctx) {
    const { isSelected, onLinkStart } = ctx;
    const childCount = ctx.childCount ?? item.data.cards ?? 0;
    const Icon = {
      folder: Folder,
      gamepad: Gamepad2,
      layout: LayoutTemplate,
      pen: PenSquare
    }[item.data.icon || 'pen'] || PenSquare;

    return (
      <div
        className={`flex flex-col items-center justify-center transition-all duration-200 select-none ${isSelected ? 'scale-105' : ''}`}
        style={{ width: item.data.width, height: item.data.height }}
      >
        <div
          className={`w-20 h-20 rounded-[1.25rem] flex items-center justify-center mb-2 transition-shadow ${isSelected ? 'shadow-xl' : 'shadow-sm'}`}
          style={{ backgroundColor: item.data.color }}
        >
          <div className="w-9 h-9 bg-black/20 rounded-lg flex items-center justify-center text-black/70">
            <Icon size={20} fill="currentColor" className="text-black/70" />
          </div>
        </div>
        <h3 className="font-semibold text-gray-800 dark:text-zinc-200 text-sm whitespace-nowrap">{item.data.label}</h3>
        <p className="text-xs text-gray-400 dark:text-zinc-500">{childCount} {childCount === 1 ? 'card' : 'cards'}</p>

        {/* Link Node Button */}
        <div
          className="absolute -top-3 -right-3 w-7 h-7 bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 shadow-sm rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-gray-50 dark:hover:bg-zinc-700 cursor-crosshair z-30 text-gray-400 hover:text-gray-800 dark:hover:text-zinc-200 transition-opacity pointer-events-auto"
          onPointerDown={(e) => onLinkStart(e, item)}
        >
          <ArrowUpRight size={14} />
        </div>
      </div>
    );
  }
}

// Concrete Implementation: A Sticky Note
class NoteTool extends BoardTool {
  constructor() {
    super('note', 'Note', <Type size={20} />);
  }

  getInitialData() {
    return { text: '', width: 288, height: 96 };
  }

  onDoubleClick(item, ctx) {
    ctx.setEditing(true);
  }

  render(item, ctx) {
    const { isSelected, isEditing, setEditing, updateItemData, onResizeStart, onLinkStart } = ctx;

    return (
      <div
        className={`relative bg-white dark:bg-zinc-900 transition-shadow shadow-sm border border-gray-200 dark:border-zinc-800 h-full ${isSelected ? 'shadow-lg' : ''}`}
        style={{ width: item.data.width, minHeight: item.data.height }}
      >
        {isEditing ? (
          <AutoResizingTextarea
            value={item.data.text}
            onChange={(val) => updateItemData(item.id, { ...item.data, text: val })}
            onBlur={() => setEditing(false)}
          />
        ) : (
          <div className="w-full h-full text-gray-800 dark:text-zinc-200 text-sm whitespace-pre-wrap cursor-pointer overflow-hidden p-4 select-none">
            {item.data.text || <span className="text-gray-300 dark:text-zinc-650">Start typing...</span>}
          </div>
        )}

        {/* Link Node Button */}
        {!isEditing && (
          <div
            className="absolute -top-3 -right-3 w-7 h-7 bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 shadow-sm rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-gray-50 dark:hover:bg-zinc-700 cursor-crosshair z-30 text-gray-400 hover:text-gray-800 dark:hover:text-zinc-200 transition-opacity pointer-events-auto"
            onPointerDown={(e) => onLinkStart(e, item)}
          >
            <ArrowUpRight size={14} />
          </div>
        )}

        {/* Custom Resize Grabber */}
        {!isEditing && (
          <div
            className="absolute bottom-0 right-0 w-6 h-6 cursor-nwse-resize flex items-end justify-end p-0 opacity-0 group-hover:opacity-40 hover:!opacity-100 transition-opacity duration-200 z-20 text-gray-400 dark:text-zinc-500 pointer-events-auto"
            onPointerDown={(e) => onResizeStart(e, item)}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <line x1="12" y1="0" x2="0" y2="12" />
              <line x1="12" y1="4" x2="4" y2="12" />
              <line x1="12" y1="8" x2="8" y2="12" />
            </svg>
          </div>
        )}
      </div>
    );
  }
}

// Compact auto-growing textarea for cards nested inside a column
const CardTextarea = ({ value, onChange, onBlur }) => {
  const ref = useRef(null);

  useEffect(() => {
    if (!ref.current) return;
    ref.current.style.height = 'auto';
    ref.current.style.height = `${ref.current.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      autoFocus
      rows={1}
      className="w-full resize-none outline-none text-gray-800 dark:text-zinc-200 text-sm overflow-hidden bg-transparent block p-3 select-text"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      placeholder="Start typing..."
    />
  );
};

const boardCardIcons = { folder: Folder, gamepad: Gamepad2, layout: LayoutTemplate, pen: PenSquare };

const ColumnCard = ({ item, ctx }) => {
  const { isSelected, isEditing, isDropTarget, setEditing, updateItemData, onResizeStart, onLinkStart, onCardDragStart, openBoard, childCounts, theme } = ctx;
  const rootRef = useRef(null);
  const [editingCardId, setEditingCardId] = useState(null);
  const cards = item.data.cards || [];

  // Column height is content-driven; keep item.data.height in sync with the
  // rendered size so marquee selection, arrows and drop hit-tests stay accurate.
  useEffect(() => {
    if (!rootRef.current || !updateItemData) return;
    const measured = rootRef.current.offsetHeight;
    if (Math.abs((item.data.height || 0) - measured) > 1) {
      updateItemData(item.id, { ...item.data, height: measured });
    }
  });

  const updateCards = (nextCards) => updateItemData(item.id, { ...item.data, cards: nextCards });

  const renderCardContent = (card) => {
    const type = card.type || 'note';
    // Legacy cards stored plain text; normalize to the item-shaped format
    const data = card.data || { text: card.text || '' };

    if (type === 'board') {
      const count = childCounts?.[card.id] ?? 0;
      return (
        <div
          className="flex items-center gap-3 p-3 cursor-pointer select-none"
          onDoubleClick={(e) => { e.stopPropagation(); openBoard && openBoard(card.id); }}
        >
          <span
            className="w-14 h-14 rounded-xl shrink-0 shadow-sm"
            style={{ backgroundColor: data.color || '#dc9393' }}
          />
          <span className="min-w-0">
            <span className="block text-base font-semibold text-gray-800 dark:text-white truncate">{data.label || 'Board'}</span>
            <span className="block text-sm text-gray-400 dark:text-zinc-400">{count} {count === 1 ? 'card' : 'cards'}</span>
          </span>
        </div>
      );
    }

    if (type === 'draw') {
      const w = data.originalWidth || data.width || 100;
      const h = data.originalHeight || data.height || 100;
      const adaptive = (c) => (c === '#334155' || !c) ? (theme === 'dark' ? '#d4d4d8' : '#334155') : c;
      return (
        <div className="p-2 select-none">
          <svg className="w-full pointer-events-none" viewBox={`0 0 ${w} ${h}`} style={{ aspectRatio: `${w} / ${h}` }} preserveAspectRatio="xMidYMid meet">
            {(data.strokes || []).map(s => (
              <polyline
                key={s.id}
                points={s.points.map(p => `${p.x},${p.y}`).join(' ')}
                fill="none"
                stroke={adaptive(s.color)}
                strokeWidth={s.size || 4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </svg>
        </div>
      );
    }

    // Notes (and anything unrecognized) render as editable text
    if (editingCardId === card.id) {
      return (
        <CardTextarea
          value={data.text || ''}
          onChange={(val) => updateCards(cards.map(c => c.id === card.id ? { id: c.id, type: 'note', data: { ...data, text: val } } : c))}
          onBlur={() => setEditingCardId(null)}
        />
      );
    }
    return (
      <div
        className="text-gray-900 dark:text-white font-medium text-sm whitespace-pre-wrap cursor-pointer overflow-hidden p-3 select-none"
        onDoubleClick={(e) => { e.stopPropagation(); setEditingCardId(card.id); }}
      >
        {data.text || <span className="text-gray-300 dark:text-zinc-650 font-normal">Start typing...</span>}
      </div>
    );
  };

  return (
    <div
      ref={rootRef}
      className={`relative flex flex-col bg-gray-200 dark:bg-zinc-800 transition-shadow shadow-sm border border-gray-300 dark:border-zinc-700 ${isSelected ? 'shadow-lg' : ''}`}
      style={{ width: item.data.width }}
    >
      {/* Column Title */}
      <div className="px-3 pt-6 pb-4">
        {isEditing ? (
          <input
            autoFocus
            className="w-full bg-transparent outline-none text-xl font-bold text-gray-950 dark:text-white select-text text-center"
            value={item.data.title || ''}
            placeholder="Column title"
            onChange={(e) => updateItemData(item.id, { ...item.data, title: e.target.value })}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => { if (e.key === 'Enter') setEditing(false); }}
            onPointerDown={(e) => e.stopPropagation()}
          />
        ) : (
          <h3 className="text-xl font-bold text-gray-900 dark:text-white truncate cursor-pointer select-none text-center">
            {item.data.title || <span className="text-gray-400 dark:text-zinc-500">New Column</span>}
          </h3>
        )}
        <p className="text-sm text-gray-500 dark:text-zinc-400 text-center select-none mt-1">
          {(() => {
            if (cards.length === 0) return '0 cards';
            const types = new Set(cards.map(c => c.type || 'note'));
            if (types.size === 1 && types.has('board')) {
              return `${cards.length} ${cards.length === 1 ? 'board' : 'boards'}`;
            }
            if (types.size === 1 && types.has('note')) {
              return `${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`;
            }
            return `${cards.length} ${cards.length === 1 ? 'item' : 'items'}`;
          })()}
        </p>
      </div>

      {/* Stacked Cards — inner drop zone is always visible with a dark inset background */}
      <div className={`flex flex-col gap-1.5 p-1.5 mx-1.5 mb-1.5 transition-all bg-black/10 dark:bg-black/35 ${isDropTarget ? 'ring-2 ring-white/50' : ''}`}>
        {cards.length === 0 && <div className="h-16 select-none" />}
        {cards.map(card => {
          const isBoard = card.type === 'board';
          return (
            <div
              key={card.id}
              className={`group/card relative cursor-grab active:cursor-grabbing transition-all ${
                isBoard
                  ? 'bg-transparent dark:bg-transparent border-0 shadow-none'
                  : 'bg-white dark:bg-zinc-900 shadow-sm border border-gray-200 dark:border-zinc-800 rounded-lg'
              }`}
              style={{ minHeight: (card.type || 'note') === 'note' ? card.data?.height : undefined }}
              onPointerDown={(e) => onCardDragStart && onCardDragStart(e, item, card)}
            >
              {renderCardContent(card)}
            </div>
          );
        })}
      </div>

      {/* Link Node Button */}
      {!isEditing && (
        <div
          className="absolute -top-3 -right-3 w-7 h-7 bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 shadow-sm rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-gray-50 dark:hover:bg-zinc-700 cursor-crosshair z-30 text-gray-400 hover:text-gray-800 dark:hover:text-zinc-200 transition-opacity pointer-events-auto"
          onPointerDown={(e) => onLinkStart(e, item)}
        >
          <ArrowUpRight size={14} />
        </div>
      )}

      {/* Width Resize Grabber (height is content-driven) */}
      {!isEditing && (
        <div
          className="absolute bottom-0 right-0 w-6 h-6 cursor-ew-resize flex items-end justify-end p-0 opacity-0 group-hover:opacity-40 hover:!opacity-100 transition-opacity duration-200 z-20 text-gray-400 dark:text-zinc-500 pointer-events-auto"
          onPointerDown={(e) => onResizeStart(e, item)}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <line x1="12" y1="0" x2="0" y2="12" />
            <line x1="12" y1="4" x2="4" y2="12" />
            <line x1="12" y1="8" x2="8" y2="12" />
          </svg>
        </div>
      )}
    </div>
  );
};

// Concrete Implementation: A Column (stacks cards vertically)
class ColumnTool extends BoardTool {
  constructor() {
    super('column', 'Column', <Rows3 size={20} />);
  }

  getInitialData() {
    return { title: 'New Column', cards: [], width: 288, height: 96 };
  }

  onDoubleClick(item, ctx) {
    ctx.setEditing(true);
  }

  render(item, ctx) {
    return <ColumnCard item={item} ctx={ctx} />;
  }
}

// Concrete Implementation: Vector Drawing
class DrawTool extends BoardTool {
  constructor() {
    super('draw', 'Draw', <Pen size={20} />);
  }

  isDraggable = false;

  onClick(ctx) {
    ctx.setDrawingMode({ tool: 'pen', itemId: null, strokes: [] });
  }

  getInitialData() {
    return { strokes: [], width: 100, height: 100, originalWidth: 100, originalHeight: 100 };
  }

  onDoubleClick(item, ctx) {
    const toolData = item.data;
    // Normalize coordinates back to world view for seamless editing scale
    const worldStrokes = toolData.strokes.map(s => ({
      ...s,
      points: s.points.map(p => ({
        x: item.x + p.x * (toolData.width / toolData.originalWidth),
        y: item.y + p.y * (toolData.height / toolData.originalHeight)
      }))
    }));
    ctx.setDrawingMode({ tool: 'pen', itemId: item.id, strokes: worldStrokes });
  }

  render(item, ctx) {
    const { isSelected, onResizeStart, drawingMode, onLinkStart, theme } = ctx;

    if (drawingMode && drawingMode.itemId === item.id) return null;

    const scaleX = item.data.width / item.data.originalWidth;
    const scaleY = item.data.height / item.data.originalHeight;

    const getAdaptiveColor = (c) => {
      if (c === '#334155' || !c) return theme === 'dark' ? '#d4d4d8' : '#334155';
      return c;
    };

    return (
      <div
        className={`relative transition-shadow pointer-events-none ${isSelected ? 'shadow-lg bg-blue-50/30 dark:bg-blue-950/20' : ''}`}
        style={{ width: item.data.width, height: item.data.height }}
      >
        <svg className="w-full h-full overflow-visible pointer-events-none" viewBox={`0 0 ${item.data.originalWidth} ${item.data.originalHeight}`} preserveAspectRatio="none">
          {item.data.strokes.map(s => (
            <polyline
              key={s.id}
              points={s.points.map(p => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke={getAdaptiveColor(s.color)}
              strokeWidth={(s.size || 4) / Math.max(scaleX, scaleY)}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pointer-events-auto cursor-pointer"
            />
          ))}
        </svg>

        {/* Link Node Button */}
        <div
          className="absolute -top-3 -right-3 w-7 h-7 bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 shadow-sm rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-gray-50 dark:hover:bg-zinc-700 cursor-crosshair z-30 text-gray-400 hover:text-gray-800 dark:hover:text-zinc-200 transition-opacity pointer-events-auto"
          onPointerDown={(e) => onLinkStart(e, item)}
        >
          <ArrowUpRight size={14} />
        </div>

        (
          <div
            className="absolute bottom-0 right-0 w-6 h-6 cursor-nwse-resize flex items-end justify-end p-0 opacity-0 group-hover:opacity-40 hover:!opacity-100 transition-opacity duration-200 z-20 text-gray-400 dark:text-zinc-500 pointer-events-auto"
            onPointerDown={(e) => onResizeStart(e, item)}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <line x1="12" y1="0" x2="0" y2="12" />
              <line x1="12" y1="4" x2="4" y2="12" />
              <line x1="12" y1="8" x2="8" y2="12" />
            </svg>
          </div>
        )
      </div>
    );
  }
}

// Concrete Implementation: Connection Arrow
class ArrowTool extends BoardTool {
  constructor() {
    super('arrow', 'Arrow', <ArrowUpRight size={20} />);
  }
  isDraggable = false;

  getInitialData() {
    return { startId: null, endId: null, cpOffset: { x: 0, y: 0 } };
  }

  render(item, ctx) {
    const { allItems, isSelected, onArrowCurveStart, theme } = ctx;
    const startItem = allItems.find(i => i.id === item.data.startId);
    const endItem = allItems.find(i => i.id === item.data.endId);

    if (!startItem || !endItem) return null;

    const w1 = startItem.data.width || GRID_SIZE * 5;
    const h1 = startItem.data.height || GRID_SIZE * 5;
    const cx1 = startItem.x + w1 / 2;
    const cy1 = startItem.y + h1 / 2;

    const w2 = endItem.data.width || GRID_SIZE * 5;
    const h2 = endItem.data.height || GRID_SIZE * 5;
    const cx2 = endItem.x + w2 / 2;
    const cy2 = endItem.y + h2 / 2;

    const mx = (cx1 + cx2) / 2;
    const my = (cy1 + cy2) / 2;
    const cpx = mx + item.data.cpOffset.x;
    const cpy = my + item.data.cpOffset.y;

    // Use ray-box intersection to prevent the arrow from drawing over top of the cards
    const p1 = getBoxIntersection(cx1, cy1, cpx, cpy, startItem.x, startItem.y, w1, h1, 6);
    const p2 = getBoxIntersection(cx2, cy2, cpx, cpy, endItem.x, endItem.y, w2, h2, 6);

    // Offset relative to our wrapper bounds to prevent container clipping
    const ox = item.x;
    const oy = item.y;

    const pathD = `M ${p1.x - ox},${p1.y - oy} Q ${cpx - ox},${cpy - oy} ${p2.x - ox},${p2.y - oy}`;

    return (
      <div className="absolute top-0 left-0 overflow-visible pointer-events-none" style={{ width: 0, height: 0 }}>
        <svg className="overflow-visible pointer-events-none" style={{ position: 'absolute', top: 0, left: 0, width: 1, height: 1 }}>
          <defs>
            <marker id={`arrowhead-${item.id}`} markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill={theme === 'dark' ? "#71717a" : "#94a3b8"} />
            </marker>
            <marker id={`arrowhead-sel-${item.id}`} markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill="#3b82f6" />
            </marker>
          </defs>
          {/* Thicker invisible path for easy clicking */}
          <path d={pathD} fill="none" stroke="transparent" strokeWidth="20" className="pointer-events-auto cursor-pointer" />
          <path
            d={pathD}
            fill="none"
            stroke={isSelected ? "#3b82f6" : (theme === 'dark' ? "#71717a" : "#94a3b8")}
            strokeWidth="2"
            markerEnd={`url(#arrowhead-${isSelected ? 'sel-' : ''}${item.id})`}
            className="pointer-events-none"
          />
        </svg>

        {/* Curve Control Point */}
        {isSelected && (
          <div
            className="absolute w-3 h-3 bg-white border-2 border-blue-500 rounded-full cursor-grab active:cursor-grabbing pointer-events-auto z-50 shadow-sm"
            style={{ left: cpx - ox - 6, top: cpy - oy - 6 }}
            onPointerDown={(e) => onArrowCurveStart(e, item)}
          />
        )}
      </div>
    );
  }
}


export { BoardNodeTool, NoteTool, ColumnTool, DrawTool, ArrowTool };
