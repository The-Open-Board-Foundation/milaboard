import { useContext, useLayoutEffect, useMemo, useRef, type MouseEvent, type PointerEvent } from 'react';
import { getOverviewAppearance } from './overviewCardAppearance';
import { ViewportPositionContext } from './canvasCardViewport';
import { registerOverviewPointerTarget } from './overviewPointerTargets';

export type OverviewViewport = { w: number; h: number };
export type OverviewPreview = ReturnType<typeof getOverviewAppearance> & {
  item: { id: string; type: string };
  x: number;
  y: number;
  width: number;
  height: number;
};

export type OverviewPreviewControls = {
  onPointerDown?: (event: PointerEvent<HTMLCanvasElement>, item: OverviewPreview['item']) => void;
  onDoubleClick?: (event: MouseEvent<HTMLCanvasElement>, item: OverviewPreview['item']) => void;
  onContextMenu?: (event: MouseEvent<HTMLCanvasElement>, item: OverviewPreview['item'], selected: boolean) => void;
  onFocus?: (item: OverviewPreview['item']) => void;
  canFocus?: (item: OverviewPreview['item']) => boolean;
};

export type OverviewColors = { background: string; foreground: string; border: string; selection: string };

export default function CanvasOverviewPreviews({ previews, viewport, pixelBudget, getColors, selected, controls, interactive, domTargets = false, clipGaps = true, reuseAcrossZoom = false }: {
  previews: OverviewPreview[];
  viewport: OverviewViewport;
  pixelBudget: number;
  getColors: (element: HTMLCanvasElement) => OverviewColors;
  selected: ReadonlySet<string>;
  controls: OverviewPreviewControls;
  interactive: boolean;
  domTargets?: boolean;
  clipGaps?: boolean;
  reuseAcrossZoom?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { x: panX = 0, y: panY = 0, scale: liveScale = 1 } = useContext(ViewportPositionContext) ?? {};
  // Use one backing raster across nearby zoom steps. The raster covers
  // the largest viewport in its scale band, plus one pan cell.
  const scale = reuseAcrossZoom ? 2 ** (Math.ceil(Math.log2(liveScale) * 2) / 2) : liveScale;
  const zoomRatio = scale / liveScale;
  const overscan = reuseAcrossZoom ? Math.SQRT2 : 1;
  const padded = domTargets || reuseAcrossZoom;
  const padX = padded ? Math.max(1, Math.floor(viewport.w / 4)) : 0;
  const padY = padded ? Math.max(1, Math.floor(viewport.h / 4)) : 0;
  const x = padX ? (Math.floor(panX * zoomRatio / padX) + 1) * padX : panX;
  const y = padY ? (Math.floor(panY * zoomRatio / padY) + 1) * padY : panY;
  const width = Math.ceil(viewport.w * overscan) + padX;
  const height = Math.ceil(viewport.h * overscan) + padY;
  const geometry = useMemo(() => {
    const cards = [];
    let left = width;
    let top = height;
    let right = 0;
    let bottom = 0;
    for (const preview of previews) {
      const px = preview.x * scale + x;
      const py = preview.y * scale + y;
      const w = preview.width * scale;
      const h = preview.height * scale;
      if (px >= width || py >= height || px + w <= 0 || py + h <= 0) continue;
      cards.push({ preview, px, py, w, h });
      left = Math.min(left, Math.max(0, Math.floor(px)));
      top = Math.min(top, Math.max(0, Math.floor(py)));
      right = Math.max(right, Math.min(width, Math.ceil(px + w)));
      bottom = Math.max(bottom, Math.min(height, Math.ceil(py + h)));
    }
    const round = (value: number) => Math.round(value * 100) / 100;
    const clip = clipGaps ? cards.map(({ px, py, w, h }) => {
      const x1 = Math.max(0, px - left);
      const y1 = Math.max(0, py - top);
      const x2 = Math.min(right - left, px + w - left);
      const y2 = Math.min(bottom - top, py + h - top);
      const clipLeft = round(x1);
      return `M${clipLeft} ${round(y1)}H${round(x2)}V${round(y2)}H${clipLeft}Z`;
    }).join('') : undefined;
    return { cards, left, top, width: right - left, height: bottom - top, clip };
  }, [previews, x, y, scale, width, height, clipGaps]);

  const ratio = Math.min(1, Math.sqrt(pixelBudget / Math.max(1, geometry.width * geometry.height)));
  const bufferWidth = Math.max(1, Math.floor(geometry.width * ratio));
  const bufferHeight = Math.max(1, Math.floor(geometry.height * ratio));
  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const colors = getColors(canvas);
    const { left, top, cards } = geometry;
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(bufferWidth / geometry.width, bufferHeight / geometry.height);
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = scale;
    for (const { preview, px, py, w, h } of cards) {
      const cx = px - left;
      const cy = py - top;
      ctx.fillStyle = preview.background || colors.background;
      ctx.fillRect(cx, cy, w, h);
      ctx.strokeRect(cx + scale / 2, cy + scale / 2, w - scale, h - scale);
      if (preview.accent) {
        ctx.fillStyle = preview.accent;
        ctx.fillRect(cx, cy, 4 * scale, h);
      }
      if (preview.preview && preview.item.type !== 'color' && w > 8 * scale && h > 8 * scale) {
        ctx.fillStyle = preview.foreground || colors.foreground;
        ctx.fillRect(cx + 8 * scale, cy + 8 * scale, Math.min(w * 0.45, w - 8 * scale), Math.min(12 * scale, h - 8 * scale));
      }
      if (selected.has(preview.item.id)) {
        ctx.strokeStyle = colors.selection;
        ctx.lineWidth = 2 * scale;
        ctx.strokeRect(cx + scale, cy + scale, w - 2 * scale, h - 2 * scale);
        ctx.strokeStyle = colors.border;
        ctx.lineWidth = scale;
      }
    }
  }, [geometry, getColors, scale, selected, bufferWidth, bufferHeight]);

  const pick = useMemo(() => (canvas: HTMLCanvasElement, clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    const px = (clientX - rect.left) * geometry.width / rect.width + geometry.left;
    const py = (clientY - rect.top) * geometry.height / rect.height + geometry.top;
    for (let index = geometry.cards.length - 1; index >= 0; index--) {
      const card = geometry.cards[index];
      if (px >= card.px && px <= card.px + card.w && py >= card.py && py <= card.py + card.h) return card.preview;
    }
    return undefined;
  }, [geometry]);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || (!domTargets && clipGaps) || !interactive) return;
    return registerOverviewPointerTarget(canvas, (clientX, clientY) => pick(canvas, clientX, clientY)?.item.id);
  }, [clipGaps, domTargets, interactive, pick]);

  const first = geometry.cards[0]?.preview;
  if (!first) return null;
  const hit = (event: MouseEvent<HTMLCanvasElement>) => pick(event.currentTarget, event.clientX, event.clientY);

  return <canvas
    ref={ref}
    width={bufferWidth}
    height={bufferHeight}
    className="absolute origin-top-left select-none"
    style={{
      left: (geometry.left - x) / scale,
      top: (geometry.top - y) / scale,
      width: geometry.width,
      height: geometry.height,
      transform: `scale(${1 / scale})`,
      // A gap between previews must let the pointer reach the cards below.
      clipPath: geometry.clip ? `path('${geometry.clip}')` : undefined,
      pointerEvents: interactive ? 'auto' : 'none'
    }}
    data-overview-previews=""
    role={domTargets ? undefined : "group"}
    aria-hidden={domTargets || undefined}
    aria-label={domTargets ? undefined : first.label}
    tabIndex={!domTargets && interactive && geometry.cards.some(({ preview }) => controls.canFocus?.(preview.item)) ? 0 : undefined}
    onFocus={event => {
      const backward = event.relatedTarget instanceof Node
        && Boolean(event.currentTarget.compareDocumentPosition(event.relatedTarget) & Node.DOCUMENT_POSITION_FOLLOWING);
      const cards = backward ? [...geometry.cards].reverse() : geometry.cards;
      const next = cards.find(({ preview }) => controls.canFocus?.(preview.item));
      if (next) controls.onFocus?.(next.preview.item);
    }}
    onMouseDown={event => { if (clipGaps || hit(event)) event.preventDefault(); }}
    onPointerMove={event => {
      const preview = hit(event);
      event.currentTarget.title = preview?.preview ?? '';
    }}
    onPointerDown={event => {
      const preview = hit(event);
      if (preview) controls.onPointerDown?.(event, preview.item);
    }}
    onDoubleClick={event => {
      const preview = hit(event);
      if (preview) controls.onDoubleClick?.(event, preview.item);
    }}
    onContextMenu={event => {
      const preview = hit(event);
      if (preview) controls.onContextMenu?.(event, preview.item, selected.has(preview.item.id));
    }}
  />;
}
