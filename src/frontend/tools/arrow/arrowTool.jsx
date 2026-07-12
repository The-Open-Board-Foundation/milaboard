import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Link2, LayoutTemplate, Menu, Pen, Rows3, Trash2, Type } from 'lucide-react';
import { AutoResizingTextarea } from '../../components/AutoResizingTextarea.jsx';
import { api } from '../../lib/api.js';
import { createId } from '../../../shared/id.js';
import { GRID_SIZE } from '../../lib/grid.js';
import { getBoxIntersection } from '../../lib/geometry.js';
import { getAdaptiveColor, DEFAULT_BOARD_COLOR } from '../../lib/colors.js';
import { getBoardIcon } from '../../lib/boardOptions.js';
import { strokePointsString } from '../../lib/strokes.js';
import { BoardTool, LinkButton, ResizeGrabber } from '../shared.jsx';

// Concrete Implementation: Connection Arrow
export class ArrowTool extends BoardTool {
  constructor() {
    super('arrow', 'Arrow', <ArrowUpRight size={20} />);
  }
  isDraggable = false;

  getInitialData() {
    return { startId: null, startPoint: null, endId: null, endPoint: null, cpOffset: { x: 0, y: 0 } };
  }

  render(item, ctx) {
    const { itemById, isSelected, onArrowCurveStart, onArrowAnchorStart, onArrowMoveStart, theme } = ctx;
    const startItem = itemById.get(item.data.startId);
    const endItem = itemById.get(item.data.endId);
    const startPoint = item.data.startPoint;
    const endPoint = item.data.endPoint;

    if ((!startItem && !startPoint) || (!endItem && !endPoint)) return null;

    const w1 = startItem?.data.width || GRID_SIZE * 5;
    const h1 = startItem?.data.height || GRID_SIZE * 5;
    const cx1 = startItem ? startItem.x + w1 / 2 : startPoint.x;
    const cy1 = startItem ? startItem.y + h1 / 2 : startPoint.y;

    const w2 = endItem?.data.width || GRID_SIZE * 5;
    const h2 = endItem?.data.height || GRID_SIZE * 5;
    const cx2 = endItem ? endItem.x + w2 / 2 : endPoint.x;
    const cy2 = endItem ? endItem.y + h2 / 2 : endPoint.y;

    const mx = (cx1 + cx2) / 2;
    const my = (cy1 + cy2) / 2;
    const cpx = mx + (item.data.cpOffset?.x || 0);
    const cpy = my + (item.data.cpOffset?.y || 0);

    const p1 = startItem ? getBoxIntersection(cx1, cy1, cpx, cpy, startItem.x, startItem.y, w1, h1, 6) : { x: cx1, y: cy1 };
    const p2 = endItem ? getBoxIntersection(cx2, cy2, cpx, cpy, endItem.x, endItem.y, w2, h2, 6) : { x: cx2, y: cy2 };
    const startHandle = { x: cx1, y: cy1 };
    const endHandle = { x: cx2, y: cy2 };
    const curveHandle = {
      x: (p1.x + 2 * cpx + p2.x) / 4,
      y: (p1.y + 2 * cpy + p2.y) / 4
    };
    const canMoveLine = !startItem && !endItem;

    // Offset relative to our wrapper bounds to prevent container clipping
    const ox = item.x;
    const oy = item.y;

    const pathD = `M ${p1.x - ox},${p1.y - oy} Q ${cpx - ox},${cpy - oy} ${p2.x - ox},${p2.y - oy}`;

    return (
      <div className="absolute top-0 left-0 overflow-visible pointer-events-none" style={{ width: 0, height: 0 }}>
        <svg className="overflow-visible pointer-events-none" style={{ position: 'absolute', top: 0, left: 0, width: 1, height: 1 }}>
          <defs>
            <marker id={`arrowhead-${item.id}`} markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill="#a8a8a8" />
            </marker>
            <marker id={`arrowhead-sel-${item.id}`} markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill="#3b82f6" />
            </marker>
          </defs>
          {/* Thicker invisible path for easy clicking */}
          <path
            d={pathD}
            fill="none"
            stroke="transparent"
            strokeWidth="20"
            className={`pointer-events-auto ${canMoveLine ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
            onPointerDown={canMoveLine ? (e) => onArrowMoveStart(e, item) : undefined}
          />
          <path
            d={pathD}
            fill="none"
            stroke={isSelected ? "#7aa2ff" : "#a8a8a8"}
            strokeWidth="2"
            markerEnd={`url(#arrowhead-${isSelected ? 'sel-' : ''}${item.id})`}
            className="pointer-events-none"
          />
        </svg>

        {isSelected && (
          <>
            <div
              className="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 bg-white border-2 border-blue-500 rounded-full cursor-grab active:cursor-grabbing pointer-events-auto z-50 shadow-sm"
              style={{ left: startHandle.x - ox, top: startHandle.y - oy }}
              onPointerDown={(e) => onArrowAnchorStart(e, item, 'start')}
            />
            <div
              className="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 bg-white border-2 border-blue-500 rounded-full cursor-grab active:cursor-grabbing pointer-events-auto z-50 shadow-sm"
              style={{ left: endHandle.x - ox, top: endHandle.y - oy }}
              onPointerDown={(e) => onArrowAnchorStart(e, item, 'end')}
            />
          </>
        )}

        {/* Curve Control Point */}
        {isSelected && (
          <div
            className="absolute w-3 h-3 bg-white border-2 border-blue-500 rounded-full cursor-grab active:cursor-grabbing pointer-events-auto z-50 shadow-sm"
            style={{ left: curveHandle.x - ox - 6, top: curveHandle.y - oy - 6 }}
            onPointerDown={(e) => onArrowCurveStart(e, item)}
          />
        )}
      </div>
    );
  }
}

