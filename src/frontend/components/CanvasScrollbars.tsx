import { useCallback, useRef } from 'react';

type Axis = 'x' | 'y';

type CanvasScrollbarsProps = {
  transform: { x: number; y: number; scale: number };
  documentSize: { width: number; height: number } | null;
  documentOrigin?: { x: number; y: number };
  viewportSize: { width: number; height: number };
  interfaceScale: number;
  onPanBy: (dx: number, dy: number) => void;
};

const MIN_THUMB_PX = 32;

// Scroll range along one axis. The range always includes the current offset,
// so the thumb stays on the track when the user pans past the content.
const getRange = (offset: number, origin: number, content: number, viewport: number) => {
  const low = Math.min(origin, offset);
  const high = Math.max(content, offset + viewport);
  return { low, span: Math.max(1, high - low) };
};

export default function CanvasScrollbars({ transform, documentSize, documentOrigin = { x: 0, y: 0 }, viewportSize, interfaceScale, onPanBy }: CanvasScrollbarsProps) {
  const dragRef = useRef<{ axis: Axis; lastPointer: number; ratio: number } | null>(null);
  const valid = documentSize && viewportSize.width > 0 && viewportSize.height > 0;
  const zoom = transform.scale / interfaceScale;
  const metrics = (axis: Axis) => {
    const viewport = axis === 'x' ? viewportSize.width : viewportSize.height;
    const content = (axis === 'x' ? documentSize?.width ?? 0 : documentSize?.height ?? 0) * zoom;
    const offset = axis === 'x' ? -transform.x : -transform.y;
    const { low, span } = getRange(offset, (axis === 'x' ? documentOrigin.x : documentOrigin.y) * zoom, content, viewport);
    const thumb = Math.min(viewport, Math.max(MIN_THUMB_PX, viewport * viewport / span));
    const travel = viewport - thumb;
    const position = travel * (offset - low) / Math.max(1, span - viewport);
    return { viewport, span, thumb, position: Math.min(travel, Math.max(0, position)), needed: span - viewport > 1 };
  };

  const x = metrics('x');
  const y = metrics('y');

  const onThumbPointerDown = useCallback((axis: Axis, event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const m = axis === 'x' ? x : y;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      axis,
      lastPointer: axis === 'x' ? event.clientX : event.clientY,
      ratio: (m.span - m.viewport) / Math.max(1, m.viewport - m.thumb)
    };
  }, [x, y]);

  const onThumbPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const pointer = drag.axis === 'x' ? event.clientX : event.clientY;
    const delta = (pointer - drag.lastPointer) * drag.ratio;
    drag.lastPointer = pointer;
    onPanBy(drag.axis === 'x' ? delta : 0, drag.axis === 'y' ? delta : 0);
  }, [onPanBy]);

  const onThumbPointerUp = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }, []);

  if (!valid) return null;

  const stopBoardEvents = (event: React.SyntheticEvent) => event.stopPropagation();

  return (
    <>
      {x.needed && (
        <div className="mila-canvas-scrollbar mila-canvas-scrollbar-x z-bar" onPointerDown={stopBoardEvents} onDoubleClick={stopBoardEvents} onContextMenu={stopBoardEvents}>
          <div
            className="mila-canvas-scrollbar-thumb"
            style={{ width: x.thumb, transform: `translateX(${x.position}px)` }}
            onPointerDown={event => onThumbPointerDown('x', event)}
            onPointerMove={onThumbPointerMove}
            onPointerUp={onThumbPointerUp}
            onPointerCancel={onThumbPointerUp}
          />
        </div>
      )}
      {y.needed && (
        <div className="mila-canvas-scrollbar mila-canvas-scrollbar-y z-bar" onPointerDown={stopBoardEvents} onDoubleClick={stopBoardEvents} onContextMenu={stopBoardEvents}>
          <div
            className="mila-canvas-scrollbar-thumb"
            style={{ height: y.thumb, transform: `translateY(${y.position}px)` }}
            onPointerDown={event => onThumbPointerDown('y', event)}
            onPointerMove={onThumbPointerMove}
            onPointerUp={onThumbPointerUp}
            onPointerCancel={onThumbPointerUp}
          />
        </div>
      )}
    </>
  );
}
