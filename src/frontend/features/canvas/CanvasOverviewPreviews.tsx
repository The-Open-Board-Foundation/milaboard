import { useContext, useLayoutEffect, useMemo, useRef, type MouseEvent, type PointerEvent } from 'react';
import { getOverviewAppearance } from './overviewCardAppearance';
import { ViewportPositionContext } from './canvasCardViewport';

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

export default function CanvasOverviewPreviews({ previews, viewport, pixelBudget, getColors, selected, controls, interactive }: {
  previews: OverviewPreview[];
  viewport: OverviewViewport;
  pixelBudget: number;
  getColors: (element: HTMLCanvasElement) => OverviewColors;
  selected: ReadonlySet<string>;
  controls: OverviewPreviewControls;
  interactive: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { x = 0, y = 0, scale = 1 } = useContext(ViewportPositionContext) ?? {};
  const { w: width, h: height } = viewport;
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
    const clip = cards.map(({ px, py, w, h }) => {
      const x1 = Math.max(0, px - left);
      const y1 = Math.max(0, py - top);
      const x2 = Math.min(right - left, px + w - left);
      const y2 = Math.min(bottom - top, py + h - top);
      return `M${x1.toFixed(2)} ${y1.toFixed(2)}H${x2.toFixed(2)}V${y2.toFixed(2)}H${x1.toFixed(2)}Z`;
    }).join('');
    return { cards, left, top, width: right - left, height: bottom - top, clip };
  }, [previews, x, y, scale, width, height]);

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
    for (const { preview, px, py, w, h } of cards) {
      const cx = px - left;
      const cy = py - top;
      ctx.fillStyle = preview.background || colors.background;
      ctx.fillRect(cx, cy, w, h);
      ctx.strokeStyle = colors.border;
      ctx.lineWidth = scale;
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
      }
    }
  }, [geometry, getColors, scale, selected, bufferWidth, bufferHeight]);

  const first = geometry.cards[0]?.preview;
  if (!first) return null;
  const hit = (event: MouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left + geometry.left;
    const py = event.clientY - rect.top + geometry.top;
    for (let index = geometry.cards.length - 1; index >= 0; index--) {
      const card = geometry.cards[index];
      if (px >= card.px && px <= card.px + card.w && py >= card.py && py <= card.py + card.h) return card.preview;
    }
    return undefined;
  };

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
      clipPath: `path('${geometry.clip}')`,
      pointerEvents: interactive ? 'auto' : 'none'
    }}
    data-overview-previews=""
    role="group"
    aria-label={first.label}
    tabIndex={interactive && geometry.cards.some(({ preview }) => controls.canFocus?.(preview.item)) ? 0 : undefined}
    onFocus={event => {
      const backward = event.relatedTarget instanceof Node
        && Boolean(event.currentTarget.compareDocumentPosition(event.relatedTarget) & Node.DOCUMENT_POSITION_FOLLOWING);
      const cards = backward ? [...geometry.cards].reverse() : geometry.cards;
      const next = cards.find(({ preview }) => controls.canFocus?.(preview.item));
      if (next) controls.onFocus?.(next.preview.item);
    }}
    onMouseDown={event => event.preventDefault()}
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
