type Bounds = { left: number; top: number; right: number; bottom: number };
type Entry<T> = { value: T; rect: Bounds; order: number };
type Node<T> = { bounds: Bounds; entries: Entry<T>[] } | { bounds: Bounds; children: Node<T>[] };

function intersects(a: Bounds, b: Bounds) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function unionBounds(a: Bounds, b: Bounds): Bounds {
  return {
    left: Math.min(a.left, b.left), top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom)
  };
}

function buildNode<T>(entries: Entry<T>[]): Node<T> {
  const bounds = entries.reduce((result, entry) => unionBounds(result, entry.rect), entries[0].rect);
  if (entries.length <= 8) return { bounds, entries };

  const horizontal = bounds.right - bounds.left >= bounds.bottom - bounds.top;
  entries.sort((a, b) => horizontal
    ? a.rect.left - b.rect.left
    : a.rect.top - b.rect.top);
  const mid = Math.floor(entries.length / 2);
  return { bounds, children: [buildNode(entries.slice(0, mid)), buildNode(entries.slice(mid))] };
}

/** Keep board order within a query and share one work budget across a move chain. */
export function createOverlapCandidateIndex<T>(entries: Entry<T>[]) {
  const root = entries.length ? buildNode(entries) : null;
  let remaining = 4096;
  let exhausted = false;
  return {
    get exhausted() { return exhausted; },
    query(bounds: Bounds, minimumTop = -Infinity): T[] {
      if (exhausted || !root) return [];
      const stack = [root];
      const hits: Entry<T>[] = [];
      while (stack.length) {
        const node = stack.pop()!;
        remaining -= 1;
        if (remaining < 0 || hits.length > 256) {
          exhausted = true;
          return [];
        }
        if (!intersects(bounds, node.bounds) || node.bounds.bottom <= minimumTop) continue;
        if ('children' in node) {
          stack.push(...node.children);
        } else {
          for (const entry of node.entries) {
            if (entry.rect.top >= minimumTop && intersects(bounds, entry.rect)) hits.push(entry);
          }
        }
      }
      if (hits.length > 256) {
        exhausted = true;
        return [];
      }
      return hits.sort((a, b) => a.order - b.order).map(entry => entry.value);
    }
  };
}
