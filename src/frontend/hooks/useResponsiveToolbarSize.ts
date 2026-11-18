import { useLayoutEffect, useState } from 'react';

const TOOLBAR_SMALL_HEIGHT_BREAKPOINT = 680;

const getGridName = (interfaceScale: any) => {
  if (interfaceScale < 0.85) return 'small';
  if (interfaceScale < 0.95) return 'medium';
  return 'large';
};

const getResponsiveSize = (interfaceScale: any, visibleHeight: any) => (
  visibleHeight < TOOLBAR_SMALL_HEIGHT_BREAKPOINT ? 'small' : getGridName(interfaceScale)
);

export function useResponsiveToolbarSize(rootRef: any, interfaceScale: any) {
  const [toolbarSize, setToolbarSize] = useState(() => getGridName(interfaceScale));
  const [visibleHeight, setVisibleHeight] = useState(0);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;

    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = root.getBoundingClientRect();
        const visualViewport = window.visualViewport;
        const viewportHeight = visualViewport?.height ?? window.innerHeight;
        const nextVisibleHeight = Math.max(0, Math.min(rect.height, viewportHeight - rect.top));
        const nextSize = getResponsiveSize(interfaceScale, nextVisibleHeight);
        setVisibleHeight(current => current === nextVisibleHeight ? current : nextVisibleHeight);
        setToolbarSize(current => current === nextSize ? current : nextSize);
      });
    };

    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(root);
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('scroll', measure);
    measure();

    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('scroll', measure);
    };
  }, [rootRef, interfaceScale]);

  return { toolbarSize, visibleHeight };
}
