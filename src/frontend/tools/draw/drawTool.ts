import { createElement, Fragment } from 'react';
import type { DrawPoint, DrawStroke } from '../cardConfiguration';
import { Brush, Pen, Pencil } from 'lucide-react';
import { getDefaultItemDimensions, getItemDimensions, getSafeItemDimension } from '../../../shared/domain/itemGeometry';
import { getAnnotationInnerScale } from '../../lib/annotationGeometry';
import { createDrawingTargetSnapshot } from './drawingTargetSnapshot';
import { BoardTool } from '../BoardTool';
import { ICON_SIZE } from '../../lib/uiScale';
import type { CardDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../cardConfiguration';
import { DrawCard, UnsortedDrawCard } from './drawViews';

export const drawToolbar = { type: 'draw', label: 'Draw', icon: Pencil, draggable: false, action: 'draw', settingsGroup: 'actions' } as const;

export const sketchToolbar = { id: 'sketch', type: 'draw', label: 'Sketch', icon: Brush, iconClass: 'text-n-200', action: 'draw', available: true } as const;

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

export const drawCard: CardDefinition = { type: 'draw', component: DrawCard, unsortedComponent: UnsortedDrawCard, sidebar: drawSidebar, createTool: () => new DrawTool(), toolbar: drawToolbar, moreToolbars: [sketchToolbar] };
