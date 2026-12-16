import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MAX_CANVAS_ITEMS } from './usePreventOverlap';

// Text previews lay out text. Full cards can also mount and measure editors.
const CARDS_PER_FRAME = { compact: 750, overview: 500, full: 50 };
const RESTORE_LIMITS = {
  compact: { start: 224, min: 224, max: 320 },
  overview: { start: 96, min: 48, max: 192 },
  full: { start: 24, min: 12, max: 50 },
};
const RESTORE_TARGET_MS = 400;
const RESTORE_FRAME_GAP_MS = 100;
// Give another wheel step a chance to arrive before mounting expensive cards.
const FIRST_ZOOM_OUT_MS = 34;
// Allow for a slow frame between scale changes on dense boards.
const ZOOM_SETTLE_MS = 180;
export const MAX_OVERVIEW_CANVASES = 48;

type CardMode = 'compact' | 'overview' | 'full';
export type CanvasCardRequest = { id: string; mode: CardMode; immediate: boolean };
const EMPTY_MODES = new Map<string, CardMode>();

function hasDenseCompactCards(modes: ReadonlyMap<string, CardMode>) {
  let count = 0;
  for (const mode of modes.values()) {
    if (mode === 'compact' && ++count >= MAX_CANVAS_ITEMS) return true;
  }
  return false;
}

