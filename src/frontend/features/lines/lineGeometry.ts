const EPSILON = 1e-9;
const mix = (a: any, b: any, t: any) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const pointAt = (start: any, control: any, end: any, t: any) => mix(mix(start, control, t), mix(control, end, t), t);
const contains = (rect: any, p: any) => rect && p.x >= rect.left && p.x <= rect.right && p.y >= rect.top && p.y <= rect.bottom;

function roots(a: any, b: any, c: any) {
  if (Math.abs(a) < EPSILON) return Math.abs(b) < EPSILON ? [] : [-c / b];
  const discriminant = b * b - 4 * a * c;
  if (discriminant < -EPSILON) return [];
  const root = Math.sqrt(Math.max(0, discriminant));
  return [(-b - root) / (2 * a), (-b + root) / (2 * a)];
}

// Find all crossings of an axis-aligned rectangle by the full quadratic curve.
function intersections(start: any, control: any, end: any, rect: any) {
  if (!rect) return [];
  const result: any[] = [];
  for (const [axis, value, otherAxis, min, max] of [
    ['x', rect.left, 'y', rect.top, rect.bottom], ['x', rect.right, 'y', rect.top, rect.bottom],
    ['y', rect.top, 'x', rect.left, rect.right], ['y', rect.bottom, 'x', rect.left, rect.right]
  ]) {
    const a = start[axis] - 2 * control[axis] + end[axis];
    const b = 2 * (control[axis] - start[axis]);
    for (const t of roots(a, b, start[axis] - value)) {
      if (t < -EPSILON || t > 1 + EPSILON) continue;
      const position = (pointAt(start, control, end, Math.max(0, Math.min(1, t))) as any)[otherAxis];
      if (position >= min - EPSILON && position <= max + EPSILON) result.push(Math.max(0, Math.min(1, t)));
    }
  }
  return result;
}

export const lineTargetRect = (item: any, size: any, margin = 1) => item && size ? {
  left: item.x - margin, right: item.x + size.width + margin,
  top: item.y - margin, bottom: item.y + size.height + margin
} : null;

function getVisibleLineHandle(start: any, control: any, end: any, visibleStart: any, visibleEnd: any, offset: any, lineControl: any, startRect: any, endRect: any, minLength: number) {
  const curved = Boolean(lineControl) || Math.abs(offset.x || 0) > EPSILON || Math.abs(offset.y || 0) > EPSILON;
  const handle = curved ? pointAt(start, control, end, 0.5) : mix(visibleStart, visibleEnd, 0.5);
  const handleInside = contains(startRect, handle) || contains(endRect, handle);
  if (handleInside && (contains(startRect, visibleEnd) || contains(endRect, visibleStart))) return null;
  if (startRect || endRect) {
    const distance = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y);
    const max = Math.max(distance(visibleStart, visibleEnd), handleInside ? 0 : distance(visibleStart, handle), handleInside ? 0 : distance(visibleEnd, handle));
    if (max < minLength) return null;
  }
  return handle;
}

function getLineControl(start: any, end: any, offset: any, lineControl: any) {
  const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  return lineControl ? { x: 2 * lineControl.x - midpoint.x, y: 2 * lineControl.y - midpoint.y }
    : { x: midpoint.x + (offset.x || 0), y: midpoint.y + (offset.y || 0) };
}

/** Return the visible section of a curve without changing its shape. */
export function getVisibleLineGeometry({ start, end, offset = { x: 0, y: 0 }, lineControl = null, startRect = null, endRect = null, minLength = 0 }: any) {
  const control = getLineControl(start, end, offset, lineControl);
  const startCrossings = intersections(start, control, end, startRect);
  const endCrossings = intersections(start, control, end, endRect);
  if ((!startCrossings.length && [start, control, end].every(p => contains(startRect, p)))
      || (!endCrossings.length && [start, control, end].every(p => contains(endRect, p)))) return null;
  const from = startCrossings.length ? Math.min(...startCrossings) : 0;
  const to = endCrossings.length ? Math.max(...endCrossings) : 1;
  if (from >= to - EPSILON) return null;
  const visibleStart = pointAt(start, control, end, from);
  const visibleEnd = pointAt(start, control, end, to);
  // Restricting a quadratic to [from, to] keeps its tangent at the new start.
  const tangent = mix({ x: control.x - start.x, y: control.y - start.y }, { x: end.x - control.x, y: end.y - control.y }, from);
  const visibleControl = { x: visibleStart.x + tangent.x * (to - from), y: visibleStart.y + tangent.y * (to - from) };
  const handle = getVisibleLineHandle(start, control, end, visibleStart, visibleEnd, offset, lineControl, startRect, endRect, minLength);
  if (!handle) return null;
  return { start: visibleStart, control: visibleControl, end: visibleEnd, handle };
}
