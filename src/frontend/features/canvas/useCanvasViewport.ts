import type { TouchPoint } from './useCanvasTouchNavigation';
import { retryInitialLayout } from '../../hooks/retryInitialLayout';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { getItemSize } from './interactions/geometry';
import { getCanvasContentBounds } from './canvasBounds';
import {
  getAuthenticatedCanvasDocumentSize,
  getAuthenticatedFitGeometry,
  getAuthenticatedFitReset,
  getAuthenticatedFitToggleScale,
  getAuthenticatedFitTranslation,
  areAuthenticatedFitRectsEqual
} from './authenticatedFit';
import { getAuthenticatedManualMinScale, getAuthenticatedZoomStep } from './authenticatedZoom';
import { getItemDimensions as resolveSavedDimensions } from '../../../shared/domain/itemGeometry';

export const MIN_CANVAS_SCALE = 0.1;
export const MAX_CANVAS_SCALE = 4;
const WHEEL_SMOOTHING_MS = 40;
const WHEEL_ZOOM_RATE = Math.log(4 / 3) / 100;
const PUBLIC_ZOOM_STEPS = Object.freeze([
  0.4,
  1 / 2.125,
  1 / 1.75,
  1 / 1.375,
  1,
  1.2,
  1.5,
  2,
  3
]);

const getPublicZoomStep = (currentScale: any, direction: any) => {
  if (direction > 0) return PUBLIC_ZOOM_STEPS.find(step => step > currentScale + 1e-7);
  const descendingSteps = [...PUBLIC_ZOOM_STEPS].reverse();
  const lowerStepIndex = descendingSteps.findIndex(step => step < currentScale - 1e-7);
  let nextScale = lowerStepIndex >= 0 ? descendingSteps[lowerStepIndex] : undefined;
  const isAtStep = PUBLIC_ZOOM_STEPS.some(step => Math.abs(step - currentScale) <= 1e-7);
  if (currentScale < 1 && !isAtStep && lowerStepIndex >= 0) {
    nextScale = descendingSteps[lowerStepIndex + 1] || descendingSteps[lowerStepIndex];
  }
  return nextScale;
};

const isFitPositionPan = (fitPosition: any, current: any, next: any) => fitPosition.committed
  && next.scale === current.scale && (next.x !== current.x || next.y !== current.y);

const unpinnedFitPosition = (fitPosition: any, next: any) => ({
  ...fitPosition,
  committed: false,
  cacheValid: false,
  matrixTranslation: { x: next.x, y: next.y },
  scroll: { x: 0, y: 0 }
});

/** Keep a committed fit pan inside the fit scroll area. */
const clampFitPan = (fitPosition: any, next: any) => {
  const maxScrollX = Math.max(0, fitPosition.scrollAreaSize.width - fitPosition.viewport.width);
  const maxScrollY = Math.max(0, fitPosition.scrollAreaSize.height - fitPosition.viewport.height);
  const scroll = {
    x: Math.min(maxScrollX, Math.max(0, fitPosition.matrixTranslation.x - next.x)),
    y: Math.min(maxScrollY, Math.max(0, fitPosition.matrixTranslation.y - next.y))
  };
  return {
    fitPosition: { ...fitPosition, scroll },
    next: {
      ...next,
      x: fitPosition.matrixTranslation.x - scroll.x,
      y: fitPosition.matrixTranslation.y - scroll.y
    }
  };
};

/** Return the fit position and transform after a manual change, or null when the fit position stays. */
const nextFitPositionState = (fitPosition: any, current: any, next: any, metadata: any, manualZoomEventPosition: any) => {
  if (metadata?.zoomEventPosition) {
    return { fitPosition: { ...unpinnedFitPosition(fitPosition, next), lastZoomEventPosition: metadata.zoomEventPosition }, next };
  }
  if (next.scale !== current.scale) {
    return {
      fitPosition: {
        ...unpinnedFitPosition(fitPosition, next),
        lastZoomEventPosition: fitPosition.lastZoomEventPosition || manualZoomEventPosition
      },
      next
    };
  }
  if (!isFitPositionPan(fitPosition, current, next)) return null;
  if (metadata?.pan) return clampFitPan(fitPosition, next);
  return { fitPosition: unpinnedFitPosition(fitPosition, next), next };
};

