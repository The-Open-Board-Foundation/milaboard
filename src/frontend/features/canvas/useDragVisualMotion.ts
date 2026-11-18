import { useLayoutEffect, useRef } from 'react';

const FRAME_MS = 1000 / 60;
const PERSPECTIVE_LOCAL_PX = 2000;
const ELIGIBLE_3D_TYPES = new Set<any>(['note', 'todo', 'comment', 'link', 'file', 'table', 'column', 'draw']);

export const getDragMotionMode = (items: any, dragEffects3d: any) => {
  if (!items.length) return 'none';
  if (items.some((item: any) => item?.type === 'comment' && item.data?.collapsed === true)) return 'none';
  if (dragEffects3d && items.length === 1 && ELIGIBLE_3D_TYPES.has(items[0]?.type)) return '3d';
  return '2d';
};

const maxRotationFor = (maxDimension: any) => {
  if (!Number.isFinite(maxDimension) || maxDimension <= 0) return 20;
  const dimension = maxDimension;
  if (dimension > 1000) return 0;
  const asinInput = Math.min(1, Math.max(0, 110 / dimension));
  return Math.min((Math.asin(asinInput) * 180) / Math.PI, 25);
};

const writeMotion = (element: any, { offsetX = 0, offsetY = 0, rotateX = 0, rotateY = 0, perspective = PERSPECTIVE_LOCAL_PX, shadowIntensity = 0 }: any = {}) => {
  if (!element) return;
  element.style.setProperty('--mila-drag-lag-x', `${Number.isFinite(offsetX) ? offsetX : 0}px`);
  element.style.setProperty('--mila-drag-lag-y', `${Number.isFinite(offsetY) ? offsetY : 0}px`);
  element.style.setProperty('--mila-drag-rotate-x', `${Number.isFinite(rotateX) ? rotateX : 0}deg`);
  element.style.setProperty('--mila-drag-rotate-y', `${Number.isFinite(rotateY) ? rotateY : 0}deg`);
  element.style.setProperty('--mila-drag-perspective', `${Number.isFinite(perspective) && perspective > 0 ? perspective : PERSPECTIVE_LOCAL_PX}px`);
  element.style.setProperty('--mila-drag-shadow-intensity', `${Number.isFinite(shadowIntensity) ? Math.min(1, Math.max(0, shadowIntensity)) : 0}`);
};

