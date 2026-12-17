import { useCallback, useRef, useState } from 'react';

export function useImageViewerChrome() {
  const dialogRef = useRef<any>(null);
  const toolbarRef = useRef<any>(null);
  const [zoomed, setZoomed] = useState(false);
  const onZoomChange = useCallback((value: any) => {
    if (value && toolbarRef.current?.contains(document.activeElement)) dialogRef.current?.focus({ preventScroll: true });
    setZoomed(value);
  }, []);
  return { dialogRef, toolbarRef, zoomed, onZoomChange };
}
