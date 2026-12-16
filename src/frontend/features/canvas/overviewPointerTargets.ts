const previewTargets = new WeakMap<Element, (x: number, y: number) => string | undefined>();

export function registerOverviewPointerTarget(element: Element, hit: (x: number, y: number) => string | undefined) {
  previewTargets.set(element, hit);
  return () => { previewTargets.delete(element); };
}

export function resolveOverviewPointerTarget<T>(element: T, x: number, y: number): T | Element {
  if (!(element instanceof Element)) return element;
  const hit = previewTargets.get(element);
  if (!hit) return element;
  const board = element.closest('[data-board-surface]');
  if (!board) return element;
  const id = hit(x, y);
  if (!id) return board;
  return board.querySelector(`[data-board-item-id="${CSS.escape(id)}"]`) ?? element;
}

export function elementsAtOverviewPoint(x: number, y: number) {
  return document.elementsFromPoint(x, y).map(element => resolveOverviewPointerTarget(element, x, y));
}
