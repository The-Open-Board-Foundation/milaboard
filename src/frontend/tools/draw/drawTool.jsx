import { Pen } from 'lucide-react';

import { getDrawingColor } from '../../lib/colors.js';
import { getDefaultItemDimensions, getItemDimensions, getSafeItemDimension } from '../../../shared/domain/itemGeometry.js';
import { getAnnotationInnerScale } from '../../lib/annotationGeometry.js';
import DrawingStroke from '../../components/DrawingStroke.jsx';
import AttachedComments from '../../features/comments/AttachedComments.jsx';
import { createDrawingTargetSnapshot } from './drawingTargetSnapshot.js';

import { BoardTool } from '../BoardTool.js';
import { LinkButton, ResizeGrabber } from '../shared.jsx';

// Concrete Implementation: Vector Drawing
export class DrawTool extends BoardTool {
  constructor() {
    super('draw', 'Draw', <Pen size={20} />);
  }

  getInitialData() {
    const dimensions = getDefaultItemDimensions(this.type);
    return { strokes: [], ...dimensions, originalWidth: dimensions.width, originalHeight: dimensions.height };
  }

  onDoubleClick(item, ctx) {
    const toolData = item.data;
    const dimensions = getItemDimensions(item);
    const originalWidth = getSafeItemDimension(toolData.originalWidth, dimensions.width);
    const originalHeight = getSafeItemDimension(toolData.originalHeight, dimensions.height);
    const annotationScale = toolData.scaleStrokes === true ? getAnnotationInnerScale(toolData, dimensions.width) : null;
    // Annotation paths and widths share the same stored-coordinate scale.
    const worldStrokes = toolData.strokes.map(s => ({
      ...s,
      ...(annotationScale !== null ? { size: (s.size || 4) * annotationScale } : {}),
      points: s.points.map(p => ({
        ...p,
        x: item.x + p.x * (annotationScale ?? (dimensions.width / originalWidth)),
        y: item.y + p.y * (annotationScale ?? (dimensions.height / originalHeight))
      }))
    }));
    ctx.setDrawingMode({ tool: 'pen', itemId: item.id, strokes: worldStrokes,
      targetSnapshot: createDrawingTargetSnapshot(item, {
        origin: { x: item.x, y: item.y },
        size: dimensions
      }) });
  }

  render(item, ctx) {
    const { isSelected, onResizeStart, drawingMode, onLinkStart, theme, isColumnCard, readOnly } = ctx;
    const dimensions = getItemDimensions(item);
    const originalWidth = getSafeItemDimension(item.data.originalWidth, dimensions.width);
    const originalHeight = getSafeItemDimension(item.data.originalHeight, dimensions.height);

    if (drawingMode && drawingMode.itemId === item.id
      && (!drawingMode.columnId || drawingMode.columnId === ctx.columnId)) {
      if (isColumnCard) return <div style={{ width: dimensions.width, height: dimensions.height, visibility: 'hidden' }} />;
      return null;
    }

    const scalesStrokes = item.data.scaleStrokes === true;
    const borderClass = scalesStrokes ? 'border' : 'border-2';
    const scaleX = dimensions.width / originalWidth;
    const scaleY = dimensions.height / originalHeight;

    return (
      <div
        className={`relative transition-all pointer-events-none ${borderClass} ${isSelected ? 'border-white shadow-lg bg-blue-50/30 dark:bg-blue-950/20' : 'border-transparent'}`}
        style={{ width: dimensions.width, height: dimensions.height }}
      >
        <svg className="w-full h-full overflow-visible pointer-events-none" viewBox={`0 0 ${originalWidth} ${originalHeight}`} preserveAspectRatio="none">
          {item.data.strokes.map(s => (
            <DrawingStroke
              key={s.id}
              stroke={s}
              color={getDrawingColor(s.color, theme)}
              scaleCompensation={scalesStrokes ? 1 : 1 / Math.max(scaleX, scaleY)}
              className="pointer-events-auto cursor-pointer"
            />
          ))}
        </svg>

        <AttachedComments item={item} ctx={ctx} />
        {isSelected && onLinkStart && !readOnly && (
          <LinkButton onPointerDown={onLinkStart} item={item} />
        )}

        {!drawingMode && !isColumnCard && !readOnly && onResizeStart && (
          <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(e) => onResizeStart(e, item)} />
        )}
      </div>
    );
  }
}