/** Apply shared screen-space lag to the drag group without moving its model layer. */
export function useDragVisualMotion({ elementRef, items, scale, cameraX, cameraY, mode, maxDimension, movementX = 0, movementY = 0, isTouch = false }: any) {
  const inputRef = useRef<any>(null);
  const scheduleRef = useRef<any>(null);
  const membershipKey = items.map((item: any) => item.id).sort().join('\u0000');
  const anchor = items.reduce((current: any, item: any) => (
    !current || item.id.localeCompare(current.id) < 0 ? item : current
  ), null);
  const zoom = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const nextInput = {
    targetX: (Number.isFinite(cameraX) ? cameraX : 0) + (Number.isFinite(anchor?.x) ? anchor.x * zoom : 0),
    targetY: (Number.isFinite(cameraY) ? cameraY : 0) + (Number.isFinite(anchor?.y) ? anchor.y * zoom : 0),
    zoom,
    mode,
    maxRotation: maxRotationFor(maxDimension),
    movementX: Number.isFinite(movementX) ? movementX : 0,
    movementY: Number.isFinite(movementY) ? movementY : 0,
    isTouch: Boolean(isTouch)
  };
  useLayoutEffect(() => {
    const previous: any = inputRef.current;
    inputRef.current = nextInput;
    if (previous && (
      previous.targetX !== nextInput.targetX
      || previous.targetY !== nextInput.targetY
      || previous.zoom !== nextInput.zoom
      || previous.mode !== nextInput.mode
      || previous.maxRotation !== nextInput.maxRotation
      || previous.movementX !== nextInput.movementX
      || previous.movementY !== nextInput.movementY
      || previous.isTouch !== nextInput.isTouch
    )) scheduleRef.current?.();
  });

  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element || !items.length) {
      writeMotion(element);
      scheduleRef.current = null;
      return undefined;
    }

    const current: any = inputRef.current;
    let smoothX = current.targetX;
    let smoothY = current.targetY;
    let rotateX = 0;
    let rotateY = 0;
    let shadowIntensity = 0;
    let previousZoom = current.zoom;
    let lastTime = performance.now();
    let frameId = 0;
    let disposed = false;
    const reducedMotion = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    let isReducedMotion = Boolean(reducedMotion?.matches);
    if (isReducedMotion) shadowIntensity = 1;

    const tick = (now: any) => {
      frameId = 0;
      if (disposed) return;
      const next: any = inputRef.current;
      if (isReducedMotion) {
        shadowIntensity = 1;
        writeMotion(element, { shadowIntensity: 1 });
        return;
      }

      if (next.zoom !== previousZoom) {
        previousZoom = next.zoom;
        smoothX = next.targetX;
        smoothY = next.targetY;
        rotateX = 0;
        rotateY = 0;
        lastTime = now;
      }

      const dt = Math.max(0, now - lastTime);
      lastTime = now;

      const desiredShadowIntensity = Math.min(next.isTouch
        ? 1
        : Math.max(shadowIntensity, Math.hypot(next.movementX, next.movementY) / 50), 1);
      shadowIntensity = Math.min(
        shadowIntensity + (next.isTouch ? 0.1 : 0.05),
        1,
        desiredShadowIntensity
      );

      let positionSettled = true;
      let rotationSettled = true;
      if (next.mode !== 'none') {
        const ratio = next.mode === '3d' ? 0.5 : 0.6;
        const positionStep = Math.min((ratio * dt) / FRAME_MS, 1);
        const stepX = (next.targetX - smoothX) * positionStep;
        const stepY = (next.targetY - smoothY) * positionStep;
        smoothX += stepX;
        smoothY += stepY;

        if (next.mode === '3d') {
          let targetRotateX = (-stepY * next.maxRotation) / 10;
          let targetRotateY = (stepX * next.maxRotation) / 10;
          const targetMagnitude = Math.hypot(targetRotateX, targetRotateY);
          if (targetMagnitude > next.maxRotation && targetMagnitude > 0) {
            const clamp = next.maxRotation / targetMagnitude;
            targetRotateX *= clamp;
            targetRotateY *= clamp;
          }
          rotateX += (targetRotateX - rotateX) * 0.2;
          rotateY += (targetRotateY - rotateY) * 0.2;
        } else {
          rotateX += (0 - rotateX) * 0.2;
          rotateY += (0 - rotateY) * 0.2;
        }

        positionSettled = Math.abs(smoothX - next.targetX) <= 1 && Math.abs(smoothY - next.targetY) <= 1;
        if (positionSettled) {
          smoothX = next.targetX;
          smoothY = next.targetY;
        }
        rotationSettled = Math.abs(rotateX) <= 0.5 && Math.abs(rotateY) <= 0.5;
        if (rotationSettled) {
          rotateX = 0;
          rotateY = 0;
        }
      }

      const offsetX = next.mode === 'none' || positionSettled ? 0 : (smoothX - next.targetX) / next.zoom;
      const offsetY = next.mode === 'none' || positionSettled ? 0 : (smoothY - next.targetY) / next.zoom;
      writeMotion(element, {
        offsetX,
        offsetY,
        rotateX,
        rotateY,
        perspective: PERSPECTIVE_LOCAL_PX,
        shadowIntensity
      });
      if (!positionSettled || !rotationSettled || shadowIntensity < desiredShadowIntensity) frameId = window.requestAnimationFrame(tick);
    };

    const schedule = () => {
      if (!frameId && !disposed && !isReducedMotion) frameId = window.requestAnimationFrame(tick);
    };
    scheduleRef.current = schedule;
    const onMotionChange = (event: any) => {
      isReducedMotion = Boolean(event.matches);
      if (isReducedMotion) {
        if (frameId) window.cancelAnimationFrame(frameId);
        frameId = 0;
        smoothX = inputRef.current.targetX;
        smoothY = inputRef.current.targetY;
        rotateX = 0;
        rotateY = 0;
        shadowIntensity = 1;
        writeMotion(element, { shadowIntensity: 1 });
      } else {
        smoothX = inputRef.current.targetX;
        smoothY = inputRef.current.targetY;
        rotateX = 0;
        rotateY = 0;
        lastTime = performance.now();
      }
    };

    writeMotion(element, { shadowIntensity });
    schedule();
    reducedMotion?.addEventListener?.('change', onMotionChange);
    return () => {
      disposed = true;
      if (frameId) window.cancelAnimationFrame(frameId);
      reducedMotion?.removeEventListener?.('change', onMotionChange);
      writeMotion(element);
    };
  }, [elementRef, items.length, membershipKey, mode]);
}
