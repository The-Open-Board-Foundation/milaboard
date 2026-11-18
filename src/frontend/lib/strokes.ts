import { getStroke } from 'perfect-freehand';
import { roundDrawingNumber } from '../../shared/domain/drawingStrokes';

// Strokes are treated as immutable, so both the point list and generated path
// can be cached by the stroke object.
const pointsCache = new WeakMap();
const pathCache = new WeakMap();

export const strokePointsString = (stroke: any) => {
  let cached = pointsCache.get(stroke);
  if (cached === undefined) {
    cached = (stroke.points || []).map((point: any) => `${point.x},${point.y}`).join(' ');
    pointsCache.set(stroke, cached);
  }
  return cached;
};

const pressureForPoint = (point: any, hasPressure: any) => {
  if (!hasPressure) return 0.5;
  const pressure = point.pressure;
  return typeof pressure === 'number' && !Number.isNaN(pressure)
    ? Math.max(0, Math.min(1, pressure))
    : 0.5;
};

export const strokeOutline = (stroke: any, last = false) => {
  if (!stroke || !Array.isArray(stroke.points) || stroke.points.length === 0) return [];
  const cached = pathCache.get(stroke);
  if (cached && cached.last === last) return cached.outline;

  const points = stroke.points.map((point: any) => [
    point.x,
    point.y,
    pressureForPoint(point, stroke.hasPressure === true)
  ]);
  const outline = getStroke(points, {
    size: stroke.size || 4,
    thinning: stroke.thinning ?? 0.6,
    smoothing: stroke.smoothing ?? 0.5,
    streamline: stroke.streamline ?? 0.5,
    start: { taper: 0 },
    end: { taper: 0 },
    simulatePressure: stroke.hasPressure !== true,
    last
  });
  pathCache.set(stroke, { last, outline });
  return outline;
};

const roundPathNumber = (value: any) => {
  const rounded = roundDrawingNumber(value, 2);
  return Object.is(rounded, -0) ? '0' : String(rounded);
};

export const strokeCenterlinePath = (stroke: any) => {
  const points = stroke?.points || [];
  if (points.length === 0) return '';
  const first = `M ${points[0].x} ${points[0].y}`;
  if (points.length === 1) return `${first} l 0 0`;
  const commands = [first, 'Q'];
  points.forEach((point: any, index: any) => {
    if (index === points.length - 1) {
      commands.push('L', String(point.x), String(point.y));
      return;
    }
    const next = points[index + 1];
    commands.push(
      roundPathNumber(point.x),
      roundPathNumber(point.y),
      roundPathNumber((point.x + next.x) / 2),
      roundPathNumber((point.y + next.y) / 2)
    );
  });
  return commands.join(' ');
};

// Native converts the outline to a closed quadratic path. Each outline point
// is a control point; the end point is the midpoint to the next point.
export const strokeOutlinePath = (outline: any) => {
  if (!Array.isArray(outline) || outline.length === 0) return '';
  if (outline.length < 2) return `M ${outline[0][0]} ${outline[0][1]} l 0 0`;
  const commands = ['M', String(outline[0][0]), String(outline[0][1]), 'Q'];
  outline.forEach((point, index) => {
    const next = outline[(index + 1) % outline.length];
    commands.push(
      roundPathNumber(point[0]),
      roundPathNumber(point[1]),
      roundPathNumber((point[0] + next[0]) / 2),
      roundPathNumber((point[1] + next[1]) / 2)
    );
  });
  commands.push('Z');
  return commands.join(' ');
};

export const getStrokeBounds = (stroke: any) => {
  const points = stroke?.points || [];
  if (points.length === 0) return null;
  if (stroke.thinning !== undefined && stroke.thinning !== 0) {
    const outline = strokeOutline(stroke, true);
    if (outline.length > 0) {
      const bounds = outline.reduce((result: any, point: any) => ({
        left: Math.min(result.left, point[0]),
        top: Math.min(result.top, point[1]),
        right: Math.max(result.right, point[0]),
        bottom: Math.max(result.bottom, point[1])
      }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
      const { left, top, right, bottom } = bounds;
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    }
  }
  const radius = (stroke.size || 4) / 2;
  const bounds = points.reduce((result: any, point: any) => ({
    left: Math.min(result.left, point.x),
    top: Math.min(result.top, point.y),
    right: Math.max(result.right, point.x),
    bottom: Math.max(result.bottom, point.y)
  }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
  const left = bounds.left - radius;
  const top = bounds.top - radius;
  const right = bounds.right + radius;
  const bottom = bounds.bottom + radius;
  return { left, top, right, bottom, width: right - left, height: bottom - top };
};

export const strokePathData = (stroke: any, { last = true, sizeScale = 1 }: any = {}) => {
  if (!stroke || stroke.thinning === 0) return '';
  const scaledStroke = sizeScale === 1 ? stroke : { ...stroke, size: (stroke.size || 4) * sizeScale };
  return strokeOutlinePath(strokeOutline(scaledStroke, last));
};

export const updateLiveStroke = (node: any, stroke: any, { last = false }: any = {}) => {
  if (!node) return;
  if (!stroke) {
    node.setAttribute('d', '');
    node.setAttribute('fill', 'none');
    node.setAttribute('stroke', 'none');
    node.removeAttribute('stroke-width');
    return;
  }

  const thinning = stroke.thinning ?? 0.6;
  const color = stroke.color || '#334155';
  if (thinning === 0) {
    node.setAttribute('d', strokeCenterlinePath(stroke));
    node.setAttribute('fill', 'none');
    node.setAttribute('stroke', color);
    node.setAttribute('stroke-width', String(roundDrawingNumber(stroke.size || 4, 1)));
  } else {
    node.setAttribute('d', strokeOutlinePath(strokeOutline({ ...stroke, thinning }, last)));
    node.setAttribute('fill', color);
    node.setAttribute('stroke', 'none');
    node.removeAttribute('stroke-width');
  }
  node.setAttribute('stroke-linecap', 'round');
  node.setAttribute('stroke-linejoin', 'round');
};
