export { getDefaultItemDimensions, getItemDimensions } from '../../shared/domain/itemGeometry.js';

const sqr = (value) => value * value;

export const dist2 = (from, to) => sqr(from.x - to.x) + sqr(from.y - to.y);

export const distToSegmentSquared = (point, segmentStart, segmentEnd) => {
  const lengthSquared = dist2(segmentStart, segmentEnd);
  if (lengthSquared === 0) return dist2(point, segmentStart);

  let t =
    ((point.x - segmentStart.x) * (segmentEnd.x - segmentStart.x) +
      (point.y - segmentStart.y) * (segmentEnd.y - segmentStart.y)) /
    lengthSquared;

  t = Math.max(0, Math.min(1, t));

  return dist2(point, {
    x: segmentStart.x + t * (segmentEnd.x - segmentStart.x),
    y: segmentStart.y + t * (segmentEnd.y - segmentStart.y)
  });
};

export const getBoxIntersection = (centerX, centerY, targetX, targetY, boxX, boxY, boxWidth, boxHeight, padding = 0) => {
  const minX = boxX - padding;
  const maxX = boxX + boxWidth + padding;
  const minY = boxY - padding;
  const maxY = boxY + boxHeight + padding;
  const dx = targetX - centerX;
  const dy = targetY - centerY;

  if (dx === 0 && dy === 0) return { x: centerX, y: centerY };

  let tMin = Infinity;

  if (dx !== 0) {
    const t1 = (minX - centerX) / dx;
    const t2 = (maxX - centerX) / dx;
    if (t1 > 0 && t1 < tMin && centerY + t1 * dy >= minY && centerY + t1 * dy <= maxY) tMin = t1;
    if (t2 > 0 && t2 < tMin && centerY + t2 * dy >= minY && centerY + t2 * dy <= maxY) tMin = t2;
  }

  if (dy !== 0) {
    const t1 = (minY - centerY) / dy;
    const t2 = (maxY - centerY) / dy;
    if (t1 > 0 && t1 < tMin && centerX + t1 * dx >= minX && centerX + t1 * dx <= maxX) tMin = t1;
    if (t2 > 0 && t2 < tMin && centerX + t2 * dx >= minX && centerX + t2 * dx <= maxX) tMin = t2;
  }

  if (tMin === Infinity) return { x: centerX, y: centerY };

  return {
    x: centerX + dx * tMin,
    y: centerY + dy * tMin
  };
};
