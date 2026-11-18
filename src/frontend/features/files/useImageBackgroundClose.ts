import { useRef } from 'react';

export function useImageBackgroundClose(enabled: any, onClose: any) {
  const startedOnBackground = useRef(false);
  return {
    onPointerDownCapture(event: any) {
      startedOnBackground.current = Boolean(enabled && event.button === 0 && event.target instanceof Element
        && !event.target.closest('img, [data-image-viewer-caption], header'));
    },
    onClick(event: any) {
      event.stopPropagation();
      const shouldClose = enabled && startedOnBackground.current;
      startedOnBackground.current = false;
      if (shouldClose) onClose();
    }
  };
}
