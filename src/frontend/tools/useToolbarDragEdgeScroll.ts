import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { getBoardDropHit } from '../features/boards/boardDropHit';
import { createDragEdgeScroll, type DragEdgePoint } from '../features/canvas/interactions/dragEdgeScroll';

export type ToolbarDropHover = DragEdgePoint & { currentTarget: HTMLElement; target: Element };
type RefreshHover = (hover: ToolbarDropHover) => void;

export function useToolbarDragEdgeScroll(scope: string | null, boardRef: RefObject<HTMLElement | null>, panBy: (dx: number, dy: number) => boolean) {
  const controls = useRef<{
    update: (root: HTMLElement, point: DragEdgePoint, refresh: RefreshHover) => void;
    stop: (root?: HTMLElement) => void;
  } | null>(null);
  useLayoutEffect(() => {
    if (!scope) return;
    let active: { root: HTMLElement; point: DragEdgePoint; refresh: RefreshHover } | null = null;
    let refreshFrame: number | null = null;
    const queueRefresh = () => {
      if (refreshFrame !== null) return;
      refreshFrame = requestAnimationFrame(() => {
        refreshFrame = null;
        const hover = active;
        if (!hover || !hover.root.isConnected) return;
        const target = getBoardDropHit(hover.point.clientX, hover.point.clientY);
        if (target && hover.root.contains(target)) {
          hover.refresh({ ...hover.point, currentTarget: hover.root, target });
        }
      });
    };
    const edge = createDragEdgeScroll({
      getCanvas: () => active?.root === boardRef.current ? boardRef.current : null,
      getUnsorted: () => active?.root.id === 'unsorted-dropzone' ? active.root : null,
      isActive: () => Boolean(active?.root.isConnected),
      panBy,
      onScroll: queueRefresh
    });
    const stop = (root?: HTMLElement) => {
      if (root && active?.root !== root) return;
      active = null;
      edge.stop();
      if (refreshFrame !== null) cancelAnimationFrame(refreshFrame);
      refreshFrame = null;
    };
    controls.current = {
      update(root, { clientX, clientY }, refresh) {
        if (active?.root !== root) stop();
        const point = { clientX, clientY };
        active = { root, point, refresh };
        edge.update(point);
      },
      stop
    };
    const refreshUnsorted = (event: Event) => {
      if (active?.root.id === 'unsorted-dropzone' && event.target instanceof Node
          && active.root.contains(event.target)) queueRefresh();
    };
    const onDragOver = (event: DragEvent) => {
      const hover = active;
      if (hover && (!(event.target instanceof Node) || !hover.root.contains(event.target))) stop();
    };
    const onDragLeave = (event: DragEvent) => {
      if (event.relatedTarget) return;
      const hit = getBoardDropHit(event.clientX, event.clientY);
      if (!hit || !active?.root.contains(hit)) stop();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') stop();
    };
    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    window.addEventListener('dragover', onDragOver, options);
    window.addEventListener('dragleave', onDragLeave, options);
    window.addEventListener('scroll', refreshUnsorted, options);
    const endDrag = () => stop();
    window.addEventListener('dragend', endDrag, options);
    window.addEventListener('drop', endDrag, options);
    window.addEventListener('blur', endDrag, options);
    window.addEventListener('keydown', onEscape, options);
    document.addEventListener('visibilitychange', endDrag, options);
    return () => {
      listeners.abort();
      stop();
      controls.current = null;
    };
  }, [boardRef, panBy, scope]);

  return useMemo(() => ({
    update: (root: HTMLElement, point: DragEdgePoint, refresh: RefreshHover) => controls.current?.update(root, point, refresh),
    stop: (root?: HTMLElement) => controls.current?.stop(root)
  }), []);
}