const viewModeFor = (mode: string, currentMode: any) => {
  if (mode === 'fit') return 'fit';
  if (mode === 'default' || mode === 'fit-reset') return 'default';
  return currentMode;
};

const wheelDeltaUnit = (deltaMode: number, rect: any) => {
  if (deltaMode === 1) return 16;
  return deltaMode === 2 ? rect?.height || 800 : 1;
};

type FitMargins = { top: number; right: number; bottom: number; left: number };

type CachedZoomMinimum = { scale: number; width: number; height: number };

export function useCanvasViewport(resolveDimensions = resolveSavedDimensions, interfaceScale = 1, {
  minZoom = MIN_CANVAS_SCALE,
  maxZoom = MAX_CANVAS_SCALE,
  fitPolicy = 'viewport-margin'
}: any = {}) {
  const boardRef = useRef<any>(null);
  const [boardElement, setBoardElement] = useState<HTMLDivElement | null>(null);
  const attachBoard = useCallback((element: HTMLDivElement | null) => {
    boardRef.current = element;
    setBoardElement(element);
  }, []);
  const effectiveInterfaceScale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const interfaceScaleRef = useRef(effectiveInterfaceScale);
  const [viewport, setViewport] = useState(() => ({
    transform: { x: 0, y: 0, scale: effectiveInterfaceScale },
    viewMode: 'default'
  }));
  const { transform, viewMode } = viewport;
  const previousInterfaceScaleRef = useRef(effectiveInterfaceScale);
  const viewportCenterRef = useRef<any>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const canvasDocumentSizeRef = useRef<any>(null);
  const [documentSize, setDocumentSize] = useState<any>(null);
  const documentOriginRef = useRef({ x: 0, y: 0 });
  const [documentOrigin, setDocumentOrigin] = useState({ x: 0, y: 0 });
  const wheelRemainingRef = useRef({ x: 0, y: 0 });
  const wheelFrameRef = useRef<number | null>(null);
  const reducedMotionRef = useRef(false);
  const currentTransformRef = useRef(transform);
  const fitPositionRef = useRef<any>(null);
  const manualZoomEventPositionRef = useRef<any>(null);

  useLayoutEffect(() => {
    currentTransformRef.current = transform;
  }, [transform]);

  const cancelWheel = useCallback(() => {
    if (wheelFrameRef.current !== null) cancelAnimationFrame(wheelFrameRef.current);
    wheelFrameRef.current = null;
    wheelRemainingRef.current = { x: 0, y: 0 };
  }, []);

  useLayoutEffect(() => {
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const updatePreference = () => {
      reducedMotionRef.current = preference?.matches ?? false;
      if (reducedMotionRef.current) cancelWheel();
    };
    updatePreference();
    preference?.addEventListener?.('change', updatePreference);
    return () => {
      preference?.removeEventListener?.('change', updatePreference);
      cancelWheel();
    };
  }, [cancelWheel]);

  const applyTransform = useCallback((updater: any, mode = 'preserve', metadata: any = null) => {
    setViewport(currentViewport => {
      const current = currentViewport.transform;
      const next = typeof updater === 'function' ? updater(current) : updater;
      if (!next || next === current) return currentViewport;
      let adjustedNext = next;
      const fitPosition: any = fitPositionRef.current;
      if (fitPosition && mode !== 'fit' && mode !== 'fit-reset') {
        if (metadata?.zoomEventPosition) manualZoomEventPositionRef.current = metadata.zoomEventPosition;
        const update = nextFitPositionState(fitPosition, current, next, metadata, manualZoomEventPositionRef.current);
        if (update) {
          fitPositionRef.current = update.fitPosition;
          adjustedNext = update.next;
        }
      }
      return { transform: adjustedNext, viewMode: viewModeFor(mode, currentViewport.viewMode) };
    });
  }, []);

  const setTransform = useCallback((updater: any, mode = 'preserve', metadata: any = null) => {
    cancelWheel();
    applyTransform(updater, mode, metadata);
  }, [applyTransform, cancelWheel]);

  useLayoutEffect(() => {
    const board = boardElement ?? boardRef.current;
    if (!board) return undefined;
    const measurement = retryInitialLayout(() => {
      const rect = board.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      viewportCenterRef.current = { x: rect.width / 2, y: rect.height / 2 };
      setViewportSize(current => current.width === rect.width && current.height === rect.height
        ? current
        : { width: rect.width, height: rect.height });
      return true;
    });
    measurement.update();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measurement.update) : null;
    observer?.observe(board);
    window.addEventListener('resize', measurement.update);
    document.addEventListener('visibilitychange', measurement.update);
    return () => {
      measurement.stop();
      observer?.disconnect();
      window.removeEventListener('resize', measurement.update);
      document.removeEventListener('visibilitychange', measurement.update);
    };
  }, [boardElement]);

  useLayoutEffect(() => {
    interfaceScaleRef.current = effectiveInterfaceScale;
    const previousScale = previousInterfaceScaleRef.current;
    previousInterfaceScaleRef.current = effectiveInterfaceScale;
    if (previousScale === effectiveInterfaceScale) return;
    const board: any = boardRef.current;
    if (!board) return;
    const rect = board.getBoundingClientRect();
    const oldCenter = viewportCenterRef.current || { x: rect.width / 2, y: rect.height / 2 };
    const newCenter = { x: rect.width / 2, y: rect.height / 2 };
    const ratio = effectiveInterfaceScale / previousScale;
    setTransform((current: any) => {
      const scale = current.scale * ratio;
      const worldCenterX = (oldCenter.x - current.x) / current.scale;
      const worldCenterY = (oldCenter.y - current.y) / current.scale;
      return {
        scale,
        x: newCenter.x - worldCenterX * scale,
        y: newCenter.y - worldCenterY * scale
      };
    });
    viewportCenterRef.current = newCenter;
  }, [effectiveInterfaceScale, setTransform]);

  const resetViewport = useCallback(() => {
    canvasDocumentSizeRef.current = null;
    fitPositionRef.current = null;
    manualZoomEventPositionRef.current = null;
    setTransform({ x: 0, y: 0, scale: interfaceScaleRef.current }, 'default');
  }, [setTransform]);

  const contentBoundsRef = useRef<{
    items: any[];
    gridSize: number;
    bounds: ReturnType<typeof getCanvasContentBounds>;
  } | null>(null);
  const invalidateContentBounds = useCallback(() => { contentBoundsRef.current = null; }, []);
  const readContentBounds = useCallback((items: any[], gridSize: number) => {
    const cached = contentBoundsRef.current;
    if (fitPolicy === 'authenticated' && cached?.items === items && cached.gridSize === gridSize) return cached.bounds;
    const bounds = getCanvasContentBounds(items, gridSize, resolveDimensions);
    if (fitPolicy === 'authenticated') contentBoundsRef.current = { items, gridSize, bounds };
    return bounds;
  }, [fitPolicy, resolveDimensions]);

  const updateCanvasDocumentSize = useCallback((items: any[] = [], gridSize = 0) => {
    if (fitPolicy !== 'authenticated') return null;
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || !Number.isFinite(rect.width) || rect.width <= 0
      || !Number.isFinite(rect.height) || rect.height <= 0) return null;
    const bounds = readContentBounds(items, gridSize);
    const documentSize = getAuthenticatedCanvasDocumentSize(
      bounds,
      rect,
      effectiveInterfaceScale,
      canvasDocumentSizeRef.current,
      currentTransformRef.current.scale / effectiveInterfaceScale
    );
    canvasDocumentSizeRef.current = documentSize;
    // Cards above or left of the origin need scroll room too.
    const originPadding = 5 * 10 * effectiveInterfaceScale;
    const origin = {
      x: bounds && bounds.minX < 0 ? Math.round(bounds.minX * effectiveInterfaceScale - originPadding) : 0,
      y: bounds && bounds.minY < 0 ? Math.round(bounds.minY * effectiveInterfaceScale - originPadding) : 0
    };
    documentOriginRef.current = origin;
    setDocumentOrigin(current => current.x === origin.x && current.y === origin.y ? current : origin);
    setDocumentSize((current: any) => current && current.width === documentSize.width && current.height === documentSize.height
      ? current
      : documentSize);
    return documentSize;
  }, [effectiveInterfaceScale, fitPolicy, readContentBounds]);

  const getManualMinScale = useCallback((items: any[] = [], gridSize = 0, viewportRect: any = null, dimensionsResolver = resolveDimensions) => {
    if (fitPolicy !== 'authenticated') return minZoom;
    const rect = viewportRect || boardRef.current?.getBoundingClientRect();
    if (!rect || !Number.isFinite(rect.width) || rect.width <= 0
      || !Number.isFinite(rect.height) || rect.height <= 0) return minZoom;
    const bounds = dimensionsResolver === resolveDimensions
      ? readContentBounds(items, gridSize) : getCanvasContentBounds(items, gridSize, dimensionsResolver);
    return getAuthenticatedManualMinScale(bounds, rect, effectiveInterfaceScale);
  }, [effectiveInterfaceScale, fitPolicy, minZoom, readContentBounds, resolveDimensions]);

  const zoomAt = useCallback((clientX: any, clientY: any, factor: any, items: any, gridSize: any, cachedMinimum?: CachedZoomMinimum, wheelRect?: DOMRect) => {
    cancelWheel();
    const rect = wheelRect ?? boardRef.current?.getBoundingClientRect();
    if (!rect || !Number.isFinite(rect.width) || rect.width <= 0
      || !Number.isFinite(rect.height) || rect.height <= 0) return;
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    manualZoomEventPositionRef.current = { x: clientX, y: clientY };
    const minimumMatchesViewport = cachedMinimum && Math.abs(cachedMinimum.width - rect.width) < 1
      && Math.abs(cachedMinimum.height - rect.height) < 1;
    const minScale = (minimumMatchesViewport ? cachedMinimum.scale : getManualMinScale(items, gridSize, rect)) * effectiveInterfaceScale;
    applyTransform((current: any) => {
      const scale = Math.min(maxZoom * effectiveInterfaceScale, Math.max(minScale, current.scale * factor));
      if (!Number.isFinite(scale) || scale <= 0) return current;
      const ratio = scale / current.scale;
      return {
        scale,
        x: localX - (localX - current.x) * ratio,
        y: localY - (localY - current.y) * ratio
      };
    }, 'preserve', { zoomEventPosition: { x: clientX, y: clientY } });
  }, [cancelWheel, effectiveInterfaceScale, getManualMinScale, maxZoom, applyTransform]);

  const moveTouchViewport = useCallback((from: TouchPoint, to: TouchPoint, factor: number, minimum = minZoom) => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const minScale = minimum * effectiveInterfaceScale;
    const zoomEventPosition = { x: to.x, y: to.y };
    setTransform((current: any) => {
      const scale = factor === 1 ? current.scale
        : Math.min(maxZoom * effectiveInterfaceScale, Math.max(minScale, current.scale * factor));
      const ratio = scale / current.scale;
      return {
        scale,
        x: to.x - rect.left - (from.x - rect.left - current.x) * ratio,
        y: to.y - rect.top - (from.y - rect.top - current.y) * ratio
      };
    }, 'preserve', factor === 1 ? { pan: true } : { zoomEventPosition });
  }, [effectiveInterfaceScale, maxZoom, minZoom, setTransform]);

  const zoomByStep = useCallback((direction: any, items: any[] = [], gridSize = 0) => {
    cancelWheel();
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || !Number.isFinite(rect.width) || rect.width <= 0
      || !Number.isFinite(rect.height) || rect.height <= 0) return;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    const eventPosition = { x: rect.left + centerX, y: rect.top + centerY };
    manualZoomEventPositionRef.current = eventPosition;
    const minScale = getManualMinScale(items, gridSize);
    if (!Number.isFinite(minScale) || minScale <= 0) return;
    applyTransform((current: any) => {
      const currentRatio = current.scale / effectiveInterfaceScale;
      const nextRatio = fitPolicy === 'authenticated'
        ? getAuthenticatedZoomStep(currentRatio, minScale, direction)
        : getPublicZoomStep(currentRatio, direction);
      if (!nextRatio || nextRatio === currentRatio) return current;
      const scale = nextRatio * effectiveInterfaceScale;
      return {
        scale,
        x: centerX - ((centerX - current.x) / current.scale) * scale,
        y: centerY - ((centerY - current.y) / current.scale) * scale
      };
    }, 'preserve', { zoomEventPosition: eventPosition });
  }, [cancelWheel, effectiveInterfaceScale, fitPolicy, getManualMinScale, applyTransform]);

  const setZoomPercent = useCallback((percent: any, items: any[] = [], gridSize = 0) => {
    cancelWheel();
    if (!Number.isFinite(percent)) return;
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || !Number.isFinite(rect.width) || rect.width <= 0
      || !Number.isFinite(rect.height) || rect.height <= 0) return;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    const eventPosition = { x: rect.left + centerX, y: rect.top + centerY };
    manualZoomEventPositionRef.current = eventPosition;
    const minScale = getManualMinScale(items, gridSize) * effectiveInterfaceScale;
    const scale = Math.min(maxZoom * effectiveInterfaceScale, Math.max(
      minScale,
      percent / 100 * effectiveInterfaceScale
    ));
    if (!Number.isFinite(scale) || scale <= 0) return;
    applyTransform((current: any) => ({
      scale,
      x: centerX - ((centerX - current.x) / current.scale) * scale,
      y: centerY - ((centerY - current.y) / current.scale) * scale
    }), 'preserve', { zoomEventPosition: eventPosition });
  }, [cancelWheel, effectiveInterfaceScale, getManualMinScale, maxZoom, applyTransform]);

  const clampToManualMinScale = useCallback((items: any[] = [], gridSize = 0) => {
    if (fitPolicy !== 'authenticated') return;
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || !Number.isFinite(rect.width) || rect.width <= 0
      || !Number.isFinite(rect.height) || rect.height <= 0) return;
    const minScale = getManualMinScale(items, gridSize) * effectiveInterfaceScale;
    if (!Number.isFinite(minScale) || minScale <= 0) return;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    setTransform((current: any) => {
      if (current.scale >= effectiveInterfaceScale || current.scale >= minScale) return current;
      const scale = minScale;
      return {
        scale,
        x: centerX - ((centerX - current.x) / current.scale) * scale,
        y: centerY - ((centerY - current.y) / current.scale) * scale
      };
    });
  }, [effectiveInterfaceScale, fitPolicy, getManualMinScale, setTransform]);

  const resetZoomTo100 = useCallback(() => {
    cancelWheel();
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    const eventPosition = { x: rect.left + centerX, y: rect.top + centerY };
    manualZoomEventPositionRef.current = eventPosition;
    fitPositionRef.current = fitPositionRef.current
      ? { ...fitPositionRef.current, committed: false, cacheValid: false, lastZoomEventPosition: eventPosition }
      : null;
    applyTransform((current: any) => ({
      scale: effectiveInterfaceScale,
      x: centerX - ((centerX - current.x) / current.scale) * effectiveInterfaceScale,
      y: centerY - ((centerY - current.y) / current.scale) * effectiveInterfaceScale
    }), 'default', { zoomEventPosition: eventPosition });
  }, [cancelWheel, effectiveInterfaceScale, applyTransform]);

  const resetAuthenticatedFit = useCallback((contentRect: any, documentSize: any, viewportRect: any) => {
    const currentScale = transform.scale / effectiveInterfaceScale;
    const fitPosition: any = fitPositionRef.current;
    let matrixTranslation = { x: transform.x, y: transform.y };
    let scroll = { x: 0, y: 0 };
    if (fitPosition?.committed) {
      matrixTranslation = fitPosition.matrixTranslation;
      scroll = fitPosition.scroll;
    } else if (currentScale === 1) {
      scroll = { x: Math.max(-transform.x, 0), y: Math.max(-transform.y, 0) };
      matrixTranslation = { x: transform.x + scroll.x, y: transform.y + scroll.y };
    }

    const useCachedTransformationPoint = currentScale < 1
      && !!fitPosition?.cacheValid
      && areAuthenticatedFitRectsEqual(fitPosition.contentRect, contentRect);
    const eventPosition = fitPosition?.lastZoomEventPosition
      || manualZoomEventPositionRef.current
      || { x: 0, y: 0 };
    const reset = getAuthenticatedFitReset({
      viewport: viewportRect,
      documentSize,
      currentScale,
      matrixTranslation,
      scroll,
      cachedTransformationPoint: fitPosition?.transformationPoint,
      useCachedTransformationPoint,
      eventPosition,
      roundingQuantum: 1
    });
    if (!reset) return;

    fitPositionRef.current = null;
    manualZoomEventPositionRef.current = null;
    setTransform({
      scale: effectiveInterfaceScale,
      x: reset.x,
      y: reset.y
    }, 'fit-reset');
  }, [effectiveInterfaceScale, setTransform, transform]);

  const centerOnItem = useCallback((item: any, gridSize: any, point: any = null) => {
    cancelWheel();
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const { w: width, h: height } = getItemSize(item, gridSize, resolveDimensions);
    applyTransform((current: any) => ({
      ...current,
      x: rect.width / 2 - (point?.x ?? (item.x + width / 2)) * current.scale,
      y: rect.height / 2 - (point?.y ?? (item.y + height / 2)) * current.scale
    }));
  }, [cancelWheel, resolveDimensions, applyTransform]);

  const applyAuthenticatedFit = useCallback((items: any, gridSize: any, toggle: any, bounds: any, rect: any) => {
    const fit = getAuthenticatedFitGeometry(bounds, rect, effectiveInterfaceScale);
    const documentSize = updateCanvasDocumentSize(items, gridSize)
      || canvasDocumentSizeRef.current
      || getAuthenticatedCanvasDocumentSize(bounds, rect, effectiveInterfaceScale, null, transform.scale / effectiveInterfaceScale);
    const currentScale = transform.scale / effectiveInterfaceScale;
    const targetScale = toggle
      ? getAuthenticatedFitToggleScale(currentScale, fit.scale)
      : fit.scale;
    if (targetScale === 1) {
      resetAuthenticatedFit(fit.contentRect, documentSize, rect);
      return;
    }
    const previousFit: any = fitPositionRef.current;
    const translation = getAuthenticatedFitTranslation({
      contentRect: fit.contentRect,
      viewport: rect,
      documentSize,
      currentTransform: transform,
      currentMatrixTranslation: previousFit?.committed ? previousFit.matrixTranslation : null,
      canvasScroll: previousFit?.committed ? previousFit.scroll : null,
      targetScale,
      interfaceScale: effectiveInterfaceScale
    });
    if (!translation) return;
    const scale = targetScale * effectiveInterfaceScale;
    const scrollAreaSize = {
      width: Math.max(fit.contentRect.width * targetScale, rect.width),
      height: Math.max(fit.contentRect.height * targetScale, rect.height)
    };
    fitPositionRef.current = {
      committed: true,
      cacheValid: true,
      contentRect: fit.contentRect,
      documentSize,
      matrixTranslation: { x: translation.x, y: translation.y },
      scroll: { x: 0, y: 0 },
      scrollAreaSize,
      viewport: { width: rect.width, height: rect.height },
      transformationPoint: translation.transformationPoint,
      lastZoomEventPosition: null
    };
    manualZoomEventPositionRef.current = null;
    setTransform({
      scale,
      x: translation.x,
      y: translation.y
    }, targetScale === 1 ? 'default' : 'fit');
  }, [effectiveInterfaceScale, resetAuthenticatedFit, setTransform, transform, updateCanvasDocumentSize]);

  const applyFit = useCallback((items: any, gridSize: any, margin: number | FitMargins, toggle: any) => {
    cancelWheel();
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || !Number.isFinite(rect.width) || rect.width <= 0 || !Number.isFinite(rect.height) || rect.height <= 0) return;
    const bounds = readContentBounds(items, gridSize);
    if (fitPolicy === 'authenticated') {
      applyAuthenticatedFit(items, gridSize, toggle, bounds, rect);
      return;
    }

    if (!bounds) return;
    const effectiveFitMaxZoom = maxZoom;
    const contentWidth = Math.max(1, bounds.maxX - bounds.minX);
    const contentHeight = Math.max(1, bounds.maxY - bounds.minY);
    const fitWidth = contentWidth;
    const fitHeight = contentHeight;
    const { top, right, bottom, left } = typeof margin === 'number'
      ? { top: margin, right: margin, bottom: margin, left: margin } : margin;
    const availableWidth = Math.max(1, rect.width - left - right);
    const availableHeight = Math.max(1, rect.height - top - bottom);
    const scale = Math.min(effectiveFitMaxZoom * effectiveInterfaceScale, Math.max(
      minZoom * effectiveInterfaceScale,
      Math.min(availableWidth / fitWidth, availableHeight / fitHeight)
    ));
    applyTransform({
      scale,
      x: left + (availableWidth - contentWidth * scale) / 2 - bounds.minX * scale,
      y: top + (availableHeight - contentHeight * scale) / 2 - bounds.minY * scale
    }, 'fit');
  }, [cancelWheel, applyAuthenticatedFit, effectiveInterfaceScale, fitPolicy, maxZoom, minZoom, readContentBounds, applyTransform]);

  const fitContent = useCallback((items: any, gridSize: any, margin: number | FitMargins = 36) => {
    applyFit(items, gridSize, margin, false);
  }, [applyFit]);

  const toggleFitContent = useCallback((items: any, gridSize: any, margin = 36) => {
    applyFit(items, gridSize, margin, true);
  }, [applyFit]);

  const panBy = useCallback((dx: number, dy: number) => {
    setTransform((current: any) => ({ ...current, x: current.x - dx, y: current.y - dy }), 'preserve', { pan: true });
  }, [setTransform]);

  // The wheel stops at the edge of the canvas document. A position the user
  // reached by dragging beyond the edge stays valid, and the wheel can only
  // move back toward the document.
  const clampWheelOffset = useCallback((next: number, current: number, scale: number, dimension: 'width' | 'height') => {
    const documentLength = canvasDocumentSizeRef.current?.[dimension];
    const board = boardRef.current;
    if (fitPolicy !== 'authenticated' || !board || !Number.isFinite(documentLength)) return next;
    const viewportLength = dimension === 'width' ? board.clientWidth : board.clientHeight;
    const zoom = scale / interfaceScaleRef.current;
    const originOffset = (dimension === 'width' ? documentOriginRef.current.x : documentOriginRef.current.y) * zoom;
    const maxOffset = Math.max(originOffset, documentLength * zoom - viewportLength);
    // The transform is the negative of the scroll offset.
    const lowest = Math.min(-maxOffset, current);
    const highest = Math.max(-originOffset, current);
    return Math.min(highest, Math.max(lowest, next));
  }, [fitPolicy]);

  const panByDragEdge = useCallback((dx: number, dy: number) => {
    const current = currentTransformRef.current;
    const x = clampWheelOffset(current.x - dx, current.x, current.scale, 'width');
    const y = clampWheelOffset(current.y - dy, current.y, current.scale, 'height');
    if (x === current.x && y === current.y) return false;
    // Drop hit testing needs the new transform and DOM in the same frame.
    flushSync(() => setTransform({ ...current, x, y }, 'preserve', { pan: true }));
    return currentTransformRef.current.x !== current.x || currentTransformRef.current.y !== current.y;
  }, [clampWheelOffset, setTransform]);

  const applyWheelPan = useCallback((dx: number, dy: number) => {
    if (dx === 0 && dy === 0) return;
    applyTransform((current: any) => {
      const x = clampWheelOffset(current.x - dx, current.x, current.scale, 'width');
      const y = clampWheelOffset(current.y - dy, current.y, current.scale, 'height');
      return x === current.x && y === current.y ? current : { ...current, x, y };
    }, 'preserve', { pan: true });
  }, [applyTransform, clampWheelOffset]);

  const handleWheel = useCallback((event: any, items: any[] = [], gridSize = 0, cachedMinimum?: CachedZoomMinimum) => {
    event.preventDefault();
    const board = boardRef.current;
    const deltaMode = event.deltaMode;
    const pageRect = deltaMode === 2 ? board?.getBoundingClientRect() : undefined;
    const unit = wheelDeltaUnit(deltaMode, pageRect);
    const deltaX = (event.deltaX || 0) * unit;
    const deltaY = (event.deltaY || 0) * unit;
    if (event.ctrlKey || event.metaKey) {
      const zoomDelta = deltaY || deltaX;
      zoomAt(event.clientX, event.clientY, Math.exp(-zoomDelta * WHEEL_ZOOM_RATE), items, gridSize, cachedMinimum, pageRect);
      return;
    }
    const dx = event.shiftKey ? deltaX || deltaY : deltaX;
    const dy = event.shiftKey ? 0 : deltaY;
    if (dx === 0 && dy === 0) return;
    // Pixel input can already include OS motion from a precision device.
    if (deltaMode === 0 || reducedMotionRef.current) {
      cancelWheel();
      applyWheelPan(dx, dy);
      return;
    }

    const remaining = wheelRemainingRef.current;
    // A direction change starts from the new input on that axis.
    remaining.x = remaining.x * dx < 0 ? dx : remaining.x + dx;
    remaining.y = remaining.y * dy < 0 ? dy : remaining.y + dy;
    if (wheelFrameRef.current !== null) return;
    let lastTime = performance.now();
    const step = (now: number) => {
      if (boardRef.current !== board) {
        cancelWheel();
        return;
      }
      const elapsed = Math.min(64, Math.max(1, now - lastTime));
      lastTime = now;
      const portion = 1 - Math.exp(-elapsed / WHEEL_SMOOTHING_MS);
      const stepX = Math.abs(remaining.x) < 0.5 ? remaining.x : remaining.x * portion;
      const stepY = Math.abs(remaining.y) < 0.5 ? remaining.y : remaining.y * portion;
      remaining.x -= stepX;
      remaining.y -= stepY;
      applyWheelPan(stepX, stepY);
      wheelFrameRef.current = remaining.x || remaining.y ? requestAnimationFrame(step) : null;
    };
    wheelFrameRef.current = requestAnimationFrame(step);
  }, [applyWheelPan, cancelWheel, zoomAt]);

  return { boardRef, attachBoard, transform, setTransform, panBy, panByDragEdge, documentSize, documentOrigin, viewMode, viewportSize, resetViewport, centerOnItem, fitContent, toggleFitContent, getManualMinScale, clampToManualMinScale, updateCanvasDocumentSize, readContentBounds, invalidateContentBounds, zoomByStep, setZoomPercent, resetZoomTo100, handleWheel, moveTouchViewport };
}
