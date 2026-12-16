import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MAX_CANVAS_ITEMS } from './usePreventOverlap';

// Text previews lay out text. Full cards can also mount and measure editors.
const CARDS_PER_FRAME = { compact: 750, overview: 500, full: 50 };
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

export function useProgressiveCanvasCards(scope: unknown, requests: readonly CanvasCardRequest[], progressive: boolean, scale: number | undefined, panCell: string | undefined, tooManyRuns: (modes: ReadonlyMap<string, CardMode>) => boolean) {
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
  const advance = useRef<(() => void) | null>(null);
  const schedule = useCallback(() => {
    if (scheduledFrame.current !== null || !advance.current) return;
    scheduledFrame.current = requestAnimationFrame(() => {
      scheduledFrame.current = null;
      advance.current?.();
    });
  }, []);

  useLayoutEffect(() => {
    committed.current = { modes, rasterPreviews, collapsed };
  }, [modes, rasterPreviews, collapsed]);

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

    const plan = (defer: boolean, zoomingOut = false) => {
      const { modes: previous, rasterPreviews: wasRaster, collapsed: wasCollapsed } = committed.current;
      // Dense compact DOM also costs layout time when zooming in. Once
      // collapsed, keep ordinary cards on the raster until settling.
      const collapse = defer && (wasCollapsed || (zoomingOut ? tooManyRuns(previous) : hasDenseCompactCards(previous)));
      let current = new Map<string, CardMode>();
      const pending: Record<CardMode, string[]> = { compact: [], overview: [], full: [] };
      const cursor: Record<CardMode, number> = { compact: 0, overview: 0, full: 0 };
      const cardModes = ['compact', 'overview', 'full'] as const;

      let changed = collapse !== wasCollapsed;
      let missing = 0;
      for (const { id, mode, immediate } of requests) {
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

      advance.current = () => {
        const next = new Map(current);
        for (const mode of cardModes) {
          const ids = pending[mode];
          const end = Math.min(ids.length, cursor[mode] + CARDS_PER_FRAME[mode]);
          for (; cursor[mode] < end; cursor[mode]++) {
            const id = ids[cursor[mode]];
            if (!next.has(id)) missing--;
            next.set(id, mode);
          }
        }
        current = next;
        setSnapshot({ generation, modes: next, rasterPreviews: keepRaster && missing > 0, collapsed: collapse });
        if (!hasPending()) advance.current = null;
        schedule();
      };
      schedule();
    };

    const remaining = (zoom.current?.deferUntil ?? 0) - performance.now();
    plan(remaining > 0, zoom.current?.direction === -1);
    if (remaining > 0) {
      const timeout = setTimeout(() => plan(false), remaining);
      return () => clearTimeout(timeout);
    }
  }, [generation, progressive, requests, scale, panCell, schedule, tooManyRuns]);

  return { modes, rasterPreviews };
}
