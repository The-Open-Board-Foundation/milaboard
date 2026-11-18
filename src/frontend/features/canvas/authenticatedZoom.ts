const CONTENT_MARGIN_FACTOR = 1.4;
const CONTENT_MARGIN_LIMIT = 300;
const MANUAL_MINIMUM_CAP = 0.4;
const ZOOM_STEP_COUNT = 4;
const ZOOM_MAXIMUM = 3;

/** Find the manual zoom floor from current board bounds and viewport dimensions. */
export function getAuthenticatedManualMinScale(bounds: any, viewport: any, interfaceScale = 1) {
  if (!Number.isFinite(viewport?.width) || viewport.width <= 0
    || !Number.isFinite(viewport?.height) || viewport.height <= 0) return 0;

  const unitScale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  let contentWidth = viewport.width;
  let contentHeight = viewport.height;

  const logicalWidth = bounds ? bounds.maxX - bounds.minX : 0;
  const logicalHeight = bounds ? bounds.maxY - bounds.minY : 0;
  if (bounds && logicalWidth > 0 && logicalHeight > 0) {
    const left = bounds.minX * unitScale;
    const top = bounds.minY * unitScale;
    const width = logicalWidth * unitScale;
    const height = logicalHeight * unitScale;
    const marginX = Math.min(left, CONTENT_MARGIN_LIMIT);
    const marginY = Math.min(top, CONTENT_MARGIN_LIMIT);
    contentWidth = Math.max(width + marginX * 2, viewport.width);
    contentHeight = Math.max(height + marginY * 2, viewport.height);
  }

  const ratio = Math.min(
    viewport.width / (contentWidth * CONTENT_MARGIN_FACTOR),
    viewport.height / (contentHeight * CONTENT_MARGIN_FACTOR)
  );
  return Math.max(0, Math.min(ratio, MANUAL_MINIMUM_CAP));
}

const clamp = (value: any, min: any, max: any) => Math.max(min, Math.min(value, max));

const getZoomInFocalLength = (maxScale: any) => (maxScale * ZOOM_STEP_COUNT) / (maxScale - 1);
const getZoomOutFocalLength = (minScale: any) => -(minScale * ZOOM_STEP_COUNT) / (minScale - 1);

const getFocalStepIndex = (scale: any, focalLength: any) => {
  const index = focalLength - focalLength / scale;
  const remainder = index % 1;
  if (remainder > 0.99 || (remainder < 0 && remainder > -0.001)) return Math.ceil(index);
  return Math.floor(index);
};

const getScaleAtFocalStep = (index: any, focalLength: any) => focalLength / (focalLength - index);

/** Step through the same four-interval curves used by authenticated zoom controls. */
export function getAuthenticatedZoomStep(currentScale: any, minScale: any, direction: any) {
  if (!Number.isFinite(currentScale) || currentScale <= 0
    || !Number.isFinite(minScale) || minScale <= 0) return currentScale;
  const isZoomingOut = direction < 0;
  const useZoomOutCurve = isZoomingOut ? currentScale <= 1 : currentScale < 1;
  const focalLength = useZoomOutCurve
    ? getZoomOutFocalLength(minScale)
    : getZoomInFocalLength(ZOOM_MAXIMUM);
  const nextIndex = getFocalStepIndex(currentScale, focalLength) + (isZoomingOut ? -1 : 1);
  const min = useZoomOutCurve ? minScale : 1;
  const max = useZoomOutCurve ? 1 : ZOOM_MAXIMUM;
  const nextScale = getScaleAtFocalStep(nextIndex, focalLength);
  return Number.isFinite(nextScale) && nextScale > 0 ? clamp(nextScale, min, max) : currentScale;
}

/** Map the zoom slider around its 100% checkpoint. */
export function getZoomSliderPosition(scale: any, minScale: any) {
  const minimum = clamp(minScale, 0, 1);
  const value = clamp(scale, minimum, ZOOM_MAXIMUM);
  return value <= 1
    ? (value - minimum) / (2 * (1 - minimum))
    : 0.5 + ((value - 1) / (ZOOM_MAXIMUM - 1)) * 0.5;
}

export function getZoomSliderScale(position: any, minScale: any) {
  const minimum = clamp(minScale, 0, 1);
  const value = clamp(position, 0, 1);
  return value <= 0.5
    ? minimum + (value / 0.5) * (1 - minimum)
    : 1 + ((value - 0.5) / 0.5) * (ZOOM_MAXIMUM - 1);
}
