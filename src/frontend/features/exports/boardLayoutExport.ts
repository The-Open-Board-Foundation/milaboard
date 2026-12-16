import { isDocumentDetailView } from '../../../shared/domain/documentContent';
import { DEFAULT_BOARD_COLOR } from '../../../shared/domain/containerContent';
import { getItemAccentColor, getNoteBackgroundColor, getNoteForegroundColor } from '../../../shared/domain/itemColor';
import { COLUMN_CARD_FRAME, COLUMN_SKETCH_PADDING, COLUMN_SWATCH_PADDING } from '../../../shared/domain/columnCardGeometry';
import { getColorSwatchValueText } from '../../../shared/domain/itemText';
import { strokeCenterlinePath, strokePathData } from '../../lib/strokes';
import { CARD_PADDING, createLayoutScene, font, type Box, type LayoutCard, type LayoutLine, type LayoutText, type Point } from './boardLayoutScene';
import { fetchLayoutImage } from './boardLayoutMedia';

const MARGIN = 32;
const MAX_SIDE = 8192;
const MAX_PIXELS = 24 * 1024 * 1024;
const MAX_PDF_POINTS = 14400;
const BACKGROUND = '#f4f4f5';
const INK = '#323b4a';

export type LayoutExportFormat = 'layout-png' | 'layout-pdf';
export type LayoutExportQuality = 'normal' | 'high';
type LayoutOptions = {
  format: LayoutExportFormat;
  quality: LayoutExportQuality;
  items: Parameters<typeof createLayoutScene>[1];
  attachments: Parameters<typeof createLayoutScene>[2];
  attachmentPath: string;
  title: string;
  background?: string;
  signal: AbortSignal;
};

function layoutBounds(cards: LayoutCard[], lines: LayoutLine[]): Box {
  if (!cards.length && !lines.length) throw new Error('There are no cards or lines on this board to export.');
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const include = (x: number, y: number, width = 0, height = 0) => {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
  };
  cards.forEach(card => include(card.x, card.y, card.width, card.height));
  for (const { geometry, label } of lines) {
    for (const point of [geometry.start, geometry.control, geometry.end]) include(point.x, point.y);
    if (label) include(geometry.handle.x - 84, geometry.handle.y - label.height / 2 - 4, 168, label.height + 8);
  }
  return { x: left - MARGIN, y: top - MARGIN, width: right - left + MARGIN * 2, height: bottom - top + MARGIN * 2 };
}

function drawText(ctx: CanvasRenderingContext2D, block: LayoutText, x: number, y: number, width: number, color = INK) {
  if (block.divider) {
    ctx.fillStyle = '#b7bdc6';
    ctx.fillRect(x, y + 4, width, 1);
    return;
  }
  const alignment = block.alignment === 'right' || block.alignment === 'center' ? block.alignment : 'left';
  const position = alignment === 'center' ? x + width / 2 : alignment === 'right' ? x + width : x;
  ctx.font = font(block.fontSize, block.bold);
  ctx.fillStyle = color;
  ctx.textBaseline = 'top';
  ctx.textAlign = alignment;
  block.lines.forEach((text, index) => ctx.fillText(text, position, y + (block.fontSize + 4) * index, width));
}

function drawLine(ctx: CanvasRenderingContext2D, { geometry, style, label }: LayoutLine, background: string) {
  const { start, control, end, handle } = geometry;
  const color = style.color || getNoteForegroundColor(background) || INK;
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = style.weight;
  ctx.lineCap = 'round';
  ctx.setLineDash(style.dashed ? [7, 5] : []);
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.quadraticCurveTo(control.x, control.y, end.x, end.y);
  ctx.stroke();
  const arrow = (tip: Point, from: Point) => {
    const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
    const length = Math.max(9, style.weight * 4);
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    for (const offset of [-0.48, 0.48]) {
      ctx.lineTo(tip.x - length * Math.cos(angle + offset), tip.y - length * Math.sin(angle + offset));
    }
    ctx.closePath();
    ctx.fill();
  };
  if (style.startArrow) arrow(start, control);
  if (style.endArrow) arrow(end, control);
  if (label) {
    ctx.fillStyle = background;
    ctx.fillRect(handle.x - 84, handle.y - label.height / 2 - 3, 168, label.height + 6);
    drawText(ctx, { ...label, alignment: 'center' }, handle.x - 80, handle.y - label.height / 2, 160, color);
  }
  ctx.restore();
}

