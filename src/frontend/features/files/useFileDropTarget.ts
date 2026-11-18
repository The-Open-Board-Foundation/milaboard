import { useEffect, useRef, useState } from 'react';

export function useFileDropTarget({ enabled, delay = 0, onFiles }: any) {
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const timerRef = useRef<any>(null);
  const positionRef = useRef<any>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    const clear = () => {
      clearTimeout(timerRef.current);
      timerRef.current = null;
      positionRef.current = null;
      readyRef.current = false;
      setReady(false);
    };
    document.addEventListener('dragend', clear);
    document.addEventListener('drop', clear);
    return () => {
      document.removeEventListener('dragend', clear);
      document.removeEventListener('drop', clear);
      clearTimeout(timerRef.current);
      timerRef.current = null;
      positionRef.current = null;
      readyRef.current = false;
      setReady(false);
    };
  }, [enabled]);

  const clear = () => {
    clearTimeout(timerRef.current);
    timerRef.current = null;
    positionRef.current = null;
    readyRef.current = false;
    setReady(false);
  };
  const handlers = {
    onDragOver(event: any) {
      if (!enabled || !event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      if (readyRef.current) { event.stopPropagation(); return; }
      const position: any = positionRef.current;
      if (position && position.x === event.clientX && position.y === event.clientY) return;
      positionRef.current = { x: event.clientX, y: event.clientY };
      clearTimeout(timerRef.current);
      if (delay <= 0) {
        readyRef.current = true;
        setReady(true);
        event.stopPropagation();
      } else {
        timerRef.current = setTimeout(() => { timerRef.current = null; readyRef.current = true; setReady(true); }, delay);
      }
    },
    onDragLeave(event: any) {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      clear();
    },
    onDrop(event: any) {
      const accept = enabled && readyRef.current && event.dataTransfer.files.length > 0;
      clear();
      if (!accept) return;
      event.preventDefault();
      event.stopPropagation();
      onFiles?.(event.dataTransfer.files);
    }
  };
  return { ready: enabled && ready, handlers };
}
