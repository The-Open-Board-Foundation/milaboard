const FIT_ZOOM_MAX = 1.3;
const FIT_ZOOM_OUT_MAX = 0.8;
const CONTENT_MARGIN_FACTOR = 1.4;
const CONTENT_MARGIN_LIMIT = 300;
const SMALL_CONTENT_PADDING = 40;

const finiteSize = (size: any) => Number.isFinite(size) && size >= 0;

/** Keep the authenticated canvas document at least as large as the viewport. */
export function getAuthenticatedCanvasDocumentSize(bounds: any, viewport: any, interfaceScale = 1, previousSize: any = null, zoomScale = 1) {
  if (!bounds) {
    return {
      width: viewport.width,
      height: viewport.height
    };
  }
  const unitScale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const nativeGridUnit = 10 * unitScale;
  const previousWidth = finiteSize(previousSize?.width) ? previousSize.width : 0;
  const previousHeight = finiteSize(previousSize?.height) ? previousSize.height : 0;
  const rawRight = (bounds?.maxX || 0) * unitScale;
  const rawBottom = (bounds?.maxY || 0) * unitScale;
  const isZoomedIn = Number.isFinite(zoomScale) && zoomScale >= 1;
  const rightPadding = (isZoomedIn ? 50 : 5) * nativeGridUnit;
  const bottomPadding = (isZoomedIn ? 40 : 5) * nativeGridUnit;
  const shouldGrowWidth = isZoomedIn || rawRight > previousWidth;
  const shouldGrowHeight = isZoomedIn || rawBottom > previousHeight;
  const candidateWidth = shouldGrowWidth
    ? Math.round(Math.max(previousWidth, rawRight + rightPadding))
    : previousWidth;
  const candidateHeight = shouldGrowHeight
    ? Math.round(Math.max(previousHeight, rawBottom + bottomPadding))
    : previousHeight;

  return {
    width: Math.max(viewport.width, candidateWidth),
    height: Math.max(viewport.height, candidateHeight)
  };
}

const getCenteredZoomAnchor = ({ currentScale, targetScale, initialTranslation, padding, scroll, documentSize, viewportSize }: any) => {
  const scaleRatio = targetScale / currentScale;
  if (!Number.isFinite(scaleRatio) || scaleRatio === 1) return initialTranslation;

  const startAnchor = (scaleRatio * initialTranslation - scroll - padding) / (scaleRatio - 1);
  if (padding > 0) return startAnchor;

  const initialTotalTranslation = scroll - initialTranslation;
  const scrollableMagnitude = documentSize * currentScale - viewportSize;
  const scrollRatio = scrollableMagnitude === 0 ? 0 : initialTotalTranslation / scrollableMagnitude;
  const endAnchor = (
    viewportSize + initialTotalTranslation - documentSize * targetScale - padding
  ) / (1 - scaleRatio);

  return (1 - scrollRatio) * startAnchor + scrollRatio * endAnchor;
};

const getTargetPadding = (viewportSize: any, contentSize: any, targetScale: any) => {
  return Math.max((viewportSize - contentSize * targetScale) / 2, 0);
};

