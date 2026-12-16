export function getUnsortedDropPosition(root: any, clientY: any, excludedIds = new Set<any>()) {
  const list = root?.querySelector('[data-unsorted-list]');
  if (!list) return null;
  const allRows = Array.from(list.querySelectorAll('[data-unsorted-item-id]'))
    .filter((row: any) => !row.parentElement?.closest('[data-unsorted-item-id]'));
  const rows: any = allRows.filter((row: any) => !excludedIds.has(row.dataset.unsortedItemId));
  if (rows.length === 0) {
    if (allRows.length === 0) return { index: 0, beforeId: null as any, lineTop: null as any, empty: true };
    const listRect = list.getBoundingClientRect();
    const rowGap = Number.parseFloat(window.getComputedStyle(list).rowGap) || 0;
    const anchorRect = (allRows.at(-1) as any).getBoundingClientRect();
    return {
      index: 0,
      beforeId: null,
      lineTop: anchorRect.bottom - listRect.top + list.scrollTop + rowGap / 2 - 1,
      lineLeft: anchorRect.left - listRect.left + list.scrollLeft,
      lineWidth: anchorRect.width,
      empty: false
    };
  }

  const listRect = list.getBoundingClientRect();
  const rowGap = Number.parseFloat(window.getComputedStyle(list).rowGap) || 0;
  const beforeIndex = rows.findIndex((row: any) => {
    const rect = row.getBoundingClientRect();
    return clientY < rect.top + rect.height / 2;
  });
  const index = beforeIndex < 0 ? rows.length : beforeIndex;
  const anchorRect = rows[beforeIndex < 0 ? rows.length - 1 : beforeIndex].getBoundingClientRect();
  const lineTop = beforeIndex < 0
    ? anchorRect.bottom - listRect.top + list.scrollTop + rowGap / 2 - 1
    : anchorRect.top - listRect.top + list.scrollTop - rowGap / 2 - 1;
  const lineLeft = anchorRect.left - listRect.left + list.scrollLeft;

  return {
    index,
    beforeId: rows[index]?.dataset.unsortedItemId || null,
    lineTop,
    lineLeft,
    lineWidth: anchorRect.width,
    empty: false
  };
}
/** Resolve the visible column under the pointer. The gaps between rows belong to the panel. */
export function getUnsortedColumnIdAt(root: HTMLElement | null, clientX: number, clientY: number) {
  const column = root?.ownerDocument.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-column-render-id]');
  if (!column || !root?.contains(column) || column.dataset.columnCollapsed === 'true'
      || column.closest('[data-unsorted-item-id]')?.getAttribute('data-unsorted-item-id') !== column.dataset.columnRenderId) return null;
  return column.dataset.columnRenderId || null;
}
