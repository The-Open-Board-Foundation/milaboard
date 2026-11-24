import { COLOR_SWATCH_MIN_HEIGHT_GU, COLOR_SWATCH_MIN_WIDTH_GU } from '../../../shared/domain/colorSwatch';

export const getColorResizeData = (activeDrag: any, worldPoint: any, currentData: any) => {
  const interfaceScale = Number.isFinite(activeDrag.startInterfaceScale) && activeDrag.startInterfaceScale > 0
    ? activeDrag.startInterfaceScale
    : 1;
  const gridSize = 10 * interfaceScale;
  const scaleX = Number.isFinite(activeDrag.resizeStartDistance) && activeDrag.resizeStartDistance > 0
    ? Math.max(0, (worldPoint.x - activeDrag.resizeOriginX) / activeDrag.resizeStartDistance)
    : 1;
  const scaleY = Number.isFinite(activeDrag.resizeStartDistanceY) && activeDrag.resizeStartDistanceY > 0
    ? Math.max(0, (worldPoint.y - activeDrag.resizeOriginY) / activeDrag.resizeStartDistanceY)
    : 1;
  const width = Math.max(COLOR_SWATCH_MIN_WIDTH_GU, Math.round(activeDrag.startWidthGU * scaleX * 100) / 100);
  const requestedMediaWidth = width * gridSize - 2;
  const requestedMediaHeight = Math.max(COLOR_SWATCH_MIN_HEIGHT_GU * gridSize,
    activeDrag.startOuterHeightGU * scaleY * gridSize - activeDrag.nonMediaHeightCSS);
  const snapMediaSize = (requested: any) => Math.max(COLOR_SWATCH_MIN_HEIGHT_GU * gridSize - 2,
    Math.round(Math.max(COLOR_SWATCH_MIN_HEIGHT_GU * gridSize, requested) / gridSize) * gridSize - 2);
  const previousMedia = currentData?.media && typeof currentData.media === 'object' ? currentData.media : { width: 170, height: 120 };
  return {
    width,
    media: {
      ...previousMedia,
      width: snapMediaSize(requestedMediaWidth),
      height: snapMediaSize(requestedMediaHeight)
    }
  };
};


