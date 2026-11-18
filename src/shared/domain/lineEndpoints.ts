const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function isValidLineAnchor(anchor: any) {
  if (!isObject(anchor)) return false;
  for (const axis of ['x', 'y']) {
    const coordinate = anchor[axis];
    if (!isObject(coordinate) || !['ratio', 'offset'].includes(coordinate.unit)
        || !Number.isFinite(coordinate.value) || coordinate.value < 0
        || (coordinate.unit === 'ratio' && coordinate.value > 1)) return false;
  }
  return true;
}

const resolveCoordinate = (coordinate: any, size: any) => coordinate.unit === 'ratio'
  ? coordinate.value * size
  : Math.min(coordinate.value, size);

/** Resolve an attached endpoint in world coordinates. A missing anchor uses the item center. */
export function resolveLineEndpoint(item: any, dimensions: any, anchor: any, freePoint: any) {
  if (!item) return freePoint && Number.isFinite(freePoint.x) && Number.isFinite(freePoint.y) ? freePoint : null;
  const width = dimensions?.width;
  const height = dimensions?.height;
  if (!Number.isFinite(item.x) || !Number.isFinite(item.y)
      || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  if (!isValidLineAnchor(anchor)) {
    return { x: item.x + width / 2, y: item.y + height / 2 };
  }
  return {
    x: item.x + resolveCoordinate(anchor.x, width),
    y: item.y + resolveCoordinate(anchor.y, height)
  };
}

/** Create a stable local anchor from a world point and an item's world rectangle. */
export function createLineAnchor(point: any, rect: any, isImage = false, gridSize = 10) {
  if (!point || !rect || ![point.x, point.y, rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
      || rect.width <= 0 || rect.height <= 0) return null;
  const makeCoordinate = (value: any, origin: any, size: any) => {
    const local = Math.max(0, Math.min(size, value - origin));
    const snapSize = Number.isFinite(gridSize) && gridSize > 0 ? gridSize : 10;
    if (local <= snapSize / 2) return { unit: 'ratio', value: 0 };
    if (size - local <= snapSize / 2) return { unit: 'ratio', value: 1 };
    if (Math.abs(local - size / 2) <= snapSize / 4) return { unit: 'ratio', value: 0.5 };
    return isImage
      ? { unit: 'ratio', value: local / size }
      : { unit: 'offset', value: local };
  };
  return {
    x: makeCoordinate(point.x, rect.x, rect.width),
    y: makeCoordinate(point.y, rect.y, rect.height)
  };
}
