import { getStrokeBounds, strokeOutline } from './strokes';
import { roundDrawingNumber } from '../../shared/domain/drawingStrokes';

export function translateSelectedStrokes(strokes: any, ids: any, dx: any, dy: any, bringToFront = false) {
  if (!dx && !dy) return strokes;
  const selected = new Set<any>(ids);
  const move = (stroke: any) => ({ ...stroke, points: stroke.points.map((point: any) => ({ ...point, x: point.x + dx, y: point.y + dy })) });
  return bringToFront
    ? [...strokes.filter((s: any) => !selected.has(s.id)), ...strokes.filter((s: any) => selected.has(s.id)).map(move)]
    : strokes.map((s: any) => selected.has(s.id) ? move(s) : s);
}

export function reorderSelectedStrokes(strokes: any, ids: any, front: any) {
  const selected = new Set<any>(ids);
  const chosen = strokes.filter((s: any) => selected.has(s.id));
  const rest = strokes.filter((s: any) => !selected.has(s.id));
  return front ? [...rest, ...chosen] : [...chosen, ...rest];
}

const inside = (p: any, rect: any) => p[0] >= rect.left && p[0] <= rect.right && p[1] >= rect.top && p[1] <= rect.bottom;
const roots = (a: any, b: any, c: any) => {
  if (Math.abs(a) < 1e-10) return Math.abs(b) < 1e-10 ? [] : [-c / b];
  const d = b * b - 4 * a * c;
  return d < 0 ? [] : [(-b + Math.sqrt(d)) / (2 * a), (-b - Math.sqrt(d)) / (2 * a)];
};

function quadraticIntersectsRect(start: any, control: any, end: any, rect: any) {
  if (inside(start, rect) || inside(end, rect)) return true;
  for (const [axis, edge, min, max] of [[0, rect.left, rect.top, rect.bottom], [0, rect.right, rect.top, rect.bottom], [1, rect.top, rect.left, rect.right], [1, rect.bottom, rect.left, rect.right]]) {
    const other = 1 - axis;
    for (const t of roots(start[axis] - 2 * control[axis] + end[axis], 2 * (control[axis] - start[axis]), start[axis] - edge)) {
      if (t < 0 || t > 1) continue;
      const value = (1 - t) ** 2 * start[other] + 2 * (1 - t) * t * control[other] + t * t * end[other];
      if (value >= min && value <= max) return true;
    }
  }
  return false;
}

export function strokeIntersectsMarquee(stroke: any, rect: any) {
  const bounds = getStrokeBounds(stroke);
  if (!bounds) return false;
  if (bounds.left >= rect.left && bounds.right <= rect.right && bounds.top >= rect.top && bounds.bottom <= rect.bottom) return true;
  const outline = strokeOutline(stroke.thinning ? stroke : { ...stroke, thinning: 0, size: (stroke.size || 4) * 1.1 }, true);
  if (!outline.length) return false;
  let start = outline[0];
  for (let i = 0; i < outline.length; i += 1) {
    const rawControl = outline[i];
    const control = rawControl.map((value: any) => roundDrawingNumber(value, 2));
    const next = outline[(i + 1) % outline.length];
    const end = [roundDrawingNumber((rawControl[0] + next[0]) / 2, 2), roundDrawingNumber((rawControl[1] + next[1]) / 2, 2)];
    if (quadraticIntersectsRect(start, control, end, rect)) return true;
    start = end;
  }
  const first = outline[0];
  return quadraticIntersectsRect(start, [(start[0] + first[0]) / 2, (start[1] + first[1]) / 2], first, rect);
}
