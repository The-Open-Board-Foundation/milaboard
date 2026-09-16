import { Pen } from 'lucide-react';

import { getAdaptiveColor } from '../../lib/colors.js';

import { strokePointsString } from '../../lib/strokes.js';
import { BoardTool, LinkButton, ResizeGrabber } from '../shared.jsx';

// Concrete Implementation: Vector Drawing
export class DrawTool extends BoardTool {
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
    const { isSelected, onResizeStart, drawingMode, onLinkStart, theme, isColumnCard, readOnly } = ctx;

    if (drawingMode && drawingMode.itemId === item.id
      && (!drawingMode.columnId || drawingMode.columnId === ctx.columnId)) {
      if (isColumnCard) return <div style={{ width: item.data.width, height: item.data.height, visibility: 'hidden' }} />;
      return null;
    }

    const scaleX = item.data.width / item.data.originalWidth;
    const scaleY = item.data.height / item.data.originalHeight;

    return (
      <div
        className={`relative transition-all pointer-events-none ${isSelected ? 'border-2 border-white shadow-lg bg-blue-50/30 dark:bg-blue-950/20' : 'border-2 border-transparent'}`}
        style={{ width: item.data.width, height: item.data.height }}
      >
        <svg className="w-full h-full overflow-visible pointer-events-none" viewBox={`0 0 ${item.data.originalWidth} ${item.data.originalHeight}`} preserveAspectRatio="none">
          {item.data.strokes.map(s => (
            <polyline
              key={s.id}
              points={strokePointsString(s)}
              fill="none"
              stroke={getAdaptiveColor(s.color, theme)}
              strokeWidth={(s.size || 4) / Math.max(scaleX, scaleY)}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pointer-events-auto cursor-pointer"
            />
          ))}
        </svg>

        {isSelected && onLinkStart && !readOnly && (
          <LinkButton onPointerDown={onLinkStart} item={item} />
        )}

        {!drawingMode && !isColumnCard && !readOnly && (
          <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(e) => onResizeStart(e, item)} />
        )}
      </div>
    );
  }
}
