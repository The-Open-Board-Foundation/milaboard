import { getFileImageFrameRatio, isValidImageAspectRatio } from '../../../shared/domain/fileImageFrame';
import { getBoardTitle, getColumnTitle } from '../../../shared/domain/containerContent';
import { getDocumentPreviewContent, isDocumentDetailView } from '../../../shared/domain/documentContent';
import { getColorSwatchHex } from '../../../shared/domain/colorSwatch';
import { getCommentText } from '../../../shared/domain/commentContent';
import { getColumnCardContentWidth, getItemDimensions, COLUMN_HEADER_HEIGHT } from '../../../shared/domain/itemGeometry';
import { getColorSwatchDisplayText, getItemDisplayText } from '../../../shared/domain/itemText';
import { itemSection, SECTION_CANVAS } from '../../../shared/domain/itemSections';
import { getLineControlPoint } from '../../../shared/domain/lineCurve';
import { resolveLineEndpoint } from '../../../shared/domain/lineEndpoints';
import { getLineStyle } from '../../../shared/domain/lineStyle';
import { getNoteText, getNoteContent } from '../../../shared/domain/noteContent';
import { getLinkCaptionText } from '../../../shared/domain/linkContent';
import { noteToPlainText } from '../../../shared/domain/noteTextExport';
import { getTodoTaskText } from '../../../shared/domain/todoContent';
import { getTableCellBold } from '../../../shared/domain/tableTextStyle';
import { validateTableContent } from '../../../shared/domain/tableContent';
import { getVisibleLineGeometry, lineTargetRect } from '../lines/lineGeometry';
import { formatTableCellValue } from '../tables/tableCellFormatting';
import { getTableCellValue } from '../tables/tableCellValues';
import { evaluateTableFormulas } from '../tables/tableFormulaEngine';
import type { TableCell, TableData } from '../tables/tableTypes';
import type { Attachment } from '../../tools/toolContext';
import { getLayoutMedia, type LayoutMedia } from './boardLayoutMedia';

export type Point = { x: number; y: number };
export type Box = Point & { width: number; height: number };
type Item = Point & { id: string; type: string; data: Record<string, any> };
type TextBlock = { text: string; fontSize: number; bold?: boolean; alignment?: CanvasTextAlign; divider?: boolean };
export type LayoutText = Omit<TextBlock, 'text'> & { lines: string[]; height: number };
type TableCellLayout = { text: LayoutText; cell: TableCell };
export interface LayoutTable {
  widths: number[];
  rows: { height: number; cells: TableCellLayout[] }[];
}

export interface LayoutCard extends Box {
  item: Item;
  title: LayoutText | null;
  body: LayoutText[];
  media: LayoutMedia | null;
  mediaHeight: number;
  cropMedia: boolean;
  children: LayoutCard[];
  table: LayoutTable | null;
  swatch: string | null;
}

export interface LayoutLine {
  geometry: { start: Point; end: Point; control: Point; handle: Point };
  style: ReturnType<typeof getLineStyle>;
  label: LayoutText | null;
}

export const font = (size: number, bold?: boolean) => `${bold ? '600 ' : ''}${size}px Inter, system-ui, sans-serif`;
export const CARD_PADDING = 10;
const MIN_CARD_HEIGHT = 28;
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Wrap by words, breaking long words at a grapheme boundary. */
function wrapText(ctx: CanvasRenderingContext2D, block: TextBlock, width: number): LayoutText {
  ctx.font = font(block.fontSize, block.bold);
  const lines: string[] = [];
  for (const paragraph of block.text.split('\n')) {
    let line = '';
    for (const word of paragraph.match(/\S+\s*|\s+/gu) || []) {
      if (line && ctx.measureText((line + word).trimEnd()).width > width) {
        lines.push(line.trimEnd());
        line = '';
      }
      if (ctx.measureText(word.trimEnd()).width <= width) {
        line += word;
        continue;
      }
      for (const { segment } of segmenter.segment(word)) {
        if (line && ctx.measureText(line + segment).width > width) {
          lines.push(line);
          line = '';
        }
        line += segment;
      }
    }
    lines.push(line.trimEnd());
  }
  return { ...block, lines, height: block.divider ? 10 : lines.length * (block.fontSize + 4) + 2 };
}

