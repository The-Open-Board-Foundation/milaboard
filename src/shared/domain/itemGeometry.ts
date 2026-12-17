import { isRasterImageMime } from './rasterImageMime';
import { getFileImageFrameRatio } from './fileImageFrame';
interface GeometryData { [key: string]: unknown; type?: string; width?: number; height?: number; widthGU?: number; minHeight?: number; minHeightGU?: number; maxHeightGU?: number; autoHeight?: boolean; imageAspectRatio?: number; imageFrameAspectRatio?: number; originalWidth?: number; originalHeight?: number; scaleStrokes?: boolean; collapsed?: boolean; media?: { width?: number; height?: number }; displayMode?: string }

import { getTableDimensions } from './tableContent';
import { COLOR_SWATCH_DEFAULT_WIDTH_GU, COLOR_SWATCH_MIN_HEIGHT_GU, COLOR_SWATCH_MIN_WIDTH_GU } from './colorSwatch';
import { DOCUMENT_DETAIL_FALLBACK_HEIGHT, isDocumentDetailView } from './documentContent';

const DEFAULT_TABLE_DIMENSIONS = Object.freeze(getTableDimensions(undefined));

export const DEFAULT_ITEM_DIMENSIONS: Record<string, { width: number; height: number; widthGU?: number; minHeight?: number }> = Object.freeze({
  arrow: Object.freeze({ width: 120, height: 120 }),
  board: Object.freeze({ width: 98, height: 139 }),
  column: Object.freeze({ width: 337.5, height: 157.25 }),
  comment: Object.freeze({ width: 338, height: 68 }),
  color: Object.freeze({ width: 168, height: 118 }),
  draw: Object.freeze({ width: 100, height: 100 }),
  document: Object.freeze({ width: 98, height: 137 }),
  file: Object.freeze({ width: 288, height: 96 }),
  link: Object.freeze({ width: 338, widthGU: 34, height: 68, minHeight: 58 }),
  note: Object.freeze({ width: 337.5, height: 67.5 }),
  shortcut: Object.freeze({ width: 98, height: 139 }),
  table: DEFAULT_TABLE_DIMENSIONS,
  todo: Object.freeze({ width: 338, height: 68 })
});

export const FILE_ICON_DIMENSIONS = Object.freeze({ width: 98, height: 157 });
export const FILE_ROW_DIMENSIONS = Object.freeze({ width: 338, height: 102 });
export type GeometryAttachments = Record<string, { mimeType?: unknown }>;
export const isOrdinaryFile = (data: GeometryData, attachments?: GeometryAttachments) => {
  if (typeof data.attachmentId !== 'string') return false;
  const mimeType = attachments?.[data.attachmentId]?.mimeType ?? data.mimeType;
  // Preserve saved dimensions until the attachment type is known.
  return typeof mimeType === 'string' && mimeType.length > 0 && !isRasterImageMime(mimeType);
};

export const COMMENT_COLLAPSED_DIMENSIONS = Object.freeze({ width: 19, height: 23 });

export const COLUMN_HEADER_HEIGHT = 78;
export const COLUMN_BORDER_WIDTH = 0;
export const COLUMN_CARD_INSET = 8;
export const COLUMN_CARD_GAP = 8;
export const getColumnCardContentWidth = (width: number) => Math.max(1, width - 2 * COLUMN_CARD_INSET);
export const COLUMN_COLLAPSED_HEIGHT = COLUMN_HEADER_HEIGHT + COLUMN_BORDER_WIDTH * 2;

// These are renderer minimums, not limits on saved data. Keep hit testing and
// culling aligned with CSS min-height while preserving the stored dimensions.
const RENDER_MIN_DIMENSIONS: Record<string, { width?: number; height?: number }> = Object.freeze({ todo: Object.freeze({ height: 68 }) });

export const getDefaultItemDimensions = (type: string) => ({
  ...(DEFAULT_ITEM_DIMENSIONS[type] || DEFAULT_ITEM_DIMENSIONS.note)
});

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
  return (getSafeItemDimension(width, DEFAULT_ITEM_DIMENSIONS.note.width) * scale + 2) / (10 * scale);
};

export const getSafeItemDimension = (value: unknown, fallback: number) => (
  typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback
);

const positiveDimension = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const noteDimensions = (data: GeometryData, fallback: { width: number; height: number }, interfaceScale: number) => {
  const hasGridWidth = positiveDimension(data.widthGU);
  if (!hasGridWidth && data.autoHeight !== false) return null;
  const width = hasGridWidth
    ? getNoteWidthFromGridUnits(data.widthGU, interfaceScale)
    : getSafeItemDimension(data.width, fallback.width);
  let height = getSafeItemDimension(data.height, fallback.height);
  if (data.autoHeight === false) {
    const constraints = getNoteHeightConstraints(data);
    if (constraints.minHeight !== undefined) height = Math.max(height, constraints.minHeight);
    if (constraints.maxHeight !== undefined) height = Math.min(height, constraints.maxHeight);
  }
  return { width: Math.max(2.01, width), height };
};

