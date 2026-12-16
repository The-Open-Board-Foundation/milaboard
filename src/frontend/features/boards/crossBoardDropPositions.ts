import type { CrossBoardDragSession } from './useCrossBoardDrag';

export function canvasDropPositions(session: CrossBoardDragSession, current: { gridSize?: number; snapToGrid?: boolean }, world: { x: number; y: number }) {
  const grid = current.gridSize || 10;
  const canvasPositions: Record<string, { x: number; y: number }> = {};
  const positionOf = (itemId: string) => {
    const offset = session.offsets?.[itemId];
    const size = session.itemSizes?.[itemId];
    return {
      x: world.x - (offset && Number.isFinite(offset.dx) ? offset.dx : (size?.w || 0) / 2),
      y: world.y - (offset && Number.isFinite(offset.dy) ? offset.dy : (size?.h || 0) / 2)
    };
  };
  const anchorId = session.items.find(item => item.id === session.anchorId)?.id ?? session.items[0]?.id;
  const anchor = positionOf(anchorId ?? '');
  const deltaX = current.snapToGrid ? Math.round(anchor.x / grid) * grid - anchor.x : 0;
  const deltaY = current.snapToGrid ? Math.round(anchor.y / grid) * grid - anchor.y : 0;
  for (const item of session.items) {
    const point = positionOf(item.id);
    canvasPositions[item.id] = { x: point.x + deltaX, y: point.y + deltaY };
  }
  return canvasPositions;
}
