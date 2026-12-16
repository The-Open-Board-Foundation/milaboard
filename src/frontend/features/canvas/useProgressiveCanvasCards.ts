import { useLayoutEffect, useMemo, useRef, useState } from 'react';

// Full cards can mount editors and measure content during the commit.
const OVERVIEW_CARDS_PER_FRAME = 500;
const FULL_CARDS_PER_FRAME = 50;

type CardMode = 'overview' | 'full';
export type CanvasCardRequest = { id: string; mode: CardMode; immediate: boolean };
const EMPTY_MODES = new Map<string, CardMode>();

export function useProgressiveCanvasCards(scope: unknown, requests: readonly CanvasCardRequest[], progressive: boolean) {
  const generation = useMemo(() => ({ scope }), [scope]);
  const [snapshot, setSnapshot] = useState<{ generation: typeof generation; modes: Map<string, CardMode> }>();
  const directModes = useMemo(() => progressive || !requests.length
    ? EMPTY_MODES : new Map(requests.map(({ id, mode }) => [id, mode])), [progressive, requests]);
  // Seed the next progressive pass with the cards that already rendered directly.
  if (!progressive && (snapshot?.generation !== generation || snapshot.modes !== directModes)) {
    setSnapshot({ generation, modes: directModes });
  }
  const modes = progressive && snapshot?.generation === generation ? snapshot.modes : directModes;
  const latest = useRef({ requests, modes });
  const scheduledFrame = useRef<number | null>(null);

  useLayoutEffect(() => {
    return () => {
      if (scheduledFrame.current !== null) cancelAnimationFrame(scheduledFrame.current);
      scheduledFrame.current = null;
    };
  }, [generation, progressive]);

  useLayoutEffect(() => {
    latest.current = { requests, modes };
    if (!progressive || scheduledFrame.current !== null || (modes.size === requests.length
        && requests.every(({ id, mode }) => modes.get(id) === mode))) return;

    const advance = () => {
      scheduledFrame.current = null;
      const { requests, modes } = latest.current;
      const nextModes = new Map<string, CardMode>();
      let overviewSlots = OVERVIEW_CARDS_PER_FRAME;
      let fullSlots = FULL_CARDS_PER_FRAME;

      for (const { id, mode, immediate } of requests) {
        const existing = modes.get(id);
        if (immediate || existing === mode) {
          nextModes.set(id, mode);
        } else if (mode === 'overview' && overviewSlots > 0) {
          overviewSlots--;
          nextModes.set(id, mode);
        } else if (mode === 'full' && fullSlots > 0) {
          fullSlots--;
          nextModes.set(id, mode);
        } else {
          if (existing) nextModes.set(id, existing);
        }
      }

      setSnapshot({ generation, modes: nextModes });
    };

    scheduledFrame.current = requestAnimationFrame(advance);
  }, [generation, modes, progressive, requests]);

  return modes;
}