const string = (value: unknown) => typeof value === 'string' ? value : '';
const plain = (text: string, fontSize = 13): TextBlock => ({ text, fontSize });

function getNoteBlocks(data: Record<string, any>): TextBlock[] {
  const note = getNoteContent(data);
  return note?.content.map(node => {
    const text = noteToPlainText({ content: { type: 'doc', content: [node] } });
    if (node.type === 'horizontalRule') return { ...plain(''), divider: true };
    const heading = node.type === 'heading';
    const align = node.attrs?.textAlign;
    return {
      text,
      fontSize: heading ? (node.attrs?.level === 1 ? 22 : 17) : node.attrs?.size === 'small' ? 11 : 13,
      bold: heading,
      alignment: align === 'center' || align === 'right' ? align : 'left'
    };
  }) || [];
}

function contentOf(item: Item, attachments: Record<string, Attachment>): { title: string; body: TextBlock[] } {
  const { type, data } = item;
  switch (type) {
    case 'note': return { title: '', body: getNoteBlocks(data) };
    case 'column': return { title: getColumnTitle(data.title), body: [] };
    case 'board':
    case 'shortcut': return { title: getBoardTitle(data.label), body: [] };
    case 'document': return {
      title: string(data.title) || 'Document',
      body: [
        ...(isDocumentDetailView(data) ? getNoteBlocks({ content: getDocumentPreviewContent(data) }) : []),
        ...(data.showCaption === true ? [plain(getNoteText({ content: data.caption }), 12)] : [])
      ]
    };
    case 'todo': return {
      title: data.showTitle === false ? '' : string(data.title),
      body: (data.tasks || []).map((task: any) => plain(`${'  '.repeat(Math.min(12, Math.max(0, task.depth || 0)))}${task.completed ? '☑' : '☐'} ${getTodoTaskText(task)}`))
    };
    case 'table': return {
      title: data.showTitle ? string(data.title) || getNoteText({ content: data.title }) : '',
      body: data.showCaption ? [plain(getNoteText({ content: data.caption }), 12)] : []
    };
    case 'link': return {
      title: data.showTitle === false ? '' : string(data.title) || string(data.url),
      body: [
        data.showDisplayInfo === false ? '' : string(data.description || data.siteName),
        data.showCaption === false ? '' : getLinkCaptionText(data)
      ].filter(Boolean).map(text => plain(text, 12))
    };
    case 'file': return {
      title: data.showTitle === false ? '' : getItemDisplayText(item, { attachments }) || 'File',
      body: data.showCaption === false ? [] : [plain(getNoteText({ content: data.caption }), 12)]
    };
    case 'comment': return { title: '', body: data.collapsed ? [] : [plain(getCommentText(data), 12)] };
    case 'color': return { title: '', body: [plain(getColorSwatchDisplayText(data), 12)] };
    default: return { title: getItemDisplayText(item, { attachments }), body: [] };
  }
}

function layoutTable(ctx: CanvasRenderingContext2D, table: TableData, width: number): LayoutTable {
  const scale = width / table.columns.reduce((total, column) => total + column.width, 0);
  const widths = table.columns.map(column => column.width * scale);
  const hasFormulas = Object.values(table.cells || {}).some(row => Object.values(row)
    .some(cell => cell.type !== 'text' && getNoteText(cell).startsWith('=')));
  const values = hasFormulas ? evaluateTableFormulas(table) : null;
  const rows = table.rows.map((row) => {
    let height = row.height || 29.5;
    const cells = table.columns.map((column, index) => {
      const cell = table.cells?.[row.id]?.[column.id] || {};
      const raw = getNoteText(cell);
      const value = getTableCellValue(cell, values?.[row.id]?.[column.id]);
      const text = cell.type === 'checkbox' ? (value.value ? '☑' : '☐')
        : cell.type === 'text' || (typeof value.value === 'string' && !raw.startsWith('=')) ? raw
        : formatTableCellValue(cell, value, 'en-US');
      const block = wrapText(ctx, { ...plain(text, 12), alignment: cell.textAlign as CanvasTextAlign, bold: getTableCellBold(cell) === true }, Math.max(1, widths[index] - 12));
      height = Math.max(height, block.height + 8);
      return { text: block, cell };
    });
    return { height, cells };
  });
  return { widths, rows };
}

