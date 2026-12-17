import type { PointerEvent } from 'react';
import type { DrawStroke } from '../../frontend/tools/cardConfiguration';
import { getAdaptiveColor, getDrawingColor } from '../../frontend/lib/colors';
import { getItemDimensions, getSafeItemDimension } from '../../shared/domain/itemGeometry';
import DrawingStroke from '../../frontend/components/DrawingStroke';
import AttachedComments from '../../frontend/features/comments/AttachedComments';
import { LinkButton, ResizeGrabber } from '../../frontend/tools/shared';
import type { CardProps } from '../../frontend/tools/cardConfiguration';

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

export function UnsortedDrawCard({ item, ctx }: CardProps) {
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
