import { useLayoutEffect, useRef } from 'react';

const FRAME_MS = 1000 / 60;
const PERSPECTIVE_LOCAL_PX = 2000;
const ELIGIBLE_3D_TYPES = new Set<any>(['note', 'todo', 'comment', 'link', 'file', 'table', 'column', 'draw']);

type DirectDragMotionPayload = {
  anchorId: string;
  deltaX: number;
  deltaY: number;
  movementX: number;
  movementY: number;
};

let activeDirectDragListener: ((payload: DirectDragMotionPayload) => void) | null = null;
let pendingDirectDragPayload: DirectDragMotionPayload | null = null;

export const notifyDirectDragMotion = (payload: DirectDragMotionPayload) => {
  pendingDirectDragPayload = payload;
  activeDirectDragListener?.(payload);
};

export const clearPendingDirectDragMotion = () => {
  pendingDirectDragPayload = null;
};

export function getDragMotionAnchor<T extends { id: string }>(items: readonly T[]): T | null {
  return items.reduce<T | null>((anchor, item) => !anchor || item.id.localeCompare(anchor.id) < 0 ? item : anchor, null);
}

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

/** Move the tilt toward the velocity-based target, or back to flat outside 3D mode. */
const nextRotation = (rotation: { x: number; y: number }, next: any, velX: number, velY: number, rotAlpha: number) => {
  if (next.mode !== '3d') {
    return { x: rotation.x + (0 - rotation.x) * rotAlpha, y: rotation.y + (0 - rotation.y) * rotAlpha };
  }
  let targetRotateX = (-velY * next.maxRotation) / 10;
  let targetRotateY = (velX * next.maxRotation) / 10;
  const targetMagnitude = Math.hypot(targetRotateX, targetRotateY);
  if (targetMagnitude > next.maxRotation && targetMagnitude > 0) {
    const clamp = next.maxRotation / targetMagnitude;
    targetRotateX *= clamp;
    targetRotateY *= clamp;
  }
  return {
    x: rotation.x + (targetRotateX - rotation.x) * rotAlpha,
    y: rotation.y + (targetRotateY - rotation.y) * rotAlpha
  };
};

const finiteOr = (value: any, fallback: number) => (Number.isFinite(value) ? value : fallback);

const motionStyleValues = ({ offsetX = 0, offsetY = 0, rotateX = 0, rotateY = 0, perspective = PERSPECTIVE_LOCAL_PX, shadowIntensity = 0 }: any = {}) => ({
  '--mila-drag-lag-x': `${finiteOr(offsetX, 0)}px`,
  '--mila-drag-lag-y': `${finiteOr(offsetY, 0)}px`,
  '--mila-drag-rotate-x': `${finiteOr(rotateX, 0)}deg`,
  '--mila-drag-rotate-y': `${finiteOr(rotateY, 0)}deg`,
  '--mila-drag-perspective': `${Number.isFinite(perspective) && perspective > 0 ? perspective : PERSPECTIVE_LOCAL_PX}px`,
  '--mila-drag-shadow-intensity': `${Number.isFinite(shadowIntensity) ? Math.min(1, Math.max(0, shadowIntensity)) : 0}`
});

const writeMotion = (targets: HTMLElement[], motion: any = {}) => {
  if (!targets.length) return;
  const values = Object.entries(motionStyleValues(motion));
  for (let i = 0; i < targets.length; i += 1) {
    const style = targets[i].style;
    for (const [name, value] of values) style.setProperty(name, value);
  }
};

const clearMotion = (targets: HTMLElement[]) => {
  for (let i = 0; i < targets.length; i += 1) {
    const style = targets[i].style;
    style.removeProperty('--mila-drag-lag-x');
    style.removeProperty('--mila-drag-lag-y');
    style.removeProperty('--mila-drag-rotate-x');
    style.removeProperty('--mila-drag-rotate-y');
    style.removeProperty('--mila-drag-perspective');
    style.removeProperty('--mila-drag-shadow-intensity');
  }
};

function dragScreenCoordinate(camera: number, anchor: number | undefined, zoom: number) {
  return (Number.isFinite(camera) ? camera : 0) + (typeof anchor === 'number' && Number.isFinite(anchor) ? anchor * zoom : 0);
}

