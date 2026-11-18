const isFiniteCoordinate = (value: any) => Number.isFinite(value);

/** Snap a flexible line endpoint relative to a fixed endpoint. */
export function snapLineEndpoint(staticPoint: any, flexiblePoint: any, { shiftKey = false, autoSnap = false, gridSize = 10 }: any = {}) {
  const staticX = isFiniteCoordinate(staticPoint?.x) ? staticPoint.x : 0;
  const staticY = isFiniteCoordinate(staticPoint?.y) ? staticPoint.y : 0;
  const flexibleX = isFiniteCoordinate(flexiblePoint?.x) ? flexiblePoint.x : staticX;
  const flexibleY = isFiniteCoordinate(flexiblePoint?.y) ? flexiblePoint.y : staticY;
  const dx = flexibleX - staticX;
  const dy = flexibleY - staticY;

  if (shiftKey) {
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const magnitude = Math.max(absX, absY);
    if (magnitude === 0) return { x: staticX, y: staticY };

    const ratio = absY / absX;
    const diagonal = ratio >= Math.tan(Math.PI / 8) && ratio <= Math.tan(3 * Math.PI / 8);
    if (diagonal) {
      return {
        x: staticX + Math.sign(dx) * magnitude,
        y: staticY + Math.sign(dy) * magnitude,
      };
    }
    if (absX >= absY) return { x: flexibleX, y: staticY };
    return { x: staticX, y: flexibleY };
  }

  if (autoSnap && Number.isFinite(gridSize) && gridSize > 0) {
    const threshold = 1 / (3 * gridSize);
    if (Math.abs(dy) < gridSize && dx !== 0 && Math.abs(dy / dx) < threshold) {
      return { x: flexibleX, y: staticY };
    }
    if (Math.abs(dx) < gridSize && dy !== 0 && Math.abs(dx / dy) < threshold) {
      return { x: staticX, y: flexibleY };
    }
  }

  return { x: flexibleX, y: flexibleY };
}
