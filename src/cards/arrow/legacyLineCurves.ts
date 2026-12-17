import { getLineControlPoint, lineCurveFromPoint } from '../../shared/domain/lineCurve';
import { itemSection, SECTION_CANVAS } from '../../shared/domain/itemSections';
import { resolveLineEndpoint } from '../../shared/domain/lineEndpoints';
import { getCachedColumnLineBounds } from '../../frontend/features/canvas/columnLineMeasurements';

function indexCanvasItems(items: any) {
  const index = new Map<any, any>();
  for (const item of items || []) {
    if (itemSection(item) !== SECTION_CANVAS) continue;
    index.set(item.id, { item, parent: null });
    if (item.type === 'column') for (const card of item.data?.cards || []) index.set(card.id, { item: card, parent: item });
  }
  return index;
}

// Capture legacy curves before an endpoint changes position or size. Mounted
// column cards use measured or cached bounds; a card without either is left untouched.
export function captureLegacyLineCurves(items: any, changedIds: any, { board, transform, getDimensions, cache, interfaceScale = 1 }: any) {
  const changed = new Set<any>(changedIds);
  if (!changed.size || !board || !transform || typeof getDimensions !== 'function') return new Map<any, any>();
  const index = indexCanvasItems(items);
  const nodes = new Map<any, any>([...board.querySelectorAll('[data-column-card-id]')]
    .map(node => [node.getAttribute('data-column-card-id'), node]));
  const boardRect = board.getBoundingClientRect(), scale = transform.scale || 1;
  const position = (id: any, point: any, anchor: any) => {
    if (!id) return point;
    const entry = index.get(id);
    if (!entry) return null;
    if (entry.parent) {
      const rect = nodes.get(id)?.getBoundingClientRect();
      if (rect?.width && rect?.height) {
        const item = { ...entry.item, x: (rect.left - boardRect.left - transform.x) / scale,
          y: (rect.top - boardRect.top - transform.y) / scale };
        return resolveLineEndpoint(item, { width: rect.width / scale, height: rect.height / scale }, anchor, point);
      }
      const cached = getCachedColumnLineBounds(cache, entry.parent, id, interfaceScale);
      return cached ? resolveLineEndpoint({ ...entry.item, x: cached.x, y: cached.y }, cached, anchor, point) : null;
    }
    const size = getDimensions(entry.item);
    return resolveLineEndpoint(entry.item, size, anchor, point);
  };
  const movesEndpoint = (id: any) => id && (changed.has(id) || changed.has(index.get(id)?.parent?.id));
  const needsPromotion = (line: any, data: any) => line.type === 'arrow' && itemSection(line) === SECTION_CANVAS
    && !data?.lineCurve && data?.cpOffset && (data.cpOffset.x || data.cpOffset.y)
    && (movesEndpoint(data.startId) || movesEndpoint(data.endId));
  const result = new Map<any, any>();
  for (const line of items || []) {
    const data = line.data;
    if (!needsPromotion(line, data)) continue;
    const start = position(data.startId, data.startPoint, data.startAnchor), end = position(data.endId, data.endPoint, data.endAnchor);
    const handle = getLineControlPoint(data, start, end);
    const curve = lineCurveFromPoint(start, end, handle);
    if (curve) result.set(line.id, { curve, offset: { ...data.cpOffset } });
  }
  return result;
}

export function applyLegacyLineCurves(items: any, promotions: any) {
  if (!promotions?.size) return items;
  return items.map((item: any) => {
    const promotion = promotions.get(item.id), data = item.data;
    if (!promotion || item.type !== 'arrow' || data?.lineCurve
        || data?.cpOffset?.x !== promotion.offset.x || data?.cpOffset?.y !== promotion.offset.y) return item;
    const next = { ...data, lineCurve: promotion.curve };
    delete next.cpOffset;
    return { ...item, data: next };
  });
}
