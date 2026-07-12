export const getDrawingBounds = (strokes, padding = 12) => {
  const points = strokes.flatMap((stroke) => stroke.points || []);
  if (!points.length) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return {
    minX: Math.min(...xs) - padding,
    minY: Math.min(...ys) - padding,
    maxX: Math.max(...xs) + padding,
    maxY: Math.max(...ys) + padding
  };
};

export const normalizeDrawing = (strokes, bounds) => strokes.map((stroke) => ({
  ...stroke,
  points: stroke.points.map((point) => ({ x: point.x - bounds.minX, y: point.y - bounds.minY }))
}));
