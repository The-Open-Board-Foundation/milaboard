import { useLayoutEffect, useState } from 'react';

// The canvas owns stroke input. These four regions cover workspace controls
// outside it, without changing canvas layout or its world-coordinate origin.
export default function DrawingWorkspaceShield({ boardRef }: any) {
  const [regions, setRegions] = useState<any>([]);
  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const measure = () => {
      const bounds = board.getBoundingClientRect();
      const width = window.innerWidth, height = window.innerHeight;
      const left = Math.max(0, Math.min(width, bounds.left));
      const right = Math.max(left, Math.min(width, bounds.right));
      const top = Math.max(0, Math.min(height, bounds.top));
      const bottom = Math.max(top, Math.min(height, bounds.bottom));
      setRegions([
        { id: 'top', left: 0, top: 0, width, height: top },
        { id: 'left', left: 0, top, width: left, height: bottom - top },
        { id: 'right', left: right, top, width: width - right, height: bottom - top },
        { id: 'bottom', left: 0, top: bottom, width, height: height - bottom }
      ]);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [boardRef]);
  return regions.filter((region: any) => region.width > 0 && region.height > 0).map(({ id, ...style }: any) => (
    <div
      key={id}
      data-drawing-shield={id}
      aria-hidden="true"
      className="mila-drawing-washout fixed z-overlay touch-none"
      style={style}
      onPointerDown={event => event.preventDefault()}
      onContextMenu={event => event.preventDefault()}
      onDragOver={event => event.preventDefault()}
      onDrop={event => { event.preventDefault(); event.stopPropagation(); }}
    />
  ));
}