export async function createLayoutScene(ctx: CanvasRenderingContext2D, items: Item[], attachments: Record<string, Attachment>, attachmentPath: string, checkpoint: () => Promise<void>) {
  const indexed = new Map<string, LayoutCard>();
  const layoutCard = async (item: Item, x: number, y: number, maxWidth?: number): Promise<LayoutCard> => {
    await checkpoint();
    const dimensions = getItemDimensions(item);
    const width = Math.min(maxWidth ?? dimensions.width, dimensions.width);
    const innerWidth = Math.max(1, width - CARD_PADDING * 2);
    const content = contentOf(item, attachments);
    const title = content.title ? wrapText(ctx, { ...plain(content.title, 14), bold: true }, innerWidth) : null;
    const body = content.body.filter(block => block.text || block.divider).map(block => wrapText(ctx, block, innerWidth));
    const textHeight = (title?.height || 0) + body.reduce((sum, block) => sum + block.height, 0);
    const media = getLayoutMedia(item.type, item.data, attachments, attachmentPath);
    const table = item.type === 'table' && !validateTableContent(item.data) ? layoutTable(ctx, item.data as TableData, width) : null;
    const tableHeight = table?.rows.reduce((sum, row) => sum + row.height, 0) || 0;
    const swatch = item.type === 'color' ? getColorSwatchHex(item.data.color) : null;
    const nodeKind = item.type === 'board' || item.type === 'shortcut' || (item.type === 'document' && !isDocumentDetailView(item.data));
    const fileFrameRatio = item.type === 'file' && media ? getFileImageFrameRatio(item.data) : undefined;
    const cropMedia = Boolean(fileFrameRatio && isValidImageAspectRatio(item.data.imageFrameAspectRatio));
    const mediaHeight = nodeKind ? Math.min(width, 98) : swatch ? Math.max(32, dimensions.height - textHeight - 20)
      : fileFrameRatio ? width / fileFrameRatio
      : media && item.type === 'file' ? dimensions.height * (width / dimensions.width)
      : media ? Math.max(55, dimensions.height - textHeight - 20) : 0;
    const contentHeight = (textHeight ? textHeight + CARD_PADDING * (table ? 1 : 2) : 0) + tableHeight + mediaHeight;
    let height = Math.max(maxWidth && media ? MIN_CARD_HEIGHT : dimensions.height, contentHeight);
    const children: LayoutCard[] = [];
    if (item.type === 'column' && item.data.collapsed !== true) {
      let offset = COLUMN_HEADER_HEIGHT;
      for (const child of item.data.cards || []) {
        const card = await layoutCard(child, x + 8, y + offset, getColumnCardContentWidth(width));
        children.push(card);
        offset += card.height + 7;
      }
      height = Math.max(height, offset + 8);
    }
    const card = { item, x, y, width, height, title, body, media, mediaHeight, cropMedia, children, table, swatch };
    indexed.set(item.id, card);
    return card;
  };

  const canvasItems = items.filter(item => itemSection(item) === SECTION_CANVAS);
  const cards: LayoutCard[] = [];
  for (const item of canvasItems) {
    if (item.type !== 'arrow') cards.push(await layoutCard(item, item.x, item.y));
  }
  const lines: LayoutLine[] = [];
  for (const item of canvasItems) {
    if (item.type !== 'arrow') continue;
    await checkpoint();
    const { data } = item;
    const source = indexed.get(data.startId);
    const target = indexed.get(data.endId);
    const start = resolveLineEndpoint(source, source, data.startAnchor, data.startPoint);
    const end = resolveLineEndpoint(target, target, data.endAnchor, data.endPoint);
    if (!start || !end) continue;
    const geometry = getVisibleLineGeometry({
      start, end, lineControl: getLineControlPoint(data, start, end),
      startRect: lineTargetRect(source, source), endRect: lineTargetRect(target, target)
    });
    if (!geometry) continue;
    const style = getLineStyle(data);
    lines.push({ geometry, style, label: style.labelVisible ? wrapText(ctx, plain(style.label, 12), 160) : null });
  }
  return { cards, lines };
}
