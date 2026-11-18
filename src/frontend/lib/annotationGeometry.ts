import { getStrokeBounds } from './strokes';

const isValidBounds = (bounds: any) => bounds
  && Number.isFinite(bounds.left)
  && Number.isFinite(bounds.top)
  && Number.isFinite(bounds.right)
  && Number.isFinite(bounds.bottom)
  && bounds.right > bounds.left
  && bounds.bottom > bounds.top;

const unionBounds = (target: any, bounds: any) => ({
  left: Math.min(target.left, bounds.left),
  top: Math.min(target.top, bounds.top),
  right: Math.max(target.right, bounds.right),
  bottom: Math.max(target.bottom, bounds.bottom)
});

const intersects = (left: any, right: any) => left.left < right.right
  && left.right > right.left
  && left.top < right.bottom
  && left.bottom > right.top;

export const getAnnotationCrop = (strokes: any, gridSize: any) => {
  if (!Array.isArray(strokes) || strokes.length === 0
    || !Number.isFinite(gridSize) || gridSize <= 0) return null;
  const bounds = strokes.reduce((result, stroke) => {
    const strokeBounds = getStrokeBounds(stroke);
    return isValidBounds(strokeBounds) ? unionBounds(result, strokeBounds) : result;
  }, { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
  if (!isValidBounds(bounds)) return null;
  const left = Math.floor(bounds.left / gridSize) * gridSize;
  const top = Math.floor(bounds.top / gridSize) * gridSize;
  const right = Math.ceil(bounds.right / gridSize) * gridSize;
  const bottom = Math.ceil(bounds.bottom / gridSize) * gridSize;
  if (![left, top, right, bottom].every(Number.isFinite) || right <= left || bottom <= top) return null;
  return { left, top, right, bottom, width: right - left, height: bottom - top };
};

export const normalizeAnnotationStrokes = (strokes: any, crop: any) => strokes.map((stroke: any) => ({
  ...stroke,
  points: stroke.points.map((point: any) => ({ ...point, x: point.x - crop.left, y: point.y - crop.top }))
}));

export const createAnnotationData = (strokes: any, crop: any, previousData: Record<string, any> = {}) => ({
  ...previousData,
  strokes: normalizeAnnotationStrokes(strokes, crop),
  width: crop.width + 2,
  height: crop.height + 2,
  originalWidth: crop.width,
  originalHeight: crop.height,
  scaleStrokes: true
});

export const groupAnnotationStrokes = (strokes: any, gridSize: any) => {
  if (!Array.isArray(strokes) || !Number.isFinite(gridSize) || gridSize <= 0) return [];
  const valid = strokes.map(stroke => ({ stroke, bounds: getStrokeBounds(stroke) }))
    .filter(entry => isValidBounds(entry.bounds));
  const expanded = valid.map(({ bounds }: any) => ({
    left: bounds.left - 2 * gridSize,
    top: bounds.top - 2 * gridSize,
    right: bounds.right + 2 * gridSize,
    bottom: bounds.bottom + 2 * gridSize
  }));
  const groups: any[] = [];
  const visited = new Set<any>();
  for (let start = 0; start < valid.length; start += 1) {
    if (visited.has(start)) continue;
    const stack = [start];
    const indices: any[] = [];
    visited.add(start);
    while (stack.length > 0) {
      const index = stack.pop()!;
      indices.push(index);
      for (let candidate = 0; candidate < valid.length; candidate += 1) {
        if (visited.has(candidate) || !intersects(expanded[index], expanded[candidate])) continue;
        visited.add(candidate);
        stack.push(candidate);
      }
    }
    const groupStrokes = indices.sort((a, b) => a - b).map(index => valid[index].stroke);
    const crop = getAnnotationCrop(groupStrokes, gridSize);
    if (crop) groups.push({ strokes: groupStrokes, crop });
  }
  return groups;
};

export const getAnnotationInnerScale = (data: any, outerWidth: any) => {
  const originalWidth = Number.isFinite(data?.originalWidth) && data.originalWidth > 0
    ? data.originalWidth
    : null;
  if (!originalWidth || !Number.isFinite(outerWidth) || outerWidth <= 2) return null;
  const scale = (outerWidth - 2) / originalWidth;
  return Number.isFinite(scale) && scale > 0 ? scale : null;
};
