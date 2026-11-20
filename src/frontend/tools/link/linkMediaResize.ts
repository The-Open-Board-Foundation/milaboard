import { getLinkMediaDimensions, isValidLinkMedia } from '../../../shared/domain/linkMedia';
import { isValidLinkImageSize } from '../../../shared/domain/linkImage';

export interface LinkFrameResizeOptions {
  requestedWidthGU: number;
  requestedHeightGU: number;
  gridSizePx: number;
  nonMediaHeightPx?: number;
  sourceDimensions?: unknown;
  minWidthGU?: number;
  minHeightGU?: number;
  isMultiResizingOrAnimating?: boolean;
  mediaOnlyDisplay?: string;
  allowMediaOnlyTooSmall?: boolean;
  commit?: boolean;
}

export const LINK_MEDIA_ONLY_DISPLAY = Object.freeze({
  SHOW_ALL: 'showAll',
  TOO_SMALL: 'mediaOnly-tooSmall',
  PREFERENCE: 'mediaOnly-preference'
});

/** Remove an explicit resized frame on the first native-style double-click. */
export const getLinkMediaResetPatch = (media: unknown) => {
  if (!isValidLinkMedia(media) || !Number.isFinite(media.width) || !Number.isFinite(media.height)) return null;
  const { width, height, ...rest } = media;
  return {
    media: {
      ...rest,
      originalWidth: media.originalWidth ?? width,
      originalHeight: media.originalHeight ?? height
    },
    mediaOnlyDisplay: LINK_MEDIA_ONLY_DISPLAY.SHOW_ALL
  };
};

/** Toggle between the native 34 GU default and the original media width. */
export const getLinkMediaToggledDefaultWidthGU = (widthGU: number, media: unknown, gridSizePx: number): number | null => {
  if (!Number.isFinite(widthGU) || !isValidLinkMedia(media) || !Number.isFinite(gridSizePx) || gridSizePx <= 0) return null;
  const defaultMediaWidth = media.originalWidth !== undefined && Number.isFinite(media.originalWidth) ? media.originalWidth : media.width;
  if (defaultMediaWidth === undefined || !Number.isFinite(defaultMediaWidth)) return null;
  return widthGU === 34 ? defaultMediaWidth / gridSizePx : 34;
};

/** Shared numeric frame geometry. Provider and image data remain separate schemas. */

