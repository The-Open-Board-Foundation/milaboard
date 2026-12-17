import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Pencil, Undo2 } from 'lucide-react';
import { createId } from '../../shared/id';
import { appendDrawingPoint, createDrawingStroke, getDrawingPressure } from '../../shared/domain/drawingStrokes';
import { getItemDimensions, getSafeItemDimension } from '../../shared/domain/itemGeometry';
import { COLUMN_SKETCH_PADDING, getColumnSketchDimensions } from '../../shared/domain/columnCardGeometry';
import { MAX_ITEM_DATA_BYTES } from '../../shared/domain/limits';
import { validateItemData } from '../../shared/domain/itemValidation';
import DrawingStroke from '../../frontend/components/DrawingStroke';
import AttachedComments from '../../frontend/features/comments/AttachedComments';
import { DEFAULT_INK_COLOR } from '../../frontend/lib/colors';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import type { CardProps, DrawStroke, ItemData } from '../../frontend/tools/cardConfiguration';
import { getSetEditing, getUpdateItemData } from '../../frontend/tools/toolContext';
import { ResizeGrabber } from '../../frontend/tools/shared';

type SketchStroke = NonNullable<ReturnType<typeof createDrawingStroke>>;
type Gesture = { pointerId: number; stroke: SketchStroke; outside: boolean };
const MAX_POINTS_PER_STROKE = 4000;
const readStrokes = (data: ItemData): DrawStroke[] => Array.isArray(data.strokes) ? data.strokes : [];

