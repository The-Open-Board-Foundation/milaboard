import { getLinkFrameResizeGeometry, getLinkImageFrameResizePatch, getLinkMediaResizePatch } from './linkMediaResize';

export const getRichMediaResizeData = (activeDrag: any, currentItem: any, worldPoint: any, interfaceScale: any, nonMediaHeightPx: any, commit = false): any => {
  const scale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const distanceX = worldPoint.x - activeDrag.resizeOriginX;
  const distanceY = worldPoint.y - activeDrag.resizeOriginY;
  const requestedWidthGU = Math.max(4, Number.isFinite(activeDrag.resizeStartDistance) && activeDrag.resizeStartDistance > 0
    ? activeDrag.startWidthGU * distanceX / activeDrag.resizeStartDistance
    : activeDrag.startWidthGU);
  const requestedHeightGU = Math.max(4, Number.isFinite(activeDrag.resizeStartDistanceY) && activeDrag.resizeStartDistanceY > 0
    ? activeDrag.startOuterHeightGU * distanceY / activeDrag.resizeStartDistanceY
    : activeDrag.startOuterHeightGU);
  const mediaOnlyDisplay = activeDrag.contentVisibility || currentItem.data.mediaOnlyDisplay || 'showAll';
  const measuredNonMediaHeightPx = requestedWidthGU < 12 || mediaOnlyDisplay !== 'showAll'
    ? 0
    : (activeDrag.measuredNonMediaHeightPx ?? nonMediaHeightPx);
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


export const getLinkImageResizeData = (activeDrag: any, currentItem: any, worldPoint: any, interfaceScale: any, nonMediaHeightPx: any, commit = false): any => {
  const scale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const distanceX = worldPoint.x - activeDrag.resizeOriginX;
  const distanceY = worldPoint.y - activeDrag.resizeOriginY;
  const rawScaleX = Number.isFinite(activeDrag.resizeStartDistance) && activeDrag.resizeStartDistance > 0
    ? distanceX / activeDrag.resizeStartDistance
    : 1;
  const rawScaleY = Number.isFinite(activeDrag.resizeStartDistanceY) && activeDrag.resizeStartDistanceY > 0
    ? distanceY / activeDrag.resizeStartDistanceY
    : 1;
  const unlockModifier = Boolean(activeDrag.imageResizeModifierDown);
  const aspectLocked = activeDrag.imageAspectLockEnabled && !unlockModifier;
  const mediaOnlyDisplay = activeDrag.contentVisibility === 'mediaOnly-preference'
    ? 'mediaOnly-preference'
    : (aspectLocked ? 'showAll' : (activeDrag.contentVisibility || currentItem.data.mediaOnlyDisplay || 'showAll'));
  if (aspectLocked && activeDrag.contentVisibility !== 'mediaOnly-preference') activeDrag.contentVisibility = 'showAll';
  const minimumWidthScale = 4 / activeDrag.startWidthGU;
  const minimumHeightScale = 4 / activeDrag.startOuterHeightGU;
  const minimumLockedScale = Math.max(minimumWidthScale, 4 / activeDrag.startMediaHeightGU);
  const scaleX = Math.max(aspectLocked ? minimumLockedScale : minimumWidthScale, rawScaleX);
  const scaleY = aspectLocked ? scaleX : Math.max(minimumHeightScale, rawScaleY);
  const requestedWidthGU = Math.max(4, activeDrag.startWidthGU * scaleX);
  const requestedHeightGU = Math.max(4, activeDrag.startOuterHeightGU * scaleY);
  const measuredNonMediaHeightPx = requestedWidthGU < 12 || mediaOnlyDisplay !== 'showAll'
    ? 0
    : (activeDrag.measuredNonMediaHeightPx ?? nonMediaHeightPx);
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

