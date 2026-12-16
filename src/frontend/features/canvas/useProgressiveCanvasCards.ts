import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CANVAS_OVERVIEW_THRESHOLD } from './canvasPerformanceLimits';

// Text previews lay out text. Full cards can also mount and measure editors.
const CARDS_PER_FRAME = { compact: 288, overview: 88, full: 16 };
const RESTORE_LIMITS = {
  compact: { start: 224, min: 128 },
  overview: { start: 64, min: 24 },
  full: { start: 12, min: 8 },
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
    if (mode === 'compact' && ++count >= CANVAS_OVERVIEW_THRESHOLD) return true;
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
  const restoreWork = useRef<{ start: number | null; duration: number }>({ start: null, duration: 0 });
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
    const work = restoreWork.current;
    if (work.start !== null) {
      work.duration = performance.now() - work.start;
      work.start = null;
    }
    schedule();
  }, [modes, rasterPreviews, collapsed, schedule]);

  useLayoutEffect(() => () => {
    if (scheduledFrame.current !== null) cancelAnimationFrame(scheduledFrame.current);
    scheduledFrame.current = null;
    advance.current = null;
    restoreWork.current = { start: null, duration: 0 };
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
      const collapseToCompact = defer && zoomingOut && overviewMode === 'compact';
      const collapse = defer && (wasCollapsed || (allowCollapse
        && (zoomingOut ? collapseToCompact || tooManyRuns(previous) : hasDenseCompactCards(previous))));
      let current = new Map<string, CardMode>();
      const pending: Record<CardMode, string[]> = { compact: [], overview: [], full: [] };
      const compactUpgrades: string[] = [];
      const cursor: Record<CardMode, number> = { compact: 0, overview: 0, full: 0 };
      const cardModes = ['compact', 'overview', 'full'] as const;
      const restoring = !defer && (wasRaster || overviewMode === 'compact');
      const batchSizes = { compact: RESTORE_LIMITS.compact.start, overview: RESTORE_LIMITS.overview.start,
        full: RESTORE_LIMITS.full.start };
      const restoreStarted = performance.now();
      let previousFrame: number | undefined;
      let fastCadence = false;

      let changed = collapse !== wasCollapsed;
      let missing = 0;
      for (const { id, mode, immediate } of restoring ? getRestoreRequests() : requests) {
        const mounted = previous.get(id);
        const existing = collapse && !immediate && !(collapseToCompact && mounted === 'compact') ? undefined : mounted;
        if (existing === undefined && !immediate) missing++;
        if (immediate || existing === mode) {
          if (existing !== mode) changed = true;
          current.set(id, mode);
        } else {
          if (existing) current.set(id, existing);
          if (!defer) {
            if (mode === 'compact' && existing) compactUpgrades.push(id);
            else pending[mode].push(id);
          }
        }
      }

      if (compactUpgrades.length) pending.compact = compactUpgrades.concat(pending.compact);
      const keepRaster = (defer && (zoomingOut || collapse)) || wasRaster;
      const hasPending = () => cardModes.some(mode => cursor[mode] < pending[mode].length);
      if (!hasPending() && !changed && current.size === previous.size && (keepRaster && missing > 0) === wasRaster) {
        advance.current = null;
        return;
      }

      advance.current = time => {
        const startedAt = performance.now();
        const elapsed = previousFrame === undefined ? 0 : time - previousFrame;
        previousFrame = time;
        if (elapsed > 0 && elapsed < 12) fastCadence = true;
        const work = restoreWork.current.duration;
        // A throttled frame can be late even when the last commit was cheap.
        const catchUp = work <= 8 && (elapsed > RESTORE_FRAME_GAP_MS
          || (elapsed > 0 && elapsed <= 16 && time - restoreStarted >= RESTORE_TARGET_MS));
        const next = new Map(current);
        for (const mode of cardModes) {
          const ids = pending[mode];
          if (cursor[mode] === ids.length) continue;
          const max = CARDS_PER_FRAME[mode];
          if (restoring && (elapsed > 0 || work > 0)) {
            const { min } = RESTORE_LIMITS[mode];
            const size = batchSizes[mode];
            if (mode === 'compact') {
              const missedFrame = elapsed > 16 && elapsed <= RESTORE_FRAME_GAP_MS;
              if (work > 8 || missedFrame) batchSizes[mode] = Math.max(min, Math.floor(size * 0.75));
              else if (work < 8 && elapsed > 0) batchSizes[mode] = Math.min(max, Math.ceil(size * 1.15));
            } else {
              // Measure through the commit so normal refresh intervals do
              // not count as work. A missed frame also covers paint cost.
              const full = mode === 'full';
              const fastFull = full && fastCadence;
              const frameBudget = fastFull ? 13 : 20;
              const workBudget = full ? 9 : 11;
              const missedFrame = (fastFull || work >= 8) && elapsed > frameBudget && elapsed <= RESTORE_FRAME_GAP_MS;
              if (work > workBudget || missedFrame) batchSizes[mode] = Math.max(min, Math.floor(size * 0.75));
              else if (work < 8) batchSizes[mode] = Math.min(max, full ? size + 1 : Math.ceil(size * 1.15));
            }
          }
          const limit = !restoring || (mode === 'compact' && catchUp) ? max : batchSizes[mode];
          const end = Math.min(ids.length, cursor[mode] + limit);
          for (; cursor[mode] < end; cursor[mode]++) {
            const id = ids[cursor[mode]];
            if (!next.has(id)) missing--;
            next.set(id, mode);
          }
        }
        current = next;
        if (restoring) restoreWork.current.start = startedAt;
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
