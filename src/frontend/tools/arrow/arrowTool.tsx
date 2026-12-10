import { cardCapabilities } from '../cardCapabilities';
import { ArrowUpRight } from 'lucide-react';

import { GRID_SIZE } from '../../lib/grid';
import { getItemDimensions as getSavedItemDimensions } from '../../lib/geometry';

import { BoardTool } from '../BoardTool';
import { getLineStyle } from '../../../shared/domain/lineStyle';
import { getLineControlPoint } from '../../../shared/domain/lineCurve';
import { resolveLineEndpoint } from '../../../shared/domain/lineEndpoints';
import LineLabel from '../../features/lines/LineLabel';
import { getVisibleLineGeometry, lineTargetRect } from '../../features/lines/lineGeometry';
import { ICON_SIZE } from '../../lib/uiScale';
import type { CardPointerEvent, CardProps, CardDefinition, CardSidebarDefinition, ToolContext, ToolItem, ItemData } from '../cardConfiguration';

export { default as LineToolbar } from '../../features/lines/LineToolbar';

export const arrowToolbar = { type: 'arrow', label: 'Line', icon: ArrowUpRight, draggable: true, bareIcon: true } as const;
export const arrowSidebar: CardSidebarDefinition = { selected: slots => slots.extra, editing: slots => slots.extra };

// Concrete Implementation: Connection Arrow
export class ArrowTool extends BoardTool {
  constructor() {
    super('arrow', 'Arrow', <ArrowUpRight size={ICON_SIZE.xl} />);
  }

  getInitialData() {
    return { startId: null as string | null, startPoint: null as { x: number; y: number } | null, endId: null as string | null, endPoint: null as { x: number; y: number } | null, cpOffset: { x: 0, y: 0 } };
  }

}

const positiveScaleOr1 = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1);

const getLineMarkerSize = (weight: number) => {
  if (weight <= 1) return 8 / weight;
  return (weight <= 2 ? 10 : 13) / weight;
};

const getLineMinLength = (line: { startArrow?: unknown; endArrow?: unknown }) => {
  if (line.startArrow && line.endArrow) return 15;
  return line.startArrow || line.endArrow ? 10 : 1;
};

const isLineEndVisible = (endItem: any, endPoint: unknown) => !endItem?.connectionHidden && Boolean(endItem || endPoint);

const resolveArrowEnd = (endItem: any, anchor: any, endPoint: any, getItemDimensions: any) => {
  const dimensions = endItem ? getItemDimensions(endItem, GRID_SIZE * 5) : null;
  const resolved = resolveLineEndpoint(endItem, dimensions, anchor, endPoint);
  if (!resolved) return null;
  return { x: resolved.x, y: resolved.y, rect: anchor ? null : lineTargetRect(endItem, dimensions) };
};

