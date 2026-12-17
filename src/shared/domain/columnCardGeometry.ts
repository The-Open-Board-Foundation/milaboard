import {
  COLUMN_CARD_GAP, COLUMN_CARD_INSET, COLUMN_HEADER_HEIGHT, FILE_ROW_DIMENSIONS, type GeometryAttachments, isOrdinaryFile, getItemDimensions, getSafeItemDimension
} from './itemGeometry';
import { isDocumentDetailView } from './documentContent';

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

export function getColumnSketchDimensions(data: { width?: number; height?: number; originalWidth?: number; originalHeight?: number; scaleStrokes?: boolean }, width: number) {
  const { width: savedWidth, height: savedHeight } = getItemDimensions({ type: 'draw', data });
  const height = data.scaleStrokes === true
    ? getItemDimensions({ type: 'draw', data: { ...data, width } }).height
    : savedHeight * width / savedWidth;
  return { width, height: height + 2 * COLUMN_SKETCH_PADDING };
}

/** Fill the row and allow at most the column inset to come out of the saved width. */
export const getColumnTableWidth = (savedGridWidth: number, rowWidth: number) =>
  Math.max(rowWidth, savedGridWidth - 2 * COLUMN_CARD_INSET, 2 * COLUMN_CARD_FRAME + 1);

export type ColumnRowGeometry = {
  width: number;
  height: number;
  swatch?: ReturnType<typeof getColumnSwatchGeometry>;
};

type ColumnChild = { type?: string; data?: Record<string, unknown> };

/** Estimate a row at its displayed width before text or media can be measured. */
export function getColumnRowGeometry(card: ColumnChild, rowWidth: number, interfaceScale = 1, attachments?: GeometryAttachments): ColumnRowGeometry {
  const { type, data = {} } = card;
  const saved = getItemDimensions(card, 120, interfaceScale, attachments);
  if (type === 'board' || type === 'shortcut' || (type === 'document' && !isDocumentDetailView(data))) {
    return { width: rowWidth, height: 92 };
  }
  if (type === 'file' && isOrdinaryFile(data, attachments)) return { width: rowWidth, height: FILE_ROW_DIMENSIONS.height };
  if (type === 'link' && !data.url && !data.mapLocation) return { width: rowWidth, height: 70 };
  if (type === 'note' || type === 'todo') return { width: rowWidth, height: Math.max(72, saved.height) };
  if (type === 'table') return { width: rowWidth, height: saved.height + 2 * COLUMN_CARD_FRAME };
  if (type === 'color') {
    const swatch = getColumnSwatchGeometry(data.media as Parameters<typeof getColumnSwatchGeometry>[0], rowWidth, interfaceScale);
    const captionHeight = data.showCaption === false ? 0 : COLUMN_SWATCH_CAPTION_HEIGHT;
    return { width: rowWidth, height: swatch.mediaHeight + captionHeight + 2 * (COLUMN_SWATCH_PADDING + COLUMN_CARD_FRAME), swatch };
  }
  if (type === 'draw') {
    if (data.sketch === true) return getColumnSketchDimensions(data, rowWidth);
    return { width: rowWidth, height: saved.height * rowWidth / saved.width };
  }
  return { width: rowWidth, height: saved.height };
}

/** Offset of a row after the given preceding rows and their gaps. */
export const getColumnRowOffset = (precedingRowsHeight: number, index: number) =>
  COLUMN_HEADER_HEIGHT + precedingRowsHeight + index * COLUMN_CARD_GAP;

export const getColumnContentHeight = (rowsHeight: number, rowCount: number) =>
  getColumnRowOffset(rowsHeight, Math.max(0, rowCount - 1)) + COLUMN_CARD_INSET;
