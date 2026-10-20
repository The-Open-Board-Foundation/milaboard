const finitePoint = (point) => Number.isFinite(point?.x) && Number.isFinite(point?.y);

const includePoint = (bounds, point) => {
  if (!finitePoint(point)) return bounds;
  if (!bounds) return { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y };
  return {
    minX: Math.min(bounds.minX, point.x),
    minY: Math.min(bounds.minY, point.y),
    maxX: Math.max(bounds.maxX, point.x),
    maxY: Math.max(bounds.maxY, point.y)
  };
};

export function getArrowBounds(arrow, itemById, gridSize, getItemDimensions) {
  const startItem = itemById.get(arrow.data?.startId);
  const endItem = itemById.get(arrow.data?.endId);
  const startDimensions = startItem && getItemDimensions(startItem, gridSize * 5);
  const endDimensions = endItem && getItemDimensions(endItem, gridSize * 5);
  const start = startItem
    ? { x: startItem.x + startDimensions.width / 2, y: startItem.y + startDimensions.height / 2 }
    : arrow.data?.startPoint;
  const end = endItem
    ? { x: endItem.x + endDimensions.width / 2, y: endItem.y + endDimensions.height / 2 }
    : arrow.data?.endPoint;
  if (!finitePoint(start) || !finitePoint(end)) return null;

  const control = {
    x: (start.x + end.x) / 2 + (arrow.data?.cpOffset?.x || 0),
    y: (start.y + end.y) / 2 + (arrow.data?.cpOffset?.y || 0)
  };
  const bounds = [start, control, end].reduce(includePoint, null);
  return bounds;
}

export function getCanvasContentBounds(items, gridSize, getItemDimensions) {
  const itemById = new Map(items.map((item) => [item.id, item]));
  let bounds = null;

  for (const item of items) {
    if (item.type !== 'arrow') {
      const dimensions = getItemDimensions(item, gridSize * 5);
      const right = item.x + dimensions.width;
      const bottom = item.y + dimensions.height;
      if ([item.x, item.y, right, bottom].every(Number.isFinite)) {
        bounds = includePoint(bounds, { x: item.x, y: item.y });
        bounds = includePoint(bounds, { x: right, y: bottom });
      }
      continue;
    }
    bounds = mergeBounds(bounds, getArrowBounds(item, itemById, gridSize, getItemDimensions));
  }

  return bounds;
}

const mergeBounds = (current, next) => {
  if (!next) return current;
  if (!current) return next;
  return {
    minX: Math.min(current.minX, next.minX),
    minY: Math.min(current.minY, next.minY),
    maxX: Math.max(current.maxX, next.maxX),
    maxY: Math.max(current.maxY, next.maxY)
  };
};
