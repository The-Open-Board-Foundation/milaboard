import { getMeasuredItemLayoutSignature } from './useMeasuredItemGeometry';

// Collapse changes visibility, not the expanded layout held in the cache.
const expandedSignature = (column: any, interfaceScale: any) => getMeasuredItemLayoutSignature(
  column.data?.collapsed === true ? { ...column, data: { ...column.data, collapsed: false } } : column,
  interfaceScale
);

export function storeColumnLineBounds(cache: any, column: any, cardId: any, bounds: any, interfaceScale: any) {
  cache.set(cardId, { columnId: column.id, interfaceScale, signature: expandedSignature(column, interfaceScale),
    x: bounds.x - column.x, y: bounds.y - column.y, width: bounds.width, height: bounds.height });
}

export function getCachedColumnLineBounds(cache: any, column: any, cardId: any, interfaceScale: any) {
  const entry = cache?.get(cardId);
  if (!entry || entry.columnId !== column.id || entry.interfaceScale !== interfaceScale || entry.signature !== expandedSignature(column, interfaceScale)) return null;
  return { x: column.x + entry.x, y: column.y + entry.y, width: entry.width, height: entry.height };
}
