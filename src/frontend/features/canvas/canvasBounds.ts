import { getLineQuadraticControl } from '../../../shared/domain/lineCurve';
import { resolveLineEndpoint } from '../../../shared/domain/lineEndpoints';

const finitePoint = (point: any) => Number.isFinite(point?.x) && Number.isFinite(point?.y);

const includePoint = (bounds: any, point: any) => {
  if (!finitePoint(point)) return bounds;
  if (!bounds) return { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y };
  return {
    minX: Math.min(bounds.minX, point.x),
    minY: Math.min(bounds.minY, point.y),
    maxX: Math.max(bounds.maxX, point.x),
    maxY: Math.max(bounds.maxY, point.y)
  };
};

// Nested cards inherit the column position when their own layout is not mounted.
// The canvas supplies measured card bounds whenever they are available.
export function buildArrowEndpointIndex(items: any, measured = new Map<any, any>(), getDimensions: (item: any, fallbackSize?: any) => { width: number, height: number } = item => ({ width: Number(item?.data?.width) || 0, height: Number(item?.data?.height) || 0 }), options: any = ({} as {isColumnCollapsed?: (item: any) => boolean, hideUnmeasured?: boolean})) {
  const index = new Map<any, any>(items.map((item: any) => [item.id, item]));
  for (const column of items) {
    if (column.type !== 'column') continue;
    const fallback = getDimensions(column);
    for (const card of column.data?.cards || []) {
      const measurement = measured.get(card.id);
      const bounds = measurement || { x: column.x, y: column.y, width: fallback.width, height: fallback.height };
      const collapsed = options.isColumnCollapsed ? options.isColumnCollapsed(column) : column.data?.collapsed === true;
      index.set(card.id, { ...card, x: bounds.x, y: bounds.y,
        connectionHidden: collapsed || Boolean(options.hideUnmeasured && !measurement),
        connectionDimensions: { width: bounds.width, height: bounds.height } });
    }
  }
  return index;
}

export function getArrowBounds(arrow: any, itemById: any, gridSize: any, getItemDimensions: any) {
  const startItem = itemById.get(arrow.data?.startId);
  const endItem = itemById.get(arrow.data?.endId);
  if (startItem?.connectionHidden || endItem?.connectionHidden) return null;
  const startDimensions = startItem && (startItem.connectionDimensions || getItemDimensions(startItem, gridSize * 5));
  const endDimensions = endItem && (endItem.connectionDimensions || getItemDimensions(endItem, gridSize * 5));
  const start = resolveLineEndpoint(startItem, startDimensions, arrow.data?.startAnchor, arrow.data?.startPoint);
  const end = resolveLineEndpoint(endItem, endDimensions, arrow.data?.endAnchor, arrow.data?.endPoint);
  if (!finitePoint(start) || !finitePoint(end)) return null;

  const control = getLineQuadraticControl(arrow.data, start, end);
  const bounds = [start, control, end].reduce(includePoint, null);
  return bounds;
}

export function getCanvasContentBounds(items: any, gridSize: any, getItemDimensions: any) {
  const itemById = buildArrowEndpointIndex(items, new Map<any, any>(), getItemDimensions);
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

const mergeBounds = (current: any, next: any) => {
  if (!next) return current;
  if (!current) return next;
  return {
    minX: Math.min(current.minX, next.minX),
    minY: Math.min(current.minY, next.minY),
    maxX: Math.max(current.maxX, next.maxX),
    maxY: Math.max(current.maxY, next.maxY)
  };
};
