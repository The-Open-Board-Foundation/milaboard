export const NOTE_DEFAULT_DIMENSIONS = Object.freeze({ width: 337.5, height: 67.5 });
export const FILE_ICON_DIMENSIONS = Object.freeze({ width: 98, height: 157 });
export const FILE_ROW_DIMENSIONS = Object.freeze({ width: 338, height: 102 });
export const COMMENT_COLLAPSED_DIMENSIONS = Object.freeze({ width: 19, height: 23 });

export const COLUMN_HEADER_HEIGHT = 78;
export const COLUMN_BORDER_WIDTH = 0;
export const COLUMN_CARD_INSET = 8;
export const COLUMN_CARD_GAP = 8;
export const getColumnCardContentWidth = (width: number) => Math.max(1, width - 2 * COLUMN_CARD_INSET);
export const COLUMN_COLLAPSED_HEIGHT = COLUMN_HEADER_HEIGHT + COLUMN_BORDER_WIDTH * 2;

export const NOTE_DEFAULT_WIDTH_GU = 34;
export const NOTE_MIN_WIDTH_GU = 17;
export const NOTE_DEFAULT_MIN_HEIGHT_GU = 5.8;
export const NOTE_MULTILINE_MIN_HEIGHT_GU = 8.6;
export const NOTE_RESIZE_PADDING_GU = 3.8;
export const NOTE_OVERFLOW_PADDING_GU = 3.4;
export const LINK_MIN_WIDTH_GU = 17;
export const LINK_DEFAULT_MIN_HEIGHT_GU = 5.8;
export const IMAGE_MIN_DIMENSION = 40;
export const IMAGE_CAPTION_MIN_WIDTH = 80;

export const getNoteHeightConstraints = (data: { autoHeight?: boolean; minHeightGU?: number; maxHeightGU?: number } = {}) => {
  const isModelNote = typeof data.autoHeight === 'boolean';
  return {
    isModelNote,
    autoHeight: isModelNote ? data.autoHeight : undefined,
    minHeight: typeof data.minHeightGU === 'number' && Number.isFinite(data.minHeightGU) && data.minHeightGU > 0
      ? data.minHeightGU * 10
      : undefined,
    maxHeight: typeof data.maxHeightGU === 'number' && Number.isFinite(data.maxHeightGU) && data.maxHeightGU > 0
      ? data.maxHeightGU * 10
      : undefined
  };
};

export const getNoteWidthFromGridUnits = (widthGU: unknown, interfaceScale = 1) => {
  const scale = getSafeItemDimension(interfaceScale, 1);
  return (getSafeItemDimension(widthGU, NOTE_DEFAULT_WIDTH_GU) * 10 * scale - 2) / scale;
};

export const getNoteGridUnitsFromWidth = (width: unknown, interfaceScale = 1) => {
  const scale = getSafeItemDimension(interfaceScale, 1);
  return (getSafeItemDimension(width, NOTE_DEFAULT_DIMENSIONS.width) * scale + 2) / (10 * scale);
};

export const getSafeItemDimension = (value: unknown, fallback: number) => (
  typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback
);

export const positiveDimension = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

export const COLUMN_CARD_FRAME = 1;
export const COLUMN_SWATCH_CAPTION_HEIGHT = 60;
export const COLUMN_SWATCH_PADDING = 24;
export const COLUMN_SKETCH_PADDING = 6;

export function getColumnSwatchGeometry(media: { width?: number; height?: number } | undefined, rowWidth: number, interfaceScale = 1) {
  const scale = getSafeItemDimension(interfaceScale, 1);
  const padding = Math.min(COLUMN_SWATCH_PADDING, Math.max(0, (rowWidth - 3) / 2));
  const width = Math.max(1, rowWidth - 2 * padding);
  const mediaWidth = Math.max(1, width - 2 * COLUMN_CARD_FRAME);
  const ratio = getSafeItemDimension(media?.height, 120) / getSafeItemDimension(media?.width, 170);
  const mediaHeight = Math.max(1, Math.round(mediaWidth * ratio * scale) / scale);
  return { width, padding, mediaWidth, mediaHeight };
}
