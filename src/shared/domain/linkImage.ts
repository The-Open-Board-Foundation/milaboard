export const MAX_LINK_IMAGE_DIMENSION = 16_384;

/** @param {unknown} value @returns {value is { width: number, height: number }} */
export const isValidLinkImageSize = value => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  /** @type {{ width?: unknown, height?: unknown }} */
  const size = value;
  return Object.keys(size).length === 2
    && typeof size.width === 'number'
    && Number.isFinite(size.width)
    && size.width > 0
    && size.width <= MAX_LINK_IMAGE_DIMENSION
    && typeof size.height === 'number'
    && Number.isFinite(size.height)
    && size.height > 0
    && size.height <= MAX_LINK_IMAGE_DIMENSION;
};

/** @param {{ width?: number, imageSize?: unknown, gridSizePx?: number, cropInset?: number, cropToGrid?: boolean }} options */
export const getLinkImageFrameHeight = ({ width, imageSize, gridSizePx, cropInset = 2, cropToGrid = true } = {}) => {
  if (!Number.isFinite(width) || width <= 0 || !isValidLinkImageSize(imageSize)
      || !Number.isFinite(gridSizePx) || gridSizePx <= 0
      || !Number.isFinite(cropInset) || cropInset < 0) return null;
  const aspectHeight = width * imageSize.height / imageSize.width;
  if (!cropToGrid) return Math.max(0, aspectHeight);
  const gridHeight = Math.round(Math.round(aspectHeight) / gridSizePx) * gridSizePx;
  return Math.max(0, gridHeight - cropInset);
};
