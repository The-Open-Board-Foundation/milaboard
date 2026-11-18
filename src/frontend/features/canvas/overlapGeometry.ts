import { itemSection } from '../../../shared/domain/itemSections';

const LINE_WRAPPER_WIDTH = 12;
const LINE_WRAPPER_HEIGHT = 13;
const LINE_COLLISION_HEIGHT = 12;

const validSize = (size: any) => Boolean(size)
  && Number.isFinite(size.width) && size.width > 0
  && Number.isFinite(size.height) && size.height > 0;

const validRect = (rect: any) => Boolean(rect)
  && [rect.left, rect.top, rect.right, rect.bottom, rect.width, rect.height].every(Number.isFinite)
  && rect.right > rect.left && rect.bottom > rect.top
  && rect.width > 0 && rect.height > 0;

const makeRect = (left: any, top: any, width: any, height: any) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height
});

const getLineCollisionRect = (item: any) => {
  const { data } = item;
  if (data?.startId || data?.endId) return null;
  const start = data?.startPoint;
  const end = data?.endPoint;
  if (![start?.x, start?.y, end?.x, end?.y].every(Number.isFinite) || start.y !== end.y) return null;

  // Native line collision uses the line element's measured left edge and the
  // signed endpoint delta for width. The renderer's raw wrapper stays 12×13px.
  return makeRect(item.x, item.y, end.x - start.x, LINE_COLLISION_HEIGHT);
};

/**
 * Convert a board item and its measured content size to solver geometry.
 * Item positions and measured dimensions are canvas-world CSS pixels. The
 * solver stores item Y positions in grid rows, so locationY is converted here.
 */
export const getOverlapCandidate = (item: any, measuredSize: any, gridSize: any) => {
  if (!item || typeof item.id !== 'string' || !item.id
      || !Number.isFinite(item.x) || !Number.isFinite(item.y)
      || !Number.isFinite(gridSize) || gridSize <= 0) return null;

  const isLine = item.type === 'arrow';
  const measurementSize = isLine
    ? { width: LINE_WRAPPER_WIDTH, height: LINE_WRAPPER_HEIGHT }
    : measuredSize;
  if (!validSize(measurementSize)) return null;

  const measurementRect = makeRect(item.x, item.y, measurementSize.width, measurementSize.height);
  const rect = isLine ? getLineCollisionRect(item) : measurementRect;
  if (!validRect(rect)) return null;

  return {
    id: item.id,
    section: itemSection(item),
    locked: item.data?.locked === true,
    annotation: false,
    isLine,
    locationY: item.y / gridSize,
    rect,
    measurementRect
  };
};

/**
 * Convert one stable measured size transition into solver source rectangles.
 * A move, section change, or stale measurement cannot become a resize source.
 */
export const getOverlapSourceTransition = (item: any, transition: any, gridSize: any) => {
  const previous = transition?.previous;
  const current = transition?.current;
  if (!item || !previous || !current || !Number.isFinite(gridSize) || gridSize <= 0
      || !Number.isFinite(item.x) || !Number.isFinite(item.y)
      || previous.x !== current.x || previous.y !== current.y
      || previous.section !== current.section
      || current.x !== item.x || current.y !== item.y
      || current.section !== itemSection(item)
      || !validSize(previous) || !validSize(current)) return null;

  const beforeSourceRect = makeRect(previous.x, previous.y, previous.width, previous.height);
  const afterSourceRect = makeRect(current.x, current.y, current.width, current.height);
  if (!validRect(beforeSourceRect) || !validRect(afterSourceRect)) return null;
  return { sourceId: item.id, beforeSourceRect, afterSourceRect };
};
