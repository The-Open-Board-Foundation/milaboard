import { useLayoutEffect, useState } from 'react';
import { getCachedColumnLineBounds, storeColumnLineBounds } from './columnLineMeasurements';

const EMPTY_BOUNDS = new Map<any, any>();

// Column cards have layout-driven positions. Measure only cards used by a
// line, and keep their coordinates in the board's unscaled coordinate space.
export function useColumnLineGeometry(boardRef: any, items: any, transform: any, cache: any, interfaceScale: any) {
  const [snapshot, setSnapshot] = useState(() => ({ cache, bounds: new Map<any, any>() }));
  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board) return undefined;
    const connected = new Set<any>(items.filter((item: any) => item.type === 'arrow')
      .flatMap((item: any) => [item.data?.startId, item.data?.endId]).filter(Boolean));
    const columnsByCard = new Map<any, any>(items.filter((item: any) => item.type === 'column')
      .flatMap((column: any) => (column.data?.cards || []).map((card: any) => [card.id, column])));
    const cardIds = new Set<any>([...columnsByCard.keys()].filter(id => connected.has(id)));
    for (const id of cache.keys()) if (!columnsByCard.has(id)) cache.delete(id);
    if (!cardIds.size) {
      const frame = requestAnimationFrame(() => setSnapshot(previous => previous.cache === cache && !previous.bounds.size ? previous : { cache, bounds: new Map<any, any>() }));
      return () => cancelAnimationFrame(frame);
    }
    let frame = 0;
    const resize = new ResizeObserver(schedule);
    const observed = new Set<any>();
    const measure = () => {
      frame = 0;
      const boardRect = board.getBoundingClientRect();
      const scale = transform.scale || 1;
      const next = new Map<any, any>();
      const currentNodes = new Set<any>();
      for (const node of board.querySelectorAll('[data-column-card-id]')) {
        const id = node.getAttribute('data-column-card-id');
        if (!cardIds.has(id)) continue;
        currentNodes.add(node);
        if (!observed.has(node)) { observed.add(node); resize.observe(node); }
        const rect = node.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const bounds = { x: (rect.left - boardRect.left - transform.x) / scale,
          y: (rect.top - boardRect.top - transform.y) / scale, width: rect.width / scale, height: rect.height / scale };
        storeColumnLineBounds(cache, columnsByCard.get(id), id, bounds, interfaceScale);
        next.set(id, bounds);
      }
      for (const node of observed) if (!currentNodes.has(node)) { resize.unobserve(node); observed.delete(node); }
      for (const id of cardIds) {
        if (next.has(id)) continue;
        const cached = getCachedColumnLineBounds(cache, columnsByCard.get(id), id, interfaceScale);
        if (cached) next.set(id, cached);
      }
      setSnapshot(previous => {
        if (previous.cache === cache && previous.bounds.size === next.size && [...next].every(([id, value]) => {
          const old = previous.bounds.get(id);
          return old && ['x', 'y', 'width', 'height'].every(key => Math.abs(old[key] - value[key]) < 0.05);
        })) return previous;
        return { cache, bounds: next };
      });
    };
    function schedule() { if (!frame) frame = requestAnimationFrame(measure); }
    const mutations = new MutationObserver(schedule);
    mutations.observe(board, { childList: true, subtree: true });
    board.addEventListener('scroll', schedule, true);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      board.removeEventListener('scroll', schedule, true);
    };
  }, [boardRef, cache, interfaceScale, items, transform.x, transform.y, transform.scale]);
  return snapshot.cache === cache ? snapshot.bounds : EMPTY_BOUNDS;
}
