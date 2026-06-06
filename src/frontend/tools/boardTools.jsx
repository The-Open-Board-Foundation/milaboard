import { ArrowUpRight, Folder, Gamepad2, LayoutTemplate, Pen, PenSquare, Type } from 'lucide-react';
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
  onClick(ctx) {}
  getInitialData() { return {}; }
  render(item, context) { return <div>Abstract</div>; }
  onDoubleClick(item, context) {}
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
          className={`w-20 h-20 rounded-[1.25rem] flex items-center justify-center mb-2 transition-shadow ${isSelected ? 'ring-4 ring-blue-400 shadow-xl' : 'shadow-sm'}`}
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
        className={`relative bg-white dark:bg-zinc-900 transition-shadow h-full ${
          isSelected ? 'ring-2 ring-blue-400 shadow-lg' : 'shadow-sm border border-gray-200 dark:border-zinc-800'
        }`}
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
            {item.data.text || <span className="text-gray-300 dark:text-zinc-650">Double click to type...</span>}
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
        {isSelected && !isEditing && (
          <div 
            className="absolute bottom-0 right-0 w-6 h-6 cursor-nwse-resize flex items-end justify-end p-1.5 opacity-40 hover:opacity-100 z-20 text-gray-400 dark:text-zinc-500 pointer-events-auto"
            onPointerDown={(e) => onResizeStart(e, item)}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <line x1="11" y1="1" x2="1" y2="11" />
              <line x1="11" y1="5" x2="5" y2="11" />
              <line x1="11" y1="9" x2="9" y2="11" />
            </svg>
          </div>
        )}
      </div>
    );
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
        className={`relative transition-shadow pointer-events-none ${isSelected ? 'ring-2 ring-blue-400 dark:ring-blue-500 shadow-lg bg-blue-50/30 dark:bg-blue-950/20' : ''}`}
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

        {isSelected && (
          <div 
            className="absolute bottom-0 right-0 w-6 h-6 cursor-nwse-resize flex items-end justify-end p-1.5 opacity-40 hover:opacity-100 z-20 text-gray-400 dark:text-zinc-500 pointer-events-auto"
            onPointerDown={(e) => onResizeStart(e, item)}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <line x1="11" y1="1" x2="1" y2="11" />
              <line x1="11" y1="5" x2="5" y2="11" />
              <line x1="11" y1="9" x2="9" y2="11" />
            </svg>
          </div>
        )}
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


export { BoardNodeTool, NoteTool, DrawTool, ArrowTool };