/** Calculate the authenticated fit translation from the current net canvas transform. */
export function getAuthenticatedFitTranslation({
  contentRect,
  viewport,
  documentSize,
  currentTransform,
  currentMatrixTranslation = null,
  canvasScroll = null,
  targetScale,
  interfaceScale = 1
}: any) {
  const unitScale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const currentScale = currentTransform.scale / unitScale;
  if (!Number.isFinite(currentScale) || currentScale <= 0
    || !Number.isFinite(targetScale) || targetScale <= 0) return null;

  let matrixTranslation = currentMatrixTranslation || { x: currentTransform.x, y: currentTransform.y };
  let scroll = canvasScroll || { x: 0, y: 0 };
  if (!currentMatrixTranslation && !canvasScroll && currentScale === 1) {
    // At 100%, native normally stores a negative viewport offset as scroll.
    // Use that representation where scroll remains nonnegative.
    scroll = {
      x: Math.max(-currentTransform.x, 0),
      y: Math.max(-currentTransform.y, 0)
    };
    matrixTranslation = {
      x: currentTransform.x + scroll.x,
      y: currentTransform.y + scroll.y
    };
  }

  const startsAtTarget = currentScale === targetScale;
  const anchorScale = startsAtTarget ? 1 : currentScale;
  const initialTranslation = startsAtTarget
    ? { x: 0, y: 0 }
    : {
      x: matrixTranslation.x + currentScale * contentRect.x,
      y: matrixTranslation.y + currentScale * contentRect.y
    };
  const padding = {
    x: getTargetPadding(viewport.width, contentRect.width, targetScale),
    y: getTargetPadding(viewport.height, contentRect.height, targetScale)
  };
  const targetPoint = {
    x: getCenteredZoomAnchor({
      currentScale: anchorScale,
      targetScale,
      initialTranslation: initialTranslation.x,
      padding: padding.x,
      scroll: scroll.x,
      documentSize: documentSize.width,
      viewportSize: viewport.width
    }),
    y: getCenteredZoomAnchor({
      currentScale: anchorScale,
      targetScale,
      initialTranslation: initialTranslation.y,
      padding: padding.y,
      scroll: scroll.y,
      documentSize: documentSize.height,
      viewportSize: viewport.height
    })
  };
  if (![targetPoint.x, targetPoint.y].every(Number.isFinite)) return null;

  const scaleRatio = targetScale / currentScale;
  const translation = {
    // Fit commits with scroll reset to zero. Native subtracts the prior scroll
    // from the newly calculated matrix translation during that commit.
    x: targetPoint.x - (targetPoint.x - matrixTranslation.x) * scaleRatio - scroll.x,
    y: targetPoint.y - (targetPoint.y - matrixTranslation.y) * scaleRatio - scroll.y
  };
  return [translation.x, translation.y].every(Number.isFinite)
    ? { ...translation, transformationPoint: { x: targetPoint.x - scroll.x, y: targetPoint.y - scroll.y } }
    : null;
}

const clamp = (value: any, minimum: any, maximum: any) => Math.max(minimum, Math.min(maximum, value));

const getTransformBoundary = ({ scale, translation, scroll, documentSize, viewport }: any) => {
  const visiblePadding = {
    left: translation.x - scroll.x,
    top: translation.y - scroll.y,
    right: viewport.width + scroll.x - translation.x - documentSize.width * scale,
    bottom: viewport.height + scroll.y - translation.y - documentSize.height * scale
  };

  if (scale < 1) {
    return {
      left: Math.ceil(visiblePadding.left / (1 - scale) + scroll.x),
      top: Math.ceil(visiblePadding.top / (1 - scale) + scroll.y),
      right: Math.floor(translation.x + documentSize.width * scale - (visiblePadding.right * scale) / (1 - scale)),
      bottom: Math.floor(translation.y + documentSize.height * scale - (visiblePadding.bottom * scale) / (1 - scale))
    };
  }

  return {
    left: (translation.x + documentSize.width * scale - scroll.x - viewport.width) / (1 - scale) + viewport.width + scroll.x,
    top: (translation.y + documentSize.height * scale - scroll.y - viewport.height) / (1 - scale) + viewport.height + scroll.y,
    right: scroll.x + (translation.x - scroll.x) / (1 - scale),
    bottom: scroll.y + (translation.y - scroll.y) / (1 - scale)
  };
};

const clampCachedResetPoint = (point: any, props: any) => {
  const boundary = getTransformBoundary(props);
  return {
    x: clamp(point.x, boundary.left, boundary.right),
    y: clamp(point.y, boundary.top, boundary.bottom)
  };
};

const getLimitedEventResetPoint = (eventPosition: any, props: any) => {
  const transformedBounds = {
    left: props.translation.x,
    top: props.translation.y,
    right: props.translation.x + props.documentSize.width * props.scale,
    bottom: props.translation.y + props.documentSize.height * props.scale
  };
  const pointInTransformedDocument = {
    x: eventPosition.x - (props.viewport.left - props.scroll.x),
    y: eventPosition.y - (props.viewport.top - props.scroll.y)
  };
  const clampedDocumentPoint = {
    x: clamp(pointInTransformedDocument.x, transformedBounds.left, transformedBounds.right),
    y: clamp(pointInTransformedDocument.y, transformedBounds.top, transformedBounds.bottom)
  };
  const boundary = getTransformBoundary(props);
  return {
    x: clamp(clampedDocumentPoint.x, boundary.left, boundary.right),
    y: clamp(clampedDocumentPoint.y, boundary.top, boundary.bottom)
  };
};

