import { useEffect } from 'react';

const DWELL_CLASS = 'mila-board-node-icon-dwell';

const escapeAttribute = (value: unknown) => (window.CSS?.escape
  ? window.CSS.escape(String(value))
  : String(value).replace(/["\\]/g, '\\$&'));

/** Resolves the element that shows dwell feedback for a board item, column card, or breadcrumb target. */
function resolveDwellElement(target: any): Element | null {
  if (target.kind === 'breadcrumb') {
    return document.querySelector(`[data-breadcrumb-board-id="${escapeAttribute(target.boardId)}"]`);
  }
  const id = escapeAttribute(target.itemId);
  const wrapper = target.containerId
    ? document.querySelector(`[data-column-card-id="${id}"]`)
    : document.querySelector(`[data-board-item-id="${id}"], [data-unsorted-item-id="${id}"]`);
  return wrapper?.querySelector('.mila-board-node-icon, [data-board-reference-item] > span:first-child') || null;
}

/** Adds the dwell highlight class while a target is set. */
export function useBoardNodeDwellHighlight(target: any) {
  useEffect(() => {
    if (!target) return undefined;
    const element = resolveDwellElement(target);
    element?.classList.add(DWELL_CLASS);
    return () => element?.classList.remove(DWELL_CLASS);
  }, [target]);
}
