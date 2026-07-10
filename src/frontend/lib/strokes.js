// Strokes are treated as immutable (every edit replaces the stroke object), so
// the SVG points string can be cached per object instead of being rebuilt on
// every render of every polyline.
const pointsCache = new WeakMap();

export const strokePointsString = (stroke) => {
  let cached = pointsCache.get(stroke);
  if (cached === undefined) {
    cached = stroke.points.map((p) => `${p.x},${p.y}`).join(' ');
    pointsCache.set(stroke, cached);
  }
  return cached;
};
