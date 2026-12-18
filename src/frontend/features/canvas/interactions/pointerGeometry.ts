import { useCallback } from 'react';
import { buildInteractionBoundsIndex, clientToWorld, getItemSize as measureItem, type InteractionBounds } from './geometry';
import { type PointerContext } from './pointerContext';

export interface BoundsCache {
  items: unknown;
  version: number;
  gridSize: number;
  measure: unknown;
  index: ReturnType<typeof buildInteractionBoundsIndex<any>>;
}

export function usePointerGeometry({
  boardRef, latest, boundsCacheRef
}: Pick<PointerContext,
  'boardRef' | 'latest' | 'boundsCacheRef'
>) {
  const toWorld = useCallback((e: any) => {
    return clientToWorld(e, boardRef.current.getBoundingClientRect(), latest.current.transform);
  }, [boardRef, latest]);

  // An item's effective on-board size, falling back to the standard 5-grid-cell default.
  const getItemSize = useCallback((item: any) => measureItem(item, latest.current.gridSize, latest.current.getItemDimensions), [latest]);

  const queryBounds = useCallback((bounds: InteractionBounds) => {
    const { items, gridSize, getItemDimensions, geometryVersion } = latest.current;
    let cache = boundsCacheRef.current;
    if (!cache || cache.items !== items || cache.gridSize !== gridSize
        || cache.measure !== getItemDimensions || cache.version !== geometryVersion) {
      cache = {
        items, gridSize, measure: getItemDimensions, version: geometryVersion,
        index: buildInteractionBoundsIndex(items, getItemSize)
      };
      boundsCacheRef.current = cache;
    }
    return cache.index.query(bounds);
  }, [boundsCacheRef, getItemSize, latest]);

  // Board order determines which eligible item is on top.
  const findItemAt = useCallback((worldX: number, worldY: number, predicate: (item: any) => boolean) => {
    const hits = queryBounds({ minX: worldX, minY: worldY, maxX: worldX, maxY: worldY });
    for (let index = hits.length - 1; index >= 0; index--) {
      if (predicate(hits[index])) return hits[index];
    }
    return undefined;
  }, [queryBounds]);

  return { toWorld, getItemSize, queryBounds, findItemAt };
}
