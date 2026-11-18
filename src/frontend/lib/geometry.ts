export { getDefaultItemDimensions, getItemDimensions } from '../../shared/domain/itemGeometry';

const sqr = (value: any) => value * value;

export const dist2 = (from: any, to: any) => sqr(from.x - to.x) + sqr(from.y - to.y);

export const distToSegmentSquared = (point: any, segmentStart: any, segmentEnd: any) => {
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
