import { useRef, useState } from 'react';
import DrawingStroke from './DrawingStroke';

export default function DrawingEraser({ mode, onErase, transform, adapt }: any) {
  const pointerId = useRef<any>(null);
  const erasedIds = useRef(new Set<any>());
  const [hoveredId, setHoveredId] = useState(null);
  const hit = (event: any) => {
    const node = document.elementsFromPoint(event.clientX, event.clientY)
      .find(element => element.closest('[data-eraser-stroke-id]'));
    const id = node?.closest('[data-eraser-stroke-id]')?.getAttribute('data-eraser-stroke-id');
    return mode.strokes.find((stroke: any) => stroke.id === id);
  };
  const erase = (event: any) => {
    setHoveredId(null);
    const stroke = hit(event);
    if (!stroke || erasedIds.current.has(stroke.id)) return;
    erasedIds.current.add(stroke.id);
    onErase([stroke]);
  };
  const finish = (event: any) => {
    if (pointerId.current !== null && pointerId.current !== event.pointerId) return;
    event.stopPropagation();
    pointerId.current = null;
    erasedIds.current.clear();
    setHoveredId(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return (
    <svg
      className="mila-drawing-eraser absolute inset-0 z-float h-full w-full touch-none"
      aria-label="Drawing eraser"
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.preventDefault(); event.stopPropagation();
        if (pointerId.current !== null || event.isPrimary === false) return;
        pointerId.current = event.pointerId;
        erasedIds.current.clear();
        event.currentTarget.setPointerCapture(event.pointerId);
        erase(event);
      }}
      onPointerMove={event => {
        event.stopPropagation();
        if (pointerId.current !== null && pointerId.current !== event.pointerId) return;
        if (event.buttons === 1) erase(event);
        else setHoveredId(['mouse', 'pen'].includes(event.pointerType) ? hit(event)?.id || null : null);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onPointerLeave={() => setHoveredId(null)}
    >
      <g transform={`translate(${transform.x} ${transform.y}) scale(${transform.scale})`}>
        {mode.strokes.map((stroke: any) => <g key={stroke.id}>
          <g data-eraser-stroke-id={stroke.id}>
            <DrawingStroke stroke={stroke} color={adapt(stroke.color || '#334155')} className={stroke.thinning ? 'mila-drawing-eraser-ink' : 'mila-drawing-eraser-fixed'} />
          </g>
          {hoveredId === stroke.id && <g pointerEvents="none">
            <DrawingStroke stroke={{ ...stroke, size: (stroke.size || 4) + 2 }} color={adapt(stroke.color || '#334155')} className={`mila-drawing-eraser-outline ${stroke.thinning ? 'ink' : ''}`} />
            <DrawingStroke stroke={stroke} color={adapt(stroke.color || '#334155')} />
          </g>}
        </g>)}
      </g>
    </svg>
  );
}