export default function SketchCard({ item, ctx }: CardProps) {
  const viewRef = useRef<SVGSVGElement>(null);
  const editTriggerRef = useRef<HTMLButtonElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const busyRef = useRef(false);
  const [preview, setPreview] = useState<SketchStroke | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const editing = Boolean(ctx.isEditing && !ctx.readOnly && !item.data.locked);
  const dimensions = ctx.getItemDimensions?.(item) || getItemDimensions(item);
  const columnDimensions = ctx.isColumnCard && ctx.availableWidth
    ? getColumnSketchDimensions(item.data, ctx.availableWidth) : null;
  const originalWidth = getSafeItemDimension(item.data.originalWidth, dimensions.width);
  const originalHeight = getSafeItemDimension(item.data.originalHeight, dimensions.height);
  const strokes = readStrokes(item.data);
  const setEditing = getSetEditing(ctx);

  useEffect(() => {
    if (editing) viewRef.current?.focus({ preventScroll: true });
    return () => { gestureRef.current = null; };
  }, [editing, item.id]);

  const updateStrokes = async (change: (current: DrawStroke[]) => DrawStroke[]) => {
    if (busyRef.current || !editing) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      let validationError = false;
      const saved: unknown = await getUpdateItemData(ctx)(item.id, current => {
        if (current.sketch !== true || current.locked) return current;
        const currentStrokes = readStrokes(current);
        const nextStrokes = change(currentStrokes);
        if (nextStrokes === currentStrokes) return current;
        const next = { ...current, strokes: nextStrokes };
        const bytes = new TextEncoder().encode(JSON.stringify(next)).byteLength;
        if (bytes > MAX_ITEM_DATA_BYTES || validateItemData({ ...item, data: next }, { nested: ctx.isColumnCard })) {
          validationError = true;
          return current;
        }
        return next;
      });
      if (validationError) setError('This sketch reached its drawing limit.');
      else if (saved === false) setError('The sketch could not be saved.');
    } catch (issue) {
      setError(issue instanceof RangeError ? 'This sketch reached its drawing limit.' : 'The sketch could not be saved.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const locate = (event: PointerEvent<SVGSVGElement> | globalThis.PointerEvent, svg: SVGSVGElement) => {
    const rect = svg.getBoundingClientRect();
    const scaleX = rect.width / originalWidth;
    const scaleY = rect.height / originalHeight;
    const fitScale = Math.min(scaleX, scaleY);
    const x = columnDimensions
      ? (event.clientX - rect.left - (rect.width - originalWidth * fitScale) / 2) / fitScale
      : (event.clientX - rect.left) / scaleX;
    const y = columnDimensions
      ? (event.clientY - rect.top - (rect.height - originalHeight * fitScale) / 2) / fitScale
      : (event.clientY - rect.top) / scaleY;
    return {
      point: { x: Math.min(originalWidth, Math.max(0, x)), y: Math.min(originalHeight, Math.max(0, y)), pressure: getDrawingPressure(event) },
      outside: !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > originalWidth || y > originalHeight
    };
  };

  const startStroke = (event: PointerEvent<SVGSVGElement>) => {
    if (!editing || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (busyRef.current || gestureRef.current) return;
    const { point, outside } = locate(event, event.currentTarget);
    if (outside) return;
    const stroke = createDrawingStroke({ id: createId(), point, color: DEFAULT_INK_COLOR, strokeSize: 4 });
    if (!stroke) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gestureRef.current = { pointerId: event.pointerId, stroke, outside: false };
    setError('');
    setPreview(stroke);
  };

  const moveStroke = (event: PointerEvent<SVGSVGElement>) => {
    const active = gestureRef.current;
    if (!editing || !active || active.pointerId !== event.pointerId || active.outside) return;
    const events = event.nativeEvent.getCoalescedEvents?.();
    for (const pointEvent of events?.length ? events : [event]) {
      if (active.stroke.points.length >= MAX_POINTS_PER_STROKE) break;
      const { point, outside } = locate(pointEvent, event.currentTarget);
      active.stroke = appendDrawingPoint(active.stroke, point);
      active.outside = outside;
      if (outside) break;
    }
    setPreview(active.stroke);
  };

  const finishStroke = (event: PointerEvent<SVGSVGElement>, save: boolean) => {
    if (gestureRef.current?.pointerId !== event.pointerId) return;
    if (save) moveStroke(event);
    const active = gestureRef.current;
    gestureRef.current = null;
    setPreview(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (save && active) void updateStrokes(current => [...current, active.stroke]);
  };

  const finishEditing = () => {
    gestureRef.current = null;
    setPreview(null);
    setEditing(false);
    requestAnimationFrame(() => editTriggerRef.current?.focus({ preventScroll: true }));
  };

  return <div
    className={`relative ${ctx.isColumnCard ? 'mila-card-inset' : 'mila-card-raised'} ${ctx.isPreview ? 'pointer-events-none' : 'pointer-events-auto'} bg-[var(--mila-card-bg)] text-[var(--mila-card-text)] ${ctx.isSelected ? 'mila-card-selected' : ''}`}
    style={columnDimensions
      ? { ...columnDimensions, maxWidth: '100%', paddingBlock: COLUMN_SKETCH_PADDING }
      : { width: dimensions.width, maxWidth: '100%', aspectRatio: `${dimensions.width} / ${dimensions.height}` }}
    onDoubleClick={event => {
      if (ctx.readOnly || ctx.isPreview || item.data.locked) return;
      event.stopPropagation();
      setEditing(true);
    }}
    onKeyDown={event => {
      if (editing && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finishEditing();
      }
    }}>
    <svg ref={viewRef} viewBox={`0 0 ${originalWidth} ${originalHeight}`} preserveAspectRatio={columnDimensions ? 'xMidYMid meet' : 'none'}
      className={`block h-full w-full overflow-hidden ${editing ? 'touch-none cursor-crosshair' : ''}`}
      tabIndex={editing ? 0 : -1} aria-label="Sketch drawing area"
      onPointerDown={startStroke} onPointerMove={moveStroke}
      onPointerUp={event => finishStroke(event, true)}
      onPointerCancel={event => finishStroke(event, false)}
      onLostPointerCapture={event => finishStroke(event, false)}>
      {strokes.map((stroke, index) => <DrawingStroke key={stroke.id || index} stroke={stroke} />)}
      {editing && preview && <DrawingStroke stroke={preview} />}
    </svg>
    {strokes.length === 0 && !editing && <div className="pointer-events-none absolute inset-0 grid place-items-center p-[5px] text-sm opacity-60">Double click to start drawing</div>}
    {!ctx.readOnly && !item.data.locked && ctx.isSelected && !editing && <button ref={editTriggerRef} type="button" aria-label="Edit sketch" title="Edit sketch"
      className="absolute left-2 top-2 rounded bg-[var(--mila-card-bg)] p-1.5 hover:bg-hover-soft"
      onPointerDown={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); setEditing(true); }}>
      <Pencil size={ICON_SIZE.md} />
    </button>}
    {editing && <div data-note-toolbar className="absolute left-2 top-2 flex gap-1 rounded bg-[var(--mila-card-bg)] p-0.5 shadow"
      onPointerDown={event => event.stopPropagation()}>
      <button type="button" aria-label="Undo last sketch stroke" title="Undo last stroke" disabled={busy || !strokes.length}
        className="rounded px-2 py-1 hover:bg-hover-soft disabled:opacity-40"
        onClick={() => {
          const last = strokes.at(-1);
          void updateStrokes(current => current.at(-1)?.id === last?.id ? current.slice(0, -1) : current);
        }}><Undo2 size={ICON_SIZE.md} /></button>
      <button type="button" className="rounded px-2 py-1 text-sm hover:bg-hover-soft" onClick={finishEditing}>Done</button>
    </div>}
    {editing && error && <p role="alert" className="absolute inset-x-1 bottom-1 rounded bg-[var(--mila-card-bg)] p-1 text-xs text-danger-text">{error}</p>}
    {ctx.isSelected && !ctx.readOnly && !item.data.locked && !editing && !ctx.isColumnCard && !ctx.isUnsorted && ctx.onResizeStart &&
      <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={event => ctx.onResizeStart?.(event, item)} />}
    {!ctx.isPreview && <AttachedComments item={item} ctx={ctx} />}
  </div>;
}
