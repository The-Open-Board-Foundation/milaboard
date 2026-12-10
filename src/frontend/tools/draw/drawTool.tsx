import type { PointerEvent } from 'react';
import type { DrawPoint, DrawStroke } from '../cardConfiguration';
import { Brush, Pen, Pencil } from 'lucide-react';


import { getAdaptiveColor, getDrawingColor } from '../../lib/colors';
import { getDefaultItemDimensions, getItemDimensions, getSafeItemDimension } from '../../../shared/domain/itemGeometry';
import { getAnnotationInnerScale } from '../../lib/annotationGeometry';
import DrawingStroke from '../../components/DrawingStroke';
import AttachedComments from '../../features/comments/AttachedComments';
import { createDrawingTargetSnapshot } from './drawingTargetSnapshot';

import { BoardTool } from '../BoardTool';
import { LinkButton, ResizeGrabber } from '../shared';
import { ICON_SIZE } from '../../lib/uiScale';
import type { CardProps, CardDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../cardConfiguration';

export const drawToolbar = { type: 'draw', label: 'Draw', icon: Pencil, draggable: false, action: 'draw', settingsGroup: 'actions' } as const;
export const sketchToolbar = { id: 'sketch', type: 'draw', label: 'Sketch', icon: Brush, iconClass: 'text-n-200', action: 'draw', available: true } as const;
export const drawSidebar: CardSidebarDefinition = {
  selected: slots => <>{slots.color}{slots.shared}</>,
  editing: slots => <>{slots.shared}{slots.color}{slots.formatting}</>
};

// Concrete Implementation: Vector Drawing
export class DrawTool extends BoardTool {
  constructor() {
    super('draw', 'Draw', <Pen size={ICON_SIZE.xl} />);
  }

  getInitialData() {
    const dimensions = getDefaultItemDimensions(this.type);
    return { strokes: [], ...dimensions, originalWidth: dimensions.width, originalHeight: dimensions.height };
  }

  onDoubleClick(item: ToolItem, ctx: ToolContext) {
    const toolData = item.data;
    const dimensions = getItemDimensions(item);
    const originalWidth = getSafeItemDimension(toolData.originalWidth, dimensions.width);
    const originalHeight = getSafeItemDimension(toolData.originalHeight, dimensions.height);
    const annotationScale = toolData.scaleStrokes === true ? getAnnotationInnerScale(toolData, dimensions.width) : null;
    // Annotation paths and widths share the same stored-coordinate scale.
    const worldStrokes = toolData.strokes.map((s: DrawStroke) => ({
      ...s,
      ...(annotationScale !== null ? { size: (s.size || 4) * annotationScale } : {}),
      points: s.points.map((p: DrawPoint) => ({
        ...p,
        x: (item.x ?? 0) + p.x * (annotationScale ?? (dimensions.width / originalWidth)),
        y: (item.y ?? 0) + p.y * (annotationScale ?? (dimensions.height / originalHeight))
      }))
    }));
    ctx.setDrawingMode?.({ tool: 'pen', itemId: item.id, strokes: worldStrokes,
      targetSnapshot: createDrawingTargetSnapshot(item, {
        origin: { x: item.x, y: item.y },
        size: dimensions
      }) });
  }

}

export function DrawCard({ item, ctx }: CardProps) {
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
    const borderClass = isColumnCard || scalesStrokes ? 'border' : 'border-2';
    const scaleX = dimensions.width / originalWidth;
    const scaleY = dimensions.height / originalHeight;

    return (
      <div
        className={`relative transition-all pointer-events-none ${borderClass} ${isSelected ? 'border-white shadow-lg bg-accent/10' : 'border-transparent'} ${isColumnCard && isSelected ? 'mila-card-selected' : ''}`}
        style={{ width: dimensions.width, height: dimensions.height, ...(isColumnCard ? { borderColor: 'var(--mila-card-border)' } : {}) }}
      >
        <svg className="w-full h-full overflow-visible pointer-events-none" viewBox={`0 0 ${originalWidth} ${originalHeight}`} preserveAspectRatio="none">
          {item.data.strokes.map((s: DrawStroke, index: number) => (
            <DrawingStroke
              key={s.id ?? index}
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
          <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(e: PointerEvent<HTMLDivElement>) => onResizeStart(e, item)} />
        )}
      </div>
    );
  }


function UnsortedDrawCard({ item, ctx }: CardProps) {
  const data = item.data || {};
  const width = data.originalWidth || data.width || 100;
  const height = data.originalHeight || data.height || 100;
  return <div className="relative p-2 select-none">
    <svg className="w-full max-h-32 pointer-events-none" viewBox={`0 0 ${width} ${height}`} style={{ aspectRatio: `${width} / ${height}` }} preserveAspectRatio="xMidYMid meet">
      {(data.strokes || []).map((stroke: DrawStroke, index: number) => <DrawingStroke key={stroke.id ?? index} stroke={stroke} color={getAdaptiveColor(stroke.color, ctx.theme)} />)}
    </svg>
    <AttachedComments item={item} ctx={ctx} />
  </div>;
}

export const drawCard: CardDefinition = { type: 'draw', component: DrawCard, unsortedComponent: UnsortedDrawCard, sidebar: drawSidebar, createTool: () => new DrawTool(), toolbar: drawToolbar, moreToolbars: [sketchToolbar] };
