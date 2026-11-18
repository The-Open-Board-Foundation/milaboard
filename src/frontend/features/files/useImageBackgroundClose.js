import { useRef } from 'react';

export function useImageBackgroundClose(enabled, onClose) {
  const startedOnBackground = useRef(false);
  return {
    onPointerDownCapture(event) {
      startedOnBackground.current = Boolean(enabled && event.button === 0 && event.target instanceof Element
        && !event.target.closest('img, [data-image-viewer-caption], header'));
    },
    onClick(event) {
      event.stopPropagation();
      const shouldClose = enabled && startedOnBackground.current;
      startedOnBackground.current = false;
      if (shouldClose) onClose();
    }
  };
}
