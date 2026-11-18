import { itemSection } from './itemSections';

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;

/** Validate the exact, additive server-side translation operation shape. */
export const isItemTranslateOperation = (operation: any) => Boolean(operation)
  && typeof operation === 'object' && !Array.isArray(operation)
  && Object.keys(operation).length === 6
  && operation.type === 'item.translate'
  && typeof operation.boardId === 'string' && ID_PATTERN.test(operation.boardId)
  && typeof operation.itemId === 'string' && ID_PATTERN.test(operation.itemId)
  && Number.isSafeInteger(operation.expectedItemRevision) && operation.expectedItemRevision >= 0
  && Number.isFinite(operation.dx) && Number.isFinite(operation.dy)
  && (operation.dx !== 0 || operation.dy !== 0);

const finitePoint = (point: any) => point && typeof point === 'object' && !Array.isArray(point)
  && Number.isFinite(point.x) && Number.isFinite(point.y);

/** Return a translated canvas item, or null when its geometry is not movable. */
export const translateItemPosition = (item: any, dx: any, dy: any) => {
  if (!item || typeof item !== 'object' || !Number.isFinite(dx) || !Number.isFinite(dy)
      || (dx === 0 && dy === 0) || itemSection(item) !== 'canvas' || item.data?.locked === true
      || !Number.isFinite(item.x) || !Number.isFinite(item.y)) return null;
  const x = item.x + dx;
  const y = item.y + dy;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (item.type !== 'arrow') return { ...item, x, y };

  const data = item.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)
      || data.startId || data.endId || !finitePoint(data.startPoint) || !finitePoint(data.endPoint)) return null;
  const startPoint = { ...data.startPoint, x: data.startPoint.x + dx, y: data.startPoint.y + dy };
  const endPoint = { ...data.endPoint, x: data.endPoint.x + dx, y: data.endPoint.y + dy };
  if (![startPoint.x, startPoint.y, endPoint.x, endPoint.y].every(Number.isFinite)) return null;
  return { ...item, x, y, data: { ...data, startPoint, endPoint } };
};
