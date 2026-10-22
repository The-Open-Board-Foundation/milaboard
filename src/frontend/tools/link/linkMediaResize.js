import { getLinkMediaDimensions, isValidLinkMedia } from '../../../shared/domain/linkMedia.js';

export const LINK_MEDIA_ONLY_DISPLAY = Object.freeze({
  SHOW_ALL: 'showAll',
  TOO_SMALL: 'mediaOnly-tooSmall',
  PREFERENCE: 'mediaOnly-preference'
});

/** Remove an explicit resized frame on the first native-style double-click. */
export const getLinkMediaResetPatch = media => {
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
export const getLinkMediaToggledDefaultWidthGU = (widthGU, media, gridSizePx) => {
  if (!Number.isFinite(widthGU) || !isValidLinkMedia(media) || !Number.isFinite(gridSizePx) || gridSizePx <= 0) return null;
  const defaultMediaWidth = Number.isFinite(media.originalWidth) ? media.originalWidth : media.width;
  if (!Number.isFinite(defaultMediaWidth)) return null;
  return widthGU === 34 ? defaultMediaWidth / gridSizePx : 34;
};

/**
 * Convert a free-aspect RICH media resize into saved item and frame fields.
 * Requested outer size is in GU. Grid and measured non-media height are CSS px.
 * Call this with the latest measured non-media height for each resize update.
 * @param {any} options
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
  commit = true
} = {}) => {
  if (!isValidLinkMedia(media)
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
  // Native computes the media size from the unrounded snapped drag width,
  // then uses the rounded card width to derive the committed aspect ratio.
  const requestedMediaWidthPx = Math.max(minWidthGU * gridSizePx, snappedWidthGU * gridSizePx);
  const isPreference = mediaOnlyDisplay === LINK_MEDIA_ONLY_DISPLAY.PREFERENCE;
  const measuredNonMediaHeightPx = isPreference ? 0 : nonMediaHeightPx;
  const requestedMediaHeightPx = requestedHeightGU * gridSizePx - measuredNonMediaHeightPx;
  const tooSmall = !isPreference && requestedMediaHeightPx < minHeightGU * gridSizePx;
  // When content becomes too short, native hides it and recalculates the media
  // frame against the full outer height. A user media-only preference also
  // measures with no non-media area.
  const effectiveNonMediaHeightPx = tooSmall ? 0 : measuredNonMediaHeightPx;
  const mediaHeightPx = Math.max(
    minHeightGU * gridSizePx,
    requestedHeightGU * gridSizePx - effectiveNonMediaHeightPx
  );

  const targetHeightGU = (outputWidthGU / requestedMediaWidthPx) * mediaHeightPx;
  const currentDimensions = getLinkMediaDimensions(media);
  const originalWidth = media.originalWidth ?? currentDimensions?.width;
  const originalHeight = media.originalHeight ?? currentDimensions?.height;
  const mediaWidth = commit
    ? Math.round(requestedMediaWidthPx / gridSizePx) * gridSizePx - 2
    : requestedMediaWidthPx - 2;
  const mediaHeight = commit
    ? Math.round(targetHeightGU) * gridSizePx - 2
    : mediaHeightPx;
  if (mediaWidth <= 0 || mediaHeight <= 0 || mediaWidth > 16_384 || mediaHeight > 16_384) return null;
  const resizedMedia = {
    ...media,
    ...(Number.isFinite(originalWidth) && Number.isFinite(originalHeight) ? { originalWidth, originalHeight } : {}),
    width: mediaWidth,
    height: mediaHeight
  };

  return {
    widthGU: outputWidthGU,
    width: outputWidthGU * 10 - 2,
    media: resizedMedia,
    mediaOnlyDisplay: isPreference
      ? LINK_MEDIA_ONLY_DISPLAY.PREFERENCE
      : (tooSmall ? LINK_MEDIA_ONLY_DISPLAY.TOO_SMALL : LINK_MEDIA_ONLY_DISPLAY.SHOW_ALL)
  };
};
