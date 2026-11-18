// Arrange canvas items in the same reading order used by the image viewer.
// Nearby items form visual clusters; overlapping items form columns within them.
const point = (x: any, y: any) => ({ x, y });
const mean = (points: any) => point(points.reduce((sum: any, p: any) => sum + p.x, 0) / points.length, points.reduce((sum: any, p: any) => sum + p.y, 0) / points.length);
const segment = (x1: any, y1: any, x2: any, y2: any) => ({ start: point(x1, y1), end: point(x2, y2) });

function leaf(entry: any, dimensions: any) {
  const board = entry.item.type === 'board' || entry.item.type === 'shortcut';
  const x = (Number.isFinite(entry.item.x) ? entry.item.x : 0) - (board ? 20 : 0);
  const y = (Number.isFinite(entry.item.y) ? entry.item.y : 0) - (board ? 10 : 0);
  const right = x + dimensions.width + (board ? 40 : 0);
  const bottom = y + dimensions.height + (board ? 10 : 0);
  return { entry, color: entry.item.data?.color, bounds: { left: x, top: y, right, bottom }, children: [] as any, height: 0,
    edges: { left: segment(x, y, x, bottom), right: segment(right, y, right, bottom), top: segment(x, y, right, y), bottom: segment(x, bottom, right, bottom) } };
}

function mergeEdge(a: any, b: any, axis: any, minimum: any) {
  if (a.start[axis] === b.start[axis]) return segment(Math.min(a.start.x, b.start.x), Math.min(a.start.y, b.start.y), Math.max(a.end.x, b.end.x), Math.max(a.end.y, b.end.y));
  return (minimum ? a.start[axis] < b.start[axis] : a.start[axis] > b.start[axis]) ? a : b;
}

function merge(a: any, b: any, height: any) {
  return { children: [a, b], height, color: a.color === b.color ? a.color : null,
    bounds: { left: Math.min(a.bounds.left, b.bounds.left), top: Math.min(a.bounds.top, b.bounds.top), right: Math.max(a.bounds.right, b.bounds.right), bottom: Math.max(a.bounds.bottom, b.bounds.bottom) },
    edges: { left: mergeEdge(a.edges.left, b.edges.left, 'x', true), right: mergeEdge(a.edges.right, b.edges.right, 'x', false), top: mergeEdge(a.edges.top, b.edges.top, 'y', true), bottom: mergeEdge(a.edges.bottom, b.edges.bottom, 'y', false) } };
}

function cluster(nodes: any, distance: any): any {
  if (nodes.length < 2) return nodes;
  // Prim's minimum spanning tree gives the same single-linkage clusters without
  // retaining a quadratic matrix of distances.
  const pairOrder = (a: any, b: any) => { const i = Math.min(a, b), j = Math.max(a, b); return i * (2 * nodes.length - i - 1) / 2 + j - i - 1; };
  const edge = (a: any, b: any) => ({ a, b, distance: distance(nodes[a], nodes[b]), order: pairOrder(a, b) });
  const before = (a: any, b: any) => !b || a.distance < b.distance || (a.distance === b.distance && a.order < b.order);
  const visited = new Set<any>([0]);
  const closest = nodes.map((_: any, index: any) => index ? edge(0, index) : null);
  const edges: any[] = [];
  while (edges.length < nodes.length - 1) {
    let best = null;
    for (let i = 0; i < nodes.length; i++) if (!visited.has(i) && before(closest[i], best)) best = closest[i];
    edges.push(best);
    visited.add(best.b);
    for (let i = 0; i < nodes.length; i++) if (!visited.has(i)) {
      const candidate = edge(best.b, i);
      if (before(candidate, closest[i])) closest[i] = candidate;
    }
  }
  edges.sort((a, b) => a.distance - b.distance || a.order - b.order);
  const parents = nodes.map((_: any, index: any) => index);
  const roots = [...nodes];
  const find = (index: any): any => parents[index] === index ? index : (parents[index] = find(parents[index]));
  const heights: any[] = [];
  let height = 0;
  for (const e of edges) {
    const a = find(e.a), b = find(e.b);
    height += (e.distance / 2) ** 2;
    roots[a] = merge(roots[a], roots[b], height);
    parents[b] = a;
    heights.push(height);
  }
  let cutoff = height;
  if (heights.length > 2) {
    const last = heights.length - 1, step = (height - heights[0]) / heights.length;
    const dx = last * step, dy = height - heights[0], denominator = Math.hypot(dx, dy);
    let maxError = -1, selected = -1, angle = 0;
    for (let i = 1; i < last; i++) {
      const error = denominator ? Math.abs(dy * i * step - dx * heights[i] + dx * heights[0]) / denominator : 0;
      if (error > maxError) {
        maxError = error; selected = i;
        angle = Math.atan((height - heights[i]) / ((last - i) * step)) - Math.atan(heights[i] / (i * step));
      }
    }
    if (selected >= 0 && !(angle < 20 * Math.PI / 180)) cutoff = heights[selected];
  }
  const result: any[] = [];
  const cut = (node: any) => { if (node.height > cutoff) node.children.forEach(cut); else result.push(node); };
  cut(roots[find(0)]);
  return result;
}

function leaves(node: any) { return node.children.length ? node.children.flatMap(leaves) : [node]; }
function topLeft(node: any) { const b = node.bounds; return mean([point(b.left, b.top), node.edges.left.start, node.edges.top.start]); }
function bottomLeft(node: any) { const b = node.bounds; return mean([point(b.left, b.bottom), node.edges.left.end, node.edges.bottom.start]); }
function topRight(node: any) { const b = node.bounds; return mean([point(b.right, b.top), node.edges.right.start, node.edges.top.end]); }
function readingOrder(nodes: any, start: any) {
  const remaining = [...nodes], ordered = [];
  let anchors = [{ ...start, weight: 1 }];
  while (remaining.length) {
    let index = 0, best = Infinity;
    remaining.forEach((node, i) => anchors.forEach(anchor => {
      const p = topLeft(node), distance = Math.hypot(p.x - anchor.x, p.y - anchor.y) * anchor.weight;
      if (distance < best) { best = distance; index = i; }
    }));
    const [next] = remaining.splice(index, 1);
    ordered.push(next);
    anchors = [{ ...bottomLeft(next), weight: 1 }, { ...topRight(next), weight: 0.6 }];
  }
  return ordered;
}

const visualDistance = (a: any, b: any) => {
  const x = Math.max(0, Math.max(a.bounds.left, b.bounds.left) - Math.min(a.bounds.right, b.bounds.right));
  const y = Math.max(0, Math.max(a.bounds.top, b.bounds.top) - Math.min(a.bounds.bottom, b.bounds.bottom));
  return Math.hypot(x, y) * (a.color === b.color ? 0.9 : 1);
};
const columnDistance = (a: any, b: any) => {
  const overlap = Math.max(0, Math.min(a.bounds.right, b.bounds.right) - Math.max(a.bounds.left, b.bounds.left));
  const width = Math.min(a.bounds.right - a.bounds.left, b.bounds.right - b.bounds.left);
  return overlap / width > 0.5 ? 2 : 1000;
};

export function orderCanvasItems(entries: any, getDimensions: any) {
  const nodes = entries.map((entry: any) => leaf(entry, getDimensions(entry.item)));
  return readingOrder(cluster(nodes, visualDistance), point(0, 0)).flatMap(group =>
    cluster(leaves(group), columnDistance).sort((a: any, b: any) => a.bounds.left - b.bounds.left).flatMap((column: any) =>
      readingOrder(leaves(column), point(column.bounds.left, column.bounds.top)).map(node => node.entry)));
}