const defaultDimensions = (type: string | undefined, data: GeometryData, fallback: { width: number; height: number }) => {
  const minimum = RENDER_MIN_DIMENSIONS[type || ''] || {};
  const collapsedColumn = type === 'column' && data.collapsed === true;
  const collapsedComment = type === 'comment' && data.collapsed === true;
  return {
    width: collapsedComment ? COMMENT_COLLAPSED_DIMENSIONS.width : Math.max(minimum.width || 0, getSafeItemDimension(data.width, fallback.width)),
    height: collapsedComment ? COMMENT_COLLAPSED_DIMENSIONS.height : collapsedColumn
      ? COLUMN_COLLAPSED_HEIGHT
      : Math.max(minimum.height || 0, getSafeItemDimension(data.height, fallback.height))
  };
};

const getItemGeometryData = (item: string | { type?: string; data?: GeometryData } | GeometryData) => ({
  type: typeof item === 'string' ? item : item?.type,
  data: typeof item === 'object' && item !== null ? (('data' in item && item.data) || item) as GeometryData : {}
});

export const getItemDimensions = (item: string | { type?: string; data?: GeometryData } | GeometryData, fallbackSize = 120, interfaceScale = 1, attachments?: GeometryAttachments) => {
  const { type, data } = getItemGeometryData(item);
  const safeFallbackSize = getSafeItemDimension(fallbackSize, 120);
  const fallback = DEFAULT_ITEM_DIMENSIONS[type || ''] || { width: safeFallbackSize, height: safeFallbackSize };
  if (type === 'file' && isOrdinaryFile(data, attachments)) {
    return typeof item === 'object' && 'section' in item && item.section === 'unsorted'
      ? FILE_ROW_DIMENSIONS : FILE_ICON_DIMENSIONS;
  }
  // Table bounds follow canonical row and column sizes; outer width/height
  // fields cannot replace the grid geometry. Titles/captions use measured UI bounds.
  if (type === 'table') return getTableDimensions(data);
  if (type === 'link' && positiveDimension(data.widthGU)) {
    const scale = getSafeItemDimension(interfaceScale, 1);
    const width = Math.max(2.01, (data.widthGU * 10 * scale - 2) / scale);
    const minimumHeight = getSafeItemDimension(data.minHeight, LINK_DEFAULT_MIN_HEIGHT_GU * 10);
    const height = Math.max(minimumHeight, getSafeItemDimension(data.height, 68));
    return { width, height };
  }
  if (type === 'color') {
    const scale = getSafeItemDimension(interfaceScale, 1);
    const gridSize = 10 * scale;
    const widthGU = Math.max(COLOR_SWATCH_MIN_WIDTH_GU, getSafeItemDimension(data.width, COLOR_SWATCH_DEFAULT_WIDTH_GU));
    const mediaWidth = getSafeItemDimension(data.media?.width, 170);
    const mediaHeight = getSafeItemDimension(data.media?.height, 120);
    const screenWidth = Math.max(2.01, widthGU * gridSize - 2);
    const roundedMediaHeight = Math.round(screenWidth * mediaHeight / mediaWidth);
    const mediaHeightOnScreen = Math.round(roundedMediaHeight / gridSize) * gridSize - 2;
    const screenHeight = Math.max(COLOR_SWATCH_MIN_HEIGHT_GU * gridSize - 2, mediaHeightOnScreen);
    return { width: screenWidth / scale, height: screenHeight / scale };
  }
  // Documents keep inherited note dimensions in data so converting them back
  // to notes restores their original size.
  if (type === 'document') {
    if (!isDocumentDetailView(data)) return getDefaultItemDimensions(type);
    const scale = getSafeItemDimension(interfaceScale, 1);
    return {
      width: Math.max(2.01, (34 * 10 * scale - 2) / scale),
      height: DOCUMENT_DETAIL_FALLBACK_HEIGHT
    };
  }
  if (type === 'note') {
    const dimensions = noteDimensions(data, fallback, interfaceScale);
    if (dimensions) return dimensions;
  }
  return getFreeformItemDimensions(type, data, fallback);
};

const getFreeformItemDimensions = (type: string | undefined, data: GeometryData, fallback: { width: number; height: number }) => {
  const frameRatio = type === 'file' ? getFileImageFrameRatio(data) : undefined;
  if (frameRatio) {
    const width = getSafeItemDimension(data.width, fallback.width);
    const height = width / frameRatio;
    if (Number.isFinite(height) && height > 0) return { width, height };
  }
  if (type === 'draw' && data.scaleStrokes === true) {
    const width = Math.max(2.01, getSafeItemDimension(data.width, fallback.width));
    const originalWidth = getSafeItemDimension(data.originalWidth, fallback.width);
    const originalHeight = getSafeItemDimension(data.originalHeight, fallback.height);
    return { width, height: (width - 2) * originalHeight / originalWidth + 2 };
  }
  return defaultDimensions(type, data, fallback);
};