function drawStrokes(ctx: CanvasRenderingContext2D, card: LayoutCard, background: string) {
  const { width, height, item: { data } } = card;
  const framedSketch = data.sketch === true && card.columnRow;
  const innerWidth = framedSketch ? Math.max(1, width - 2 * COLUMN_CARD_FRAME) : width;
  const innerHeight = framedSketch ? Math.max(1, height - 2 * (COLUMN_SKETCH_PADDING + COLUMN_CARD_FRAME)) : height;
  const originalWidth = data.originalWidth || innerWidth;
  const originalHeight = data.originalHeight || innerHeight;
  const scaleX = innerWidth / originalWidth;
  const scaleY = innerHeight / originalHeight;
  const compensation = data.scaleStrokes ? 1 : 1 / Math.max(scaleX, scaleY);
  if (framedSketch) {
    const scale = Math.min(scaleX, scaleY);
    ctx.translate((width - originalWidth * scale) / 2, (height - originalHeight * scale) / 2);
    ctx.scale(scale, scale);
  } else ctx.scale(scaleX, scaleY);
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const stroke of data.strokes || []) {
    if (!stroke.points?.length) continue;
    const strokeColor = getItemAccentColor(stroke.color) || INK;
    const color = getNoteForegroundColor(background) === '#ffffff' && ['#334155', '#000000'].includes(strokeColor) ? '#fff' : strokeColor;
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.lineWidth = (stroke.size || 4) * compensation;
    if (stroke.thinning) {
      ctx.fill(new Path2D(strokePathData(stroke, { sizeScale: compensation })));
    } else if (stroke.points.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke.points[0].x, stroke.points[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.stroke(new Path2D(strokeCenterlinePath(stroke)));
    }
  }
}

function drawTable(ctx: CanvasRenderingContext2D, card: LayoutCard, y: number) {
  if (!card.table) return y;
  const { widths, rows } = card.table;
  const frame = card.columnRow ? COLUMN_CARD_FRAME : 0;
  y += frame;
  for (const row of rows) {
    let x = frame;
    row.cells.forEach(({ cell, text }, index) => {
      const width = widths[index];
      const background = getItemAccentColor(cell.backgroundColor) || '#ffffff';
      ctx.fillStyle = background;
      ctx.fillRect(x, y, width, row.height);
      ctx.strokeStyle = '#d7dbe0';
      ctx.lineWidth = 0.75;
      ctx.strokeRect(x, y, width, row.height);
      drawText(ctx, text, x + 6, y + 4, Math.max(1, width - 12), getNoteForegroundColor(background) || INK);
      x += width;
    });
    y += row.height;
  }
  return y + frame;
}

function placeholder(ctx: CanvasRenderingContext2D, width: number, height: number, label: string) {
  ctx.fillStyle = '#e9eaed';
  ctx.fillRect(0, 0, width, height);
  if (height < 16 || width < 18) return;
  drawText(ctx, { fontSize: 11, height: 15, lines: [label], alignment: 'center' }, 4, (height - 13) / 2, width - 8);
}

