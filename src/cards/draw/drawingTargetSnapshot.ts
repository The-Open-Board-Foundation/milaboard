import type { ItemData } from '../../frontend/tools/cardConfiguration';
interface DrawingPoint { x: number; y: number; [key: string]: unknown }
interface DrawingStroke { points?: DrawingPoint[]; [key: string]: unknown }
interface DrawingTargetSnapshot {
  itemId: string;
  containerId: string | null;
  dataSignature: string;
  origin: { x: number; y: number };
  size: { width: number; height: number };
}
interface SnapshotOptions { containerId?: string | null; origin?: { x?: number; y?: number }; size?: { width?: number; height?: number } }

const drawingDataSignature = (data: ItemData | undefined) => JSON.stringify([
  Array.isArray(data?.strokes) ? data.strokes : [],
  data?.width ?? null,
  data?.height ?? null,
  data?.originalWidth ?? null,
  data?.originalHeight ?? null,
  data?.scaleStrokes === true
]);

const finiteOr0 = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? value : 0;
const validPoint = (point: DrawingPoint | undefined) => Number.isFinite(point?.x) && Number.isFinite(point?.y);

export function createDrawingTargetSnapshot(item: { id: string; data: ItemData }, { containerId = null, origin, size }: SnapshotOptions): DrawingTargetSnapshot {
  return {
    itemId: item.id,
    containerId,
    dataSignature: drawingDataSignature(item.data),
    origin: {
      x: finiteOr0(origin?.x),
      y: finiteOr0(origin?.y)
    },
    size: {
      width: finiteOr0(size?.width),
      height: finiteOr0(size?.height)
    }
  };
}


export function matchesDrawingTargetSnapshot(snapshot: DrawingTargetSnapshot | null | undefined, item: { id: string; data: ItemData } | null | undefined, options: { containerId?: string | null, size?: { width: number, height: number } } = {}) {
  const { containerId = null, size } = options;
  return Boolean(snapshot && item && snapshot.itemId === item.id
    && snapshot.containerId === containerId
    && snapshot.dataSignature === drawingDataSignature(item.data)
    && typeof size?.width === 'number' && Number.isFinite(size.width) && typeof size.height === 'number' && Number.isFinite(size.height)
    && Math.abs(snapshot.size.width - size.width) < 0.5
    && Math.abs(snapshot.size.height - size.height) < 0.5);
}

export function translateDrawingStrokes(strokes: DrawingStroke[], dx: number, dy: number) {
  if (!Array.isArray(strokes) || (!dx && !dy)) return strokes;
  return strokes.map(stroke => ({
    ...stroke,
    points: Array.isArray(stroke.points) ? stroke.points.map((point: DrawingPoint) => validPoint(point)
      ? { ...point, x: point.x + dx, y: point.y + dy }
      : point) : stroke.points
  }));
}
