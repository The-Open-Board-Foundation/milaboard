export const CANVAS_TOUCH_HOLD_MS = 300;
const CANVAS_TOUCH_MOVE_THRESHOLD = 10;

export function movedCanvasTouch(startX: number, startY: number, clientX: number, clientY: number) {
  return Math.abs(clientX - startX) > CANVAS_TOUCH_MOVE_THRESHOLD
    || Math.abs(clientY - startY) > CANVAS_TOUCH_MOVE_THRESHOLD;
}

type TapPointer = Pick<PointerEvent, 'pointerType' | 'pointerId' | 'target' | 'clientX' | 'clientY'>;
type RegisterTap = (event: TapPointer, onTap: () => void) => boolean;

export const canvasTouchTaps = new WeakMap<Element, RegisterTap>();

/** Leave selection pending until the canvas knows the contact was a tap. */
export function deferCanvasTouchTap(event: TapPointer, onTap: () => void) {
  if (event.pointerType !== 'touch' || !(event.target instanceof Element)) return false;
  const surface = event.target.closest('[data-board-surface], #unsorted-dropzone');
  return surface ? canvasTouchTaps.get(surface)?.(event, onTap) === true : false;
}
