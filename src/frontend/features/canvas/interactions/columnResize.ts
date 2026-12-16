import { getDefaultItemDimensions } from '../../../../shared/domain/itemGeometry';

export const DEFAULT_COLUMN_WIDTH = getDefaultItemDimensions('column').width;

export function getColumnResizeWidth(startWidth: number, startDistance: number, distance: number) {
  if (!Number.isFinite(distance) || !Number.isFinite(startDistance) || startDistance <= 0) return startWidth;
  return Math.max(DEFAULT_COLUMN_WIDTH, startWidth * (distance / startDistance));
}
