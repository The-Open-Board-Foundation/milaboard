import { useLayoutEffect, useState, type RefObject } from 'react';
import { retryInitialLayout } from './retryInitialLayout';
import type { ToolbarSize } from '../tools/responsiveToolbar';

export function useResponsiveToolbarSize(rootRef: RefObject<HTMLElement | null>, interfaceScale: number) {
  const preferredSize: ToolbarSize = interfaceScale < 0.85 ? 'small' : interfaceScale < 0.95 ? 'medium' : 'large';
  const [visibleHeight, setVisibleHeight] = useState(Infinity);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const viewport = window.visualViewport;
    let active = true;
    let queued = false;
    const measurement = retryInitialLayout(() => {
      const rect = root.getBoundingClientRect();
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
      const height = Math.max(0, Math.min(rect.bottom, viewportBottom) - Math.max(rect.top, viewportTop));
      setVisibleHeight(height);
      return rect.width > 0 && height > 0;
    });
    const scheduleMeasure = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (active) measurement.update();
      });
    };

    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleMeasure);
    observer?.observe(root);
    window.addEventListener('resize', scheduleMeasure);
    viewport?.addEventListener('resize', scheduleMeasure);
    viewport?.addEventListener('scroll', scheduleMeasure);
    document.addEventListener('visibilitychange', scheduleMeasure);
    measurement.update();

    return () => {
      active = false;
      measurement.stop();
      document.removeEventListener('visibilitychange', scheduleMeasure);
      observer?.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
      viewport?.removeEventListener('resize', scheduleMeasure);
      viewport?.removeEventListener('scroll', scheduleMeasure);
    };
  }, [rootRef]);

  return { preferredSize, visibleHeight };
}
