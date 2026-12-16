// Place a copied or moved group around a world-space center while preserving
// the distance between positioned items and free arrow endpoints.
export function placeItemsAtCenter(items: any, centerX: any, centerY: any, gridSize: any, getSize: any, snapOffset = (value: any) => value) {
  if (!items.length) return items;
  const positioned = items.map((item: any, index: any) => {
    const size = getSize(item);
    return {
      item,
      index,
      x: Number.isFinite(item.x) ? item.x : index * gridSize,
      y: Number.isFinite(item.y) ? item.y : index * gridSize,
      width: size.w,
      height: size.h
    };
  });
  const minX = Math.min(...positioned.map((entry: any) => entry.x));
  const minY = Math.min(...positioned.map((entry: any) => entry.y));
  const maxX = Math.max(...positioned.map((entry: any) => entry.x + entry.width));
  const maxY = Math.max(...positioned.map((entry: any) => entry.y + entry.height));
  const dx = snapOffset(centerX - (minX + maxX) / 2);
  const dy = snapOffset(centerY - (minY + maxY) / 2);
  return positioned.map(({ item, x, y }: any) => ({
    ...item,
    x: x + dx,
    y: y + dy,
    ...(item.type === 'arrow' ? {
      data: {
        ...item.data,
        startPoint: item.data?.startPoint && { x: item.data.startPoint.x + dx, y: item.data.startPoint.y + dy },
        endPoint: item.data?.endPoint && { x: item.data.endPoint.x + dx, y: item.data.endPoint.y + dy }
      }
    } : {})
  }));
}

// Place a group by its top-left world-space point. Snap the destination point,
// then apply one shared offset so item spacing and arrow geometry stay intact.
export function placeItemsAtPoint(items: any, point: any, snapPoint = (value: any) => value, gridSize = 24, groupBounds: any = null) {
  if (!items.length) return items;
  if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) {
    throw new Error('Paste position must use finite world coordinates.');
  }
  const minX = Number.isFinite(groupBounds?.minX)
    ? groupBounds.minX : Math.min(...items.map((item: any, index: any) => Number.isFinite(item.x) ? item.x : index * gridSize));
  const minY = Number.isFinite(groupBounds?.minY)
    ? groupBounds.minY : Math.min(...items.map((item: any, index: any) => Number.isFinite(item.y) ? item.y : index * gridSize));
  const dx = snapPoint(point.x) - minX;
  const dy = snapPoint(point.y) - minY;
  return items.map((item: any, index: any) => {
    const x = Number.isFinite(item.x) ? item.x : index * gridSize;
    const y = Number.isFinite(item.y) ? item.y : index * gridSize;
    return {
      ...item,
      x: x + dx,
      y: y + dy,
      ...(item.type === 'arrow' ? {
        data: {
          ...item.data,
          startPoint: item.data?.startId || !item.data?.startPoint ? item.data?.startPoint : { x: item.data.startPoint.x + dx, y: item.data.startPoint.y + dy },
          endPoint: item.data?.endId || !item.data?.endPoint ? item.data?.endPoint : { x: item.data.endPoint.x + dx, y: item.data.endPoint.y + dy }
        }
      } : {})
    };
  });
}
type PlacementAxis = { first: number; fitSteps: number; start: number };
type PlacementBounds = { x: number; y: number; width: number; height: number };

export function findClearCanvasPosition(
  horizontal: PlacementAxis, vertical: PlacementAxis, step: number,
  width: number, height: number, obstacles: Iterable<PlacementBounds>
) {
  const columns = horizontal.fitSteps + 1;
  const rows = vertical.fitSteps + 1;
  const events: Array<{ x: number; top: number; bottom: number; delta: number }> = [];
  for (const obstacle of obstacles) {
    // Block the origins for which the new card would intersect this obstacle.
    const left = Math.max(0, Math.floor((obstacle.x - width - horizontal.first) / step) + 1);
    const right = Math.min(columns, Math.ceil((obstacle.x + obstacle.width - horizontal.first) / step));
    const top = Math.max(0, Math.floor((obstacle.y - height - vertical.first) / step) + 1);
    const bottom = Math.min(rows, Math.ceil((obstacle.y + obstacle.height - vertical.first) / step));
    if (left < right && top < bottom) {
      events.push({ x: left, top, bottom, delta: 1 }, { x: right, top, bottom, delta: -1 });
    }
  }
  events.sort((a, b) => a.x - b.x);

  // Sweep column bands with identical obstacles. Track the minimum overlap
  // count for each row range so a blocked band needs no per-slot checks.
  const coverage = new Int32Array(rows * 4);
  const minimum = new Int32Array(rows * 4);
  const update = (node: number, low: number, high: number, from: number, to: number, delta: number) => {
    if (from <= low && high <= to) coverage[node] += delta;
    else {
      const mid = Math.floor((low + high) / 2);
      if (from < mid) update(node * 2, low, mid, from, to, delta);
      if (to > mid) update(node * 2 + 1, mid, high, from, to, delta);
    }
    minimum[node] = coverage[node] + (high - low === 1 ? 0 : Math.min(minimum[node * 2], minimum[node * 2 + 1]));
  };
  const findFreeRow = (node: number, low: number, high: number): number => {
    if (minimum[node] > 0) return -1;
    if (high - low === 1) return low;
    const mid = Math.floor((low + high) / 2);
    if (vertical.start < mid) {
      const row = findFreeRow(node * 2, low, mid);
      return row >= 0 ? row : findFreeRow(node * 2 + 1, mid, high);
    }
    const row = findFreeRow(node * 2 + 1, mid, high);
    return row >= 0 ? row : findFreeRow(node * 2, low, mid);
  };

  let best: { x: number; y: number } | null = null;
  let bestDistance = Infinity;
  let index = 0;
  for (let column = 0; column < columns;) {
    while (index < events.length && events[index].x === column) {
      const { top, bottom, delta } = events[index++];
      update(1, 0, rows, top, bottom, delta);
    }
    const next = events[index]?.x ?? columns;
    const x = Math.max(column, Math.min(next - 1, horizontal.start));
    const y = findFreeRow(1, 0, rows);
    const distance = (x - horizontal.start) ** 2 + (y - vertical.start) ** 2;
    if (y >= 0 && distance < bestDistance) {
      best = { x: horizontal.first + x * step, y: vertical.first + y * step };
      bestDistance = distance;
      if (distance === 0) break;
    }
    column = next;
  }
  return best;
}
