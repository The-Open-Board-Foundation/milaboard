const drawingDataSignature = (data: any) => JSON.stringify([
  Array.isArray(data?.strokes) ? data.strokes : [],
  data?.width ?? null,
  data?.height ?? null,
  data?.originalWidth ?? null,
  data?.originalHeight ?? null,
  data?.scaleStrokes === true
]);

const validPoint = (point: any) => Number.isFinite(point?.x) && Number.isFinite(point?.y);

export function createDrawingTargetSnapshot(item: any, { containerId = null, origin, size }: any) {
  return {
    itemId: item.id,
    containerId,
    dataSignature: drawingDataSignature(item.data),
    origin: {
      x: Number.isFinite(origin?.x) ? origin.x : 0,
      y: Number.isFinite(origin?.y) ? origin.y : 0
    },
    size: {
      width: Number.isFinite(size?.width) ? size.width : 0,
      height: Number.isFinite(size?.height) ? size.height : 0
    }
  };
}


export function matchesDrawingTargetSnapshot(snapshot: any, item: any, options: { containerId?: string | null, size?: { width: number, height: number } } = {}) {
  const { containerId = null, size }: any = options;
  return Boolean(snapshot && item && snapshot.itemId === item.id
    && snapshot.containerId === containerId
    && snapshot.dataSignature === drawingDataSignature(item.data)
    && Number.isFinite(size?.width) && Number.isFinite(size?.height)
    && Math.abs(snapshot.size.width - size.width) < 0.5
    && Math.abs(snapshot.size.height - size.height) < 0.5);
}

export function translateDrawingStrokes(strokes: any, dx: any, dy: any) {
  if (!Array.isArray(strokes) || (!dx && !dy)) return strokes;
  return strokes.map(stroke => ({
    ...stroke,
    points: Array.isArray(stroke.points) ? stroke.points.map((point: any) => validPoint(point)
      ? { ...point, x: point.x + dx, y: point.y + dy }
      : point) : stroke.points
  }));
}
