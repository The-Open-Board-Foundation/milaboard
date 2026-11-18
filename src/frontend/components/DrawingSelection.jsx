import { useRef, useState } from 'react';
import DrawingStroke from './DrawingStroke.jsx';
import { strokeIntersectsMarquee, translateSelectedStrokes } from '../lib/drawingSelection.js';

export default function DrawingSelection({ mode, setMode, transform, adapt }) {
  const gesture = useRef(null);
  const [preview, setPreview] = useState(null);
  const selected = new Set(mode.selectedStrokeIds || []);
  const point = event => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left - transform.x) / transform.scale, y: (event.clientY - rect.top - transform.y) / transform.scale };
  };
  const updateSelection = ids => setMode(current => current?.tool === 'select' ? { ...current, selectedStrokeIds: ids } : current);
  const move = event => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const end = point(event);
    active.end = end;
    active.moves += 1;
    if (active.hit) setPreview({ dx: end.x - active.start.x, dy: end.y - active.start.y, ids: active.ids });
    else {
      const rect = { left: Math.min(active.start.x, end.x), top: Math.min(active.start.y, end.y), right: Math.max(active.start.x, end.x), bottom: Math.max(active.start.y, end.y) };
      const hits = mode.strokes.filter(s => strokeIntersectsMarquee(s, rect)).map(s => s.id);
      updateSelection(active.append ? [...new Set([...active.ids, ...hits])].filter(id => active.ids.includes(id) !== hits.includes(id)) : hits);
      setPreview({ rect });
    }
  };
  const end = (event, cancelled = false) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const finish = cancelled ? active.end : point(event);
    if (active.hit && !cancelled) {
      const dx = finish.x - active.start.x, dy = finish.y - active.start.y;
      setMode(current => {
        if (current?.tool !== 'select') return current;
        const strokes = Math.hypot(dx, dy) >= 1 ? translateSelectedStrokes(current.strokes, active.ids, dx, dy, true) : current.strokes;
        let ids = current.selectedStrokeIds || [];
        if (!cancelled && active.moves <= 2) ids = active.append ? ids.includes(active.hit) ? ids.filter(id => id !== active.hit) : [...ids, active.hit] : [active.hit];
        return { ...current, strokes, selectedStrokeIds: ids };
      });
    }
    gesture.current = null;
    if (!active.hit) setMode(current => current?.tool === 'select' ? {
      ...current,
      ...(cancelled ? { selectedStrokeIds: active.ids } : {}),
      selectionMarquee: false
    } : current);
    setPreview(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const strokes = preview?.ids ? translateSelectedStrokes(mode.strokes, preview.ids, preview.dx, preview.dy, true) : mode.strokes;
  return (
    <svg
      className="mila-drawing-selection absolute inset-0 z-50 h-full w-full touch-none"
      aria-label="Drawing selection"
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.preventDefault(); event.stopPropagation();
        if (gesture.current || event.isPrimary === false) return;
        const start = point(event);
        const hit = event.target instanceof Element ? event.target.closest('[data-drawing-stroke-id]')?.getAttribute('data-drawing-stroke-id') : null;
        const append = event.shiftKey || event.ctrlKey || event.metaKey;
        gesture.current = { pointerId: event.pointerId, start, end: start, hit, append, moves: 0, ids: hit ? selected.has(hit) ? [...selected] : [hit] : [...selected] };
        if (!hit && !append) updateSelection([]);
        if (!hit) setMode(current => current ? { ...current, selectionMarquee: true } : current);
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={move}
      onPointerUp={event => end(event)}
      onPointerCancel={event => end(event, true)}
      onLostPointerCapture={event => end(event, true)}
    >
      <g transform={`translate(${transform.x} ${transform.y}) scale(${transform.scale})`}>
        {strokes.map(stroke => <g key={stroke.id} pointerEvents="none">
          {selected.has(stroke.id) && <DrawingStroke stroke={{ ...stroke, size: (stroke.size || 4) + 2 }} color={adapt(stroke.color || '#334155')} className={`mila-drawing-selection-outline ${stroke.thinning ? 'ink' : ''}`} />}
          <DrawingStroke stroke={stroke} color={adapt(selected.has(stroke.id) && mode.customColorPreview || stroke.color || '#334155')} />
        </g>)}
        <g className="mila-drawing-selection-hits">
          {mode.strokes.map(stroke => <g key={stroke.id} data-drawing-stroke-id={stroke.id}>
            <DrawingStroke stroke={stroke} className={stroke.thinning ? 'ink' : 'fixed'} />
          </g>)}
        </g>
        {preview?.rect && <rect className="mila-drawing-selection-marquee" x={preview.rect.left} y={preview.rect.top} width={preview.rect.right - preview.rect.left} height={preview.rect.bottom - preview.rect.top} strokeWidth={1 / transform.scale} pointerEvents="none" />}
      </g>
    </svg>
  );
}