export function ArrowCard({ item, ctx }: CardProps) {
  const renderLinePaths = () => (
    <svg className="overflow-visible pointer-events-none" style={{ position: 'absolute', top: 0, left: 0, width: 1, height: 1 }}>
      <defs>
        {['start', 'end'].map(edge => {
          const arrow = edge === 'start' ? line.startArrow : line.endArrow;
          return <marker key={edge} id={`line-${edge}-${item.id}`} viewBox={arrow ? `0 0 ${markerSize} ${markerSize}` : '0 0 2 2'}
            refX={arrow ? (edge === 'start' ? 1 : markerSize - 1) : 0.7} refY={arrow ? markerSize / 2 : 1}
            markerWidth={arrow ? markerSize : 1} markerHeight={arrow ? markerSize : 1} orient="auto" markerUnits="strokeWidth" fill={color}>
            {arrow ? <path d={edge === 'start' ? `M${markerSize},0 L0,${markerSize / 2} L${markerSize},${markerSize} z` : `M0,0 L${markerSize},${markerSize / 2} L0,${markerSize} z`} /> : <circle cx="1" cy="1" r="1" />}
          </marker>;
        })}
      </defs>
      {/* Thicker invisible path for easy clicking */}
      <path
        d={pathD}
        fill="none"
        stroke="transparent"
        strokeWidth={20 / scale}
        className={`pointer-events-auto ${canMoveLine ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
        onPointerDown={canMoveLine && !readOnly && !locked ? (e) => onArrowMoveStart?.(e, item) : undefined}
        onDoubleClick={event => {
          event.stopPropagation();
          if (!readOnly && !item.data?.locked) updateItemData?.(item.id, (data: ItemData) => { const next: ItemData = { ...data, cpOffset: { x: 0, y: 0 } }; delete next.lineCurve; return next; });
        }}
      />
      <path
        d={pathD}
        fill="none"
        stroke={color}
        strokeWidth={weight}
        strokeDasharray={line.dashed ? `${dashLength}, ${dashLength}` : undefined}
        markerStart={`url(#line-start-${item.id})`}
        markerEnd={`url(#line-end-${item.id})`}
        className="pointer-events-none"
      />
    </svg>
  );
  const renderAddLabelControl = () => (
    isSelected && !readOnly && !locked && !line.labelVisible && !isEditing && (
      <div className="absolute z-float" style={{
        left: curveHandle.x - ox, top: curveHandle.y - oy, width: 0, height: 0,
        transform: `scale(${inverseCanvasScale})`, transformOrigin: 'top left'
      }}>
        <button type="button" aria-label="Adjust line curve"
          className="absolute pointer-events-auto cursor-grab active:cursor-grabbing"
          style={{ left: 0, top: 0, width: 30 * scale, height: 30 * scale, padding: 0,
            border: 0, borderRadius: '50%', background: 'transparent', transform: 'translate(-50%, -50%)' }}
          onPointerDown={(event) => onArrowCurveStart?.(event, item, curveDrag)}>
          <span aria-hidden="true" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ width: 8, height: 8, boxSizing: 'border-box', border: '1px solid var(--mila-n-700)', background: 'var(--mila-white)', pointerEvents: 'none' }} />
        </button>
      </div>
    )
  );

    const { itemById, getItemDimensions = getSavedItemDimensions, isSelected, isEditing, setEditing, updateItemData, interfaceScale = 1, transform, onArrowCurveStart, onArrowAnchorStart, onArrowMoveStart, readOnly } = ctx;
    const locked = item.data?.locked === true;
    const line = getLineStyle(item.data);
    const color = line.color || 'var(--mila-line-default)';
    const scale = positiveScaleOr1(interfaceScale);
    const canvasScale = positiveScaleOr1(transform?.scale);
    const inverseCanvasScale = 1 / canvasScale;
    const weight = line.weight;
    const dashLength = 5 / scale;
    const markerSize = getLineMarkerSize(line.weight);
    const startItem = itemById?.get(item.data.startId);
    const endItem = itemById?.get(item.data.endId);
    const startPoint = item.data.startPoint;
    const endPoint = item.data.endPoint;

    if (!isLineEndVisible(startItem, startPoint) || !isLineEndVisible(endItem, endPoint)) return null;

    const resolvedStart = resolveArrowEnd(startItem, item.data.startAnchor, startPoint, getItemDimensions);
    if (!resolvedStart) return null;
    const { x: cx1, y: cy1, rect: startRect } = resolvedStart;

    const resolvedEnd = resolveArrowEnd(endItem, item.data.endAnchor, endPoint, getItemDimensions);
    if (!resolvedEnd) return null;
    const { x: cx2, y: cy2, rect: endRect } = resolvedEnd;

    const geometry = getVisibleLineGeometry({
      start: { x: cx1, y: cy1 }, end: { x: cx2, y: cy2 },
      lineControl: getLineControlPoint(item.data, { x: cx1, y: cy1 }, { x: cx2, y: cy2 }),
      startRect, endRect,
      minLength: getLineMinLength(line)
    });
    if (!geometry) return null;
    const { start: p1, end: p2, control, handle: curveHandle } = geometry;
    const straight = getVisibleLineGeometry({
      start: { x: cx1, y: cy1 }, end: { x: cx2, y: cy2 },
      startRect, endRect
    });
    const curveDrag = { handle: curveHandle, straightHandle: straight?.handle || curveHandle,
      start: { x: cx1, y: cy1 }, end: { x: cx2, y: cy2 } };
    const startHandle = { x: cx1, y: cy1 };
    const endHandle = { x: cx2, y: cy2 };
    const canMoveLine = !locked && !startItem && !endItem;

    // Offset relative to our wrapper bounds to prevent container clipping
    const ox = item.x ?? 0;
    const oy = item.y ?? 0;

    const pathD = `M ${p1.x - ox},${p1.y - oy} Q ${control.x - ox},${control.y - oy} ${p2.x - ox},${p2.y - oy}`;

    return (
      <div className="absolute top-0 left-0 overflow-visible pointer-events-none" style={{ width: 0, height: 0 }}>
        {renderLinePaths()}

        <LineLabel key={`${item.id}:${isEditing ? 'editing' : 'view'}`} line={line} item={item} locked={locked} x={curveHandle.x - ox} y={curveHandle.y - oy}
          editing={isEditing} selected={isSelected} readOnly={readOnly} onEdit={setEditing} onFinish={() => setEditing?.(false)}
          onChange={updateItemData} onDrag={(event: CardPointerEvent, draggedItem: ToolItem) => onArrowCurveStart?.(event, draggedItem, curveDrag)} />
        {isSelected && !readOnly && (
          <>
            {[
              { edge: 'start', point: startHandle },
              { edge: 'end', point: endHandle }
            ].map(({ edge, point }: { edge: string; point: { x: number; y: number } }) => (
              <div key={edge} className="absolute z-float" style={{
                left: point.x - ox, top: point.y - oy, width: 0, height: 0,
                transform: `scale(${inverseCanvasScale})`, transformOrigin: 'top left'
              }}>
                {locked ? <span aria-hidden="true" className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={{ left: 0, top: 0, width: 8, height: 8, boxSizing: 'border-box', border: '1px solid var(--mila-n-700)', background: 'var(--mila-white)', pointerEvents: 'none' }} />
                  : <button type="button" aria-label={`Move line ${edge} endpoint`}
                  className="absolute pointer-events-auto cursor-grab active:cursor-grabbing"
                  style={{ left: 0, top: 0, width: 30 * scale, height: 30 * scale, padding: 0,
                    border: 0, borderRadius: '50%', background: 'transparent', transform: 'translate(-50%, -50%)' }}
                  onPointerDown={(event) => onArrowAnchorStart?.(event, item, edge, curveDrag)}>
                  <span aria-hidden="true" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
                    style={{ width: 8, height: 8, boxSizing: 'border-box', border: '1px solid var(--mila-n-700)', background: 'var(--mila-white)', pointerEvents: 'none' }} />
                </button>}
              </div>
            ))}
          </>
        )}

        {/* Curve Control Point */}
        {renderAddLabelControl()}
      </div>
    );
  }


export const arrowCard: CardDefinition = { type: 'arrow', capabilities: cardCapabilities.arrow, component: ArrowCard, sidebar: arrowSidebar, createTool: () => new ArrowTool(), toolbar: arrowToolbar, hidden: true };