function drawColumnSwatch(ctx: CanvasRenderingContext2D, card: LayoutCard, color: string) {
  const frame = card.columnRow?.swatch;
  if (!frame) return;
  const { padding, width, mediaWidth, mediaHeight } = frame;
  const mediaX = padding + COLUMN_CARD_FRAME;
  const mediaY = COLUMN_SWATCH_PADDING + COLUMN_CARD_FRAME;
  const height = card.height - 2 * COLUMN_SWATCH_PADDING;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#d7dbe0';
  ctx.lineWidth = COLUMN_CARD_FRAME;
  ctx.fillRect(padding, COLUMN_SWATCH_PADDING, width, height);
  ctx.strokeRect(padding + 0.5, COLUMN_SWATCH_PADDING + 0.5, width - 1, height - 1);
  ctx.fillStyle = color;
  ctx.fillRect(mediaX, mediaY, mediaWidth, mediaHeight);
  const inset = Math.min(COLUMN_SWATCH_PADDING, mediaWidth * 0.12);
  const textWidth = Math.max(1, mediaWidth - 2 * inset);
  const value = getColorSwatchValueText(card.item.data);
  if (value) drawText(ctx, { fontSize: 12, height: 20, lines: [value] }, mediaX + inset, mediaY + 12, textWidth, getNoteForegroundColor(color) || INK);
  let captionY = mediaY + mediaHeight + 20;
  for (const block of card.body) {
    drawText(ctx, block, mediaX + inset, captionY, textWidth);
    captionY += block.height;
  }
}

async function drawCard(ctx: CanvasRenderingContext2D, card: LayoutCard, background: string, signal: AbortSignal, checkpoint: () => Promise<void>): Promise<number> {
  const { item: { type, data }, width, height, media, mediaHeight, children, title, body, swatch } = card;
  const node = type === 'board' || type === 'shortcut' || (type === 'document' && !isDocumentDetailView(data));
  let missing = 0;
  await checkpoint();
  const image = media?.url ? await fetchLayoutImage(media.url, signal).catch(error => {
    signal.throwIfAborted();
    if (error instanceof RangeError) throw error;
    return null;
  }) : null;
  try {
    signal.throwIfAborted();
    ctx.save();
    try {
      ctx.translate(card.x, card.y);
      if (type === 'comment' && data.collapsed) {
        placeholder(ctx, width, height, '…');
      } else if (card.columnRow?.swatch) {
        drawColumnSwatch(ctx, card, swatch || '#ffffff');
      } else if (type === 'draw') {
        if (data.sketch === true) {
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#d7dbe0';
          ctx.fillRect(0, 0, width, height);
          ctx.strokeRect(0, 0, width, height);
          ctx.beginPath();
          ctx.rect(0, 0, width, height);
          ctx.clip();
        }
        drawStrokes(ctx, card, data.sketch === true ? '#ffffff' : background);
      } else {
        const cardFill = getNoteBackgroundColor(data.backgroundColor) || (type === 'column' ? '#e5e7eb' : '#ffffff');
        const foreground = getNoteForegroundColor(cardFill === 'transparent' ? background : cardFill) || INK;
        ctx.fillStyle = cardFill;
        ctx.strokeStyle = '#d7dbe0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(0, 0, width, height, Math.min(7, width / 2, height / 2));
        if (cardFill !== 'transparent') {
          ctx.fill();
          ctx.stroke();
        }
        ctx.clip();
        if (image && mediaHeight) {
          ctx.fillStyle = '#edf0f2';
          ctx.fillRect(0, 0, width, mediaHeight);
          const factor = (card.cropMedia ? Math.max : Math.min)(width / image.width, mediaHeight / image.height);
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, width, mediaHeight);
          ctx.clip();
          ctx.drawImage(image, (width - image.width * factor) / 2, (mediaHeight - image.height * factor) / 2, image.width * factor, image.height * factor);
          ctx.restore();
        } else if (media) {
          missing += 1;
          placeholder(ctx, width, mediaHeight, `${media.label} unavailable`);
        } else if (node || swatch) {
          ctx.fillStyle = swatch || getItemAccentColor(data.color) || DEFAULT_BOARD_COLOR;
          ctx.fillRect(0, 0, width, mediaHeight);
          if (node) {
            ctx.fillStyle = getNoteForegroundColor(ctx.fillStyle) || INK;
            ctx.fillRect(width / 2 - 13, mediaHeight / 2 - 10, 7, 20);
            ctx.fillRect(width / 2 - 3, mediaHeight / 2 - 10, 7, 13);
            ctx.fillRect(width / 2 + 7, mediaHeight / 2 - 10, 7, 17);
          }
        }
        let y = mediaHeight + (title || body.length ? CARD_PADDING : 0);
        const textWidth = Math.max(1, width - CARD_PADDING * 2);
        if (title) {
          drawText(ctx, node ? { ...title, alignment: 'center' } : title, CARD_PADDING, y, textWidth, foreground);
          y += title.height;
        }
        if (card.table) y = drawTable(ctx, card, title ? y + 2 : 0) + (body.length ? 6 : 0);
        for (const block of body) {
          drawText(ctx, block, CARD_PADDING, y, textWidth, foreground);
          y += block.height;
        }
      }
    } finally {
      ctx.restore();
    }
  } finally {
    image?.close();
  }
  for (const child of children) missing += await drawCard(ctx, child, background, signal, checkpoint);
  return missing;
}

