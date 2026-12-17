import type { InteractionBounds } from './geometry';

export function renderMarquee(element: HTMLDivElement | null, bounds: InteractionBounds | null) {
  if (!element) return;
  if (bounds) {
    element.style.transform = `translate(${bounds.minX}px, ${bounds.minY}px)`;
    element.style.width = `${bounds.maxX - bounds.minX}px`;
    element.style.height = `${bounds.maxY - bounds.minY}px`;
  }
  element.hidden = !bounds;
}
