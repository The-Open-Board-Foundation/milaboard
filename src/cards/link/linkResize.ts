import { getLinkFrameResizeGeometry, getLinkImageFrameResizePatch, getLinkMediaResizePatch } from './linkMediaResize';

const isPositiveNumber = (value: any) => Number.isFinite(value) && value > 0;

const getDragScale = (distance: number, startDistance: any) => (isPositiveNumber(startDistance) ? distance / startDistance : 1);

const getMeasuredNonMediaHeight = (activeDrag: any, requestedWidthGU: number, mediaOnlyDisplay: string, nonMediaHeightPx: any) => (
  requestedWidthGU < 12 || mediaOnlyDisplay !== 'showAll'
    ? 0
    : (activeDrag.measuredNonMediaHeightPx ?? nonMediaHeightPx)
);

export const getRichMediaResizeData = (activeDrag: any, currentItem: any, worldPoint: any, interfaceScale: any, nonMediaHeightPx: any, commit = false): any => {
  const scale = isPositiveNumber(interfaceScale) ? interfaceScale : 1;
  const distanceX = worldPoint.x - activeDrag.resizeOriginX;
  const distanceY = worldPoint.y - activeDrag.resizeOriginY;
  const requestedWidthGU = Math.max(4, activeDrag.startWidthGU * getDragScale(distanceX, activeDrag.resizeStartDistance));
  const requestedHeightGU = Math.max(4, activeDrag.startOuterHeightGU * getDragScale(distanceY, activeDrag.resizeStartDistanceY));
  const mediaOnlyDisplay = activeDrag.contentVisibility || currentItem.data.mediaOnlyDisplay || 'showAll';
  const measuredNonMediaHeightPx = getMeasuredNonMediaHeight(activeDrag, requestedWidthGU, mediaOnlyDisplay, nonMediaHeightPx);
  const patch = getLinkMediaResizePatch({
    requestedWidthGU,
    requestedHeightGU,
    gridSizePx: 10 * scale,
    nonMediaHeightPx: measuredNonMediaHeightPx,
    media: currentItem.data.media,
    mediaOnlyDisplay,
    allowMediaOnlyTooSmall: false,
    commit
  });
  return patch ? {
    ...patch,
    mediaOnlyDisplay,
    requestedOuterWidthGU: patch.widthGU,
    requestedOuterHeightGU: requestedHeightGU
  } : null;
};

export const getRichMediaNonMediaHeight = (activeDrag: any, zoomScale: any, interfaceScale: any) => {
  const card = activeDrag.richCardElement || activeDrag.imageCardElement;
  const frame = card?.querySelector?.(activeDrag.imageCardElement ? '.link-image-frame' : '.link-video-frame');
  const cardRect = card?.getBoundingClientRect?.();
  const frameRect = frame?.getBoundingClientRect?.();
  if (!cardRect || !frameRect) return activeDrag.latestNonMediaHeightPx ?? activeDrag.startNonMediaHeightPx ?? 0;
  const zoom = Number.isFinite(zoomScale) && zoomScale > 0 ? zoomScale : 1;
  const measured = Math.max(0, (cardRect.height - frameRect.height) / zoom * (interfaceScale || 1));
  if (measured > 0) activeDrag.latestNonMediaHeightPx = measured;
  return activeDrag.latestNonMediaHeightPx ?? activeDrag.startNonMediaHeightPx ?? measured;
};

export const hasSameLinkImageResizeIdentity = (item: any, identity: any) => item?.type === 'link'
  && item.data?.url === identity?.url
  && item.data?.image === identity?.image
  && item.data?.mediaType === identity?.mediaType
  && item.data?.imageSize?.width === identity?.imageSize?.width
  && item.data?.imageSize?.height === identity?.imageSize?.height;

export const isImageResizeUnlockModifierDown = (event: any) => {
  const platform = typeof navigator !== 'undefined' ? `${navigator.platform || ''} ${navigator.userAgent || ''}` : '';
  return /Mac|iPhone|iPad/i.test(platform) ? Boolean(event?.metaKey) : Boolean(event?.ctrlKey);
};

const getImageResizeContentVisibility = (activeDrag: any, currentItem: any, aspectLocked: boolean) => {
  if (activeDrag.contentVisibility === 'mediaOnly-preference') return 'mediaOnly-preference';
  if (aspectLocked) {
    activeDrag.contentVisibility = 'showAll';
    return 'showAll';
  }
  return activeDrag.contentVisibility || currentItem.data.mediaOnlyDisplay || 'showAll';
};

export const getLinkImageResizeData = (activeDrag: any, currentItem: any, worldPoint: any, interfaceScale: any, nonMediaHeightPx: any, commit = false): any => {
  const scale = isPositiveNumber(interfaceScale) ? interfaceScale : 1;
  const rawScaleX = getDragScale(worldPoint.x - activeDrag.resizeOriginX, activeDrag.resizeStartDistance);
  const rawScaleY = getDragScale(worldPoint.y - activeDrag.resizeOriginY, activeDrag.resizeStartDistanceY);
  const aspectLocked = activeDrag.imageAspectLockEnabled && !activeDrag.imageResizeModifierDown;
  const mediaOnlyDisplay = getImageResizeContentVisibility(activeDrag, currentItem, aspectLocked);
  const minimumWidthScale = 4 / activeDrag.startWidthGU;
  const minimumHeightScale = 4 / activeDrag.startOuterHeightGU;
  const minimumLockedScale = Math.max(minimumWidthScale, 4 / activeDrag.startMediaHeightGU);
  const scaleX = Math.max(aspectLocked ? minimumLockedScale : minimumWidthScale, rawScaleX);
  const scaleY = aspectLocked ? scaleX : Math.max(minimumHeightScale, rawScaleY);
  const requestedWidthGU = Math.max(4, activeDrag.startWidthGU * scaleX);
  const requestedHeightGU = Math.max(4, activeDrag.startOuterHeightGU * scaleY);
  const measuredNonMediaHeightPx = getMeasuredNonMediaHeight(activeDrag, requestedWidthGU, mediaOnlyDisplay, nonMediaHeightPx);
  const options = {
    requestedWidthGU,
    requestedHeightGU,
    gridSizePx: 10 * scale,
    nonMediaHeightPx: measuredNonMediaHeightPx,
    imageSize: activeDrag.startImageSize,
    mediaOnlyDisplay,
    allowMediaOnlyTooSmall: false,
    commit
  };
  if (!aspectLocked) {
    const patch = getLinkImageFrameResizePatch(options);
    return patch ? { ...patch, mediaOnlyDisplay, requestedOuterWidthGU: patch.widthGU, requestedOuterHeightGU: requestedHeightGU } : null;
  }
  const geometry = getLinkFrameResizeGeometry({ ...options, sourceDimensions: activeDrag.startImageSize });
  return geometry ? {
    widthGU: geometry.widthGU,
    width: geometry.width,
    updateFrameSize: false,
    mediaOnlyDisplay,
    requestedOuterWidthGU: geometry.widthGU,
    requestedOuterHeightGU: requestedHeightGU
  } : null;
};

