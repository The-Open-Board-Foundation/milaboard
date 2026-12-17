/** Create the default free-standing line around a snapped canvas point. */
export function createDefaultLineGeometry(point: any, gridSize: any, snapToGrid = (value: any) => value) {
  const centerX = snapToGrid(point.x);
  const centerY = snapToGrid(point.y);
  const halfSize = gridSize * 8.5;
  const startPoint = { x: centerX - halfSize, y: centerY + halfSize };
  const endPoint = { x: centerX + halfSize, y: centerY - halfSize };

  return {
    x: Math.min(startPoint.x, endPoint.x),
    y: Math.min(startPoint.y, endPoint.y),
    startPoint,
    endPoint
  };
}
