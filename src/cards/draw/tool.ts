import { createElement, Fragment } from 'react';
import type { DrawPoint, DrawStroke } from '../../frontend/tools/cardConfiguration';
import { Brush, Pen } from 'lucide-react';
import { getDefaultItemDimensions, getItemDimensions, getSafeItemDimension } from '../../shared/domain/itemGeometry';
import { getAnnotationInnerScale } from '../../frontend/lib/annotationGeometry';
import { createDrawingTargetSnapshot } from './drawingTargetSnapshot';
import { BoardTool } from '../../frontend/tools/BoardTool';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import type { CardDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../../frontend/tools/cardConfiguration';
import SketchCard from './SketchCard';
import { DrawCard, UnsortedDrawCard } from './drawViews';


export const sketchToolbar = { id: 'sketch', label: 'Sketch', icon: Brush, createData: () => ({ sketch: true, strokes: [], width: 338, height: 208, originalWidth: 336, originalHeight: 206, scaleStrokes: true }) } as const;

export const drawSidebar: CardSidebarDefinition = {
  selected: slots => createElement(Fragment, null, slots.color, slots.shared),
  editing: slots => createElement(Fragment, null, slots.shared, slots.color, slots.formatting)
};

// Concrete Implementation: Vector Drawing
export class DrawTool extends BoardTool {
  constructor() {
    super('draw', 'Draw', createElement(Pen, { size: ICON_SIZE.xl }));
  }

  getInitialData() {
    const dimensions = getDefaultItemDimensions(this.type);
    return { strokes: [], ...dimensions, originalWidth: dimensions.width, originalHeight: dimensions.height };
  }

  onDoubleClick(item: ToolItem, ctx: ToolContext) {
    if (item.data.sketch === true) {
      if (!ctx.readOnly && !item.data.locked) ctx.setEditing?.(true);
      return;
    }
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

export const drawCard: CardDefinition = { type: 'draw', component: props => createElement(props.item.data.sketch === true ? SketchCard : DrawCard, props), unsortedComponent: props => createElement(props.item.data.sketch === true ? SketchCard : UnsortedDrawCard, props), sidebar: drawSidebar, createTool: () => new DrawTool(), toolbar: [sketchToolbar] };
