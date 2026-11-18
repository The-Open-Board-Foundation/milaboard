const EPSILON = 1e-9;
const finitePoint = (point: any) => Number.isFinite(point?.x) && Number.isFinite(point?.y);

export const isValidLineCurve = (curve: any) => Boolean(curve && typeof curve === 'object' && !Array.isArray(curve)
  && Number.isFinite(curve.parallelRatio) && Number.isFinite(curve.perpendicular));

/** Convert a point on the curve to distances relative to its endpoints. */
export function lineCurveFromPoint(start: any, end: any, point: any) {
  if (!finitePoint(start) || !finitePoint(end) || !finitePoint(point)) return null;
  const dx = end.x - start.x, dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length < EPSILON) return null;
  const x = point.x - start.x, y = point.y - start.y;
  const parallelRatio = (x * (dx / length) + y * (dy / length)) / length;
  const perpendicular = x * (-dy / length) + y * (dx / length);
  return Number.isFinite(parallelRatio) && Number.isFinite(perpendicular) ? { parallelRatio, perpendicular } : null;
}

/** Resolve the curve handle. Legacy offsets are quadratic-control offsets. */
export function getLineControlPoint(data: any, start: any, end: any) {
  if (!finitePoint(start) || !finitePoint(end)) return null;
  const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  if (isValidLineCurve(data?.lineCurve)) {
    const dx = end.x - start.x, dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    if (!Number.isFinite(length) || length < EPSILON) return midpoint;
    const { parallelRatio, perpendicular } = data.lineCurve;
    const point = { x: start.x + dx * parallelRatio - dy / length * perpendicular,
      y: start.y + dy * parallelRatio + dx / length * perpendicular };
    return finitePoint(point) ? point : midpoint;
  }
  const offset = data?.cpOffset;
  if (!finitePoint(offset) || (!offset.x && !offset.y)) return null;
  return { x: midpoint.x + offset.x / 2, y: midpoint.y + offset.y / 2 };
}

/** Resolve the actual quadratic control point used for rendering and bounds. */
export function getLineQuadraticControl(data: any, start: any, end: any) {
  const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const handle = getLineControlPoint(data, start, end);
  return handle ? { x: 2 * handle.x - midpoint.x, y: 2 * handle.y - midpoint.y } : midpoint;
}