function canvasBlob(canvas: HTMLCanvasElement, signal: AbortSignal) {
  return new Promise<Blob>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    try {
      canvas.toBlob(blob => {
        signal.removeEventListener('abort', abort);
        if (blob?.size) resolve(blob);
        else reject(new RangeError('The browser could not allocate enough memory to encode this layout.'));
      }, 'image/png');
    } catch (error) {
      signal.removeEventListener('abort', abort);
      reject(error);
    }
  });
}

async function createLayoutPdf(image: Blob, bounds: Box, title: string, signal: AbortSignal) {
  const { loadPdfRuntime } = await import('./documentExport');
  const pdfMake = await loadPdfRuntime();
  const url = await new Promise<string>((resolve, reject) => {
    signal.throwIfAborted();
    const reader = new FileReader();
    const abort = () => reader.abort();
    signal.addEventListener('abort', abort, { once: true });
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.onabort = () => reject(signal.reason);
    reader.onloadend = () => signal.removeEventListener('abort', abort);
    reader.readAsDataURL(image);
  });
  signal.throwIfAborted();
  const scale = Math.min(0.75, MAX_PDF_POINTS / bounds.width, MAX_PDF_POINTS / bounds.height);
  const width = bounds.width * scale;
  const height = bounds.height * scale;
  const pdf = await pdfMake.createPdf({
    info: { title },
    pageSize: { width, height },
    pageMargins: 0,
    content: [{ image: url, width, height, absolutePosition: { x: 0, y: 0 } }]
  }).getBlob();
  signal.throwIfAborted();
  return pdf;
}

export async function exportBoardLayout({ items, attachments, attachmentPath, title, format, quality, background, signal }: LayoutOptions) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('This browser could not create a canvas for layout export.');
  signal.throwIfAborted();
  let steps = 0;
  const checkpoint = async () => {
    if (steps++ % 16 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
    signal.throwIfAborted();
  };
  const { cards, lines } = await createLayoutScene(ctx, items, attachments, attachmentPath, checkpoint);
  const bounds = layoutBounds(cards, lines);
  const resolution = quality === 'high' ? 2 : 1;
  const width = Math.ceil(bounds.width * resolution);
  const height = Math.ceil(bounds.height * resolution);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    const hint = quality === 'high' ? 'Try normal quality or move distant cards closer together.' : 'Move distant cards closer together or use a text export.';
    throw new Error(`The layout is too large to export at this quality. ${hint}`);
  }
  const fill = getItemAccentColor(background) || BACKGROUND;
  let missing = 0;
  let image: Blob;
  try {
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, width, height);
    ctx.setTransform(resolution, 0, 0, resolution, -bounds.x * resolution, -bounds.y * resolution);
    for (const line of lines) {
      await checkpoint();
      drawLine(ctx, line, fill);
    }
    for (const card of cards) missing += await drawCard(ctx, card, fill, signal, checkpoint);
    image = await canvasBlob(canvas, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof RangeError || ctx.isContextLost?.()) {
      throw new Error('The browser ran out of canvas memory. Try normal quality or export a smaller layout.', { cause: error });
    }
    throw error;
  } finally {
    canvas.width = canvas.height = 1;
  }
  signal.throwIfAborted();
  if (format === 'layout-png') return { blob: image, missing };
  try {
    return { blob: await createLayoutPdf(image, bounds, title, signal), missing };
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof RangeError) {
      throw new Error('The browser could not allocate enough memory for this PDF. Try normal quality or a smaller layout.', { cause: error });
    }
    throw error;
  }
}
