import { cardsByType } from '../cards';
import { COLUMN_CARD_GAP, COLUMN_CARD_INSET, COLUMN_HEADER_HEIGHT, COLUMN_CARD_FRAME, COLUMN_SKETCH_PADDING,
  type GeometryAttachments, getItemDimensions, getColumnSwatchGeometry } from './itemGeometry';

export { COLUMN_CARD_FRAME, COLUMN_SWATCH_CAPTION_HEIGHT, COLUMN_SWATCH_PADDING, COLUMN_SKETCH_PADDING, getColumnSwatchGeometry } from './cardDimensions';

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
  const measure = cardsByType.get(type || '')?.geometry.column;
  return measure?.({ data, saved, rowWidth, interfaceScale, attachments, getColumnSketchDimensions })
    ?? { width: rowWidth, height: saved.height };
}

export function getEmptyColumnSlotHeight(card: ColumnChild, rowWidth: number, interfaceScale = 1, attachments?: GeometryAttachments) {
  const size = cardsByType.get(card.type ?? '')?.geometry.emptyColumnSlotHeight;
  if (size) {
    const saved = getItemDimensions(card, 120, interfaceScale, attachments);
    const height = size({ data: card.data ?? {}, saved, rowWidth, interfaceScale, attachments, getColumnSketchDimensions });
    if (height && Number.isFinite(height) && height > 0) return height;
  }
  return getColumnRowGeometry(card, rowWidth, interfaceScale, attachments).height;
}

/** Offset of a row after the given preceding rows and their gaps. */
export const getColumnRowOffset = (precedingRowsHeight: number, index: number) =>
  COLUMN_HEADER_HEIGHT + precedingRowsHeight + index * COLUMN_CARD_GAP;

export const getColumnContentHeight = (rowsHeight: number, rowCount: number) =>
  getColumnRowOffset(rowsHeight, Math.max(0, rowCount - 1)) + COLUMN_CARD_INSET;
