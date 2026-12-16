import { useLayoutEffect, useRef, type RefObject } from 'react';

export interface UnsortedRevealTarget {
  id: string;
  columnId?: string;
}

export function useRevealUnsortedItem(listRef: RefObject<HTMLDivElement | null>, target: UnsortedRevealTarget | null, itemCount: number) {
  const revealedTarget = useRef<UnsortedRevealTarget | null>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !target || revealedTarget.current === target) return;
    const host = list.querySelector(`[data-unsorted-item-id="${CSS.escape(target.columnId ?? target.id)}"]`);
    const row = target.columnId
      ? host?.querySelector(`[data-column-card-id="${CSS.escape(target.id)}"]`)
      : host;
    if (!row) return;
    revealedTarget.current = target;

    const controller = new AbortController();
    const { signal } = controller;
    let expectedScrollTop = list.scrollTop;
    const reveal = () => {
      if (signal.aborted || !row.isConnected) return;
      const bounds = row.getBoundingClientRect();
      const top = list.getBoundingClientRect().top + list.clientTop;
      const bottom = top + list.clientHeight;
      if (bounds.height > list.clientHeight || bounds.top < top) {
        list.scrollTop += bounds.top - top;
      } else if (bounds.bottom > bottom) {
        list.scrollTop += bounds.bottom - bottom;
      }
      expectedScrollTop = list.scrollTop;
    };

    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reveal);
    const stop = () => {
      observer?.disconnect();
      controller.abort();
    };

    reveal();
    observer?.observe(row);
    if (host && host !== row) observer?.observe(host);
    observer?.observe(list);
    const doc = list.ownerDocument;
    doc.addEventListener('pointerdown', stop, { capture: true, signal });
    doc.addEventListener('keydown', stop, { capture: true, signal });
    list.addEventListener('wheel', stop, { capture: true, passive: true, signal });
    list.addEventListener('touchstart', stop, { capture: true, passive: true, signal });
    list.addEventListener('scroll', () => {
      if (Math.abs(list.scrollTop - expectedScrollTop) > 1) stop();
    }, { passive: true, signal });
    return stop;
  }, [itemCount, listRef, target]);
}
