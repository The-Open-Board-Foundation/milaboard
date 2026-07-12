import { useCallback, useRef, useState } from 'react';

export function useCanvasViewport() {
  const boardRef = useRef(null);
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });

  const resetViewport = useCallback(() => setTransform({ x: 0, y: 0, scale: 1 }), []);

  const centerOnItem = useCallback((item, gridSize) => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = item.data?.width || gridSize * 5;
    const height = item.data?.height || gridSize * 5;
    setTransform((current) => ({
      ...current,
      x: rect.width / 2 - (item.x + width / 2) * current.scale,
      y: rect.height / 2 - (item.y + height / 2) * current.scale
    }));
  }, []);

  const handleWheel = useCallback((event) => {
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    setTransform((current) => {
      const scale = Math.min(Math.max(0.1, current.scale - event.deltaY * 0.003), 4);
      const rect = boardRef.current?.getBoundingClientRect();
      if (!rect) return current;
      const mouseX = event.clientX - rect.left;
      const mouseY = event.clientY - rect.top;
      const ratio = scale / current.scale;
      return { scale, x: mouseX - (mouseX - current.x) * ratio, y: mouseY - (mouseY - current.y) * ratio };
    });
  }, []);

  return { boardRef, transform, setTransform, resetViewport, centerOnItem, handleWheel };
}
