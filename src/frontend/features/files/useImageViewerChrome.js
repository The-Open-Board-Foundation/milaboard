import { useCallback, useRef, useState } from 'react';

export function useImageViewerChrome() {
  const dialogRef = useRef(null);
  const toolbarRef = useRef(null);
  const [zoomed, setZoomed] = useState(false);
  const onZoomChange = useCallback(value => {
    if (value && toolbarRef.current?.contains(document.activeElement)) dialogRef.current?.focus({ preventScroll: true });
    setZoomed(value);
  }, []);
  return { dialogRef, toolbarRef, zoomed, onZoomChange };
}
