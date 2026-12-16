const dropBlocker = '[role="dialog"], [role="menu"], [role="listbox"], [data-toolbar-size], [data-board-export-popup]';

export function getBoardDropHit(clientX: number, clientY: number) {
  const hit = document.elementFromPoint(clientX, clientY);
  return hit && !hit.closest(dropBlocker) ? hit : null;
}