/** Apply shared screen-space lag to the drag group without moving its model layer. */
export function useDragVisualMotion({ elementRef, items, scale, cameraX, cameraY, mode, maxDimension, movementX = 0, movementY = 0, isTouch = false }: any) {
  const inputRef = useRef<any>(null);
  const directModeRef = useRef(false);
  const syncRef = useRef<(() => void) | null>(null);
  const membershipKey = items.map((item: any) => item.id).sort().join('\u0000');
  const anchor = getDragMotionAnchor<{ id: string; x?: number; y?: number }>(items);
  const anchorId = anchor?.id || null;
  const zoom = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const nextInput = {
    targetX: dragScreenCoordinate(cameraX, anchor?.x, zoom),
    targetY: dragScreenCoordinate(cameraY, anchor?.y, zoom),
    directDeltaX: 0,
    directDeltaY: 0,
    zoom,
    mode,
    maxRotation: maxRotationFor(maxDimension),
    movementX: Number.isFinite(movementX) ? movementX : 0,
    movementY: Number.isFinite(movementY) ? movementY : 0,
    isTouch: Boolean(isTouch)
  };
  useLayoutEffect(() => {
    const previous: any = inputRef.current;
    if (directModeRef.current && previous) {
      inputRef.current = {
        ...previous,
        zoom: nextInput.zoom,
        mode: nextInput.mode,
        maxRotation: nextInput.maxRotation,
        isTouch: nextInput.isTouch
      };
      return;
    }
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
    )) syncRef.current?.();
  });

  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element || !items.length) {
      directModeRef.current = false;
      syncRef.current = null;
      return undefined;
    }

    let targets: HTMLElement[] = Array.from(element.querySelectorAll('.mila-drag-visual'));
    const ensureTargets = () => {
      if (!targets.length || !targets[0].isConnected) {
        targets = Array.from(element.querySelectorAll('.mila-drag-visual'));
      }
      return targets;
    };

    const current: any = inputRef.current;
    let smoothX = current.targetX;
    let smoothY = current.targetY;
    let directSmoothDx = 0;
    let directSmoothDy = 0;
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
      const activeTargets = ensureTargets();
      if (isReducedMotion) {
        shadowIntensity = 1;
        writeMotion(activeTargets, {
          offsetX: directModeRef.current ? next.directDeltaX : 0,
          offsetY: directModeRef.current ? next.directDeltaY : 0,
          shadowIntensity: 1
        });
        return;
      }

      if (next.zoom !== previousZoom) {
        previousZoom = next.zoom;
        smoothX = next.targetX;
        smoothY = next.targetY;
        directSmoothDx = next.directDeltaX;
        directSmoothDy = next.directDeltaY;
        rotateX = 0;
        rotateY = 0;
        lastTime = now;
      }

      const dt = Math.min(40, Math.max(1, now - lastTime));
      lastTime = now;
      const frameRatio = dt / FRAME_MS;
      const dtSec = dt / 1000;

      const desiredShadowIntensity = Math.min(next.isTouch
        ? 1
        : Math.max(shadowIntensity, Math.hypot(next.movementX, next.movementY) / 50), 1);
      shadowIntensity = Math.min(
        shadowIntensity + (next.isTouch ? 0.1 : 0.05) * frameRatio,
        1,
        desiredShadowIntensity
      );

      const rotAlpha = 1 - Math.exp(-14 * dtSec);
      const applyRotation = (velX: number, velY: number) => {
        const rotation = nextRotation({ x: rotateX, y: rotateY }, next, velX, velY, rotAlpha);
        rotateX = rotation.x;
        rotateY = rotation.y;
        const rotationSettled = Math.abs(rotateX) <= 0.08 && Math.abs(rotateY) <= 0.08;
        if (rotationSettled) {
          rotateX = 0;
          rotateY = 0;
        }
        return rotationSettled;
      };

      const stepDirect = () => {
        // Direct DOM drag: the outer BoardItem stays at (baseX, baseY) with zero
        // React re-renders, while this inner layer owns the entire smooth delta + 3D tilt.
        const posAlpha = 1 - Math.exp(-(next.mode === '3d' ? 36 : 42) * dtSec);
        const stepDx = (next.directDeltaX - directSmoothDx) * posAlpha;
        const stepDy = (next.directDeltaY - directSmoothDy) * posAlpha;
        directSmoothDx += stepDx;
        directSmoothDy += stepDy;
        const rotationSettled = applyRotation((stepDx * next.zoom) / frameRatio, (stepDy * next.zoom) / frameRatio);
        const positionSettled = Math.abs(directSmoothDx - next.directDeltaX) <= 0.1 && Math.abs(directSmoothDy - next.directDeltaY) <= 0.1;
        if (positionSettled) {
          directSmoothDx = next.directDeltaX;
          directSmoothDy = next.directDeltaY;
        }
        return { positionSettled, rotationSettled, offsetX: directSmoothDx, offsetY: directSmoothDy };
      };

      const stepSmooth = () => {
        const posAlpha = 1 - Math.exp(-(next.mode === '3d' ? 28 : 34) * dtSec);
        const stepX = (next.targetX - smoothX) * posAlpha;
        const stepY = (next.targetY - smoothY) * posAlpha;
        smoothX += stepX;
        smoothY += stepY;
        const rotationSettled = applyRotation(stepX / frameRatio, stepY / frameRatio);
        const positionSettled = Math.abs(smoothX - next.targetX) <= 0.15 && Math.abs(smoothY - next.targetY) <= 0.15;
        if (positionSettled) {
          smoothX = next.targetX;
          smoothY = next.targetY;
        }
        return {
          positionSettled,
          rotationSettled,
          offsetX: positionSettled ? 0 : (smoothX - next.targetX) / next.zoom,
          offsetY: positionSettled ? 0 : (smoothY - next.targetY) / next.zoom
        };
      };

      const idleStep = { positionSettled: true, rotationSettled: true, offsetX: 0, offsetY: 0 };
      const { positionSettled, rotationSettled, offsetX, offsetY } = directModeRef.current
        ? stepDirect()
        : next.mode !== 'none' ? stepSmooth() : idleStep;

      writeMotion(activeTargets, {
        offsetX,
        offsetY,
        rotateX,
        rotateY,
        perspective: PERSPECTIVE_LOCAL_PX,
        shadowIntensity
      });
      if (!positionSettled || !rotationSettled || shadowIntensity < desiredShadowIntensity) {
        frameId = window.requestAnimationFrame(tick);
      }
    };

    const schedule = () => {
      if (!frameId && !disposed && !isReducedMotion) {
        lastTime = performance.now();
        frameId = window.requestAnimationFrame(tick);
      }
    };

    // For non-direct drags (items with connected arrows), compensate the lag offset
    // synchronously before browser paint whenever React commits a new position.
    const syncBeforePaint = () => {
      if (disposed || isReducedMotion || directModeRef.current) return;
      const next: any = inputRef.current;
      const activeTargets = ensureTargets();
      if (next.zoom !== previousZoom) {
        previousZoom = next.zoom;
        smoothX = next.targetX;
        smoothY = next.targetY;
        rotateX = 0;
        rotateY = 0;
      }
      if (next.mode !== 'none') {
        const offsetX = (smoothX - next.targetX) / next.zoom;
        const offsetY = (smoothY - next.targetY) / next.zoom;
        writeMotion(activeTargets, {
          offsetX,
          offsetY,
          rotateX,
          rotateY,
          perspective: PERSPECTIVE_LOCAL_PX,
          shadowIntensity
        });
      }
      schedule();
    };
    syncRef.current = syncBeforePaint;

    const onMotionChange = (event: any) => {
      isReducedMotion = Boolean(event.matches);
      if (isReducedMotion) {
        if (frameId) window.cancelAnimationFrame(frameId);
        frameId = 0;
        smoothX = inputRef.current.targetX;
        smoothY = inputRef.current.targetY;
        directSmoothDx = inputRef.current.directDeltaX;
        directSmoothDy = inputRef.current.directDeltaY;
        rotateX = 0;
        rotateY = 0;
        shadowIntensity = 1;
        writeMotion(ensureTargets(), {
          offsetX: directModeRef.current ? directSmoothDx : 0,
          offsetY: directModeRef.current ? directSmoothDy : 0,
          shadowIntensity: 1
        });
      } else {
        smoothX = inputRef.current.targetX;
        smoothY = inputRef.current.targetY;
        directSmoothDx = inputRef.current.directDeltaX;
        directSmoothDy = inputRef.current.directDeltaY;
        rotateX = 0;
        rotateY = 0;
        lastTime = performance.now();
      }
    };

    const onDirectDragMotion = (payload: DirectDragMotionPayload) => {
      if (disposed || !anchorId || payload.anchorId !== anchorId) return;
      directModeRef.current = true;
      const cur: any = inputRef.current;
      if (!cur) return;
      inputRef.current = {
        ...cur,
        directDeltaX: payload.deltaX,
        directDeltaY: payload.deltaY,
        movementX: payload.movementX,
        movementY: payload.movementY
      };
      if (isReducedMotion) {
        writeMotion(ensureTargets(), {
          offsetX: payload.deltaX,
          offsetY: payload.deltaY,
          shadowIntensity: 1
        });
      } else {
        schedule();
      }
    };
    activeDirectDragListener = onDirectDragMotion;

    if (pendingDirectDragPayload && anchorId && pendingDirectDragPayload.anchorId === anchorId) {
      onDirectDragMotion(pendingDirectDragPayload);
    } else {
      writeMotion(ensureTargets(), { shadowIntensity });
      schedule();
    }
    reducedMotion?.addEventListener?.('change', onMotionChange);
    return () => {
      disposed = true;
      directModeRef.current = false;
      if (activeDirectDragListener === onDirectDragMotion) activeDirectDragListener = null;
      if (frameId) window.cancelAnimationFrame(frameId);
      reducedMotion?.removeEventListener?.('change', onMotionChange);
      syncRef.current = null;
      clearMotion(targets);
    };
  }, [anchorId, elementRef, items.length, membershipKey, mode]);
}