export const getLinkFrameResizeGeometry = ({
  requestedWidthGU,
  requestedHeightGU,
  gridSizePx,
  nonMediaHeightPx = 0,
  sourceDimensions,
  minWidthGU = 4,
  minHeightGU = 4,
  isMultiResizingOrAnimating = false,
  mediaOnlyDisplay,
  allowMediaOnlyTooSmall = true,
  commit = true
}: LinkFrameResizeOptions) => {
  if (!isValidLinkImageSize(sourceDimensions)
      || !Number.isFinite(requestedWidthGU) || requestedWidthGU <= 0
      || !Number.isFinite(requestedHeightGU) || requestedHeightGU <= 0
      || !Number.isFinite(gridSizePx) || gridSizePx <= 0
      || !Number.isFinite(nonMediaHeightPx) || nonMediaHeightPx < 0
      || !Number.isFinite(minWidthGU) || minWidthGU <= 0
      || !Number.isFinite(minHeightGU) || minHeightGU <= 0) return null;

  const snappedWidthGU = !isMultiResizingOrAnimating && Math.abs(requestedWidthGU - 34) < 2
    ? 34
    : requestedWidthGU;
  const widthGU = Math.max(Math.round(snappedWidthGU), minWidthGU);
  const outputWidthGU = commit ? widthGU : Math.max(minWidthGU, snappedWidthGU);
  const requestedMediaWidthPx = Math.max(minWidthGU * gridSizePx, snappedWidthGU * gridSizePx);
  const isPreference = mediaOnlyDisplay === LINK_MEDIA_ONLY_DISPLAY.PREFERENCE;
  const measuredNonMediaHeightPx = isPreference ? 0 : nonMediaHeightPx;
  const requestedMediaHeightPx = requestedHeightGU * gridSizePx - measuredNonMediaHeightPx;
  const tooSmall = allowMediaOnlyTooSmall && !isPreference && requestedMediaHeightPx < minHeightGU * gridSizePx;
  const effectiveNonMediaHeightPx = tooSmall ? 0 : measuredNonMediaHeightPx;
  const mediaHeightPx = Math.max(minHeightGU * gridSizePx, requestedHeightGU * gridSizePx - effectiveNonMediaHeightPx);
  const targetHeightGU = (outputWidthGU / requestedMediaWidthPx) * mediaHeightPx;
  const width = commit ? Math.round(requestedMediaWidthPx / gridSizePx) * gridSizePx - 2 : requestedMediaWidthPx - 2;
  const height = commit ? Math.round(targetHeightGU) * gridSizePx - 2 : mediaHeightPx;
  if (width <= 0 || height <= 0 || width > 16_384 || height > 16_384) return null;

  return {
    widthGU: outputWidthGU,
    width: outputWidthGU * 10 - 2,
    frameSize: { width, height },
    mediaOnlyDisplay: isPreference
      ? LINK_MEDIA_ONLY_DISPLAY.PREFERENCE
      : (tooSmall ? LINK_MEDIA_ONLY_DISPLAY.TOO_SMALL : LINK_MEDIA_ONLY_DISPLAY.SHOW_ALL)
  };
};

/** Keep generic link image frame data separate from the provider media schema. */
export const getLinkImageFrameResizePatch = (options: LinkFrameResizeOptions & { imageSize?: unknown }) => {
  const geometry = getLinkFrameResizeGeometry({
    ...options,
    sourceDimensions: options.sourceDimensions || options.imageSize
  });
  if (!geometry) return null;
  return {
    widthGU: geometry.widthGU,
    width: geometry.width,
    imageFrameSize: geometry.frameSize,
    updateFrameSize: true,
    mediaOnlyDisplay: geometry.mediaOnlyDisplay
  };
};

/**
 * Convert a free-aspect RICH media resize into saved item and frame fields.
 * Requested outer size is in GU. Grid and measured non-media height are CSS px.
 * Call this with the latest measured non-media height for each resize update.
*/
export const getLinkMediaResizePatch = ({
  requestedWidthGU,
  requestedHeightGU,
  gridSizePx,
  nonMediaHeightPx = 0,
  media,
  minWidthGU = 4,
  minHeightGU = 4,
  isMultiResizingOrAnimating = false,
  mediaOnlyDisplay,
  allowMediaOnlyTooSmall,
  commit = true
}: LinkFrameResizeOptions & { media: unknown }) => {
  if (!isValidLinkMedia(media)) return null;
  const currentDimensions = getLinkMediaDimensions(media);
  const geometry = getLinkFrameResizeGeometry({
    requestedWidthGU,
    requestedHeightGU,
    gridSizePx,
    nonMediaHeightPx,
    sourceDimensions: currentDimensions,
    minWidthGU,
    minHeightGU,
    isMultiResizingOrAnimating,
    mediaOnlyDisplay,
    allowMediaOnlyTooSmall,
    commit
  });
  if (!geometry) return null;
  const originalWidth = media.originalWidth ?? currentDimensions?.width;
  const originalHeight = media.originalHeight ?? currentDimensions?.height;
  const resizedMedia = {
    ...media,
    ...(Number.isFinite(originalWidth) && Number.isFinite(originalHeight) ? { originalWidth, originalHeight } : {}),
    ...geometry.frameSize
  };

  return {
    widthGU: geometry.widthGU,
    width: geometry.width,
    media: resizedMedia,
    mediaOnlyDisplay: geometry.mediaOnlyDisplay
  };
};
