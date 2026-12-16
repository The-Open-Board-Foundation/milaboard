import { useLayoutEffect, useRef, type RefObject } from 'react';

export function useRevealUnsortedItem(listRef: RefObject<HTMLDivElement | null>, itemId: string | null, itemCount: number) {
  const revealedItemId = useRef<string | null>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !itemId || revealedItemId.current === itemId) return;
    const row = list.querySelector(`[data-unsorted-item-id="${CSS.escape(itemId)}"]`);
    if (!row) return;
    revealedItemId.current = itemId;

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
  }, [itemCount, itemId, listRef]);
}