export function useProgressiveCanvasCards(scope: unknown, requests: readonly CanvasCardRequest[], progressive: boolean, scale: number | undefined, panCell: string | undefined, overviewMode: CardMode, getRestoreRequests: () => readonly CanvasCardRequest[],
  tooManyRuns: (modes: ReadonlyMap<string, CardMode>) => boolean) {
  const generation = useMemo(() => ({ scope }), [scope]);
  const [snapshot, setSnapshot] = useState<{ generation: typeof generation; modes: Map<string, CardMode>; rasterPreviews: boolean; collapsed: boolean }>();
  const directModes = useMemo(() => progressive || !requests.length
    ? EMPTY_MODES : new Map(requests.map(({ id, mode }) => [id, mode])), [progressive, requests]);
  // Seed the next progressive pass with the cards that already rendered directly.
  if (!progressive && (snapshot?.generation !== generation || snapshot.modes !== directModes)) {
    setSnapshot({ generation, modes: directModes, rasterPreviews: false, collapsed: false });
  }
  const active = progressive && snapshot?.generation === generation ? snapshot : null;
  const modes = active?.modes ?? directModes;
  const rasterPreviews = active?.rasterPreviews ?? false;
  const collapsed = active?.collapsed ?? false;
  const committed = useRef({ modes, rasterPreviews, collapsed });
  const zoom = useRef<{ generation: typeof generation; scale?: number; panCell?: string; lastChange: number; direction: number; deferUntil: number } | null>(null);
  const scheduledFrame = useRef<number | null>(null);
  const advance = useRef<((time: number) => void) | null>(null);
  const schedule = useCallback(() => {
    if (scheduledFrame.current !== null || !advance.current) return;
    scheduledFrame.current = requestAnimationFrame(time => {
      scheduledFrame.current = null;
      advance.current?.(time);
    });
  }, []);

  useLayoutEffect(() => {
    committed.current = { modes, rasterPreviews, collapsed };
    schedule();
  }, [modes, rasterPreviews, collapsed, schedule]);

  useLayoutEffect(() => () => {
    if (scheduledFrame.current !== null) cancelAnimationFrame(scheduledFrame.current);
    scheduledFrame.current = null;
    advance.current = null;
  }, [generation, progressive]);

  useLayoutEffect(() => {
    const now = performance.now();
    const previous = zoom.current;
    if (previous?.generation !== generation || scale === undefined || previous.scale === undefined
        || (scale === previous.scale && panCell !== previous.panCell)) {
      zoom.current = { generation, scale, panCell, lastChange: -Infinity, direction: 0, deferUntil: 0 };
    } else if (scale !== previous.scale) {
      const direction = Math.sign(scale - previous.scale);
      const repeated = direction === previous.direction && now - previous.lastChange < ZOOM_SETTLE_MS;
      zoom.current = { generation, scale, panCell, lastChange: now, direction, deferUntil: repeated ? now + ZOOM_SETTLE_MS : 0 };
    }
  }, [generation, scale, panCell]);

  useLayoutEffect(() => {
    if (!progressive) return;

    const plan = (defer: boolean, zoomingOut = false, allowCollapse = false) => {
      const { modes: previous, rasterPreviews: wasRaster, collapsed: wasCollapsed } = committed.current;
      // Dense compact DOM also costs layout time when zooming in. Once
      // collapsed, keep ordinary cards on the raster until settling.
      const collapse = defer && (wasCollapsed || (allowCollapse
        && (zoomingOut ? tooManyRuns(previous) : hasDenseCompactCards(previous))));
      let current = new Map<string, CardMode>();
      const pending: Record<CardMode, string[]> = { compact: [], overview: [], full: [] };
      const cursor: Record<CardMode, number> = { compact: 0, overview: 0, full: 0 };
      const cardModes = ['compact', 'overview', 'full'] as const;
      const restoring = wasRaster && !defer;
      const batchSizes = { compact: RESTORE_LIMITS.compact.start, overview: RESTORE_LIMITS.overview.start,
        full: RESTORE_LIMITS.full.start };
      const restoreStarted = performance.now();
      let previousFrame: number | undefined;

      let changed = collapse !== wasCollapsed;
      let missing = 0;
      for (const { id, mode, immediate } of restoring ? getRestoreRequests() : requests) {
        const existing = collapse && !immediate ? undefined : previous.get(id);
        if (existing === undefined && !immediate) missing++;
        if (immediate || existing === mode) {
          if (existing !== mode) changed = true;
          current.set(id, mode);
        } else {
          if (existing) current.set(id, existing);
          if (!defer) pending[mode].push(id);
        }
      }

      const keepRaster = (defer && (zoomingOut || collapse)) || wasRaster;
      const hasPending = () => cardModes.some(mode => cursor[mode] < pending[mode].length);
      if (!hasPending() && !changed && current.size === previous.size && (keepRaster && missing > 0) === wasRaster) {
        advance.current = null;
        return;
      }

      advance.current = time => {
        const elapsed = previousFrame === undefined ? 0 : time - previousFrame;
        previousFrame = time;
        // A long wait between frames can come from browser throttling.
        // Use the original batch caps to make progress after a wait.
        const catchUp = elapsed > RESTORE_FRAME_GAP_MS || time - restoreStarted >= RESTORE_TARGET_MS;
        const next = new Map(current);
        for (const mode of cardModes) {
          const ids = pending[mode];
          if (cursor[mode] === ids.length) continue;
          if (restoring && !catchUp && elapsed > 0) {
            const { min, max } = RESTORE_LIMITS[mode];
            const size = batchSizes[mode];
            // React commits and browser paint both contribute to the interval.
            // Back off faster than we ramp up after a long frame.
            if (elapsed > 40) batchSizes[mode] = Math.max(min, Math.floor(size * 0.7));
            else if (elapsed < 20) batchSizes[mode] = Math.min(max, Math.ceil(size * 1.15));
          }
          const limit = restoring && !catchUp ? batchSizes[mode] : CARDS_PER_FRAME[mode];
          const end = Math.min(ids.length, cursor[mode] + limit);
          for (; cursor[mode] < end; cursor[mode]++) {
            const id = ids[cursor[mode]];
            if (!next.has(id)) missing--;
            next.set(id, mode);
          }
        }
        current = next;
        setSnapshot({ generation, modes: next, rasterPreviews: keepRaster && missing > 0, collapsed: collapse });
        if (!hasPending()) advance.current = null;
      };
      schedule();
    };

    const gesture = zoom.current;
    const now = performance.now();
    const zoomingOut = gesture?.direction === -1;
    const deferUntil = gesture?.deferUntil ?? 0;
    const repeated = deferUntil > now;
    const firstStep = zoomingOut && !repeated && overviewMode !== 'compact'
      && gesture.lastChange + FIRST_ZOOM_OUT_MS > now;
    const remaining = repeated ? deferUntil - now : firstStep ? gesture.lastChange + FIRST_ZOOM_OUT_MS - now : 0;
    plan(remaining > 0, zoomingOut, repeated);
    if (remaining > 0) {
      let frame: number | undefined;
      const settle = () => {
        if (document.hidden || frame !== undefined) return;
        const requestedAt = performance.now();
        const restore = () => {
          frame = undefined;
          if (!document.hidden) plan(false);
        };
        frame = requestAnimationFrame(time => {
          // A throttled frame can be the next wheel step. Let it commit its
          // scale update before starting restoration from the old scale.
          if (time - requestedAt >= ZOOM_SETTLE_MS) frame = requestAnimationFrame(restore);
          else restore();
        });
      };
      const timeout = setTimeout(settle, remaining);
      const resume = () => {
        if (performance.now() >= now + remaining) settle();
      };
      document.addEventListener('visibilitychange', resume);
      return () => {
        clearTimeout(timeout);
        if (frame !== undefined) cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange', resume);
      };
    }
  }, [generation, progressive, requests, getRestoreRequests, scale, panCell, overviewMode, schedule, tooManyRuns]);

  return { modes, rasterPreviews };
}
