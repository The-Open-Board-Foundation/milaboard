import { useEffect, useRef, useState, type DragEvent } from 'react';

interface FileDropTargetOptions {
  enabled: boolean;
  delay?: number;
  onFiles?: (files: FileList) => void;
}

export function useFileDropTarget({ enabled, delay = 0, onFiles }: FileDropTargetOptions) {
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const positionRef = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    const clear = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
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
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      positionRef.current = null;
      readyRef.current = false;
      setReady(false);
    };
  }, [enabled]);

  const clear = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    positionRef.current = null;
    readyRef.current = false;
    setReady(false);
  };
  const handlers = {
    onDragOver(event: DragEvent<HTMLElement>) {
      if (!enabled || !event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      if (readyRef.current) { event.stopPropagation(); return; }
      const position = positionRef.current;
      if (position && position.x === event.clientX && position.y === event.clientY) return;
      positionRef.current = { x: event.clientX, y: event.clientY };
      if (timerRef.current) clearTimeout(timerRef.current);
      if (delay <= 0) {
        readyRef.current = true;
        setReady(true);
        event.stopPropagation();
      } else {
        timerRef.current = setTimeout(() => { timerRef.current = null; readyRef.current = true; setReady(true); }, delay);
      }
    },
    onDragLeave(event: DragEvent<HTMLElement>) {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      clear();
    },
    onDrop(event: DragEvent<HTMLElement>) {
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
