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

type ScreenRect = { px: number; py: number; w: number; h: number };

const HIT_CELL_SIZE = 64;
const MAX_CELLS_PER_CARD = 64;

/** Index by screen cell, then test in reverse paint order, including large cards. */
export function createOverviewHitTest<T extends ScreenRect>(cards: readonly T[]) {
  const cells = new Map<string, number[]>();
  const large: number[] = [];
  const cell = (coordinate: number) => Math.floor(coordinate / HIT_CELL_SIZE);
  for (const [index, card] of cards.entries()) {
    const left = cell(card.px);
    const top = cell(card.py);
    const right = cell(card.px + card.w);
    const bottom = cell(card.py + card.h);
    const cellCount = (right - left + 1) * (bottom - top + 1);
    if (!Number.isSafeInteger(cellCount) || cellCount > MAX_CELLS_PER_CARD) {
      large.push(index);
      continue;
    }
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const key = `${x}:${y}`;
        const bucket = cells.get(key);
        if (bucket) bucket.push(index);
        else cells.set(key, [index]);
      }
    }
  }

  return (px: number, py: number) => {
    const bucket = cells.get(`${cell(px)}:${cell(py)}`);
    let localIndex = (bucket?.length ?? 0) - 1;
    let largeIndex = large.length - 1;
    while (localIndex >= 0 || largeIndex >= 0) {
      const local = bucket?.[localIndex] ?? -1;
      const global = large[largeIndex] ?? -1;
      const card = cards[Math.max(local, global)];
      if (px >= card.px && px <= card.px + card.w && py >= card.py && py <= card.py + card.h) return card;
      if (local > global) localIndex--;
      else largeIndex--;
    }
    return undefined;
  };
}
