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
