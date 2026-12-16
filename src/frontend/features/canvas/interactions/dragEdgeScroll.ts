import { getBoardDropHit } from '../../boards/boardDropHit';

export interface DragEdgePoint {
  clientX: number;
  clientY: number;
}

interface DragEdgeScrollOptions {
  getCanvas: () => HTMLElement | null;
  getUnsorted?: () => HTMLElement | null;
  isActive?: () => boolean;
  panBy: (dx: number, dy: number) => boolean;
  onScroll: (point: DragEdgePoint, surface: 'canvas' | 'unsorted') => void;
}

const EDGE_SIZE = 64;
const MIN_SPEED = 90;
const MAX_SPEED = 1000;
const MAX_FRAME_MS = 32;

export function isOutsideDragViewport({ clientX, clientY }: DragEdgePoint) {
  return clientX <= 0 || clientY <= 0 || clientX >= window.innerWidth || clientY >= window.innerHeight;
}

export function getDragEdgeSpeed(position: number, start: number, end: number) {
  const edge = Math.min(EDGE_SIZE, (end - start) / 3);
  const nearest = Math.min(position - start, end - position);
  if (edge <= 0 || nearest < 0 || nearest >= edge) return 0;
  const speed = MIN_SPEED + (MAX_SPEED - MIN_SPEED) * (1 - nearest / edge) ** 2;
  return position - start < end - position ? -speed : speed;
}

function readEdge(element: HTMLElement, point: DragEdgePoint, verticalOnly: boolean) {
  const rect = element.getBoundingClientRect();
  const view = window.visualViewport;
  const left = Math.max(rect.left, view?.offsetLeft ?? 0);
  const top = Math.max(rect.top, view?.offsetTop ?? 0);
  const right = Math.min(rect.right, view ? view.offsetLeft + view.width : document.documentElement.clientWidth);
  const bottom = Math.min(rect.bottom, view ? view.offsetTop + view.height : document.documentElement.clientHeight);
  if (point.clientX < left || point.clientX >= right || point.clientY < top || point.clientY >= bottom) return null;
  const x = verticalOnly ? 0 : getDragEdgeSpeed(point.clientX, left, right);
  const y = getDragEdgeSpeed(point.clientY, top, bottom);
  return x || y ? { x, y } : null;
}

export function createDragEdgeScroll({ getCanvas, getUnsorted, isActive, panBy, onScroll }: DragEdgeScrollOptions) {
  let point: DragEdgePoint | null = null;
  let frame: number | null = null;
  let previousTime: number | null = null;

  function stop() {
    point = null;
    previousTime = null;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  }

  function tick(time: number) {
    frame = null;
    const current = point;
    if (!current || document.hidden || isActive?.() === false) return stop();
    const hit = getBoardDropHit(current.clientX, current.clientY);
    if (!hit) return stop();

    const panel = getUnsorted ? getUnsorted() : document.getElementById('unsorted-dropzone');
    const list = panel?.querySelector<HTMLElement>('[data-unsorted-list]');
    const canvas = getCanvas();
    const overPanel = Boolean(panel?.contains(hit));
    const surface = overPanel ? list : canvas;
    if (!surface?.contains(hit)) return stop();

    const speed = readEdge(surface, current, overPanel);
    if (!speed) return stop();
    const seconds = Math.min(MAX_FRAME_MS, Math.max(1, time - (previousTime ?? time - 16))) / 1000;
    previousTime = time;
    let moved: boolean;
    if (overPanel) {
      const before = surface.scrollTop;
      const delta = speed.y * seconds;
      const next = Math.max(0, Math.min(surface.scrollHeight - surface.clientHeight, before + delta));
      if (next === before) return stop();
      surface.scrollTop = Math.abs(next - before) < 1 ? before + Math.sign(delta) : next;
      moved = surface.scrollTop !== before;
    } else {
      moved = panBy(speed.x * seconds, speed.y * seconds);
    }
    if (!moved) return stop();

    onScroll(current, overPanel ? 'unsorted' : 'canvas');
    if (point && frame === null) frame = requestAnimationFrame(tick);
  }

  function update(next: DragEdgePoint) {
    point = next;
    if (frame === null) frame = requestAnimationFrame(tick);
  }

  return { update, stop };
}
