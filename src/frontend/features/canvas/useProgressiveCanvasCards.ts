import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

// Text previews lay out text. Full cards can also mount and measure editors.
const CARDS_PER_FRAME = { compact: 750, overview: 500, full: 50 };
// Allow for a slow frame between scale changes on dense boards.
const ZOOM_OUT_SETTLE_MS = 180;

type CardMode = 'compact' | 'overview' | 'full';
export type CanvasCardRequest = { id: string; mode: CardMode; immediate: boolean };
const EMPTY_MODES = new Map<string, CardMode>();

export function useProgressiveCanvasCards(scope: unknown, requests: readonly CanvasCardRequest[], progressive: boolean, scale?: number, panCell?: string) {
  const generation = useMemo(() => ({ scope }), [scope]);
  const [snapshot, setSnapshot] = useState<{ generation: typeof generation; modes: Map<string, CardMode>; deferUpgrades: boolean }>();
  const directModes = useMemo(() => progressive || !requests.length
    ? EMPTY_MODES : new Map(requests.map(({ id, mode }) => [id, mode])), [progressive, requests]);
  // Seed the next progressive pass with the cards that already rendered directly.
  if (!progressive && (snapshot?.generation !== generation || snapshot.modes !== directModes)) {
    setSnapshot({ generation, modes: directModes, deferUpgrades: false });
  }
  const active = progressive && snapshot?.generation === generation ? snapshot : null;
  const modes = active?.modes ?? directModes;
  const deferUpgrades = active?.deferUpgrades ?? false;
  const committed = useRef({ modes, deferUpgrades });
  const zoom = useRef<{ generation: typeof generation; scale?: number; panCell?: string; lastDecrease: number; deferUntil: number } | null>(null);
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
    committed.current = { modes, deferUpgrades };
  }, [modes, deferUpgrades]);

  useLayoutEffect(() => () => {
    if (scheduledFrame.current !== null) cancelAnimationFrame(scheduledFrame.current);
    scheduledFrame.current = null;
    advance.current = null;
  }, [generation, progressive]);

  useLayoutEffect(() => {
    const now = performance.now();
    const previous = zoom.current;
    if (previous?.generation !== generation || scale === undefined || previous.scale === undefined
        || scale > previous.scale || (scale === previous.scale && panCell !== previous.panCell)) {
      zoom.current = { generation, scale, panCell, lastDecrease: -Infinity, deferUntil: 0 };
    } else if (scale < previous.scale) {
      const repeated = now - previous.lastDecrease < ZOOM_OUT_SETTLE_MS;
      zoom.current = { generation, scale, panCell, lastDecrease: now, deferUntil: repeated ? now + ZOOM_OUT_SETTLE_MS : 0 };
    }
  }, [generation, scale, panCell]);

  useLayoutEffect(() => {
    if (!progressive) return;

    const plan = (defer: boolean) => {
      const { modes: previous, deferUpgrades: wasDeferred } = committed.current;
      let current = new Map<string, CardMode>();
      const pending: Record<CardMode, string[]> = { compact: [], overview: [], full: [] };
      const cursor: Record<CardMode, number> = { compact: 0, overview: 0, full: 0 };
      const cardModes = ['compact', 'overview', 'full'] as const;

      let changed = defer !== wasDeferred;
      for (const { id, mode, immediate } of requests) {
        const existing = previous.get(id);
        // Keep mounted cards during the gesture. Give newly visible cards a
        // compact preview until the final scale determines their detail.
        const target = defer && !immediate ? existing ?? 'compact' : mode;
        if (immediate || existing === target) {
          if (existing !== target) changed = true;
          current.set(id, target);
        } else {
          if (existing) current.set(id, existing);
          pending[target].push(id);
        }
      }

      const hasPending = () => cardModes.some(mode => cursor[mode] < pending[mode].length);
      if (!hasPending() && !changed && current.size === previous.size) {
        advance.current = null;
        return;
      }

      advance.current = () => {
        const next = new Map(current);
        for (const mode of cardModes) {
          const ids = pending[mode];
          const end = Math.min(ids.length, cursor[mode] + CARDS_PER_FRAME[mode]);
          for (; cursor[mode] < end; cursor[mode]++) next.set(ids[cursor[mode]], mode);
        }
        current = next;
        setSnapshot({ generation, modes: next, deferUpgrades: defer });
        if (!hasPending()) advance.current = null;
        schedule();
      };
      schedule();
    };

    const remaining = (zoom.current?.deferUntil ?? 0) - performance.now();
    plan(remaining > 0);
    if (remaining > 0) {
      const timeout = setTimeout(() => plan(false), remaining);
      return () => clearTimeout(timeout);
    }
  }, [generation, progressive, requests, scale, panCell, schedule]);

  return { modes, deferUpgrades };
}