/** Calculate the source-limited return to 100%, including the new viewport scroll. */
export function getAuthenticatedFitReset({
  viewport,
  documentSize,
  currentScale,
  matrixTranslation,
  scroll = { x: 0, y: 0 },
  cachedTransformationPoint = null,
  useCachedTransformationPoint = false,
  eventPosition = { x: 0, y: 0 },
  roundingQuantum = 1
}: any) {
  if (!Number.isFinite(currentScale) || currentScale <= 0
    || !Number.isFinite(roundingQuantum) || roundingQuantum <= 0) return null;
  if (currentScale === 1) {
    const scrollSize = {
      x: clamp(scroll.x - matrixTranslation.x, 0, Math.max(0, documentSize.width - viewport.width)),
      y: clamp(scroll.y - matrixTranslation.y, 0, Math.max(0, documentSize.height - viewport.height))
    };
    return {
      x: -scrollSize.x,
      y: -scrollSize.y,
      scale: 1,
      scroll: scrollSize,
      transformationPoint: cachedTransformationPoint || eventPosition
    };
  }
  const props = { scale: currentScale, translation: matrixTranslation, scroll, documentSize, viewport };
  const point = useCachedTransformationPoint && currentScale < 1 && cachedTransformationPoint
    ? clampCachedResetPoint(cachedTransformationPoint, props)
    : getLimitedEventResetPoint(eventPosition, props);
  if (![point.x, point.y].every(Number.isFinite)) return null;

  const scaleRatio = 1 / currentScale;
  let nextTranslation = {
    x: point.x - (point.x - matrixTranslation.x) * scaleRatio,
    y: point.y - (point.y - matrixTranslation.y) * scaleRatio
  };
  nextTranslation = {
    x: Math.round(nextTranslation.x / roundingQuantum) * roundingQuantum,
    y: Math.round(nextTranslation.y / roundingQuantum) * roundingQuantum
  };
  if (currentScale < 1) {
    nextTranslation.x = Math.min(nextTranslation.x, scroll.x);
    nextTranslation.y = Math.min(nextTranslation.y, scroll.y);
  }

  const scrollSize = {
    x: clamp(scroll.x - nextTranslation.x, 0, Math.max(0, documentSize.width - viewport.width)),
    y: clamp(scroll.y - nextTranslation.y, 0, Math.max(0, documentSize.height - viewport.height))
  };
  if (![nextTranslation.x, nextTranslation.y, scrollSize.x, scrollSize.y].every(Number.isFinite)) return null;
  return {
    x: -scrollSize.x,
    y: -scrollSize.y,
    scale: 1,
    scroll: scrollSize,
    transformationPoint: point
  };
}

export function areAuthenticatedFitRectsEqual(first: any, second: any) {
  return !!first && !!second
    && first.x === second.x && first.y === second.y
    && first.width === second.width && first.height === second.height;
}

/** Return the authenticated fit rectangle and zoom ratio in 100% CSS units. */
export function getAuthenticatedFitGeometry(bounds: any, viewport: any, interfaceScale = 1) {
  const unitScale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const left = (bounds?.minX ?? 0) * unitScale;
  const top = (bounds?.minY ?? 0) * unitScale;
  const right = (bounds?.maxX ?? 0) * unitScale;
  const bottom = (bounds?.maxY ?? 0) * unitScale;
  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);
  let contentRect;

  if (width < viewport.width && height < viewport.height) {
    contentRect = {
      x: left - SMALL_CONTENT_PADDING,
      y: top - SMALL_CONTENT_PADDING,
      width: width + SMALL_CONTENT_PADDING * 2,
      height: height + SMALL_CONTENT_PADDING * 2
    };
  } else {
    const marginX = Math.min(left, CONTENT_MARGIN_LIMIT);
    const marginY = Math.min(top, CONTENT_MARGIN_LIMIT);
    const paddedWidth = width + marginX * 2;
    const paddedHeight = height + marginY * 2;
    contentRect = {
      x: left - marginX,
      y: top - marginY,
      width: Math.max(paddedWidth, viewport.width),
      height: Math.max(paddedHeight, viewport.height)
    };
  }

  const fitRatio = Math.min(viewport.width / contentRect.width, viewport.height / contentRect.height);
  const scale = fitRatio > 1
    ? Math.min(fitRatio, FIT_ZOOM_MAX)
    : Math.min(FIT_ZOOM_OUT_MAX, fitRatio / CONTENT_MARGIN_FACTOR);

  return { contentRect, scale };
}

/** Match the native Z action: fit, or return to 100% when fit is already reached. */
export function getAuthenticatedFitToggleScale(currentScale: any, fitScale: any) {
  const tolerance = Math.min(0.01, Math.abs(fitScale) * 0.1);
  if (Math.abs(currentScale - fitScale) < tolerance) return 1;
  if (currentScale < 1 && currentScale < fitScale && fitScale < 1) return 1;
  if (currentScale > 1 && currentScale > fitScale && fitScale > 1) return 1;
  return fitScale;
}
