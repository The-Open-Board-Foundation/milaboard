import { useCallback, useEffect, useRef, useState } from 'react';
import NoteContentView from '../../frontend/features/notes/NoteContentView';
import RasterImagePreview from './RasterImagePreview';

const INITIAL_VIEW = { scale: 1, x: 0, y: 0 };
const clamp = (value: any, min: any, max: any) => Math.max(min, Math.min(max, value));
const PAN_EDGE_MARGIN = 100;
const ZOOM_STEP_FOCAL_LENGTH = 16 / 3;
const panLimit = (viewport: any, content: any, scale: any) => {
  if (scale <= 1 || !viewport || !content) return 0;
  const excess = (content * scale - viewport) / 2;
  return Math.max(Math.abs(excess), Math.abs(PAN_EDGE_MARGIN - excess));
};

// The viewer and board use the same saved caption, including its visibility.
export default function ImageViewerContent({ item, url, mimeType, identity, title, onPasswordRequired = null, onZoomChange = null }: any) {
  const captionVisible = item?.data?.showCaption === true;
  const rootRef = useRef(null);
  const viewportRef = useRef<any>(null);
  const imageRef = useRef(null);
  const observerRef = useRef<any>(null);
  const viewRef = useRef(INITIAL_VIEW);
  const panRef = useRef<any>(null);
  const zoomAnimationRef = useRef<any>(null);
  const panEdgeSessionRef = useRef<any>(null);
  const lastZoomAnchorRef = useRef<any>(null);
  const [view, setView] = useState(INITIAL_VIEW);
  const [imageMetrics, setImageMetrics] = useState({ width: 0, bottomGap: 0, viewportHeight: 0 });
  const updateImageMetrics = useCallback(() => {
    const viewport: any = viewportRef.current;
    const image: any = imageRef.current;
    const width = image?.offsetWidth || 0;
    const bottomGap = viewport && image ? Math.max(0, (viewport.clientHeight - image.offsetHeight) / 2) : 0;
    const viewportHeight = viewport?.clientHeight || 0;
    setImageMetrics(current => current.width === width && current.bottomGap === bottomGap && current.viewportHeight === viewportHeight
      ? current : { width, bottomGap, viewportHeight });
  }, []);
  const updateView = useCallback((next: any, { unclamped = false }: any = {}) => {
    const viewport: any = viewportRef.current;
    const scale = clamp(next.scale, 1, 4);
    const image: any = imageRef.current;
    const maxX = Math.max(panLimit(viewport?.clientWidth, image?.offsetWidth, scale), panEdgeSessionRef.current?.x || 0);
    const maxY = Math.max(panLimit(viewport?.clientHeight, image?.offsetHeight, scale), panEdgeSessionRef.current?.y || 0);
    const value = scale <= 1 ? INITIAL_VIEW : { scale, x: unclamped ? next.x : clamp(next.x, -maxX, maxX), y: unclamped ? next.y : clamp(next.y, -maxY, maxY) };
    viewRef.current = value;
    setView(current => current.scale === value.scale && current.x === value.x && current.y === value.y ? current : value);
  }, []);
  const stopZoomAnimation = useCallback(() => {
    const animation: any = zoomAnimationRef.current;
    if (animation?.frame) cancelAnimationFrame(animation.frame);
    zoomAnimationRef.current = null;
  }, []);
  const resetView = useCallback(() => {
    stopZoomAnimation();
    panEdgeSessionRef.current = null;
    lastZoomAnchorRef.current = null;
    updateView(INITIAL_VIEW);
  }, [stopZoomAnimation, updateView]);
  const zoom = useCallback((scale: any, clientX: any = undefined, clientY: any = undefined) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    const current = viewRef.current;
    const nextScale = clamp(scale, 1, 4);
    const x = rect && Number.isFinite(clientX) ? clientX - (rect.left + rect.width / 2) : 0;
    const y = rect && Number.isFinite(clientY) ? clientY - (rect.top + rect.height / 2) : 0;
    stopZoomAnimation();
    panEdgeSessionRef.current = null;
    lastZoomAnchorRef.current = { x, y };
    const animation: any = { targetScale: nextScale, x, y, start: current, frame: null as any };
    zoomAnimationRef.current = animation;
    const frame = () => {
      if (zoomAnimationRef.current !== animation) return;
      const previous = viewRef.current;
      let next = previous.scale + (animation.targetScale - previous.scale) * 0.25;
      if (Math.abs(animation.targetScale - next) / animation.targetScale < 0.002) next = animation.targetScale;
      const factor = next / previous.scale;
      const centeredZoomOut = animation.targetScale < animation.start.scale && animation.x === 0 && animation.y === 0;
      const restFraction = animation.start.scale > 1 ? (next - 1) / (animation.start.scale - 1) : 0;
      const translated = centeredZoomOut
        ? { x: animation.start.x * restFraction, y: animation.start.y * restFraction }
        : { x: animation.x - (animation.x - previous.x) * factor, y: animation.y - (animation.y - previous.y) * factor };
      updateView({ scale: next, ...translated }, { unclamped: animation.targetScale > animation.start.scale || centeredZoomOut });
      if (next === animation.targetScale) {
        const viewport: any = viewportRef.current;
        const image: any = imageRef.current;
        const settled = viewRef.current;
        const limitX = panLimit(viewport?.clientWidth, image?.offsetWidth, settled.scale);
        const limitY = panLimit(viewport?.clientHeight, image?.offsetHeight, settled.scale);
        panEdgeSessionRef.current = settled.scale > 1 && (Math.abs(settled.x) > limitX || Math.abs(settled.y) > limitY)
          ? { x: Math.max(limitX, Math.abs(settled.x)), y: Math.max(limitY, Math.abs(settled.y)) } : null;
        zoomAnimationRef.current = null;
      } else animation.frame = requestAnimationFrame(frame);
    };
    animation.frame = requestAnimationFrame(frame);
  }, [stopZoomAnimation, updateView]);
  const stepZoom = useCallback((direction: any) => {
    const current = zoomAnimationRef.current?.targetScale ?? viewRef.current.scale;
    const rawIndex = ZOOM_STEP_FOCAL_LENGTH - ZOOM_STEP_FOCAL_LENGTH / current;
    const index = Math.abs(rawIndex - Math.round(rawIndex)) < 0.01 ? Math.round(rawIndex) : Math.floor(rawIndex);
    const next = clamp(ZOOM_STEP_FOCAL_LENGTH / (ZOOM_STEP_FOCAL_LENGTH - index - direction), 1, 4);
    const rect = viewportRef.current?.getBoundingClientRect();
    const anchor: any = direction > 0 && current > 1 ? lastZoomAnchorRef.current : null;
    zoom(next, rect && anchor ? rect.left + rect.width / 2 + anchor.x : undefined,
      rect && anchor ? rect.top + rect.height / 2 + anchor.y : undefined);
  }, [zoom]);
  useEffect(() => {
    const viewport: any = viewportRef.current;
    const root: any = rootRef.current;
    if (!viewport || !root) return undefined;
    const wheel = (event: any) => {
      const current = viewRef.current;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const target = zoomAnimationRef.current?.targetScale ?? current.scale;
        zoom(target * (1 - event.deltaY * 0.0025), event.clientX, event.clientY);
      } else if (current.scale > 1) {
        event.preventDefault();
        stopZoomAnimation();
        updateView({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY });
      }
    };
    const keys = (event: any) => {
      const dialog = viewport.closest('[role="dialog"]');
      if (!dialog || !dialog.contains(document.activeElement)) return;
      const current = viewRef.current;
      if (event.key === 'Escape' && current.scale > 1) {
        event.preventDefault(); event.stopPropagation(); resetView(); return;
      }
      if ((!event.ctrlKey && !event.metaKey) || event.altKey) return;
      if (event.key === '+' || event.key === '=') stepZoom(1);
      else if (event.key === '-') stepZoom(-1);
      else if (event.key === '0') resetView();
      else return;
      event.preventDefault(); event.stopPropagation();
    };
    root.addEventListener('wheel', wheel, { passive: false });
    document.addEventListener('keydown', keys, true);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { updateView(viewRef.current); updateImageMetrics(); }) : null;
    observerRef.current = observer;
    observer?.observe(viewport);
    if (imageRef.current) observer?.observe(imageRef.current);
    return () => { root.removeEventListener('wheel', wheel); document.removeEventListener('keydown', keys, true); observer?.disconnect(); observerRef.current = null; stopZoomAnimation(); };
  }, [resetView, stepZoom, stopZoomAnimation, updateImageMetrics, updateView, zoom]);
  useEffect(() => { resetView(); }, [identity, resetView]);
  useEffect(() => { onZoomChange?.(view.scale > 1); }, [onZoomChange, view.scale]);
  const panHandlers = {
    onPointerDown(event: any) {
      if (viewRef.current.scale <= 1 || event.button !== 0) return;
      event.preventDefault(); event.stopPropagation();
      stopZoomAnimation();
      panRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, originX: viewRef.current.x, originY: viewRef.current.y };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: any) {
      const pan: any = panRef.current;
      if (!pan || pan.id !== event.pointerId) return;
      updateView({ ...viewRef.current, x: pan.originX + event.clientX - pan.x, y: pan.originY + event.clientY - pan.y });
    },
    onPointerUp(event: any) { if (panRef.current?.id === event.pointerId) panRef.current = null; },
    onPointerCancel(event: any) { if (panRef.current?.id === event.pointerId) panRef.current = null; },
    onLostPointerCapture(event: any) { if (panRef.current?.id === event.pointerId) panRef.current = null; }
  };
  return <div ref={rootRef} className="flex h-full min-h-0 w-full flex-col items-center overflow-hidden">
    <div ref={viewportRef} className="relative min-h-0 w-full flex-1 overflow-hidden" data-image-viewer-viewport
      style={{ cursor: view.scale > 1 ? 'grab' : undefined, touchAction: view.scale > 1 ? 'none' : undefined }}
      {...panHandlers}>
      <div className="h-full w-full" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} data-image-viewer-scale={view.scale}>
        <RasterImagePreview url={url} mimeType={mimeType} identity={identity} alt={title} onPasswordRequired={onPasswordRequired}
          onImageLoad={(element: any) => {
            if (imageRef.current && imageRef.current !== element) observerRef.current?.unobserve(imageRef.current);
            imageRef.current = element;
            observerRef.current?.observe(element);
            updateView(viewRef.current);
            updateImageMetrics();
          }} />
      </div>
    </div>
    {captionVisible && <div className="mila-image-viewer-caption w-full flex-none" data-image-viewer-caption
      style={{ width: imageMetrics.width || '100%', transformOrigin: `50% -${imageMetrics.viewportHeight / 2}px`,
        transform: `translate(${view.x}px, ${view.y - imageMetrics.bottomGap * view.scale}px) scale(${view.scale})`,
        cursor: view.scale > 1 ? 'grab' : undefined, touchAction: view.scale > 1 ? 'none' : undefined }} {...panHandlers}>
      <NoteContentView data={{ content: item.data.caption }} />
    </div>}
  </div>;
}
